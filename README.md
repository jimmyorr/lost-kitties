# Lost Kitties

Minimal 2-player web adaptation of Reiner Knizia's **Lost Cities** card game.

## Suits

- **Amber** (●)
- **Slate** (■)
- **Crimson** (◆)
- **Emerald** (▲)
- **Cobalt** (+)

## Features

- Standard 60-card deck (3 wager `×` cards + `2–10` per suit), strictly ascending expeditions, same-turn discard lock, `-20` entry cost, `×2 / ×3 / ×4` wager multipliers, and `+20` bonus for `8+` cards.
- Pre-draw undo: take back a play or discard before drawing a card (button or `U` / `Z`).
- Solo vs. AI (**Easy**, **Medium**, or **Hard** — none peek at hidden cards), local **Pass & play**, and **Online multiplayer** powered by Cloudflare Workers & SQLite Durable Objects (`worker/`).
- 3-round matches or single-round games, with per-suit scorecards.
- Mobile-first single-screen game layout (`100dvh`, no scrolling) paired with a card-showcase landing screen and online room lobby.
- Works offline, including the selected card art once it has downloaded.
- Starts on poor connections: returning players get the saved version if the network fails or takes over 3 seconds, and a new version replaces it only once fully downloaded.
- Keyboard shortcuts: `1–8` select card, `P` play to column, `D` discard, `U` / `Z` undo before drawing, `1–5` take discard, `6` / `Space` draw from deck, `S` sort hand, `?` shortcuts help.

## Development

```bash
npm install
npm run dev
npm test           # rules, undo, AI, multiplayer room, themes, saves and shortcuts
npm run build
npm run test:e2e   # browser tests against the production build
```

For local multiplayer testing against the Durable Object worker:

```bash
cd worker && npm install && npm run dev
```

Then open `http://localhost:5173/?server=http://localhost:8787`.

The browser tests need Chromium once: `npx playwright install chromium`.

`src/main.js` holds the game state and actions. Around it, `src/game` has the rules and AI, `src/mp` holds the multiplayer protocol, authoritative room state machine, and WebSocket client, `worker/` runs the Cloudflare Durable Object server, `src/ui` renders and updates the page, and `src/app` handles saves, keyboard, gestures and offline support.

## Deployment

Pull requests run the unit and browser tests (`.github/workflows/test.yml`). Pushes to `main` run the same tests, then build directly from `HEAD` via GitHub Actions (`.github/workflows/deploy.yml`) and deploy `dist/` to GitHub Pages without committing built artifacts. Changes to `worker/`, `src/mp/`, or `src/game/` deploy the Cloudflare Durable Object worker via `.github/workflows/deploy-worker.yml` when `CLOUDFLARE_API_TOKEN` is configured.
