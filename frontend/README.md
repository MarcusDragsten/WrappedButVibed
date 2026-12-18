# Frontend

React + TypeScript SPA for WrappedButVibed. Covers the Host Dashboard, Quiz Studio, Big Screen broadcast view, mobile Player Controller, Wrapped intake form, and Team Wrapped views.

For visual tokens, typography, color palette, and layout rules, see [`DESIGN.md`](../DESIGN.md).

## Tech Stack

| Concern | Implementation |
|---|---|
| UI & routing | React 19, TypeScript 5.8, React Router 7 |
| Build & styling | Vite 8, Tailwind CSS 4 (`@tailwindcss/vite`) |
| Utilities | `lucide-react` (icons), `qrcode` (lobby & intake QR codes) |
| Testing | Node built-in test runner (`node:test`) against TypeScript utility modules |

## Routes & Pages

Defined in `src/App.tsx`:

| Route | Page | Audience | Purpose |
|---|---|---|---|
| `/` | `HomePage` | Everyone | Split entry: join a live game by PIN or open Host Studio |
| `/submit/:token` | `IntakePage` | Contestants | Mobile-first Spotify Wrapped 2026 stats submission form |
| `/wrapped/:token` | `SharedTeamWrappedPage` | Everyone | Public read-only Team Wrapped view when host enables sharing |
| `/host` | `HostDashboardPage` | Host | Spotify OAuth / dev passphrase login and quiz management |
| `/host/quizzes/:quizId` | `QuizStudioPage` | Host | Intake link/QR, CSV/XLSX import, copy submissions across quizzes, Data Check audit/unify, question generator & editor, scoring config |
| `/host/quizzes/:quizId/wrapped` | `TeamWrappedPage` | Host | Team Wrapped analytics, share-link toggle, Office Mixtape resolver, private Spotify playlist export |
| `/host/game/:pin` | `HostGamePage` | Big Screen | Projector-legible live game stage, Spotify player deck, countdown SFX, reveal charts, leaderboard, podium |
| `/join`, `/join/:pin` | `PlayerPage` | Contestants | Mobile controller with `sessionStorage` reconnect, 2×2 color+shape pads, numeric guess input, live score/rank |

## Key Directories

```text
src/
├── api/         # Typed HTTP client (client.ts)
├── components/  # SpotifyPlayerDeck, SpotifyTrackPicker, MysteryProfileCard,
│                # SubmissionAuditPanel, CopySubmissionsModal, QrCodeBox, AnswerShape, ConfirmDialog
├── hooks/       # useSpotifyPlayer (shared Web Playback SDK store)
├── pages/       # Route-level views
├── types/       # Domain & API TypeScript models (models.ts)
└── utils/       # Pure helpers: countdownSfx, spotifyPlayback, wsReconnect,
                 # submissionAudit, profileClues, teamWrappedCharts, copySubmissions, hostCountdown
```

## Spotify Web Playback SDK & Spoiler Shield

Implemented in `src/hooks/useSpotifyPlayer.ts`, `src/components/SpotifyPlayerDeck.tsx`, and `src/utils/spotifyPlayback.ts`:

- **Shared player singleton**: Managed via `useSyncExternalStore` so the SDK player survives route transitions without dropping the device. Uses `BroadcastChannel` (`wbv-spotify-player`) to coordinate across tabs and a short unmount grace timer so fast navigation does not disconnect mid-game.
- **Browser audio unlock & playback**: Calls `player.activateElement()` on explicit host interaction, starts tracks at their configured chorus offset (`start_ms`), and automatically reconnects if the Spotify device goes stale.
- **Graceful fallbacks**: Detects `account_error` (non-Premium accounts) and surfaces a clear status plus an **Open in Spotify** manual link for any track.
- **Spoiler Shield**: During active mystery rounds (`spoiler_shield: true`), the Big Screen deck masks track title, artist, and album art (backed by server-side payload masking) until `QUESTION_REVEAL`.

## Web Audio Countdown & Timer SFX

Implemented in `src/utils/countdownSfx.ts`:

- Synthesizes all audio cues directly with the browser **Web Audio API** — no external audio assets required.
- Plays distinct tones for the intro countdown (`3, 2, 1, GO`) and the final 5 seconds of an active question timer (soft ticks at 5–4s, accented ticks at 3–1s, and a time-up cue at 0s), deduplicated across polling intervals.
- Unlocks `AudioContext` on host interaction and persists the host mute preference in `localStorage` under `wbv_countdown_sfx_muted`.

## WebSocket Reconnect

Implemented in `src/utils/wsReconnect.ts`:

- Sends a `ping` keepalive every 25 seconds.
- Reconnects with exponential backoff and bounded jitter (`250ms`–`5000ms`), stopping immediately on terminal close codes (`4401` unauthorized, `4404` room not found).
- On mobile, `PlayerPage` stores the player's `reconnect_token` in `sessionStorage` so screen locks and page refreshes rejoin seamlessly with score intact.

## Development, Build & Testing

The Vite dev server runs on `http://127.0.0.1:5173` and proxies `/api` and `/ws` to `http://127.0.0.1:8000` (see `vite.config.ts`).

```bash
cd frontend

# Install dependencies
npm install

# Run dev server (127.0.0.1:5173)
npm run dev

# Type-check
npm run typecheck

# Production build (outputs to frontend/dist)
npm run build

# Run frontend unit tests (Node 22+)
node --test tests/*.test.mjs
```
