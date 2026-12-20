/**
 * Suit metadata and game constants for Lost Kitties.
 * Five cat-breed expeditions corresponding to the classic 5 Lost Cities colors.
 */

export const SUIT_IDS = ['orange', 'void', 'tuxedo', 'calico', 'ragdoll'];

export const SUITS = {
  orange: {
    id: 'orange',
    name: 'Orange Chaos',
    shortName: 'Orange',
    tagline: 'One shared braincell, maximum zoomies',
    wagerLabel: 'Catnip Boost',
    color: '#D66821',
    colorDark: '#9A430D',
    colorLight: '#FFF0E1',
    colorTint: '#FDE0C2',
    ink: '#5A2506',
    accent: '#F59E0B',
  },
  void: {
    id: 'void',
    name: 'Void Cats',
    shortName: 'Void',
    tagline: 'Velvet shadows with glowing golden eyes',
    wagerLabel: 'Midnight Treat',
    color: '#2F3645',
    colorDark: '#1A1F29',
    colorLight: '#EAECEF',
    colorTint: '#D6DBE3',
    ink: '#171C26',
    accent: '#F5B82E',
  },
  tuxedo: {
    id: 'tuxedo',
    name: 'Tuxedo Royalty',
    shortName: 'Tuxedo',
    tagline: 'Dapper aristocrats demanding dinner early',
    wagerLabel: 'Velvet Bow',
    color: '#A9283B',
    colorDark: '#731624',
    colorLight: '#FCECEE',
    colorTint: '#F6CFD5',
    ink: '#540E18',
    accent: '#E8B04B',
  },
  calico: {
    id: 'calico',
    name: 'Calico Explorers',
    shortName: 'Calico',
    tagline: 'Patchwork scouts of every high bookshelf',
    wagerLabel: 'Sunbeam Compass',
    color: '#257956',
    colorDark: '#164F37',
    colorLight: '#E7F5EE',
    colorTint: '#C8E8D8',
    ink: '#103D2A',
    accent: '#E88C43',
  },
  ragdoll: {
    id: 'ragdoll',
    name: 'Ragdoll Clouds',
    shortName: 'Ragdoll',
    tagline: 'Floppy blue-eyed marshmallows on patrol',
    wagerLabel: 'Feather Drift',
    color: '#3274A8',
    colorDark: '#1E4E75',
    colorLight: '#E8F3FC',
    colorTint: '#CAE2F6',
    ink: '#153A59',
    accent: '#82B9E6',
  },
};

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
  CASUAL: 'casual',
  CLEVER: 'clever',
};

export const PHASES = {
  PLAY: 'play',
  DRAW: 'draw',
  ROUND_OVER: 'round-over',
  MATCH_OVER: 'match-over',
};
