/**
 * Areas: the beaches a player sees on the cards. An area only changes the names, symbols and colors
 * on this device, so saves and online rooms work whichever area each player has chosen.
 */
import { SUIT_IDS, SUITS } from './constants.js';

/** Beach names per suit, from west to east. Symbols are in art/suitIcons.js, colors in style.css. */
export const AREAS = {
  south: {
    label: 'South Shore',
    names: Object.fromEntries(SUIT_IDS.map((id) => [id, SUITS[id].name])),
  },
  north: {
    label: 'North Shore',
    names: {
      orange: 'Sands Point',
      void: 'Oyster Bay',
      tuxedo: 'Cold Spring',
      calico: 'Caumsett',
      ragdoll: 'Northport',
    },
  },
};

export const DEFAULT_AREA = 'south';

let currentArea = DEFAULT_AREA;

export function isArea(id) {
  return Object.hasOwn(AREAS, id);
}

export function getArea() {
  return currentArea;
}

/** Choose the area to show. Anything unknown, such as a damaged setting, means the default. */
export function setArea(id) {
  currentArea = isArea(id) ? id : DEFAULT_AREA;
}

export function suitName(suitId) {
  return AREAS[currentArea].names[suitId];
}
