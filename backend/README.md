# Backend

Python 3.12+ FastAPI backend for WrappedButVibed. Serves the REST API (`/api/*`), live game WebSockets (`/ws/*`), and — in production — the built React SPA on a single origin.

## Tech Stack

| Concern | Implementation |
|---|---|
| Runtime & packaging | Python 3.12+ (Docker/CI uses 3.13), `uv` |
| Web & WebSockets | FastAPI, Uvicorn |
| Database | SQLAlchemy 2 (async), `aiosqlite` (local), `asyncpg` (Neon Postgres) |
| External APIs & I/O | `httpx` (Spotify Web API), `openpyxl` (`.xlsx` import) |
| Security | `cryptography` (Fernet token encryption), `pydantic-settings` |
| Tooling | `ruff`, `pytest`, `pytest-asyncio` |

## Clean Architecture Layout

Code lives under `src/wrapped_quiz/` with strict inward dependencies:

```text
src/wrapped_quiz/
├── domain/          # Zero framework imports: entities, rules, Protocol ports
├── application/     # Use cases: QuizService, GameRoom, GameManager
├── infrastructure/  # SQLAlchemy repos, Spotify client, Fernet cipher, CSV/XLSX parser, WS hub
└── presentation/    # FastAPI app factory, HTTP/WS routers, Pydantic schemas, auth deps
```

### Key Modules

- **`domain/`**
  - `entities.py` — `Quiz`, `WrappedSubmission`, `Question`, `TrackRef`, `ProfileDossier`, `ScoringConfig`, `GamePhase`, `RoundCategory` (`top_song_mystery`, `top_artist`, `minutes_and_age`, `vibe_cards`, `superlatives_genres`, `mystery_profile`), and `QuestionMix` (`music_heavy`, `all_music`, `balanced`).
  - `quiz_generator.py` — Generates balanced rounds from submissions and matches tracks against imported Spotify playlists.
  - `profile_dossier.py` — Builds finale **Mystery Profile Boss Rounds** with 3 progressive clue stages (broad stats to distinctive favorites).
  - `data_quality.py` & `cross_language.py` — Powers **Data Check**: detects fuzzy spelling variants, formatting hints, and bilingual equivalents so hosts can unify values across submissions before generating questions.
  - `team_wrapped.py` — Computes group totals, minutes rankings, Explorer vs. Repeater archetypes, Listening Age spread, shared artists/genres, and Office Mixtape candidates.
  - `scoring.py` — Multiple-choice speed bonus and numeric closest-guess scoring with rank-delta leaderboards.
- **`application/`**
  - `quiz_service.py` — Quiz CRUD, intake submissions, CSV/XLSX preview & commit, Data Check audit/unify, copying submissions between quizzes, question generation/editing, Team Wrapped & share tokens, and Spotify mixtape resolution.
  - `game_service.py` — `GameManager` and `GameRoom` state machine with database-backed room snapshots (24-hour sliding TTL) for reconnect resilience across restarts.
- **`infrastructure/`**
  - `config.py` — `Settings` loaded from `.env` and `normalize_database_url()` (rewrites Postgres URLs to `postgresql+asyncpg://`, maps `sslmode` to `ssl=require`, and strips `channel_binding` which `asyncpg` rejects).
  - `db.py` — Async SQLAlchemy engine, ORM tables (`host_accounts`, `host_sessions`, `oauth_states`, `quizzes`, `submissions`, `questions`, `live_game_rooms`), and startup schema initialization.
  - `security.py` — `TokenCipher` deriving a Fernet key from `APP_SECRET` to encrypt stored Spotify tokens and PKCE verifiers.
  - `spotify.py` — Async Spotify OAuth PKCE & 2026 Web API client with an in-memory TTL LRU search cache.
  - `tabular_import.py` — Parses `.csv` and `.xlsx` uploads (including Microsoft Forms exports) with column-mapping preview.
  - `ws_hub.py` — Tracks active host and player WebSocket connections per room PIN and broadcasts role-scoped state payloads.
- **`presentation/`**
  - `app.py` — FastAPI app factory, lifespan hooks, CORS, `/api/health`, router wiring, and production SPA static fallback.
  - `auth_router.py`, `quiz_router.py`, `team_wrapped_router.py`, `spotify_router.py`, `game_router.py` — HTTP and WebSocket endpoints.

## Database & Migrations

- **Local default**: Leaving `DATABASE_URL` empty uses `./wrapped_local.db` via `sqlite+aiosqlite`.
- **Production**: Set `DATABASE_URL` to a Neon Postgres connection string; `config.py` normalizes it automatically for `asyncpg`.
- **Startup migrations**: On app startup (`lifespan` in `presentation/app.py`), `Database.create_tables()` runs `Base.metadata.create_all` followed by idempotent additive migrations (`_apply_additive_migrations()` in `infrastructure/db.py`) for columns and indexes added after the initial schema. `alembic/` contains the initial baseline migration (`0001_initial.py`), while live schema updates are handled directly in `db.py` so free-tier deploys require no separate migration step.

## Spotify OAuth & 2026 Web API Integration

Authentication is **host-only** — players never log in or connect Spotify.

- **Auth flow**: OAuth 2.0 Authorization Code with PKCE (`S256`). PKCE verifiers (`oauth_states`) and access/refresh tokens (`host_sessions`) are encrypted at rest with `TokenCipher`. Host sessions use an `HttpOnly`, `SameSite=Lax` cookie (`Secure` when `PUBLIC_BASE_URL` uses `https://`), with automatic token refresh in `presentation/deps.py`.
- **Access control & dev mode**: Optional `HOST_SIGNUP_CODE` requires an invite code for new Host Account registrations. When `DEV_HOST_PASSPHRASE` is non-empty, `POST /api/auth/dev-login` enables local hosting without Spotify credentials.
- **Scopes**: `streaming`, `user-modify-playback-state`, `user-read-playback-state`, `playlist-read-private`, `playlist-read-collaborative`, `playlist-modify-private`.
- **2026 Web API endpoints**:
  - `GET /me/playlists` and `GET /playlists/{id}/items` (supports both the Feb 2026 `item` key and legacy `track` key).
  - `GET /search` with `limit <= 10` (2026 cap) and a 5-minute in-memory LRU cache.
  - `POST /me/playlists` + `POST /playlists/{id}/items` for exporting a private Team Wrapped playlist (with legacy endpoint fallback).

## Live Game State Machine & WebSockets

Rooms live in memory inside `GameManager` and are addressed by a 6-character PIN using an unambiguous alphabet (`ABCDEFGHJKLMNPQRSTUVWXYZ23456789`).

### Phase Transitions

```text
LOBBY ──► QUESTION_INTRO ──► QUESTION_ACTIVE ──► QUESTION_REVEAL ──► LEADERBOARD ──► PODIUM
                                                       ▲                  │
                                                       └──── next Q ──────┘
```

On the final question, `QUESTION_REVEAL` transitions directly to `PODIUM`.

### WebSocket Endpoints & Protocol

| Endpoint | Auth | Client Messages |
|---|---|---|
| `WS /ws/host/{pin}?token=<host_token>` | Per-room `host_token` | `ping`, `advance`, `reveal_next_clue` (stages 1–3 on Mystery Profile rounds), `end_game` |
| `WS /ws/player/{pin}?token=<reconnect_token>` | Per-player `reconnect_token` | `ping`, `answer` (`option_index` or `numeric_value`) |

- **Anti-spoiler guarantees**: `GameRoom.build_state_payload()` filters every payload by role (`for_host`) and phase. Correct answers, masked track metadata (`spoiler_shield`), and Mystery Profile identity fields are never sent before `QUESTION_REVEAL`.
- **Reconnect design**: Joining via `POST /api/games/{pin}/join` returns a `reconnect_token`. Re-joining or reconnecting with that token restores the player's identity, score, and streak without creating duplicates. Terminal WebSocket close codes are `4401` (invalid token) and `4404` (room not found).

## Development & Testing

```bash
cd backend

# Install dependencies
uv sync

# Run dev server with auto-reload (127.0.0.1:8000)
uv run uvicorn wrapped_quiz.presentation.app:app --host 127.0.0.1 --port 8000 --reload

# Lint
uv run ruff check src tests

# Test suite
uv run pytest -v
```
