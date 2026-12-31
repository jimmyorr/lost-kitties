import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import {
  SUIT_IDS,
  GAME_MODES,
  AI_DIFFICULTIES,
  AI_DIFFICULTY_ORDER,
  normalizeDifficulty,
  PHASES,
} from '../src/game/constants.js';
import {
  createDeck,
  createMatch,
  scoreExpedition,
  canPlayToExpedition,
  playCardToExpedition,
  discardCard,
  canUndoPlay,
  undoPlay,
  canDrawFromDiscard,
  drawFromDeck,
  drawFromDiscard,
  startNextRound,
  finalizeRound,
  forfeitMatch,
  getMatchWinner,
  shuffle,
} from '../src/game/engine.js';
import { chooseAIPlay, chooseAIDraw, createAIObservation } from '../src/game/ai.js';

function seededRng(seed = 42) {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

describe('Sandbar deck & initial deal', () => {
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
    assert.equal(match.difficulty, AI_DIFFICULTIES.MEDIUM);
  });

  it('normalizes all 3 difficulty levels and legacy saved values', () => {
    assert.deepEqual(AI_DIFFICULTY_ORDER, ['easy', 'medium', 'hard']);
    assert.equal(normalizeDifficulty('easy'), AI_DIFFICULTIES.EASY);
    assert.equal(normalizeDifficulty('medium'), AI_DIFFICULTIES.MEDIUM);
    assert.equal(normalizeDifficulty('hard'), AI_DIFFICULTIES.HARD);
    assert.equal(normalizeDifficulty('casual'), AI_DIFFICULTIES.EASY);
    assert.equal(normalizeDifficulty('clever'), AI_DIFFICULTIES.HARD);
    assert.equal(normalizeDifficulty('unknown'), AI_DIFFICULTIES.MEDIUM);

    const legacyEasy = createMatch({ mode: GAME_MODES.AI, difficulty: 'casual' }, seededRng(2));
    assert.equal(legacyEasy.difficulty, AI_DIFFICULTIES.EASY);
    assert.equal(legacyEasy.players[1].name, 'AI (Easy)');

    const legacyHard = createMatch({ mode: GAME_MODES.AI, difficulty: 'clever' }, seededRng(3));
    assert.equal(legacyHard.difficulty, AI_DIFFICULTIES.HARD);
    assert.equal(legacyHard.players[1].name, 'AI (Hard)');
  });

  it('sorts hands by suit, then by value, on the first deal and the next round', () => {
    const rng = seededRng(11);
    const inOrder = (hand) => {
      const keys = hand.map((c) => SUIT_IDS.indexOf(c.suit) * 100 + c.value);
      assert.deepEqual(keys, [...keys].sort((a, b) => a - b));
    };
    const match = createMatch({ mode: GAME_MODES.AI }, rng);
    match.players.forEach((p) => inOrder(p.hand));

    const next = startNextRound(finalizeRound({ ...match, deck: [] }), rng);
    next.players.forEach((p) => inOrder(p.hand));
  });
});

describe('Sandbar official scoring rules', () => {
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

  it('forbids immediately drawing back the card you just discarded and tracks public roundEvents', () => {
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

    // Drawing from deck succeeds, passes turn to player 1, and records NO hidden card identity
    state = drawFromDeck(state);
    assert.equal(state.activePlayer, 1);
    assert.equal(state.phase, PHASES.PLAY);
    const deckDrawEvent = state.roundEvents[state.roundEvents.length - 1];
    assert.equal(deckDrawEvent.type, 'draw-deck');
    assert.equal(deckDrawEvent.cardId, null);
    assert.equal(deckDrawEvent.suit, null);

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

    // Player 0's fair observation now publicly knows Player 1 took `card` from discard
    const obsForP0 = createAIObservation(state, 0);
    assert.equal(obsForP0.knownOppHand.some((c) => c.id === card.id), true);
  });

  it('undoes a play or discard before drawing, restoring hand, piles, events, and lock state', () => {
    const start = createMatch({ mode: GAME_MODES.PASS_AND_PLAY }, seededRng(13));
    assert.equal(canUndoPlay(start), false);

    // Undo an expedition play
    const cardA = start.players[0].hand[0];
    const afterPlay = playCardToExpedition(start, cardA.id);
    assert.equal(canUndoPlay(afterPlay), true);
    const undonePlay = undoPlay(afterPlay);
    assert.equal(undonePlay.phase, PHASES.PLAY);
    assert.equal(canUndoPlay(undonePlay), false);
    assert.deepEqual(undonePlay.players[0].hand, start.players[0].hand);
    assert.deepEqual(undonePlay.players[0].expeditions, start.players[0].expeditions);
    assert.deepEqual(undonePlay.roundEvents, start.roundEvents);
    assert.equal(undonePlay.lastBoardMove, start.lastBoardMove);
    assert.deepEqual(undonePlay.lastAction, start.lastAction);

    // Undo a discard (and verify discard lock clears)
    const afterDiscard = discardCard(undonePlay, cardA.id);
    assert.equal(afterDiscard.justDiscardedSuit, cardA.suit);
    assert.equal(canUndoPlay(afterDiscard), true);
    const undoneDiscard = undoPlay(afterDiscard);
    assert.equal(undoneDiscard.phase, PHASES.PLAY);
    assert.equal(undoneDiscard.justDiscardedSuit, null);
    assert.equal(undoneDiscard.justDiscardedCardId, null);
    assert.deepEqual(undoneDiscard.discards, start.discards);
    assert.deepEqual(undoneDiscard.players[0].hand, start.players[0].hand);
    assert.deepEqual(undoneDiscard.roundEvents, start.roundEvents);

    // Once a card is drawn, undo is no longer allowed
    const afterDraw = drawFromDeck(afterDiscard);
    assert.equal(canUndoPlay(afterDraw), false);
    assert.throws(() => undoPlay(afterDraw), /Cannot undo/);
  });
});

describe('AI fairness (zero cheating) & decision quality', () => {
  it('strips hidden deck and opponent hand cards in createAIObservation', () => {
    const state = createMatch({ mode: GAME_MODES.AI, difficulty: AI_DIFFICULTIES.HARD }, seededRng(21));
    const obs = createAIObservation(state, 1);

    assert.equal('deck' in obs, false);
    assert.equal('oppHand' in obs, false);
    assert.equal(obs.deckCount, state.deck.length);
    assert.equal(obs.oppHandCount, state.players[0].hand.length);
    assert.equal(obs.knownOppHand.length, 0);
    // Unseen pool = deck (44) + unknown opponent hand (8) = 52
    assert.equal(obs.unseenCards.length, 52);
  });

  for (const difficulty of AI_DIFFICULTY_ORDER) {
    it(`never cheats on ${difficulty}: decisions are 100% invariant to hidden deck & opponent hand permutations`, () => {
      const dealRng = seededRng(101);
      let state = createMatch({ mode: GAME_MODES.AI, difficulty, totalRounds: 1 }, dealRng);

      // Advance 14 half-turns into a realistic midgame with discards and expeditions
      const simRng = seededRng(202);
      for (let t = 0; t < 14 && state.phase === PHASES.PLAY; t++) {
        const play = chooseAIPlay(state, simRng);
        state =
          play.action === 'play'
            ? playCardToExpedition(state, play.cardId)
            : discardCard(state, play.cardId);
        const draw = chooseAIDraw(state, simRng);
        state =
          draw.source === 'discard'
            ? drawFromDiscard(state, draw.suit)
            : drawFromDeck(state);
      }

      const aiIdx = state.activePlayer;
      const oppIdx = 1 - aiIdx;
      const obs = createAIObservation(state, aiIdx);
      const knownOppIds = new Set(obs.knownOppHand.map((c) => c.id));

      // Separate opponent's truly hidden cards from publicly known discard pickups
      const oppKnownCards = state.players[oppIdx].hand.filter((c) => knownOppIds.has(c.id));
      const oppHiddenCards = state.players[oppIdx].hand.filter((c) => !knownOppIds.has(c.id));

      // Pool all hidden cards (deck + unknown opponent hand) and reshuffle them completely differently
      const hiddenPool = [...state.deck, ...oppHiddenCards];
      const reshuffled = shuffle(hiddenPool, seededRng(9999));
      const altOppHand = [...oppKnownCards, ...reshuffled.slice(0, oppHiddenCards.length)];
      const altDeck = reshuffled.slice(oppHiddenCards.length);

      // Sanity check that hidden state really changed
      assert.notDeepEqual(
        altDeck.map((c) => c.id),
        state.deck.map((c) => c.id)
      );

      const altState = {
        ...state,
        deck: altDeck,
        players: state.players.map((p, idx) => (idx === oppIdx ? { ...p, hand: altOppHand } : p)),
      };

      // PLAY phase must produce identical output given the same RNG
      const playA = chooseAIPlay(state, seededRng(777));
      const playB = chooseAIPlay(altState, seededRng(777));
      assert.deepEqual(playA, playB);

      // Advance both identically into DRAW phase and verify DRAW decision is also identical
      const drawStateA =
        playA.action === 'play'
          ? playCardToExpedition(state, playA.cardId)
          : discardCard(state, playA.cardId);
      const drawStateB =
        playB.action === 'play'
          ? playCardToExpedition(altState, playB.cardId)
          : discardCard(altState, playB.cardId);

      const drawA = chooseAIDraw(drawStateA, seededRng(888));
      const drawB = chooseAIDraw(drawStateB, seededRng(888));
      assert.deepEqual(drawA, drawB);
    });
  }

  for (const difficulty of [AI_DIFFICULTIES.MEDIUM, AI_DIFFICULTIES.HARD]) {
    it(`draws the final deck card immediately when ahead (${difficulty}) to lock in the round win`, () => {
      const base = createMatch({ mode: GAME_MODES.AI, difficulty }, seededRng(9));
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
  }

  it('breaks unproductive discard-swap stall cycles cleanly across all levels', () => {
    for (const difficulty of AI_DIFFICULTY_ORDER) {
      const base = createMatch({ mode: GAME_MODES.AI, difficulty }, seededRng(33));
      const stalled = {
        ...base,
        activePlayer: 1,
        phase: PHASES.DRAW,
        deck: [
          { id: 'calico-2', suit: 'calico', type: 'number', value: 2 },
          { id: 'calico-3', suit: 'calico', type: 'number', value: 3 },
        ],
        discards: {
          ...base.discards,
          orange: [{ id: 'orange-10', suit: 'orange', type: 'number', value: 10 }],
        },
        roundEvents: [
          { player: 0, type: 'discard', suit: 'orange', cardId: 'orange-10', cardType: 'number', value: 10 },
          { player: 0, type: 'draw-discard', suit: 'void', cardId: 'void-2', cardType: 'number', value: 2 },
          { player: 1, type: 'discard', suit: 'void', cardId: 'void-2', cardType: 'number', value: 2 },
          { player: 1, type: 'draw-discard', suit: 'calico', cardId: 'calico-4', cardType: 'number', value: 4 },
        ],
      };
      const draw = chooseAIDraw(stalled, seededRng(33));
      assert.deepEqual(draw, { source: 'deck' });
    }
  });

  it('never discards an immediately playable next card in a started expedition (Medium & Hard)', () => {
    for (const difficulty of [AI_DIFFICULTIES.MEDIUM, AI_DIFFICULTIES.HARD]) {
      const base = createMatch({ mode: GAME_MODES.AI, difficulty }, seededRng(42));
      const pos = {
        ...base,
        activePlayer: 1,
        phase: PHASES.PLAY,
        players: [
          base.players[0],
          {
            ...base.players[1],
            hand: [
              { id: 'orange-3', suit: 'orange', type: 'number', value: 3 },
              { id: 'orange-7', suit: 'orange', type: 'number', value: 7 },
              { id: 'orange-9', suit: 'orange', type: 'number', value: 9 },
              { id: 'ragdoll-5', suit: 'ragdoll', type: 'number', value: 5 },
              { id: 'ragdoll-8', suit: 'ragdoll', type: 'number', value: 8 },
              { id: 'ragdoll-10', suit: 'ragdoll', type: 'number', value: 10 },
              { id: 'tuxedo-6', suit: 'tuxedo', type: 'number', value: 6 },
              { id: 'tuxedo-9', suit: 'tuxedo', type: 'number', value: 9 },
            ],
            expeditions: {
              ...base.players[1].expeditions,
              orange: [{ id: 'orange-2', suit: 'orange', type: 'number', value: 2 }],
              ragdoll: [{ id: 'ragdoll-w1', suit: 'ragdoll', type: 'wager', value: 0, wagerIndex: 1 }],
            },
          },
        ],
      };

      for (let seed = 1; seed <= 30; seed++) {
        const move = chooseAIPlay(pos, seededRng(seed));
        assert.notDeepEqual(
          move,
          { action: 'discard', cardId: 'orange-3' },
          `${difficulty} AI (seed ${seed}) should never discard orange-3 on top of orange-2`
        );
      }
    }
  });
});

describe('Full simulated AI vs AI 3-round matches across all 3 levels', () => {
  for (const difficulty of AI_DIFFICULTY_ORDER) {
    it(`plays an entire 3-round match (${difficulty}) cleanly to MATCH_OVER with zero illegal moves`, () => {
      const seedMap = { easy: 54321, medium: 24680, hard: 12345 };
      const rng = seededRng(seedMap[difficulty]);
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

describe('Forfeit', () => {
  it('ends the match on either turn as a loss, whatever the score', () => {
    const match = createMatch({ totalRounds: 3 }, seededRng(7));
    match.players[0].matchScore = 90;
    const over = forfeitMatch(match, 0);
    assert.equal(over.phase, PHASES.MATCH_OVER);
    assert.equal(over.roundHistory.length, 1);
    assert.equal(over.players[0].matchScore, 90);
    assert.equal(getMatchWinner(over), 1);
    assert.equal(getMatchWinner(forfeitMatch(match, 1)), 0);
    assert.throws(() => forfeitMatch(over, 0));
  });

  it('between rounds, does not score the finished round twice', () => {
    const between = finalizeRound(createMatch({ totalRounds: 3 }, seededRng(7)));
    assert.equal(between.phase, PHASES.ROUND_OVER);
    const over = forfeitMatch(between, 1);
    assert.equal(over.phase, PHASES.MATCH_OVER);
    assert.equal(over.roundHistory.length, 1);
  });
});
