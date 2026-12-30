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
  canUndoPlay,
  undoPlay,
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
  playUndoSound,
  playBonusSound,
  playRoundEndSound,
} from './utils/sound.js';
import {
  normalizeCardThemeId,
  hasCardTheme,
  hasSelectableCardTheme,
  getCardTheme,
  getThemeAssetUrls,
} from './themes/index.js';
import { buildGalleryModel, DEFAULT_GALLERY_THEME_ID } from './gallery/data.js';
import { morphHtml } from './ui/morph.js';
import { animateSheetExit, attachSheetDrag, findOpenSheet } from './ui/sheet.js';
import { createFocusKeeper, trackInputMode } from './ui/focus.js';
import { loadPrefs, savePrefs, loadSavedState, saveState } from './app/storage.js';
import { attachKeyboard } from './app/keyboard.js';
import { attachEdgeBack, attachGestures } from './app/gestures.js';
import {
  WEB_APP_URL,
  hideKeyboardBar,
  isNative,
  playActionHaptic,
  playTapHaptic,
  setNativeStatusBar,
  setupNativeStorage,
} from './app/native.js';
import { setupOffline, setWakeLockActive } from './app/offline.js';
import { normalizeRoomCode } from './mp/protocol.js';
import { buildInviteUrl, parseDevServerOverride, parseRoomLink } from './mp/url.js';
import {
  RoomConnection,
  checkOnlineRoom,
  createOnlineRoom,
  loadLastOnlineRoom,
  loadSavedPlayerName,
  resolveServerUrl,
  saveLastOnlineRoom,
  savePlayerName,
  saveRoomToken,
} from './mp/client.js';

const appEl = document.querySelector('#app');
const keepFocus = createFocusKeeper(appEl);
trackInputMode();

let aiTimerIds = [];
let copiedTimerId = null;
let pendingOnlineUndoCardId = null;

// Before anything reads the saves
if (isNative) await setupNativeStorage();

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
  setNativeStatusBar(isDark);
}

function applyCardTheme(cardTheme) {
  document.documentElement.dataset.cardTheme = normalizeCardThemeId(cardTheme);
}

applyTheme(initialTheme);
applyCardTheme(initialCardTheme);

let localGameState =
  saved ||
  createMatch({
    mode: GAME_MODES.AI,
    difficulty: AI_DIFFICULTIES.MEDIUM,
    totalRounds: 3,
    sortBy: initialSortBy,
  });

let lobbyRenameTimerId = null;

const uiState = {
  screen: saved ? 'game' : 'landing',
  galleryReturnScreen: 'landing',
  galleryThemeId: null,
  gallerySuitFilter: 'all',
  selectedCardId: null,
  justDrawnCardId: null,
  inspectedCard: null,
  inspectedThemeId: null,
  lightboxRawArt: false,
  lightboxNav: null,
  peekSuit: null,
  theme: initialTheme,
  cardTheme: initialCardTheme,
  sortBy: initialSortBy,
  soundEnabled: initialSoundEnabled,
  aiThinking: false,
  peekingBoard: false,
  hasStartedGame: Boolean(saved),
  modal: null,
  mpBusy: null,
  mpError: '',
  mpJoinCode: '',
  lastOnlineRoom: loadLastOnlineRoom(),
  lobbyNameDraft: null,
  online: null,
  setupDraft: {
    mode: localGameState.mode || GAME_MODES.AI,
    difficulty: normalizeDifficulty(localGameState.difficulty),
    totalRounds: localGameState.totalRounds || 3,
    p1Name:
      localGameState.mode === GAME_MODES.PASS_AND_PLAY
        ? localGameState.players[0].name
        : 'Player 1',
    p2Name:
      localGameState.mode === GAME_MODES.PASS_AND_PLAY
        ? localGameState.players[1].name
        : 'Player 2',
    onlineName: loadSavedPlayerName(),
  },
};

function getActiveGameState() {
  if (uiState.online?.room?.state) {
    return uiState.online.room.state;
  }
  return localGameState;
}

function isOnlineActive() {
  return Boolean(uiState.online);
}

function isMyOnlineTurn(state = getActiveGameState()) {
  const room = uiState.online?.room;
  if (!room || !state || room.mySeat === null) return false;
  return (
    state.activePlayer === room.mySeat &&
    !state.players[room.mySeat]?.isAI &&
    (state.phase === PHASES.PLAY || state.phase === PHASES.DRAW)
  );
}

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

function sortMyOnlineHand(room) {
  if (!room?.state || room.mySeat === null) return room;
  const seat = room.mySeat;
  const players = room.state.players.map((p, idx) =>
    idx === seat ? { ...p, hand: sortHand(p.hand, uiState.sortBy) } : p
  );
  return {
    ...room,
    state: {
      ...room.state,
      players,
    },
  };
}

function inviteUrlFor(code) {
  return isNative ? buildInviteUrl(code, new URL(WEB_APP_URL)) : buildInviteUrl(code);
}

function syncRoomUrl(code) {
  try {
    const url = new URL(window.location.href);
    const devServer = parseDevServerOverride(url.hash, url.search, url.hostname);
    url.hash = '';
    url.search = '';
    if (code) url.searchParams.set('room', code);
    if (devServer) url.searchParams.set('server', devServer);
    window.history.replaceState(null, '', url.toString());
  } catch {
    /* ignore history errors */
  }
}

const BASE_DOCUMENT_TITLE = 'Lost Kitties';

// How far down the player had pulled a sheet when letting go closed it
let sheetPullOffset = 0;

function render() {
  const state = getActiveGameState();
  const openSheet = findOpenSheet(appEl);
  keepFocus(() => morphHtml(appEl, renderApp(state, uiState)));
  animateSheetExit(openSheet, sheetPullOffset);
  // Only persist local solo / pass-and-play matches.
  if (uiState.hasStartedGame && !uiState.online) saveState(localGameState);
  const keepAwake =
    uiState.screen === 'game' &&
    state.phase !== PHASES.MATCH_OVER &&
    (isOnlineActive() || uiState.hasStartedGame);
  setWakeLockActive(keepAwake);
  document.title =
    uiState.screen === 'game' && isOnlineActive() && isMyOnlineTurn(state)
      ? `● Your turn — ${BASE_DOCUMENT_TITLE}`
      : BASE_DOCUMENT_TITLE;
}

function isOverlayBlockingAI() {
  return Boolean(uiState.modal || uiState.inspectedCard || uiState.screen !== 'game');
}

function isRoundFinished(state = getActiveGameState()) {
  return state.phase === PHASES.ROUND_OVER || state.phase === PHASES.MATCH_OVER;
}

function scheduleAIDraw(delay = 620) {
  const t2 = setTimeout(() => {
    if (
      uiState.online ||
      isOverlayBlockingAI() ||
      localGameState.phase !== PHASES.DRAW ||
      !localGameState.players[localGameState.activePlayer].isAI
    ) {
      uiState.aiThinking = false;
      render();
      return;
    }

    const drawDecision = chooseAIDraw(localGameState);
    if (drawDecision.source === 'discard') {
      localGameState = drawFromDiscard(localGameState, drawDecision.suit, uiState.sortBy);
    } else {
      localGameState = drawFromDeck(localGameState, uiState.sortBy);
    }
    playDrawSound();
    uiState.aiThinking = false;

    if (isRoundFinished(localGameState)) {
      uiState.peekingBoard = false;
      playRoundEndSound();
    }
    render();
  }, delay);

  aiTimerIds.push(t2);
}

function maybeScheduleAITurn() {
  if (uiState.online) return;
  if (isOverlayBlockingAI()) return;
  if (localGameState.phase !== PHASES.PLAY && localGameState.phase !== PHASES.DRAW) return;
  const active = localGameState.players[localGameState.activePlayer];
  if (!active || !active.isAI) return;
  if (uiState.aiThinking) return;

  uiState.aiThinking = true;
  render();

  if (localGameState.phase === PHASES.DRAW) {
    scheduleAIDraw(450);
    return;
  }

  const playDelay = 580;
  const drawDelay = 620;

  const t1 = setTimeout(() => {
    if (
      uiState.online ||
      isOverlayBlockingAI() ||
      localGameState.phase !== PHASES.PLAY ||
      !localGameState.players[localGameState.activePlayer].isAI
    ) {
      uiState.aiThinking = false;
      render();
      return;
    }

    const decision = chooseAIPlay(localGameState);
    if (decision.action === 'play') {
      localGameState = playCardToExpedition(localGameState, decision.cardId);
      if (localGameState.lastAction?.reachedBonus) playBonusSound();
      else playExpeditionSound();
    } else {
      localGameState = discardCard(localGameState, decision.cardId);
      playDiscardSound();
    }
    render();
    scheduleAIDraw(drawDelay);
  }, playDelay);

  aiTimerIds.push(t1);
}

/**
 * Send a move, unless the previous one is still waiting for the server's answer.
 * A double click would otherwise send a second move that the server rejects.
 */
function sendOnlineAction(action) {
  const { online } = uiState;
  if (!online?.room || online.awaitingSeq === online.room.seq) return false;
  if (!online.conn?.send({ type: 'action', action })) return false;
  online.awaitingSeq = online.room.seq;
  return true;
}

/**
 * Work out whether a round finished and the game moved on before this player pressed ready,
 * which happens when their connection drops on the score screen.
 * Returns how many rounds they have acknowledged, and the state whose scores they missed.
 */
function trackMissedScores(prevState, nextState, storedAcked) {
  const finished = isRoundFinished(nextState);
  const played = nextState.roundHistory.length;
  const caughtUp = finished ? played - 1 : played;
  const acked = Number.isInteger(storedAcked) ? storedAcked : caughtUp;

  // A rematch starts with an empty history, so the final scores only exist in the previous state.
  if (
    !finished &&
    played === 0 &&
    prevState?.phase === PHASES.MATCH_OVER &&
    acked < prevState.roundHistory.length
  ) {
    return { acked: 0, missed: prevState };
  }
  if (played < acked) return { acked: caughtUp, missed: null };
  return { acked, missed: !finished && played > acked ? nextState : null };
}

function saveAckedRounds(ackedRounds) {
  if (!uiState.lastOnlineRoom) return;
  uiState.lastOnlineRoom = { ...uiState.lastOnlineRoom, ackedRounds };
  saveLastOnlineRoom(uiState.lastOnlineRoom);
}

function sendReadyVote(type, ready) {
  const { online } = uiState;
  if (!online?.conn?.send({ type, ready })) return;
  const played = online.room?.state?.roundHistory.length || 0;
  saveAckedRounds(ready ? played : Math.max(0, played - 1));
}

function handleOnlineRoomUpdate(incomingRoom) {
  if (!uiState.online) return;
  const prevRoom = uiState.online.room;
  const prevState = prevRoom?.state || null;
  const nextRoom = sortMyOnlineHand(incomingRoom);
  const nextState = nextRoom.state || null;

  uiState.online.room = nextRoom;
  uiState.online.error = '';

  if (nextRoom.mySeat !== null) {
    const seatName = nextRoom.seats[nextRoom.mySeat]?.name || '';
    const lastInfo = { code: nextRoom.code, name: seatName };
    if (nextState) {
      const stored =
        uiState.lastOnlineRoom?.code === nextRoom.code
          ? uiState.lastOnlineRoom.ackedRounds
          : undefined;
      const { acked, missed } = trackMissedScores(prevState, nextState, stored);
      lastInfo.ackedRounds = acked;
      // Keep scores that are already on screen until they are dismissed or a newer round ends.
      if (missed) uiState.online.missedScores ??= missed;
      else if (isRoundFinished(nextState)) uiState.online.missedScores = null;
    } else {
      uiState.online.missedScores = null;
    }
    saveLastOnlineRoom(lastInfo);
    uiState.lastOnlineRoom = lastInfo;
    if (uiState.lobbyNameDraft === null) {
      uiState.lobbyNameDraft = seatName;
    }
  }

  const nextScreen = nextRoom.started ? 'game' : 'lobby';
  // The gallery stays open during a game, but the start of one still brings everyone to the board.
  const stayInGallery =
    uiState.screen === 'gallery' && (!nextRoom.started || Boolean(prevRoom?.started));
  if (!stayInGallery && uiState.screen !== nextScreen) {
    uiState.selectedCardId = null;
    uiState.justDrawnCardId = null;
    uiState.peekSuit = null;
    uiState.peekingBoard = false;
    uiState.screen = nextScreen;
  }

  // Trigger subtle audio and selection cues on new authoritative state transitions.
  if (nextState && (!prevRoom || nextRoom.seq > prevRoom.seq)) {
    const isFinished = isRoundFinished(nextState);
    const wasFinished = prevState ? isRoundFinished(prevState) : false;

    if (isFinished && !wasFinished) {
      uiState.peekingBoard = false;
      uiState.selectedCardId = null;
      playRoundEndSound();
    } else if (
      prevState &&
      prevState.phase === PHASES.DRAW &&
      nextState.phase === PHASES.PLAY &&
      nextState.activePlayer === prevState.activePlayer
    ) {
      // Pre-draw undo landed
      playUndoSound();
      if (nextRoom.mySeat === nextState.activePlayer && pendingOnlineUndoCardId) {
        uiState.selectedCardId = pendingOnlineUndoCardId;
      }
      pendingOnlineUndoCardId = null;
    } else if (nextState.lastAction?.type === 'play') {
      if (nextState.lastAction.reachedBonus) playBonusSound();
      else playExpeditionSound();
    } else if (nextState.lastAction?.type === 'discard') {
      playDiscardSound();
    } else if (nextState.lastAction?.type === 'draw') {
      playDrawSound();
      if (nextState.lastAction.player === nextRoom.mySeat && nextState.lastAction.drawnCardId) {
        uiState.justDrawnCardId = nextState.lastAction.drawnCardId;
      } else {
        uiState.justDrawnCardId = null;
      }
    } else if (nextState.lastAction?.type === 'deal' && !prevState) {
      playDrawSound();
    }
  }

  // Clear stale card selection if it's no longer our PLAY turn or card left hand.
  if (nextState && (!isMyOnlineTurn(nextState) || nextState.phase !== PHASES.PLAY)) {
    uiState.selectedCardId = null;
  }

  render();
}

function connectToOnlineRoom(code, { name = '', serverUrl = resolveServerUrl(), spectate = false } = {}) {
  disconnectOnline({ keepUrl: true });
  clearAITimers();

  const cleanCode = normalizeRoomCode(code);
  if (!cleanCode) return;

  const trimmedName = (name || uiState.setupDraft.onlineName || '').trim();
  if (trimmedName) {
    uiState.setupDraft.onlineName = trimmedName;
    savePlayerName(trimmedName);
  }

  uiState.mpBusy = null;
  uiState.mpError = '';
  uiState.modal = null;
  uiState.selectedCardId = null;
  uiState.justDrawnCardId = null;
  uiState.peekSuit = null;
  uiState.peekingBoard = false;
  uiState.lobbyNameDraft = trimmedName || null;

  const onlineState = {
    code: cleanCode,
    serverUrl,
    status: 'connecting',
    room: null,
    error: '',
    notice: '',
    copied: false,
    awaitingSeq: null,
    missedScores: null,
    conn: null,
  };
  uiState.online = onlineState;
  uiState.screen = 'lobby';
  syncRoomUrl(cleanCode);

  onlineState.conn = new RoomConnection(
    serverUrl,
    cleanCode,
    trimmedName,
    {
      onStatus(status) {
        if (uiState.online !== onlineState) return;
        onlineState.status = status;
        onlineState.awaitingSeq = null;
        render();
      },
      onRoom(room) {
        if (uiState.online !== onlineState) return;
        handleOnlineRoomUpdate(room);
      },
      onError(message) {
        if (uiState.online !== onlineState) return;
        onlineState.error = message;
        onlineState.awaitingSeq = null;
        render();
      },
      onNotice(message) {
        if (uiState.online !== onlineState) return;
        onlineState.notice = message;
        render();
      },
      onNotFound(missingCode) {
        if (uiState.online !== onlineState) return;
        saveRoomToken(missingCode, null, serverUrl);
        if (uiState.lastOnlineRoom?.code === missingCode) {
          saveLastOnlineRoom(null);
          uiState.lastOnlineRoom = null;
        }
        disconnectOnline();
        uiState.setupDraft.mode = 'online';
        uiState.mpError = `Room ${missingCode} was not found or has expired.`;
        uiState.screen = 'landing';
        render();
      },
    },
    { spectate }
  );

  render();
}

function disconnectOnline({ keepUrl = false, sendLeave = false } = {}) {
  const online = uiState.online;
  if (copiedTimerId) {
    clearTimeout(copiedTimerId);
    copiedTimerId = null;
  }
  pendingOnlineUndoCardId = null;
  if (online) {
    if (sendLeave && online.room && !online.room.started && online.room.mySeat === 1) {
      online.conn?.send({ type: 'leave' });
      saveRoomToken(online.code, null, online.serverUrl);
    }
    uiState.online = null;
    online.conn?.close();
  }
  uiState.lobbyNameDraft = null;
  if (!keepUrl) syncRoomUrl(null);
}

async function handleCreateOnlineRoom() {
  if (uiState.mpBusy) return;
  const nameInput = document.querySelector('#input-online-name');
  const name = (nameInput ? nameInput.value : uiState.setupDraft.onlineName || '').trim();
  if (name) {
    uiState.setupDraft.onlineName = name;
    savePlayerName(name);
  }
  const serverUrl = resolveServerUrl();
  uiState.mpBusy = 'create';
  uiState.mpError = '';
  render();

  try {
    const code = await createOnlineRoom(serverUrl, {
      totalRounds: uiState.setupDraft.totalRounds,
      seats: [{ kind: 'human', name: name || 'Player 1' }, { kind: 'human' }],
    });
    connectToOnlineRoom(code, { name, serverUrl });
  } catch (err) {
    uiState.mpBusy = null;
    uiState.mpError = err?.message || 'Could not create room.';
    render();
  }
}

async function handleJoinOnlineRoom(rawCode, { spectate = false } = {}) {
  if (uiState.mpBusy) return;
  const code = normalizeRoomCode(rawCode || uiState.mpJoinCode || '');
  if (!code) {
    uiState.mpError = 'Enter a valid room code (e.g. ABCD).';
    render();
    return;
  }
  const nameInput = document.querySelector('#input-online-name');
  const name = (nameInput ? nameInput.value : uiState.setupDraft.onlineName || '').trim();
  if (name) {
    uiState.setupDraft.onlineName = name;
    savePlayerName(name);
  }
  const serverUrl = resolveServerUrl();
  uiState.mpBusy = 'join';
  uiState.mpError = '';
  render();

  try {
    await checkOnlineRoom(serverUrl, code);
    uiState.mpJoinCode = '';
    connectToOnlineRoom(code, { name, serverUrl, spectate });
  } catch (err) {
    uiState.mpBusy = null;
    uiState.mpError = err?.message || `Room ${code} not found.`;
    render();
  }
}

function getGalleryVisibleItems() {
  const themeId =
    uiState.galleryThemeId ||
    (uiState.cardTheme !== 'minimal' ? uiState.cardTheme : DEFAULT_GALLERY_THEME_ID);
  const model = buildGalleryModel(themeId);
  const filter = uiState.gallerySuitFilter || 'all';
  const items = [];
  for (const group of model.groups) {
    if (filter !== 'all' && filter !== group.suitId) continue;
    items.push(...group.items);
  }
  if (model.cardBack && (filter === 'all' || filter === 'back')) {
    items.push(model.cardBack);
  }
  return { themeId: model.theme.id, items };
}

function galleryItemToCard(item) {
  if (!item) return null;
  if (item.kind === 'back') return { isBack: true, id: item.id };
  return item.card;
}

function openCardLightbox(card, { themeId = null, nav = null } = {}) {
  if (!card || (!card.suit && !card.isBack)) return;
  clearAITimers();
  window.getSelection?.()?.removeAllRanges?.();
  uiState.justDrawnCardId = null;
  uiState.inspectedCard = card;
  uiState.inspectedThemeId = themeId;
  uiState.lightboxRawArt = false;
  uiState.lightboxNav = nav;
  playTapHaptic();
  playSelectSound();
  render();
}

function stepGalleryLightbox(delta) {
  const nav = uiState.lightboxNav;
  if (!nav || !nav.items || nav.items.length <= 1) return;
  const nextIdx = (nav.index + delta + nav.items.length) % nav.items.length;
  const nextItem = nav.items[nextIdx];
  uiState.inspectedCard = galleryItemToCard(nextItem);
  uiState.lightboxNav = { ...nav, index: nextIdx };
  render();
}

function closeCardLightbox() {
  if (!uiState.inspectedCard) return;
  uiState.inspectedCard = null;
  uiState.inspectedThemeId = null;
  uiState.lightboxRawArt = false;
  uiState.lightboxNav = null;
  render();
  maybeScheduleAITurn();
}

function closeDismissibleModal() {
  if (
    uiState.modal === 'rules' ||
    uiState.modal === 'settings' ||
    uiState.modal === 'shortcuts' ||
    uiState.modal === 'confirm-leave'
  ) {
    uiState.modal = null;
    render();
    maybeScheduleAITurn();
  }
}

function finishHumanDraw(nextState) {
  localGameState = nextState;
  uiState.justDrawnCardId = localGameState.lastAction?.drawnCardId || null;
  playDrawSound();
  if (isRoundFinished(localGameState)) {
    uiState.peekingBoard = false;
    playRoundEndSound();
  }
  render();
  maybeScheduleAITurn();
}

function commitLobbyRename() {
  if (!uiState.online?.room || uiState.online.room.started || uiState.online.room.mySeat === null) {
    return;
  }
  const input = document.querySelector('#input-lobby-name');
  const nextName = (input ? input.value : uiState.lobbyNameDraft ?? '').trim();
  if (!nextName) return;
  savePlayerName(nextName);
  uiState.setupDraft.onlineName = nextName;
  uiState.lobbyNameDraft = nextName;
  const currentName = uiState.online.room.seats[uiState.online.room.mySeat]?.name;
  if (nextName !== currentName) {
    uiState.online.conn?.send({ type: 'rename', name: nextName });
  }
}

/**
 * Run a UI action. `data` carries the control's dataset: suit, cardId and value.
 */
function handleAction(action, data = {}) {
  const { suit, cardId, value } = data;

  // Close peek popover on unrelated interactions
  if (action !== 'toggle-peek' && uiState.peekSuit) {
    uiState.peekSuit = null;
  }

  switch (action) {
    case 'inspect-card': {
      const inspectType = data.inspectType === 'wager' ? 'wager' : 'number';
      openCardLightbox({
        suit: data.inspectSuit || suit,
        type: inspectType,
        value: Number(data.inspectValue) || 0,
        wagerIndex: Number(data.inspectWagerIndex) || undefined,
      });
      break;
    }

    case 'select-card': {
      const state = getActiveGameState();
      const canAct = isOnlineActive()
        ? isMyOnlineTurn(state) && state.phase === PHASES.PLAY
        : uiState.screen === 'game' &&
          state.phase === PHASES.PLAY &&
          !state.players[state.activePlayer].isAI &&
          !state.awaitingPass &&
          uiState.hasStartedGame;
      if (!canAct) return;

      uiState.selectedCardId = uiState.selectedCardId === cardId ? null : cardId;
      uiState.justDrawnCardId = null;
      playSelectSound();
      render();
      break;
    }

    case 'play-expedition': {
      const state = getActiveGameState();
      if (!uiState.selectedCardId || state.phase !== PHASES.PLAY) return;
      if (isOnlineActive() && !isMyOnlineTurn(state)) return;

      const active = state.players[state.activePlayer];
      const card = active.hand.find((c) => c.id === uiState.selectedCardId);
      if (!card || card.suit !== suit) return;
      if (!canPlayToExpedition(card, active.expeditions[suit])) return;

      if (isOnlineActive()) {
        uiState.selectedCardId = null;
        sendOnlineAction({ type: 'play', cardId: card.id });
        render();
        return;
      }

      localGameState = playCardToExpedition(localGameState, card.id);
      uiState.selectedCardId = null;
      if (localGameState.lastAction?.reachedBonus) playBonusSound();
      else playExpeditionSound();
      render();
      break;
    }

    case 'discard-selected': {
      const state = getActiveGameState();
      if (!uiState.selectedCardId || state.phase !== PHASES.PLAY) return;
      if (isOnlineActive() && !isMyOnlineTurn(state)) return;

      const active = state.players[state.activePlayer];
      const card = active.hand.find((c) => c.id === uiState.selectedCardId);
      if (!card || card.suit !== suit) return;

      if (isOnlineActive()) {
        uiState.selectedCardId = null;
        sendOnlineAction({ type: 'discard', cardId: card.id });
        render();
        return;
      }

      localGameState = discardCard(localGameState, card.id);
      uiState.selectedCardId = null;
      playDiscardSound();
      render();
      break;
    }

    case 'undo-play': {
      const state = getActiveGameState();
      if (!canUndoPlay(state)) return;
      if (isOnlineActive()) {
        if (!isMyOnlineTurn(state)) return;
        if (sendOnlineAction({ type: 'undo' })) {
          pendingOnlineUndoCardId = state.pendingUndo?.card?.id || null;
        }
        return;
      }
      if (localGameState.players[localGameState.activePlayer].isAI) return;
      const undoneCardId = localGameState.pendingUndo?.card?.id || null;
      localGameState = undoPlay(localGameState, uiState.sortBy);
      uiState.selectedCardId = undoneCardId;
      uiState.justDrawnCardId = null;
      playUndoSound();
      render();
      break;
    }

    case 'draw-deck': {
      const state = getActiveGameState();
      if (state.phase !== PHASES.DRAW) return;
      if (isOnlineActive()) {
        if (!isMyOnlineTurn(state)) return;
        sendOnlineAction({ type: 'draw-deck' });
        return;
      }
      if (localGameState.players[localGameState.activePlayer].isAI) return;
      finishHumanDraw(drawFromDeck(localGameState, uiState.sortBy));
      break;
    }

    case 'draw-discard': {
      const state = getActiveGameState();
      if (state.phase !== PHASES.DRAW) return;
      if (isOnlineActive()) {
        if (!isMyOnlineTurn(state)) return;
        sendOnlineAction({ type: 'draw-discard', suit });
        return;
      }
      if (localGameState.players[localGameState.activePlayer].isAI) return;
      finishHumanDraw(drawFromDiscard(localGameState, suit, uiState.sortBy));
      break;
    }

    case 'toggle-peek': {
      uiState.peekSuit = uiState.peekSuit === suit ? null : suit;
      render();
      break;
    }

    case 'close-peek': {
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
      if (uiState.online?.room) {
        uiState.online.room = sortMyOnlineHand(uiState.online.room);
      } else {
        localGameState = {
          ...localGameState,
          players: localGameState.players.map((p) => ({
            ...p,
            hand: sortHand(p.hand, uiState.sortBy),
          })),
        };
      }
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

    case 'open-landing':
    case 'open-setup': {
      clearAITimers();
      uiState.modal = null;
      uiState.mpError = '';
      if (uiState.setupDraft.mode !== 'online') {
        uiState.setupDraft.mode = localGameState.mode || GAME_MODES.AI;
      }
      uiState.setupDraft.difficulty = normalizeDifficulty(localGameState.difficulty);
      uiState.setupDraft.totalRounds = localGameState.totalRounds || 3;
      if (localGameState.mode === GAME_MODES.PASS_AND_PLAY) {
        uiState.setupDraft.p1Name = localGameState.players[0].name;
        uiState.setupDraft.p2Name = localGameState.players[1].name;
      }
      uiState.screen = 'landing';
      render();
      break;
    }

    case 'resume-game': {
      if (!uiState.hasStartedGame || uiState.online) return;
      uiState.modal = null;
      uiState.screen = 'game';
      render();
      maybeScheduleAITurn();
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
      uiState.mpError = '';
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

      localGameState = createMatch({
        mode: draft.mode === GAME_MODES.PASS_AND_PLAY ? GAME_MODES.PASS_AND_PLAY : GAME_MODES.AI,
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
      uiState.screen = 'game';
      playDrawSound();
      render();
      maybeScheduleAITurn();
      break;
    }

    case 'reveal-hand': {
      localGameState = { ...localGameState, awaitingPass: false };
      uiState.selectedCardId = null;
      uiState.justDrawnCardId = null;
      playSelectSound();
      render();
      break;
    }

    case 'next-round': {
      clearAITimers();
      localGameState = startNextRound(localGameState, Math.random, uiState.sortBy);
      uiState.selectedCardId = null;
      uiState.justDrawnCardId = null;
      uiState.peekSuit = null;
      uiState.peekingBoard = false;
      playDrawSound();
      render();
      maybeScheduleAITurn();
      break;
    }

    // Online multiplayer actions
    case 'mp-create': {
      handleCreateOnlineRoom();
      break;
    }

    case 'mp-join': {
      handleJoinOnlineRoom(uiState.mpJoinCode, { spectate: false });
      break;
    }

    case 'mp-rejoin': {
      if (uiState.lastOnlineRoom?.code) {
        handleJoinOnlineRoom(uiState.lastOnlineRoom.code, { spectate: false });
      }
      break;
    }

    case 'mp-copy': {
      const code = uiState.online?.code;
      if (!code) return;
      const inviteUrl = inviteUrlFor(code);
      const copyFallback = () => {
        try {
          const ta = document.createElement('textarea');
          ta.value = inviteUrl;
          ta.setAttribute('readonly', '');
          ta.style.position = 'fixed';
          ta.style.opacity = '0';
          document.body.appendChild(ta);
          ta.select();
          document.execCommand?.('copy');
          ta.remove();
        } catch {
          /* ignore clipboard fallback errors */
        }
      };
      if (navigator.clipboard?.writeText) {
        navigator.clipboard.writeText(inviteUrl).catch(copyFallback);
      } else {
        copyFallback();
      }
      uiState.online.copied = true;
      if (copiedTimerId) clearTimeout(copiedTimerId);
      copiedTimerId = setTimeout(() => {
        copiedTimerId = null;
        if (uiState.online) {
          uiState.online.copied = false;
          render();
        }
      }, 1800);
      render();
      break;
    }

    case 'mp-rounds': {
      if (!uiState.online?.room?.isHost) return;
      uiState.online.conn?.send({ type: 'config', totalRounds: Number(value) });
      break;
    }

    case 'mp-seat2': {
      if (!uiState.online?.room?.isHost) return;
      const seat0 = uiState.online.room.seats[0];
      const nextSeat2 =
        value === 'human'
          ? { kind: 'human' }
          : { kind: 'bot', difficulty: normalizeDifficulty(value) };
      uiState.online.conn?.send({
        type: 'config',
        seats: [{ kind: 'human', name: seat0?.name }, nextSeat2],
      });
      break;
    }

    case 'mp-take-seat': {
      if (!uiState.online?.conn) return;
      uiState.online.conn.takeSeat(Number(value));
      break;
    }

    case 'mp-start': {
      if (!uiState.online?.room?.isHost) return;
      commitLobbyRename();
      uiState.online.conn?.send({ type: 'start' });
      break;
    }

    case 'mp-next-round': {
      if (!uiState.online?.conn) return;
      sendReadyVote('next-round', value !== 'cancel');
      break;
    }

    case 'mp-rematch': {
      if (!uiState.online?.conn) return;
      sendReadyVote('rematch', value !== 'cancel');
      break;
    }

    case 'mp-dismiss-scores': {
      if (!uiState.online?.missedScores) return;
      uiState.online.missedScores = null;
      saveAckedRounds(uiState.online.room?.state?.roundHistory.length || 0);
      render();
      break;
    }

    case 'mp-lobby': {
      if (!uiState.online?.room?.isHost) return;
      uiState.online.conn?.send({ type: 'lobby' });
      break;
    }

    case 'mp-retry': {
      uiState.online?.conn?.retryNow();
      break;
    }

    case 'mp-dismiss-error': {
      if (uiState.online) {
        uiState.online.error = '';
        render();
      }
      break;
    }

    case 'mp-leave-prompt': {
      if (!uiState.online) return;
      const state = uiState.online.room?.state;
      const inProgress =
        state &&
        uiState.online.room.mySeat !== null &&
        state.phase !== PHASES.MATCH_OVER;
      if (inProgress) {
        uiState.modal = 'confirm-leave';
        render();
      } else {
        handleAction('mp-leave');
      }
      break;
    }

    case 'mp-leave': {
      disconnectOnline({ sendLeave: true });
      uiState.modal = null;
      uiState.setupDraft.mode = 'online';
      uiState.screen = 'landing';
      render();
      break;
    }

    case 'mp-share': {
      const code = uiState.online?.code;
      if (!code) return;
      const inviteUrl = inviteUrlFor(code);
      if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
        navigator
          .share({
            title: 'Lost Kitties',
            text: `Join my Lost Kitties room (${code})`,
            url: inviteUrl,
          })
          .catch((err) => {
            if (err?.name !== 'AbortError') {
              handleAction('mp-copy');
            }
          });
      } else {
        handleAction('mp-copy');
      }
      break;
    }

    case 'rematch-local': {
      clearAITimers();
      const playerNames = localGameState.players.map((p) => p.name);
      localGameState = createMatch({
        mode: localGameState.mode,
        difficulty: normalizeDifficulty(localGameState.difficulty),
        totalRounds: localGameState.totalRounds || 3,
        playerNames,
        sortBy: uiState.sortBy,
      });
      uiState.selectedCardId = null;
      uiState.justDrawnCardId = null;
      uiState.peekSuit = null;
      uiState.peekingBoard = false;
      uiState.hasStartedGame = true;
      uiState.modal = null;
      uiState.screen = 'game';
      playDrawSound();
      render();
      maybeScheduleAITurn();
      break;
    }

    case 'open-gallery': {
      clearAITimers();
      if (uiState.screen !== 'gallery') {
        uiState.galleryReturnScreen = uiState.screen;
      }
      uiState.modal = null;
      uiState.inspectedCard = null;
      uiState.lightboxNav = null;
      uiState.galleryThemeId =
        uiState.cardTheme !== 'minimal' && hasCardTheme(uiState.cardTheme)
          ? uiState.cardTheme
          : DEFAULT_GALLERY_THEME_ID;
      uiState.gallerySuitFilter = 'all';
      uiState.screen = 'gallery';
      render();
      break;
    }

    case 'close-gallery': {
      uiState.inspectedCard = null;
      uiState.inspectedThemeId = null;
      uiState.lightboxRawArt = false;
      uiState.lightboxNav = null;
      const targetScreen = uiState.online
        ? uiState.online.room?.started
          ? 'game'
          : 'lobby'
        : uiState.galleryReturnScreen || 'landing';
      uiState.screen = targetScreen;
      render();
      maybeScheduleAITurn();
      break;
    }

    case 'gallery-set-theme': {
      if (value && hasCardTheme(value)) {
        uiState.galleryThemeId = value;
        if (uiState.gallerySuitFilter === 'back' && !buildGalleryModel(value).cardBack) {
          uiState.gallerySuitFilter = 'all';
        }
        render();
        const shell = appEl.querySelector('.gallery-shell');
        if (shell) shell.scrollTop = 0;
        const pill = appEl.querySelector(`[data-action="gallery-set-theme"][data-value="${CSS.escape(value)}"]`);
        pill?.scrollIntoView?.({ behavior: 'smooth', block: 'nearest', inline: 'nearest' });
      }
      break;
    }

    case 'gallery-set-suit': {
      uiState.gallerySuitFilter = value || 'all';
      render();
      const shell = appEl.querySelector('.gallery-shell');
      if (shell) shell.scrollTop = 0;
      const pill = appEl.querySelector(
        `[data-action="gallery-set-suit"][data-value="${CSS.escape(uiState.gallerySuitFilter)}"]`
      );
      pill?.scrollIntoView?.({ behavior: 'smooth', block: 'nearest', inline: 'nearest' });
      break;
    }

    case 'gallery-use-deck': {
      if (value && hasSelectableCardTheme(value) && uiState.cardTheme !== value) {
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

    case 'gallery-open-card': {
      const { themeId, items } = getGalleryVisibleItems();
      const idx = items.findIndex((item) => item.id === data.itemId);
      if (idx === -1) return;
      openCardLightbox(galleryItemToCard(items[idx]), {
        themeId,
        nav: { items, index: idx, total: items.length },
      });
      break;
    }

    case 'lightbox-prev': {
      stepGalleryLightbox(-1);
      break;
    }

    case 'lightbox-next': {
      stepGalleryLightbox(1);
      break;
    }

    case 'set-lightbox-raw': {
      uiState.lightboxRawArt = value === '1';
      render();
      break;
    }

    case 'toggle-lightbox-raw': {
      uiState.lightboxRawArt = !uiState.lightboxRawArt;
      render();
      break;
    }

    default:
      break;
  }
}

// Keep typed names & room code synced cleanly across re-renders
appEl.addEventListener('input', (event) => {
  const { id, value } = event.target;
  if (id === 'input-p1-name') {
    uiState.setupDraft.p1Name = value;
  } else if (id === 'input-p2-name') {
    uiState.setupDraft.p2Name = value;
  } else if (id === 'input-online-name') {
    uiState.setupDraft.onlineName = value;
  } else if (id === 'input-room-code') {
    uiState.mpJoinCode = value;
    uiState.mpError = '';
    const joinBtn = document.querySelector('#btn-join-room');
    if (joinBtn) {
      joinBtn.disabled = Boolean(uiState.mpBusy) || !normalizeRoomCode(value);
    }
  } else if (id === 'input-lobby-name') {
    uiState.lobbyNameDraft = value;
    clearTimeout(lobbyRenameTimerId);
    lobbyRenameTimerId = setTimeout(() => {
      lobbyRenameTimerId = null;
      commitLobbyRename();
    }, 400);
  }
});

appEl.addEventListener('change', (event) => {
  if (event.target.id === 'input-lobby-name') {
    clearTimeout(lobbyRenameTimerId);
    lobbyRenameTimerId = null;
    commitLobbyRename();
  }
});

appEl.addEventListener('keydown', (event) => {
  if (event.key !== 'Enter') return;
  if (event.target.id === 'input-room-code') {
    event.preventDefault();
    handleJoinOnlineRoom(event.target.value, { spectate: false });
  } else if (event.target.id === 'input-lobby-name') {
    event.preventDefault();
    clearTimeout(lobbyRenameTimerId);
    lobbyRenameTimerId = null;
    commitLobbyRename();
    event.target.blur();
  } else if (event.target.matches('.text-input')) {
    event.preventDefault();
    event.target.blur();
  }
});

window.addEventListener('online', () => {
  if (uiState.mpError) uiState.mpError = '';
  if (uiState.screen === 'landing') render();
});
window.addEventListener('offline', () => {
  if (uiState.screen === 'landing') render();
});
window.addEventListener('hashchange', () => {
  const nextLink = parseRoomLink(
    window.location.hash,
    window.location.search,
    window.location.hostname
  );
  if (nextLink && nextLink.room !== uiState.online?.code) {
    connectToOnlineRoom(nextLink.room, {
      serverUrl: resolveServerUrl(nextLink.server || ''),
    });
  }
});

function handleTap(targetEl) {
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
  playActionHaptic(actionTarget.dataset.action);
  handleAction(actionTarget.dataset.action, actionTarget.dataset);
}

function getKeyboardContext() {
  const state = getActiveGameState();
  const showSummary =
    uiState.screen === 'game' &&
    !uiState.modal &&
    (Boolean(uiState.online?.missedScores) ||
      (isRoundFinished(state) && !uiState.peekingBoard));

  let overlay = null;
  if (uiState.inspectedCard) overlay = 'lightbox';
  else if (uiState.modal === 'shortcuts') overlay = 'shortcuts';
  else if (uiState.modal) overlay = 'modal';
  else if (uiState.screen !== 'game') overlay = 'landing';
  else if (!isOnlineActive() && state.awaitingPass) overlay = 'pass';
  else if (showSummary) overlay = 'summary';

  const myTurn = isOnlineActive()
    ? isMyOnlineTurn(state)
    : uiState.screen === 'game' &&
      !state.awaitingPass &&
      !state.players[state.activePlayer].isAI;

  return {
    overlay,
    lightboxNavigable: Boolean(uiState.lightboxNav && uiState.lightboxNav.total > 1),
    peekOpen: Boolean(uiState.peekSuit),
    player: myTurn ? state.players[state.activePlayer] : null,
    phase: state.phase,
    selectedCardId: uiState.selectedCardId,
    discards: state.discards,
    justDiscardedSuit: state.justDiscardedSuit,
    deckCount: state.deck.length,
    canUndo: myTurn && canUndoPlay(state),
  };
}

attachGestures({
  root: appEl,
  onTap: handleTap,
  onLongPress: openCardLightbox,
  isInspecting: () => Boolean(uiState.inspectedCard),
  onSwipe: (delta) => stepGalleryLightbox(delta),
});
attachSheetDrag({
  root: appEl,
  onDismiss: (offset) => {
    sheetPullOffset = offset;
    closeDismissibleModal();
    sheetPullOffset = 0;
  },
});
attachEdgeBack({
  root: appEl,
  canGoBack: () => uiState.screen === 'gallery' && !uiState.modal && !uiState.inspectedCard,
  onBack: () => handleAction('close-gallery'),
});
hideKeyboardBar();
attachKeyboard({ getContext: getKeyboardContext, onAction: handleAction });

const roomLink = parseRoomLink(
  window.location.hash,
  window.location.search,
  window.location.hostname
);

if (roomLink) {
  connectToOnlineRoom(roomLink.room, {
    serverUrl: resolveServerUrl(roomLink.server || ''),
  });
} else {
  render();
  maybeScheduleAITurn();
}

document.documentElement.classList.remove('booting');
