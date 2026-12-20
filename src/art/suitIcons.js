/**
 * Minimal geometric suit marks (colorblind-safe, crisp at small sizes).
 */
export function getSuitIconSvg(suitId, className = 'suit-icon') {
  const paths = {
    // Amber: circle
    orange: `<circle cx="12" cy="12" r="7" fill="currentColor"/>`,
    // Slate: rounded square
    void: `<rect x="5" y="5" width="14" height="14" rx="2.5" fill="currentColor"/>`,
    // Crimson: diamond
    tuxedo: `<polygon points="12,3.5 20.5,12 12,20.5 3.5,12" fill="currentColor"/>`,
    // Emerald: triangle
    calico: `<polygon points="12,4 20.5,19 3.5,19" fill="currentColor"/>`,
    // Cobalt: plus / cross
    ragdoll: `<path d="M9.5 4h5v5.5H20v5h-5.5V20h-5v-5.5H4v-5h5.5V4Z" fill="currentColor"/>`,
  };

  return `<svg class="${className}" viewBox="0 0 24 24" aria-hidden="true">${paths[suitId] || ''}</svg>`;
}
