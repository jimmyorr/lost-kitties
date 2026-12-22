import './style.css';
import {
  GAME_MODES,
  AI_DIFFICULTIES,
  normalizeDifficulty,
  getAIPlayerName,
  PHASES,
} from './game/constants.js';
import {
  createMatch,
  playCardToExpedition,
  discardCard,
  drawFromDeck,
  drawFromDiscard,
  startNextRound,
  sortHand,
  canPlayToExpedition,
} from './game/engine.js';
import { chooseAIPlay, chooseAIDraw } from './game/ai.js';
import { renderApp, getPerspective } from './ui/components.js';
import {
  setSoundEnabled,
  playSelectSound,
  playExpeditionSound,
  playDiscardSound,
  playDrawSound,
  playBonusSound,
  playRoundEndSound,
} from './utils/sound.js';
import { normalizeCardThemeId, hasSelectableCardTheme } from './themes/index.js';

const STORAGE_KEY = 'lost-kitties-save-v2';
const PREFS_KEY = 'lost-kitties-prefs-v1';

const appEl = document.querySelector('#app');

let aiTimerIds = [];

function loadPrefs() {
  try {
    const raw = localStorage.getItem(PREFS_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function savePrefs(prefs) {
  try {
    localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
  } catch {
    /* ignore storage quota */
  }
}

function loadSavedState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (parsed && Array.isArray(parsed.players) && parsed.players.length === 2 && parsed.discards) {
      if (parsed.difficulty) {
        parsed.difficulty = normalizeDifficulty(parsed.difficulty);
      }
      if (!Array.isArray(parsed.roundEvents)) {
        parsed.roundEvents = [];
      }
      return parsed;
    }
  } catch {
    /* ignore corrupt storage */
  }
  return null;
}

function saveState(state) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    /* ignore storage quota */
  }
}

const savedPrefs = loadPrefs();
const saved = loadSavedState();

const VALID_THEMES = new Set(['system', 'light', 'dark']);
const initialTheme = VALID_THEMES.has(savedPrefs.theme) ? savedPrefs.theme : 'system';
const initialCardTheme = normalizeCardThemeId(savedPrefs.cardTheme);
const initialSortBy = savedPrefs.sortBy === 'value' ? 'value' : 'suit';
const initialSoundEnabled = savedPrefs.soundEnabled !== false;
setSoundEnabled(initialSoundEnabled);

const colorSchemeQuery = window.matchMedia?.('(prefers-color-scheme: dark)');

function applyTheme(theme) {
  const isDark =
    theme === 'dark' || (theme !== 'light' && Boolean(colorSchemeQuery?.matches));
  const root = document.documentElement;
  root.classList.toggle('dark-mode', isDark);
  root.classList.toggle('light-mode', !isDark);
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) {
    meta.setAttribute('content', isDark ? '#0e0f12' : '#f4f4f5');
  }
}

function applyCardTheme(cardTheme) {
  document.documentElement.dataset.cardTheme = normalizeCardThemeId(cardTheme);
}

applyTheme(initialTheme);
applyCardTheme(initialCardTheme);

let gameState = saved || createMatch({
  mode: GAME_MODES.AI,
  difficulty: AI_DIFFICULTIES.MEDIUM,
  totalRounds: 3,
  sortBy: initialSortBy,
});

const uiState = {
  selectedCardId: null,
  justDrawnCardId: null,
  inspectedCard: null,
  peekSuit: null,
  theme: initialTheme,
  cardTheme: initialCardTheme,
  sortBy: initialSortBy,
  soundEnabled: initialSoundEnabled,
  aiThinking: false,
  peekingBoard: false,
  hasStartedGame: Boolean(saved),
  modal: saved ? null : 'setup',
  setupDraft: {
    mode: gameState.mode || GAME_MODES.AI,
    difficulty: normalizeDifficulty(gameState.difficulty),
    totalRounds: gameState.totalRounds || 3,
    p1Name: gameState.mode === GAME_MODES.PASS_AND_PLAY ? gameState.players[0].name : 'Player 1',
    p2Name: gameState.mode === GAME_MODES.PASS_AND_PLAY ? gameState.players[1].name : 'Player 2',
  },
};

function persistPrefs() {
  savePrefs({
    theme: uiState.theme,
    cardTheme: uiState.cardTheme,
    sortBy: uiState.sortBy,
    soundEnabled: uiState.soundEnabled,
  });
}

colorSchemeQuery?.addEventListener?.('change', () => {
  if (uiState.theme === 'system') {
    applyTheme('system');
  }
});

function clearAITimers() {
  for (const id of aiTimerIds) {
    clearTimeout(id);
  }
  aiTimerIds = [];
  uiState.aiThinking = false;
}

function render() {
  appEl.innerHTML = renderApp(gameState, uiState);
  saveState(gameState);
}

function isOverlayBlockingAI() {
  return Boolean(uiState.modal || uiState.inspectedCard);
}

function scheduleAIDraw(delay = 620) {
  const t2 = setTimeout(() => {
    if (
      isOverlayBlockingAI() ||
      gameState.phase !== PHASES.DRAW ||
      !gameState.players[gameState.activePlayer].isAI
    ) {
      uiState.aiThinking = false;
      render();
      return;
    }

    const drawDecision = chooseAIDraw(gameState);
    if (drawDecision.source === 'discard') {
      gameState = drawFromDiscard(gameState, drawDecision.suit, uiState.sortBy);
    } else {
      gameState = drawFromDeck(gameState, uiState.sortBy);
    }
    playDrawSound();
    uiState.aiThinking = false;

    if (gameState.phase === PHASES.ROUND_OVER || gameState.phase === PHASES.MATCH_OVER) {
      uiState.peekingBoard = false;
      playRoundEndSound();
    }
    render();
  }, delay);

  aiTimerIds.push(t2);
}

function maybeScheduleAITurn() {
  if (isOverlayBlockingAI()) return;
  if (gameState.phase !== PHASES.PLAY && gameState.phase !== PHASES.DRAW) return;
  const active = gameState.players[gameState.activePlayer];
  if (!active || !active.isAI) return;
  if (uiState.aiThinking) return;

  uiState.aiThinking = true;
  render();

  // Resume cleanly if reloaded or unpaused mid-turn during AI's DRAW phase
  if (gameState.phase === PHASES.DRAW) {
    scheduleAIDraw(450);
    return;
  }

  const playDelay = 580;
  const drawDelay = 620;

  const t1 = setTimeout(() => {
    if (
      isOverlayBlockingAI() ||
      gameState.phase !== PHASES.PLAY ||
      !gameState.players[gameState.activePlayer].isAI
    ) {
      uiState.aiThinking = false;
      render();
      return;
    }

    const decision = chooseAIPlay(gameState);
    if (decision.action === 'play') {
      gameState = playCardToExpedition(gameState, decision.cardId);
      if (gameState.lastAction?.reachedBonus) playBonusSound();
      else playExpeditionSound();
    } else {
      gameState = discardCard(gameState, decision.cardId);
      playDiscardSound();
    }
    render();
    scheduleAIDraw(drawDelay);
  }, playDelay);

  aiTimerIds.push(t1);
}

function openCardLightbox(card) {
  if (!card || !card.suit) return;
  clearAITimers();
  window.getSelection?.()?.removeAllRanges?.();
  uiState.justDrawnCardId = null;
  uiState.inspectedCard = card;
  try {
    navigator.vibrate?.(12);
  } catch {
    /* ignore vibration errors */
  }
  playSelectSound();
  render();
}

function closeCardLightbox() {
  if (!uiState.inspectedCard) return;
  uiState.inspectedCard = null;
  render();
  maybeScheduleAITurn();
}

function closeDismissibleModal() {
  if (
    uiState.modal === 'rules' ||
    uiState.modal === 'settings' ||
    (uiState.modal === 'setup' && uiState.hasStartedGame)
  ) {
    uiState.modal = null;
    render();
    maybeScheduleAITurn();
  }
}

function handleAction(action, target) {
  const suit = target.dataset.suit;
  const cardId = target.dataset.cardId;
  const value = target.dataset.value;

  // Close peek popover on unrelated interactions
  if (action !== 'toggle-peek' && uiState.peekSuit) {
    uiState.peekSuit = null;
  }

  switch (action) {
    case 'select-card': {
      if (
        gameState.phase !== PHASES.PLAY ||
        gameState.players[gameState.activePlayer].isAI ||
        gameState.awaitingPass ||
        !uiState.hasStartedGame
      ) {
        return;
      }
      uiState.selectedCardId = uiState.selectedCardId === cardId ? null : cardId;
      uiState.justDrawnCardId = null;
      playSelectSound();
      render();
      break;
    }

    case 'play-expedition': {
      if (!uiState.selectedCardId || gameState.phase !== PHASES.PLAY) return;
      const active = gameState.players[gameState.activePlayer];
      const card = active.hand.find((c) => c.id === uiState.selectedCardId);
      if (!card || card.suit !== suit) return;
      if (!canPlayToExpedition(card, active.expeditions[suit])) return;

      gameState = playCardToExpedition(gameState, card.id);
      uiState.selectedCardId = null;
      if (gameState.lastAction?.reachedBonus) playBonusSound();
      else playExpeditionSound();
      render();
      break;
    }

    case 'discard-selected': {
      if (!uiState.selectedCardId || gameState.phase !== PHASES.PLAY) return;
      const active = gameState.players[gameState.activePlayer];
      const card = active.hand.find((c) => c.id === uiState.selectedCardId);
      if (!card || card.suit !== suit) return;

      gameState = discardCard(gameState, card.id);
      uiState.selectedCardId = null;
      playDiscardSound();
      render();
      break;
    }

    case 'draw-deck': {
      if (gameState.phase !== PHASES.DRAW || gameState.players[gameState.activePlayer].isAI) return;
      gameState = drawFromDeck(gameState, uiState.sortBy);
      uiState.justDrawnCardId = gameState.lastAction?.drawnCardId || null;
      playDrawSound();
      if (gameState.phase === PHASES.ROUND_OVER || gameState.phase === PHASES.MATCH_OVER) {
        uiState.peekingBoard = false;
        playRoundEndSound();
      }
      render();
      maybeScheduleAITurn();
      break;
    }

    case 'draw-discard': {
      if (gameState.phase !== PHASES.DRAW || gameState.players[gameState.activePlayer].isAI) return;
      gameState = drawFromDiscard(gameState, suit, uiState.sortBy);
      uiState.justDrawnCardId = gameState.lastAction?.drawnCardId || null;
      playDrawSound();
      if (gameState.phase === PHASES.ROUND_OVER || gameState.phase === PHASES.MATCH_OVER) {
        uiState.peekingBoard = false;
        playRoundEndSound();
      }
      render();
      maybeScheduleAITurn();
      break;
    }

    case 'toggle-peek': {
      uiState.peekSuit = uiState.peekSuit === suit ? null : suit;
      render();
      break;
    }

    case 'toggle-sort': {
      uiState.sortBy = uiState.sortBy === 'suit' ? 'value' : 'suit';
      persistPrefs();
      gameState = {
        ...gameState,
        players: gameState.players.map((p) => ({
          ...p,
          hand: sortHand(p.hand, uiState.sortBy),
        })),
      };
      playSelectSound();
      render();
      break;
    }

    case 'toggle-sound': {
      uiState.soundEnabled = !uiState.soundEnabled;
      setSoundEnabled(uiState.soundEnabled);
      persistPrefs();
      if (uiState.soundEnabled) playSelectSound();
      render();
      break;
    }

    case 'set-sound': {
      const nextSound = value === 'on';
      if (uiState.soundEnabled !== nextSound) {
        uiState.soundEnabled = nextSound;
        setSoundEnabled(uiState.soundEnabled);
        persistPrefs();
        if (uiState.soundEnabled) playSelectSound();
        render();
      }
      break;
    }

    case 'set-theme': {
      if (VALID_THEMES.has(value) && uiState.theme !== value) {
        uiState.theme = value;
        applyTheme(uiState.theme);
        persistPrefs();
        playSelectSound();
        render();
      }
      break;
    }

    case 'set-card-theme': {
      if (hasSelectableCardTheme(value) && uiState.cardTheme !== value) {
        uiState.justDrawnCardId = null;
        uiState.cardTheme = value;
        applyCardTheme(uiState.cardTheme);
        persistPrefs();
        playSelectSound();
        render();
      }
      break;
    }

    case 'open-settings': {
      clearAITimers();
      uiState.justDrawnCardId = null;
      uiState.modal = 'settings';
      render();
      break;
    }

    case 'open-rules': {
      clearAITimers();
      uiState.modal = 'rules';
      render();
      break;
    }

    case 'open-setup': {
      clearAITimers();
      uiState.setupDraft.mode = gameState.mode || GAME_MODES.AI;
      uiState.setupDraft.difficulty = normalizeDifficulty(gameState.difficulty);
      uiState.setupDraft.totalRounds = gameState.totalRounds || 3;
      if (gameState.mode === GAME_MODES.PASS_AND_PLAY) {
        uiState.setupDraft.p1Name = gameState.players[0].name;
        uiState.setupDraft.p2Name = gameState.players[1].name;
      }
      uiState.modal = 'setup';
      render();
      break;
    }

    case 'close-modal': {
      closeDismissibleModal();
      break;
    }

    case 'close-card-lightbox': {
      closeCardLightbox();
      break;
    }

    case 'peek-board': {
      uiState.peekingBoard = true;
      render();
      break;
    }

    case 'show-summary': {
      uiState.peekingBoard = false;
      render();
      break;
    }

    case 'setup-mode': {
      uiState.setupDraft.mode = value;
      render();
      break;
    }

    case 'setup-difficulty': {
      uiState.setupDraft.difficulty = normalizeDifficulty(value);
      render();
      break;
    }

    case 'setup-rounds': {
      uiState.setupDraft.totalRounds = Number(value);
      render();
      break;
    }

    case 'start-match': {
      clearAITimers();
      const draft = uiState.setupDraft;
      const p1Input = document.querySelector('#input-p1-name');
      const p2Input = document.querySelector('#input-p2-name');
      if (p1Input) draft.p1Name = p1Input.value.trim() || 'Player 1';
      if (p2Input) draft.p2Name = p2Input.value.trim() || 'Player 2';

      const difficulty = normalizeDifficulty(draft.difficulty);
      const playerNames =
        draft.mode === GAME_MODES.PASS_AND_PLAY
          ? [draft.p1Name, draft.p2Name]
          : ['You', getAIPlayerName(difficulty)];

      gameState = createMatch({
        mode: draft.mode,
        difficulty,
        totalRounds: draft.totalRounds,
        playerNames,
        sortBy: uiState.sortBy,
      });

      uiState.selectedCardId = null;
      uiState.justDrawnCardId = null;
      uiState.peekSuit = null;
      uiState.peekingBoard = false;
      uiState.hasStartedGame = true;
      uiState.modal = null;
      playDrawSound();
      render();
      maybeScheduleAITurn();
      break;
    }

    case 'reveal-hand': {
      gameState = { ...gameState, awaitingPass: false };
      uiState.selectedCardId = null;
      uiState.justDrawnCardId = null;
      playSelectSound();
      render();
      break;
    }

    case 'next-round': {
      clearAITimers();
      gameState = startNextRound(gameState, Math.random, uiState.sortBy);
      uiState.selectedCardId = null;
      uiState.justDrawnCardId = null;
      uiState.peekSuit = null;
      uiState.peekingBoard = false;
      playDrawSound();
      render();
      maybeScheduleAITurn();
      break;
    }

    default:
      break;
  }
}

// Keep typed player names in setupDraft across modal re-renders
appEl.addEventListener('input', (event) => {
  if (event.target.id === 'input-p1-name') {
    uiState.setupDraft.p1Name = event.target.value;
  } else if (event.target.id === 'input-p2-name') {
    uiState.setupDraft.p2Name = event.target.value;
  }
});

const LONG_PRESS_MS = 400;
const LONG_PRESS_MOVE_PX = 10;
const LONG_PRESS_CLICK_SUPPRESS_MS = 400;

let activeLongPress = null;
let longPressHeldPointerId = null;
let suppressClickUntil = 0;

function getTargetElement(target) {
  if (target instanceof Element) return target;
  return target?.parentElement || null;
}

function isSelectableTextTarget(target) {
  const el = getTargetElement(target);
  return Boolean(el && el.closest('input, textarea, .rules-list'));
}

function extractInspectableCard(target) {
  const targetEl = getTargetElement(target);
  if (!targetEl) return null;
  if (targetEl.closest('.discard-count')) return null;
  const el = targetEl.closest('[data-inspect-suit]');
  if (!el) return null;
  const suit = el.dataset.inspectSuit;
  if (!suit) return null;
  const type = el.dataset.inspectType === 'wager' ? 'wager' : 'number';
  const value = Number(el.dataset.inspectValue) || 0;
  const card = { suit, type, value };
  if (el.dataset.inspectWagerIndex) {
    card.wagerIndex = Number(el.dataset.inspectWagerIndex);
  }
  return card;
}

let activeTouchTap = null;

function cancelLongPress() {
  if (activeLongPress) {
    clearTimeout(activeLongPress.timerId);
    activeLongPress = null;
  }
}

function findTouchById(touchList, id) {
  for (let i = 0; i < touchList.length; i++) {
    if (touchList[i].identifier === id) return touchList[i];
  }
  return null;
}

function dispatchTapTarget(target) {
  const targetEl = getTargetElement(target);
  if (!targetEl) return;

  // Click directly on dismissible modal backdrop
  if (targetEl.matches('[data-backdrop-dismiss="true"]')) {
    closeDismissibleModal();
    return;
  }

  const actionTarget = targetEl.closest('[data-action]');
  if (!actionTarget) {
    if (uiState.peekSuit) {
      uiState.peekSuit = null;
      render();
    }
    return;
  }
  handleAction(actionTarget.dataset.action, actionTarget);
}

appEl.addEventListener('pointerdown', (event) => {
  if (uiState.inspectedCard) return;
  if (!event.isPrimary) {
    cancelLongPress();
    return;
  }
  if (event.pointerType === 'mouse' && event.button !== 0) return;

  const card = extractInspectableCard(event.target);
  if (!card) return;

  cancelLongPress();
  const pointerId = event.pointerId;
  const timerId = setTimeout(() => {
    if (!activeLongPress || activeLongPress.pointerId !== pointerId) return;
    const inspected = activeLongPress.card;
    activeLongPress = null;
    longPressHeldPointerId = pointerId;
    if (activeTouchTap) {
      activeTouchTap.longPressed = true;
    }
    suppressClickUntil = performance.now() + LONG_PRESS_CLICK_SUPPRESS_MS;
    openCardLightbox(inspected);
  }, LONG_PRESS_MS);

  activeLongPress = {
    pointerId,
    startX: event.clientX,
    startY: event.clientY,
    card,
    timerId,
  };
});

window.addEventListener('pointermove', (event) => {
  if (!activeLongPress || event.pointerId !== activeLongPress.pointerId) return;
  const dist = Math.hypot(
    event.clientX - activeLongPress.startX,
    event.clientY - activeLongPress.startY
  );
  if (dist > LONG_PRESS_MOVE_PX) {
    cancelLongPress();
  }
});

function handlePointerEnd(event) {
  if (activeLongPress && event.pointerId === activeLongPress.pointerId) {
    cancelLongPress();
  }
  if (longPressHeldPointerId !== null && event.pointerId === longPressHeldPointerId) {
    longPressHeldPointerId = null;
    suppressClickUntil = performance.now() + LONG_PRESS_CLICK_SUPPRESS_MS;
  }
}

window.addEventListener('pointerup', handlePointerEnd);
window.addEventListener('pointercancel', handlePointerEnd);
window.addEventListener('blur', () => {
  cancelLongPress();
  longPressHeldPointerId = null;
  activeTouchTap = null;
});

// Prevent iOS Safari's native long-press text-selection callout ("Copy | Look Up | Translate")
// on inspectable cards and the full-screen card viewer, while dispatching quick taps cleanly.
appEl.addEventListener(
  'touchstart',
  (event) => {
    if (event.touches.length !== 1) {
      activeTouchTap = null;
      return;
    }
    const shouldPreventNativeCallout =
      Boolean(uiState.inspectedCard) || Boolean(extractInspectableCard(event.target));
    if (!shouldPreventNativeCallout) {
      activeTouchTap = null;
      return;
    }
    if (event.cancelable) {
      event.preventDefault();
    }
    const touch = event.touches[0];
    activeTouchTap = {
      id: touch.identifier,
      startX: touch.clientX,
      startY: touch.clientY,
      target: event.target,
      prevented: event.defaultPrevented,
      longPressed: false,
    };
  },
  { passive: false }
);

window.addEventListener(
  'touchmove',
  (event) => {
    if (!activeTouchTap) return;
    if (event.touches.length !== 1) {
      activeTouchTap = null;
      return;
    }
    const touch = findTouchById(event.touches, activeTouchTap.id);
    if (!touch) return;
    const dist = Math.hypot(
      touch.clientX - activeTouchTap.startX,
      touch.clientY - activeTouchTap.startY
    );
    if (dist > LONG_PRESS_MOVE_PX) {
      activeTouchTap = null;
    }
  },
  { passive: true }
);

window.addEventListener('touchend', (event) => {
  if (!activeTouchTap) return;
  const touch = findTouchById(event.changedTouches, activeTouchTap.id);
  if (!touch) return;
  const tap = activeTouchTap;
  activeTouchTap = null;
  cancelLongPress();
  if (!tap.prevented || tap.longPressed) return;
  const dist = Math.hypot(touch.clientX - tap.startX, touch.clientY - tap.startY);
  if (dist <= LONG_PRESS_MOVE_PX) {
    dispatchTapTarget(tap.target);
  }
});

window.addEventListener('touchcancel', () => {
  activeTouchTap = null;
});

document.addEventListener('selectstart', (event) => {
  if (!isSelectableTextTarget(event.target)) {
    event.preventDefault();
  }
});

appEl.addEventListener('contextmenu', (event) => {
  if (!isSelectableTextTarget(event.target)) {
    event.preventDefault();
  }
});

// Swallow the synthetic click produced right after releasing a long-press
appEl.addEventListener(
  'click',
  (event) => {
    if (longPressHeldPointerId !== null || performance.now() < suppressClickUntil) {
      event.preventDefault();
      event.stopPropagation();
      if (longPressHeldPointerId === null) {
        suppressClickUntil = 0;
      }
    }
  },
  true
);

// Unified click handler
appEl.addEventListener('click', (event) => {
  const targetEl = getTargetElement(event.target);
  if (targetEl?.closest('[data-action]')) {
    event.stopPropagation();
  }
  dispatchTapTarget(event.target);
});

// Keyboard accessibility for non-button interactive board lanes
appEl.addEventListener('keydown', (event) => {
  if (event.key === 'Enter' || event.key === ' ') {
    if (event.target.closest('button')) return;
    const actionTarget = event.target.closest('[role="button"][data-action]');
    if (actionTarget) {
      event.preventDefault();
      handleAction(actionTarget.dataset.action, actionTarget);
    }
  }
});

document.addEventListener('keydown', (event) => {
  if (event.target.matches('input, textarea')) return;
  if (uiState.inspectedCard) {
    if (event.key === 'Escape') {
      closeCardLightbox();
    }
    return;
  }
  if (uiState.modal) {
    if (event.key === 'Escape') {
      closeDismissibleModal();
    }
    return;
  }
  if (event.key === 'Escape' && uiState.peekSuit) {
    uiState.peekSuit = null;
    render();
    return;
  }
  if (gameState.awaitingPass || gameState.players[gameState.activePlayer].isAI) return;

  const { bottomIdx } = getPerspective(gameState);
  const player = gameState.players[bottomIdx];

  if (gameState.phase === PHASES.PLAY) {
    if (event.key >= '1' && event.key <= '8') {
      const idx = Number(event.key) - 1;
      if (player.hand[idx]) {
        uiState.selectedCardId =
          uiState.selectedCardId === player.hand[idx].id ? null : player.hand[idx].id;
        playSelectSound();
        render();
      }
      return;
    }

    if (event.key === 'Escape' && uiState.selectedCardId) {
      uiState.selectedCardId = null;
      render();
      return;
    }

    if (uiState.selectedCardId) {
      const card = player.hand.find((c) => c.id === uiState.selectedCardId);
      if (!card) return;
      if (event.key.toLowerCase() === 'e' && canPlayToExpedition(card, player.expeditions[card.suit])) {
        handleAction('play-expedition', { dataset: { suit: card.suit } });
      } else if (event.key.toLowerCase() === 'd') {
        handleAction('discard-selected', { dataset: { suit: card.suit } });
      }
    }
  } else if (gameState.phase === PHASES.DRAW && event.key === ' ') {
    event.preventDefault();
    handleAction('draw-deck', { dataset: {} });
  }
});

// Prevent browser page-level pinch-zoom (iOS Safari ignores CSS touch-action for multi-touch pinch)
document.addEventListener(
  'touchmove',
  (event) => {
    if (event.touches.length > 1) {
      event.preventDefault();
    }
  },
  { passive: false }
);
document.addEventListener('gesturestart', (event) => event.preventDefault());
document.addEventListener('gesturechange', (event) => event.preventDefault());

// Initial render
render();
maybeScheduleAITurn();

if (import.meta.env?.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker
      .register('./sw.js', { updateViaCache: 'none' })
      .then((reg) => {
        document.addEventListener('visibilitychange', () => {
          if (document.visibilityState === 'visible') {
            reg.update().catch(() => {});
          }
        });
      })
      .catch(() => {
        /* ignore SW registration errors */
      });
  });
}
