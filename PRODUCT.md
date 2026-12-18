# WrappedButVibed — Product Context

## What it is
WrappedButVibed is a live, room-scale Spotify Wrapped 2026 multiplayer quiz web app. One host collects friends' or colleagues' Spotify Wrapped 2026 stats, auto-generates and edits a multi-round quiz with linked Spotify tracks, and runs it live on a big screen while players answer from their phones.

## Users
1. **Host (Spotify Premium user or local dev host)**: Creates quizzes, shares an intake link/QR (or copies submissions from another quiz), auto-matches or searches Spotify tracks, customizes scoring and questions in Quiz Studio, and drives the Big Screen game + in-browser Spotify playback.
2. **Contestants (room guests on mobile)**: Submit their Wrapped 2026 stats via `/submit/:token` (optional) and join live games via `/join` or QR code using a 6-character PIN and a nickname only. No accounts, emails, or Spotify logins for players.

## Core Surfaces
1. **Home / Entry (`/`)**: Direct split entry — Join a live game with a PIN, or enter Host Studio.
2. **Host Dashboard & Quiz Studio (`/host`, `/host/quizzes/:id`)**: Spotify-inspired desktop studio with sidebar navigation, submission intake management (shareable link/QR, open/close toggle, cross-quiz copy, one-click purge), 6-category quiz generator with automatic Spotify catalog track matching, question editor with Spotify track search + chorus start offset, and scoring settings.
3. **Wrapped 2026 Intake Form (`/submit/:token`)**: Clean mobile-first form for submitting nickname plus Wrapped 2026 stats (Top 5 Songs, Top 5 Artists, Top 5 Genres, Minutes Listened, Top Album, Top Podcast, Intro Track, Listening Age, Sound Status, Listening Place, Year as a Book, Top Artist Trading Card Listening Power & rank %, Audio Twin).
4. **Big Screen Host View (`/host/game/:pin`)**: Projector-legible dark studio broadcast view for 16:9 rooms (10–20 feet away). Shows QR + PIN lobby, live player roster, Spotify Web Playback SDK deck with Spoiler Shield masking during mystery rounds (plus manual "Open in Spotify" fallback), question stage, answer distribution chart on reveal, rank-delta leaderboard, and final podium.
5. **Mobile Player Controller (`/join`, `/join/:pin`)**: Thumb-friendly mobile controller with `sessionStorage` reconnect token, 2×2 high-contrast color-coded answer pads, numeric slider/input for closest-guess rounds, lock-in feedback, and per-round score/rank updates.

## Privacy & Constraints
- Contestant Wrapped data lives only in the configured database (Neon Postgres in production, local SQLite in dev) — never committed to git.
- Players store only a nickname and session scores.
- Anti-spoiler guarantees: correct answers and masked track metadata are never sent to clients before `QUESTION_REVEAL`.
- Free-tier hosting: single multi-stage Docker container on Render + Neon Postgres free tier.
