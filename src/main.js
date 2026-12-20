import './style.css';
import {
  GAME_MODES,
  AI_DIFFICULTIES,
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

const STORAGE_KEY = 'lost-kitties-save-v1';

const appEl = document.querySelector('#app');

let aiTimerIds = [];

function loadSavedState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (parsed && Array.isArray(parsed.players) && parsed.players.length === 2 && parsed.discards) {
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

const saved = loadSavedState();

let gameState = saved || createMatch({
  mode: GAME_MODES.AI,
  difficulty: AI_DIFFICULTIES.CLEVER,
  totalRounds: 3,
});

const uiState = {
  selectedCardId: null,
  justDrawnCardId: null,
  peekSuit: null,
  sortBy: 'suit',
  soundEnabled: true,
  aiThinking: false,
  hasStartedGame: Boolean(saved),
  modal: saved ? null : 'setup',
  setupDraft: {
    mode: gameState.mode || GAME_MODES.AI,
    difficulty: gameState.difficulty || AI_DIFFICULTIES.CLEVER,
    totalRounds: gameState.totalRounds || 3,
    p1Name: 'Player 1',
    p2Name: 'Player 2',
  },
};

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

function maybeScheduleAITurn() {
  if (uiState.modal) return;
  if (gameState.phase !== PHASES.PLAY && gameState.phase !== PHASES.DRAW) return;
  const active = gameState.players[gameState.activePlayer];
  if (!active || !active.isAI) return;
  if (uiState.aiThinking) return;

  uiState.aiThinking = true;
  render();

  const playDelay = 580;
  const drawDelay = 620;

  const t1 = setTimeout(() => {
    if (gameState.phase !== PHASES.PLAY || !gameState.players[gameState.activePlayer].isAI) {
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

    const t2 = setTimeout(() => {
      if (gameState.phase !== PHASES.DRAW || !gameState.players[gameState.activePlayer].isAI) {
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
        playRoundEndSound();
      }
      render();
    }, drawDelay);

    aiTimerIds.push(t2);
  }, playDelay);

  aiTimerIds.push(t1);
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
      if (gameState.phase !== PHASES.PLAY || gameState.players[gameState.activePlayer].isAI) return;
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
      if (uiState.soundEnabled) playSelectSound();
      render();
      break;
    }

    case 'open-rules': {
      uiState.modal = 'rules';
      render();
      break;
    }

    case 'open-setup': {
      clearAITimers();
      uiState.modal = 'setup';
      render();
      break;
    }

    case 'close-modal': {
      uiState.modal = null;
      render();
      maybeScheduleAITurn();
      break;
    }

    case 'setup-mode': {
      uiState.setupDraft.mode = value;
      render();
      break;
    }

    case 'setup-difficulty': {
      uiState.setupDraft.difficulty = value;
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

      const playerNames =
        draft.mode === GAME_MODES.PASS_AND_PLAY
          ? [draft.p1Name, draft.p2Name]
          : ['You', draft.difficulty === AI_DIFFICULTIES.CASUAL ? 'Sleepy Kitten' : 'Professor Whiskers'];

      gameState = createMatch({
        mode: draft.mode,
        difficulty: draft.difficulty,
        totalRounds: draft.totalRounds,
        playerNames,
      });

      uiState.selectedCardId = null;
      uiState.justDrawnCardId = null;
      uiState.peekSuit = null;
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
      gameState = startNextRound(gameState);
      uiState.selectedCardId = null;
      uiState.justDrawnCardId = null;
      uiState.peekSuit = null;
      playDrawSound();
      render();
      maybeScheduleAITurn();
      break;
    }

    default:
      break;
  }
}

// Unified click handler
appEl.addEventListener('click', (event) => {
  const actionTarget = event.target.closest('[data-action]');
  if (!actionTarget) {
    if (uiState.peekSuit) {
      uiState.peekSuit = null;
      render();
    }
    return;
  }
  event.stopPropagation();
  handleAction(actionTarget.dataset.action, actionTarget);
});

// Keyboard accessibility for interactive board lanes + card shortcuts
appEl.addEventListener('keydown', (event) => {
  if (event.key === 'Enter' || event.key === ' ') {
    const actionTarget = event.target.closest('[role="button"][data-action]');
    if (actionTarget) {
      event.preventDefault();
      handleAction(actionTarget.dataset.action, actionTarget);
    }
  }
});

document.addEventListener('keydown', (event) => {
  if (event.target.matches('input, textarea')) return;
  if (uiState.modal) {
    if (event.key === 'Escape' && uiState.hasStartedGame) {
      uiState.modal = null;
      render();
      maybeScheduleAITurn();
    }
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

// Initial render
render();
maybeScheduleAITurn();
