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
  scorePlayerExpeditions,
  previewPlayDelta,
} from '../game/engine.js';
import { getSuitIconSvg } from '../art/suitIcons.js';
import {
  getSelectableCardThemes,
  getCardTheme,
  resolveCardArt,
  resolveCardBack,
} from '../themes/index.js';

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
export function getPerspective(state) {
  const bottomIdx = state.mode === GAME_MODES.PASS_AND_PLAY ? state.activePlayer : 0;
  const topIdx = 1 - bottomIdx;
  return { bottomIdx, topIdx };
}

/**
 * Render the minimal Lost Kitties app shell.
 */
export function renderApp(state, ui) {
  const { bottomIdx, topIdx } = getPerspective(state);
  const bottomPlayer = state.players[bottomIdx];
  const topPlayer = state.players[topIdx];
  const cardTheme = getCardTheme(ui.cardTheme);
  // The other player's latest card flashes so their move is easy to spot.
  const flashCardId =
    !state.awaitingPass && state.lastBoardMove?.player === topIdx
      ? state.lastBoardMove.cardId
      : null;

  const bottomRoundScore = scorePlayerExpeditions(bottomPlayer.expeditions);
  const topRoundScore = scorePlayerExpeditions(topPlayer.expeditions);

  const isHumanTurn =
    !state.players[state.activePlayer].isAI &&
    !state.awaitingPass &&
    (state.phase === PHASES.PLAY || state.phase === PHASES.DRAW);

  const selectedCard =
    isHumanTurn && state.phase === PHASES.PLAY && ui.selectedCardId
      ? bottomPlayer.hand.find((c) => c.id === ui.selectedCardId) || null
      : null;

  const hideHand = Boolean(state.awaitingPass || !ui.hasStartedGame);
  const showSummary =
    (state.phase === PHASES.ROUND_OVER || state.phase === PHASES.MATCH_OVER) &&
    !ui.modal &&
    !ui.peekingBoard;
  const showPassCurtain = state.awaitingPass && !ui.modal;
  const hasOverlay = Boolean(ui.modal || showPassCurtain || showSummary || ui.inspectedCard);

  return `
    <div class="app-shell" ${hasOverlay ? 'inert' : ''}>
      ${renderTopHud(state, ui)}

      <main class="board" aria-label="Game board">
        ${renderMobileOppBar(topPlayer, topRoundScore.total, ui)}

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
          ${renderSidePanel(topPlayer, topRoundScore.total, true, ui)}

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
          ${renderSidePanel(bottomPlayer, bottomRoundScore.total, false, ui)}
        </section>

        ${renderTurnBar(state, selectedCard, bottomPlayer, bottomRoundScore.total, isHumanTurn, ui, cardTheme)}
        ${renderPlayerHand(bottomPlayer, state, ui, isHumanTurn, selectedCard, hideHand, cardTheme)}
      </main>
    </div>

    <div class="dialog-layer" ${ui.inspectedCard ? 'inert' : ''}>
      ${ui.modal === 'setup' ? renderSetupModal(ui, state) : ''}
      ${ui.modal === 'settings' ? renderSettingsModal(ui) : ''}
      ${ui.modal === 'rules' ? renderRulesModal() : ''}
      ${ui.modal === 'shortcuts' ? renderShortcutsModal() : ''}
      ${showPassCurtain ? renderPassCurtain(state) : ''}
      ${showSummary ? renderRoundSummaryModal(state) : ''}
    </div>
    ${ui.inspectedCard ? renderCardLightbox(ui.inspectedCard, cardTheme) : ''}
  `;
}

function renderTopHud(state, ui) {
  const p0 = state.players[0];
  const p1 = state.players[1];
  const roundLabel = state.totalRounds > 1 ? `R${state.round}/${state.totalRounds}` : '1R';
  const isFinished = state.phase === PHASES.ROUND_OVER || state.phase === PHASES.MATCH_OVER;
  const scoreboardClass =
    state.totalRounds === 1 ? 'scoreboard scoreboard--single-round' : 'scoreboard';

  return `
    <header class="top-hud">
      <div class="hud-left">
        <span class="brand-title">Lost Kitties</span>
        <span class="round-badge" id="round-indicator">${roundLabel}</span>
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
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <circle cx="12" cy="12" r="3" />
            <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1Z" />
          </svg>
        </button>
        <button class="btn btn--sm" id="btn-new-game" data-action="open-setup" type="button">New</button>
      </div>
    </header>
  `;
}

function renderMobileOppBar(player, roundTotal, ui) {
  const scoreClass =
    roundTotal > 0 ? 'val--pos' : roundTotal < 0 ? 'val--neg' : '';
  return `
    <div class="opp-bar" aria-label="Opponent status">
      <span class="opp-bar__name">${escapeHtml(player.name)}</span>
      <span class="opp-bar__meta">
        ${ui.aiThinking ? '<span class="thinking-dot">Thinking…</span>' : `<span>${player.hand.length} cards</span>`}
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
            ? `<div class="lane-empty">${canPlayHere ? 'Play' : ''}</div>`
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
  ]
    .filter(Boolean)
    .join(' ');

  let interactiveAttrs = '';
  if (isDiscardTarget) {
    interactiveAttrs = `data-action="discard-selected" data-suit="${suitId}" role="button" tabindex="0" aria-label="Discard selected card to ${suit.name}"`;
  } else if (isDrawable) {
    interactiveAttrs = `data-action="draw-discard" data-suit="${suitId}" role="button" tabindex="0" aria-label="Draw top card from ${suit.name} discard"`;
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

function renderSidePanel(player, roundTotal, isOpponent, ui) {
  const scoreClass =
    roundTotal > 0 ? 'val--pos' : roundTotal < 0 ? 'val--neg' : '';

  return `
    <aside class="side-panel ${isOpponent ? 'side-panel--opponent' : 'side-panel--player'}">
      <span class="side-panel__label">${isOpponent ? 'Opponent' : 'You'}</span>
      <span class="side-panel__name">${escapeHtml(player.name)}</span>
      <span class="side-panel__score ${scoreClass}">${formatSigned(roundTotal)}</span>

      ${
        isOpponent
          ? `<span class="side-panel__meta">${ui.aiThinking ? 'Thinking…' : `${player.hand.length} cards`}</span>`
          : `<button class="btn btn--sm btn--ghost" id="btn-sort-hand" data-action="toggle-sort" type="button">
              Sort: ${ui.sortBy === 'suit' ? 'Suit' : 'Rank'} <kbd class="keycap" aria-hidden="true">S</kbd>
            </button>`
      }
    </aside>
  `;
}

function renderTurnBar(state, selectedCard, bottomPlayer, bottomRoundTotal, isHumanTurn, ui, cardTheme) {
  const activeIsAI = state.players[state.activePlayer].isAI;
  const canPlaySelected =
    selectedCard && canPlayToExpedition(selectedCard, bottomPlayer.expeditions[selectedCard.suit]);
  const delta = canPlaySelected
    ? previewPlayDelta(selectedCard, bottomPlayer.expeditions[selectedCard.suit])
    : null;
  const canDraw = isHumanTurn && state.phase === PHASES.DRAW && state.deck.length > 0;
  const hasDrawableDiscard = canDraw && SUIT_IDS.some((s) => canDrawFromDiscard(state, s));
  const isFinished = state.phase === PHASES.ROUND_OVER || state.phase === PHASES.MATCH_OVER;

  let prompt = '';
  if (isFinished) {
    prompt = state.phase === PHASES.MATCH_OVER ? 'Match complete.' : `Round ${state.round} complete.`;
  } else if (activeIsAI) {
    prompt = 'AI thinking…';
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
  }

  const showLastTurn =
    !isFinished && !activeIsAI && state.phase === PHASES.PLAY && !selectedCard;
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
                  class="btn btn--sm btn--primary"
                  id="btn-quick-play"
                  type="button"
                  data-action="play-expedition"
                  data-suit="${selectedCard.suit}"
                  ${canPlaySelected ? '' : 'disabled'}
                  ${delta ? `aria-label="Play, column score goes from ${delta.before} to ${delta.after}"` : ''}
                >
                  Play${delta ? ` <span class="play-preview">${delta.before} → ${delta.after}</span>` : ''}${canPlaySelected ? ` <kbd class="keycap keycap--on-primary" aria-hidden="true">P</kbd>` : ''}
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

function renderSetupModal(ui, state) {
  const draft = ui.setupDraft;
  const dismissible = ui.hasStartedGame;

  return `
    <div class="modal-backdrop" id="modal-setup" role="dialog" tabindex="-1" aria-modal="true" aria-labelledby="setup-title" ${dismissible ? 'data-backdrop-dismiss="true"' : ''}>
      <div class="modal-card">
        <div class="modal-header">
          <h2 class="modal-title" id="setup-title">New game</h2>
        </div>

        <div class="setup-section">
          <span class="setup-label">Mode</span>
          <div class="segmented">
            <button
              class="seg-btn ${draft.mode === GAME_MODES.AI ? 'seg-btn--active' : ''}"
              type="button"
              data-action="setup-mode"
              data-value="${GAME_MODES.AI}"
              id="opt-mode-ai"
            >
              Solo vs. AI
            </button>
            <button
              class="seg-btn ${draft.mode === GAME_MODES.PASS_AND_PLAY ? 'seg-btn--active' : ''}"
              type="button"
              data-action="setup-mode"
              data-value="${GAME_MODES.PASS_AND_PLAY}"
              id="opt-mode-pnp"
            >
              Pass &amp; play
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
            : `
              <div class="setup-section">
                <span class="setup-label">Players</span>
                <div class="name-inputs">
                  <input class="text-input" id="input-p1-name" type="text" maxlength="20" value="${escapeHtml(draft.p1Name)}" placeholder="Player 1" aria-label="Player 1 name" />
                  <input class="text-input" id="input-p2-name" type="text" maxlength="20" value="${escapeHtml(draft.p2Name)}" placeholder="Player 2" aria-label="Player 2 name" />
                </div>
              </div>
            `
        }

        <div class="setup-section">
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

        <div class="modal-footer">
          ${
            dismissible
              ? `<button class="btn" type="button" data-action="close-modal">${state.phase === PHASES.MATCH_OVER ? 'Cancel' : 'Resume'}</button>`
              : ''
          }
          <button class="btn btn--primary" id="btn-start-match" type="button" data-action="start-match">
            Start
          </button>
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
    <div class="${classes}" ${cardInspectAttrs(card)} aria-label="${suit.name} ${suit.breedName} ${card.type === 'wager' ? 'wager' : card.value} preview">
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
    </div>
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
          <span class="setup-label">Card art</span>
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
            <div class="theme-preview-strip" aria-label="${escapeHtml(activeCardTheme.name)} sample cards">
              ${activeCardTheme.previewCards
                .map((card) => renderPreviewCard(card, activeCardTheme))
                .join('')}
            </div>
          </div>
        </div>

        <div class="setup-section">
          <span class="setup-label">Appearance</span>
          <div class="segmented segmented--3" role="group" aria-label="Appearance">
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
          <div class="segmented" role="group" aria-label="Sound">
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
  return `
    <div class="modal-backdrop modal-backdrop--opaque" id="modal-pass" role="dialog" tabindex="-1" aria-modal="true" aria-labelledby="pass-title">
      <div class="modal-card pass-curtain">
        <h2 class="modal-title" id="pass-title">Pass to ${escapeHtml(activePlayer.name)}</h2>
        <p class="modal-subtitle">
          ${state.lastAction ? escapeHtml(state.lastAction.text) : `Round ${state.round} ready.`}
        </p>
        <div class="modal-footer" style="justify-content: center;">
          <button class="btn btn--primary" id="btn-reveal-hand" type="button" data-action="reveal-hand">
            Show hand
          </button>
        </div>
      </div>
    </div>
  `;
}

function renderRoundSummaryModal(state) {
  const latest = state.roundHistory[state.roundHistory.length - 1];
  const p0 = state.players[0];
  const p1 = state.players[1];
  const isMatchOver = state.phase === PHASES.MATCH_OVER;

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
          <button class="btn" id="btn-peek-board" type="button" data-action="peek-board">View board</button>
          ${
            isMatchOver
              ? `<button class="btn btn--primary" id="btn-play-again" type="button" data-action="open-setup">New game</button>`
              : `<button class="btn btn--primary" id="btn-next-round" type="button" data-action="next-round">Round ${state.round + 1}</button>`
          }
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
            <li>Draw one card from the deck or any discard pile (except the one you just discarded to).</li>
          </ul>
          <p><strong>Scoring:</strong></p>
          <ul>
            <li>Unstarted suit: <strong>0</strong>. Started suit: <strong>-20</strong> + sum of numbers.</li>
            <li>1 / 2 / 3 wagers multiply subtotal by <strong>×2 / ×3 / ×4</strong>.</li>
            <li>8+ cards in a suit (wagers count): <strong>+20</strong> after multiplication.</li>
          </ul>
          <p class="muted">Round ends when the last deck card is drawn. Press <kbd class="kbd kbd--inline">?</kbd> for keyboard shortcuts.</p>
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

export function renderCardLightbox(card, cardTheme) {
  const suit = card ? SUITS[card.suit] : null;
  if (!suit) return '';

  const isWager = card.type === 'wager';
  const rankText = isWager ? '×' : String(card.value);
  const rankLabel = isWager ? 'Wager' : String(card.value);
  const art = resolveCardArt(cardTheme, card, suit);
  const classes = [
    'card-lightbox__card',
    `suit--${card.suit}`,
    isWager ? 'card-lightbox__card--wager' : '',
    art ? 'card-lightbox__card--illustrated' : '',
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
      data-action="close-card-lightbox"
    >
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

      <div class="card-lightbox__stage">
        <div class="${classes}">
          ${
            art
              ? `${renderCardArtLayer(art, { fullFrame: true })}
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
