# Setup & Deployment

Configuration guide for Spotify OAuth, environment variables, and free-tier production hosting on **Neon Postgres**, **Render**, and **GitHub Actions**.

## Spotify Developer Dashboard Setup

Spotify credentials are optional for local development (you can use `DEV_HOST_PASSPHRASE` instead), but required for playlist import, track search, Team Wrapped playlist export, and embedded Big Screen playback (embedded playback requires a **Spotify Premium** host account).

> **Important:** Spotify rejects `localhost` as a redirect URI. Always use `127.0.0.1` for local development.

1. Create an app in the [Spotify Developer Dashboard](https://developer.spotify.com/dashboard).
2. Under **APIs used**, check **Web API** and **Web Playback SDK**.
3. Under **Redirect URIs**, add the URLs you need:
   - Local: `http://127.0.0.1:8000/api/auth/spotify/callback`
   - Production: `https://<your-render-app>.onrender.com/api/auth/spotify/callback`
4. Copy the **Client ID** (and **Client Secret** if configured) into `.env` (locally) or Render environment variables (in production).
5. Optionally set `HOST_SPOTIFY_IDS` to a comma-separated list of Spotify user IDs allowed to sign in as a host.

## Environment Variables

Copy `.env.example` to `.env` for local runs. In production, Render injects these via `render.yaml`.

| Variable | Default / Local | Production | Purpose |
|---|---|---|---|
| `DATABASE_URL` | Empty (`./wrapped_local.db`) | Neon Postgres URL | SQLite locally; Neon Postgres in prod (auto-normalized to `postgresql+asyncpg://` with `ssl=require`) |
| `APP_SECRET` | `dev-change-me-...` | Auto-generated in Render | Derives the Fernet key for encrypting stored Spotify tokens and PKCE state |
| `PUBLIC_BASE_URL` | `http://127.0.0.1:8000` | `https://<app>.onrender.com` | Public backend origin; `https://` enables `Secure` session cookies |
| `FRONTEND_URL` | `http://127.0.0.1:5173` | Unused (SPA served by FastAPI) | CORS origin and OAuth callback redirect target during local Vite dev |
| `SPOTIFY_CLIENT_ID` | Empty | Spotify App Client ID | Enables Spotify OAuth PKCE login and Web API features |
| `SPOTIFY_CLIENT_SECRET` | Empty | Spotify App Client Secret | Optional confidential client secret sent on token exchange/refresh |
| `SPOTIFY_REDIRECT_URI` | `http://127.0.0.1:8000/api/auth/spotify/callback` | `https://<app>.onrender.com/api/auth/spotify/callback` | Must match a Redirect URI in the Spotify Developer Dashboard |
| `HOST_SPOTIFY_IDS` | Empty (any Spotify user) | Comma-separated user IDs | Restricts which Spotify accounts can log in as host |
| `HOST_SIGNUP_CODE` | Empty (open signup) | Optional shared invite code | When set, new Host Account registrations must enter this invite code |
| `DEV_HOST_PASSPHRASE` | `wrapped2026` | Empty `""` (disabled) | Local fallback passphrase login when Spotify OAuth is not configured |
| `STATIC_DIR` | Auto-detected `frontend/dist` | `/app/frontend/dist` (in Docker) | Directory containing the built React SPA served by FastAPI |

## Production Hosting (Neon Postgres + Render)

WrappedButVibed runs as a single multi-stage Docker container (`Dockerfile`): stage 1 builds the React SPA with Node 22, and stage 2 runs Python 3.13 + FastAPI serving `/api`, `/ws`, and the static frontend on one origin.

### 1. Create a Neon Postgres Database

1. Create a free project at [neon.tech](https://neon.tech).
2. Copy the pooled Postgres connection string (`postgresql://...`).
3. No manual URL rewriting is needed — `normalize_database_url()` in `backend/src/wrapped_quiz/infrastructure/config.py` converts it to `postgresql+asyncpg://`, maps `sslmode` to `ssl=require`, and strips `channel_binding`.

### 2. Deploy the Render Blueprint

1. In [render.com](https://render.com), choose **New → Blueprint**, connect this repository, and apply [`render.yaml`](../render.yaml).
   - Configured for **Frankfurt (`eu-central-1`)**, free plan, Docker runtime, `/api/health` health check, and `autoDeploy: false` (so GitHub Actions gates deploys).
2. Fill in the prompted environment variables (`APP_SECRET` is auto-generated and `DEV_HOST_PASSPHRASE` stays empty to disable passphrase login):
   - `DATABASE_URL`
   - `PUBLIC_BASE_URL`
   - `SPOTIFY_CLIENT_ID`, `SPOTIFY_CLIENT_SECRET`, `SPOTIFY_REDIRECT_URI`
   - `HOST_SPOTIFY_IDS`
3. After the service is created, open **Settings → Deploy Hook** in Render and copy the Deploy Hook URL.
4. Register `https://<your-app>.onrender.com/api/auth/spotify/callback` in the Spotify Developer Dashboard.

> Database tables and additive column/index migrations run automatically on startup in `backend/src/wrapped_quiz/infrastructure/db.py`.

## CI/CD with GitHub Actions

Defined in [`.github/workflows/ci-deploy.yml`](../.github/workflows/ci-deploy.yml):

1. In GitHub, go to **Settings → Secrets and variables → Actions → New repository secret** and add `RENDER_DEPLOY_HOOK_URL` with the Render Deploy Hook URL.
2. Every pull request and push to `main` runs the **`verify`** job:
   - Backend: `uv sync --frozen`, `uv run ruff check src tests`, `uv run pytest -v`
   - Frontend: `npm ci`, `npm run typecheck`, `npm run build`
   - Container: `docker build .`
3. On pushes to `main` (or manual `workflow_dispatch`), once `verify` passes, the **`deploy`** job triggers a single Render deploy via the hook.
