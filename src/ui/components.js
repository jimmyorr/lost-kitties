import {
  SUIT_IDS,
  SUITS,
  PHASES,
  GAME_MODES,
  AI_DIFFICULTY_ORDER,
  AI_DIFFICULTY_LABELS,
} from '../game/constants.js';
import {
  canPlayToExpedition,
  canDrawFromDiscard,
  canUndoPlay,
  scorePlayerExpeditions,
  previewPlayDelta,
} from '../game/engine.js';
import { getSuitIconSvg } from '../art/suitIcons.js';
import {
  getSelectableCardThemes,
  getCardTheme,
  hasSelectableCardTheme,
  resolveCardArt,
  resolveCardBack,
} from '../themes/index.js';
import { buildGalleryModel, DEFAULT_GALLERY_THEME_ID } from '../gallery/data.js';
import { normalizeRoomCode } from '../mp/protocol.js';
import { isBrowserOnline } from '../mp/client.js';

const LANDING_FAN_CARDS = [
  { id: 'orange-2', suit: 'orange', type: 'number', value: 2 },
  { id: 'void-w1', suit: 'void', type: 'wager', value: 0, wagerIndex: 1 },
  { id: 'tuxedo-7', suit: 'tuxedo', type: 'number', value: 7 },
  { id: 'calico-5', suit: 'calico', type: 'number', value: 5 },
  { id: 'ragdoll-10', suit: 'ragdoll', type: 'number', value: 10 },
];

const SETTINGS_PREVIEW_CARDS = [
  { id: 'prev-orange-w1', suit: 'orange', type: 'wager', value: 0, wagerIndex: 1 },
  { id: 'prev-void-3', suit: 'void', type: 'number', value: 3 },
  { id: 'prev-tuxedo-6', suit: 'tuxedo', type: 'number', value: 6 },
  { id: 'prev-calico-8', suit: 'calico', type: 'number', value: 8 },
  { id: 'prev-ragdoll-10', suit: 'ragdoll', type: 'number', value: 10 },
];

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function cardInspectAttrs(card) {
  if (!card || !card.suit) return '';
  const attrs = [
    `data-inspect-suit="${escapeHtml(card.suit)}"`,
    `data-inspect-type="${escapeHtml(card.type === 'wager' ? 'wager' : 'number')}"`,
    `data-inspect-value="${Number(card.value) || 0}"`,
  ];
  if (card.wagerIndex) {
    attrs.push(`data-inspect-wager-index="${Number(card.wagerIndex)}"`);
  }
  return attrs.join(' ');
}

function renderCardArtLayer(art, { fullFrame = false } = {}) {
  if (!art) return '';
  if (art.kind === 'svg') {
    return `
      <span class="card-art card-art--svg" aria-hidden="true">${art.html}</span>
      <span class="card-frame" aria-hidden="true"></span>
    `;
  }
  const posStyle = fullFrame
    ? 'object-position: center center;'
    : `object-position: ${escapeHtml(art.focalPoint || '55% 74%')};`;
  return `
    <span class="card-art" aria-hidden="true">
      <img
        class="card-art__img"
        src="${escapeHtml(art.url)}"
        alt=""
        draggable="false"
        style="${posStyle}"
      />
    </span>
    <span class="card-frame" aria-hidden="true"></span>
  `;
}

function formatSigned(n) {
  if (n > 0) return `+${n}`;
  return String(n);
}

function settingsIconSvg() {
  return `
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <circle cx="12" cy="12" r="3" />
      <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1Z" />
    </svg>
  `;
}

function renderSuitHairline() {
  return `
    <div class="suit-hairline" aria-hidden="true">
      <i class="suit-hairline__seg suit--orange"></i>
      <i class="suit-hairline__seg suit--void"></i>
      <i class="suit-hairline__seg suit--tuxedo"></i>
      <i class="suit-hairline__seg suit--calico"></i>
      <i class="suit-hairline__seg suit--ragdoll"></i>
    </div>
  `;
}

/** A card as its rank and suit mark, with the suit's name for screen readers. */
function renderCardRef(event) {
  const rank = event.cardType === 'wager' ? '×' : event.value;
  return `<span class="card-ref suit--${event.suit}"><span class="sr-only">${SUITS[event.suit].name} </span>${rank}${getSuitIconSvg(event.suit)}</span>`;
}

/**
 * Describe the last turn compactly enough for a phone, such as "AI discarded 2 ●, took 5 ▲".
 * Returns null when the last action was not a finished turn, or in saves without round events.
 */
function renderLastTurn(state) {
  const [move, draw] = (state.roundEvents || []).slice(-2);
  if (state.lastAction?.type !== 'draw' || !draw || move.player !== draw.player) return null;
  if (move.type !== 'play' && move.type !== 'discard') return null;

  const player = state.players[move.player];
  const verb = move.type === 'play' ? 'played' : 'discarded';
  const took = draw.type === 'draw-discard' ? `<span class="turn-prompt__then">, took</span> ${renderCardRef(draw)}` : '';
  return `
    <span class="turn-prompt turn-prompt--move" id="turn-prompt">
      <span class="turn-prompt__name">${escapeHtml(player.isAI ? 'AI' : player.name)}</span>
      <span class="turn-prompt__move">${verb} ${renderCardRef(move)}${took}</span>
    </span>
  `;
}

/**
 * Determine which player sits at the bottom ("viewer") vs top ("opponent").
 */
export function getPerspective(state, ui = null) {
  if (ui?.online?.room) {
    const mySeat = ui.online.room.mySeat;
    const bottomIdx = mySeat === 1 ? 1 : 0;
    return { bottomIdx, topIdx: 1 - bottomIdx };
  }
  const bottomIdx = state.mode === GAME_MODES.PASS_AND_PLAY ? state.activePlayer : 0;
  const topIdx = 1 - bottomIdx;
  return { bottomIdx, topIdx };
}

function resolveActiveScreen(ui) {
  if (ui.screen) return ui.screen;
  if (ui.online) {
    return ui.online.room?.started ? 'game' : 'lobby';
  }
  return ui.hasStartedGame ? 'game' : 'landing';
}

function renderDialogs(state, ui, cardTheme, { showPassCurtain = false, showSummary = false } = {}) {
  const lightboxTheme = ui.inspectedThemeId ? getCardTheme(ui.inspectedThemeId) : cardTheme;
  return `
    <div class="dialog-layer" ${ui.inspectedCard ? 'inert' : ''}>
      ${ui.modal === 'settings' ? renderSettingsModal(ui) : ''}
      ${ui.modal === 'rules' ? renderRulesModal() : ''}
      ${ui.modal === 'shortcuts' ? renderShortcutsModal() : ''}
      ${ui.modal === 'confirm-leave' ? renderConfirmLeaveModal(ui) : ''}
      ${showPassCurtain ? renderPassCurtain(state) : ''}
      ${showSummary ? renderRoundSummaryModal(state, ui) : ''}
    </div>
    ${
      ui.inspectedCard
        ? renderCardLightbox(ui.inspectedCard, lightboxTheme, {
            rawArt: Boolean(ui.lightboxRawArt),
            navIndex: ui.lightboxNav ? ui.lightboxNav.index : null,
            navTotal: ui.lightboxNav ? ui.lightboxNav.total : null,
          })
        : ''
    }
  `;
}

/**
 * Render the Lost Kitties app (landing screen, online lobby, card gallery, or active game board).
 */
export function renderApp(state, ui) {
  const cardTheme = getCardTheme(ui.cardTheme);
  const screen = resolveActiveScreen(ui);
  const hasModal = Boolean(ui.modal || ui.inspectedCard);

  if (screen === 'landing') {
    return `
      <div class="landing-shell" ${hasModal ? 'inert' : ''}>
        ${renderLandingScreen(state, ui, cardTheme)}
      </div>
      ${renderDialogs(state, ui, cardTheme)}
    `;
  }

  if (screen === 'lobby') {
    return `
      <div class="landing-shell" ${hasModal ? 'inert' : ''}>
        ${renderLobbyScreen(ui)}
      </div>
      ${renderDialogs(state, ui, cardTheme)}
    `;
  }

  if (screen === 'gallery') {
    return `
      <div class="gallery-shell" ${hasModal ? 'inert' : ''}>
        ${renderGalleryScreen(ui)}
      </div>
      ${renderDialogs(state, ui, cardTheme)}
    `;
  }

  const isOnline = Boolean(ui.online?.room);
  const mySeat = isOnline ? ui.online.room.mySeat : null;
  const isSpectator = isOnline && mySeat === null;
  const { bottomIdx, topIdx } = getPerspective(state, ui);
  const bottomPlayer = state.players[bottomIdx];
  const topPlayer = state.players[topIdx];

  // The other player's latest card flashes so their move is easy to spot.
  const flashCardId =
    !state.awaitingPass && state.lastBoardMove?.player === topIdx
      ? state.lastBoardMove.cardId
      : null;

  const bottomRoundScore = scorePlayerExpeditions(bottomPlayer.expeditions);
  const topRoundScore = scorePlayerExpeditions(topPlayer.expeditions);

  const isFinished = state.phase === PHASES.ROUND_OVER || state.phase === PHASES.MATCH_OVER;
  const isTopActive = !isFinished && state.activePlayer === topIdx;
  const isBottomActive = !isFinished && state.activePlayer === bottomIdx;

  const isHumanTurn = isOnline
    ? mySeat !== null &&
      state.activePlayer === mySeat &&
      !state.players[mySeat].isAI &&
      (state.phase === PHASES.PLAY || state.phase === PHASES.DRAW)
    : !state.players[state.activePlayer].isAI &&
      !state.awaitingPass &&
      (state.phase === PHASES.PLAY || state.phase === PHASES.DRAW);

  const selectedCard =
    isHumanTurn && state.phase === PHASES.PLAY && ui.selectedCardId
      ? bottomPlayer.hand.find((c) => c.id === ui.selectedCardId) || null
      : null;

  const hideHand = isOnline ? isSpectator : Boolean(state.awaitingPass || !ui.hasStartedGame);
  const missedScores = ui.online?.missedScores || null;
  const showSummary = !ui.modal && Boolean(missedScores || (isFinished && !ui.peekingBoard));
  const showPassCurtain = !isOnline && state.awaitingPass && !ui.modal;
  const hasOverlay = Boolean(ui.modal || showPassCurtain || showSummary || ui.inspectedCard);

  return `
    <div class="app-shell" ${hasOverlay ? 'inert' : ''}>
      ${renderTopHud(state, ui)}
      ${isOnline ? renderOnlineNetBanner(ui) : ''}

      <main class="board" aria-label="Game board">
        ${renderMobileOppBar(topPlayer, topRoundScore.total, ui, topIdx, isTopActive)}

        <section class="board-grid" aria-label="Expeditions and discard piles">
          <!-- Opponent expeditions -->
          ${SUIT_IDS.map((suitId) =>
            renderExpeditionColumn({
              suitId,
              playerIdx: topIdx,
              cards: topPlayer.expeditions[suitId],
              score: topRoundScore.bySuit[suitId],
              isOpponent: true,
              selectedCard: null,
              isPlayPhase: false,
              lastBoardMove: state.lastBoardMove,
              flashCardId,
              cardTheme,
            })
          ).join('')}
          ${renderSidePanel(topPlayer, topRoundScore.total, true, ui, topIdx, isSpectator, isTopActive)}

          <!-- Center discard piles -->
          ${SUIT_IDS.map((suitId, idx) =>
            renderDiscardSlot({
              suitId,
              suitIndex: idx + 1,
              pile: state.discards[suitId],
              state,
              selectedCard,
              isHumanTurn,
              peekSuit: ui.peekSuit,
              flashCardId,
              cardTheme,
            })
          ).join('')}
          ${renderDeckPanel(state, isHumanTurn, cardTheme)}

          <!-- Player expeditions -->
          ${SUIT_IDS.map((suitId) =>
            renderExpeditionColumn({
              suitId,
              playerIdx: bottomIdx,
              cards: bottomPlayer.expeditions[suitId],
              score: bottomRoundScore.bySuit[suitId],
              isOpponent: false,
              selectedCard,
              isPlayPhase: isHumanTurn && state.phase === PHASES.PLAY,
              lastBoardMove: state.lastBoardMove,
              cardTheme,
            })
          ).join('')}
          ${renderSidePanel(bottomPlayer, bottomRoundScore.total, false, ui, bottomIdx, isSpectator, isBottomActive)}
        </section>

        ${renderTurnBar(state, selectedCard, bottomPlayer, bottomRoundScore.total, isHumanTurn, ui, cardTheme)}
        ${renderPlayerHand(bottomPlayer, state, ui, isHumanTurn, selectedCard, hideHand, cardTheme)}
      </main>
    </div>

    ${renderDialogs(missedScores || state, ui, cardTheme, { showPassCurtain, showSummary })}
  `;
}

function renderTopHud(state, ui) {
  const p0 = state.players[0];
  const p1 = state.players[1];
  const roundLabel = state.totalRounds > 1 ? `R${state.round}/${state.totalRounds}` : '1R';
  const isFinished = state.phase === PHASES.ROUND_OVER || state.phase === PHASES.MATCH_OVER;
  const isRound1Zero = state.round === 1 && p0.matchScore === 0 && p1.matchScore === 0;
  const scoreboardClass = [
    'scoreboard',
    state.totalRounds === 1 ? 'scoreboard--single-round' : '',
    isRound1Zero ? 'scoreboard--r1-zero' : '',
  ]
    .filter(Boolean)
    .join(' ');
  const online = ui.online;

  return `
    <header class="top-hud">
      <div class="hud-left">
        <button class="brand-btn" type="button" data-action="${online ? 'mp-leave-prompt' : 'open-landing'}" title="${online ? 'Leave online room' : 'Home screen'}">
          <span class="brand-title">Lost Kitties</span>
        </button>
        <span class="round-badge" id="round-indicator">${roundLabel}</span>
        ${
          online
            ? `<button class="room-pill" id="hud-room-badge" type="button" data-action="mp-copy" title="Copy room invite link">
                <span class="mp-dot mp-dot--${escapeHtml(online.status || 'connecting')}"></span>
                <span>${online.copied ? 'Copied!' : escapeHtml(online.code)}</span>
              </button>`
            : ''
        }
        <div class="${scoreboardClass}" aria-label="Match score">
          <span class="score-entry score-entry--p0 ${!isFinished && state.activePlayer === 0 ? 'score-entry--active' : ''}" title="${escapeHtml(p0.name)}">
            <span class="score-name">${escapeHtml(p0.name)}</span>
            <span class="score-num" id="score-p0">${p0.matchScore}</span>
          </span>
          <span class="score-sep" aria-hidden="true">–</span>
          <span class="score-entry score-entry--p1 ${!isFinished && state.activePlayer === 1 ? 'score-entry--active' : ''}" title="${escapeHtml(p1.name)}">
            <span class="score-num" id="score-p1">${p1.matchScore}</span>
            <span class="score-name">${escapeHtml(p1.name)}</span>
          </span>
        </div>
      </div>

      <div class="hud-actions">
        <button class="btn btn--sm btn--ghost" id="btn-rules" data-action="open-rules" type="button">Rules</button>
        <button class="btn btn--sm btn--ghost btn--icon" id="btn-settings" data-action="open-settings" type="button" aria-label="Settings" title="Settings">
          ${settingsIconSvg()}
        </button>
        ${
          online
            ? `<button class="btn btn--sm" id="btn-leave-online" data-action="mp-leave-prompt" type="button">Leave</button>`
            : `<button class="btn btn--sm" id="btn-new-game" data-action="open-landing" type="button">Menu</button>`
        }
      </div>
    </header>
  `;
}

function renderOnlineNetBanner(ui) {
  const online = ui.online;
  if (!online) return '';
  if (online.error) {
    return `
      <div class="net-banner net-banner--error" role="alert">
        <span>${escapeHtml(online.error)}</span>
        <button class="btn btn--xs" type="button" data-action="mp-dismiss-error">Dismiss</button>
      </div>
    `;
  }
  if (online.status === 'connected') return '';
  const text =
    online.status === 'offline'
      ? 'Offline — waiting for connection…'
      : online.status === 'reconnecting'
        ? 'Connection lost — reconnecting…'
        : 'Connecting to room…';
  return `
    <div class="net-banner" role="status" aria-live="polite">
      <span><span class="mp-dot mp-dot--${escapeHtml(online.status || 'connecting')}"></span> ${escapeHtml(text)}</span>
      ${
        online.status === 'reconnecting'
          ? `<button class="btn btn--xs" type="button" data-action="mp-retry">Retry</button>`
          : ''
      }
    </div>
  `;
}

function renderMobileOppBar(player, roundTotal, ui, oppIdx = 1, isActive = false) {
  const scoreClass =
    roundTotal > 0 ? 'val--pos' : roundTotal < 0 ? 'val--neg' : '';
  const seat = ui.online?.room?.seats?.[oppIdx];
  const away = Boolean(seat && seat.kind === 'human' && !seat.connected);
  const metaHtml = ui.aiThinking
    ? '<span class="thinking-dot">Thinking…</span>'
    : away
      ? '<span class="opp-bar__away">Away</span>'
      : `<span>${player.hand.length} cards</span>`;
  return `
    <div class="opp-bar ${isActive ? 'opp-bar--active' : ''}" aria-label="Opponent status">
      <span class="opp-bar__name">
        ${isActive ? '<span class="turn-dot" aria-hidden="true"></span>' : ''}
        <span>${escapeHtml(player.name)}</span>
      </span>
      <span class="opp-bar__meta">
        ${metaHtml}
        <span class="opp-bar__score ${scoreClass}">${formatSigned(roundTotal)}</span>
      </span>
    </div>
  `;
}

function renderExpeditionColumn({
  suitId,
  playerIdx,
  cards,
  score,
  isOpponent,
  selectedCard,
  isPlayPhase,
  lastBoardMove,
  flashCardId = null,
  cardTheme,
}) {
  const suit = SUITS[suitId];
  const isMatchingSelected = !isOpponent && isPlayPhase && selectedCard && selectedCard.suit === suitId;
  const canPlayHere = isMatchingSelected && canPlayToExpedition(selectedCard, cards);
  const isBlockedHere = isMatchingSelected && !canPlayHere;

  const scoreClass = !score.started
    ? 'lane-score'
    : score.total >= 0
      ? `lane-score lane-score--pos ${score.bonus > 0 ? 'lane-score--bonus' : ''}`
      : 'lane-score lane-score--neg';

  const scoreHtml = !score.started ? '·' : formatSigned(score.total);
  const multHtml =
    score.started && score.wagers > 0
      ? `<span class="lane-mult" aria-label="Multiplier ${score.multiplier}x">×${score.multiplier}</span>`
      : '';

  const classes = [
    'expedition-col',
    `suit--${suitId}`,
    isOpponent ? 'expedition-col--opponent' : 'expedition-col--player',
    canPlayHere ? 'expedition-col--playable' : '',
    isBlockedHere ? 'expedition-col--blocked' : '',
  ]
    .filter(Boolean)
    .join(' ');

  const interactiveAttrs = canPlayHere
    ? `data-action="play-expedition" data-suit="${suitId}" role="button" tabindex="0" aria-label="Play selected card to ${suit.name}"`
    : '';

  const recentCardId =
    lastBoardMove &&
    lastBoardMove.destination === 'expedition' &&
    lastBoardMove.player === playerIdx &&
    lastBoardMove.suit === suitId
      ? lastBoardMove.cardId
      : null;

  const cardArts =
    cards.length > 0 && cardTheme && cardTheme.artStyle !== 'minimal'
      ? cards.map((card) => resolveCardArt(cardTheme, card, suit))
      : null;
  const useStackedCards = Boolean(cardArts && cardArts.every(Boolean));
  const stackClass = useStackedCards ? 'lane-stack lane-stack--cards' : 'lane-stack';
  const stackStyle = useStackedCards
    ? ` style="--stack-gaps: ${Math.max(1, cards.length - 1)};"`
    : '';

  return `
    <div class="${classes}" id="${isOpponent ? 'opp' : 'player'}-exp-${suitId}" ${interactiveAttrs}>
      <div class="lane-header" title="${escapeHtml(suit.name)}">
        <span class="lane-identity">
          ${getSuitIconSvg(suitId)}
          <span class="lane-name">${suit.shortName}</span>
          ${multHtml}
        </span>
        <span class="${scoreClass}" title="${score.started ? `${score.count} cards, sum ${score.cardSum}, ×${score.multiplier}${score.bonus ? ', +20 bonus' : ''}` : 'Not started'}">${scoreHtml}</span>
      </div>

      <div class="${stackClass}"${stackStyle}>
        ${
          cards.length === 0
            ? `<div class="lane-empty">${canPlayHere ? '<span class="slot-tag slot-tag--play">Play</span>' : ''}</div>`
            : useStackedCards
              ? cards
                  .map((card, idx) =>
                    renderExpeditionCard(card, cardArts[idx], card.id === recentCardId, card.id === flashCardId)
                  )
                  .join('')
              : cards
                  .map((card) =>
                    renderExpeditionChip(card, card.id === recentCardId, card.id === flashCardId)
                  )
                  .join('')
        }
      </div>
      ${canPlayHere && cards.length > 0 ? '<span class="slot-tag slot-tag--play slot-tag--col">Play</span>' : ''}
    </div>
  `;
}

function renderExpeditionCard(card, art, isRecent, isFlashing) {
  const rankText = card.type === 'wager' ? '×' : String(card.value);
  const classes = [
    'exp-card',
    'exp-card--illustrated',
    `suit--${card.suit}`,
    card.type === 'wager' ? 'exp-card--wager' : '',
    isRecent ? 'exp-card--recent' : '',
    isFlashing ? 'card--flash' : '',
  ]
    .filter(Boolean)
    .join(' ');

  return `
    <div class="${classes}" data-key="${card.id}" ${cardInspectAttrs(card)}>
      ${renderCardArtLayer(art)}
      <span class="exp-card__badge">
        <span class="exp-card__val">${rankText}</span>
        ${getSuitIconSvg(card.suit)}
      </span>
    </div>
  `;
}

function renderExpeditionChip(card, isRecent, isFlashing) {
  const rankText = card.type === 'wager' ? '×' : String(card.value);
  return `
    <div class="exp-chip ${card.type === 'wager' ? 'exp-chip--wager' : ''} ${isRecent ? 'exp-chip--recent' : ''} ${isFlashing ? 'card--flash' : ''}" data-key="${card.id}" ${cardInspectAttrs(card)}>
      <span>${rankText}</span>
    </div>
  `;
}

function renderDiscardSlot({ suitId, suitIndex, pile, state, selectedCard, isHumanTurn, peekSuit, flashCardId, cardTheme }) {
  const suit = SUITS[suitId];
  const topCard = pile.length > 0 ? pile[pile.length - 1] : null;
  const topCardArt = topCard ? resolveCardArt(cardTheme, topCard, suit) : null;
  const isDiscardTarget = isHumanTurn && state.phase === PHASES.PLAY && selectedCard && selectedCard.suit === suitId;
  const isDrawable = isHumanTurn && state.phase === PHASES.DRAW && canDrawFromDiscard(state, suitId);
  const isLocked =
    isHumanTurn && state.phase === PHASES.DRAW && pile.length > 0 && state.justDiscardedSuit === suitId;
  const canSafelyTapToPeek = pile.length > 1 && !isDiscardTarget && !isDrawable;
  const isRecentDiscard =
    Boolean(topCard) &&
    state.lastBoardMove?.destination === 'discard' &&
    state.lastBoardMove?.suit === suitId &&
    state.lastBoardMove?.cardId === topCard.id;

  const classes = [
    'discard-slot',
    `suit--${suitId}`,
    topCard ? 'discard-slot--occupied' : '',
    isDiscardTarget ? 'discard-slot--target' : '',
    isDrawable ? 'discard-slot--drawable' : '',
    isLocked ? 'discard-slot--locked' : '',
    canSafelyTapToPeek ? 'discard-slot--peekable' : '',
  ]
    .filter(Boolean)
    .join(' ');

  let interactiveAttrs = '';
  if (isDiscardTarget) {
    interactiveAttrs = `data-action="discard-selected" data-suit="${suitId}" role="button" tabindex="0" aria-label="Discard selected card to ${suit.name}"`;
  } else if (isDrawable) {
    interactiveAttrs = `data-action="draw-discard" data-suit="${suitId}" role="button" tabindex="0" aria-label="Draw top card from ${suit.name} discard"`;
  } else if (canSafelyTapToPeek) {
    interactiveAttrs = `data-action="toggle-peek" data-suit="${suitId}" role="button" tabindex="0" aria-label="View ${pile.length} discarded ${suit.shortName} cards"`;
  }

  return `
    <div class="${classes}" id="discard-${suitId}" ${interactiveAttrs}>
      ${isDrawable ? `<kbd class="slot-key" aria-hidden="true">${suitIndex}</kbd>` : ''}
      ${
        peekSuit === suitId && pile.length > 1
          ? `<div class="discard-peek" role="dialog" aria-label="${suit.name} discard history">
              <div class="discard-peek__title">${suit.shortName} (bottom → top)</div>
              <div class="discard-peek__chips">
                ${pile
                  .map((c) => `<span class="discard-peek__chip">${c.type === 'wager' ? '×' : c.value}</span>`)
                  .join('')}
              </div>
            </div>`
          : ''
      }

      ${
        topCard
          ? `<div class="discard-card ${topCardArt ? 'discard-card--illustrated' : ''} ${topCard.type === 'wager' ? 'discard-card--wager' : ''} ${isRecentDiscard ? 'discard-card--recent' : ''} ${topCard.id === flashCardId ? 'card--flash' : ''}" data-key="${topCard.id}" ${cardInspectAttrs(topCard)}>
              ${
                pile.length > 1
                  ? `<button class="discard-count" type="button" data-action="toggle-peek" data-suit="${suitId}" aria-label="View ${pile.length} discarded ${suit.shortName} cards">${pile.length}</button>`
                  : ''
              }
              ${
                topCardArt
                  ? `${renderCardArtLayer(topCardArt)}
                     <span class="discard-card__badge">
                       <span class="discard-card__val">${topCard.type === 'wager' ? '×' : topCard.value}</span>
                       ${getSuitIconSvg(suitId)}
                     </span>`
                  : `<span class="discard-card__val">${topCard.type === 'wager' ? '×' : topCard.value}</span>
                     ${getSuitIconSvg(suitId)}`
              }
            </div>`
          : `<div class="discard-empty">
              ${getSuitIconSvg(suitId)}
            </div>`
      }

      ${isDiscardTarget ? `<span class="slot-tag">Discard</span>` : ''}
      ${isDrawable ? `<span class="slot-tag slot-tag--draw">Take</span>` : ''}
      ${isLocked ? `<span class="slot-tag slot-tag--locked">Locked</span>` : ''}
    </div>
  `;
}

function renderDeckPanel(state, isHumanTurn, cardTheme) {
  const canDraw = isHumanTurn && state.phase === PHASES.DRAW && state.deck.length > 0;
  const lowDeck = state.deck.length <= 8;
  const cardBack = resolveCardBack(cardTheme, { variant: 'square' });

  return `
    <div class="deck-panel">
      ${canDraw ? `<kbd class="slot-key" aria-hidden="true">6</kbd>` : ''}
      <button
        class="deck-card ${canDraw ? 'deck-card--active' : ''} ${cardBack ? 'deck-card--illustrated' : ''}"
        id="btn-draw-deck"
        type="button"
        data-action="draw-deck"
        ${canDraw ? '' : 'disabled'}
        aria-label="Draw from deck (${state.deck.length} left)"
      >
        ${
          cardBack
            ? `<span class="card-art" aria-hidden="true"><img class="card-art__img" src="${escapeHtml(cardBack.url)}" alt="" /></span>`
            : ''
        }
        <span class="deck-card__count ${lowDeck ? 'deck-card__count--low' : ''}" id="deck-count">${state.deck.length}</span>
        <span class="deck-card__label">${canDraw ? 'Draw' : 'Deck'}</span>
        ${canDraw ? `<span class="deck-card__key" aria-hidden="true">Space</span>` : ''}
      </button>
    </div>
  `;
}

/** The deck on phones, where the board has no room for the deck panel. */
function renderDeckPile(state, canDraw, cardTheme) {
  const count = state.deck.length;
  const cardBack = resolveCardBack(cardTheme, { variant: 'square' });

  return `
    <button
      class="deck-pile ${canDraw ? 'deck-pile--active' : ''} ${count <= 8 ? 'deck-pile--low' : ''}"
      id="btn-quick-draw"
      type="button"
      data-action="draw-deck"
      ${canDraw ? '' : 'disabled'}
      aria-label="Draw from deck (${count} left)"
    >
      <span class="deck-pile__cards" aria-hidden="true">
        ${cardBack ? `<img class="card-art__img" src="${escapeHtml(cardBack.url)}" alt="" />` : ''}
      </span>
      ${canDraw ? '<span>Draw</span>' : ''}
      <span class="deck-pile__count">${count}</span>
    </button>
  `;
}

function renderSidePanel(player, roundTotal, isOpponent, ui, playerIdx = 0, isSpectator = false, isActive = false) {
  const scoreClass =
    roundTotal > 0 ? 'val--pos' : roundTotal < 0 ? 'val--neg' : '';
  const seat = ui.online?.room?.seats?.[playerIdx];
  const away = Boolean(seat && seat.kind === 'human' && !seat.connected);
  const label = isSpectator
    ? isActive
      ? 'Acting'
      : `Player ${playerIdx + 1}`
    : isOpponent
      ? isActive
        ? 'Their turn'
        : 'Opponent'
      : isActive
        ? 'Your turn'
        : player.name.trim().toLowerCase() === 'you'
          ? 'Round'
          : 'You';

  return `
    <aside class="side-panel ${isOpponent ? 'side-panel--opponent' : 'side-panel--player'} ${isActive ? 'side-panel--active' : ''}">
      <span class="side-panel__label">
        ${isActive ? '<span class="turn-dot" aria-hidden="true"></span>' : ''}
        <span>${label}</span>
      </span>
      <span class="side-panel__name">${escapeHtml(player.name)}</span>
      <span class="side-panel__score ${scoreClass}">${formatSigned(roundTotal)}</span>

      ${
        isOpponent || isSpectator
          ? `<span class="side-panel__meta">${
              isOpponent && ui.aiThinking
                ? 'Thinking…'
                : away
                  ? 'Away'
                  : `${player.hand.length} cards`
            }</span>`
          : `<button class="btn btn--sm btn--ghost" id="btn-sort-hand" data-action="toggle-sort" type="button">
              Sort: ${ui.sortBy === 'suit' ? 'Suit' : 'Rank'} <kbd class="keycap" aria-hidden="true">S</kbd>
            </button>`
      }
    </aside>
  `;
}

function renderTurnBar(state, selectedCard, bottomPlayer, bottomRoundTotal, isHumanTurn, ui, cardTheme) {
  const activePlayer = state.players[state.activePlayer];
  const activeIsAI = activePlayer.isAI;
  const isOnline = Boolean(ui.online?.room);
  const mySeat = isOnline ? ui.online.room.mySeat : null;
  const isSpectator = isOnline && mySeat === null;
  const waitingForOnlineOpponent = isOnline && !isSpectator && !isHumanTurn;
  const activeSeat = isOnline ? ui.online.room.seats?.[state.activePlayer] : null;
  const activeAway = Boolean(activeSeat && activeSeat.kind === 'human' && !activeSeat.connected);

  const canPlaySelected =
    selectedCard && canPlayToExpedition(selectedCard, bottomPlayer.expeditions[selectedCard.suit]);
  const delta = canPlaySelected
    ? previewPlayDelta(selectedCard, bottomPlayer.expeditions[selectedCard.suit])
    : null;
  const canDraw = isHumanTurn && state.phase === PHASES.DRAW && state.deck.length > 0;
  const canUndo = isHumanTurn && canUndoPlay(state);
  const hasDrawableDiscard = canDraw && SUIT_IDS.some((s) => canDrawFromDiscard(state, s));
  const isFinished = state.phase === PHASES.ROUND_OVER || state.phase === PHASES.MATCH_OVER;

  let prompt = '';
  let shortDrawPrompt = '';
  if (isFinished) {
    prompt = state.phase === PHASES.MATCH_OVER ? 'Match complete.' : `Round ${state.round} complete.`;
  } else if (isSpectator) {
    prompt = `Watching · ${activePlayer.name}'s turn.`;
  } else if (activeIsAI) {
    prompt = isOnline ? `${activePlayer.name} thinking…` : 'AI thinking…';
  } else if (waitingForOnlineOpponent) {
    prompt = activeAway ? `${activePlayer.name} is away…` : `Waiting for ${activePlayer.name}…`;
  } else if (state.phase === PHASES.PLAY) {
    if (selectedCard) {
      const suit = SUITS[selectedCard.suit];
      const rank = selectedCard.type === 'wager' ? '×' : selectedCard.value;
      const blockedReason = selectedCard.type === 'wager' ? 'wagers go first' : 'must ascend';
      prompt = canPlaySelected
        ? `${suit.shortName} ${rank} · play to column or discard`
        : `${suit.shortName} ${rank} · discard only (${blockedReason})`;
    } else {
      prompt = state.lastAction?.text || 'Select a card to play or discard.';
    }
  } else if (state.phase === PHASES.DRAW) {
    prompt = hasDrawableDiscard ? 'Draw, or take a discard.' : 'Draw a card.';
    shortDrawPrompt = hasDrawableDiscard ? 'Draw or take' : 'Draw card';
  }

  const showLastTurn =
    !isFinished &&
    !activeIsAI &&
    !waitingForOnlineOpponent &&
    !isSpectator &&
    state.phase === PHASES.PLAY &&
    !selectedCard;
  const promptHtml =
    (showLastTurn && renderLastTurn(state)) ||
    `<span class="turn-prompt" id="turn-prompt">${escapeHtml(prompt)}</span>`;

  return `
    <div class="turn-bar" role="status" aria-live="polite">
      <div class="turn-bar__left">
        ${
          isFinished && ui.peekingBoard
            ? `<button class="btn btn--sm btn--primary" id="btn-show-summary" type="button" data-action="show-summary">Summary</button>`
            : selectedCard && isHumanTurn && state.phase === PHASES.PLAY
              ? `
                <button
                  class="btn btn--sm btn--primary suit--${selectedCard.suit}"
                  id="btn-quick-play"
                  type="button"
                  data-action="play-expedition"
                  data-suit="${selectedCard.suit}"
                  ${canPlaySelected ? '' : 'disabled'}
                  ${delta ? `aria-label="Play, column score goes from ${delta.before} to ${delta.after}"` : ''}
                >
                  Play${delta ? ` <span class="play-preview">${getSuitIconSvg(selectedCard.suit)}${delta.before} → ${delta.after}</span>` : ''}${canPlaySelected ? ` <kbd class="keycap keycap--on-primary" aria-hidden="true">P</kbd>` : ''}
                </button>
                <button
                  class="btn btn--sm"
                  id="btn-quick-discard"
                  type="button"
                  data-action="discard-selected"
                  data-suit="${selectedCard.suit}"
                >
                  Discard <kbd class="keycap" aria-hidden="true">D</kbd>
                </button>
                <span class="turn-prompt turn-prompt--desktop" id="turn-prompt">${escapeHtml(prompt)}</span>
              `
              : canUndo
                ? `
                  <button
                    class="btn btn--sm btn--undo"
                    id="btn-undo"
                    type="button"
                    data-action="undo-play"
                    aria-label="Undo play or discard before drawing"
                  >
                    Undo <kbd class="keycap" aria-hidden="true">U</kbd>
                  </button>
                  <span class="turn-prompt turn-prompt--desktop" id="turn-prompt">${escapeHtml(prompt)}</span>
                  <span class="turn-prompt turn-prompt--mobile" aria-hidden="true">${escapeHtml(shortDrawPrompt || prompt)}</span>
                `
                : promptHtml
        }
      </div>

      <div class="turn-bar__right">
        <span class="round-chip" title="Your current round score">
          <span class="round-chip__label">${escapeHtml(bottomPlayer.name === 'You' ? 'You' : bottomPlayer.name)}</span>
          <span class="round-chip__val ${bottomRoundTotal > 0 ? 'val--pos' : bottomRoundTotal < 0 ? 'val--neg' : ''}">${formatSigned(bottomRoundTotal)}</span>
        </span>
        ${isFinished ? '' : renderDeckPile(state, canDraw, cardTheme)}
        <button class="btn btn--xs sort-mobile" type="button" data-action="toggle-sort" aria-label="Sort hand by ${ui.sortBy === 'suit' ? 'rank' : 'suit'}">
          <span class="sort-mobile__icon" aria-hidden="true">⇅</span>
          <span class="sort-mobile__label">${ui.sortBy === 'suit' ? 'Suit' : 'Rank'}</span>
        </button>
      </div>
    </div>
  `;
}

function renderPlayerHand(player, state, ui, isHumanTurn, selectedCard, hideHand, cardTheme) {
  const canSelect = isHumanTurn && state.phase === PHASES.PLAY && !hideHand;
  const cardBack = resolveCardBack(cardTheme, { variant: 'square' });

  if (hideHand) {
    return `
      <section class="hand-dock" aria-label="Hidden hand">
        <div class="hand-cards" id="player-hand">
          ${player.hand
            .map(
              () => `<div class="hand-card hand-card--hidden ${cardBack ? 'hand-card--back-art' : ''}" aria-hidden="true">${
                cardBack
                  ? `<span class="card-art"><img class="card-art__img" src="${escapeHtml(cardBack.url)}" alt="" /></span>`
                  : ''
              }</div>`
            )
            .join('')}
        </div>
      </section>
    `;
  }

  return `
    <section class="hand-dock" aria-label="Your hand">
      <div class="hand-cards" id="player-hand">
        ${player.hand
          .map((card, index) => {
            const suit = SUITS[card.suit];
            const isSelected = selectedCard && selectedCard.id === card.id;
            const playableToExp = canPlayToExpedition(card, player.expeditions[card.suit]);
            const justDrawn = ui.justDrawnCardId === card.id;
            const rankText = card.type === 'wager' ? '×' : String(card.value);
            const art = resolveCardArt(cardTheme, card, suit);

            const classes = [
              'hand-card',
              `suit--${card.suit}`,
              card.type === 'wager' ? 'hand-card--wager' : '',
              art ? 'hand-card--illustrated' : '',
              isSelected ? 'hand-card--selected' : '',
              !playableToExp && canSelect ? 'hand-card--blocked' : '',
              !canSelect ? 'hand-card--disabled' : '',
              justDrawn ? 'hand-card--just-drawn' : '',
            ]
              .filter(Boolean)
              .join(' ');

            return `
              <button
                class="${classes}"
                id="hand-card-${card.id}"
                type="button"
                data-action="select-card"
                data-card-id="${card.id}"
                ${cardInspectAttrs(card)}
                ${canSelect ? '' : 'aria-disabled="true"'}
                aria-pressed="${Boolean(isSelected)}"
                aria-label="${suit.name} ${card.type === 'wager' ? 'wager' : card.value}"
              >
                ${
                  art
                    ? `${renderCardArtLayer(art)}
                       <span class="hand-card__index">
                         <span class="hand-card__rank">${rankText}</span>
                         ${getSuitIconSvg(card.suit)}
                       </span>
                       ${canSelect ? `<span class="hand-card__key" aria-hidden="true">${index + 1}</span>` : ''}`
                    : `${canSelect ? `<span class="hand-card__key" aria-hidden="true">${index + 1}</span>` : ''}
                       <span class="hand-card__rank">${rankText}</span>
                       ${getSuitIconSvg(card.suit)}
                       <span class="hand-card__suit">${suit.shortName}</span>`
                }
              </button>
            `;
          })
          .join('')}
      </div>
    </section>
  `;
}

function renderLandingMasthead(subtitle = '') {
  return `
    <header class="landing-hero">
      <div class="landing-hero__main">
        <div class="landing-brand">
          <img class="landing-crest" src="favicon.svg" alt="" width="44" height="44" />
          <div class="landing-titles">
            <h1 class="landing-title">Lost Kitties</h1>
            ${subtitle ? `<p class="landing-subtitle">${escapeHtml(subtitle)}</p>` : ''}
          </div>
        </div>
        <button
          class="btn btn--sm btn--ghost btn--icon landing-settings-btn"
          id="btn-settings"
          data-action="open-settings"
          type="button"
          aria-label="Settings"
          title="Settings"
        >
          ${settingsIconSvg()}
        </button>
      </div>
      ${renderSuitHairline()}
    </header>
  `;
}

function renderLandingFan(cardTheme) {
  return `
    <div class="landing-fan" data-card-theme="${escapeHtml(cardTheme.id)}" aria-label="${escapeHtml(cardTheme.name)} card showcase">
      ${LANDING_FAN_CARDS.map((card, i) => {
        const suit = SUITS[card.suit];
        const rankText = card.type === 'wager' ? '×' : String(card.value);
        const art = resolveCardArt(cardTheme, card, suit);
        const classes = [
          'fan-card',
          `fan-card--${i}`,
          `suit--${card.suit}`,
          card.type === 'wager' ? 'fan-card--wager' : '',
          art ? 'fan-card--illustrated' : '',
        ]
          .filter(Boolean)
          .join(' ');
        return `
          <button
            class="${classes}"
            type="button"
            data-action="inspect-card"
            data-suit="${card.suit}"
            data-card-id="${card.id}"
            ${cardInspectAttrs(card)}
            aria-label="Preview ${suit.name} ${card.type === 'wager' ? 'wager' : card.value}"
          >
            ${
              art
                ? `${renderCardArtLayer(art)}
                   <span class="fan-card__index">
                     <span class="fan-card__rank">${rankText}</span>
                     ${getSuitIconSvg(card.suit)}
                   </span>`
                : `<span class="fan-card__rank">${rankText}</span>
                   ${getSuitIconSvg(card.suit)}
                   <span class="fan-card__suit">${suit.shortName}</span>`
            }
          </button>
        `;
      }).join('')}
    </div>
  `;
}

function formatResumeMeta(state) {
  const p0 = state.players[0];
  const p1 = state.players[1];
  const roundPart = state.totalRounds > 1 ? `R${state.round}/${state.totalRounds}` : '1 round';
  if (state.round > 1 || p0.matchScore !== 0 || p1.matchScore !== 0) {
    return `${roundPart} · ${p0.name} ${p0.matchScore}–${p1.matchScore} ${p1.name}`;
  }
  const oppPart = state.mode === GAME_MODES.AI ? `vs. ${p1.name}` : `${p0.name} vs. ${p1.name}`;
  return `${roundPart} · ${state.deck.length} left · ${oppPart}`;
}

function renderLandingScreen(state, ui, cardTheme) {
  const draft = ui.setupDraft;
  const canResume = ui.hasStartedGame && !ui.online && state.phase !== PHASES.MATCH_OVER;
  const onlineAvailable = isBrowserOnline();
  const busy = Boolean(ui.mpBusy);
  const lastRoom = ui.lastOnlineRoom;
  const joinCode = ui.mpJoinCode || '';
  const canJoin = onlineAvailable && !busy && Boolean(normalizeRoomCode(joinCode));

  return `
    <main class="landing" id="landing-screen" aria-label="Lost Kitties home">
      ${renderLandingMasthead()}
      ${renderLandingFan(cardTheme)}

      ${
        canResume
          ? `
            <div class="resume-bar" id="resume-bar">
              <div class="resume-bar__info">
                <span class="resume-bar__title">Match in progress</span>
                <span class="resume-bar__meta">${escapeHtml(formatResumeMeta(state))}</span>
              </div>
              <button class="btn btn--sm btn--primary resume-bar__btn" id="btn-resume-game" type="button" data-action="resume-game">Resume</button>
            </div>
          `
          : ''
      }

      ${
        lastRoom && onlineAvailable
          ? `
            <div class="rejoin-bar rejoin-bar--top" id="rejoin-bar">
              <div class="resume-bar__info">
                <span class="resume-bar__title">Recent room <strong>${escapeHtml(lastRoom.code)}</strong></span>
                <span class="resume-bar__meta">Reclaim your seat${lastRoom.name ? ` as ${escapeHtml(lastRoom.name)}` : ''}</span>
              </div>
              <button class="btn btn--sm ${canResume ? '' : 'btn--primary'}" id="btn-rejoin-room" type="button" data-action="mp-rejoin" ${busy ? 'disabled' : ''}>Rejoin</button>
            </div>
          `
          : ''
      }

      <section class="landing-card" aria-label="Game setup">
        <div class="setup-section">
          <span class="setup-label">Mode</span>
          <div class="segmented segmented--3" role="tablist" aria-label="Game mode">
            <button
              class="seg-btn ${draft.mode === GAME_MODES.AI ? 'seg-btn--active' : ''}"
              type="button"
              role="tab"
              aria-selected="${draft.mode === GAME_MODES.AI}"
              data-action="setup-mode"
              data-value="${GAME_MODES.AI}"
              id="opt-mode-ai"
            >
              Solo vs. AI
            </button>
            <button
              class="seg-btn ${draft.mode === GAME_MODES.PASS_AND_PLAY ? 'seg-btn--active' : ''}"
              type="button"
              role="tab"
              aria-selected="${draft.mode === GAME_MODES.PASS_AND_PLAY}"
              data-action="setup-mode"
              data-value="${GAME_MODES.PASS_AND_PLAY}"
              id="opt-mode-pnp"
            >
              Pass &amp; play
            </button>
            <button
              class="seg-btn ${draft.mode === 'online' ? 'seg-btn--active' : ''}"
              type="button"
              role="tab"
              aria-selected="${draft.mode === 'online'}"
              data-action="setup-mode"
              data-value="online"
              id="opt-mode-online"
            >
              Online
            </button>
          </div>
        </div>

        ${
          draft.mode === GAME_MODES.AI
            ? `
              <div class="setup-section">
                <span class="setup-label">Difficulty</span>
                <div class="segmented segmented--3">
                  ${AI_DIFFICULTY_ORDER.map(
                    (level) => `
                      <button
                        class="seg-btn ${draft.difficulty === level ? 'seg-btn--active' : ''}"
                        type="button"
                        data-action="setup-difficulty"
                        data-value="${level}"
                        id="opt-difficulty-${level}"
                      >
                        ${AI_DIFFICULTY_LABELS[level]}
                      </button>
                    `
                  ).join('')}
                </div>
              </div>
            `
            : draft.mode === GAME_MODES.PASS_AND_PLAY
              ? `
                <div class="setup-section">
                  <span class="setup-label">Players</span>
                  <div class="name-inputs">
                    <input class="text-input" id="input-p1-name" type="text" maxlength="20" value="${escapeHtml(draft.p1Name)}" placeholder="Player 1" aria-label="Player 1 name" />
                    <input class="text-input" id="input-p2-name" type="text" maxlength="20" value="${escapeHtml(draft.p2Name)}" placeholder="Player 2" aria-label="Player 2 name" />
                  </div>
                </div>
              `
              : `
                <div class="setup-section">
                  <label class="setup-label" for="input-online-name">Your name</label>
                  <input
                    class="text-input"
                    id="input-online-name"
                    type="text"
                    maxlength="20"
                    value="${escapeHtml(draft.onlineName || '')}"
                    placeholder="Display name"
                    autocomplete="off"
                    autocapitalize="words"
                  />
                </div>
              `
        }

        ${
          draft.mode !== 'online'
            ? `
              <div class="setup-section setup-section--last">
                <span class="setup-label">Rounds</span>
                <div class="segmented">
                  <button
                    class="seg-btn ${draft.totalRounds === 3 ? 'seg-btn--active' : ''}"
                    type="button"
                    data-action="setup-rounds"
                    data-value="3"
                  >
                    3 rounds
                  </button>
                  <button
                    class="seg-btn ${draft.totalRounds === 1 ? 'seg-btn--active' : ''}"
                    type="button"
                    data-action="setup-rounds"
                    data-value="1"
                  >
                    1 round
                  </button>
                </div>
              </div>
            `
            : `
              <div class="online-panel">
                <div class="setup-section">
                  <span class="setup-label">New room rounds</span>
                  <div class="segmented">
                    <button
                      class="seg-btn ${draft.totalRounds === 3 ? 'seg-btn--active' : ''}"
                      type="button"
                      data-action="setup-rounds"
                      data-value="3"
                    >
                      3 rounds
                    </button>
                    <button
                      class="seg-btn ${draft.totalRounds === 1 ? 'seg-btn--active' : ''}"
                      type="button"
                      data-action="setup-rounds"
                      data-value="1"
                    >
                      1 round
                    </button>
                  </div>
                </div>

                <button
                  class="btn btn--primary landing-cta"
                  id="btn-create-room"
                  type="button"
                  data-action="mp-create"
                  ${busy || !onlineAvailable ? 'disabled' : ''}
                >
                  ${busy === 'create' ? 'Creating room…' : 'Create room'}
                </button>

                <div class="online-divider"><span>or join by code</span></div>

                <div class="join-row">
                  <input
                    class="text-input code-input"
                    id="input-room-code"
                    type="text"
                    maxlength="12"
                    value="${escapeHtml(joinCode)}"
                    placeholder="Room code"
                    autocomplete="off"
                    autocorrect="off"
                    autocapitalize="characters"
                    spellcheck="false"
                    enterkeyhint="go"
                    aria-label="Room code"
                    ${onlineAvailable ? '' : 'disabled'}
                  />
                  <button
                    class="btn"
                    id="btn-join-room"
                    type="button"
                    data-action="mp-join"
                    ${canJoin ? '' : 'disabled'}
                  >
                    ${busy === 'join' ? 'Joining…' : 'Join'}
                  </button>
                </div>

                ${
                  !onlineAvailable
                    ? `<p class="mp-note">Offline — Solo vs. AI and Pass &amp; play still work.</p>`
                    : ''
                }
                ${ui.mpError ? `<p class="mp-err" id="mp-error" role="alert">${escapeHtml(ui.mpError)}</p>` : ''}
              </div>
            `
        }
      </section>

      <div class="landing-foot">
        ${
          draft.mode !== 'online'
            ? `
              <button class="btn ${canResume ? 'landing-cta--secondary' : 'btn--primary'} landing-cta" id="btn-start-match" type="button" data-action="start-match">
                Start game
              </button>
            `
            : ''
        }
        <nav class="landing-links" aria-label="More options">
          <button class="landing-link" id="btn-landing-rules" type="button" data-action="open-rules">Rules</button>
          <button class="landing-link" id="link-landing-gallery" type="button" data-action="open-gallery">Card gallery</button>
        </nav>
      </div>
    </main>
  `;
}

function renderLobbyScreen(ui) {
  const online = ui.online;
  const room = online?.room;
  const code = room?.code || online?.code || '----';
  const status = online?.status || 'connecting';
  const statusLabels = {
    connecting: 'Connecting…',
    connected: 'Connected',
    reconnecting: 'Reconnecting…',
    offline: 'Offline',
    closed: 'Disconnected',
  };
  const isHost = Boolean(room?.isHost);
  const mySeat = room?.mySeat ?? null;
  const seat2 = room?.seats?.[1];
  const seat2Mode = seat2?.kind === 'bot' ? seat2.difficulty || 'medium' : 'human';
  const openHumanSeat = room?.seats?.findIndex((s) => s.kind === 'human' && !s.claimed) ?? -1;
  const spectators = Array.isArray(room?.spectators) ? room.spectators : [];

  return `
    <main class="landing lobby" id="lobby-screen" aria-label="Online room lobby">
      ${renderLandingMasthead('Online multiplayer')}

      <div class="mp-meta">
        <span class="mp-code" id="mp-room-code">Room ${escapeHtml(code)}</span>
        <button class="btn btn--sm" id="btn-copy-invite" type="button" data-action="mp-copy">
          <span class="mp-copy-labels">
            <span class="${online?.copied ? 'is-hidden' : ''}">Copy invite link</span>
            <span class="${online?.copied ? '' : 'is-hidden'}" aria-hidden="${online?.copied ? 'false' : 'true'}">Copied!</span>
          </span>
        </button>
        <span class="mp-status">
          <span class="mp-dot mp-dot--${escapeHtml(status)}"></span>
          <span>${escapeHtml(statusLabels[status] || status)}</span>
        </span>
      </div>

      ${online?.error ? `<p class="mp-err" id="mp-lobby-error" role="alert">${escapeHtml(online.error)}</p>` : ''}
      ${online?.notice ? `<p class="mp-note" id="mp-lobby-notice" role="status">${escapeHtml(online.notice)}</p>` : ''}

      ${
        !room
          ? `
            <section class="landing-card">
              <p class="mp-waiting">
                ${status === 'offline' ? 'Offline — waiting for connection…' : `Joining room ${escapeHtml(code)}…`}
              </p>
            </section>
            <div class="landing-foot">
              <button class="btn" id="btn-mp-leave" type="button" data-action="mp-leave">Leave room</button>
            </div>
          `
          : `
            <section class="landing-card">
              ${
                mySeat !== null
                  ? `
                    <div class="setup-section">
                      <label class="setup-label" for="input-lobby-name">Your name</label>
                      <input
                        class="text-input"
                        id="input-lobby-name"
                        type="text"
                        maxlength="20"
                        value="${escapeHtml(ui.lobbyNameDraft ?? room.seats[mySeat]?.name ?? '')}"
                        placeholder="Player ${mySeat + 1}"
                        autocomplete="off"
                        autocapitalize="words"
                      />
                    </div>
                  `
                  : `
                    <div class="spectator-banner">
                      <span>Room is full — you are watching.</span>
                      ${
                        openHumanSeat >= 0
                          ? `<button class="btn btn--sm btn--primary" type="button" data-action="mp-take-seat" data-value="${openHumanSeat}">Take seat</button>`
                          : ''
                      }
                    </div>
                  `
              }

              <div class="setup-section">
                <span class="setup-label">Rounds</span>
                ${
                  isHost
                    ? `
                      <div class="segmented">
                        <button
                          class="seg-btn ${room.totalRounds === 3 ? 'seg-btn--active' : ''}"
                          type="button"
                          data-action="mp-rounds"
                          data-value="3"
                        >
                          3 rounds
                        </button>
                        <button
                          class="seg-btn ${room.totalRounds === 1 ? 'seg-btn--active' : ''}"
                          type="button"
                          data-action="mp-rounds"
                          data-value="1"
                        >
                          1 round
                        </button>
                      </div>
                    `
                    : `<div class="lobby-readonly">${room.totalRounds === 1 ? '1 round' : '3 rounds'}</div>`
                }
              </div>

              <div class="setup-section setup-section--last">
                <span class="setup-label">Players</span>
                <div class="seat-list">
                  ${room.seats
                    .map((seat, idx) => {
                      const isMe = mySeat === idx;
                      const stateText =
                        seat.kind === 'bot'
                          ? 'AI'
                          : !seat.claimed
                            ? 'Waiting for player…'
                            : seat.connected
                              ? 'Online'
                              : 'Away';
                      const dotClass =
                        seat.kind === 'bot'
                          ? 'connected'
                          : !seat.claimed
                            ? 'connecting'
                            : seat.connected
                              ? 'connected'
                              : 'reconnecting';
                      return `
                        <div class="seat-row" data-seat="${idx}">
                          <div class="seat-row__main">
                            <span class="seat-row__name">${escapeHtml(seat.name)}</span>
                            <span class="seat-row__tags">
                              ${idx === 0 ? '<span class="seat-tag">Host</span>' : ''}
                              ${isMe ? '<span class="seat-tag seat-tag--you">You</span>' : ''}
                            </span>
                          </div>
                          <span class="seat-row__status">
                            <span class="mp-dot mp-dot--${dotClass}"></span>
                            <span>${escapeHtml(stateText)}</span>
                          </span>
                        </div>
                      `;
                    })
                    .join('')}
                </div>

                ${
                  isHost
                    ? `
                      <div class="lobby-seat2">
                        <span class="setup-label">Seat 2 opponent</span>
                        <div class="segmented segmented--4">
                          <button class="seg-btn seg-btn--compact ${seat2Mode === 'human' ? 'seg-btn--active' : ''}" type="button" data-action="mp-seat2" data-value="human">Human</button>
                          <button class="seg-btn seg-btn--compact ${seat2Mode === 'easy' ? 'seg-btn--active' : ''}" type="button" data-action="mp-seat2" data-value="easy">Easy AI</button>
                          <button class="seg-btn seg-btn--compact ${seat2Mode === 'medium' ? 'seg-btn--active' : ''}" type="button" data-action="mp-seat2" data-value="medium">Med AI</button>
                          <button class="seg-btn seg-btn--compact ${seat2Mode === 'hard' ? 'seg-btn--active' : ''}" type="button" data-action="mp-seat2" data-value="hard">Hard AI</button>
                        </div>
                      </div>
                    `
                    : ''
                }

                ${
                  spectators.length > 0
                    ? `<p class="mp-note">Watching: ${escapeHtml(spectators.join(', '))}</p>`
                    : ''
                }
              </div>
            </section>

            <div class="landing-foot">
              ${
                isHost
                  ? `
                    ${
                      !room.canStart
                        ? `<button class="btn btn--primary landing-cta" id="btn-mp-invite-cta" type="button" data-action="mp-share">
                             ${online?.copied ? 'Invite link copied!' : 'Share invite link'}
                           </button>`
                        : ''
                    }
                    <button
                      class="btn ${room.canStart ? 'btn--primary' : 'landing-cta--secondary'} landing-cta"
                      id="btn-mp-start"
                      type="button"
                      data-action="mp-start"
                      ${room.canStart ? '' : 'disabled'}
                    >
                      ${room.canStart ? 'Start game' : 'Waiting for player…'}
                    </button>
                  `
                  : `<p class="lobby-wait" role="status">Waiting for ${escapeHtml(room.seats[0]?.name || 'host')} to start…</p>`
              }
              <nav class="landing-links" aria-label="Lobby actions">
                <button class="landing-link" id="btn-mp-leave" type="button" data-action="mp-leave">Leave room</button>
                <button class="landing-link" type="button" data-action="open-rules">Rules</button>
                <button class="landing-link" type="button" data-action="open-gallery">Card gallery</button>
              </nav>
            </div>
          `
      }
    </main>
  `;
}

function renderGalleryScreen(ui) {
  const galleryThemeId =
    ui.galleryThemeId ||
    (ui.cardTheme && ui.cardTheme !== 'minimal' ? ui.cardTheme : DEFAULT_GALLERY_THEME_ID);
  const suitFilter = ui.gallerySuitFilter || 'all';
  const model = buildGalleryModel(galleryThemeId);
  const returnScreen = ui.galleryReturnScreen || 'landing';
  const backLabel =
    returnScreen === 'game' ? 'Game' : returnScreen === 'lobby' ? 'Lobby' : 'Menu';
  const isCurrentActiveDeck = ui.cardTheme === model.theme.id;
  const canSelectDeck = hasSelectableCardTheme(model.theme.id);

  const renderGalleryCard = (item) => {
    const isBack = item.kind === 'back';
    const isIllustrated = item.hasArt;
    const classes = [
      'gal-card',
      item.suitId ? `suit--${item.suitId}` : '',
      item.isWager ? 'gal-card--wager' : '',
      isIllustrated ? 'gal-card--illustrated' : '',
      isBack ? 'gal-card--back' : '',
    ]
      .filter(Boolean)
      .join(' ');

    const innerHtml =
      isIllustrated && item.art?.kind === 'image'
        ? `
          <span class="card-art" aria-hidden="true">
            <img class="card-art__img" src="${escapeHtml(item.art.url)}" alt="" draggable="false" style="object-position: center center;" />
          </span>
          ${isBack ? '' : '<span class="card-frame" aria-hidden="true"></span>'}
          ${
            isBack
              ? ''
              : `<span class="gal-card__index">
                   <span class="gal-card__rank">${item.rankText}</span>
                   ${getSuitIconSvg(item.suitId)}
                 </span>`
          }
        `
        : `
          <span class="gal-card__rank">${item.rankText}</span>
          ${item.suitId ? getSuitIconSvg(item.suitId) : ''}
          ${item.suit ? `<span class="gal-card__suit">${escapeHtml(item.suit.shortName)}</span>` : ''}
        `;

    return `
      <button
        class="${classes}"
        type="button"
        data-action="gallery-open-card"
        data-item-id="${escapeHtml(item.id)}"
        aria-label="${escapeHtml(item.title)}"
      >
        ${innerHtml}
      </button>
    `;
  };

  const sectionsHtml = model.groups
    .filter((group) => suitFilter === 'all' || suitFilter === group.suitId)
    .map(
      (group) => `
        <section class="gal-section suit--${group.suitId}">
          <div class="gal-section__header">
            <h2 class="gal-section__title">
              ${getSuitIconSvg(group.suitId)}
              <span>${escapeHtml(group.suit.name)}</span>
              <span class="gal-section__breed">· ${escapeHtml(group.suit.breedName)}</span>
            </h2>
          </div>
          <div class="gal-grid">
            ${group.items.map(renderGalleryCard).join('')}
          </div>
        </section>
      `
    )
    .join('');

  const cardBackHtml =
    model.cardBack && (suitFilter === 'all' || suitFilter === 'back')
      ? `
        <section class="gal-section">
          <div class="gal-section__header">
            <h2 class="gal-section__title"><span>Card back</span></h2>
          </div>
          <div class="gal-grid gal-grid--back">
            ${renderGalleryCard(model.cardBack)}
          </div>
        </section>
      `
      : '';

  const deckActionHtml = canSelectDeck
    ? isCurrentActiveDeck
      ? `<span class="gal-active-pill" id="gallery-active-deck" role="status">
           <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
             <polyline points="20 6 9 17 4 12" />
           </svg>
           <span>Active deck</span>
         </span>`
      : `<button class="btn btn--sm btn--primary" id="btn-use-deck" type="button" data-action="gallery-use-deck" data-value="${escapeHtml(model.theme.id)}">Use this deck</button>`
    : '';

  return `
    <div class="gal-page" id="gallery-screen" data-card-theme="${escapeHtml(model.theme.id)}">
      <div class="gal-sticky">
        <header class="gal-header">
          <div class="gal-header__bar">
            <button class="btn btn--sm gal-back-btn" id="gallery-back-link" type="button" data-action="close-gallery">
              <span aria-hidden="true">←</span>
              <span>${escapeHtml(backLabel)}</span>
            </button>
            <div class="gal-header__action">${deckActionHtml}</div>
          </div>
          <div class="gal-title-wrap">
            <h1 class="gal-title">Card gallery</h1>
            <p class="gal-subtitle">${escapeHtml(model.theme.name)}${model.theme.description ? ` — ${escapeHtml(model.theme.description)}` : ''}</p>
          </div>
        </header>

        <div class="gal-controls">
          <div class="gal-rail" role="group" aria-label="Card deck">
            ${model.themes
              .map(({ theme }) => {
                const isSelected = theme.id === model.theme.id;
                const isActiveDeck = theme.id === ui.cardTheme;
                return `
                  <button
                    class="gal-pill ${isSelected ? 'gal-pill--active' : ''}"
                    type="button"
                    data-action="gallery-set-theme"
                    data-value="${escapeHtml(theme.id)}"
                    aria-pressed="${isSelected}"
                  >
                    ${isActiveDeck ? '<span class="gal-pill__dot" aria-hidden="true"></span>' : ''}
                    <span>${escapeHtml(theme.shortName)}</span>
                  </button>
                `;
              })
              .join('')}
          </div>

          <div class="gal-rail" role="group" aria-label="Filter by suit">
            <button class="gal-pill ${suitFilter === 'all' ? 'gal-pill--active' : ''}" type="button" data-action="gallery-set-suit" data-value="all">All</button>
            ${model.groups
              .map(
                (g) => `
                  <button
                    class="gal-pill suit--${g.suitId} ${suitFilter === g.suitId ? 'gal-pill--active' : ''}"
                    type="button"
                    data-action="gallery-set-suit"
                    data-value="${escapeHtml(g.suitId)}"
                  >
                    ${getSuitIconSvg(g.suitId)}
                    <span>${escapeHtml(g.suit.shortName)}</span>
                  </button>
                `
              )
              .join('')}
            ${
              model.cardBack
                ? `<button class="gal-pill ${suitFilter === 'back' ? 'gal-pill--active' : ''}" type="button" data-action="gallery-set-suit" data-value="back">Back</button>`
                : ''
            }
          </div>
        </div>
      </div>

      <main class="gal-main">
        ${sectionsHtml}${cardBackHtml}
      </main>
    </div>
  `;
}

function renderConfirmLeaveModal(ui) {
  const code = ui.online?.code || '';
  return `
    <div class="modal-backdrop" id="modal-confirm-leave" role="dialog" tabindex="-1" aria-modal="true" aria-labelledby="leave-title" data-backdrop-dismiss="true">
      <div class="modal-card">
        <div class="modal-header">
          <div>
            <h2 class="modal-title" id="leave-title">Leave room ${escapeHtml(code)}?</h2>
            <p class="modal-subtitle">Your seat stays saved on this device, so you can rejoin later.</p>
          </div>
        </div>
        <div class="modal-footer">
          <button class="btn" type="button" data-action="close-modal">Stay</button>
          <button class="btn btn--primary" id="btn-confirm-leave" type="button" data-action="mp-leave">Leave room</button>
        </div>
      </div>
    </div>
  `;
}

function renderPreviewCard(card, cardTheme) {
  const suit = SUITS[card.suit];
  const rankText = card.type === 'wager' ? '×' : String(card.value);
  const art = resolveCardArt(cardTheme, card, suit);
  const classes = [
    'preview-card',
    `suit--${card.suit}`,
    card.type === 'wager' ? 'preview-card--wager' : '',
    art ? 'preview-card--illustrated' : '',
  ]
    .filter(Boolean)
    .join(' ');

  return `
    <button
      class="${classes}"
      type="button"
      data-action="inspect-card"
      data-suit="${card.suit}"
      ${cardInspectAttrs(card)}
      aria-label="Inspect ${suit.name} ${suit.breedName} ${card.type === 'wager' ? 'wager' : card.value}"
    >
      ${
        art
          ? `${renderCardArtLayer(art)}
             <span class="preview-card__index">
               <span class="preview-card__rank">${rankText}</span>
               ${getSuitIconSvg(card.suit)}
             </span>`
          : `<span class="preview-card__rank">${rankText}</span>
             ${getSuitIconSvg(card.suit)}
             <span class="preview-card__suit">${suit.shortName}</span>`
      }
    </button>
  `;
}

function renderSettingsModal(ui) {
  const themeOptions = [
    { value: 'system', label: 'System' },
    { value: 'light', label: 'Light' },
    { value: 'dark', label: 'Dark' },
  ];
  const cardThemes = getSelectableCardThemes();
  const activeCardTheme = getCardTheme(ui.cardTheme);
  const gridClass =
    cardThemes.length <= 2 || cardThemes.length === 4 ? 'theme-grid theme-grid--2' : 'theme-grid';

  return `
    <div class="modal-backdrop" id="modal-settings" role="dialog" tabindex="-1" aria-modal="true" aria-labelledby="settings-title" data-backdrop-dismiss="true">
      <div class="modal-card modal-card--settings">
        <div class="modal-header">
          <h2 class="modal-title" id="settings-title">Settings</h2>
        </div>

        <div class="setup-section">
          <div class="setup-label-row">
            <span class="setup-label">Card art</span>
            <button class="setup-inline-link" type="button" data-action="open-gallery">
              Browse gallery →
            </button>
          </div>
          <div class="${gridClass}" role="group" aria-label="Card art theme">
            ${cardThemes
              .map(
                (t) => `
                  <button
                    class="theme-chip ${activeCardTheme.id === t.id ? 'theme-chip--active' : ''}"
                    type="button"
                    data-action="set-card-theme"
                    data-value="${escapeHtml(t.id)}"
                    id="opt-card-theme-${escapeHtml(t.id)}"
                    aria-pressed="${activeCardTheme.id === t.id}"
                  >
                    ${escapeHtml(t.shortName)}
                  </button>
                `
              )
              .join('')}
          </div>

          <div class="theme-preview-box" data-card-theme="${escapeHtml(activeCardTheme.id)}">
            <div class="theme-preview-strip theme-preview-strip--5" aria-label="${escapeHtml(activeCardTheme.name)} sample cards">
              ${SETTINGS_PREVIEW_CARDS.map((card) => renderPreviewCard(card, activeCardTheme)).join('')}
            </div>
          </div>
        </div>

        <div class="setup-section">
          <span class="setup-label">Appearance</span>
          <div class="segmented segmented--3 segmented--recessed" role="group" aria-label="Appearance">
            ${themeOptions
              .map(
                (opt) => `
                  <button
                    class="seg-btn ${ui.theme === opt.value ? 'seg-btn--active' : ''}"
                    type="button"
                    data-action="set-theme"
                    data-value="${opt.value}"
                    id="opt-theme-${opt.value}"
                    aria-pressed="${ui.theme === opt.value}"
                  >
                    ${opt.label}
                  </button>
                `
              )
              .join('')}
          </div>
        </div>

        <div class="setup-section">
          <span class="setup-label">Sound</span>
          <div class="segmented segmented--recessed" role="group" aria-label="Sound">
            <button
              class="seg-btn ${ui.soundEnabled ? 'seg-btn--active' : ''}"
              type="button"
              data-action="set-sound"
              data-value="on"
              id="opt-sound-on"
              aria-pressed="${ui.soundEnabled}"
            >
              On
            </button>
            <button
              class="seg-btn ${!ui.soundEnabled ? 'seg-btn--active' : ''}"
              type="button"
              data-action="set-sound"
              data-value="off"
              id="opt-sound-off"
              aria-pressed="${!ui.soundEnabled}"
            >
              Off
            </button>
          </div>
        </div>

        <div class="modal-footer">
          <button class="btn btn--primary" type="button" data-action="close-modal">Done</button>
        </div>
      </div>
    </div>
  `;
}

function renderPassCurtain(state) {
  const activePlayer = state.players[state.activePlayer];
  const lastTurnHtml = renderLastTurn(state);
  return `
    <div class="modal-backdrop modal-backdrop--opaque" id="modal-pass" role="dialog" tabindex="-1" aria-modal="true" aria-labelledby="pass-title">
      <div class="modal-card pass-curtain">
        <h2 class="modal-title" id="pass-title">Pass to ${escapeHtml(activePlayer.name)}</h2>
        <div class="modal-subtitle pass-curtain__summary">
          ${lastTurnHtml || escapeHtml(state.lastAction ? state.lastAction.text : `Round ${state.round} ready.`)}
        </div>
        <div class="modal-footer" style="justify-content: center;">
          <button class="btn btn--primary" id="btn-reveal-hand" type="button" data-action="reveal-hand">
            Show hand
          </button>
        </div>
      </div>
    </div>
  `;
}

function renderRoundSummaryModal(state, ui = null) {
  const latest = state.roundHistory[state.roundHistory.length - 1];
  const p0 = state.players[0];
  const p1 = state.players[1];
  const isMatchOver = state.phase === PHASES.MATCH_OVER;
  const onlineRoom = ui?.online?.room || null;
  const isOnline = Boolean(onlineRoom);
  const mySeat = isOnline ? onlineRoom.mySeat : null;
  const readyVotes = isOnline ? onlineRoom.readyVotes || [] : [];
  const readyVoters = isOnline ? onlineRoom.readyVoters || [] : [];
  const iAmReady = mySeat !== null && readyVotes.includes(mySeat);

  const verbFor = (name, secondPerson, thirdPerson) =>
    name.trim().toLowerCase() === 'you' ? secondPerson : thirdPerson;

  let headline = '';
  if (isMatchOver) {
    if (p0.matchScore > p1.matchScore) headline = `${p0.name} ${verbFor(p0.name, 'win', 'wins')}`;
    else if (p1.matchScore > p0.matchScore) headline = `${p1.name} ${verbFor(p1.name, 'win', 'wins')}`;
    else headline = 'Tie match';
  } else {
    if (latest.scores[0] > latest.scores[1]) headline = `${p0.name} ${verbFor(p0.name, 'lead', 'leads')} round ${latest.round}`;
    else if (latest.scores[1] > latest.scores[0]) headline = `${p1.name} ${verbFor(p1.name, 'lead', 'leads')} round ${latest.round}`;
    else headline = `Round ${latest.round} tied`;
  }

  let footerButtons;
  if (!isOnline) {
    footerButtons = `
      <button class="btn" id="btn-peek-board" type="button" data-action="peek-board">View board</button>
      ${
        isMatchOver
          ? `<button class="btn" id="btn-summary-menu" type="button" data-action="open-landing">Menu</button>
             <button class="btn btn--primary" id="btn-play-again" type="button" data-action="rematch-local">Rematch</button>`
          : `<button class="btn btn--primary" id="btn-next-round" type="button" data-action="next-round">Round ${state.round + 1}</button>`
      }
    `;
  } else if (ui.online.missedScores) {
    footerButtons = `
      <button class="btn btn--primary" id="btn-dismiss-scores" type="button" data-action="mp-dismiss-scores">Continue</button>
    `;
  } else if (mySeat === null) {
    footerButtons = `
      <button class="btn" id="btn-peek-board" type="button" data-action="peek-board">View board</button>
      <button class="btn" id="btn-leave-online-summary" type="button" data-action="mp-leave">Leave room</button>
    `;
  } else {
    const waitingCount = readyVoters.length;
    const readySuffix = waitingCount > 1 && readyVotes.length > 0 ? ` (${readyVotes.length}/${waitingCount})` : '';
    const primaryAction = isMatchOver ? 'mp-rematch' : 'mp-next-round';
    const primaryLabel = iAmReady
      ? `Waiting…${readySuffix}`
      : isMatchOver
        ? `Rematch${readySuffix}`
        : `Round ${state.round + 1}${readySuffix}`;
    footerButtons = `
      <button class="btn" id="btn-peek-board" type="button" data-action="peek-board">View board</button>
      ${
        isMatchOver && onlineRoom.isHost
          ? `<button class="btn" id="btn-mp-lobby" type="button" data-action="mp-lobby">Lobby</button>`
          : ''
      }
      <button
        class="btn ${iAmReady ? '' : 'btn--primary'}"
        id="${isMatchOver ? 'btn-play-again' : 'btn-next-round'}"
        type="button"
        data-action="${primaryAction}"
        data-value="${iAmReady ? 'cancel' : 'ready'}"
      >
        ${escapeHtml(primaryLabel)}
      </button>
    `;
  }

  return `
    <div class="modal-backdrop" id="modal-summary" role="dialog" tabindex="-1" aria-modal="true" aria-labelledby="summary-title">
      <div class="modal-card modal-card--wide">
        <div class="modal-header">
          <div>
            <h2 class="modal-title" id="summary-title">${isMatchOver ? 'Match over' : `Round ${latest.round}`}</h2>
            <p class="modal-subtitle">${escapeHtml(headline)} · ${escapeHtml(p0.name)} ${p0.matchScore} — ${p1.matchScore} ${escapeHtml(p1.name)}</p>
          </div>
        </div>

        ${
          state.roundHistory.length > 1
            ? `<div class="round-strip">
                ${state.roundHistory
                  .map(
                    (r) =>
                      `<span class="round-strip__item">R${r.round}: ${formatSigned(r.scores[0])} / ${formatSigned(r.scores[1])}</span>`
                  )
                  .join('')}
              </div>`
            : ''
        }

        <table class="score-table">
          <thead>
            <tr>
              <th>Suit</th>
              <th class="num">${escapeHtml(p0.name)}</th>
              <th class="num">${escapeHtml(p1.name)}</th>
            </tr>
          </thead>
          <tbody>
            ${SUIT_IDS.map((suitId) => {
              const s0 = latest.breakdowns[0][suitId];
              const s1 = latest.breakdowns[1][suitId];
              const suit = SUITS[suitId];
              return `
                <tr class="suit--${suitId}">
                  <td>
                    <span class="suit-cell">
                      ${getSuitIconSvg(suitId)}
                      ${suit.name}
                    </span>
                  </td>
                  <td class="num">${formatBreakdownCell(s0)}</td>
                  <td class="num">${formatBreakdownCell(s1)}</td>
                </tr>
              `;
            }).join('')}
          </tbody>
          <tfoot>
            <tr>
              <td>Round total</td>
              <td class="num">${formatSigned(latest.scores[0])}</td>
              <td class="num">${formatSigned(latest.scores[1])}</td>
            </tr>
            ${
              state.totalRounds > 1
                ? `
                  <tr>
                    <td>Match total</td>
                    <td class="num">${p0.matchScore}</td>
                    <td class="num">${p1.matchScore}</td>
                  </tr>
                `
                : ''
            }
          </tfoot>
        </table>

        <div class="modal-footer">
          ${footerButtons}
        </div>
      </div>
    </div>
  `;
}

function formatBreakdownCell(b) {
  if (!b.started) return '<span class="muted">0</span>';
  const cls = b.total >= 0 ? 'val--pos' : 'val--neg';
  const multStr = b.multiplier > 1 ? ` ×${b.multiplier}` : '';
  const bonusStr = b.bonus > 0 ? ' +20' : '';
  return `<strong class="${cls}">${formatSigned(b.total)}</strong><span class="formula-note">(-20+${b.cardSum})${multStr}${bonusStr}</span>`;
}

function renderRulesModal() {
  return `
    <div class="modal-backdrop" id="modal-rules" role="dialog" tabindex="-1" aria-modal="true" aria-labelledby="rules-title" data-backdrop-dismiss="true">
      <div class="modal-card">
        <div class="modal-header">
          <h2 class="modal-title" id="rules-title">Rules</h2>
        </div>

        <div class="rules-list">
          <p><strong>Deck:</strong> 5 suits (Amber, Slate, Crimson, Emerald, Cobalt). Each has 3 wager cards (<strong>×</strong>) and numbers <strong>2–10</strong> (60 cards).</p>
          <p><strong>Turn:</strong></p>
          <ul>
            <li>Play one card to your matching column in <strong>strictly ascending order</strong> (wagers before numbers), or discard it to the center.</li>
            <li>Draw one card from the deck or any discard pile (except the one you just discarded to). You can undo your play or discard before drawing.</li>
          </ul>
          <p><strong>Scoring:</strong></p>
          <ul>
            <li>Unstarted suit: <strong>0</strong>. Started suit: <strong>-20</strong> + sum of numbers.</li>
            <li>1 / 2 / 3 wagers multiply subtotal by <strong>×2 / ×3 / ×4</strong>.</li>
            <li>8+ cards in a suit (wagers count): <strong>+20</strong> after multiplication.</li>
          </ul>
          <p class="rules-example">Example: <strong>×, 4, 7</strong> → (-20 + 11) × 2 = <strong>-18</strong>.</p>
          <p class="muted">
            Round ends when the last deck card is drawn. Hold any card on the board to view full artwork.
            <span class="desktop-only-hint"> Press <button class="rules-kbd-btn" type="button" data-action="open-shortcuts"><kbd class="kbd kbd--inline">?</kbd></button> for keyboard shortcuts.</span>
          </p>
        </div>

        <div class="modal-footer">
          <button class="btn btn--primary" type="button" data-action="close-modal">Done</button>
        </div>
      </div>
    </div>
  `;
}

function renderShortcutsModal() {
  return `
    <div class="modal-backdrop" id="modal-shortcuts" role="dialog" tabindex="-1" aria-modal="true" aria-labelledby="shortcuts-title" data-backdrop-dismiss="true">
      <div class="modal-card modal-card--shortcuts">
        <div class="modal-header">
          <div>
            <h2 class="modal-title" id="shortcuts-title">Keyboard shortcuts</h2>
            <p class="modal-subtitle">Press <kbd class="kbd kbd--inline">?</kbd> or <kbd class="kbd kbd--inline">Esc</kbd> to close</p>
          </div>
        </div>

        <div class="shortcut-groups">
          <div class="shortcut-group">
            <span class="setup-label">Play phase</span>
            <dl class="shortcut-list">
              <div class="shortcut-row">
                <dt>Select card in hand</dt>
                <dd><kbd class="kbd">1</kbd><span class="shortcut-sep">–</span><kbd class="kbd">8</kbd></dd>
              </div>
              <div class="shortcut-row">
                <dt>Move selection</dt>
                <dd><kbd class="kbd">←</kbd><kbd class="kbd">→</kbd></dd>
              </div>
              <div class="shortcut-row">
                <dt>Play to column</dt>
                <dd><kbd class="kbd">P</kbd></dd>
              </div>
              <div class="shortcut-row">
                <dt>Discard selected</dt>
                <dd><kbd class="kbd">D</kbd></dd>
              </div>
              <div class="shortcut-row">
                <dt>Clear selection</dt>
                <dd><kbd class="kbd">Esc</kbd></dd>
              </div>
            </dl>
          </div>

          <div class="shortcut-group">
            <span class="setup-label">Draw phase</span>
            <dl class="shortcut-list">
              <div class="shortcut-row">
                <dt>Take from discard pile</dt>
                <dd><kbd class="kbd">1</kbd><span class="shortcut-sep">–</span><kbd class="kbd">5</kbd></dd>
              </div>
              <div class="shortcut-row">
                <dt>Draw from deck</dt>
                <dd><kbd class="kbd">Space</kbd><span class="shortcut-sep">or</span><kbd class="kbd">6</kbd></dd>
              </div>
              <div class="shortcut-row">
                <dt>Undo play or discard</dt>
                <dd><kbd class="kbd">U</kbd><span class="shortcut-sep">or</span><kbd class="kbd">Z</kbd></dd>
              </div>
            </dl>
          </div>

          <div class="shortcut-group">
            <span class="setup-label">General</span>
            <dl class="shortcut-list">
              <div class="shortcut-row">
                <dt>Toggle hand sort</dt>
                <dd><kbd class="kbd">S</kbd></dd>
              </div>
              <div class="shortcut-row">
                <dt>Keyboard shortcuts</dt>
                <dd><kbd class="kbd">?</kbd></dd>
              </div>
              <div class="shortcut-row">
                <dt>Close dialog or preview</dt>
                <dd><kbd class="kbd">Esc</kbd></dd>
              </div>
            </dl>
          </div>
        </div>

        <div class="modal-footer">
          <button class="btn btn--primary" type="button" data-action="close-modal">Done</button>
        </div>
      </div>
    </div>
  `;
}

export function renderCardLightbox(card, cardTheme, opts = {}) {
  const { rawArt = false, navIndex = null, navTotal = null } = opts;
  const isBack = Boolean(card?.isBack);
  const hasNav = Number.isInteger(navIndex) && Number.isInteger(navTotal) && navTotal > 1;

  if (isBack) {
    const backArt = resolveCardBack(cardTheme, { variant: 'portrait' });
    if (!backArt) return '';
    return `
      <div
        class="card-lightbox"
        id="card-lightbox"
        role="dialog"
        tabindex="-1"
        aria-modal="true"
        aria-label="${escapeHtml(cardTheme.name)} card back"
        data-card-theme="${escapeHtml(cardTheme.id)}"
        data-action="close-card-lightbox"
      >
        <div class="card-lightbox__topbar">
          ${hasNav ? `<span class="card-lightbox__counter">${navIndex + 1} / ${navTotal}</span>` : '<span></span>'}
          <div class="card-lightbox__actions">
            <button
              class="card-lightbox__close"
              id="btn-close-card-lightbox"
              type="button"
              data-action="close-card-lightbox"
              aria-label="Close card preview"
            >
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <line x1="18" y1="6" x2="6" y2="18" />
                <line x1="6" y1="6" x2="18" y2="18" />
              </svg>
            </button>
          </div>
        </div>
        ${hasNav ? '<button class="card-lightbox__nav card-lightbox__nav--prev" type="button" data-action="lightbox-prev" aria-label="Previous card">‹</button><button class="card-lightbox__nav card-lightbox__nav--next" type="button" data-action="lightbox-next" aria-label="Next card">›</button>' : ''}
        <div class="card-lightbox__stage">
          <div class="card-lightbox__card card-lightbox__card--illustrated card-lightbox__card--back">
            <span class="card-art" aria-hidden="true">
              <img class="card-art__img" src="${escapeHtml(backArt.url)}" alt="" draggable="false" style="object-position: center center;" />
            </span>
          </div>
          <div class="card-lightbox__caption">${escapeHtml(cardTheme.name)} · Card back</div>
        </div>
      </div>
    `;
  }

  const suit = card ? SUITS[card.suit] : null;
  if (!suit) return '';

  const isWager = card.type === 'wager';
  const rankText = isWager ? '×' : String(card.value);
  const rankLabel = isWager ? 'Wager' : String(card.value);
  const art = resolveCardArt(cardTheme, card, suit);
  const showRaw = Boolean(rawArt && art);
  const classes = [
    'card-lightbox__card',
    `suit--${card.suit}`,
    isWager ? 'card-lightbox__card--wager' : '',
    art ? 'card-lightbox__card--illustrated' : '',
    showRaw ? 'card-lightbox__card--raw' : '',
  ]
    .filter(Boolean)
    .join(' ');

  const titleLabel = `${suit.name} ${rankLabel}`;
  const caption = art ? `${titleLabel} · ${suit.breedName}` : titleLabel;

  return `
    <div
      class="card-lightbox"
      id="card-lightbox"
      role="dialog"
      tabindex="-1"
      aria-modal="true"
      aria-label="${escapeHtml(titleLabel)} card art"
      data-card-theme="${escapeHtml(cardTheme.id)}"
      data-action="close-card-lightbox"
    >
      <div class="card-lightbox__topbar">
        ${hasNav ? `<span class="card-lightbox__counter">${navIndex + 1} / ${navTotal}</span>` : '<span></span>'}
        <div class="card-lightbox__actions">
          ${
            art
              ? `<button class="card-lightbox__pill ${!showRaw ? 'card-lightbox__pill--active' : ''}" type="button" data-action="set-lightbox-raw" data-value="0">Card</button>
                 <button class="card-lightbox__pill ${showRaw ? 'card-lightbox__pill--active' : ''}" type="button" data-action="set-lightbox-raw" data-value="1">Art only</button>`
              : ''
          }
          <button
            class="card-lightbox__close"
            id="btn-close-card-lightbox"
            type="button"
            data-action="close-card-lightbox"
            aria-label="Close card preview"
          >
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <line x1="18" y1="6" x2="6" y2="18" />
              <line x1="6" y1="6" x2="18" y2="18" />
            </svg>
          </button>
        </div>
      </div>

      ${hasNav ? '<button class="card-lightbox__nav card-lightbox__nav--prev" type="button" data-action="lightbox-prev" aria-label="Previous card">‹</button><button class="card-lightbox__nav card-lightbox__nav--next" type="button" data-action="lightbox-next" aria-label="Next card">›</button>' : ''}

      <div class="card-lightbox__stage">
        <div class="${classes}">
          ${
            art
              ? showRaw
                ? `<span class="card-art" aria-hidden="true">
                     <img class="card-art__img" src="${escapeHtml(art.url)}" alt="" draggable="false" style="object-position: center center;" />
                   </span>`
                : `${renderCardArtLayer(art, { fullFrame: true })}
                   <span class="card-lightbox__index">
                     <span class="card-lightbox__rank">${rankText}</span>
                     ${getSuitIconSvg(card.suit)}
                   </span>`
              : `<span class="card-lightbox__rank">${rankText}</span>
                 ${getSuitIconSvg(card.suit)}
                 <span class="card-lightbox__suit">${suit.name}</span>`
          }
        </div>
        <div class="card-lightbox__caption">${escapeHtml(caption)}</div>
      </div>
    </div>
  `;
}
