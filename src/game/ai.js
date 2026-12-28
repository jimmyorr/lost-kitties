import {
  SUIT_IDS,
  AI_DIFFICULTIES,
  normalizeDifficulty,
  EXPEDITION_COST,
  EXPEDITION_BONUS_THRESHOLD,
  EXPEDITION_BONUS_POINTS,
  MIN_CARD_VALUE,
  MAX_CARD_VALUE,
  WAGER_COUNT_PER_SUIT,
  PHASES,
} from './constants.js';
import { scorePlayerExpeditions } from './engine.js';

// Prebuilt static catalog of all 60 standard cards (used solely to compute unseen sets from public info)
const SUIT_INDEX = Object.fromEntries(SUIT_IDS.map((s, i) => [s, i]));

const ALL_CARDS = [];
const CARD_BY_ID = new Map();
for (let s = 0; s < SUIT_IDS.length; s++) {
  const suit = SUIT_IDS[s];
  for (let w = 1; w <= WAGER_COUNT_PER_SUIT; w++) {
    const card = Object.freeze({
      id: `${suit}-w${w}`,
      suit,
      suitIdx: s,
      type: 'wager',
      isWager: true,
      value: 0,
      wagerIndex: w,
    });
    ALL_CARDS.push(card);
    CARD_BY_ID.set(card.id, card);
  }
  for (let v = MIN_CARD_VALUE; v <= MAX_CARD_VALUE; v++) {
    const card = Object.freeze({
      id: `${suit}-${v}`,
      suit,
      suitIdx: s,
      type: 'number',
      isWager: false,
      value: v,
    });
    ALL_CARDS.push(card);
    CARD_BY_ID.set(card.id, card);
  }
}

function toMetaCard(card) {
  return (
    CARD_BY_ID.get(card.id) || {
      id: card.id,
      suit: card.suit,
      suitIdx: SUIT_INDEX[card.suit] ?? 0,
      type: card.type,
      isWager: card.type === 'wager',
      value: card.value,
      wagerIndex: card.wagerIndex,
    }
  );
}

/**
 * Build a strictly non-cheating observation for `aiIdx`.
 *
 * Strips all hidden state: `state.deck` cards and `opponent.hand` cards are NEVER exposed.
 * Only publicly observable information + `aiIdx`'s own hand are included:
 * - AI's own hand
 * - Both players' played expeditions
 * - All discard piles
 * - Deck card count and opponent hand size (counts only)
 * - Public round events (plays, discards, discard-pile pickups — never deck draw identities)
 */
export function createAIObservation(state, aiIdx = state.activePlayer) {
  const oppIdx = 1 - aiIdx;
  const ai = state.players[aiIdx];
  const opp = state.players[oppIdx];

  const myHand = ai.hand.map(toMetaCard);
  const myExpeditions = {};
  const oppExpeditions = {};
  const discards = {};
  const visibleIds = new Set();

  for (const c of myHand) visibleIds.add(c.id);

  for (const suit of SUIT_IDS) {
    myExpeditions[suit] = (ai.expeditions[suit] || []).map(toMetaCard);
    oppExpeditions[suit] = (opp.expeditions[suit] || []).map(toMetaCard);
    discards[suit] = (state.discards[suit] || []).map(toMetaCard);
    for (const c of myExpeditions[suit]) visibleIds.add(c.id);
    for (const c of oppExpeditions[suit]) visibleIds.add(c.id);
    for (const c of discards[suit]) visibleIds.add(c.id);
  }

  // Derive publicly known opponent hand cards (cards opponent visibly took from discard piles
  // and has not yet played or discarded) and soft discard signals solely from public roundEvents.
  const knownOppIds = new Set();
  const oppDiscardedHigh = [0, 0, 0, 0, 0];
  const oppDiscardedWagers = [0, 0, 0, 0, 0];

  const events = Array.isArray(state.roundEvents) ? state.roundEvents : [];
  for (const ev of events) {
    if (!ev || ev.player !== oppIdx) continue;
    if (ev.type === 'draw-discard' && ev.cardId) {
      knownOppIds.add(ev.cardId);
    } else if ((ev.type === 'play' || ev.type === 'discard') && ev.cardId) {
      knownOppIds.delete(ev.cardId);
    }
    if (ev.type === 'discard' && ev.suit && SUIT_INDEX[ev.suit] !== undefined) {
      const si = SUIT_INDEX[ev.suit];
      if (ev.cardType === 'wager') {
        oppDiscardedWagers[si] += 1;
      } else if (typeof ev.value === 'number' && ev.value >= 7) {
        oppDiscardedHigh[si] += 1;
      }
    }
  }

  // Defensively filter knownOppHand so it never contains already-visible cards or exceeds oppHandCount
  const oppHandCount = opp.hand.length;
  const knownOppHand = [];
  for (const id of knownOppIds) {
    if (visibleIds.has(id)) continue;
    const meta = CARD_BY_ID.get(id);
    if (meta && knownOppHand.length < oppHandCount) {
      knownOppHand.push(meta);
    }
  }
  const knownOppIdSet = new Set(knownOppHand.map((c) => c.id));

  // Unseen cards = all 60 cards not visible and not publicly known to be in opponent's hand
  const unseenCards = [];
  for (const c of ALL_CARDS) {
    if (!visibleIds.has(c.id) && !knownOppIdSet.has(c.id)) {
      unseenCards.push(c);
    }
  }

  // Count recent consecutive turns with discard + draw-discard and no expedition plays
  // (purely public info; prevents infinite endgame discard-swap standoffs)
  let consecutiveStallDraws = 0;
  for (let i = events.length - 1; i >= 0; i--) {
    const ev = events[i];
    if (!ev) continue;
    if (ev.type === 'play' || ev.type === 'draw-deck') break;
    if (ev.type === 'draw-discard') consecutiveStallDraws++;
  }

  return {
    aiIdx,
    oppIdx,
    difficulty: normalizeDifficulty(state.difficulty),
    phase: state.phase,
    deckCount: state.deck.length,
    oppHandCount,
    myHand,
    myExpeditions,
    oppExpeditions,
    discards,
    justDiscardedSuit: state.justDiscardedSuit ?? null,
    round: state.round ?? 1,
    totalRounds: state.totalRounds ?? 3,
    turnNumber: state.turnNumber ?? 1,
    myMatchScore: ai.matchScore ?? 0,
    oppMatchScore: opp.matchScore ?? 0,
    knownOppHand,
    oppDiscardedHigh,
    oppDiscardedWagers,
    unseenCards,
    consecutiveStallDraws,
  };
}

// ============================================================================
// Shared Compact Expedition Stats & Math
// ============================================================================

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

function canDrawDiscardFromObs(obs, suit) {
  if (obs.phase !== PHASES.DRAW) return false;
  if (!obs.discards[suit] || obs.discards[suit].length === 0) return false;
  if (obs.justDiscardedSuit === suit) return false;
  return true;
}

function summarizeExpedition(cards) {
  const count = cards.length;
  let wagers = 0;
  let sum = 0;
  let top = 0;
  for (let i = 0; i < count; i++) {
    const c = cards[i];
    if (c.isWager || c.type === 'wager') {
      wagers++;
    } else {
      sum += c.value;
      top = c.value;
    }
  }
  return { count, wagers, sum, top };
}

function scoreStats(count, wagers, sum) {
  if (count === 0) return 0;
  const subtotal = (sum - EXPEDITION_COST) * (1 + wagers);
  const bonus = count >= EXPEDITION_BONUS_THRESHOLD ? EXPEDITION_BONUS_POINTS : 0;
  return subtotal + bonus;
}

function totalScoreFromExpStats(exps) {
  let total = 0;
  for (let s = 0; s < 5; s++) {
    total += scoreStats(exps[s].count, exps[s].wagers, exps[s].sum);
  }
  return total;
}

function canPlayCardStats(card, top) {
  return card.isWager ? top === 0 : card.value > top;
}

function remainingTurns(deckCount, isMyTurnNext) {
  if (deckCount <= 0) return { myPlays: 0, oppPlays: 0 };
  if (isMyTurnNext) {
    return {
      myPlays: Math.ceil(deckCount / 2),
      oppPlays: Math.floor(deckCount / 2),
    };
  }
  return {
    myPlays: Math.floor(deckCount / 2),
    oppPlays: Math.ceil(deckCount / 2),
  };
}

// ============================================================================
// Core Analytic State Evaluator (Principled Expected Final Score Differential)
// ============================================================================

/**
 * Estimate the expected immediate value of drawing a random card from the unseen deck
 * into `pos.myHand`.
 */
function estimateBlindDeckDrawGain(pos) {
  if (pos.deckCount <= 1 || pos.unseenCount <= 0) return 0;
  const { myPlays } = remainingTurns(pos.deckCount - 1, false);
  if (myPlays <= 0) return 0;

  const handNumSum = [0, 0, 0, 0, 0];
  for (let i = 0; i < pos.myHand.length; i++) {
    const c = pos.myHand[i];
    if (!c.isWager) handNumSum[c.suitIdx] += c.value;
  }

  const pAlreadyExpected = Math.min(0.45, Math.max(0, myPlays - 1) / pos.unseenCount);
  let totalGain = 0;

  for (let s = 0; s < 5; s++) {
    const me = pos.myExp[s];
    const unseenS = pos.unseenBySuit[s];
    const mult = 1 + me.wagers;

    for (let i = 0; i < unseenS.length; i++) {
      const c = unseenS[i];
      if (!canPlayCardStats(c, me.top)) continue;

      if (me.count > 0) {
        const gainProb = 1 - pAlreadyExpected * 0.85;
        if (c.isWager) {
          if (me.sum + handNumSum[s] >= 18) totalGain += 7 * gainProb;
        } else {
          totalGain += (c.value * mult * 0.85 + (me.count >= 5 && me.count < 8 ? 3.5 : 0)) * gainProb;
        }
      } else if (myPlays >= 4) {
        if (!c.isWager && handNumSum[s] + c.value >= 16) {
          totalGain += c.value * 0.45;
        } else if (c.isWager && handNumSum[s] >= 16) {
          totalGain += 4.5;
        }
      }
    }
  }

  return totalGain / pos.unseenCount;
}

/**
 * Evaluate a board position from `my` perspective:
 * returns estimated final score differential `E[myFinalScore] - E[oppFinalScore]`.
 */
function evaluatePosition(pos, opts) {
  if (pos.deckCount <= 0) {
    return totalScoreFromExpStats(pos.myExp) - totalScoreFromExpStats(pos.oppExp);
  }

  const useOppTracking = opts.useOppTracking;
  const strictRisk = opts.strictRisk;
  const { myPlays, oppPlays } = remainingTurns(pos.deckCount, pos.isMyTurnNext);

  // Exact terminal evaluation when I have the final play and opponent gets 0 plays (deckCount === 1, my turn)
  if (myPlays === 1 && oppPlays === 0) {
    const baseDiff = totalScoreFromExpStats(pos.myExp) - totalScoreFromExpStats(pos.oppExp);
    let bestGain = 0;
    for (let i = 0; i < pos.myHand.length; i++) {
      const c = pos.myHand[i];
      const e = pos.myExp[c.suitIdx];
      if (!canPlayCardStats(c, e.top)) continue;
      const before = scoreStats(e.count, e.wagers, e.sum);
      const after = scoreStats(e.count + 1, e.wagers + (c.isWager ? 1 : 0), e.sum + (c.isWager ? 0 : c.value));
      if (after - before > bestGain) bestGain = after - before;
    }
    return baseDiff + bestGain;
  }

  const unseenCount = pos.unseenCount;
  const myUsableDraws = Math.max(0, myPlays - (pos.isMyTurnNext ? 1 : 0));
  const oppUsableDraws = Math.max(0, oppPlays - (pos.isMyTurnNext ? 0 : 1));
  const pMyDraw = unseenCount > 0 ? Math.min(0.48, myUsableDraws / unseenCount) : 0;
  const pOppDraw = unseenCount > 0 ? Math.min(0.48, oppUsableDraws / unseenCount) : 0;

  const myHandBySuit = [[], [], [], [], []];
  for (let i = 0; i < pos.myHand.length; i++) {
    const c = pos.myHand[i];
    myHandBySuit[c.suitIdx].push(c);
  }

  const knownOppBySuit = [[], [], [], [], []];
  if (useOppTracking && pos.knownOppHand.length > 0) {
    for (let i = 0; i < pos.knownOppHand.length; i++) {
      const c = pos.knownOppHand[i];
      knownOppBySuit[c.suitIdx].push(c);
    }
  }

  let myTotalEV = 0;
  let oppTotalEV = 0;

  const myActiveCardGains = [];
  let myStartedCount = 0;
  let deadHandCards = 0;
  let defensiveHoldValue = 0;
  let oppImmediateDiscardThreat = 0;

  for (let s = 0; s < 5; s++) {
    const me = pos.myExp[s];
    const op = pos.oppExp[s];
    const handS = myHandBySuit[s];
    const unseenS = pos.unseenBySuit[s];
    const discPile = pos.discards[s];
    const topDisc = discPile.length > 0 ? discPile[discPile.length - 1] : null;
    const knownOppS = knownOppBySuit[s];

    // ---- 1. Evaluate MY expedition in suit s ----
    const handPlayableNums = [];
    let handPlayableWagers = 0;
    let lowestHeldNum = 99;

    for (let i = 0; i < handS.length; i++) {
      const c = handS[i];
      if (canPlayCardStats(c, me.top)) {
        if (c.isWager) {
          handPlayableWagers++;
        } else {
          handPlayableNums.push(c.value);
          if (c.value < lowestHeldNum) lowestHeldNum = c.value;
        }
      } else {
        deadHandCards++;
        if (op.count > 0 && canPlayCardStats(c, op.top) && oppPlays > 0) {
          const oppMult = 1 + op.wagers;
          const cardThreat = c.isWager ? 10 : c.value * oppMult * 0.58;
          defensiveHoldValue += cardThreat;
        }
      }
    }

    let handNumSum = 0;
    for (let i = 0; i < handPlayableNums.length; i++) handNumSum += handPlayableNums[i];

    // Unseen playable cards for me in suit s
    let expUnseenSum = 0;
    let expUnseenCount = 0;
    let unseenPlayableCount = 0;
    let unseenPlayableWagers = 0;

    for (let i = 0; i < unseenS.length; i++) {
      const c = unseenS[i];
      if (!canPlayCardStats(c, me.top)) continue;
      unseenPlayableCount++;
      if (c.isWager) {
        unseenPlayableWagers++;
      } else {
        // Cards below our lowest held number are harder to draw before we must play past them
        const orderFactor = c.value < lowestHeldNum && lowestHeldNum < 99 ? 0.62 : 0.85;
        const p = pMyDraw * orderFactor;
        expUnseenSum += c.value * p;
        expUnseenCount += p;
      }
    }

    if (me.count > 0) {
      myStartedCount++;
      const guaranteedSum = me.sum + handNumSum;
      const projSum = guaranteedSum + expUnseenSum;
      const wagersToPlay = me.top === 0 && projSum >= 22 ? handPlayableWagers : 0;
      const effMult = 1 + me.wagers + wagersToPlay;
      const guaranteedCount = me.count + handPlayableNums.length + wagersToPlay;

      for (let i = 0; i < handPlayableNums.length; i++) {
        const v = handPlayableNums[i];
        myActiveCardGains.push(v * effMult + (guaranteedCount >= 8 && me.count < 8 ? 3.5 : 0));
      }
      for (let i = 0; i < wagersToPlay; i++) {
        myActiveCardGains.push(Math.max(1, projSum - EXPEDITION_COST));
      }

      const expLen = guaranteedCount + expUnseenCount;
      let bonusEV = 0;
      if (me.count >= EXPEDITION_BONUS_THRESHOLD) {
        bonusEV = EXPEDITION_BONUS_POINTS;
      } else if (guaranteedCount + unseenPlayableCount >= EXPEDITION_BONUS_THRESHOLD) {
        if (guaranteedCount >= EXPEDITION_BONUS_THRESHOLD && myPlays >= EXPEDITION_BONUS_THRESHOLD - me.count) {
          bonusEV = EXPEDITION_BONUS_POINTS * 0.96;
        } else {
          bonusEV = EXPEDITION_BONUS_POINTS * clamp((expLen - 5.9) / 2.6, 0, 0.9);
        }
      }

      const unseenWagerEV =
        me.top === 0 && projSum > 24
          ? unseenPlayableWagers * pMyDraw * 0.55 * (projSum - 22)
          : 0;

      // Guaranteed score from board + playable hand cards (no distortion from unplayed hand cards!)
      const guaranteedScore = scoreStats(guaranteedCount, me.wagers + wagersToPlay, guaranteedSum);
      let finalSuitEV = (projSum - EXPEDITION_COST) * effMult + bonusEV + unseenWagerEV;

      // Downside risk penalty when a started expedition still depends heavily on unseen draws to break even
      if (strictRisk && guaranteedSum < EXPEDITION_COST) {
        const deficit = EXPEDITION_COST - guaranteedSum;
        const wagerRisk = me.wagers > 0 ? 1.35 : 1.0;
        const lateFactor = pos.deckCount < 16 ? 0.36 : 0.24;
        finalSuitEV -= deficit * effMult * lateFactor * wagerRisk;
      }

      // Small preference for realized + guaranteed points over speculative future draws
      myTotalEV += guaranteedScore * 0.14 + finalSuitEV * 0.86;
    } else if (handS.length > 0 && myPlays >= 3) {
      // Unstarted suit: option value of holding strong cards (reflects Jensen's inequality:
      // waiting lets us abandon the suit for 0 if unseen draws miss)
      const projSum = handNumSum + expUnseenSum;
      const optWagers = projSum >= 24 ? handPlayableWagers : 0;
      const effMult = 1 + optWagers;
      const expLen = handPlayableNums.length + optWagers + expUnseenCount;
      const bonusEV =
        expLen >= 6.5 ? EXPEDITION_BONUS_POINTS * clamp((expLen - 6.2) / 2.5, 0, 0.7) : 0;
      const rawPotential = (projSum - EXPEDITION_COST) * effMult + bonusEV;

      const turnDemand = handPlayableNums.length + optWagers + expUnseenCount * 0.7;
      if (rawPotential > 2 && myPlays >= turnDemand * 0.75) {
        const optionDiscount = strictRisk
          ? handNumSum >= 19
            ? 0.78
            : handNumSum >= 12
              ? 0.66
              : 0.56
          : handNumSum >= 18
            ? 0.62
            : 0.44;
        myTotalEV += rawPotential * optionDiscount;
      }
    }

    // ---- 2. Evaluate OPPONENT expedition in suit s ----
    let knownOppNums = 0;
    let knownOppNumSum = 0;
    let knownOppWagers = 0;
    for (let i = 0; i < knownOppS.length; i++) {
      const c = knownOppS[i];
      if (!canPlayCardStats(c, op.top)) continue;
      if (c.isWager) knownOppWagers++;
      else {
        knownOppNums++;
        knownOppNumSum += c.value;
      }
    }

    const oppUnknownSlots = Math.max(0, pos.oppHandCount - (useOppTracking ? pos.knownOppHand.length : 0));
    const pOppHasOrDraws =
      unseenCount > 0 ? Math.min(0.68, (oppUnknownSlots + oppUsableDraws) / unseenCount) : 0;

    let oppUnseenSum = 0;
    let oppUnseenCount = 0;
    let oppUnseenPlayableTotal = 0;
    for (let i = 0; i < unseenS.length; i++) {
      const c = unseenS[i];
      if (!canPlayCardStats(c, op.top)) continue;
      oppUnseenPlayableTotal++;
      if (!c.isWager) {
        oppUnseenSum += c.value * pOppHasOrDraws * 0.76;
        oppUnseenCount += pOppHasOrDraws * 0.76;
      }
    }

    if (op.count > 0) {
      const oppGuaranteedSum = op.sum + knownOppNumSum;
      const oppProjSum = oppGuaranteedSum + oppUnseenSum;
      const oppWagersToPlay = op.top === 0 && oppProjSum >= 22 ? knownOppWagers : 0;
      const oppMult = 1 + op.wagers + oppWagersToPlay;
      const oppExpLen = op.count + knownOppNums + oppWagersToPlay + oppUnseenCount;

      let oppBonusEV = 0;
      if (op.count >= EXPEDITION_BONUS_THRESHOLD) {
        oppBonusEV = EXPEDITION_BONUS_POINTS;
      } else if (op.count + knownOppNums + oppWagersToPlay + oppUnseenPlayableTotal >= EXPEDITION_BONUS_THRESHOLD) {
        oppBonusEV = EXPEDITION_BONUS_POINTS * clamp((oppExpLen - 6.0) / 2.6, 0, 0.85);
      }

      const oppGuaranteedScore = scoreStats(op.count + knownOppNums + oppWagersToPlay, op.wagers + oppWagersToPlay, oppGuaranteedSum);
      const oppFinalEV = (oppProjSum - EXPEDITION_COST) * oppMult + oppBonusEV;
      oppTotalEV += oppGuaranteedScore * 0.16 + oppFinalEV * 0.84;
    } else if (useOppTracking && knownOppNumSum >= 14 && oppPlays >= 3) {
      const oppProjSum = knownOppNumSum + oppUnseenSum;
      const oppMult = 1 + (oppProjSum >= 23 ? knownOppWagers : 0);
      const pot = (oppProjSum - EXPEDITION_COST) * oppMult;
      if (pot > 0) oppTotalEV += pot * 0.54;
    }

    // ---- 3. Top discard pile threat to opponent ----
    if (topDisc && oppPlays > 0) {
      if (op.count > 0 && canPlayCardStats(topDisc, op.top)) {
        const oppMult = 1 + op.wagers;
        if (topDisc.isWager) {
          oppImmediateDiscardThreat += pos.isMyTurnNext ? 3.5 : 14;
        } else {
          let threat = topDisc.value * oppMult * 0.94;
          if (op.count === 6 || op.count === 7) threat += 10;
          else if (op.count === 5) threat += 4;
          oppImmediateDiscardThreat += pos.isMyTurnNext ? threat * 0.22 : threat;
        }
      } else if (op.count === 0 && oppPlays >= 6) {
        const disinterest = useOppTracking ? pos.oppDiscardedHigh[s] : 0;
        if (disinterest === 0) {
          const factor = pos.isMyTurnNext ? 0.1 : 0.45;
          if (topDisc.isWager && pos.deckCount >= 18) {
            oppImmediateDiscardThreat += 5.5 * factor;
          } else if (!topDisc.isWager && topDisc.value >= 8) {
            oppImmediateDiscardThreat += (topDisc.value - 5) * 1.4 * factor;
          }
        }
      }
    }
  }

  // ---- 4. Turn-budget enforcement ----
  if (myActiveCardGains.length > myPlays) {
    myActiveCardGains.sort((a, b) => a - b);
    const overflow = myActiveCardGains.length - myPlays;
    const strandFactor = myPlays <= 2 ? 0.98 : 0.88;
    for (let i = 0; i < overflow; i++) {
      myTotalEV -= myActiveCardGains[i] * strandFactor;
    }
  }

  if (myStartedCount >= 4 && pos.deckCount < 20) {
    myTotalEV -= (myStartedCount - 3) * (strictRisk ? 5.8 : 3.0);
  }

  const handClogPenalty = deadHandCards * (pos.deckCount > 12 ? 2.2 : 0.8);
  const netHandAdjustment = Math.min(defensiveHoldValue * 0.38, deadHandCards * 5.5) - handClogPenalty;

  return myTotalEV - oppTotalEV - oppImmediateDiscardThreat + netHandAdjustment;
}

// ============================================================================
// Position Builder & Transitions (Strictly From Observation)
// ============================================================================

function buildPositionFromObs(obs, isMyTurnNext) {
  const myExp = [];
  const oppExp = [];
  const discards = [];
  const unseenBySuit = [[], [], [], [], []];

  for (let s = 0; s < 5; s++) {
    const suit = SUIT_IDS[s];
    myExp.push(summarizeExpedition(obs.myExpeditions[suit]));
    oppExp.push(summarizeExpedition(obs.oppExpeditions[suit]));
    discards.push([...obs.discards[suit]]);
  }

  for (let i = 0; i < obs.unseenCards.length; i++) {
    const c = obs.unseenCards[i];
    unseenBySuit[c.suitIdx].push(c);
  }

  return {
    myHand: [...obs.myHand],
    myExp,
    oppExp,
    discards,
    deckCount: obs.deckCount,
    oppHandCount: obs.oppHandCount,
    knownOppHand: obs.knownOppHand,
    oppDiscardedHigh: obs.oppDiscardedHigh,
    unseenBySuit,
    unseenCount: obs.unseenCards.length,
    isMyTurnNext,
  };
}

function applyMyPlayToPos(pos, action, card) {
  const nextHand = pos.myHand.filter((c) => c.id !== card.id);
  const s = card.suitIdx;

  if (action === 'play') {
    const nextMyExp = pos.myExp.map((e, idx) =>
      idx === s
        ? {
            count: e.count + 1,
            wagers: e.wagers + (card.isWager ? 1 : 0),
            sum: e.sum + (card.isWager ? 0 : card.value),
            top: card.isWager ? e.top : card.value,
          }
        : e
    );
    return {
      ...pos,
      myHand: nextHand,
      myExp: nextMyExp,
    };
  }

  const nextDiscards = pos.discards.map((p, idx) => (idx === s ? [...p, card] : p));
  return {
    ...pos,
    myHand: nextHand,
    discards: nextDiscards,
  };
}

function applyMyDrawToPos(pos, drawChoice, sampledDeckCard = null) {
  if (drawChoice.source === 'deck') {
    const nextDeckCount = Math.max(0, pos.deckCount - 1);
    if (!sampledDeckCard) {
      return {
        ...pos,
        deckCount: nextDeckCount,
        unseenCount: Math.max(0, pos.unseenCount - 1),
        isMyTurnNext: false,
      };
    }
    const s = sampledDeckCard.suitIdx;
    const nextUnseenBySuit = pos.unseenBySuit.map((arr, idx) =>
      idx === s ? arr.filter((c) => c.id !== sampledDeckCard.id) : arr
    );
    return {
      ...pos,
      myHand: [...pos.myHand, sampledDeckCard],
      deckCount: nextDeckCount,
      unseenBySuit: nextUnseenBySuit,
      unseenCount: Math.max(0, pos.unseenCount - 1),
      isMyTurnNext: false,
    };
  }
  const s = drawChoice.suitIdx;
  const pile = pos.discards[s];
  const taken = pile[pile.length - 1];
  const nextDiscards = pos.discards.map((p, idx) => (idx === s ? p.slice(0, -1) : p));
  return {
    ...pos,
    myHand: [...pos.myHand, taken],
    discards: nextDiscards,
    isMyTurnNext: false,
  };
}

function getLegalDrawChoices(discards, justDiscardedSuitIdx) {
  const choices = [{ source: 'deck', suit: null, suitIdx: -1 }];
  for (let s = 0; s < 5; s++) {
    if (s !== justDiscardedSuitIdx && discards[s].length > 0) {
      choices.push({ source: 'discard', suit: SUIT_IDS[s], suitIdx: s });
    }
  }
  return choices;
}

/**
 * Evaluate a (play/discard) move jointly with its best legal follow-up draw (1-ply).
 */
function evaluateJointPlayMove(basePos, action, card, evalOpts, consecutiveStallDraws = 0) {
  const afterPlay = applyMyPlayToPos(basePos, action, card);
  const lockedSuitIdx = action === 'discard' ? card.suitIdx : -1;
  const drawOptions = getLegalDrawChoices(afterPlay.discards, lockedSuitIdx);
  const blindDeckGain = evalOpts.strictRisk
    ? estimateBlindDeckDrawGain(afterPlay)
    : afterPlay.deckCount > 8
      ? 3.0
      : 1.2;

  let bestScore = -Infinity;
  let bestDraw = drawOptions[0];

  for (let i = 0; i < drawOptions.length; i++) {
    const draw = drawOptions[i];
    let score;
    if (draw.source === 'deck' && afterPlay.deckCount === 1) {
      score = totalScoreFromExpStats(afterPlay.myExp) - totalScoreFromExpStats(afterPlay.oppExp);
    } else {
      const afterDraw = applyMyDrawToPos(afterPlay, draw);
      score = evaluatePosition(afterDraw, evalOpts);
      if (draw.source === 'deck') {
        score += blindDeckGain;
      } else if (action === 'discard' && consecutiveStallDraws >= 1) {
        score -= consecutiveStallDraws * 8;
      }
    }
    if (score > bestScore) {
      bestScore = score;
      bestDraw = draw;
    }
  }

  // Opening discipline: avoid recklessly committing early with a weak hand
  if (action === 'play' && basePos.myExp[card.suitIdx].count === 0) {
    const suitHand = basePos.myHand.filter((c) => c.suitIdx === card.suitIdx);
    const numSum = suitHand.reduce((t, c) => t + (c.isWager ? 0 : c.value), 0);
    if (card.isWager && numSum < 16) {
      bestScore -= (16 - numSum) * (evalOpts.strictRisk ? 1.45 : 1.0);
    } else if (!card.isWager && numSum < 14 && basePos.deckCount > 14) {
      bestScore -= (14 - numSum) * (evalOpts.strictRisk ? 0.9 : 0.55);
    }
  }

  return { score: bestScore, bestDraw };
}

// ============================================================================
// LEVEL 1: EASY AI (Fair, Novice — No Card Counting, No Tracking, Soft Noise)
// ============================================================================

function chooseEasyPlay(obs, rng) {
  const deckLeft = obs.deckCount;
  const handBySuit = [[], [], [], [], []];
  for (const card of obs.myHand) handBySuit[card.suitIdx].push(card);

  let startedSuits = 0;
  for (const suit of SUIT_IDS) {
    if (obs.myExpeditions[suit].length > 0) startedSuits++;
  }

  const candidates = [];

  for (const card of obs.myHand) {
    const suit = card.suit;
    const myExp = obs.myExpeditions[suit];
    const oppExp = obs.oppExpeditions[suit];
    const suitCards = handBySuit[card.suitIdx];
    const myStats = summarizeExpedition(myExp);
    const oppStats = summarizeExpedition(oppExp);

    if (canPlayCardStats(card, myStats.top)) {
      const playableNums = suitCards.filter((c) => !c.isWager && canPlayCardStats(c, myStats.top));
      const handNumSum = playableNums.reduce((s, c) => s + c.value, 0);
      const handWagers = suitCards.filter((c) => c.isWager && canPlayCardStats(c, myStats.top)).length;
      const naiveFuture = (deckLeft / 44) * 11;

      let score;
      if (myStats.count === 0) {
        const estSum = handNumSum + naiveFuture;
        if (card.isWager) {
          score = (estSum - 25) * 1.2 + (handNumSum >= 18 ? 9 : -12);
          if (deckLeft < 20 && handNumSum < 21) score -= 24;
          if (startedSuits >= 3 && handNumSum < 20) score -= 12;
        } else {
          if (handWagers > 0 && estSum >= 24) {
            score = -12;
          } else {
            const lowest = Math.min(...playableNums.map((c) => c.value));
            score = (estSum - 23.5) * 1.15 - (card.value - lowest) * 4;
            if (handNumSum < 15 && deckLeft > 18) score -= 12;
            if (deckLeft < 16 && handNumSum < 20) score -= 26;
            if (startedSuits >= 3 && handNumSum < 19) score -= 12;
          }
        }
      } else if (card.isWager) {
        score = myStats.sum + handNumSum + naiveFuture >= 22 ? 15 : -12;
      } else {
        const gap = myStats.top === 0 ? card.value - 2 : card.value - myStats.top - 1;
        const lowest = Math.min(...playableNums.map((c) => c.value));
        score = 13 + card.value * (0.95 + 0.35 * myStats.wagers) - (card.value - lowest) * 5.5;
        if (gap > 0) score -= gap * 2.4 * (deckLeft / 44);
        if (myStats.count + 1 === EXPEDITION_BONUS_THRESHOLD) score += 18;
      }
      candidates.push({ action: 'play', cardId: card.id, score });
    }

    const canIPlay = canPlayCardStats(card, myStats.top);
    const canOppPlay = oppStats.count > 0 && canPlayCardStats(card, oppStats.top);
    let dScore;
    if (!canIPlay) {
      dScore = 18;
      if (canOppPlay) dScore -= card.isWager ? 9 : card.value * 0.6;
    } else {
      const suitSum = suitCards.reduce((s, c) => s + (c.isWager ? 0 : c.value), 0);
      dScore = myStats.count > 0 ? -10 : suitSum < 15 ? 9 : 1;
      if (canOppPlay) dScore -= card.isWager ? 10 : card.value * 0.7;
      if (myStats.count === 0 && deckLeft < 12 && !canOppPlay) dScore += 10;
    }
    candidates.push({ action: 'discard', cardId: card.id, score: dScore });
  }

  candidates.sort((a, b) => b.score - a.score);
  const pool = candidates.slice(0, Math.min(3, candidates.length));
  let best = pool[0];
  let bestJ = -Infinity;
  for (const c of pool) {
    const j = c.score + (rng() - 0.5) * 9;
    if (j > bestJ) {
      bestJ = j;
      best = c;
    }
  }
  return { action: best.action, cardId: best.cardId };
}

function chooseEasyDraw(obs, rng) {
  if (obs.consecutiveStallDraws >= 2) {
    return { source: 'deck' };
  }

  let bestSuit = null;
  let bestVal = 11;

  for (const suit of SUIT_IDS) {
    if (!canDrawDiscardFromObs(obs, suit)) continue;
    const pile = obs.discards[suit];
    const topCard = pile[pile.length - 1];
    const myExp = obs.myExpeditions[suit];
    const myStats = summarizeExpedition(myExp);

    if (!canPlayCardStats(topCard, myStats.top)) continue;

    let val = 0;
    if (myStats.count > 0) {
      if (topCard.isWager) {
        const handSum = obs.myHand
          .filter((c) => c.suit === suit && !c.isWager)
          .reduce((s, c) => s + c.value, 0);
        val = handSum >= 18 ? 14 : 3;
      } else {
        const gap = myStats.top === 0 ? topCard.value - 2 : topCard.value - myStats.top - 1;
        val = topCard.value * (1 + 0.35 * myStats.wagers) + 4 - gap * 1.2;
      }
    } else if (obs.deckCount > 14 && !topCard.isWager && topCard.value >= 7) {
      const handSum = obs.myHand
        .filter((c) => c.suit === suit && !c.isWager)
        .reduce((s, c) => s + c.value, 0);
      if (handSum + topCard.value >= 22) {
        val = handSum + topCard.value - 13;
      }
    }

    val += (rng() - 0.5) * 5;
    if (val > bestVal) {
      bestVal = val;
      bestSuit = suit;
    }
  }

  return bestSuit ? { source: 'discard', suit: bestSuit } : { source: 'deck' };
}

// ============================================================================
// LEVEL 2: MEDIUM AI (Fair, Unseen Card Counting + Direct 1-Ply Heuristic EV)
// ============================================================================

const MEDIUM_EVAL_OPTS = { useOppTracking: false, strictRisk: false };
const HARD_EVAL_OPTS = { useOppTracking: true, strictRisk: true };

/**
 * A discard is strictly dominated by playing the exact same card when:
 * - the expedition is already started (`me.count > 0`),
 * - `card` is a playable number card (`!card.isWager && card.value > me.top`), and
 * - zero playable cards exist strictly between `me.top` and `card.value` (zero skip cost:
 *   e.g. playing 3 right on top of 2, or playing 4 on 2 when 3 is already played/buried).
 * Playing gives guaranteed points + bonus progress without locking the suit or gifting the card.
 */
function isStrictlyDominatedDiscard(pos, card) {
  if (card.isWager) return false;
  const s = card.suitIdx;
  const me = pos.myExp[s];
  if (me.count === 0 || card.value <= me.top) return false;
  if (card.value === me.top + 1) return true;

  for (let i = 0; i < pos.myHand.length; i++) {
    const c = pos.myHand[i];
    if (c.suitIdx === s && !c.isWager && c.value > me.top && c.value < card.value) return false;
  }
  const unseenS = pos.unseenBySuit[s];
  for (let i = 0; i < unseenS.length; i++) {
    const c = unseenS[i];
    if (!c.isWager && c.value > me.top && c.value < card.value) return false;
  }
  const discPile = pos.discards[s];
  for (let i = 0; i < discPile.length; i++) {
    const c = discPile[i];
    if (!c.isWager && c.value > me.top && c.value < card.value) return false;
  }
  return true;
}

/**
 * Medium evaluates play/discard directly using unseen card counting, turn-budget awareness,
 * and opponent defense — WITHOUT joint play+draw lookahead, WITHOUT opponent hand tracking,
 * WITHOUT convexity risk aversion, and WITHOUT 2-ply opponent-response search.
 */
function chooseMediumPlay(obs, rng) {
  const basePos = buildPositionFromObs(obs, true);
  const candidates = [];

  for (const card of obs.myHand) {
    const myTop = basePos.myExp[card.suitIdx].top;
    const canPlay = canPlayCardStats(card, myTop);
    if (canPlay) {
      const afterPlay = applyMyPlayToPos(basePos, 'play', card);
      const afterDraw = applyMyDrawToPos(afterPlay, { source: 'deck', suit: null, suitIdx: -1 });
      let score = evaluatePosition(afterDraw, MEDIUM_EVAL_OPTS);
      if (basePos.myExp[card.suitIdx].count === 0) {
        const suitHand = basePos.myHand.filter((c) => c.suitIdx === card.suitIdx);
        const numSum = suitHand.reduce((t, c) => t + (c.isWager ? 0 : c.value), 0);
        if (card.isWager && numSum < 15) score -= (15 - numSum) * 0.9;
        else if (!card.isWager && numSum < 13 && basePos.deckCount > 14) score -= (13 - numSum) * 0.5;
      }
      candidates.push({ action: 'play', cardId: card.id, card, score });
    }

    if (!canPlay || !isStrictlyDominatedDiscard(basePos, card)) {
      const afterDisc = applyMyPlayToPos(basePos, 'discard', card);
      const afterDiscDraw = applyMyDrawToPos(afterDisc, { source: 'deck', suit: null, suitIdx: -1 });
      const dScore = evaluatePosition(afterDiscDraw, MEDIUM_EVAL_OPTS);
      candidates.push({ action: 'discard', cardId: card.id, card, score: dScore });
    }
  }

  candidates.sort((a, b) => b.score - a.score);
  // Subtle human-like variance among genuinely close strategic choices,
  // never randomly downgrading a play into discarding a playable started-suit number card.
  if (candidates.length > 1 && candidates[0].score - candidates[1].score < 2.2) {
    const second = candidates[1];
    const isBlunderDiscard =
      candidates[0].action === 'play' &&
      second.action === 'discard' &&
      !second.card.isWager &&
      basePos.myExp[second.card.suitIdx].count > 0 &&
      canPlayCardStats(second.card, basePos.myExp[second.card.suitIdx].top);
    if (!isBlunderDiscard) {
      const pick =
        candidates[0].score + (rng() - 0.5) * 2.4 >= second.score + (rng() - 0.5) * 2.4 ? 0 : 1;
      return { action: candidates[pick].action, cardId: candidates[pick].cardId };
    }
  }
  return { action: candidates[0].action, cardId: candidates[0].cardId };
}

function chooseMediumDraw(obs) {
  if (obs.consecutiveStallDraws >= 2) {
    return { source: 'deck' };
  }

  // Lock in a round win on the final deck card
  if (obs.deckCount === 1) {
    const myScore = scorePlayerExpeditions(obs.myExpeditions).total;
    const oppScore = scorePlayerExpeditions(obs.oppExpeditions).total;
    if (myScore > oppScore) {
      return { source: 'deck' };
    }
  }

  const basePos = buildPositionFromObs(obs, false);
  const lockedSuitIdx = obs.justDiscardedSuit ? SUIT_INDEX[obs.justDiscardedSuit] : -1;
  const drawOptions = getLegalDrawChoices(basePos.discards, lockedSuitIdx);
  // Medium uses a simpler fixed deck-draw estimate instead of exact unseen-card deck EV
  const flatDeckBonus = obs.deckCount > 10 ? 3.8 : 1.5;

  let bestOpt = drawOptions[0];
  let bestScore = -Infinity;

  for (const opt of drawOptions) {
    let score;
    if (opt.source === 'deck' && obs.deckCount === 1) {
      score = totalScoreFromExpStats(basePos.myExp) - totalScoreFromExpStats(basePos.oppExp);
    } else {
      const afterDraw = applyMyDrawToPos(basePos, opt);
      score = evaluatePosition(afterDraw, MEDIUM_EVAL_OPTS);
      if (opt.source === 'deck') {
        score += flatDeckBonus;
      } else {
        // Medium only takes discards that are actually playable or strongly helpful
        const pile = basePos.discards[opt.suitIdx];
        const top = pile[pile.length - 1];
        if (!canPlayCardStats(top, basePos.myExp[opt.suitIdx].top)) {
          score -= 5;
        }
        if (obs.consecutiveStallDraws >= 1) {
          score -= obs.consecutiveStallDraws * 8;
        }
      }
    }
    if (score > bestScore) {
      bestScore = score;
      bestOpt = opt;
    }
  }

  return bestOpt.source === 'discard' ? { source: 'discard', suit: bestOpt.suit } : { source: 'deck' };
}

// ============================================================================
// LEVEL 3: HARD AI (Fair, Public Memory + 2-Ply CRN Determinized Search)
// ============================================================================

function rankPlayCandidates(obs, evalOpts) {
  const basePos = buildPositionFromObs(obs, true);
  const candidates = [];

  for (const card of obs.myHand) {
    const myTop = basePos.myExp[card.suitIdx].top;
    const canPlay = canPlayCardStats(card, myTop);
    if (canPlay) {
      const res = evaluateJointPlayMove(basePos, 'play', card, evalOpts, obs.consecutiveStallDraws);
      candidates.push({ action: 'play', cardId: card.id, card, score: res.score, bestDraw: res.bestDraw });
    }
    if (!canPlay || !isStrictlyDominatedDiscard(basePos, card)) {
      const dRes = evaluateJointPlayMove(basePos, 'discard', card, evalOpts, obs.consecutiveStallDraws);
      candidates.push({ action: 'discard', cardId: card.id, card, score: dRes.score, bestDraw: dRes.bestDraw });
    }
  }

  candidates.sort((a, b) => b.score - a.score);
  return candidates;
}

function rankDrawCandidates(obs, evalOpts) {
  const basePos = buildPositionFromObs(obs, false);
  const lockedSuitIdx = obs.justDiscardedSuit ? SUIT_INDEX[obs.justDiscardedSuit] : -1;
  const drawOptions = getLegalDrawChoices(basePos.discards, lockedSuitIdx);
  const blindDeckGain = estimateBlindDeckDrawGain(basePos);

  const ranked = [];
  for (const opt of drawOptions) {
    let score;
    if (opt.source === 'deck' && obs.deckCount === 1) {
      score = totalScoreFromExpStats(basePos.myExp) - totalScoreFromExpStats(basePos.oppExp);
    } else {
      const afterDraw = applyMyDrawToPos(basePos, opt);
      score = evaluatePosition(afterDraw, evalOpts);
      if (opt.source === 'deck') {
        score += blindDeckGain;
      } else if (obs.consecutiveStallDraws >= 1) {
        score -= obs.consecutiveStallDraws * 8;
      }
    }
    ranked.push({ source: opt.source, suit: opt.suit, suitIdx: opt.suitIdx, score });
  }

  ranked.sort((a, b) => b.score - a.score);
  return ranked;
}

/**
 * Sample `count` fair determinizations strictly from `obs.unseenCards` and `obs.knownOppHand`.
 */
function sampleFairDeterminizations(obs, count, rng) {
  const unseen = obs.unseenCards;
  const n = unseen.length;
  const oppUnknownNeed = Math.max(0, obs.oppHandCount - obs.knownOppHand.length);
  const needFromUnseen = Math.min(n, oppUnknownNeed + 2);
  const samples = [];

  for (let k = 0; k < count; k++) {
    const arr = [...unseen];
    for (let i = 0; i < needFromUnseen; i++) {
      const j = i + Math.floor(rng() * (n - i));
      const tmp = arr[i];
      arr[i] = arr[j];
      arr[j] = tmp;
    }
    const oppHand = [...obs.knownOppHand];
    for (let i = 0; i < oppUnknownNeed && i < n; i++) {
      oppHand.push(arr[i]);
    }
    const myDeckDraw = oppUnknownNeed < n ? arr[oppUnknownNeed] : null;
    const oppDeckDraw = oppUnknownNeed + 1 < n ? arr[oppUnknownNeed + 1] : null;
    samples.push({ oppHand, myDeckDraw, oppDeckDraw });
  }
  return samples;
}

function buildOppPerspectivePos(afterMyTurnPos, oppHand) {
  const oppVisibleIds = new Set();
  for (let i = 0; i < oppHand.length; i++) oppVisibleIds.add(oppHand[i].id);

  const oppUnseenBySuit = [[], [], [], [], []];
  let oppUnseenCount = 0;

  for (let i = 0; i < afterMyTurnPos.myHand.length; i++) {
    const c = afterMyTurnPos.myHand[i];
    if (!oppVisibleIds.has(c.id)) {
      oppUnseenBySuit[c.suitIdx].push(c);
      oppUnseenCount++;
    }
  }
  for (let s = 0; s < 5; s++) {
    const arr = afterMyTurnPos.unseenBySuit[s];
    for (let i = 0; i < arr.length; i++) {
      const c = arr[i];
      if (!oppVisibleIds.has(c.id)) {
        oppUnseenBySuit[s].push(c);
        oppUnseenCount++;
      }
    }
  }

  return {
    myHand: oppHand,
    myExp: afterMyTurnPos.oppExp,
    oppExp: afterMyTurnPos.myExp,
    discards: afterMyTurnPos.discards,
    deckCount: afterMyTurnPos.deckCount,
    oppHandCount: afterMyTurnPos.myHand.length,
    knownOppHand: [],
    oppDiscardedHigh: [0, 0, 0, 0, 0],
    unseenBySuit: oppUnseenBySuit,
    unseenCount: oppUnseenCount,
    isMyTurnNext: true,
  };
}

function simulateOppBestReply(afterMyTurnPos, oppHand, consecutiveStallDraws) {
  if (afterMyTurnPos.deckCount <= 0) {
    return afterMyTurnPos;
  }

  const oppPos = buildOppPerspectivePos(afterMyTurnPos, oppHand);
  let bestOppScore = -Infinity;
  let bestOppAction = 'discard';
  let bestOppCard = oppHand[0];
  let bestOppDraw = { source: 'deck', suit: null, suitIdx: -1 };

  for (let i = 0; i < oppHand.length; i++) {
    const card = oppHand[i];
    const oppTop = oppPos.myExp[card.suitIdx].top;

    if (canPlayCardStats(card, oppTop)) {
      const res = evaluateJointPlayMove(oppPos, 'play', card, HARD_EVAL_OPTS, consecutiveStallDraws);
      if (res.score > bestOppScore) {
        bestOppScore = res.score;
        bestOppAction = 'play';
        bestOppCard = card;
        bestOppDraw = res.bestDraw;
      }
    }

    const dRes = evaluateJointPlayMove(oppPos, 'discard', card, HARD_EVAL_OPTS, consecutiveStallDraws);
    if (dRes.score > bestOppScore) {
      bestOppScore = dRes.score;
      bestOppAction = 'discard';
      bestOppCard = card;
      bestOppDraw = dRes.bestDraw;
    }
  }

  const nextOppExp =
    bestOppAction === 'play'
      ? afterMyTurnPos.oppExp.map((e, idx) =>
          idx === bestOppCard.suitIdx
            ? {
                count: e.count + 1,
                wagers: e.wagers + (bestOppCard.isWager ? 1 : 0),
                sum: e.sum + (bestOppCard.isWager ? 0 : bestOppCard.value),
                top: bestOppCard.isWager ? e.top : bestOppCard.value,
              }
            : e
        )
      : afterMyTurnPos.oppExp;

  let nextDiscards =
    bestOppAction === 'discard'
      ? afterMyTurnPos.discards.map((p, idx) => (idx === bestOppCard.suitIdx ? [...p, bestOppCard] : p))
      : afterMyTurnPos.discards;

  if (afterMyTurnPos.deckCount === 1) {
    const oppNow = totalScoreFromExpStats(nextOppExp);
    const myNow = totalScoreFromExpStats(afterMyTurnPos.myExp);
    if (oppNow >= myNow) {
      bestOppDraw = { source: 'deck', suit: null, suitIdx: -1 };
    }
  }
  if (bestOppAction === 'discard' && consecutiveStallDraws >= 1) {
    bestOppDraw = { source: 'deck', suit: null, suitIdx: -1 };
  }

  let nextKnownOpp = afterMyTurnPos.knownOppHand.filter((c) => c.id !== bestOppCard.id);
  let nextDeckCount = afterMyTurnPos.deckCount;
  let nextUnseenBySuit = afterMyTurnPos.unseenBySuit;
  let nextUnseenCount = afterMyTurnPos.unseenCount;

  const wasKnown = afterMyTurnPos.knownOppHand.some((c) => c.id === bestOppCard.id);
  if (!wasKnown) {
    const bs = bestOppCard.suitIdx;
    nextUnseenBySuit = nextUnseenBySuit.map((arr, idx) =>
      idx === bs ? arr.filter((c) => c.id !== bestOppCard.id) : arr
    );
    nextUnseenCount = Math.max(0, nextUnseenCount - 1);
  }

  if (bestOppDraw.source === 'deck') {
    nextDeckCount = Math.max(0, nextDeckCount - 1);
  } else {
    const ds = bestOppDraw.suitIdx;
    const pile = nextDiscards[ds];
    if (pile.length > 0) {
      const taken = pile[pile.length - 1];
      nextDiscards = nextDiscards.map((p, idx) => (idx === ds ? p.slice(0, -1) : p));
      nextKnownOpp = [...nextKnownOpp, taken];
    } else {
      nextDeckCount = Math.max(0, nextDeckCount - 1);
    }
  }

  return {
    ...afterMyTurnPos,
    oppExp: nextOppExp,
    discards: nextDiscards,
    deckCount: nextDeckCount,
    knownOppHand: nextKnownOpp,
    unseenBySuit: nextUnseenBySuit,
    unseenCount: nextUnseenCount,
    isMyTurnNext: true,
  };
}

function evaluateAfterPlayAndDraw2Ply(afterPlayPos, drawChoice, samples, consecutiveStallDraws) {
  const numSamples = samples.length;
  if (drawChoice.source === 'deck' && afterPlayPos.deckCount === 1) {
    return totalScoreFromExpStats(afterPlayPos.myExp) - totalScoreFromExpStats(afterPlayPos.oppExp);
  }

  let sum = 0;
  for (let i = 0; i < numSamples; i++) {
    const sample = samples[i];
    const afterMyDraw = applyMyDrawToPos(
      afterPlayPos,
      drawChoice,
      drawChoice.source === 'deck' ? sample.myDeckDraw : null
    );
    const afterOppReply = simulateOppBestReply(afterMyDraw, sample.oppHand, consecutiveStallDraws);
    sum += evaluatePosition(afterOppReply, HARD_EVAL_OPTS);
  }
  return sum / numSamples;
}

function chooseHardPlay(obs, rng) {
  const ranked = rankPlayCandidates(obs, HARD_EVAL_OPTS);
  if (ranked.length <= 1) {
    return { action: ranked[0].action, cardId: ranked[0].cardId };
  }

  const K = Math.min(5, ranked.length);
  const candidates = ranked.slice(0, K);
  if (!candidates.some((c) => c.action === 'play')) {
    const topPlay = ranked.find((c) => c.action === 'play');
    if (topPlay) candidates.push(topPlay);
  }
  if (!candidates.some((c) => c.action === 'discard')) {
    const topDiscard = ranked.find((c) => c.action === 'discard');
    if (topDiscard) candidates.push(topDiscard);
  }

  const basePos = buildPositionFromObs(obs, true);
  const numSamples = obs.deckCount <= 10 ? 14 : 10;
  const samples = sampleFairDeterminizations(obs, numSamples, rng);

  let bestCand = candidates[0];
  let bestVal = -Infinity;

  for (let i = 0; i < candidates.length; i++) {
    const cand = candidates[i];
    const afterPlay = applyMyPlayToPos(basePos, cand.action, cand.card);
    const lockedSuitIdx = cand.action === 'discard' ? cand.card.suitIdx : -1;

    const drawOptionsToTest = [{ source: 'deck', suit: null, suitIdx: -1 }];
    if (
      cand.bestDraw &&
      cand.bestDraw.source === 'discard' &&
      cand.bestDraw.suitIdx !== lockedSuitIdx &&
      afterPlay.discards[cand.bestDraw.suitIdx].length > 0 &&
      !(cand.action === 'discard' && obs.consecutiveStallDraws >= 1)
    ) {
      drawOptionsToTest.push(cand.bestDraw);
    }

    let bestForCand = -Infinity;
    for (let d = 0; d < drawOptionsToTest.length; d++) {
      const val = evaluateAfterPlayAndDraw2Ply(
        afterPlay,
        drawOptionsToTest[d],
        samples,
        cand.action === 'discard' ? obs.consecutiveStallDraws + 1 : 0
      );
      if (val > bestForCand) bestForCand = val;
    }

    const combined = bestForCand * 0.85 + cand.score * 0.15;
    if (combined > bestVal) {
      bestVal = combined;
      bestCand = cand;
    }
  }

  return { action: bestCand.action, cardId: bestCand.cardId };
}

function chooseHardDraw(obs, rng) {
  if (obs.consecutiveStallDraws >= 2) {
    return { source: 'deck' };
  }

  if (obs.deckCount === 1) {
    const myScore = scorePlayerExpeditions(obs.myExpeditions).total;
    const oppScore = scorePlayerExpeditions(obs.oppExpeditions).total;
    if (myScore > oppScore) {
      return { source: 'deck' };
    }
  }

  const ranked = rankDrawCandidates(obs, HARD_EVAL_OPTS);
  if (ranked.length <= 1) {
    return { source: 'deck' };
  }

  const basePos = buildPositionFromObs(obs, false);
  const numSamples = obs.deckCount <= 10 ? 16 : 12;
  const samples = sampleFairDeterminizations(obs, numSamples, rng);

  let bestOpt = ranked[0];
  let bestVal = -Infinity;

  for (let i = 0; i < ranked.length; i++) {
    const opt = ranked[i];
    const val = evaluateAfterPlayAndDraw2Ply(basePos, opt, samples, obs.consecutiveStallDraws);
    const combined = val * 0.85 + opt.score * 0.15;
    if (combined > bestVal) {
      bestVal = combined;
      bestOpt = opt;
    }
  }

  return bestOpt.source === 'discard'
    ? { source: 'discard', suit: bestOpt.suit }
    : { source: 'deck' };
}

// ============================================================================
// Public AI Entrypoints (Strictly Enforcing Non-Cheating Observation Barrier)
// ============================================================================

/**
 * Choose the AI's play or discard action during the PLAY phase.
 * Strictly non-cheating: immediately strips hidden deck & opponent hand via createAIObservation.
 * Returns { action: 'play' | 'discard', cardId: string }.
 */
export function chooseAIPlay(state, rng = Math.random) {
  const obs = createAIObservation(state);

  if (obs.difficulty === AI_DIFFICULTIES.EASY) {
    return chooseEasyPlay(obs, rng);
  }
  if (obs.difficulty === AI_DIFFICULTIES.HARD) {
    return chooseHardPlay(obs, rng);
  }
  return chooseMediumPlay(obs, rng);
}

/**
 * Choose the AI's draw source during the DRAW phase.
 * Strictly non-cheating: immediately strips hidden deck & opponent hand via createAIObservation.
 * Returns { source: 'deck' } or { source: 'discard', suit: string }.
 */
export function chooseAIDraw(state, rng = Math.random) {
  const obs = createAIObservation(state);

  if (obs.difficulty === AI_DIFFICULTIES.EASY) {
    return chooseEasyDraw(obs, rng);
  }
  if (obs.difficulty === AI_DIFFICULTIES.HARD) {
    return chooseHardDraw(obs, rng);
  }
  return chooseMediumDraw(obs);
}
