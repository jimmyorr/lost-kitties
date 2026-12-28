import './style.css';
import { getSuitIconSvg } from '../art/suitIcons.js';
import {
  hasCardTheme,
  hasSelectableCardTheme,
  normalizeCardThemeId,
} from '../themes/index.js';
import { DEFAULT_GALLERY_THEME_ID, buildGalleryModel } from './data.js';

const PREFS_KEY = 'lost-kitties-prefs-v1';
const VALID_VIEWS = new Set(['square', 'portrait', 'raw']);
const VALID_ORIGINS = new Set(['menu', 'game']);

const rootEl = document.querySelector('#gallery-app');

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function readPrefs() {
  try {
    const raw = localStorage.getItem(PREFS_KEY);
    const parsed = raw ? JSON.parse(raw) : null;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function saveActiveCardTheme(themeId) {
  try {
    const prefs = readPrefs();
    localStorage.setItem(PREFS_KEY, JSON.stringify({ ...prefs, cardTheme: themeId }));
  } catch {
    /* ignore storage errors */
  }
}

const colorSchemeQuery = window.matchMedia?.('(prefers-color-scheme: dark)');

function syncAppearanceFromPrefs() {
  const prefs = readPrefs();
  const theme = prefs.theme === 'light' || prefs.theme === 'dark' ? prefs.theme : 'system';
  const isDark =
    theme === 'dark' || (theme !== 'light' && Boolean(colorSchemeQuery?.matches));
  document.documentElement.classList.toggle('dark-mode', isDark);
  document.documentElement.classList.toggle('light-mode', !isDark);
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) {
    meta.setAttribute('content', isDark ? '#0e0f12' : '#f4f4f5');
  }
}

syncAppearanceFromPrefs();
colorSchemeQuery?.addEventListener?.('change', syncAppearanceFromPrefs);

function readInitialState() {
  const params = new URLSearchParams(window.location.search);
  const prefs = readPrefs();
  const activeCardTheme = normalizeCardThemeId(prefs.cardTheme);
  const isDebug = params.get('debug') === '1';
  const rawTheme = params.get('theme');
  const rawView = params.get('view');
  const rawSuit = params.get('suit');
  const rawMissing = params.get('missing');
  const rawFrom = params.get('from');

  const defaultThemeId =
    activeCardTheme !== 'minimal' && hasCardTheme(activeCardTheme)
      ? activeCardTheme
      : DEFAULT_GALLERY_THEME_ID;
  const defaultView = isDebug ? 'square' : 'portrait';

  return {
    themeId: rawTheme && hasCardTheme(rawTheme) ? rawTheme : defaultThemeId,
    activeCardTheme,
    view: rawView && VALID_VIEWS.has(rawView) ? rawView : defaultView,
    suitFilter: rawSuit || 'all',
    showMissing: rawMissing === '1',
    from: rawFrom && VALID_ORIGINS.has(rawFrom) ? rawFrom : null,
    isDebug,
    lightboxId: null,
    lightboxView: null,
  };
}

function syncUrlState() {
  try {
    const url = new URL(window.location.href);
    url.searchParams.set('theme', state.themeId);
    if (state.isDebug) {
      url.searchParams.set('debug', '1');
      url.searchParams.set('view', state.view);
    } else {
      url.searchParams.delete('debug');
      url.searchParams.delete('view');
    }
    if (state.from) url.searchParams.set('from', state.from);
    else url.searchParams.delete('from');
    if (state.suitFilter === 'all') url.searchParams.delete('suit');
    else url.searchParams.set('suit', state.suitFilter);
    if (state.isDebug && state.showMissing) url.searchParams.set('missing', '1');
    else url.searchParams.delete('missing');
    window.history.replaceState(null, '', url.toString());
  } catch {
    /* ignore history errors */
  }
}

const state = readInitialState();

function getBackDestination() {
  if (state.from === 'menu') {
    return { href: '../?menu=1', label: 'Menu' };
  }
  if (state.from === 'game') {
    return { href: '../', label: 'Game' };
  }
  return { href: '../', label: 'Lost Kitties' };
}

function getVisibleBacks(model) {
  if (state.isDebug) return model.cardBacks;
  if (model.cardBack) return [model.cardBack];
  return model.cardBacks;
}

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

  const backs = getVisibleBacks(model);
  if (backs.length > 0 && (state.suitFilter === 'all' || state.suitFilter === 'back')) {
    items.push(...backs);
  }

  return items;
}

function renderCardVisual(item, viewMode) {
  const isRaw = viewMode === 'raw';
  const isPortrait = viewMode === 'portrait';
  const isBack = item.kind === 'back';
  const isSquareBack = isBack && item.backVariant === 'square';
  const isIllustrated = item.hasArt;
  const isMissing = !isIllustrated && item.assetPath !== null;

  const classes = [
    'gallery-card',
    item.suitId ? `suit--${item.suitId}` : '',
    item.isWager ? 'gallery-card--wager' : '',
    isIllustrated ? 'gallery-card--illustrated' : '',
    isBack ? 'gallery-card--back' : '',
    isSquareBack ? 'gallery-card--back-square' : '',
    isPortrait && !isSquareBack ? 'gallery-card--portrait' : '',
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

  const metaHtml = state.isDebug
    ? `
      <div class="gallery-slot__meta">
        <span>${escapeHtml(item.shortLabel)}</span>
        ${
          !isBack && isIllustrated && viewMode === 'square'
            ? `<span class="gallery-slot__focal" title="CSS object-position focal point">${escapeHtml(item.focalPoint)}</span>`
            : ''
        }
      </div>
    `
    : '';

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
      ${metaHtml}
    </div>
  `;
}

const pageRoot = document.createElement('div');
pageRoot.id = 'gallery-page-root';
const lightboxRoot = document.createElement('div');
lightboxRoot.id = 'gallery-lightbox-root';
rootEl.replaceChildren(pageRoot, lightboxRoot);

const preloadedUrls = new Set();

function preloadAdjacent(visibleItems, idx) {
  if (visibleItems.length <= 1) return;
  for (const offset of [-1, 1]) {
    const neighbor = visibleItems[(idx + offset + visibleItems.length) % visibleItems.length];
    const url = neighbor?.art?.kind === 'image' ? neighbor.art.url : null;
    if (url && !preloadedUrls.has(url)) {
      preloadedUrls.add(url);
      const img = new Image();
      img.src = url;
    }
  }
}

function createLightboxShell() {
  const viewButtonsHtml = state.isDebug
    ? `
      <button class="lightbox__pill" type="button" data-action="set-lightbox-view" data-value="portrait">2:3 Card</button>
      <button class="lightbox__pill" type="button" data-action="set-lightbox-view" data-value="square">1:1 Square</button>
      <button class="lightbox__pill" type="button" data-action="set-lightbox-view" data-value="raw">Raw Art</button>
    `
    : `
      <button class="lightbox__pill" type="button" data-action="set-lightbox-view" data-value="portrait">Card</button>
      <button class="lightbox__pill" type="button" data-action="set-lightbox-view" data-value="raw">Art only</button>
    `;

  lightboxRoot.innerHTML = `
    <div
      class="lightbox"
      id="gallery-lightbox"
      role="dialog"
      aria-modal="true"
      data-backdrop-close="true"
    >
      <div class="lightbox__topbar">
        <span class="lightbox__counter" data-lb-counter></span>
        <div class="lightbox__actions">
          <div class="lightbox__actions" data-lb-view-pills>
            ${viewButtonsHtml}
          </div>
          <button class="lightbox__close" type="button" data-action="close-lightbox" aria-label="Close viewer">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <line x1="18" y1="6" x2="6" y2="18" />
              <line x1="6" y1="6" x2="18" y2="18" />
            </svg>
          </button>
        </div>
      </div>

      <button class="lightbox__nav lightbox__nav--prev" type="button" data-action="prev-lightbox" data-lb-nav aria-label="Previous card">‹</button>
      <button class="lightbox__nav lightbox__nav--next" type="button" data-action="next-lightbox" data-lb-nav aria-label="Next card">›</button>

      <div class="lightbox__stage">
        <div class="lightbox__card" data-lb-card></div>
        <div class="lightbox__meta">
          <div class="lightbox__caption" data-lb-caption></div>
          <div class="lightbox__debug" data-lb-debug></div>
        </div>
      </div>
    </div>
  `;
  return lightboxRoot.querySelector('#gallery-lightbox');
}

function renderLightbox(model = buildGalleryModel(state.themeId)) {
  if (!state.lightboxId) {
    if (lightboxRoot.childElementCount > 0) {
      lightboxRoot.innerHTML = '';
    }
    return;
  }

  const visibleItems = getVisibleItems(model);
  const idx = visibleItems.findIndex((item) => item.id === state.lightboxId);
  if (idx === -1) {
    state.lightboxId = null;
    lightboxRoot.innerHTML = '';
    return;
  }

  const item = visibleItems[idx];
  const lbView = state.lightboxView || (state.view === 'raw' ? 'raw' : 'portrait');
  const isRaw = lbView === 'raw';
  const isSquare = lbView === 'square';
  const isBack = item.kind === 'back';
  const isIllustrated = item.hasArt;
  const objectPosition = isSquare && !isBack ? item.focalPoint : 'center center';

  const lbEl = lightboxRoot.querySelector('#gallery-lightbox') || createLightboxShell();
  lbEl.setAttribute('aria-label', item.title);
  lbEl.dataset.cardTheme = model.theme.id;

  const counterEl = lbEl.querySelector('[data-lb-counter]');
  counterEl.textContent = `${idx + 1} / ${visibleItems.length}`;

  const pillsWrap = lbEl.querySelector('[data-lb-view-pills]');
  const showViewPills = isIllustrated && !isBack;
  pillsWrap.style.display = showViewPills ? '' : 'none';
  if (showViewPills) {
    for (const btn of pillsWrap.querySelectorAll('[data-action="set-lightbox-view"]')) {
      btn.classList.toggle('lightbox__pill--active', btn.dataset.value === lbView);
    }
  }

  const showNav = visibleItems.length > 1;
  for (const navBtn of lbEl.querySelectorAll('[data-lb-nav]')) {
    navBtn.style.display = showNav ? '' : 'none';
  }

  const isSquareBack = isBack && item.backVariant === 'square';
  const cardEl = lbEl.querySelector('[data-lb-card]');
  cardEl.className = [
    'lightbox__card',
    item.suitId ? `suit--${item.suitId}` : '',
    isIllustrated ? 'lightbox__card--illustrated' : '',
    isSquare || isSquareBack ? 'lightbox__card--square' : '',
    isRaw ? 'lightbox__card--raw' : '',
  ]
    .filter(Boolean)
    .join(' ');

  if (isIllustrated && item.art.kind === 'image') {
    let artWrap = cardEl.querySelector('.card-art');
    let imgEl = artWrap?.querySelector('.card-art__img');
    if (!artWrap || !imgEl) {
      cardEl.innerHTML = `
        <span class="card-art" aria-hidden="true">
          <img class="card-art__img" draggable="false" />
        </span>
        <span class="card-frame" aria-hidden="true"></span>
        <span class="lightbox__index"></span>
      `;
      artWrap = cardEl.querySelector('.card-art');
      imgEl = artWrap.querySelector('.card-art__img');
    }

    if (imgEl.getAttribute('src') !== item.art.url) {
      imgEl.src = item.art.url;
    }
    imgEl.alt = item.title;
    imgEl.style.objectPosition = objectPosition;

    const frameEl = cardEl.querySelector('.card-frame');
    const indexEl = cardEl.querySelector('.lightbox__index');
    const showOverlays = !isRaw && !isBack;
    frameEl.style.display = showOverlays ? '' : 'none';
    indexEl.style.display = showOverlays ? '' : 'none';
    if (showOverlays) {
      indexEl.innerHTML = `
        <span class="lightbox__rank">${item.rankText}</span>
        ${getSuitIconSvg(item.suitId)}
      `;
    }
  } else {
    cardEl.innerHTML = `
      <span class="lightbox__rank">${item.rankText}</span>
      ${item.suitId ? getSuitIconSvg(item.suitId) : ''}
      ${item.suit ? `<span class="lightbox__suit">${escapeHtml(item.suit.name)} · ${escapeHtml(item.suit.breedName)}</span>` : ''}
    `;
  }

  const captionText = isBack && !state.isDebug ? `${model.theme.name} · Card back` : item.title;
  lbEl.querySelector('[data-lb-caption]').textContent = captionText;

  const debugEl = lbEl.querySelector('[data-lb-debug]');
  if (state.isDebug) {
    debugEl.style.display = '';
    debugEl.innerHTML = `
      ${item.assetPath ? `<code>${escapeHtml(item.assetPath)}</code>` : ''}
      ${!isBack && isIllustrated ? `<code>focal: ${escapeHtml(item.focalPoint)}</code>` : ''}
      <code>${item.hasArt ? escapeHtml(item.dimensionsLabel || '400×600 (2:3)') : 'minimal fallback'}</code>
    `;
  } else {
    debugEl.style.display = 'none';
    debugEl.innerHTML = '';
  }

  preloadAdjacent(visibleItems, idx);
}

function renderPage() {
  const model = buildGalleryModel(state.themeId);
  const isPartial = model.theme.artStyle === 'image' && !model.coverage.isComplete;
  const viewMode = state.isDebug ? state.view : 'portrait';
  const gridModifier = viewMode === 'square' ? '' : 'card-grid--portrait';
  const back = getBackDestination();
  const isCurrentActiveDeck = state.activeCardTheme === model.theme.id;
  const canSelectDeck = hasSelectableCardTheme(model.theme.id);

  const sectionsHtml = model.groups
    .filter((group) => state.suitFilter === 'all' || state.suitFilter === group.suitId)
    .map((group) => {
      const groupItems =
        isPartial && !state.showMissing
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
            ${
              state.isDebug
                ? `<span class="suit-section__count">
                    ${
                      model.theme.artStyle === 'minimal'
                        ? `${group.totalCount} cards`
                        : `${group.illustratedCount}/${group.totalCount} illustrated`
                    }
                  </span>`
                : ''
            }
          </div>
          <div class="card-grid ${gridModifier}">
            ${groupItems.map((item) => renderCardVisual(item, viewMode)).join('')}
          </div>
        </section>
      `;
    })
    .filter(Boolean)
    .join('');

  const visibleBacks = getVisibleBacks(model);
  const cardBackHtml =
    visibleBacks.length > 0 && (state.suitFilter === 'all' || state.suitFilter === 'back')
      ? `
        <section class="suit-section">
          <div class="suit-section__header">
            <h2 class="suit-section__title">
              <span>${state.isDebug ? 'Card backs' : 'Card back'}</span>
            </h2>
            ${
              state.isDebug
                ? '<span class="suit-section__count">Deck &amp; hidden hand (1:1) · Portrait (2:3)</span>'
                : ''
            }
          </div>
          <div class="card-grid card-grid--back">
            ${visibleBacks
              .map((cardBack) =>
                renderCardVisual(
                  cardBack,
                  cardBack.backVariant === 'square' ? 'square' : 'portrait'
                )
              )
              .join('')}
          </div>
        </section>
      `
      : '';

  const coverageText =
    model.theme.artStyle === 'minimal'
      ? 'Procedural minimal typography'
      : `${model.coverage.illustratedCount}/${model.coverage.totalSlots} card faces${model.cardBacks.length > 0 ? ` + ${model.cardBacks.length === 2 ? 'card backs' : 'card back'}` : ''}`;

  const deckActionHtml = canSelectDeck
    ? isCurrentActiveDeck
      ? `<span class="deck-status-pill" id="gallery-active-deck" role="status">
           <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
             <polyline points="20 6 9 17 4 12" />
           </svg>
           <span>Active deck</span>
         </span>`
      : `<button class="use-deck-btn" id="btn-use-deck" type="button" data-action="use-deck">Use this deck</button>`
    : '';

  pageRoot.innerHTML = `
    <div class="gallery-page" data-card-theme="${escapeHtml(model.theme.id)}">
      <header class="gallery-header">
        <div class="gallery-header__bar">
          <a class="back-link" id="gallery-back-link" href="${escapeHtml(back.href)}">
            <span aria-hidden="true">←</span>
            <span>${escapeHtml(back.label)}</span>
          </a>
          <div class="gallery-header__action">
            ${deckActionHtml}
          </div>
        </div>
        <div class="gallery-title-wrap">
          <h1 class="gallery-title">Card gallery</h1>
          <p class="gallery-subtitle">${escapeHtml(model.theme.name)}${model.theme.description ? ` — ${escapeHtml(model.theme.description)}` : ''}</p>
        </div>
      </header>

      <div class="controls-bar">
        <div class="controls-row">
          <div class="pill-group" role="group" aria-label="Card deck">
            ${model.themes
              .map(({ theme, coverage }) => {
                const countLabel =
                  state.isDebug && theme.artStyle !== 'minimal'
                    ? `<span class="pill__count">${coverage.illustratedCount}/${coverage.totalSlots}</span>`
                    : '';
                const isSelected = theme.id === model.theme.id;
                const isActiveDeck = theme.id === state.activeCardTheme;
                return `
                  <button
                    class="pill ${isSelected ? 'pill--active' : ''}"
                    type="button"
                    data-action="set-theme"
                    data-value="${escapeHtml(theme.id)}"
                    aria-pressed="${isSelected}"
                  >
                    ${isActiveDeck ? '<span class="pill__dot" aria-hidden="true"></span>' : ''}
                    <span>${escapeHtml(theme.shortName)}</span>
                    ${countLabel}
                  </button>
                `;
              })
              .join('')}
          </div>

          ${
            state.isDebug
              ? `
                <div class="segmented" role="group" aria-label="Card view mode">
                  <button class="seg-btn ${state.view === 'square' ? 'seg-btn--active' : ''}" type="button" data-action="set-view" data-value="square">1:1 Square</button>
                  <button class="seg-btn ${state.view === 'portrait' ? 'seg-btn--active' : ''}" type="button" data-action="set-view" data-value="portrait">2:3 Card</button>
                  <button class="seg-btn ${state.view === 'raw' ? 'seg-btn--active' : ''}" type="button" data-action="set-view" data-value="raw">Raw Art</button>
                </div>
              `
              : ''
          }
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

          ${
            state.isDebug
              ? `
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
              `
              : ''
          }
        </div>
      </div>

      <main>
        ${sectionsHtml || cardBackHtml ? `${sectionsHtml}${cardBackHtml}` : '<p class="empty-state">No cards match this filter.</p>'}
      </main>
    </div>
  `;

  renderLightbox(model);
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
  renderLightbox(model);
}

rootEl.addEventListener('click', (event) => {
  const target = event.target instanceof Element ? event.target : event.target?.parentElement;
  if (!target) return;

  if (target.matches('[data-backdrop-close="true"]')) {
    state.lightboxId = null;
    state.lightboxView = null;
    renderLightbox();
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
        renderPage();
      }
      break;
    case 'use-deck':
      if (hasSelectableCardTheme(state.themeId)) {
        state.activeCardTheme = state.themeId;
        saveActiveCardTheme(state.themeId);
        renderPage();
      }
      break;
    case 'set-view':
      if (value && VALID_VIEWS.has(value)) {
        state.view = value;
        syncUrlState();
        renderPage();
      }
      break;
    case 'set-suit':
      state.suitFilter = value || 'all';
      syncUrlState();
      renderPage();
      break;
    case 'toggle-missing':
      state.showMissing = !state.showMissing;
      syncUrlState();
      renderPage();
      break;
    case 'open-lightbox':
      state.lightboxId = itemId || null;
      state.lightboxView = null;
      renderLightbox();
      break;
    case 'close-lightbox':
      state.lightboxId = null;
      state.lightboxView = null;
      renderLightbox();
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
        renderLightbox();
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
    renderLightbox();
  } else if (event.key === 'ArrowLeft') {
    event.preventDefault();
    stepLightbox(-1);
  } else if (event.key === 'ArrowRight') {
    event.preventDefault();
    stepLightbox(1);
  } else if (event.key.toLowerCase() === 'v') {
    const order = state.isDebug ? ['portrait', 'square', 'raw'] : ['portrait', 'raw'];
    const current = state.lightboxView || (state.view === 'raw' ? 'raw' : 'portrait');
    const currentIdx = order.indexOf(current);
    state.lightboxView = order[(currentIdx + 1) % order.length];
    renderLightbox();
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

renderPage();
