# Sandbar

A minimal two-player card game about Long Island beaches, for the web and iOS. The rules are based on Reiner Knizia's **Lost Cities**.

It was called Lost Kitties before, so the repo, the saves on players' devices and the multiplayer worker still use that name.

## Store metadata

<!-- Copy-ready text for the App Store listing. Screenshots: `npm run build && node scripts/store-screenshots.js`. -->

### App title

<!-- Max 30 characters. "Sandbar" alone was taken. The name under the icon is still Sandbar. -->

Sandbar: Card Game

### Subtitle

<!-- Max 30 characters -->

For two players, or play solo

### Promotional text

<!-- Max 170 characters. Can change without a new version. -->

Five Long Island beaches, sixty cards and one deck that runs out too soon. Play solo, pass and play, or online with a friend.

### Description

<!-- Max 4,000 characters -->

Sandbar is a quick card game for two. Pick your beaches, play your cards in rising order, and score as much as you can before the deck runs out.

Every beach you start costs 20 points, so choose carefully. Place a bet before your first number to multiply the result, for better or worse. Discard a card you don't need, and your opponent might be waiting for it.

Easy to learn, with a real decision every turn. A round takes a few minutes.

- Solo: Play against the computer at three levels. It never looks at your hidden cards.
- Pass and play: Share one iPhone or iPad with a friend.
- Online: Send a friend a link or a four-letter code. No account needed.
- Match length: Play a single round or best total over three.
- Take-backs: Undo a move until you draw.
- Clear scoring: See what every beach is worth as you play.
- Light and dark: Follows your device, or choose one.
- Offline: Solo and pass and play need no connection.

Choose your side of Long Island, New York:

- South Shore: Lido, Tobay, Kismet, Mastic and Orient
- North Shore: Sands Point, Oyster Bay, Cold Spring, Caumsett and Northport

### Links

- Privacy policy: https://sandbar.cowneck.com/privacy.html
- Support: https://sandbar.cowneck.com

### Keywords

<!-- Max 100 characters, no spaces after commas -->

two player,strategy,duel,offline,online,friends,long island,beach,surf,summer,tabletop,quick,1v1

## Suits

Five beaches, west to east. Players choose an area in Settings, which changes the names, symbols and colors on their device only. Names are in `src/game/areas.js` and `src/game/constants.js`, symbols in `src/art/suitIcons.js`, colors in `src/style.css`.

South Shore, the default:

- **Lido** (umbrella)
- **Tobay** (surfboard)
- **Kismet** (lighthouse)
- **Mastic** (shell)
- **Orient** (ferry)

North Shore:

- **Sands Point** (lighthouse)
- **Oyster Bay** (oyster)
- **Cold Spring** (whale)
- **Caumsett** (horse)
- **Northport** (lobster)

## Features

- Standard 60-card deck (3 wager `×` cards + `2–10` per suit), strictly ascending expeditions, same-turn discard lock, `-20` entry cost, `×2 / ×3 / ×4` wager multipliers, and `+20` bonus for `8+` cards.
- Pre-draw undo: take back a play or discard before drawing a card (button or `U` / `Z`).
- Solo vs. AI (**Easy**, **Medium**, or **Hard** — none peek at hidden cards), local **Pass & play**, and **Online multiplayer** powered by Cloudflare Workers & SQLite Durable Objects (`worker/`).
- 3-round matches or single-round games, with per-suit scorecards.
- Mobile-first single-screen game layout (`100dvh`, no scrolling) paired with a card-showcase landing screen and online room lobby.
- Works offline.
- Starts on poor connections: returning players get the saved version if the network fails or takes over 3 seconds, and a new version replaces it only once fully downloaded.
- Keyboard shortcuts: `1–8` select card, `P` play to column, `D` discard, `U` / `Z` undo before drawing, `1–5` take discard, `6` / `Space` draw from deck, `S` sort hand, `?` shortcuts help.

## Development

```bash
npm install
npm run dev
npm test           # rules, undo, AI, multiplayer room, saves and shortcuts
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

## iOS app

The iOS app is the web build wrapped with [Capacitor](https://capacitorjs.com) (`ios/`, `capacitor.config.json`, bundle ID `com.cowneck.sandbar`). `src/app/native.js` holds what it does differently from the web app: status bar, haptics, keeping the screen on, keyboard, a backup of saves, and invite links that open the web app. On phones, dialogs are bottom sheets that pull down to close (`src/ui/sheet.js`). The iPhone app is portrait only; iPad rotates.

```bash
npm run ios   # build, sync and open Xcode (needs a Mac)
```

Pull requests that touch the packaging build the app for the simulator and keep screenshots (`.github/workflows/ios.yml`). Installed apps update later than the web app, so changes to the multiplayer protocol should keep working with older versions.

### Release from GitHub Actions

1. In the Actions tab, run **Release** on `main` and pick the version bump and store delivery. Use **TestFlight only** until the App Store listing is filled in.
2. The workflow (`.github/workflows/release.yml`) runs the tests, bumps the version, commits "Release x.y.z", tags `vx.y.z` and pushes to `main`, then builds, signs and uploads to TestFlight with fastlane (`fastlane/Fastfile`) and creates a GitHub Release.
3. With **Submit for App Store review**, it also submits the build for review. The app goes live automatically once Apple approves it.

If the `ios` job is cancelled after 15 minutes, GitHub had no Mac free. Use **Re-run failed jobs** on that run rather than starting a new release.

Release notes come from the `## x.y.z` entry in `RELEASE_NOTES.md`. If there is none, Gemini writes one from the commits since the last release.

One-time setup: register the bundle ID and create the app in App Store Connect, and set these repo secrets (the same ones Counters and Chill Flight use):

- `ASC_KEY_ID`, `ASC_ISSUER_ID`, `ASC_KEY_P8`: an App Store Connect API key (Admin role)
- `IOS_DIST_CERT_P12_BASE64`, `IOS_DIST_CERT_PASSWORD`: the Apple Distribution certificate, exported from Keychain as a .p12
- `GEMINI_API_KEY` (optional): a Gemini API key, for release notes

## Analytics

`src/app/analytics.js` counts matches started and finished, online rooms, setting changes and rules opens. The website sends them to Google Analytics, only from its live address and only once `GA_MEASUREMENT_ID` is filled in. The app sends the same events through Firebase Analytics, which needs `GoogleService-Info.plist` in `ios/App/App/` (and in the Xcode project's resources); without that file the app sends nothing. Names and room codes are never sent, and the app is built without Apple's advertising ID.

## Deployment

Pull requests run the unit and browser tests (`.github/workflows/test.yml`). Pushes to `main` run the same tests, then build directly from `HEAD` via GitHub Actions (`.github/workflows/deploy.yml`) and deploy `dist/` to GitHub Pages without committing built artifacts. Changes to `worker/`, `src/mp/`, or `src/game/` deploy the Cloudflare Durable Object worker via `.github/workflows/deploy-worker.yml` when `CLOUDFLARE_API_TOKEN` is configured.
