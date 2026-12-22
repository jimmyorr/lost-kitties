import './style.css';
import { getSuitIconSvg } from '../art/suitIcons.js';
import { hasCardTheme } from '../themes/index.js';
import { DEFAULT_GALLERY_THEME_ID, buildGalleryModel } from './data.js';

const PREFS_KEY = 'lost-kitties-prefs-v1';
const VALID_VIEWS = new Set(['square', 'portrait', 'raw']);

const rootEl = document.querySelector('#gallery-app');

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function readInitialDarkMode() {
  return document.documentElement.classList.contains('dark-mode');
}

function applyDarkMode(isDark) {
  document.documentElement.classList.toggle('dark-mode', isDark);
  document.documentElement.classList.toggle('light-mode', !isDark);
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) {
    meta.setAttribute('content', isDark ? '#0e0f12' : '#f4f4f5');
  }
  try {
    const raw = localStorage.getItem(PREFS_KEY);
    const parsed = raw ? JSON.parse(raw) : {};
    localStorage.setItem(
      PREFS_KEY,
      JSON.stringify({ ...(parsed && typeof parsed === 'object' ? parsed : {}), theme: isDark ? 'dark' : 'light' })
    );
  } catch {
    /* ignore storage errors */
  }
}

function readUrlState() {
  const params = new URLSearchParams(window.location.search);
  const rawTheme = params.get('theme');
  const rawView = params.get('view');
  const rawSuit = params.get('suit');
  const rawMissing = params.get('missing');

  return {
    themeId: rawTheme && hasCardTheme(rawTheme) ? rawTheme : DEFAULT_GALLERY_THEME_ID,
    view: rawView && VALID_VIEWS.has(rawView) ? rawView : 'square',
    suitFilter: rawSuit || 'all',
    showMissing: rawMissing === '1',
    isDark: readInitialDarkMode(),
    lightboxId: null,
    lightboxView: null,
  };
}

function syncUrlState() {
  try {
    const url = new URL(window.location.href);
    url.searchParams.set('theme', state.themeId);
    url.searchParams.set('view', state.view);
    if (state.suitFilter === 'all') url.searchParams.delete('suit');
    else url.searchParams.set('suit', state.suitFilter);
    if (state.showMissing) url.searchParams.set('missing', '1');
    else url.searchParams.delete('missing');
    window.history.replaceState(null, '', url.toString());
  } catch {
    /* ignore history errors */
  }
}

const state = readUrlState();

function getVisibleItems(model) {
  const isPartial = model.theme.artStyle === 'image' && !model.coverage.isComplete;
  const items = [];

  for (const group of model.groups) {
    if (state.suitFilter !== 'all' && state.suitFilter !== group.suitId) continue;
    for (const item of group.items) {
      if (isPartial && !state.showMissing && !item.hasArt) continue;
      items.push(item);
    }
  }

  if (model.cardBack && (state.suitFilter === 'all' || state.suitFilter === 'back')) {
    items.push(model.cardBack);
  }

  return items;
}

function renderCardVisual(item, viewMode) {
  const isRaw = viewMode === 'raw';
  const isPortrait = viewMode === 'portrait';
  const isBack = item.kind === 'back';
  const isIllustrated = item.hasArt;
  const isMissing = !isIllustrated && item.assetPath !== null;

  const classes = [
    'gallery-card',
    item.suitId ? `suit--${item.suitId}` : '',
    item.isWager ? 'gallery-card--wager' : '',
    isIllustrated ? 'gallery-card--illustrated' : '',
    isBack ? 'gallery-card--back' : '',
    isPortrait ? 'gallery-card--portrait' : '',
    isRaw ? 'gallery-card--raw' : '',
    isMissing ? 'gallery-card--missing' : '',
  ]
    .filter(Boolean)
    .join(' ');

  const objectPosition = isPortrait || isRaw || isBack ? 'center center' : item.focalPoint;

  let innerHtml = '';
  if (isIllustrated && item.art.kind === 'image') {
    innerHtml = `
      <span class="card-art" aria-hidden="true">
        <img
          class="card-art__img"
          src="${escapeHtml(item.art.url)}"
          alt=""
          draggable="false"
          style="object-position: ${escapeHtml(objectPosition)};"
        />
      </span>
      ${isRaw || isBack ? '' : '<span class="card-frame" aria-hidden="true"></span>'}
      ${
        isRaw || isBack
          ? ''
          : `<span class="gallery-card__index">
               <span class="gallery-card__rank">${item.rankText}</span>
               ${getSuitIconSvg(item.suitId)}
             </span>`
      }
    `;
  } else {
    innerHtml = `
      <span class="gallery-card__rank">${item.rankText}</span>
      ${item.suitId ? getSuitIconSvg(item.suitId) : ''}
      ${item.suit ? `<span class="gallery-card__suit">${escapeHtml(item.suit.breedName)}</span>` : ''}
      ${isMissing ? '<span class="gallery-card__todo">Pending</span>' : ''}
    `;
  }

  return `
    <div class="gallery-slot">
      <button
        class="${classes}"
        type="button"
        data-action="open-lightbox"
        data-item-id="${escapeHtml(item.id)}"
        aria-label="${escapeHtml(item.title)}"
      >
        ${innerHtml}
      </button>
      <div class="gallery-slot__meta">
        <span>${escapeHtml(item.shortLabel)}</span>
        ${
          !isBack && isIllustrated && viewMode === 'square'
            ? `<span class="gallery-slot__focal" title="CSS object-position focal point">${escapeHtml(item.focalPoint)}</span>`
            : ''
        }
      </div>
    </div>
  `;
}

function renderLightbox(model, visibleItems) {
  if (!state.lightboxId) return '';
  const idx = visibleItems.findIndex((item) => item.id === state.lightboxId);
  if (idx === -1) return '';

  const item = visibleItems[idx];
  const lbView = state.lightboxView || (state.view === 'raw' ? 'raw' : 'portrait');
  const isRaw = lbView === 'raw';
  const isSquare = lbView === 'square';
  const isBack = item.kind === 'back';
  const isIllustrated = item.hasArt;
  const objectPosition = isSquare && !isBack ? item.focalPoint : 'center center';

  const cardClasses = [
    'lightbox__card',
    item.suitId ? `suit--${item.suitId}` : '',
    isIllustrated ? 'lightbox__card--illustrated' : '',
    isSquare ? 'lightbox__card--square' : '',
    isRaw ? 'lightbox__card--raw' : '',
  ]
    .filter(Boolean)
    .join(' ');

  let cardInner = '';
  if (isIllustrated && item.art.kind === 'image') {
    cardInner = `
      <span class="card-art" aria-hidden="true">
        <img
          class="card-art__img"
          src="${escapeHtml(item.art.url)}"
          alt="${escapeHtml(item.title)}"
          draggable="false"
          style="object-position: ${escapeHtml(objectPosition)};"
        />
      </span>
      ${isRaw || isBack ? '' : '<span class="card-frame" aria-hidden="true"></span>'}
      ${
        isRaw || isBack
          ? ''
          : `<span class="lightbox__index">
               <span class="lightbox__rank">${item.rankText}</span>
               ${getSuitIconSvg(item.suitId)}
             </span>`
      }
    `;
  } else {
    cardInner = `
      <span class="lightbox__rank">${item.rankText}</span>
      ${item.suitId ? getSuitIconSvg(item.suitId) : ''}
      ${item.suit ? `<span class="lightbox__suit">${escapeHtml(item.suit.name)} · ${escapeHtml(item.suit.breedName)}</span>` : ''}
    `;
  }

  return `
    <div
      class="lightbox"
      id="gallery-lightbox"
      role="dialog"
      aria-modal="true"
      aria-label="${escapeHtml(item.title)}"
      data-card-theme="${escapeHtml(model.theme.id)}"
      data-backdrop-close="true"
    >
      <div class="lightbox__topbar">
        <span class="lightbox__counter">${idx + 1} / ${visibleItems.length}</span>
        <div class="lightbox__actions">
          ${
            isIllustrated && !isBack
              ? `
                <button class="lightbox__pill ${lbView === 'portrait' ? 'lightbox__pill--active' : ''}" type="button" data-action="set-lightbox-view" data-value="portrait">2:3 Card</button>
                <button class="lightbox__pill ${lbView === 'square' ? 'lightbox__pill--active' : ''}" type="button" data-action="set-lightbox-view" data-value="square">1:1 Square</button>
                <button class="lightbox__pill ${lbView === 'raw' ? 'lightbox__pill--active' : ''}" type="button" data-action="set-lightbox-view" data-value="raw">Raw Art</button>
              `
              : ''
          }
          <button class="lightbox__close" type="button" data-action="close-lightbox" aria-label="Close viewer">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <line x1="18" y1="6" x2="6" y2="18" />
              <line x1="6" y1="6" x2="18" y2="18" />
            </svg>
          </button>
        </div>
      </div>

      ${
        visibleItems.length > 1
          ? `
            <button class="lightbox__nav lightbox__nav--prev" type="button" data-action="prev-lightbox" aria-label="Previous card">‹</button>
            <button class="lightbox__nav lightbox__nav--next" type="button" data-action="next-lightbox" aria-label="Next card">›</button>
          `
          : ''
      }

      <div class="lightbox__stage">
        <div class="${cardClasses}">
          ${cardInner}
        </div>
        <div class="lightbox__meta">
          <div class="lightbox__caption">${escapeHtml(item.title)}</div>
          <div class="lightbox__debug">
            ${item.assetPath ? `<code>${escapeHtml(item.assetPath)}</code>` : ''}
            ${!isBack && isIllustrated ? `<code>focal: ${escapeHtml(item.focalPoint)}</code>` : ''}
            <code>${item.hasArt ? '400×600 (2:3)' : 'minimal fallback'}</code>
          </div>
        </div>
      </div>
    </div>
  `;
}

function render() {
  const model = buildGalleryModel(state.themeId);
  const visibleItems = getVisibleItems(model);
  const isPartial = model.theme.artStyle === 'image' && !model.coverage.isComplete;
  const gridModifier = state.view === 'square' ? '' : 'card-grid--portrait';

  const sectionsHtml = model.groups
    .filter((group) => state.suitFilter === 'all' || state.suitFilter === group.suitId)
    .map((group) => {
      const groupItems = isPartial && !state.showMissing
        ? group.items.filter((item) => item.hasArt)
        : group.items;

      if (groupItems.length === 0) return '';

      return `
        <section class="suit-section suit--${group.suitId}">
          <div class="suit-section__header">
            <h2 class="suit-section__title">
              ${getSuitIconSvg(group.suitId)}
              <span>${escapeHtml(group.suit.name)}</span>
              <span class="suit-section__breed">· ${escapeHtml(group.suit.breedName)}</span>
            </h2>
            <span class="suit-section__count">
              ${
                model.theme.artStyle === 'minimal'
                  ? `${group.totalCount} cards`
                  : `${group.illustratedCount}/${group.totalCount} illustrated`
              }
            </span>
          </div>
          <div class="card-grid ${gridModifier}">
            ${groupItems.map((item) => renderCardVisual(item, state.view)).join('')}
          </div>
        </section>
      `;
    })
    .filter(Boolean)
    .join('');

  const cardBackHtml =
    model.cardBack && (state.suitFilter === 'all' || state.suitFilter === 'back')
      ? `
        <section class="suit-section">
          <div class="suit-section__header">
            <h2 class="suit-section__title">
              <span>Card Back</span>
            </h2>
            <span class="suit-section__count">Deck &amp; hidden hand</span>
          </div>
          <div class="card-grid card-grid--back">
            ${renderCardVisual(model.cardBack, 'portrait')}
          </div>
        </section>
      `
      : '';

  const coverageText =
    model.theme.artStyle === 'minimal'
      ? 'Procedural minimal typography'
      : `${model.coverage.illustratedCount}/${model.coverage.totalSlots} card faces${model.cardBack ? ' + card back' : ''}`;

  rootEl.innerHTML = `
    <div class="gallery-page" data-card-theme="${escapeHtml(model.theme.id)}">
      <header class="gallery-header">
        <div class="gallery-header__left">
          <a class="back-link" href="../">← Game</a>
          <div class="gallery-title-wrap">
            <h1 class="gallery-title">Lost Kitties · Card Gallery</h1>
            <p class="gallery-subtitle">${escapeHtml(model.theme.name)}${model.theme.description ? ` — ${escapeHtml(model.theme.description)}` : ''}</p>
          </div>
        </div>
        <div class="gallery-header__right">
          <button class="mode-btn" type="button" data-action="toggle-dark">
            ${state.isDark ? 'Light mode' : 'Dark mode'}
          </button>
        </div>
      </header>

      <div class="controls-bar">
        <div class="controls-row">
          <div class="pill-group" role="group" aria-label="Card theme">
            ${model.themes
              .map(({ theme, coverage }) => {
                const countLabel =
                  theme.artStyle === 'minimal'
                    ? ''
                    : `<span class="pill__count">${coverage.illustratedCount}/${coverage.totalSlots}</span>`;
                return `
                  <button
                    class="pill ${theme.id === model.theme.id ? 'pill--active' : ''}"
                    type="button"
                    data-action="set-theme"
                    data-value="${escapeHtml(theme.id)}"
                    aria-pressed="${theme.id === model.theme.id}"
                  >
                    <span>${escapeHtml(theme.shortName)}</span>
                    ${countLabel}
                  </button>
                `;
              })
              .join('')}
          </div>

          <div class="segmented" role="group" aria-label="Card view mode">
            <button class="seg-btn ${state.view === 'square' ? 'seg-btn--active' : ''}" type="button" data-action="set-view" data-value="square">1:1 Square</button>
            <button class="seg-btn ${state.view === 'portrait' ? 'seg-btn--active' : ''}" type="button" data-action="set-view" data-value="portrait">2:3 Card</button>
            <button class="seg-btn ${state.view === 'raw' ? 'seg-btn--active' : ''}" type="button" data-action="set-view" data-value="raw">Raw Art</button>
          </div>
        </div>

        <div class="controls-row">
          <div class="pill-group" role="group" aria-label="Filter by suit">
            <button class="pill ${state.suitFilter === 'all' ? 'pill--active' : ''}" type="button" data-action="set-suit" data-value="all">All</button>
            ${model.groups
              .map(
                (g) => `
                  <button
                    class="pill suit--${g.suitId} ${state.suitFilter === g.suitId ? 'pill--active' : ''}"
                    type="button"
                    data-action="set-suit"
                    data-value="${escapeHtml(g.suitId)}"
                  >
                    ${getSuitIconSvg(g.suitId)}
                    <span>${escapeHtml(g.suit.breedName)}</span>
                  </button>
                `
              )
              .join('')}
            ${
              model.cardBack
                ? `<button class="pill ${state.suitFilter === 'back' ? 'pill--active' : ''}" type="button" data-action="set-suit" data-value="back">Back</button>`
                : ''
            }
          </div>

          <div class="theme-meta-note">
            <span class="status-badge ${model.coverage.isComplete ? 'status-badge--complete' : ''}">
              ${escapeHtml(coverageText)}
            </span>
            ${
              isPartial
                ? `<button class="pill ${state.showMissing ? 'pill--active' : ''}" type="button" data-action="toggle-missing">${state.showMissing ? 'Showing all 50 slots' : 'Show missing slots'}</button>`
                : ''
            }
          </div>
        </div>
      </div>

      <main>
        ${sectionsHtml || cardBackHtml ? `${sectionsHtml}${cardBackHtml}` : '<p class="empty-state">No cards match this filter.</p>'}
      </main>
    </div>

    ${renderLightbox(model, visibleItems)}
  `;
}

function stepLightbox(delta) {
  if (!state.lightboxId) return;
  const model = buildGalleryModel(state.themeId);
  const visibleItems = getVisibleItems(model);
  if (visibleItems.length === 0) return;
  const idx = visibleItems.findIndex((item) => item.id === state.lightboxId);
  if (idx === -1) return;
  const nextIdx = (idx + delta + visibleItems.length) % visibleItems.length;
  state.lightboxId = visibleItems[nextIdx].id;
  render();
}

rootEl.addEventListener('click', (event) => {
  const target = event.target instanceof Element ? event.target : event.target?.parentElement;
  if (!target) return;

  if (target.matches('[data-backdrop-close="true"]')) {
    state.lightboxId = null;
    state.lightboxView = null;
    render();
    return;
  }

  const actionEl = target.closest('[data-action]');
  if (!actionEl) return;

  const { action, value, itemId } = actionEl.dataset;
  switch (action) {
    case 'set-theme':
      if (value && hasCardTheme(value)) {
        state.themeId = value;
        state.lightboxId = null;
        state.lightboxView = null;
        if (state.suitFilter === 'back' && !buildGalleryModel(value).cardBack) {
          state.suitFilter = 'all';
        }
        syncUrlState();
        render();
      }
      break;
    case 'set-view':
      if (value && VALID_VIEWS.has(value)) {
        state.view = value;
        syncUrlState();
        render();
      }
      break;
    case 'set-suit':
      state.suitFilter = value || 'all';
      syncUrlState();
      render();
      break;
    case 'toggle-missing':
      state.showMissing = !state.showMissing;
      syncUrlState();
      render();
      break;
    case 'toggle-dark':
      state.isDark = !state.isDark;
      applyDarkMode(state.isDark);
      render();
      break;
    case 'open-lightbox':
      state.lightboxId = itemId || null;
      state.lightboxView = null;
      render();
      break;
    case 'close-lightbox':
      state.lightboxId = null;
      state.lightboxView = null;
      render();
      break;
    case 'prev-lightbox':
      stepLightbox(-1);
      break;
    case 'next-lightbox':
      stepLightbox(1);
      break;
    case 'set-lightbox-view':
      if (value && VALID_VIEWS.has(value)) {
        state.lightboxView = value;
        render();
      }
      break;
    default:
      break;
  }
});

document.addEventListener('keydown', (event) => {
  if (!state.lightboxId) return;
  if (event.key === 'Escape') {
    state.lightboxId = null;
    state.lightboxView = null;
    render();
  } else if (event.key === 'ArrowLeft') {
    event.preventDefault();
    stepLightbox(-1);
  } else if (event.key === 'ArrowRight') {
    event.preventDefault();
    stepLightbox(1);
  } else if (event.key.toLowerCase() === 'v') {
    const order = ['portrait', 'square', 'raw'];
    const current = state.lightboxView || (state.view === 'raw' ? 'raw' : 'portrait');
    state.lightboxView = order[(order.indexOf(current) + 1) % order.length];
    render();
  }
});

// Touch swipe navigation inside the lightbox
let swipeStartX = null;
let swipeStartY = null;

rootEl.addEventListener(
  'touchstart',
  (event) => {
    if (!state.lightboxId || event.touches.length !== 1) return;
    swipeStartX = event.touches[0].clientX;
    swipeStartY = event.touches[0].clientY;
  },
  { passive: true }
);

rootEl.addEventListener(
  'touchend',
  (event) => {
    if (!state.lightboxId || swipeStartX === null || event.changedTouches.length !== 1) {
      swipeStartX = null;
      swipeStartY = null;
      return;
    }
    const dx = event.changedTouches[0].clientX - swipeStartX;
    const dy = event.changedTouches[0].clientY - swipeStartY;
    swipeStartX = null;
    swipeStartY = null;
    if (Math.abs(dx) > 48 && Math.abs(dx) > Math.abs(dy) * 1.4) {
      stepLightbox(dx > 0 ? -1 : 1);
    }
  },
  { passive: true }
);

render();
