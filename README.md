# WrappedButVibed

> A live, Kahoot-style **Spotify Wrapped 2026** multiplayer quiz for big screens and room play.

Host a game from a laptop or TV with embedded Spotify playback while friends and colleagues join from their phones via QR code or a 6-character PIN — nickname only, no player accounts or Spotify logins.

---

## How It Works

| Step | What happens |
|---|---|
| **1. Collect** | Share a mobile intake link/QR, import a `.csv`/`.xlsx` form export, or copy submissions from an existing quiz. |
| **2. Curate** | Clean up typos and spelling variants with **Data Check**, auto-generate a balanced quiz, link Spotify tracks, and tune timers or scoring. |
| **3. Play live** | Put the Big Screen on a TV or projector with **Spoiler Shield** audio playback while players answer from their phones. |
| **4. Share** | Review group listening stats in **Team Wrapped**, toggle a public share link, or export the group's #1 songs to a Spotify playlist. |

## Highlights

- **Private, flexible intake** — Shareable `/submit/:token` form with Open/Close toggle and one-click **Purge Data**, CSV/Excel column-mapping importer, and cross-quiz submission copying. Stats stay in your database, never in Git.
- **Data Check** — Surfaces fuzzy spelling variants, formatting hints, and cross-language matches across submissions so you can unify them before generating questions.
- **6-category Quiz Studio** — Generates multiple-choice and closest-guess numeric rounds (Mystery Song & Intro Track, Top Artist Trading Card, Minutes & Listening Age, 2026 Vibe Cards, Group Superlatives & Genres, plus finale **Mystery Profile Boss Rounds** with 3-stage progressive clues).
- **Big Screen broadcast** — Embedded Spotify Web Playback SDK with **Spoiler Shield** track masking, chorus start offsets, synthesized Web Audio countdown & timer SFX, and an Open in Spotify fallback.
- **Mobile player controller** — Color- and shape-encoded answer pads, numeric sliders, anti-spoiler payloads, and automatic reconnect across screen locks or refreshes.
- **Shareable Team Wrapped** — Group listening totals, rankings, Explorer vs. Repeater archetypes, Audio Twin world map, shareable `/wrapped/:token` link, and private Spotify playlist export.

---

## Quick Start

Requires **Python 3.12+** ([`uv`](https://docs.astral.sh/uv/)) and **Node.js 22+**.

### 1. Create `.env`

```bash
cp .env.example .env
```

Works out of the box with local SQLite (`./wrapped_local.db`) and `DEV_HOST_PASSPHRASE=wrapped2026` — no Spotify credentials required to explore locally.

### 2. Start Backend & Frontend

```bash
# Terminal 1 — Backend (http://127.0.0.1:8000)
cd backend
uv sync
uv run uvicorn wrapped_quiz.presentation.app:app --host 127.0.0.1 --port 8000 --reload
```

```bash
# Terminal 2 — Frontend (http://127.0.0.1:5173)
cd frontend
npm install
npm run dev
```

Open **`http://127.0.0.1:5173`** in your browser. For Spotify playback, playlists, or production hosting, see [`docs/deployment.md`](docs/deployment.md).

---

## Documentation

| Document | Contents |
|---|---|
| [`backend/README.md`](backend/README.md) | Clean Architecture, database & migrations, Spotify OAuth/2026 API, WebSocket game state machine, backend tests |
| [`frontend/README.md`](frontend/README.md) | React/Vite stack, routes & pages, Spotify Web Playback SDK & Spoiler Shield, Web Audio SFX, frontend tests |
| [`docs/deployment.md`](docs/deployment.md) | Spotify Developer Dashboard setup, environment variables, Neon Postgres + Render + GitHub Actions CI/CD |
| [`PRODUCT.md`](PRODUCT.md) | Product context, user roles, core surfaces, and privacy constraints |
| [`DESIGN.md`](DESIGN.md) | Visual direction, typography, color tokens, and layout guidelines |
