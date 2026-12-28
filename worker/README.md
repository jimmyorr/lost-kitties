# Lost Kitties multiplayer worker

Authoritative Cloudflare Worker + SQLite-backed Durable Object (`LostKittiesRoom`) for online 2-player Lost Kitties matches.

## Architecture

- **One Durable Object per room code** (`ROOMS` binding, SQLite storage, Cloudflare Workers Free plan compatible).
- **Authoritative rules & hidden-card redaction:** the full match state lives exclusively inside the Durable Object. Every connected WebSocket receives a strictly redacted state (`redactStateForViewer`) so the draw deck order and the opponent's hand never cross the wire.
- **Pre-draw undo:** the active player can undo their play or discard before taking a card (during `PHASES.DRAW`, before any hidden information is revealed).
- **Hibernation:** rooms use the WebSocket Hibernation API and edge auto-response for keep-alive pings (`{"type":"ping"}` -> `{"type":"pong"}`), so idle rooms sleep at zero CPU cost.
- **Reconnect & spectator support:** each claimed seat receives a secret token stored in `localStorage` so reloads or dropped mobile connections reclaim the exact seat mid-game. Extra visitors watch live with both hands hidden.
- **Optional AI seat:** the host can toggle Seat 2 to an AI opponent (Easy / Medium / Hard), driven by Durable Object Alarms.

## Local development

```bash
cd worker
npm install
npm run dev
```

Then open Lost Kitties locally with `?server=http://localhost:8787` (for example `http://localhost:5173/?server=http://localhost:8787`).

## Deploy to Cloudflare

```bash
cd worker
npx wrangler login
npm run deploy
```

Default worker URL expected by the client: `https://lost-kitties-mp.jimmyorr.workers.dev` (configurable via `VITE_MP_URL` or `?server=` on localhost). Pushes to `main` touching `worker/**`, `src/mp/**`, or `src/game/**` also deploy automatically via `.github/workflows/deploy-worker.yml` when `CLOUDFLARE_API_TOKEN` is set in repository secrets.
