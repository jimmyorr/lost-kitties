import {
  SUIT_IDS,
  HAND_SIZE,
  WAGER_COUNT_PER_SUIT,
  MIN_CARD_VALUE,
  MAX_CARD_VALUE,
  EXPEDITION_COST,
  EXPEDITION_BONUS_THRESHOLD,
  EXPEDITION_BONUS_POINTS,
  GAME_MODES,
  AI_DIFFICULTIES,
  normalizeDifficulty,
  getAIPlayerName,
  PHASES,
} from './constants.js';

/**
 * Create an ordered 60-card Sandbar deck (5 suits × 12 cards).
 */
export function createDeck() {
  const deck = [];
  for (const suit of SUIT_IDS) {
    for (let w = 1; w <= WAGER_COUNT_PER_SUIT; w++) {
      deck.push({
        id: `${suit}-w${w}`,
        suit,
        type: 'wager',
        value: 0,
        wagerIndex: w,
      });
    }
    for (let v = MIN_CARD_VALUE; v <= MAX_CARD_VALUE; v++) {
      deck.push({
        id: `${suit}-${v}`,
        suit,
        type: 'number',
        value: v,
      });
    }
  }
  return deck;
}

/**
 * Fisher-Yates shuffle returning a new array. Accepts injectable rng for deterministic tests.
 */
export function shuffle(items, rng = Math.random) {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

/**
 * Create empty suit-keyed piles object.
 */
export function createEmptyPiles() {
  const piles = {};
  for (const suit of SUIT_IDS) {
    piles[suit] = [];
  }
  return piles;
}

/**
 * Sort a hand by suit, then by ascending value within each suit.
 */
export function sortHand(hand) {
  return [...hand].sort((a, b) => {
    const suitDiff = SUIT_IDS.indexOf(a.suit) - SUIT_IDS.indexOf(b.suit);
    if (suitDiff !== 0) return suitDiff;
    if (a.value !== b.value) return a.value - b.value;
    return (a.wagerIndex || 0) - (b.wagerIndex || 0);
  });
}

/**
 * Calculate the score breakdown for a single expedition column.
 */
export function scoreExpedition(cards) {
  if (!cards || cards.length === 0) {
    return {
      started: false,
      count: 0,
      wagers: 0,
      multiplier: 1,
      cardSum: 0,
      base: 0,
      subtotal: 0,
      bonus: 0,
      total: 0,
    };
  }

  let wagers = 0;
  let cardSum = 0;
  for (const card of cards) {
    if (card.type === 'wager') {
      wagers += 1;
    } else {
      cardSum += card.value;
    }
  }

  const multiplier = 1 + wagers;
  const base = cardSum - EXPEDITION_COST;
  const subtotal = base * multiplier;
  const bonus = cards.length >= EXPEDITION_BONUS_THRESHOLD ? EXPEDITION_BONUS_POINTS : 0;
  const total = subtotal + bonus;

  return {
    started: true,
    count: cards.length,
    wagers,
    multiplier,
    cardSum,
    base,
    subtotal,
    bonus,
    total,
  };
}

/**
 * Calculate total score across all 5 expeditions for a player.
 */
export function scorePlayerExpeditions(expeditions) {
  const bySuit = {};
  let total = 0;
  for (const suit of SUIT_IDS) {
    const breakdown = scoreExpedition(expeditions[suit]);
    bySuit[suit] = breakdown;
    total += breakdown.total;
  }
  return { bySuit, total };
}

/**
 * Check if playing `card` onto `expeditionCards` is legal under the ascending rules.
 */
export function canPlayToExpedition(card, expeditionCards) {
  if (!expeditionCards || expeditionCards.length === 0) {
    return true;
  }
  const topCard = expeditionCards[expeditionCards.length - 1];
  if (card.type === 'wager') {
    // Wagers can only be played before any numbered cards are placed.
    return topCard.type === 'wager';
  }
  // Numbered cards must be strictly higher than the previous numbered card (wagers have value 0).
  return card.value > topCard.value;
}

/**
 * Get the highest value currently in an expedition (0 if empty or only wagers).
 */
export function getExpeditionTopValue(expeditionCards) {
  if (!expeditionCards || expeditionCards.length === 0) return 0;
  return expeditionCards[expeditionCards.length - 1].value;
}

/**
 * Preview score delta if `card` is played onto `expeditionCards`.
 */
export function previewPlayDelta(card, expeditionCards) {
  const before = scoreExpedition(expeditionCards).total;
  const after = scoreExpedition([...expeditionCards, card]).total;
  return {
    before,
    after,
    delta: after - before,
  };
}

/**
 * Create initial match state and deal Round 1.
 */
export function createMatch(options = {}, rng = Math.random) {
  const mode = options.mode || GAME_MODES.AI;
  const difficulty = normalizeDifficulty(options.difficulty || AI_DIFFICULTIES.MEDIUM);
  const totalRounds = options.totalRounds || 3;
  const playerNames = options.playerNames || (
    mode === GAME_MODES.AI
      ? ['You', getAIPlayerName(difficulty)]
      : ['Player 1', 'Player 2']
  );

  const match = {
    mode,
    difficulty,
    totalRounds,
    round: 1,
    startingPlayer: 0,
    roundHistory: [],
    players: [
      {
        id: 0,
        name: playerNames[0],
        isAI: false,
        matchScore: 0,
        hand: [],
        expeditions: createEmptyPiles(),
      },
      {
        id: 1,
        name: playerNames[1],
        isAI: mode === GAME_MODES.AI,
        matchScore: 0,
        hand: [],
        expeditions: createEmptyPiles(),
      },
    ],
    deck: [],
    discards: createEmptyPiles(),
    roundEvents: [],
    activePlayer: 0,
    phase: PHASES.PLAY,
    turnNumber: 1,
    justDiscardedSuit: null,
    justDiscardedCardId: null,
    lastAction: null,
    lastBoardMove: null,
    awaitingPass: false,
  };

  return dealRound(match, rng);
}

/**
 * Deal a fresh round (mutates a shallow-cloned match cleanly and returns it).
 */
export function dealRound(state, rng = Math.random) {
  const shuffled = shuffle(createDeck(), rng);
  const hand0 = shuffled.splice(0, HAND_SIZE);
  const hand1 = shuffled.splice(0, HAND_SIZE);

  return {
    ...state,
    deck: shuffled,
    discards: createEmptyPiles(),
    roundEvents: [],
    players: state.players.map((p, idx) => ({
      ...p,
      hand: sortHand(idx === 0 ? hand0 : hand1),
      expeditions: createEmptyPiles(),
    })),
    activePlayer: state.startingPlayer,
    phase: PHASES.PLAY,
    turnNumber: 1,
    justDiscardedSuit: null,
    justDiscardedCardId: null,
    lastBoardMove: null,
    pendingUndo: null,
    lastAction: {
      type: 'deal',
      round: state.round,
      text: `Round ${state.round} dealt — ${state.players[state.startingPlayer].name} ${state.players[state.startingPlayer].name === 'You' ? 'go' : 'goes'} first.`,
    },
    awaitingPass: state.mode === GAME_MODES.PASS_AND_PLAY,
  };
}

/**
 * Play a card from the active player's hand onto their expedition column.
 */
export function playCardToExpedition(state, cardId) {
  if (state.phase !== PHASES.PLAY) {
    throw new Error(`Cannot play card during phase "${state.phase}"`);
  }

  const playerIdx = state.activePlayer;
  const player = state.players[playerIdx];
  const cardIdx = player.hand.findIndex((c) => c.id === cardId);
  if (cardIdx === -1) {
    throw new Error(`Card "${cardId}" is not in active player's hand`);
  }

  const card = player.hand[cardIdx];
  const currentExp = player.expeditions[card.suit];
  if (!canPlayToExpedition(card, currentExp)) {
    throw new Error(`Card "${cardId}" cannot be played onto ${card.suit} expedition`);
  }

  const nextHand = player.hand.filter((c) => c.id !== cardId);
  const nextExpeditions = {
    ...player.expeditions,
    [card.suit]: [...currentExp, card],
  };

  const nextPlayers = state.players.map((p, i) =>
    i === playerIdx ? { ...p, hand: nextHand, expeditions: nextExpeditions } : p
  );

  const prevEvents = Array.isArray(state.roundEvents) ? state.roundEvents : [];

  return {
    ...state,
    players: nextPlayers,
    roundEvents: [
      ...prevEvents,
      {
        player: playerIdx,
        type: 'play',
        suit: card.suit,
        cardId: card.id,
        cardType: card.type,
        value: card.value,
      },
    ],
    phase: PHASES.DRAW,
    justDiscardedSuit: null,
    justDiscardedCardId: null,
    pendingUndo: {
      player: playerIdx,
      action: 'play',
      card,
      prevLastBoardMove: state.lastBoardMove ?? null,
      prevLastAction: state.lastAction ?? null,
    },
    lastBoardMove: {
      destination: 'expedition',
      player: playerIdx,
      suit: card.suit,
      cardId: card.id,
    },
    lastAction: {
      type: 'play',
      player: playerIdx,
      card,
      suit: card.suit,
      destination: 'expedition',
      reachedBonus: nextExpeditions[card.suit].length === EXPEDITION_BONUS_THRESHOLD,
      text: `${player.name} played ${formatCardLabel(card)}.`,
    },
  };
}

/**
 * Discard a card from the active player's hand onto the matching center discard pile.
 */
export function discardCard(state, cardId) {
  if (state.phase !== PHASES.PLAY) {
    throw new Error(`Cannot discard card during phase "${state.phase}"`);
  }

  const playerIdx = state.activePlayer;
  const player = state.players[playerIdx];
  const card = player.hand.find((c) => c.id === cardId);
  if (!card) {
    throw new Error(`Card "${cardId}" is not in active player's hand`);
  }

  const nextHand = player.hand.filter((c) => c.id !== cardId);
  const nextPlayers = state.players.map((p, i) =>
    i === playerIdx ? { ...p, hand: nextHand } : p
  );
  const nextDiscards = {
    ...state.discards,
    [card.suit]: [...state.discards[card.suit], card],
  };
  const prevEvents = Array.isArray(state.roundEvents) ? state.roundEvents : [];

  return {
    ...state,
    players: nextPlayers,
    discards: nextDiscards,
    roundEvents: [
      ...prevEvents,
      {
        player: playerIdx,
        type: 'discard',
        suit: card.suit,
        cardId: card.id,
        cardType: card.type,
        value: card.value,
      },
    ],
    phase: PHASES.DRAW,
    justDiscardedSuit: card.suit,
    justDiscardedCardId: card.id,
    pendingUndo: {
      player: playerIdx,
      action: 'discard',
      card,
      prevLastBoardMove: state.lastBoardMove ?? null,
      prevLastAction: state.lastAction ?? null,
    },
    lastBoardMove: {
      destination: 'discard',
      player: playerIdx,
      suit: card.suit,
      cardId: card.id,
    },
    lastAction: {
      type: 'discard',
      player: playerIdx,
      card,
      suit: card.suit,
      destination: 'discard',
      text: `${player.name} discarded ${formatCardLabel(card)}.`,
    },
  };
}

/**
 * Whether the active player can undo their play/discard before drawing a card.
 * No hidden information has been revealed yet during PHASES.DRAW.
 */
export function canUndoPlay(state) {
  if (!state || state.phase !== PHASES.DRAW) return false;
  const pending = state.pendingUndo;
  if (!pending || pending.player !== state.activePlayer) return false;
  const card = pending.card;
  if (!card || !card.id || !card.suit) return false;

  if (pending.action === 'play') {
    const exp = state.players?.[state.activePlayer]?.expeditions?.[card.suit];
    return Array.isArray(exp) && exp.length > 0 && exp[exp.length - 1]?.id === card.id;
  }
  if (pending.action === 'discard') {
    const pile = state.discards?.[card.suit];
    return Array.isArray(pile) && pile.length > 0 && pile[pile.length - 1]?.id === card.id;
  }
  return false;
}

/**
 * Take back the active player's play or discard before they draw a card.
 */
export function undoPlay(state) {
  if (!canUndoPlay(state)) {
    throw new Error('Cannot undo right now');
  }

  const playerIdx = state.activePlayer;
  const player = state.players[playerIdx];
  const { action, card, prevLastBoardMove, prevLastAction } = state.pendingUndo;
  const restoredHand = sortHand([...player.hand, card]);

  let nextPlayers;
  let nextDiscards = state.discards;

  if (action === 'play') {
    const nextExpeditions = {
      ...player.expeditions,
      [card.suit]: player.expeditions[card.suit].slice(0, -1),
    };
    nextPlayers = state.players.map((p, i) =>
      i === playerIdx ? { ...p, hand: restoredHand, expeditions: nextExpeditions } : p
    );
  } else {
    nextDiscards = {
      ...state.discards,
      [card.suit]: state.discards[card.suit].slice(0, -1),
    };
    nextPlayers = state.players.map((p, i) =>
      i === playerIdx ? { ...p, hand: restoredHand } : p
    );
  }

  const prevEvents = Array.isArray(state.roundEvents) ? state.roundEvents : [];
  const lastEvent = prevEvents[prevEvents.length - 1];
  const nextEvents =
    lastEvent &&
    lastEvent.player === playerIdx &&
    lastEvent.type === action &&
    lastEvent.cardId === card.id
      ? prevEvents.slice(0, -1)
      : prevEvents;

  return {
    ...state,
    players: nextPlayers,
    discards: nextDiscards,
    roundEvents: nextEvents,
    phase: PHASES.PLAY,
    justDiscardedSuit: null,
    justDiscardedCardId: null,
    pendingUndo: null,
    lastBoardMove: prevLastBoardMove ?? null,
    lastAction: prevLastAction ?? null,
  };
}

/**
 * Check whether the active player is allowed to draw from a given discard suit.
 */
export function canDrawFromDiscard(state, suit) {
  if (state.phase !== PHASES.DRAW) return false;
  if (!state.discards[suit] || state.discards[suit].length === 0) return false;
  // Rule: You cannot pick up the exact card you just discarded on this turn.
  if (state.justDiscardedSuit === suit) return false;
  return true;
}

/**
 * Draw the top card from the draw deck.
 */
export function drawFromDeck(state) {
  if (state.phase !== PHASES.DRAW) {
    throw new Error(`Cannot draw from deck during phase "${state.phase}"`);
  }
  if (state.deck.length === 0) {
    throw new Error('Draw deck is empty');
  }

  const nextDeck = state.deck.slice(0, -1);
  const drawnCard = state.deck[state.deck.length - 1];
  return finishDraw(state, drawnCard, nextDeck, state.discards, 'deck', null);
}

/**
 * Draw the top card from a color's center discard pile.
 */
export function drawFromDiscard(state, suit) {
  if (!canDrawFromDiscard(state, suit)) {
    throw new Error(`Cannot draw from ${suit} discard pile`);
  }

  const pile = state.discards[suit];
  const drawnCard = pile[pile.length - 1];
  const nextDiscards = {
    ...state.discards,
    [suit]: pile.slice(0, -1),
  };

  return finishDraw(state, drawnCard, state.deck, nextDiscards, 'discard', suit);
}

function finishDraw(state, drawnCard, nextDeck, nextDiscards, source, suit) {
  const playerIdx = state.activePlayer;
  const player = state.players[playerIdx];
  const nextHand = sortHand([...player.hand, drawnCard]);

  const nextPlayers = state.players.map((p, i) =>
    i === playerIdx ? { ...p, hand: nextHand } : p
  );

  const drawText =
    source === 'deck'
      ? `${player.name} drew from deck.`
      : `${player.name} took ${formatCardLabel(drawnCard)} from discard.`;

  const combinedText = state.lastAction && state.lastAction.player === playerIdx
    ? `${state.lastAction.text.replace(/\.$/, '')}, ${source === 'deck' ? 'drew from deck.' : `took ${formatCardLabel(drawnCard)}.`}`
    : drawText;

  const prevEvents = Array.isArray(state.roundEvents) ? state.roundEvents : [];
  const publicDrawEvent =
    source === 'discard'
      ? {
          player: playerIdx,
          type: 'draw-discard',
          suit,
          cardId: drawnCard.id,
          cardType: drawnCard.type,
          value: drawnCard.value,
        }
      : {
          player: playerIdx,
          type: 'draw-deck',
          suit: null,
          cardId: null,
          cardType: null,
          value: null,
        };

  let nextState = {
    ...state,
    deck: nextDeck,
    discards: nextDiscards,
    roundEvents: [...prevEvents, publicDrawEvent],
    players: nextPlayers,
    justDiscardedSuit: null,
    justDiscardedCardId: null,
    pendingUndo: null,
    lastAction: {
      type: 'draw',
      player: playerIdx,
      source,
      suit,
      card: source === 'discard' ? drawnCard : null,
      drawnCardId: drawnCard.id,
      text: combinedText,
    },
  };

  // Round ends immediately when the last card of the draw deck is drawn.
  if (nextDeck.length === 0) {
    return finalizeRound(nextState);
  }

  const nextPlayer = 1 - playerIdx;
  return {
    ...nextState,
    activePlayer: nextPlayer,
    phase: PHASES.PLAY,
    turnNumber: state.turnNumber + 1,
    awaitingPass: state.mode === GAME_MODES.PASS_AND_PLAY,
  };
}

/**
 * Score the completed round, record history, and determine round-over vs match-over.
 */
export function finalizeRound(state) {
  const scores = state.players.map((p) => scorePlayerExpeditions(p.expeditions));
  const roundEntry = {
    round: state.round,
    scores: [scores[0].total, scores[1].total],
    breakdowns: [scores[0].bySuit, scores[1].bySuit],
  };

  const nextPlayers = state.players.map((p, idx) => ({
    ...p,
    matchScore: p.matchScore + scores[idx].total,
  }));

  const isMatchOver = state.round >= state.totalRounds;
  // Next round starter: player who won this round (or alternate on tie).
  let nextStarter = state.startingPlayer;
  if (scores[0].total > scores[1].total) nextStarter = 0;
  else if (scores[1].total > scores[0].total) nextStarter = 1;
  else nextStarter = 1 - state.startingPlayer;

  return {
    ...state,
    players: nextPlayers,
    roundHistory: [...state.roundHistory, roundEntry],
    startingPlayer: nextStarter,
    phase: isMatchOver ? PHASES.MATCH_OVER : PHASES.ROUND_OVER,
    awaitingPass: false,
  };
}

/**
 * End the match now, with `playerIdx` losing it whatever the score. A round still being played is
 * recorded with its scores as they stand.
 */
export function forfeitMatch(state, playerIdx) {
  if (state.phase === PHASES.MATCH_OVER) {
    throw new Error('Match is already over');
  }
  const name = state.players[playerIdx].name;
  return {
    ...(state.phase === PHASES.ROUND_OVER ? state : finalizeRound(state)),
    phase: PHASES.MATCH_OVER,
    forfeitedBy: playerIdx,
    justDiscardedSuit: null,
    justDiscardedCardId: null,
    pendingUndo: null,
    lastAction: { type: 'forfeit', player: playerIdx, text: `${name} forfeited.` },
  };
}

/** The index of the player who won a finished match, or null for a tie. */
export function getMatchWinner(state) {
  if (state.forfeitedBy === 0 || state.forfeitedBy === 1) return 1 - state.forfeitedBy;
  const [a, b] = state.players.map((p) => p.matchScore);
  if (a === b) return null;
  return a > b ? 0 : 1;
}

/**
 * Advance from ROUND_OVER to the next round.
 */
export function startNextRound(state, rng = Math.random) {
  if (state.phase !== PHASES.ROUND_OVER) {
    throw new Error(`Cannot start next round during phase "${state.phase}"`);
  }
  return dealRound(
    {
      ...state,
      round: state.round + 1,
    },
    rng
  );
}

/**
 * Format human-readable short card label like "Lido ×" or "Orient 7".
 */
export function formatCardLabel(card) {
  const names = {
    orange: 'Lido',
    void: 'Tobay',
    tuxedo: 'Kismet',
    calico: 'Mastic',
    ragdoll: 'Orient',
  };
  const suitName = names[card.suit] || card.suit;
  return card.type === 'wager' ? `${suitName} ×` : `${suitName} ${card.value}`;
}
