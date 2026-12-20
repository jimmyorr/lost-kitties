import { SUITS } from '../game/constants.js';

/**
 * Distinct suit emblems (crisp at 12px-28px, colorblind-friendly).
 */
export function getSuitIconSvg(suitId, className = 'suit-icon') {
  const paths = {
    // Yarn / chaos swirl
    orange: `
      <circle cx="12" cy="12" r="8.5" fill="currentColor" opacity="0.16"/>
      <circle cx="12" cy="12" r="7.5" fill="none" stroke="currentColor" stroke-width="1.8"/>
      <path d="M6.2 9.2c3.2-1.8 8.4-1.5 11.6.8M5.8 13.8c3.4 1.6 8.3 1.4 12.2-.8M9.5 5.2c-1.4 3.5-1.2 9.2 1 13.4M14.8 5.4c1.2 3.4 1.1 8.6-.9 13" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/>
    `,
    // Crescent moon + star
    void: `
      <path d="M15.8 16.4A6.8 6.8 0 0 1 8.1 5.4a7.6 7.6 0 1 0 9.9 10.2 6.8 6.8 0 0 1-2.2.8Z" fill="currentColor"/>
      <circle cx="16.5" cy="7.5" r="1.6" fill="#F5B82E"/>
    `,
    // Royal bow-tie
    tuxedo: `
      <path d="M3.5 7.2 10.6 11v2L3.5 16.8a1 1 0 0 1-1.5-.9V8.1a1 1 0 0 1 1.5-.9Zm17 0L13.4 11v2l7.1 3.8a1 1 0 0 0 1.5-.9V8.1a1 1 0 0 0-1.5-.9Z" fill="currentColor"/>
      <rect x="9.6" y="9.4" width="4.8" height="5.2" rx="1.8" fill="currentColor"/>
    `,
    // Explorer four-point paw-leaf compass
    calico: `
      <path d="M12 3.2c2.2 3.8 4.4 6 8.6 8.8-4.2 2.8-6.4 5-8.6 8.8-2.2-3.8-4.4-6-8.6-8.8 4.2-2.8 6.4-5 8.6-8.8Z" fill="currentColor"/>
      <circle cx="12" cy="12" r="2.4" fill="#FFFDF8"/>
    `,
    // Fluffy cloud puff
    ragdoll: `
      <path d="M6.8 17.5h10.8a4 4 0 0 0 .5-7.96A5.2 5.2 0 0 0 8 8.3a3.9 3.9 0 0 0-1.2 9.2Z" fill="currentColor"/>
    `,
  };

  return `<svg class="${className}" viewBox="0 0 24 24" aria-hidden="true">${paths[suitId] || ''}</svg>`;
}

/**
 * Cozy illustrated cat SVG for each card.
 * Evolves across wager cards and 3 numbered tiers (2-4 kitten, 5-7 adventurer, 8-10 legendary).
 */
export function getCardIllustrationSvg(card) {
  const suit = SUITS[card.suit];
  if (card.type === 'wager') {
    return buildWagerCatSvg(card.suit, suit);
  }
  const tier = card.value <= 4 ? 1 : card.value <= 7 ? 2 : 3;
  return buildBreedCatSvg(card.suit, suit, tier, card.value);
}

function buildWagerCatSvg(suitId, suit) {
  const coat = getCoatPalette(suitId);

  return `
    <svg class="cat-art cat-art--wager" viewBox="0 0 120 104" aria-hidden="true">
      <!-- Soft warm arch medallion -->
      <rect x="10" y="6" width="100" height="90" rx="16" fill="${suit.colorLight}" stroke="${suit.colorTint}" stroke-width="2"/>
      <!-- Sparkles around treat -->
      <g fill="${suit.accent}">
        <path d="M24 22l1.8 4.2 4.2 1.8-4.2 1.8-1.8 4.2-1.8-4.2-4.2-1.8 4.2-1.8Z"/>
        <path d="M96 18l1.4 3.2 3.2 1.4-3.2 1.4-1.4 3.2-1.4-3.2-3.2-1.4 3.2-1.4Z"/>
        <circle cx="95" cy="40" r="2.2" opacity="0.7"/>
        <circle cx="25" cy="42" r="2" opacity="0.7"/>
      </g>

      <!-- Curious cat peeking up -->
      <g transform="translate(0, 3)">
        <!-- Ears -->
        <path d="M35 48 L30 22 L51 34 Z" fill="${coat.base}" stroke="${coat.outline}" stroke-width="2.2" stroke-linejoin="round"/>
        <path d="M85 48 L90 22 L69 34 Z" fill="${coat.base}" stroke="${coat.outline}" stroke-width="2.2" stroke-linejoin="round"/>
        <path d="M36 42 L34 28 L46 36 Z" fill="${coat.earInner}"/>
        <path d="M84 42 L86 28 L74 36 Z" fill="${coat.earInner}"/>

        <!-- Head -->
        <ellipse cx="60" cy="52" rx="28" ry="23" fill="${coat.base}" stroke="${coat.outline}" stroke-width="2.2"/>

        ${getBreedHeadMarkings(suitId, coat, 60, 52)}

        <!-- Big hopeful sparkle eyes -->
        <circle cx="49" cy="50" r="5.5" fill="${coat.eye}"/>
        <circle cx="71" cy="50" r="5.5" fill="${coat.eye}"/>
        <circle cx="49" cy="50" r="3" fill="#181414"/>
        <circle cx="71" cy="50" r="3" fill="#181414"/>
        <circle cx="47.2" cy="48" r="1.8" fill="#FFFFFF"/>
        <circle cx="69.2" cy="48" r="1.8" fill="#FFFFFF"/>
        <circle cx="51" cy="52" r="0.9" fill="#FFFFFF"/>
        <circle cx="73" cy="52" r="0.9" fill="#FFFFFF"/>

        <!-- Nose & hopeful mouth -->
        <polygon points="57.2,57 62.8,57 60,60.2" fill="${coat.nose}"/>
        <path d="M55.5 62.5q2.2 2 4.5-.8 2.3 2.8 4.5.8" fill="none" stroke="${coat.outline}" stroke-width="1.8" stroke-linecap="round"/>

        <!-- Whiskers -->
        <g stroke="${coat.whisker}" stroke-width="1.4" stroke-linecap="round" opacity="0.85">
          <line x1="25" y1="54" x2="39" y2="56"/>
          <line x1="24" y1="60" x2="39" y2="60"/>
          <line x1="95" y1="54" x2="81" y2="56"/>
          <line x1="96" y1="60" x2="81" y2="60"/>
        </g>

        <!-- Little paws resting on treat banner -->
        <ellipse cx="38" cy="76" rx="8" ry="6" fill="${coat.paw}" stroke="${coat.outline}" stroke-width="2"/>
        <ellipse cx="82" cy="76" rx="8" ry="6" fill="${coat.paw}" stroke="${coat.outline}" stroke-width="2"/>
      </g>

      <!-- Golden Fish Treat Multiplier Emblem -->
      <g transform="translate(60, 81)">
        <path d="M-19 0 c5-9 18-9 25-2 l8-6 v16 l-8-6 c-7 7-20 7-25-2Z" fill="${suit.accent}" stroke="${suit.colorDark}" stroke-width="2" stroke-linejoin="round"/>
        <circle cx="-11" cy="-1" r="1.6" fill="${suit.colorDark}"/>
      </g>
    </svg>
  `;
}

function buildBreedCatSvg(suitId, suit, tier, value) {
  const coat = getCoatPalette(suitId);
  const bgAccents = buildTierBackdrop(suitId, suit, tier, value);
  const crownOrAccessory = buildTierAccessory(suitId, suit, tier);

  // Subtle posture shifts per tier so 2-4, 5-7, and 8-10 feel distinct
  const bodyBlock =
    tier === 1
      ? buildLoafBody(suitId, coat)
      : tier === 2
        ? buildSittingBody(suitId, coat, suit)
        : buildMajesticBody(suitId, coat, suit);

  return `
    <svg class="cat-art cat-art--tier-${tier}" viewBox="0 0 120 104" aria-hidden="true">
      <rect x="8" y="5" width="104" height="94" rx="16" fill="${suit.colorLight}" stroke="${suit.colorTint}" stroke-width="2"/>
      ${bgAccents}
      ${bodyBlock}
      ${crownOrAccessory}
    </svg>
  `;
}

function getCoatPalette(suitId) {
  switch (suitId) {
    case 'orange':
      return {
        base: '#F29538',
        secondary: '#FCE0BA',
        stripe: '#C65B16',
        outline: '#5A270A',
        earInner: '#F9B9A6',
        eye: '#598A3A',
        nose: '#E06D67',
        paw: '#FFF2DF',
        whisker: '#6B3010',
      };
    case 'void':
      return {
        base: '#2B313F',
        secondary: '#3D4557',
        stripe: '#191D26',
        outline: '#12151D',
        earInner: '#595062',
        eye: '#F6BE31',
        nose: '#545B6B',
        paw: '#252A36',
        whisker: '#9AA4B8',
      };
    case 'tuxedo':
      return {
        base: '#282A31',
        secondary: '#FFFDF8',
        stripe: '#1A1B20',
        outline: '#18181D',
        earInner: '#F2A9B2',
        eye: '#4E9A74',
        nose: '#DF7A87',
        paw: '#FFFDF8',
        whisker: '#6E717C',
      };
    case 'calico':
      return {
        base: '#FAF3E6',
        secondary: '#E57C35',
        stripe: '#3A312C',
        outline: '#403229',
        earInner: '#F2AE9D',
        eye: '#B87B28',
        nose: '#DE7B74',
        paw: '#FFFBF3',
        whisker: '#5E4B3E',
      };
    case 'ragdoll':
    default:
      return {
        base: '#FBF8F3',
        secondary: '#9EAAC0',
        stripe: '#77859F',
        outline: '#36445B',
        earInner: '#E7BFC7',
        eye: '#4B96D9',
        nose: '#8A7B84',
        paw: '#FFFFFF',
        whisker: '#677791',
      };
  }
}

function getBreedHeadMarkings(suitId, coat, cx, cy) {
  if (suitId === 'orange') {
    return `
      <!-- Tabby forehead M stripes & cheek stripes -->
      <path d="M${cx - 8} ${cy - 17} l3 7 M${cx} ${cy - 19} l0 8 M${cx + 8} ${cy - 17} l-3 7" stroke="${coat.stripe}" stroke-width="2.4" stroke-linecap="round"/>
      <ellipse cx="${cx}" cy="${cy + 9}" rx="12" ry="7.5" fill="${coat.secondary}" opacity="0.9"/>
    `;
  }
  if (suitId === 'void') {
    return `
      <!-- Subtle velvet moon sheen -->
      <path d="M${cx - 14} ${cy - 12} q14 -7 28 0" fill="none" stroke="${coat.secondary}" stroke-width="2.6" stroke-linecap="round" opacity="0.6"/>
    `;
  }
  if (suitId === 'tuxedo') {
    return `
      <!-- Tuxedo white muzzle mask -->
      <path d="M${cx} ${cy - 2} C${cx - 5} ${cy + 4} ${cx - 16} ${cy + 4} ${cx - 19} ${cy + 12} A24 18 0 0 0 ${cx + 19} ${cy + 12} C${cx + 16} ${cy + 4} ${cx + 5} ${cy + 4} ${cx} ${cy - 2} Z" fill="${coat.secondary}"/>
    `;
  }
  if (suitId === 'calico') {
    return `
      <!-- Organic ginger & espresso calico patches -->
      <path d="M${cx - 25} ${cy - 8} c4 -12 18 -14 23 -5 c-4 8 -14 12 -23 5Z" fill="${coat.secondary}"/>
      <path d="M${cx + 6} ${cy - 17} c11 0 20 8 20 18 c-8 2 -16 -3 -20 -18Z" fill="${coat.stripe}"/>
    `;
  }
  // ragdoll: soft blue-point mask + fluffy cheek ruff
  return `
    <ellipse cx="${cx}" cy="${cy + 1}" rx="17" ry="12" fill="${coat.secondary}" opacity="0.45"/>
    <ellipse cx="${cx}" cy="${cy + 9}" rx="9" ry="5.5" fill="#FFFFFF" opacity="0.85"/>
  `;
}

function buildTierBackdrop(suitId, suit, tier) {
  if (tier === 1) {
    return `
      <circle cx="60" cy="56" r="34" fill="${suit.colorTint}" opacity="0.6"/>
      <ellipse cx="60" cy="84" rx="34" ry="8" fill="${suit.color}" opacity="0.14"/>
    `;
  }
  if (tier === 2) {
    return `
      <circle cx="60" cy="52" r="36" fill="${suit.colorTint}" opacity="0.72"/>
      <circle cx="26" cy="24" r="3.5" fill="${suit.accent}" opacity="0.5"/>
      <circle cx="94" cy="28" r="2.8" fill="${suit.color}" opacity="0.35"/>
      <ellipse cx="60" cy="88" rx="36" ry="7" fill="${suit.color}" opacity="0.16"/>
    `;
  }
  // Tier 3 (8-10): Golden sunburst halo & twinkling stars
  return `
    <circle cx="60" cy="52" r="39" fill="${suit.colorTint}" opacity="0.88"/>
    <circle cx="60" cy="52" r="31" fill="none" stroke="${suit.accent}" stroke-width="1.8" stroke-dasharray="4 4" opacity="0.85"/>
    <g fill="${suit.accent}">
      <path d="M22 22l1.6 3.8 3.8 1.6-3.8 1.6-1.6 3.8-1.6-3.8-3.8-1.6 3.8-1.6Z"/>
      <path d="M98 20l1.6 3.8 3.8 1.6-3.8 1.6-1.6 3.8-1.6-3.8-3.8-1.6 3.8-1.6Z"/>
      <circle cx="98" cy="76" r="2.5"/>
      <circle cx="22" cy="74" r="2.5"/>
    </g>
    <ellipse cx="60" cy="90" rx="38" ry="6.5" fill="${suit.color}" opacity="0.2"/>
  `;
}

function buildLoafBody(suitId, coat) {
  // Tier 1 (2-4): Cozy loaf cat with curled tail
  return `
    <g>
      <!-- Curled tail -->
      <path d="M84 74 C98 72 99 56 89 56 C83 56 82 64 87 67" fill="none" stroke="${coat.outline}" stroke-width="6.5" stroke-linecap="round"/>
      <path d="M84 74 C98 72 99 56 89 56 C83 56 82 64 87 67" fill="none" stroke="${suitId === 'calico' ? coat.secondary : coat.base}" stroke-width="3.4" stroke-linecap="round"/>

      <!-- Loaf body -->
      <path d="M29 77 C29 55 42 47 60 47 C78 47 91 55 91 77 C91 83 84 85 60 85 C36 85 29 83 29 77Z" fill="${coat.base}" stroke="${coat.outline}" stroke-width="2.2"/>
      ${suitId === 'tuxedo' ? `<ellipse cx="60" cy="75" rx="14" ry="8" fill="${coat.secondary}"/>` : ''}
      ${suitId === 'calico' ? `<ellipse cx="77" cy="71" rx="9" ry="7" fill="${coat.stripe}" opacity="0.85"/>` : ''}
      ${suitId === 'orange' ? `<path d="M40 62 q6 -4 12 0 M68 62 q6 -4 12 0" fill="none" stroke="${coat.stripe}" stroke-width="2.2" stroke-linecap="round"/>` : ''}

      <!-- Ears -->
      <path d="M40 43 L36 22 L53 33 Z" fill="${coat.base}" stroke="${coat.outline}" stroke-width="2.2" stroke-linejoin="round"/>
      <path d="M80 43 L84 22 L67 33 Z" fill="${coat.base}" stroke="${coat.outline}" stroke-width="2.2" stroke-linejoin="round"/>
      <path d="M41 38 L39 27 L49 34 Z" fill="${coat.earInner}"/>
      <path d="M79 38 L81 27 L71 34 Z" fill="${coat.earInner}"/>

      <!-- Head -->
      <ellipse cx="60" cy="48" rx="23" ry="19" fill="${coat.base}" stroke="${coat.outline}" stroke-width="2.2"/>
      ${getBreedHeadMarkings(suitId, coat, 60, 48)}

      <!-- Cozy happy eyes -->
      <circle cx="51" cy="47" r="3.6" fill="${coat.eye}"/>
      <circle cx="69" cy="47" r="3.6" fill="${coat.eye}"/>
      <circle cx="51" cy="47" r="1.9" fill="#181414"/>
      <circle cx="69" cy="47" r="1.9" fill="#181414"/>
      <circle cx="49.8" cy="45.8" r="1.1" fill="#FFFFFF"/>
      <circle cx="67.8" cy="45.8" r="1.1" fill="#FFFFFF"/>

      <!-- Nose & smile -->
      <polygon points="57.8,52 62.2,52 60,54.8" fill="${coat.nose}"/>
      <path d="M56.5 56.8q1.8 1.8 3.5-.6 1.7 2.4 3.5.6" fill="none" stroke="${coat.outline}" stroke-width="1.6" stroke-linecap="round"/>

      <!-- Whiskers -->
      <g stroke="${coat.whisker}" stroke-width="1.3" stroke-linecap="round" opacity="0.8">
        <line x1="29" y1="49" x2="41" y2="51"/>
        <line x1="28" y1="54" x2="41" y2="54"/>
        <line x1="91" y1="49" x2="79" y2="51"/>
        <line x1="92" y1="54" x2="79" y2="54"/>
      </g>

      <!-- Tucked front paws -->
      <ellipse cx="49" cy="82" rx="7.5" ry="4.5" fill="${coat.paw}" stroke="${coat.outline}" stroke-width="1.8"/>
      <ellipse cx="71" cy="82" rx="7.5" ry="4.5" fill="${coat.paw}" stroke="${coat.outline}" stroke-width="1.8"/>
    </g>
  `;
}

function buildSittingBody(suitId, coat, suit) {
  // Tier 2 (5-7): Alert sitting adventurer kitty with swishing tail & neck scarf/bow
  return `
    <g>
      <!-- Swishing upright tail -->
      <path d="M78 82 C95 82 100 62 93 47 C89 39 82 43 85 50" fill="none" stroke="${coat.outline}" stroke-width="7" stroke-linecap="round"/>
      <path d="M78 82 C95 82 100 62 93 47 C89 39 82 43 85 50" fill="none" stroke="${suitId === 'ragdoll' ? coat.secondary : coat.base}" stroke-width="3.6" stroke-linecap="round"/>

      <!-- Sitting torso -->
      <path d="M40 85 C39 65 46 53 60 53 C74 53 81 65 80 85 Z" fill="${coat.base}" stroke="${coat.outline}" stroke-width="2.2" stroke-linejoin="round"/>
      ${suitId === 'tuxedo' ? `<path d="M51 56 L69 56 L65 84 L55 84 Z" fill="${coat.secondary}"/>` : ''}
      ${suitId === 'calico' ? `<circle cx="49" cy="72" r="7" fill="${coat.secondary}"/>` : ''}
      ${suitId === 'ragdoll' ? `<ellipse cx="60" cy="68" rx="13" ry="12" fill="#FFFFFF" opacity="0.8"/>` : ''}

      <!-- Front legs & paws -->
      <path d="M52 68 v17 M68 68 v17" stroke="${coat.outline}" stroke-width="1.8" stroke-linecap="round"/>
      <ellipse cx="48" cy="85" rx="6.5" ry="4" fill="${coat.paw}" stroke="${coat.outline}" stroke-width="1.8"/>
      <ellipse cx="72" cy="85" rx="6.5" ry="4" fill="${coat.paw}" stroke="${coat.outline}" stroke-width="1.8"/>

      <!-- Ears -->
      <path d="M41 37 L36 16 L54 27 Z" fill="${coat.base}" stroke="${coat.outline}" stroke-width="2.2" stroke-linejoin="round"/>
      <path d="M79 37 L84 16 L66 27 Z" fill="${coat.base}" stroke="${coat.outline}" stroke-width="2.2" stroke-linejoin="round"/>
      <path d="M42 32 L39 21 L50 28 Z" fill="${coat.earInner}"/>
      <path d="M78 32 L81 21 L70 28 Z" fill="${coat.earInner}"/>

      <!-- Head -->
      <ellipse cx="60" cy="42" rx="22" ry="18" fill="${coat.base}" stroke="${coat.outline}" stroke-width="2.2"/>
      ${getBreedHeadMarkings(suitId, coat, 60, 42)}

      <!-- Expressive alert eyes -->
      <circle cx="51" cy="41" r="4" fill="${coat.eye}"/>
      <circle cx="69" cy="41" r="4" fill="${coat.eye}"/>
      <ellipse cx="51" cy="41" rx="1.7" ry="2.6" fill="#181414"/>
      <ellipse cx="69" cy="41" rx="1.7" ry="2.6" fill="#181414"/>
      <circle cx="49.7" cy="39.5" r="1.2" fill="#FFFFFF"/>
      <circle cx="67.7" cy="39.5" r="1.2" fill="#FFFFFF"/>

      <!-- Nose & confident grin -->
      <polygon points="57.8,46 62.2,46 60,48.6" fill="${coat.nose}"/>
      <path d="M56 50.6q2 2 4-.6 2 2.6 4 .6" fill="none" stroke="${coat.outline}" stroke-width="1.6" stroke-linecap="round"/>

      <!-- Whiskers -->
      <g stroke="${coat.whisker}" stroke-width="1.3" stroke-linecap="round" opacity="0.85">
        <line x1="29" y1="43" x2="41" y2="45"/>
        <line x1="28" y1="48" x2="41" y2="48"/>
        <line x1="91" y1="43" x2="79" y2="45"/>
        <line x1="92" y1="48" x2="79" y2="48"/>
      </g>

      <!-- Adventurer collar / bow-tie -->
      <path d="M46 57 q14 6 28 0" fill="none" stroke="${suit.color}" stroke-width="4.5" stroke-linecap="round"/>
      <circle cx="60" cy="61" r="3.4" fill="${suit.accent}" stroke="${suit.colorDark}" stroke-width="1.4"/>
    </g>
  `;
}

function buildMajesticBody(suitId, coat, suit) {
  // Tier 3 (8-10): Apex majestic kitty on cushion / cloud with fluttering cape
  return `
    <g>
      <!-- Royal / adventurer cloak behind -->
      <path d="M38 58 L27 86 Q60 93 93 86 L82 58 Z" fill="${suit.color}" stroke="${suit.colorDark}" stroke-width="2" stroke-linejoin="round" opacity="0.92"/>

      <!-- Proud curled tail -->
      <path d="M80 82 C99 78 103 58 95 45" fill="none" stroke="${coat.outline}" stroke-width="6.5" stroke-linecap="round"/>
      <path d="M80 82 C99 78 103 58 95 45" fill="none" stroke="${suitId === 'calico' ? coat.stripe : coat.base}" stroke-width="3.2" stroke-linecap="round"/>

      <!-- Body -->
      <path d="M41 86 C40 66 47 56 60 56 C73 56 80 66 79 86 Z" fill="${coat.base}" stroke="${coat.outline}" stroke-width="2.2"/>
      ${suitId === 'tuxedo' ? `<path d="M51 58 L69 58 L66 85 L54 85 Z" fill="${coat.secondary}"/>` : ''}
      ${suitId === 'ragdoll' ? `<ellipse cx="60" cy="72" rx="14" ry="12" fill="#FFFFFF"/>` : ''}

      <!-- Paws -->
      <ellipse cx="48" cy="86" rx="6.5" ry="4" fill="${coat.paw}" stroke="${coat.outline}" stroke-width="1.8"/>
      <ellipse cx="72" cy="86" rx="6.5" ry="4" fill="${coat.paw}" stroke="${coat.outline}" stroke-width="1.8"/>

      <!-- Ears -->
      <path d="M40 40 L35 19 L53 30 Z" fill="${coat.base}" stroke="${coat.outline}" stroke-width="2.2" stroke-linejoin="round"/>
      <path d="M80 40 L85 19 L67 30 Z" fill="${coat.base}" stroke="${coat.outline}" stroke-width="2.2" stroke-linejoin="round"/>
      <path d="M41 35 L39 24 L49 31 Z" fill="${coat.earInner}"/>
      <path d="M79 35 L81 24 L71 31 Z" fill="${coat.earInner}"/>

      <!-- Head -->
      <ellipse cx="60" cy="45" rx="22" ry="18" fill="${coat.base}" stroke="${coat.outline}" stroke-width="2.2"/>
      ${getBreedHeadMarkings(suitId, coat, 60, 45)}

      <!-- Fierce / majestic gleaming eyes -->
      <circle cx="51" cy="44" r="4.2" fill="${coat.eye}"/>
      <circle cx="69" cy="44" r="4.2" fill="${coat.eye}"/>
      <ellipse cx="51" cy="44" rx="1.6" ry="2.8" fill="#181414"/>
      <ellipse cx="69" cy="44" rx="1.6" ry="2.8" fill="#181414"/>
      <circle cx="49.5" cy="42.5" r="1.3" fill="#FFFFFF"/>
      <circle cx="67.5" cy="42.5" r="1.3" fill="#FFFFFF"/>

      <!-- Nose & proud expression -->
      <polygon points="57.8,49 62.2,49 60,51.6" fill="${coat.nose}"/>
      <path d="M55.8 53.5q2.1 2 4.2-.6 2.1 2.6 4.2.6" fill="none" stroke="${coat.outline}" stroke-width="1.6" stroke-linecap="round"/>

      <!-- Whiskers -->
      <g stroke="${coat.whisker}" stroke-width="1.3" stroke-linecap="round">
        <line x1="28" y1="45" x2="41" y2="48"/>
        <line x1="27" y1="51" x2="41" y2="51"/>
        <line x1="92" y1="45" x2="79" y2="48"/>
        <line x1="93" y1="51" x2="79" y2="51"/>
      </g>

      <!-- Cloak clasp / bow-tie -->
      <path d="M51 59 l9 4 l9 -4 l-2 7 l-7 -2 l-7 2 Z" fill="${suit.accent}" stroke="${suit.colorDark}" stroke-width="1.5" stroke-linejoin="round"/>
    </g>
  `;
}

function buildTierAccessory(suitId, suit, tier) {
  if (tier === 1) {
    // Little floating toy / paw motif
    if (suitId === 'orange') {
      return `<circle cx="28" cy="78" r="7" fill="${suit.color}" stroke="${suit.colorDark}" stroke-width="1.6"/><path d="M23 76 q5 -3 10 0 M24 81 q4 2 8 -1" stroke="#FFF0E1" stroke-width="1.2" fill="none"/>`;
    }
    if (suitId === 'ragdoll') {
      return `<path d="M22 83 h14 a3.5 3.5 0 0 0 0-7 a4.5 4.5 0 0 0-9-1 a3.5 3.5 0 0 0-5 8Z" fill="#FFFFFF" stroke="${suit.color}" stroke-width="1.4"/>`;
    }
    return '';
  }

  if (tier === 2) {
    // Cute breed-specific mid-tier badge
    if (suitId === 'tuxedo') {
      return `<path d="M52 57 l8 4 l8 -4 v7 l-8 -3 l-8 3Z" fill="${suit.color}" stroke="${suit.colorDark}" stroke-width="1.3"/>`;
    }
    if (suitId === 'void') {
      return `<path d="M26 24 a5 5 0 1 0 6 6 a4 4 0 1 1 -6 -6Z" fill="${suit.accent}"/>`;
    }
    return '';
  }

  // Tier 3 (8-10): Tiny golden crown / floating halo perched between ears!
  if (suitId === 'ragdoll') {
    return `<ellipse cx="60" cy="18" rx="13" ry="3.8" fill="none" stroke="${suit.accent}" stroke-width="2.4"/>`;
  }
  return `
    <path d="M48 25 L50 13 L56 19 L60 11 L64 19 L70 13 L72 25 Z" fill="#F5BE3A" stroke="#8C590C" stroke-width="1.7" stroke-linejoin="round"/>
    <circle cx="60" cy="20.5" r="1.6" fill="${suit.color}"/>
  `;
}

/**
 * Vintage tabletop card-back illustration for Draw Deck and opponent's hand.
 */
export function getCardBackSvg() {
  return `
    <svg class="card-back-svg" viewBox="0 0 100 140" aria-hidden="true">
      <rect x="2" y="2" width="96" height="136" rx="11" fill="#3B2B25" stroke="#D9B07A" stroke-width="2.4"/>
      <rect x="8" y="8" width="84" height="124" rx="7" fill="none" stroke="#D9B07A" stroke-width="1.2" stroke-dasharray="3 3" opacity="0.7"/>

      <!-- Corner paw dots -->
      <g fill="#E5C290" opacity="0.65">
        <circle cx="17" cy="17" r="2.2"/>
        <circle cx="83" cy="17" r="2.2"/>
        <circle cx="17" cy="123" r="2.2"/>
        <circle cx="83" cy="123" r="2.2"/>
      </g>

      <!-- Central ornate medallion with cozy cat silhouette -->
      <circle cx="50" cy="70" r="26" fill="#523C33" stroke="#E5C290" stroke-width="1.6"/>
      <path d="M38 64 L36 49 L47 57 Q50 56 53 57 L64 49 L62 64 C66 72 62 84 50 84 C38 84 34 72 38 64Z" fill="#F5E6D0"/>
      <!-- Closed peaceful eyes -->
      <path d="M42 68 q3 2.6 6 0 M52 68 q3 2.6 6 0" fill="none" stroke="#3B2B25" stroke-width="1.8" stroke-linecap="round"/>
      <polygon points="48.4,72 51.6,72 50,74.2" fill="#C96B4B"/>
      <path d="M36 40 l14 -8 l14 8" fill="none" stroke="#E5C290" stroke-width="1.2" opacity="0.6"/>
      <path d="M36 100 l14 8 l14 -8" fill="none" stroke="#E5C290" stroke-width="1.2" opacity="0.6"/>
    </svg>
  `;
}

/**
 * Brand mascot logo mark for header & start screen.
 */
export function getBrandCatSvg() {
  return `
    <svg class="brand-cat-svg" viewBox="0 0 40 40" aria-hidden="true">
      <circle cx="20" cy="20" r="19" fill="#D66821"/>
      <path d="M11 22 L9 10 L17 16 Q20 15 23 16 L31 10 L29 22 C31 28 27 33 20 33 C13 33 9 28 11 22Z" fill="#FFF7EC"/>
      <circle cx="16" cy="22" r="2" fill="#2C221E"/>
      <circle cx="24" cy="22" r="2" fill="#2C221E"/>
      <polygon points="18.6,25 21.4,25 20,27" fill="#D66821"/>
      <path d="M17.2 28.4q1.4 1.4 2.8-.4 1.4 1.8 2.8.4" fill="none" stroke="#2C221E" stroke-width="1.4" stroke-linecap="round"/>
    </svg>
  `;
}
