# WrappedButVibed

A live, Kahoot-style **Spotify Wrapped 2026** multiplayer quiz web app built for big screens and room play.

Host a game from your laptop or TV with an embedded Spotify Web Playback SDK player (with **Spoiler Shield** track masking during mystery rounds), while friends and colleagues join from their phones via QR code or a 6-character PIN — nickname only, no player accounts or Spotify logins.

## Features
- **Two ways to collect Wrapped 2026 stats** (kept privately in your database, never in Git):
  - **Shareable Intake Form (`/submit/:token`)**: QR-shareable link with Open/Close toggle and one-click **Purge Data** privacy wipe. Supports Top 5 Songs (+ #1 song play count), Top 5 Artists, Top 5 Genres, Minutes Listened, Top Album, Top Podcast, **Intro Track**, **Listening Age 2.0**, **Sound Status**, **Listening Place**, **Your Year as a Book**, **Top Artist Trading Card** (*Listening Power* 1–1,000 + global rank %), and **Audio Twin** (location + gift song).
  - **CSV / Excel Import (`.csv`, `.xlsx`)**: Upload Microsoft Forms exports with automatic column-mapping preview and row-level validation.
- **Balanced 5-Category Quiz Generator & Studio (`/host/quizzes/:id`)**:
  1. *Mystery Song & Intro Track* (audio rounds with Spoiler Shield + Spotify playlist auto-matching)
  2. *Top Artist Trading Card* (artist + Listening Power & global listener % on reveal)
  3. *Minutes Listened & Listening Age 2.0* (both multiple-choice and closest-guess numeric rounds)
  4. *2026 Vibe Cards* (Sound Status, Listening Place, Year as a Book, Audio Twin)
  5. *Group Superlatives & Top Genres* (most minutes, oldest/youngest Listening Age, highest Listening Power, rarest genre, shared artist overlap)
- **Host-Only Spotify Integration (2026 Web API compliant)**:
  - OAuth Authorization Code + PKCE with encrypted tokens and automatic refresh.
  - Imports host playlists via `GET /me/playlists` and `GET /playlists/{id}/items` (Feb 2026 endpoint) and searches tracks via `GET /search` (`limit <= 10`).
  - Embedded **Spotify Web Playback SDK** on the Big Screen with explicit `player.activateElement()` gesture unlock, chorus start offset (`start_ms`), `account_error` Premium detection, and an **Open in Spotify** manual fallback.
- **Big Screen + Mobile Player Controller**:
  - WebSocket state machine: `LOBBY → QUESTION_INTRO → QUESTION_ACTIVE → QUESTION_REVEAL → LEADERBOARD → PODIUM`.
  - Anti-spoiler payloads (answers and masked track metadata never leave the server before reveal).
  - Reconnect token in `sessionStorage` so mobile screen locks or refreshes keep player identity and score.

## Architecture
- **Backend (`backend/`)**: Python 3.12+ (`uv`), FastAPI, SQLAlchemy 2 (async), Alembic, httpx, openpyxl. Clean Architecture:
  - `src/wrapped_quiz/domain/` — zero framework imports (entities, `QuizGenerator`, `ScoringEngine`, repository/Spotify `Protocol` ports)
  - `src/wrapped_quiz/application/` — `QuizService` and `GameRoom` / `GameManager`
  - `src/wrapped_quiz/infrastructure/` — SQLAlchemy async repos (Neon Postgres in prod, SQLite locally), Spotify PKCE/2026 API client, CSV/XLSX parser, WebSocket hub
  - `src/wrapped_quiz/presentation/` — FastAPI HTTP/WS routers and production React SPA static serving
- **Frontend (`frontend/`)**: React + TypeScript + Vite + Tailwind CSS + `qrcode`.
- **Skills**: Configured with [`DietrichGebert/ponytail`](https://github.com/DietrichGebert/ponytail) (`AGENTS.md`, `.github/skills/ponytail/`) and [`pbakaus/impeccable`](https://github.com/pbakaus/impeccable) (`PRODUCT.md`, `DESIGN.md`, `.github/skills/impeccable/`).

## Local Development

### 1. Configure Environment
```bash
cp .env.example .env
```
By default, leaving `DATABASE_URL` empty uses a local git-ignored SQLite file (`./wrapped_local.db`), and `DEV_HOST_PASSPHRASE=wrapped2026` lets you log into Host Studio immediately without Spotify credentials.

### 2. Run Backend & Frontend
Terminal 1 (Backend on `127.0.0.1:8000`):
```bash
cd backend
uv sync
uv run uvicorn wrapped_quiz.presentation.app:app --host 127.0.0.1 --port 8000 --reload
```

Terminal 2 (Frontend on `127.0.0.1:5173`):
```bash
cd frontend
npm install
npm run dev
```

Open `http://127.0.0.1:5173` in your browser.

### 3. Optional: Spotify Developer Dashboard Setup (Host Playback & Playlists)
> Spotify requires `127.0.0.1` instead of `localhost` for local redirect URIs.

1. Create an app in the [Spotify Developer Dashboard](https://developer.spotify.com/dashboard).
2. Add Redirect URIs:
   - Local: `http://127.0.0.1:8000/api/auth/spotify/callback`
   - Production: `https://<your-render-app>.onrender.com/api/auth/spotify/callback`
3. Check **Web API** and **Web Playback SDK**.
4. Copy Client ID (and Client Secret if configured) into `.env` as `SPOTIFY_CLIENT_ID`, `SPOTIFY_CLIENT_SECRET`, and `SPOTIFY_REDIRECT_URI`.
5. Optionally restrict hosting to specific Spotify user IDs with `HOST_SPOTIFY_IDS=your_spotify_id`.

## Free Hosting & CI/CD (Neon Postgres + Render + GitHub Actions)
1. **Create a free Neon Postgres database**:
   - Create a free project at [neon.tech](https://neon.tech) and copy the pooled connection string (`postgresql://...`). The backend automatically normalizes it for `asyncpg` (`ssl=require`, stripping `channel_binding`).
2. **Deploy the Render Blueprint (`render.yaml`)**:
   - In [render.com](https://render.com), choose **New → Blueprint**, connect this repository, and apply `render.yaml` (targets Frankfurt — `region: frankfurt` / `eu-central-1` — and uses the multi-stage `Dockerfile` to build and serve the React SPA from FastAPI on one origin, with `/api/health` checks).
   - Fill in the environment variables (`APP_SECRET` is auto-generated and `DEV_HOST_PASSPHRASE` stays empty to disable local passphrase login):
     - `DATABASE_URL`: your Neon Postgres connection string
     - `PUBLIC_BASE_URL`: `https://<your-app>.onrender.com`
     - `SPOTIFY_CLIENT_ID`, `SPOTIFY_CLIENT_SECRET`
     - `SPOTIFY_REDIRECT_URI`: `https://<your-app>.onrender.com/api/auth/spotify/callback`
     - `HOST_SPOTIFY_IDS`: your Spotify user ID
   - After the service is created, open **Settings → Deploy Hook** in Render and copy the Deploy Hook URL.
3. **Enable CI/CD auto-deploy on push to `main`**:
   - In GitHub, open **Settings → Secrets and variables → Actions → New repository secret** and add `RENDER_DEPLOY_HOOK_URL` with the Render Deploy Hook URL.
   - `render.yaml` sets `autoDeploy: false` so pushes to `main` are gated by `.github/workflows/ci-deploy.yml` (backend lint/tests, frontend typecheck/build, and Docker build) before triggering a single Render deploy.
4. **Register the production Spotify callback URL**:
   - In the [Spotify Developer Dashboard](https://developer.spotify.com/dashboard), open your app settings and add `https://<your-app>.onrender.com/api/auth/spotify/callback` under **Redirect URIs**.

## Verification Commands
```bash
# Backend lint + tests
cd backend && uv run ruff check src tests && uv run pytest -v

# Frontend typecheck + build + impeccable detector
cd frontend && npm run typecheck && npm run build
npx impeccable detect frontend/src
```