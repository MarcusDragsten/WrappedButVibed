# WrappedButVibed — Design System

## Aesthetic Direction
**Late-night vinyl broadcast studio meets Spotify Wrapped.** High-contrast obsidian charcoal surfaces (`#0B0D0E`, `#14171A`, `#1D2226`) grounded by solid structural borders and crisp off-white typography (`#F5F7F5`), punctuated by signature Spotify Acid Green (`#1ED760`) and warm editorial Wrapped accents: Tangerine (`#FF6B2B`), Amber Gold (`#F5B82E`), Cobalt (`#3B82F6`), and Crimson Coral (`#E84545`).

No purple-to-blue gradients, no neon cyan glows, no floating radial halos, no nested card-in-card boxes, no decorative eyebrow chips or gradient text. Hierarchy comes from strong typographic scale, generous asymmetric rhythm, and flat high-contrast broadcast blocks.

## Typography
- **Display**: `'Bricolage Grotesque', sans-serif` — bold, expressive geometric grotesque for room-scale questions, PINs, titles, and podium names.
- **Body / UI**: `'DM Sans', sans-serif` — crisp, legible humanist sans for studio controls, forms, and player pads.
- **Mono / Tabular**: `'JetBrains Mono', monospace` — fixed-width numerals for 6-character PINs, countdown timers, minutes listened, and scores (`font-variant-numeric: tabular-nums`).

### Type Scale
- `12px` (`0.75rem`) — compact metadata, form hints, secondary timestamps
- `14px` (`0.875rem`) — secondary labels, table rows, badges, helper text
- `16px` (`1rem`) — primary body copy, inputs, buttons
- `20px` (`1.25rem`) — section headings, studio panel titles
- `24px` (`1.5rem`) — page subheadings, player pad labels
- `32px` (`2rem`) — page titles, score counters
- `44px` (`2.75rem`) — Big Screen question headlines
- `64px` (`4rem`) — Big Screen PIN display & podium callouts

Line height: `1.5` for body copy, `1.15` for display headings. Body paragraphs capped at `65ch`.

## Color Palette
- **Canvas / Ground**: `#0B0D0E`
- **Surface Primary**: `#14171A`
- **Surface Elevated**: `#1D2226`
- **Border Subtle**: `#2A3137`
- **Border Strong**: `#3D474F`
- **Text Primary**: `#F5F7F5`
- **Text Secondary**: `#B3BDB8`
- **Text Muted**: `#8B9690`
- **Brand Primary (Spotify Acid Green)**: `#1ED760` (hover `#19C255`, ink on brand `#071A0D`)
- **Accent Tangerine**: `#FF6B2B` (ink `#140903`)
- **Accent Amber Gold**: `#F5B82E` (ink `#1A1202`)
- **Accent Cobalt**: `#3B82F6` (ink `#FFFFFF`)
- **Accent Crimson Coral**: `#E84545` (ink `#FFFFFF`)
- **Answer Pad Colors (Kahoot-style 4-way, color + shape encoded for accessibility)**:
  - Option A (Triangle): `#E84545`
  - Option B (Diamond): `#3B82F6`
  - Option C (Circle): `#F5B82E` (dark ink `#1A1202`)
  - Option D (Square): `#1ED760` (dark ink `#071A0D`)
- **Success**: `#1ED760`
- **Warning**: `#F5B82E`
- **Danger**: `#E84545`

## Radius Scale
- `4px` — compact badges, tags
- `8px` — inputs, buttons, table rows
- `12px` — primary panels, answer pads, player deck
- `16px` — Big Screen stage frames, modal dialogs
- `9999px` — pills, avatars, playback scrubber controls

## Spacing & Layout
- Base unit `4px`; deliberate contrast between tight internal groupings (`8px` / `12px`) and open section breaks (`32px` / `48px` / `64px`).
- Never nest bordered cards inside bordered cards; use hairline dividers (`#2A3137`) and background shifts instead.
- All bordered or filled containers use at least `16px` padding (`p-4` or `p-6`).
- Motion uses exponential deceleration (`cubic-bezier(0.16, 1, 0.3, 1)`), never bounce/elastic, and respects `prefers-reduced-motion`.
