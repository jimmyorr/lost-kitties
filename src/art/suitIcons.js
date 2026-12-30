import { getArea } from '../game/areas.js';

const line = 'fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round"';

/**
 * One simple symbol per suit in each area, told apart by shape as well as color.
 */
const SOUTH_SHORE = {
  // Lido: beach umbrella
  orange: `<path d="M1.5 12a10.5 9.5 0 0 1 21 0z" fill="currentColor"/><path d="M12 12v10" ${line} stroke-width="2.2"/>`,
  // Tobay: surfboard, with its stringer and stripe cut out
  void: `<path fill-rule="evenodd" d="M12 1c4 4.5 5.2 9 5.2 13 0 3.5-1.4 6.5-3.2 9h-4c-1.8-2.5-3.2-5.5-3.2-9C6.8 10 8 5.5 12 1zm-.7 5.5v7.2H8.3v1.6h3V21h1.4v-5.700h3v-1.6h-3V6.5z" fill="currentColor"/>`,
  // Kismet: lighthouse
  tuxedo: `<path d="M9.6 8.5h4.8L16.5 22h-9zM9.8 3.5 12 1.5l2.2 2v3.6H9.8z" fill="currentColor"/><path d="M7 5.3 2.5 3.8M17 5.3l4.5-1.5" ${line} stroke-width="1.8"/>`,
  // Mastic: scallop shell, with its ribs cut out
  calico: `<path fill-rule="evenodd" d="M12 2.5c7 0 10.5 5 9.5 9.5-.8 3.5-4.5 6-7 7l1 3h-7l1-3c-2.5-1-6.2-3.5-7-7C1.5 7.5 5 2.5 12 2.5zm-.7 4V17h1.4V6.5zM5.900 8.8l3.5 8.3 1.2-.5-3.5-8.3zm12.2 0-1.2-.5-3.5 8.3 1.2.5z" fill="currentColor"/>`,
  // Orient: ferry
  ragdoll: `<path d="M1.5 13.5h21L20 20H4zM5 8.5h14v4H5zM8 5h7v2.7H8zM12.6 1.5h2.6v3h-2.6z" fill="currentColor"/>`,
};

const NORTH_SHORE = {
  // Sands Point: lighthouse, with its stripes cut out
  orange: `<path d="M12 .8 16 4v3.600H8V4zM7.900 9.200h8.200l.5 3.600H7.400zM7.200 14.400h9.600l.5 3.500H6.700zM6.500 19.500h11l.4 3H6.100z" fill="currentColor"/>`,
  // Oyster Bay: open oyster with a pearl
  void: `<path d="M4.200 11.800C2.800 10.600 1.700 9 2 7.200 2.200 5.600 3.600 4.900 5 5c.3-1.700 1.900-2.900 3.700-2.500C9.500 1.300 10.600.8 12 .8s2.500.5 3.300 1.700C17.100 2.100 18.700 3.300 19 5c1.400-.1 2.800.6 3 2.200.3 1.800-.8 3.400-2.200 4.600-1.300-.7-2.600-1.200-4-1.500l1.300-4.500-1.300-.4-1.400 4.600-1.700-.1V5h-1.400v4.900l-1.700.1-1.400-4.600-1.300.4 1.300 4.500c-1.400.3-2.700.8-4 1.500z" fill="currentColor"/><path d="M1.500 14.500h6.200a4.400 4.400 0 0 0 8.600 0h6.200c-.5 5-5 8.300-10.500 8.300S2 19.500 1.500 14.500z" fill="currentColor"/><circle cx="12" cy="14" r="2.800" fill="currentColor"/>`,
  // Cold Spring: whale
  tuxedo: `<path fill-rule="evenodd" d="M1.500 14.500C1.500 10.500 5 8 9.500 8c4.800 0 6.500 4.500 9 4.500 1.300 0 1.800-1.200 1.800-2.800-2-.2-3.300-1.500-3.300-3.700 1.900-.2 3.300.3 4 1.500.5-1.300 1.300-2 2.500-2.200.3 2.300-.4 3.800-1.700 4.500C22.300 16.500 18 20 11.500 20h-4c-3.600 0-6-2-6-5.500zM6 12.200a1.200 1.200 0 1 0 0 2.400 1.200 1.200 0 0 0 0-2.400z" fill="currentColor"/><path d="M8.500 5.500V4.200M8.500 4.200C8.300 2.800 7.300 2 5.800 2.200M8.500 4.200c.2-1.400 1.200-2.200 2.700-2" ${line} stroke-width="1.600"/>`,
  // Caumsett: horse
  calico: `<path fill-rule="evenodd" d="M12.500 1.500 13 4c5 1.200 7.800 5.500 7.800 11 0 2.800-.4 5-1 7H8.500c0-3.800 3.500-5.500 4-9-1.600 1-3.200 1.300-4.700 1.300L5.500 16.500 2.500 14c.5-3.500 2.500-5.500 4-8 .8-1.300 2-2 3.300-2.300zM9.800 7a1.100 1.100 0 1 0 0 2.200A1.100 1.100 0 0 0 9.800 7z" fill="currentColor"/>`,
  // Northport: lobster
  ragdoll: `<path d="M12 6.500c2 0 3 1.700 3 4 0 3-1 5-1.300 7.500h-3.400C10 15.500 9 13.500 9 10.500c0-2.300 1-4 3-4zM10.300 18.800h3.400l2.300 3.400h-8z" fill="currentColor"/><path d="M6.200 1.200C3 2 1.800 4.500 2.600 7c.4 1.300 1.500 2 2.700 1.900C7.300 8.700 8.200 6.500 7.800 4L5.600 5.800zM17.800 1.200C21 2 22.200 4.500 21.400 7c-.4 1.300-1.500 2-2.700 1.900-2-.2-2.900-2.400-2.500-4.900l2.200 1.800z" fill="currentColor"/><path d="M5.300 8.500 9.500 11M18.700 8.500 14.500 11M9 13.500l-3.700 1M15 13.500l3.700 1M9.800 16l-3.300 1.800M14.200 16l3.300 1.800" ${line} stroke-width="1.500"/>`,
};

const AREA_ICONS = { south: SOUTH_SHORE, north: NORTH_SHORE };

export function getSuitIconSvg(suitId, area = getArea()) {
  return `<svg class="suit-icon" viewBox="0 0 24 24" aria-hidden="true">${AREA_ICONS[area][suitId] || ''}</svg>`;
}
