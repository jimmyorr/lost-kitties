/**
 * Suit metadata and game constants.
 * Five color suits corresponding to the classic 5 Lost Cities columns.
 * Internal IDs remain stable for engine/test compatibility.
 */

export const SUIT_IDS = ['orange', 'void', 'tuxedo', 'calico', 'ragdoll'];

export const SUITS = {
  orange: {
    id: 'orange',
    breed: 'orange',
    breedName: 'Orange',
    name: 'Amber',
    shortName: 'Amber',
    color: '#d97706',
    colorDark: '#92400e',
    colorLight: '#fffbeb',
    colorTint: '#fde68a',
    ink: '#78350f',
    accent: '#f59e0b',
  },
  void: {
    id: 'void',
    breed: 'void',
    breedName: 'Void',
    name: 'Slate',
    shortName: 'Slate',
    color: '#334155',
    colorDark: '#1e293b',
    colorLight: '#f1f5f9',
    colorTint: '#cbd5e1',
    ink: '#0f172a',
    accent: '#64748b',
  },
  tuxedo: {
    id: 'tuxedo',
    breed: 'birman',
    breedName: 'Birman',
    name: 'Crimson',
    shortName: 'Crimson',
    color: '#be123c',
    colorDark: '#881337',
    colorLight: '#fff1f2',
    colorTint: '#fecdd3',
    ink: '#4c0519',
    accent: '#e11d48',
  },
  calico: {
    id: 'calico',
    breed: 'tabby',
    breedName: 'Tabby',
    name: 'Emerald',
    shortName: 'Emerald',
    color: '#047857',
    colorDark: '#065f46',
    colorLight: '#ecfdf5',
    colorTint: '#a7f3d0',
    ink: '#064e3b',
    accent: '#10b981',
  },
  ragdoll: {
    id: 'ragdoll',
    breed: 'blue',
    breedName: 'Blue',
    name: 'Cobalt',
    shortName: 'Cobalt',
    color: '#1d4ed8',
    colorDark: '#1e3a8a',
    colorLight: '#eff6ff',
    colorTint: '#bfdbfe',
    ink: '#172554',
    accent: '#3b82f6',
  },
};

export function getSuitBreed(suitId) {
  return SUITS[suitId]?.breed || suitId;
}

export const HAND_SIZE = 8;
export const WAGER_COUNT_PER_SUIT = 3;
export const MIN_CARD_VALUE = 2;
export const MAX_CARD_VALUE = 10;
export const EXPEDITION_COST = 20;
export const EXPEDITION_BONUS_THRESHOLD = 8;
export const EXPEDITION_BONUS_POINTS = 20;

export const GAME_MODES = {
  AI: 'ai',
  PASS_AND_PLAY: 'pass-and-play',
};

export const AI_DIFFICULTIES = {
  EASY: 'easy',
  MEDIUM: 'medium',
  HARD: 'hard',
};

export const AI_DIFFICULTY_ORDER = [
  AI_DIFFICULTIES.EASY,
  AI_DIFFICULTIES.MEDIUM,
  AI_DIFFICULTIES.HARD,
];

export const AI_DIFFICULTY_LABELS = {
  [AI_DIFFICULTIES.EASY]: 'Easy',
  [AI_DIFFICULTIES.MEDIUM]: 'Medium',
  [AI_DIFFICULTIES.HARD]: 'Hard',
};

/**
 * Normalize difficulty values (supporting legacy 'casual' and 'clever' saves).
 */
export function normalizeDifficulty(difficulty) {
  if (difficulty === AI_DIFFICULTIES.EASY || difficulty === 'casual') {
    return AI_DIFFICULTIES.EASY;
  }
  if (difficulty === AI_DIFFICULTIES.MEDIUM) {
    return AI_DIFFICULTIES.MEDIUM;
  }
  if (difficulty === AI_DIFFICULTIES.HARD || difficulty === 'clever') {
    return AI_DIFFICULTIES.HARD;
  }
  return AI_DIFFICULTIES.MEDIUM;
}

export function getAIPlayerName(difficulty) {
  const level = normalizeDifficulty(difficulty);
  return `AI (${AI_DIFFICULTY_LABELS[level]})`;
}

export const PHASES = {
  PLAY: 'play',
  DRAW: 'draw',
  ROUND_OVER: 'round-over',
  MATCH_OVER: 'match-over',
};
