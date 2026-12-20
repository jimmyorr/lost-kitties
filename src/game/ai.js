import {
  SUIT_IDS,
  AI_DIFFICULTIES,
  EXPEDITION_BONUS_THRESHOLD,
  MIN_CARD_VALUE,
  MAX_CARD_VALUE,
} from './constants.js';
import {
  canPlayToExpedition,
  canDrawFromDiscard,
  getExpeditionTopValue,
  scoreExpedition,
  scorePlayerExpeditions,
} from './engine.js';

/**
 * Estimate expected future points the AI might still draw in `suit`,
 * accounting for cards already visible in expeditions, discards, and AI's hand.
 */
function estimateUnseenSuitPoints(state, aiIdx, suit) {
  const ai = state.players[aiIdx];
  const opp = state.players[1 - aiIdx];
  const myExp = ai.expeditions[suit];
  const minPlayable = Math.max(MIN_CARD_VALUE, getExpeditionTopValue(myExp) + 1);

  const visibleValues = new Set();
  for (const c of ai.hand) {
    if (c.suit === suit && c.type === 'number') visibleValues.add(c.value);
  }
  for (const c of myExp) {
    if (c.type === 'number') visibleValues.add(c.value);
  }
  for (const c of opp.expeditions[suit]) {
    if (c.type === 'number') visibleValues.add(c.value);
  }
  for (const c of state.discards[suit]) {
    if (c.type === 'number') visibleValues.add(c.value);
  }

  let unseenSum = 0;
  for (let v = minPlayable; v <= MAX_CARD_VALUE; v++) {
    if (!visibleValues.has(v)) unseenSum += v;
  }

  const deckLeft = state.deck.length;
  const oppHandLen = opp.hand.length;
  const unknownPool = deckLeft + oppHandLen;
  if (unknownPool === 0 || deckLeft === 0) return 0;

  // Approximate share of unseen cards that sit in the deck and will be drawn by AI (~half of deck)
  const expectedShare = (deckLeft / unknownPool) * 0.45 * Math.min(1, deckLeft / 28);
  return unseenSum * expectedShare;
}

/**
 * Choose the AI's play or discard action during the PLAY phase.
 * Returns { action: 'play' | 'discard', cardId: string }.
 */
export function chooseAIPlay(state, rng = Math.random) {
  const aiIdx = state.activePlayer;
  const oppIdx = 1 - aiIdx;
  const ai = state.players[aiIdx];
  const opp = state.players[oppIdx];
  const deckLeft = state.deck.length;
  const isClever = state.difficulty === AI_DIFFICULTIES.CLEVER;

  // Group AI hand by suit for strategic evaluation
  const handBySuit = {};
  for (const suit of SUIT_IDS) handBySuit[suit] = [];
  for (const card of ai.hand) handBySuit[card.suit].push(card);

  const candidates = [];

  for (const card of ai.hand) {
    const suit = card.suit;
    const myExp = ai.expeditions[suit];
    const oppExp = opp.expeditions[suit];
    const topDiscard = state.discards[suit][state.discards[suit].length - 1] || null;

    // 1. Evaluate playing to expedition (if legal)
    if (canPlayToExpedition(card, myExp)) {
      const expectedFuture = isClever
        ? estimateUnseenSuitPoints(state, aiIdx, suit)
        : (deckLeft / 44) * 14;
      const score = evaluatePlayCard(
        card,
        myExp,
        handBySuit[suit],
        topDiscard,
        deckLeft,
        expectedFuture,
        isClever
      );
      candidates.push({ action: 'play', cardId: card.id, score });
    }

    // 2. Evaluate discarding
    const discardScore = evaluateDiscardCard(
      card,
      myExp,
      oppExp,
      handBySuit[suit],
      deckLeft,
      isClever
    );
    candidates.push({ action: 'discard', cardId: card.id, score: discardScore });
  }

  // Sort descending by heuristic score
  candidates.sort((a, b) => b.score - a.score);

  if (!isClever && candidates.length > 1) {
    // Casual ("AI (Easy)") adds gentle jitter among top 3 reasonable choices
    const pool = candidates.slice(0, Math.min(3, candidates.length));
    const jittered = pool.map((c) => ({ ...c, j: c.score + (rng() - 0.5) * 14 }));
    jittered.sort((a, b) => b.j - a.j);
    return { action: jittered[0].action, cardId: jittered[0].cardId };
  }

  return { action: candidates[0].action, cardId: candidates[0].cardId };
}

function evaluatePlayCard(
  card,
  myExp,
  suitCardsInHand,
  topDiscard,
  deckLeft,
  expectedFuture,
  isClever
) {
  const started = myExp.length > 0;
  const currentTop = getExpeditionTopValue(myExp);
  const currentScore = scoreExpedition(myExp);

  // Sum of playable cards in hand for this suit (including this card)
  const playableInHand = suitCardsInHand.filter((c) => canPlayToExpedition(c, myExp));
  const handNumberSum = playableInHand.reduce((s, c) => s + (c.type === 'number' ? c.value : 0), 0);
  const handWagers = playableInHand.filter((c) => c.type === 'wager').length;

  // Potential points already invested + in hand
  const projectedSum = currentScore.cardSum + handNumberSum;
  const projectedCards = myExp.length + playableInHand.length;
  const discardHelp =
    topDiscard && canPlayToExpedition(topDiscard, myExp) && topDiscard.type === 'number'
      ? topDiscard.value
      : 0;

  if (!started) {
    // Deciding whether to open a brand new expedition (-20 cost)
    const expectedTotalSum = projectedSum + discardHelp * 0.6 + expectedFuture;

    if (card.type === 'wager') {
      // Only open with a wager if we have strong numbers or lots of unseen value left
      const threshold = isClever ? 24 : 20;
      let score = (expectedTotalSum - threshold) * 1.4;
      if (handNumberSum >= 18) score += 10;
      if (deckLeft < 18 && handNumberSum < 21) score -= 26;
      if (handWagers >= 2 && handNumberSum >= 22) score += 6;
      return score;
    }

    // Opening with a numbered card
    // If we also hold a wager in this suit, strongly prefer playing the wager first
    if (handWagers > 0 && expectedTotalSum >= 25) {
      return -18;
    }

    // Prefer opening with the lowest card we hold in this suit
    const lowestNumber = Math.min(
      ...playableInHand.filter((c) => c.type === 'number').map((c) => c.value)
    );
    let score = (expectedTotalSum - 21) * 1.3;
    if (card.value > lowestNumber) {
      score -= (card.value - lowestNumber) * 4;
    }
    // Opening with a high card alone early wastes lower draws
    if (card.value >= 7 && deckLeft > 24 && handNumberSum < 22) {
      score -= (card.value - 5) * 3;
    }
    if (deckLeft < 12 && handNumberSum < 20) {
      score -= 30;
    }
    return score;
  }

  // Already started expedition
  if (card.type === 'wager') {
    const expectedSum = projectedSum + expectedFuture;
    return expectedSum >= 23 ? 18 + (expectedSum - 23) : -14;
  }

  // Numbered card onto an active expedition
  const gap = currentTop === 0 ? card.value - 2 : card.value - currentTop - 1;
  const urgency = 1 - deckLeft / 44; // 0 early -> 1 late

  // Base reward scales with card value and active multiplier
  let score = 14 + card.value * (0.9 + 0.35 * currentScore.wagers);

  // Bonus specifically when reaching the 8-card threshold (not repeatedly after 8)
  if (myExp.length + 1 === EXPEDITION_BONUS_THRESHOLD) {
    score += 22;
  } else if (
    myExp.length < EXPEDITION_BONUS_THRESHOLD &&
    projectedCards >= EXPEDITION_BONUS_THRESHOLD
  ) {
    score += 6;
  }

  // Strongly prefer playing the lowest playable number in this suit first
  const playableNumbers = playableInHand.filter((c) => c.type === 'number');
  const lowestPlayable = Math.min(...playableNumbers.map((c) => c.value));
  if (card.value > lowestPlayable) {
    score -= (card.value - lowestPlayable) * 7;
  }

  // Penalize skipping numbers when lots of deck remains
  if (gap > 0) {
    const gapPenalty = gap * (isClever ? 4.2 : 2.5) * (1.15 - urgency * 0.85);
    score -= gapPenalty;
  }

  // Extra reward if this pushes a negative expedition into positive territory
  const newSum = currentScore.cardSum + card.value;
  if (currentScore.cardSum < 20 && newSum >= 20) {
    score += 10 * currentScore.multiplier;
  }

  return score;
}

function evaluateDiscardCard(card, myExp, oppExp, suitCardsInHand, deckLeft, isClever) {
  const canIPlay = canPlayToExpedition(card, myExp);
  const oppStarted = oppExp.length > 0;
  const canOppPlay = canPlayToExpedition(card, oppExp);

  // Dead card for me (already passed its value in my expedition)
  if (!canIPlay) {
    let score = 20;
    if (oppStarted && canOppPlay) {
      const oppMult = 1 + oppExp.filter((c) => c.type === 'wager').length;
      const danger = card.type === 'wager' ? 14 : card.value * (1.1 + 0.4 * (oppMult - 1));
      score -= isClever ? danger * 1.4 : danger * 0.5;
    } else if (!oppStarted && card.value >= 8 && deckLeft > 14 && isClever) {
      score -= 6;
    }
    return score;
  }

  // Playable card for me: discarding it is usually less good unless we don't want this suit
  const myStarted = myExp.length > 0;
  let score = myStarted ? -8 : 4;

  const suitSum = suitCardsInHand.reduce((s, c) => s + (c.type === 'number' ? c.value : 0), 0);
  if (!myStarted && suitSum < 14) {
    score += 7;
    if (card.type === 'number' && card.value <= 5) score += 4;
    if (card.type === 'wager' && deckLeft < 24) score += 8;
  }

  // Avoid feeding opponent's active expedition
  if (oppStarted && canOppPlay) {
    const oppMult = 1 + oppExp.filter((c) => c.type === 'wager').length;
    const danger = card.type === 'wager' ? 16 : card.value * (1.2 + 0.45 * (oppMult - 1));
    score -= isClever ? danger * 1.5 : danger * 0.6;
  }

  // Late game: discarding unstarted high cards we can't start is fine if opponent doesn't want them
  if (!myStarted && deckLeft < 10 && (!oppStarted || !canOppPlay)) {
    score += 12;
  }

  return score;
}

/**
 * Choose the AI's draw source during the DRAW phase.
 * Returns { source: 'deck' } or { source: 'discard', suit: string }.
 */
export function chooseAIDraw(state, rng = Math.random) {
  const aiIdx = state.activePlayer;
  const ai = state.players[aiIdx];
  const opp = state.players[1 - aiIdx];
  const deckLeft = state.deck.length;
  const isClever = state.difficulty === AI_DIFFICULTIES.CLEVER;

  // Endgame: on the final deck card, lock in a win by ending the round immediately
  if (isClever && deckLeft === 1) {
    const aiScore = scorePlayerExpeditions(ai.expeditions).total;
    const oppScore = scorePlayerExpeditions(opp.expeditions).total;
    if (aiScore > oppScore) {
      return { source: 'deck' };
    }
  }

  let bestDiscard = null;
  let bestScore = isClever ? 9 : 12; // Threshold to prefer discard over unknown deck draw

  // If behind on the last card and still holding playable cards, extending the round is valuable
  if (isClever && deckLeft === 1) {
    const hasPlayable = ai.hand.some(
      (c) => ai.expeditions[c.suit].length > 0 && canPlayToExpedition(c, ai.expeditions[c.suit])
    );
    if (hasPlayable) {
      bestScore = 3;
    }
  }

  for (const suit of SUIT_IDS) {
    if (!canDrawFromDiscard(state, suit)) continue;
    const pile = state.discards[suit];
    const topCard = pile[pile.length - 1];
    const myExp = ai.expeditions[suit];

    if (!canPlayToExpedition(topCard, myExp)) continue;

    let value = 0;
    const started = myExp.length > 0;

    if (started) {
      const expScore = scoreExpedition(myExp);
      const topVal = getExpeditionTopValue(myExp);
      if (topCard.type === 'wager') {
        const handSum = ai.hand
          .filter((c) => c.suit === suit && c.type === 'number')
          .reduce((s, c) => s + c.value, 0);
        value = handSum >= 18 ? 16 : 2;
      } else {
        const gap = topVal === 0 ? topCard.value - 2 : topCard.value - topVal - 1;
        value = topCard.value * (1 + 0.45 * expScore.wagers) + 5 - gap * 1.1;
        if (myExp.length === 6 || myExp.length === 7) value += 8; // Pushing for 8-card bonus
      }
    } else if (deckLeft > 12) {
      const handSuitSum = ai.hand
        .filter((c) => c.suit === suit && c.type === 'number')
        .reduce((s, c) => s + c.value, 0);
      if (topCard.type === 'number' && topCard.value >= 7 && handSuitSum + topCard.value >= 22) {
        value = (handSuitSum + topCard.value - 18) * 1.2;
      }
    }

    if (!isClever) {
      value += (rng() - 0.5) * 6;
    }

    if (value > bestScore) {
      bestScore = value;
      bestDiscard = suit;
    }
  }

  if (bestDiscard) {
    return { source: 'discard', suit: bestDiscard };
  }

  return { source: 'deck' };
}
