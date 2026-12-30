const line = 'fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round"';

/**
 * One simple beach symbol per suit, told apart by shape as well as color.
 */
const SUIT_ICONS = {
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

export function getSuitIconSvg(suitId, className = 'suit-icon') {
  return `<svg class="${className}" viewBox="0 0 24 24" aria-hidden="true">${SUIT_ICONS[suitId] || ''}</svg>`;
}
