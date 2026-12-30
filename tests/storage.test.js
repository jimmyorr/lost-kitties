import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import { GAME_MODES, PHASES } from '../src/game/constants.js';
import {
  createMatch,
  discardCard,
  drawFromDeck,
  finalizeRound,
  playCardToExpedition,
} from '../src/game/engine.js';
import { isValidSave, restoreSetup } from '../src/app/storage.js';

const reload = (state) => JSON.parse(JSON.stringify(state));

describe('Saved match validation', () => {
  it('accepts a match at every stage', () => {
    const start = createMatch({ mode: GAME_MODES.PASS_AND_PLAY });
    const played = playCardToExpedition(start, start.players[0].hand[0].id);
    const drawn = drawFromDeck(played);
    const discarded = discardCard(drawn, drawn.players[1].hand[0].id);
    for (const state of [start, played, drawn, discarded]) {
      assert.equal(isValidSave(reload(state)), true);
    }
    assert.equal(isValidSave(reload(finalizeRound(discarded))), true);
  });

  it('accepts older saves without the newer optional fields', () => {
    const { roundEvents, lastBoardMove, ...older } = reload(createMatch());
    assert.equal(isValidSave(older), true);
  });

  it('rejects damaged saves', () => {
    const good = createMatch();
    const [first, second] = good.players;
    const damaged = {
      nothing: null,
      list: [],
      'empty players': { players: [{}, {}], discards: {} },
      'unknown phase': { ...good, phase: 'nap' },
      'unknown mode': { ...good, mode: 'online' },
      'bad active player': { ...good, activePlayer: 2 },
      'missing deck': { ...good, deck: undefined },
      'missing card': { ...good, deck: good.deck.slice(1) },
      'duplicated card': { ...good, deck: [...good.deck.slice(1), good.deck[1]] },
      'altered card': { ...good, deck: [{ ...good.deck[0], value: 99 }, ...good.deck.slice(1)] },
      'empty card': { ...good, deck: [null, ...good.deck.slice(1)] },
      'missing expeditions': { ...good, players: [{ ...first, expeditions: {} }, second] },
      'card in the wrong pile': {
        ...good,
        deck: good.deck.slice(1),
        discards: {
          ...good.discards,
          [good.deck[0].suit === 'orange' ? 'void' : 'orange']: [good.deck[0]],
        },
      },
      'finished round without a score': { ...good, phase: PHASES.ROUND_OVER },
    };
    for (const [name, state] of Object.entries(damaged)) {
      assert.equal(isValidSave(state), false, name);
    }
  });
});

describe('Start screen choices', () => {
  const match = { mode: GAME_MODES.PASS_AND_PLAY, difficulty: 'hard', totalRounds: 1 };

  it('restores the last choices over the last match', () => {
    const setup = { mode: 'online', difficulty: 'easy', totalRounds: 3 };
    assert.deepEqual(restoreSetup(setup, match), setup);
  });

  it('falls back to the last match', () => {
    assert.deepEqual(restoreSetup(undefined, match), match);
    assert.deepEqual(restoreSetup({ mode: 'nap', totalRounds: 7 }, match), match);
  });
});
