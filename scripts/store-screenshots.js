// Makes the App Store screenshots from the built web app: node scripts/store-screenshots.js [out dir] [shot name]
// Run `npm run build` first. Writes iPhone 6.9" (1320x2868) and iPad 13" (2064x2752) images.
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { chromium } from '@playwright/test';
import { GAME_MODES, PHASES } from '../src/game/constants.js';
import {
  createMatch,
  playCardToExpedition,
  discardCard,
  drawFromDeck,
  drawFromDiscard,
  scorePlayerExpeditions,
} from '../src/game/engine.js';
import { chooseAIPlay, chooseAIDraw } from '../src/game/ai.js';
import { getSuitIconSvg } from '../src/art/suitIcons.js';
import { SAVE_KEY, PREFS_KEY } from '../src/app/storage.js';

const root = path.join(import.meta.dirname, '..');
const dist = path.join(root, 'dist');
const out = path.resolve(process.argv[2] || path.join(root, 'build/screenshots'));

function seededRng(seed) {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Play the AI against itself until `done(state)` or the round ends. */
function simulate(seed, done) {
  const rng = seededRng(seed);
  let state = createMatch({ mode: GAME_MODES.AI, difficulty: 'hard', totalRounds: 3 }, rng);
  while (state.phase === PHASES.PLAY && !done(state)) {
    const play = chooseAIPlay(state, rng);
    state = (play.action === 'play' ? playCardToExpedition : discardCard)(state, play.cardId);
    const draw = chooseAIDraw(state, rng);
    state = draw.source === 'discard' ? drawFromDiscard(state, draw.suit) : drawFromDeck(state);
  }
  return state;
}

/** The first deal where you are doing well, so that the board looks lively. */
function findGame(done, good) {
  for (let seed = 1; seed < 400; seed += 1) {
    const state = simulate(seed, done);
    if (good(state)) return state;
  }
  throw new Error('No deal fits');
}

const total = (state, player) => scorePlayerExpeditions(state.players[player].expeditions).total;
const worst = (state) =>
  Math.min(...Object.values(scorePlayerExpeditions(state.players[0].expeditions).bySuit).map((b) => b.total));
const midgame = findGame(
  (s) => s.deck.length <= 12 && s.activePlayer === 0,
  (s) => s.phase === PHASES.PLAY && total(s, 0) > 25 && total(s, 0) > total(s, 1) && total(s, 1) > -20 && worst(s) > -25
);
const roundOver = findGame(
  () => false,
  (s) => s.roundHistory[0]?.scores[0] > 40 && s.roundHistory[0].scores[1] > 0 && s.roundHistory[0].scores[0] > s.roundHistory[0].scores[1]
);

const SHOTS = [
  { name: '1-game', title: 'Five beaches.\nTwo players.', suit: 'orange', bg: '#ddeff0', state: midgame },
  { name: '2-home', title: 'Solo, side by side\nor online', suit: 'tuxedo', bg: '#fbeedb' },
  { name: '3-scores', title: 'Scores\nat a glance', suit: 'calico', bg: '#e0f0e6', state: roundOver },
  { name: '4-dark', title: 'Easy on the eyes\nafter sunset', suit: 'ragdoll', bg: '#1b2a41', state: midgame, dark: true },
];
const wanted = SHOTS.filter((shot) => !process.argv[3] || shot.name === process.argv[3]);
const DEVICES = [
  { id: 'iphone', width: 1320, height: 2868, app: { width: 402, height: 790 }, frame: 1080, head: 104, top: 150 },
  { id: 'ipad', width: 2064, height: 2752, app: { width: 820, height: 954 }, frame: 1720, head: 128, top: 150 },
];

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml' };
const server = http.createServer((req, res) => {
  const name = new URL(req.url, 'http://x').pathname;
  const file = path.join(dist, name === '/' ? 'index.html' : name);
  if (!file.startsWith(dist) || !fs.existsSync(file)) return res.writeHead(404).end();
  res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream' });
  return res.end(fs.readFileSync(file));
});
await new Promise((ready) => server.listen(0, '127.0.0.1', ready));
const url = `http://127.0.0.1:${server.address().port}/`;

fs.mkdirSync(out, { recursive: true });
const browser = await chromium.launch();
try {
  for (const device of DEVICES) {
    const shoot = async (shot) => {
      const context = await browser.newContext({
        viewport: device.app,
        deviceScaleFactor: device.frame / device.app.width,
        colorScheme: shot.dark ? 'dark' : 'light',
        hasTouch: true,
        isMobile: true,
        serviceWorkers: 'block',
      });
      await context.addInitScript(
        ([saveKey, prefsKey, state]) => {
          localStorage.setItem(prefsKey, '{"soundEnabled":false}');
          if (state) localStorage.setItem(saveKey, state);
        },
        [SAVE_KEY, PREFS_KEY, shot.state ? JSON.stringify(shot.state) : null]
      );
      const page = await context.newPage();
      await page.goto(url);
      await page.waitForTimeout(900);
      await page.evaluate(() => document.activeElement?.blur());
      const image = (await page.screenshot()).toString('base64');
      await context.close();

      const frame = await browser.newPage({ viewport: { width: device.width, height: device.height } });
      const ink = shot.dark ? '#f8fafc' : '#27272a';
      await frame.setContent(`<style>
        * { margin: 0; box-sizing: border-box; }
        body { height: ${device.height}px; background: ${shot.bg}; color: ${ink}; font-family: Inter, system-ui, sans-serif;
          display: flex; flex-direction: column; align-items: center; overflow: hidden; padding-top: ${device.top}px; }
        svg { width: ${device.head * 1.15}px; height: ${device.head * 1.15}px; opacity: 0.85; }
        h1 { font-size: ${device.head}px; line-height: 1.12; letter-spacing: -0.03em; font-weight: 800; text-align: center;
          white-space: pre-line; margin: 28px 0 90px; }
        img { width: ${device.frame + 32}px; border: 16px solid ${shot.dark ? '#05070b' : '#fff'}; border-radius: 76px;
          box-shadow: 0 30px 90px #0003; }
      </style>${getSuitIconSvg(shot.suit)}<h1>${shot.title}</h1><img src="data:image/png;base64,${image}">`);
      await frame.waitForTimeout(200);
      await frame.screenshot({ path: path.join(out, `${device.id}-${shot.name}.png`) });
      await frame.close();
    };
    await Promise.all(wanted.map(shoot));
  }
} finally {
  await browser.close();
  server.close();
}
console.log(`Wrote ${wanted.length * DEVICES.length} screenshots to ${out}`);
