import {
  SUIT_IDS,
  GAME_MODES,
  PHASES,
  normalizeDifficulty,
} from '../game/constants.js';
import { createDeck, sortHand } from '../game/engine.js';

export const SAVE_KEY = 'lost-kitties-save-v2';
export const PREFS_KEY = 'lost-kitties-prefs-v1';

const CARDS_BY_ID = new Map(createDeck().map((card) => [card.id, card]));

function isObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function readJson(key) {
  try {
    return JSON.parse(localStorage.getItem(key));
  } catch {
    return null;
  }
}

function writeJson(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* ignore storage quota and blocked storage */
  }
}

function isPileSet(piles) {
  return isObject(piles) && SUIT_IDS.every((suit) => Array.isArray(piles[suit]));
}

function pilesMatchSuits(piles) {
  return SUIT_IDS.every((suit) => piles[suit].every((card) => card?.suit === suit));
}

function isPlayer(player) {
  return (
    isObject(player) &&
    typeof player.name === 'string' &&
    Number.isFinite(player.matchScore) &&
    Array.isArray(player.hand) &&
    isPileSet(player.expeditions) &&
    pilesMatchSuits(player.expeditions)
  );
}

function isRoundEntry(entry) {
  return (
    isObject(entry) &&
    Array.isArray(entry.scores) &&
    entry.scores.length === 2 &&
    entry.scores.every(Number.isFinite) &&
    Array.isArray(entry.breakdowns) &&
    entry.breakdowns.length === 2 &&
    entry.breakdowns.every((b) => isObject(b) && SUIT_IDS.every((suit) => isObject(b[suit])))
  );
}

/** Every one of the 60 cards must be present exactly once, unaltered. */
function hasFullDeck(state) {
  const cards = [
    ...state.deck,
    ...SUIT_IDS.flatMap((suit) => state.discards[suit]),
    ...state.players.flatMap((p) => [
      ...p.hand,
      ...SUIT_IDS.flatMap((suit) => p.expeditions[suit]),
    ]),
  ];
  if (cards.length !== CARDS_BY_ID.size) return false;
  if (new Set(cards.map((card) => card?.id)).size !== CARDS_BY_ID.size) return false;
  return cards.every((card) => {
    const known = CARDS_BY_ID.get(card?.id);
    return (
      known &&
      card.suit === known.suit &&
      card.type === known.type &&
      card.value === known.value
    );
  });
}

/**
 * Whether a parsed save is complete enough to render and keep playing.
 */
export function isValidSave(state) {
  if (!isObject(state)) return false;
  if (!Object.values(GAME_MODES).includes(state.mode)) return false;
  if (!Object.values(PHASES).includes(state.phase)) return false;
  if (state.activePlayer !== 0 && state.activePlayer !== 1) return false;
  if (state.startingPlayer !== 0 && state.startingPlayer !== 1) return false;
  if (!Number.isInteger(state.round) || !Number.isInteger(state.totalRounds)) return false;
  if (!Array.isArray(state.players) || state.players.length !== 2) return false;
  if (!state.players.every(isPlayer)) return false;
  if (!Array.isArray(state.deck)) return false;
  if (!isPileSet(state.discards) || !pilesMatchSuits(state.discards)) return false;
  if (!Array.isArray(state.roundHistory) || !state.roundHistory.every(isRoundEntry)) return false;

  const inProgress = state.phase === PHASES.PLAY || state.phase === PHASES.DRAW;
  if (inProgress ? state.deck.length === 0 : state.roundHistory.length === 0) return false;

  return hasFullDeck(state);
}

/**
 * Load the saved match, or null when there is none or it is damaged.
 */
export function loadSavedState() {
  const state = readJson(SAVE_KEY);
  if (!isValidSave(state)) return null;
  return {
    ...state,
    difficulty: normalizeDifficulty(state.difficulty),
    // Older versions could save a hand sorted by rank
    players: state.players.map((p) => ({ ...p, hand: sortHand(p.hand) })),
    roundEvents: Array.isArray(state.roundEvents) ? state.roundEvents : [],
  };
}

/** `left` marks a match the player left for the start screen, so it waits there to be resumed. */
export function saveState(state, left = false) {
  writeJson(SAVE_KEY, { ...state, left: left || undefined });
}

export function loadPrefs() {
  const prefs = readJson(PREFS_KEY);
  return isObject(prefs) ? prefs : {};
}

export function savePrefs(prefs) {
  writeJson(PREFS_KEY, prefs);
}

const SETUP_MODES = [...Object.values(GAME_MODES), 'online'];

/**
 * The start screen's choices as last tapped. Anything missing or damaged comes from the last match.
 */
export function restoreSetup(setup, match) {
  const saved = isObject(setup) ? setup : {};
  return {
    mode: SETUP_MODES.includes(saved.mode) ? saved.mode : match.mode,
    difficulty: normalizeDifficulty(saved.difficulty ?? match.difficulty),
    totalRounds: [1, 3].includes(saved.totalRounds) ? saved.totalRounds : match.totalRounds,
  };
}
