import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import { SUIT_IDS, GAME_MODES, AI_DIFFICULTIES, PHASES } from '../src/game/constants.js';
import {
  createDeck,
  createMatch,
  scoreExpedition,
  canPlayToExpedition,
  playCardToExpedition,
  discardCard,
  canDrawFromDiscard,
  drawFromDeck,
  drawFromDiscard,
  startNextRound,
  finalizeRound,
} from '../src/game/engine.js';
import { chooseAIPlay, chooseAIDraw } from '../src/game/ai.js';

function seededRng(seed = 42) {
  let s = seed;
  return () => {
    s = (s * 1664525 + 1013904223) % 4294967296;
    return s / 4294967296;
  };
}

describe('Lost Kitties deck & initial deal', () => {
  it('creates an authentic 60-card deck (5 suits × 12 cards)', () => {
    const deck = createDeck();
    assert.equal(deck.length, 60);
    for (const suit of SUIT_IDS) {
      const suitCards = deck.filter((c) => c.suit === suit);
      assert.equal(suitCards.length, 12);
      assert.equal(suitCards.filter((c) => c.type === 'wager').length, 3);
      assert.deepEqual(
        suitCards
          .filter((c) => c.type === 'number')
          .map((c) => c.value),
        [2, 3, 4, 5, 6, 7, 8, 9, 10]
      );
    }
  });

  it('deals 8 cards to each player and 44 to the draw deck', () => {
    const match = createMatch({ mode: GAME_MODES.AI }, seededRng(1));
    assert.equal(match.players[0].hand.length, 8);
    assert.equal(match.players[1].hand.length, 8);
    assert.equal(match.deck.length, 44);
    assert.equal(match.phase, PHASES.PLAY);
  });

  it('respects sortBy preference on initial deal and next round', () => {
    const rng = seededRng(11);
    const match = createMatch({ mode: GAME_MODES.AI, sortBy: 'value' }, rng);
    const values0 = match.players[0].hand.map((c) => c.value);
    assert.deepEqual(values0, [...values0].sort((a, b) => a - b));

    const ended = finalizeRound({ ...match, deck: [] });
    const next = startNextRound(ended, rng, 'value');
    const nextValues = next.players[0].hand.map((c) => c.value);
    assert.deepEqual(nextValues, [...nextValues].sort((a, b) => a - b));
  });
});

describe('Lost Kitties official scoring rules', () => {
  it('scores an unstarted expedition as 0', () => {
    const s = scoreExpedition([]);
    assert.equal(s.started, false);
    assert.equal(s.total, 0);
  });

  it('applies -20 base cost and wager multipliers (including negative scores)', () => {
    // 1 wager only -> (-20) * 2 = -40
    const onlyWager = scoreExpedition([{ type: 'wager', value: 0 }]);
    assert.equal(onlyWager.total, -40);
    assert.equal(onlyWager.multiplier, 2);

    // 2 wagers + 5 + 9 -> (-20 + 14) * 3 = -18
    const negWithTwo = scoreExpedition([
      { type: 'wager', value: 0 },
      { type: 'wager', value: 0 },
      { type: 'number', value: 5 },
      { type: 'number', value: 9 },
    ]);
    assert.equal(negWithTwo.total, -18);
  });

  it('adds unmultiplied +20 bonus when an expedition reaches 8+ cards (wagers count)', () => {
    // 1 wager + [2,3,4,5,6,8,9] = 8 cards, sum = 37 -> (-20 + 37) * 2 + 20 = 54
    const cards = [
      { type: 'wager', value: 0 },
      ...[2, 3, 4, 5, 6, 8, 9].map((value) => ({ type: 'number', value })),
    ];
    const s = scoreExpedition(cards);
    assert.equal(s.count, 8);
    assert.equal(s.cardSum, 37);
    assert.equal(s.multiplier, 2);
    assert.equal(s.bonus, 20);
    assert.equal(s.total, 54);
  });
});

describe('Ascending order, lastBoardMove & same-turn discard lock', () => {
  it('enforces wagers before numbers and strictly ascending numbers', () => {
    const w1 = { id: 'orange-w1', suit: 'orange', type: 'wager', value: 0 };
    const w2 = { id: 'orange-w2', suit: 'orange', type: 'wager', value: 0 };
    const c4 = { id: 'orange-4', suit: 'orange', type: 'number', value: 4 };
    const c7 = { id: 'orange-7', suit: 'orange', type: 'number', value: 7 };
    const c6 = { id: 'orange-6', suit: 'orange', type: 'number', value: 6 };

    assert.equal(canPlayToExpedition(w1, []), true);
    assert.equal(canPlayToExpedition(w2, [w1]), true);
    assert.equal(canPlayToExpedition(c4, [w1]), true);
    assert.equal(canPlayToExpedition(w2, [c4]), false);
    assert.equal(canPlayToExpedition(c7, [c4]), true);
    assert.equal(canPlayToExpedition(c6, [c4, c7]), false);
    assert.equal(canPlayToExpedition(c4, [c4]), false);
  });

  it('forbids immediately drawing back the card you just discarded and tracks lastBoardMove', () => {
    let state = createMatch({ mode: GAME_MODES.AI }, seededRng(7));
    const card = state.players[0].hand[0];

    state = discardCard(state, card.id);
    assert.equal(state.phase, PHASES.DRAW);
    assert.deepEqual(state.lastBoardMove, {
      destination: 'discard',
      player: 0,
      suit: card.suit,
      cardId: card.id,
    });
    assert.equal(canDrawFromDiscard(state, card.suit), false);
    assert.throws(() => drawFromDiscard(state, card.suit));

    // Drawing from deck succeeds and passes turn to player 1
    state = drawFromDeck(state);
    assert.equal(state.activePlayer, 1);
    assert.equal(state.phase, PHASES.PLAY);

    // Next player CAN draw that discarded card after playing something else
    const p1Card = state.players[1].hand.find((c) => c.suit !== card.suit) || state.players[1].hand[0];
    state = playCardToExpedition(state, p1Card.id);
    assert.deepEqual(state.lastBoardMove, {
      destination: 'expedition',
      player: 1,
      suit: p1Card.suit,
      cardId: p1Card.id,
    });
    assert.equal(canDrawFromDiscard(state, card.suit), true);
    state = drawFromDiscard(state, card.suit);
    assert.equal(state.players[1].hand.some((c) => c.id === card.id), true);
  });
});

describe('AI decision quality & endgame rules', () => {
  it('draws the final deck card immediately when ahead to lock in the round win', () => {
    const base = createMatch({ mode: GAME_MODES.AI, difficulty: AI_DIFFICULTIES.CLEVER }, seededRng(9));
    const endgame = {
      ...base,
      activePlayer: 1,
      phase: PHASES.DRAW,
      deck: [{ id: 'calico-2', suit: 'calico', type: 'number', value: 2 }],
      discards: {
        ...base.discards,
        orange: [{ id: 'orange-10', suit: 'orange', type: 'number', value: 10 }],
      },
      players: [
        { ...base.players[0], expeditions: { ...base.players[0].expeditions } },
        {
          ...base.players[1],
          expeditions: {
            ...base.players[1].expeditions,
            orange: [
              { id: 'orange-6', suit: 'orange', type: 'number', value: 6 },
              { id: 'orange-7', suit: 'orange', type: 'number', value: 7 },
              { id: 'orange-8', suit: 'orange', type: 'number', value: 8 },
              { id: 'orange-9', suit: 'orange', type: 'number', value: 9 },
            ],
          },
        },
      ],
    };

    const draw = chooseAIDraw(endgame, seededRng(9));
    assert.deepEqual(draw, { source: 'deck' });
  });
});

describe('Full simulated AI vs AI 3-round match', () => {
  for (const difficulty of [AI_DIFFICULTIES.CASUAL, AI_DIFFICULTIES.CLEVER]) {
    it(`plays an entire 3-round match (${difficulty}) cleanly to MATCH_OVER with zero illegal moves`, () => {
      const rng = seededRng(difficulty === AI_DIFFICULTIES.CLEVER ? 12345 : 54321);
      let state = createMatch(
        {
          mode: GAME_MODES.AI,
          difficulty,
          totalRounds: 3,
        },
        rng
      );

      let safety = 0;
      while (state.phase !== PHASES.MATCH_OVER && safety < 500) {
        safety += 1;
        if (state.phase === PHASES.ROUND_OVER) {
          state = startNextRound(state, rng);
          continue;
        }

        const playMove = chooseAIPlay(state, rng);
        state =
          playMove.action === 'play'
            ? playCardToExpedition(state, playMove.cardId)
            : discardCard(state, playMove.cardId);

        const drawMove = chooseAIDraw(state, rng);
        state =
          drawMove.source === 'discard'
            ? drawFromDiscard(state, drawMove.suit)
            : drawFromDeck(state);
      }

      assert.equal(state.phase, PHASES.MATCH_OVER);
      assert.equal(state.roundHistory.length, 3);
      assert.equal(
        state.players[0].matchScore,
        state.roundHistory.reduce((s, r) => s + r.scores[0], 0)
      );
      assert.equal(
        state.players[1].matchScore,
        state.roundHistory.reduce((s, r) => s + r.scores[1], 0)
      );
    });
  }
});
