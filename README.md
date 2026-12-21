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
- Solo vs. AI (**Easy**, **Medium**, or **Hard** — none peek at hidden cards) and local **Pass & play**.
- 3-round matches or single-round games, with per-suit scorecards.
- Mobile-first single-screen layout (`100dvh`, no scrolling).
- Keyboard shortcuts: `1–8` select card, `E` play to expedition, `D` discard, `Space` draw from deck.

## Development

```bash
npm install
npm run dev
npm test
npm run build
```

## Deployment

Pushes to `main` build directly from `HEAD` via GitHub Actions (`.github/workflows/deploy.yml`) and deploy `dist/` to GitHub Pages without committing built artifacts.
