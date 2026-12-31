import test from 'node:test';
import assert from 'node:assert/strict';

const sent = [];
globalThis.window = {
  location: { hostname: 'sandbar.test', href: 'https://sandbar.test/?room=ABCD&utm_source=x' },
  addEventListener: () => {},
};
globalThis.document = { createElement: () => ({}), head: { appendChild: (s) => sent.push(s.src) } };

const { initAnalytics, matchResult, trackMatchEnd, trackMatchStart, trackRoomUpdate } = await import(
  '../src/app/analytics.js'
);
const { createMatch } = await import('../src/game/engine.js');

const events = () =>
  (window.dataLayer || []).filter((c) => c[0] === 'event').map((c) => [c[1], c[2]]);
const finished = (state, scores) => ({
  ...state,
  phase: 'match-over',
  players: state.players.map((p, i) => ({ ...p, matchScore: scores[i] })),
});

test('without an ID, nothing loads and nothing is recorded', () => {
  initAnalytics('');
  trackMatchStart(createMatch());
  assert.equal(window.dataLayer, undefined);
  assert.deepEqual(sent, []);
});

test('the script gets commands it can read, and an address without the room code', () => {
  initAnalytics('G-TEST');
  assert.deepEqual(sent, ['https://www.googletagmanager.com/gtag/js?id=G-TEST']);
  const config = window.dataLayer[1];
  assert.equal(Object.prototype.toString.call(config), '[object Arguments]');
  assert.deepEqual([...config], [
    'config',
    'G-TEST',
    { page_location: 'https://sandbar.test/?utm_source=x' },
  ]);
});

test('a finished match counts once, a finished round does not, and names stay out', () => {
  window.dataLayer = [];
  const match = createMatch({ difficulty: 'hard', playerNames: ['Secret', 'AI'] });
  trackMatchStart(match);
  trackMatchEnd({ ...match, phase: 'round-over' });
  trackMatchEnd(finished(match, [40, 10]));
  const about = { mode: 'ai', opponent: 'ai', total_rounds: 3, difficulty: 'hard' };
  assert.deepEqual(events(), [
    ['game_start', about],
    ['game_end', { ...about, result: 'win', duration_sec: 0 }],
  ]);
  assert.ok(!JSON.stringify(events()).includes('Secret'));
});

test('results are from this player\'s side, and shared-device games have none', () => {
  const online = createMatch({ mode: 'pass-and-play' });
  assert.equal(matchResult(finished(online, [5, 9]), { mySeat: 1 }), 'win');
  assert.equal(matchResult(finished(online, [5, 9]), { mySeat: 0 }), 'loss');
  assert.equal(matchResult(finished(online, [5, 5]), { mySeat: 0 }), 'tie');
  assert.equal(matchResult(finished(online, [5, 9])), null);
  assert.equal(matchResult({ ...finished(online, [5, 9]), forfeitedBy: 1 }, { mySeat: 1 }), 'loss');
});

test('online matches count for players who were there, not on reconnecting or watching', () => {
  window.dataLayer = [];
  const state = createMatch({ mode: 'pass-and-play' });
  const lobby = { mySeat: 0, state: null };
  const playing = { mySeat: 0, state };
  const over = { mySeat: 0, state: finished(state, [1, 2]) };
  trackRoomUpdate(null, playing);
  trackRoomUpdate({ ...lobby, mySeat: null }, { ...playing, mySeat: null });
  assert.deepEqual(events(), []);
  trackRoomUpdate(lobby, playing);
  trackRoomUpdate(playing, playing);
  trackRoomUpdate(playing, over);
  trackRoomUpdate(over, over);
  trackRoomUpdate(over, playing);
  assert.deepEqual(events().map(([name]) => name), ['game_start', 'game_end', 'game_start']);
});
