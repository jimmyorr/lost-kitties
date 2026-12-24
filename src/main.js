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
import { renderApp } from './ui/components.js';
import {
  setSoundEnabled,
  playSelectSound,
  playExpeditionSound,
  playDiscardSound,
  playDrawSound,
  playBonusSound,
  playRoundEndSound,
} from './utils/sound.js';
import {
  normalizeCardThemeId,
  hasSelectableCardTheme,
  getCardTheme,
  getThemeAssetUrls,
} from './themes/index.js';
import { morphHtml } from './ui/morph.js';
import { createFocusKeeper, trackInputMode } from './ui/focus.js';
import { loadPrefs, savePrefs, loadSavedState, saveState } from './app/storage.js';
import { attachKeyboard } from './app/keyboard.js';
import { attachGestures } from './app/gestures.js';
import { setupOffline } from './app/offline.js';

const appEl = document.querySelector('#app');
const keepFocus = createFocusKeeper(appEl);
trackInputMode();

let aiTimerIds = [];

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

const offline = setupOffline(() => getThemeAssetUrls(getCardTheme(uiState.cardTheme)));

function clearAITimers() {
  for (const id of aiTimerIds) {
    clearTimeout(id);
  }
  aiTimerIds = [];
  uiState.aiThinking = false;
}

function render() {
  keepFocus(() => morphHtml(appEl, renderApp(gameState, uiState)));
  // Until a match is started, the board behind the setup dialog is only a backdrop.
  if (uiState.hasStartedGame) saveState(gameState);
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

    if (isRoundFinished()) {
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
    uiState.modal === 'shortcuts' ||
    (uiState.modal === 'setup' && uiState.hasStartedGame)
  ) {
    uiState.modal = null;
    render();
    maybeScheduleAITurn();
  }
}

function isRoundFinished() {
  return gameState.phase === PHASES.ROUND_OVER || gameState.phase === PHASES.MATCH_OVER;
}

function finishHumanDraw(nextState) {
  gameState = nextState;
  uiState.justDrawnCardId = gameState.lastAction?.drawnCardId || null;
  playDrawSound();
  if (isRoundFinished()) {
    uiState.peekingBoard = false;
    playRoundEndSound();
  }
  render();
  maybeScheduleAITurn();
}

/**
 * Run a UI action. `data` carries the control's dataset: suit, cardId and value.
 */
function handleAction(action, { suit, cardId, value } = {}) {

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
      finishHumanDraw(drawFromDeck(gameState, uiState.sortBy));
      break;
    }

    case 'draw-discard': {
      if (gameState.phase !== PHASES.DRAW || gameState.players[gameState.activePlayer].isAI) return;
      finishHumanDraw(drawFromDiscard(gameState, suit, uiState.sortBy));
      break;
    }

    case 'toggle-peek': {
      uiState.peekSuit = uiState.peekSuit === suit ? null : suit;
      render();
      break;
    }

    case 'close-peek': {
      // Already closed above
      render();
      break;
    }

    case 'clear-selection': {
      uiState.selectedCardId = null;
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
        offline.cacheArt();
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

    case 'open-shortcuts': {
      clearAITimers();
      uiState.modal = 'shortcuts';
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

function handleTap(targetEl) {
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
  handleAction(actionTarget.dataset.action, actionTarget.dataset);
}

function getKeyboardContext() {
  const active = gameState.players[gameState.activePlayer];
  const showSummary = isRoundFinished() && !uiState.modal && !uiState.peekingBoard;
  let overlay = null;
  if (uiState.inspectedCard) overlay = 'lightbox';
  else if (uiState.modal === 'shortcuts') overlay = 'shortcuts';
  else if (uiState.modal) overlay = 'modal';
  else if (gameState.awaitingPass) overlay = 'pass';
  else if (showSummary) overlay = 'summary';

  return {
    overlay,
    peekOpen: Boolean(uiState.peekSuit),
    player: gameState.awaitingPass || active.isAI ? null : active,
    phase: gameState.phase,
    selectedCardId: uiState.selectedCardId,
    discards: gameState.discards,
    justDiscardedSuit: gameState.justDiscardedSuit,
    deckCount: gameState.deck.length,
  };
}

attachGestures({
  root: appEl,
  onTap: handleTap,
  onLongPress: openCardLightbox,
  isInspecting: () => Boolean(uiState.inspectedCard),
});
attachKeyboard({ getContext: getKeyboardContext, onAction: handleAction });

render();
document.documentElement.classList.remove('booting');
maybeScheduleAITurn();
