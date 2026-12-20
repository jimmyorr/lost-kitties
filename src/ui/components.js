import {
  SUIT_IDS,
  SUITS,
  PHASES,
  GAME_MODES,
  AI_DIFFICULTIES,
} from '../game/constants.js';
import {
  canPlayToExpedition,
  canDrawFromDiscard,
  scoreExpedition,
  scorePlayerExpeditions,
  previewPlayDelta,
} from '../game/engine.js';
import {
  getSuitIconSvg,
  getCardIllustrationSvg,
  getCardBackSvg,
  getBrandCatSvg,
} from '../art/catArt.js';

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function formatSigned(n) {
  if (n > 0) return `+${n}`;
  return String(n);
}

/**
 * Determine which player sits at the bottom ("viewer") vs top ("opponent").
 * In Solo vs AI, Player 0 (human) is always at the bottom.
 * In Pass-and-Play, the currently active player is at the bottom!
 */
export function getPerspective(state) {
  const bottomIdx = state.mode === GAME_MODES.PASS_AND_PLAY ? state.activePlayer : 0;
  const topIdx = 1 - bottomIdx;
  return { bottomIdx, topIdx };
}

/**
 * Render the entire Lost Kitties app shell.
 */
export function renderApp(state, ui) {
  const { bottomIdx, topIdx } = getPerspective(state);
  const bottomPlayer = state.players[bottomIdx];
  const topPlayer = state.players[topIdx];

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

  return `
    <div class="app-shell">
      ${renderTopHud(state, ui)}

      <main class="tabletop" aria-label="Lost Kitties game board">
        <section class="board-grid" aria-label="Expeditions and discard piles">
          <!-- Row 1: Opponent's 5 expedition columns + Opponent panel -->
          ${SUIT_IDS.map((suitId) =>
            renderExpeditionColumn({
              suitId,
              cards: topPlayer.expeditions[suitId],
              score: topRoundScore.bySuit[suitId],
              isOpponent: true,
              selectedCard: null,
              isPlayPhase: false,
            })
          ).join('')}
          ${renderSidePanel(topPlayer, topRoundScore.total, true, state, ui)}

          <!-- Row 2: 5 Center Discard Piles + Draw Deck -->
          ${SUIT_IDS.map((suitId) =>
            renderDiscardSlot({
              suitId,
              pile: state.discards[suitId],
              state,
              selectedCard,
              isHumanTurn,
              peekSuit: ui.peekSuit,
            })
          ).join('')}
          ${renderDeckPanel(state, isHumanTurn)}

          <!-- Row 3: Active Player's 5 expedition columns + Player panel -->
          ${SUIT_IDS.map((suitId) =>
            renderExpeditionColumn({
              suitId,
              cards: bottomPlayer.expeditions[suitId],
              score: bottomRoundScore.bySuit[suitId],
              isOpponent: false,
              selectedCard,
              isPlayPhase: isHumanTurn && state.phase === PHASES.PLAY,
            })
          ).join('')}
          ${renderSidePanel(bottomPlayer, bottomRoundScore.total, false, state, ui)}
        </section>

        ${renderTurnBar(state, selectedCard, bottomPlayer, isHumanTurn)}
        ${renderPlayerHand(bottomPlayer, state, ui, isHumanTurn, selectedCard)}
      </main>
    </div>

    ${ui.modal === 'setup' ? renderSetupModal(ui, state) : ''}
    ${ui.modal === 'rules' ? renderRulesModal() : ''}
    ${state.awaitingPass && !ui.modal ? renderPassCurtain(state) : ''}
    ${(state.phase === PHASES.ROUND_OVER || state.phase === PHASES.MATCH_OVER) && !ui.modal ? renderRoundSummaryModal(state) : ''}
  `;
}

function renderTopHud(state, ui) {
  const p0 = state.players[0];
  const p1 = state.players[1];
  const roundLabel =
    state.totalRounds > 1 ? `Round ${state.round} of ${state.totalRounds}` : 'Single round';

  return `
    <header class="top-hud">
      <div class="brand-group">
        ${getBrandCatSvg()}
        <div>
          <h1 class="brand-title">Lost Kitties</h1>
          <div class="brand-subtitle">Cat-breed expedition card game</div>
        </div>
      </div>

      <div class="hud-center">
        <span class="round-badge" id="round-indicator">${roundLabel}</span>
        <div class="scoreboard-pill" aria-label="Match scoreboard">
          <span class="score-entry ${state.activePlayer === 0 ? 'score-entry--active' : ''}">
            <span class="score-name">${escapeHtml(p0.name)}</span>
            <span class="score-num" id="score-p0">${p0.matchScore}</span>
          </span>
          <span class="score-divider">·</span>
          <span class="score-entry ${state.activePlayer === 1 ? 'score-entry--active' : ''}">
            <span class="score-name">${escapeHtml(p1.name)}</span>
            <span class="score-num" id="score-p1">${p1.matchScore}</span>
          </span>
        </div>
      </div>

      <div class="hud-actions">
        <button class="btn btn--sm" id="btn-rules" data-action="open-rules" type="button">How to play</button>
        <button class="btn btn--sm" id="btn-sound" data-action="toggle-sound" type="button" aria-pressed="${ui.soundEnabled}">
          ${ui.soundEnabled ? 'Sound on' : 'Sound off'}
        </button>
        <button class="btn btn--sm btn--primary" id="btn-new-game" data-action="open-setup" type="button">New game</button>
      </div>
    </header>
  `;
}

function renderExpeditionColumn({ suitId, cards, score, isOpponent, selectedCard, isPlayPhase }) {
  const suit = SUITS[suitId];
  const isMatchingSelected = !isOpponent && isPlayPhase && selectedCard && selectedCard.suit === suitId;
  const canPlayHere = isMatchingSelected && canPlayToExpedition(selectedCard, cards);
  const isBlockedHere = isMatchingSelected && !canPlayHere;

  const deltaPreview = canPlayHere ? previewPlayDelta(selectedCard, cards) : null;

  const scoreClass = !score.started
    ? 'lane-score'
    : score.total >= 0
      ? `lane-score lane-score--pos ${score.bonus > 0 ? 'lane-score--bonus' : ''}`
      : 'lane-score lane-score--neg';

  const scoreText = !score.started
    ? '0'
    : `${formatSigned(score.total)}${score.wagers > 0 ? ` · ×${score.multiplier}` : ''}${score.bonus > 0 ? ' ★' : ''}`;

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
    ? `data-action="play-expedition" data-suit="${suitId}" role="button" tabindex="0" aria-label="Play selected card to ${suit.name} expedition"`
    : '';

  return `
    <div class="${classes}" id="${isOpponent ? 'opp' : 'player'}-exp-${suitId}" ${interactiveAttrs}>
      <div class="lane-header">
        <div class="lane-identity" title="${escapeHtml(suit.name)}: ${escapeHtml(suit.tagline)}">
          ${getSuitIconSvg(suitId)}
          <span class="lane-name">${suit.shortName}</span>
        </div>
        <span class="${scoreClass}" title="${score.started ? `${score.count} cards, sum ${score.cardSum}, ×${score.multiplier}${score.bonus ? ', +20 bonus' : ''}` : 'Not started'}">${scoreText}</span>
      </div>

      <div class="lane-stack">
        ${
          cards.length === 0
            ? `<div class="lane-empty">
                ${getSuitIconSvg(suitId)}
                <span>${isOpponent ? 'No expedition' : 'Start (-20)'}</span>
              </div>`
            : cards
                .map((card, idx) => renderExpeditionCardStrip(card, idx === cards.length - 1, isOpponent))
                .join('')
        }

        ${
          canPlayHere
            ? `<div class="lane-action-hint">Play here (${formatSigned(deltaPreview.delta)})</div>`
            : ''
        }
        ${
          isBlockedHere
            ? `<div class="lane-blocked-hint">${selectedCard.type === 'wager' ? 'Treats go first' : 'Must be higher'}</div>`
            : ''
        }
      </div>
    </div>
  `;
}

function renderExpeditionCardStrip(card, isTop, isOpponent) {
  const rankText = card.type === 'wager' ? '× Treat' : String(card.value);
  const showMiniArt = isTop && !isOpponent;

  return `
    <div class="exp-card-strip ${card.type === 'wager' ? 'exp-card-strip--wager' : ''} ${showMiniArt ? 'exp-card-strip--top' : ''}">
      <div class="exp-card-strip__row">
        <span class="exp-card-strip__val">${rankText}</span>
        ${getSuitIconSvg(card.suit)}
      </div>
      ${showMiniArt ? `<div class="exp-card-strip__mini-art">${getCardIllustrationSvg(card)}</div>` : ''}
    </div>
  `;
}

function renderDiscardSlot({ suitId, pile, state, selectedCard, isHumanTurn, peekSuit }) {
  const suit = SUITS[suitId];
  const topCard = pile.length > 0 ? pile[pile.length - 1] : null;
  const isDiscardTarget = isHumanTurn && state.phase === PHASES.PLAY && selectedCard && selectedCard.suit === suitId;
  const isDrawable = isHumanTurn && state.phase === PHASES.DRAW && canDrawFromDiscard(state, suitId);
  const isJustDiscardedLock =
    isHumanTurn && state.phase === PHASES.DRAW && pile.length > 0 && state.justDiscardedSuit === suitId;

  const classes = [
    'discard-slot',
    `suit--${suitId}`,
    isDiscardTarget ? 'discard-slot--target' : '',
    isDrawable ? 'discard-slot--drawable' : '',
    isJustDiscardedLock ? 'discard-slot--locked' : '',
  ]
    .filter(Boolean)
    .join(' ');

  let interactiveAttrs = '';
  if (isDiscardTarget) {
    interactiveAttrs = `data-action="discard-selected" data-suit="${suitId}" role="button" tabindex="0" aria-label="Discard selected card to ${suit.name} pile"`;
  } else if (isDrawable) {
    interactiveAttrs = `data-action="draw-discard" data-suit="${suitId}" role="button" tabindex="0" aria-label="Draw top card from ${suit.name} discard pile"`;
  }

  return `
    <div class="${classes}" id="discard-${suitId}" ${interactiveAttrs}>
      ${
        pile.length > 1
          ? `<button class="discard-count-btn" type="button" data-action="toggle-peek" data-suit="${suitId}" title="Inspect ${pile.length} discarded ${suit.shortName} cards">${pile.length}</button>`
          : ''
      }

      ${
        peekSuit === suitId && pile.length > 1
          ? `<div class="discard-peek" role="dialog" aria-label="${suit.name} discard history">
              <div class="discard-peek__title">${suit.shortName} discards (bottom → top)</div>
              <div class="discard-peek__chips">
                ${pile
                  .map(
                    (c) =>
                      `<span class="discard-peek__chip">${c.type === 'wager' ? '×' : c.value}</span>`
                  )
                  .join('')}
              </div>
            </div>`
          : ''
      }

      ${
        topCard
          ? `<div class="discard-card">
              <div class="discard-card__top">
                <span class="discard-card__val">${topCard.type === 'wager' ? '×' : topCard.value}</span>
                ${getSuitIconSvg(suitId)}
              </div>
              <div class="discard-card__art">${getCardIllustrationSvg(topCard)}</div>
            </div>`
          : `<div class="discard-empty">
              ${getSuitIconSvg(suitId)}
              <span>${suit.shortName} discard</span>
            </div>`
      }

      ${isDiscardTarget ? `<span class="discard-pill-tag">Discard here</span>` : ''}
      ${isDrawable ? `<span class="discard-pill-tag discard-pill-tag--draw">Take card</span>` : ''}
      ${isJustDiscardedLock ? `<span class="discard-pill-tag discard-pill-tag--locked">Just discarded</span>` : ''}
    </div>
  `;
}

function renderDeckPanel(state, isHumanTurn) {
  const canDraw = isHumanTurn && state.phase === PHASES.DRAW && state.deck.length > 0;
  const lowDeck = state.deck.length <= 8;

  return `
    <div class="deck-panel">
      <button
        class="deck-button ${canDraw ? 'deck-button--active' : ''}"
        id="btn-draw-deck"
        type="button"
        data-action="draw-deck"
        ${canDraw ? '' : 'disabled'}
        aria-label="Draw card from deck (${state.deck.length} remaining)"
      >
        ${getCardBackSvg()}
        <span class="deck-count-badge ${lowDeck ? 'deck-count-badge--low' : ''}" id="deck-count">${state.deck.length}</span>
      </button>
      <span class="deck-caption ${canDraw ? 'deck-caption--active' : ''}">
        ${canDraw ? 'Draw from deck' : lowDeck ? 'Final cards!' : 'Draw deck'}
      </span>
    </div>
  `;
}

function renderSidePanel(player, roundTotal, isOpponent, state, ui) {
  const scoreClass =
    roundTotal > 0
      ? 'side-panel__round-score side-panel__round-score--pos'
      : roundTotal < 0
        ? 'side-panel__round-score side-panel__round-score--neg'
        : 'side-panel__round-score';

  return `
    <aside class="side-panel ${isOpponent ? 'side-panel--opponent' : 'side-panel--player'}">
      <span class="side-panel__label">${isOpponent ? 'Opponent' : 'Your board'}</span>
      <span class="side-panel__name">${escapeHtml(player.name)}</span>
      <span class="${scoreClass}">Round: ${formatSigned(roundTotal)}</span>

      ${
        isOpponent
          ? `
            <div class="mini-hand-fan" title="${player.hand.length} cards in hand" aria-label="${player.hand.length} cards in opponent hand">
              ${Array.from({ length: player.hand.length })
                .map(() => '<span class="mini-hand-card"></span>')
                .join('')}
            </div>
            ${ui.aiThinking ? '<span class="ai-status-pill">Thinking...</span>' : ''}
          `
          : `
            <button class="btn btn--sm btn--ghost" id="btn-sort-hand" data-action="toggle-sort" type="button">
              Sort: ${ui.sortBy === 'suit' ? 'Breed' : 'Rank'}
            </button>
          `
      }
    </aside>
  `;
}

function renderTurnBar(state, selectedCard, bottomPlayer, isHumanTurn) {
  let phaseLabel = 'Play';
  let phaseClass = 'phase-chip';
  let promptText = '';

  if (state.players[state.activePlayer].isAI) {
    phaseLabel = 'AI turn';
    promptText = `${state.players[state.activePlayer].name} is plotting a feline move...`;
  } else if (state.phase === PHASES.PLAY) {
    phaseLabel = 'Step 1 · Play';
    if (selectedCard) {
      const suit = SUITS[selectedCard.suit];
      const canPlay = canPlayToExpedition(selectedCard, bottomPlayer.expeditions[selectedCard.suit]);
      promptText = canPlay
        ? `${suit.name} ${selectedCard.type === 'wager' ? 'Treat (×)' : selectedCard.value} selected — play to your expedition or discard it.`
        : `${suit.name} ${selectedCard.type === 'wager' ? 'Treat (×)' : selectedCard.value} can only be discarded (must ascend).`;
    } else {
      promptText = 'Pick a kitty card from your hand to play or discard.';
    }
  } else if (state.phase === PHASES.DRAW) {
    phaseLabel = 'Step 2 · Draw';
    phaseClass = 'phase-chip phase-chip--draw';
    promptText = 'Draw a replacement card from the deck or any open discard pile.';
  } else {
    phaseLabel = 'Round complete';
    promptText = 'Review the expedition scores!';
  }

  const canPlaySelected =
    selectedCard && canPlayToExpedition(selectedCard, bottomPlayer.expeditions[selectedCard.suit]);
  const delta = canPlaySelected
    ? previewPlayDelta(selectedCard, bottomPlayer.expeditions[selectedCard.suit])
    : null;

  return `
    <div class="turn-bar" role="status" aria-live="polite">
      <div class="turn-bar__left">
        <span class="${phaseClass}">${phaseLabel}</span>
        <div>
          <div class="turn-prompt" id="turn-prompt">${escapeHtml(promptText)}</div>
          ${state.lastAction ? `<div class="last-action-note" id="last-action">${escapeHtml(state.lastAction.text)}</div>` : ''}
        </div>
      </div>

      <div class="turn-bar__actions">
        ${
          selectedCard && isHumanTurn && state.phase === PHASES.PLAY
            ? `
              <button
                class="btn btn--sm btn--primary"
                id="btn-quick-play"
                type="button"
                data-action="play-expedition"
                data-suit="${selectedCard.suit}"
                ${canPlaySelected ? '' : 'disabled'}
              >
                Play to ${SUITS[selectedCard.suit].shortName}${delta ? ` (${formatSigned(delta.delta)})` : ''}
              </button>
              <button
                class="btn btn--sm"
                id="btn-quick-discard"
                type="button"
                data-action="discard-selected"
                data-suit="${selectedCard.suit}"
              >
                Discard
              </button>
            `
            : ''
        }
        ${
          isHumanTurn && state.phase === PHASES.DRAW
            ? `<button class="btn btn--sm btn--primary" id="btn-quick-draw" type="button" data-action="draw-deck">Draw from deck</button>`
            : ''
        }
      </div>
    </div>
  `;
}

function renderPlayerHand(player, state, ui, isHumanTurn, selectedCard) {
  const canSelect = isHumanTurn && state.phase === PHASES.PLAY;

  return `
    <section class="hand-dock" aria-label="Your hand">
      <div class="hand-cards" id="player-hand">
        ${player.hand
          .map((card, index) => {
            const suit = SUITS[card.suit];
            const isSelected = selectedCard && selectedCard.id === card.id;
            const playableToExp = canPlayToExpedition(card, player.expeditions[card.suit]);
            const justDrawn = ui.justDrawnCardId === card.id;
            const tierDots =
              card.type === 'wager'
                ? '×2/3/4'
                : card.value <= 4
                  ? '●'
                  : card.value <= 7
                    ? '●●'
                    : '●●●';

            const classes = [
              'hand-card',
              `suit--${card.suit}`,
              card.type === 'wager' ? 'hand-card--wager' : '',
              isSelected ? 'hand-card--selected' : '',
              !playableToExp && canSelect ? 'hand-card--unplayable-exp' : '',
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
                ${canSelect ? '' : 'disabled'}
                aria-pressed="${Boolean(isSelected)}"
                aria-label="${suit.name} ${card.type === 'wager' ? 'Treat multiplier card' : card.value}"
              >
                <span class="hand-card__key">${index + 1}</span>
                <div class="hand-card__header">
                  <span class="hand-card__rank ${card.type === 'wager' ? 'hand-card__rank--wager' : ''}">
                    ${card.type === 'wager' ? '×' : card.value}
                  </span>
                  ${getSuitIconSvg(card.suit)}
                </div>
                <div class="hand-card__art">
                  ${getCardIllustrationSvg(card)}
                </div>
                <div class="hand-card__footer">
                  <span>${suit.shortName}</span>
                  <span class="hand-card__tier-dots">${tierDots}</span>
                </div>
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
  const previewCards = [
    { suit: 'orange', type: 'number', value: 9 },
    { suit: 'void', type: 'number', value: 6 },
    { suit: 'tuxedo', type: 'number', value: 10 },
    { suit: 'calico', type: 'number', value: 5 },
    { suit: 'ragdoll', type: 'number', value: 8 },
  ];

  return `
    <div class="modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="setup-title">
      <div class="modal-card">
        <div class="modal-header">
          <div>
            <h2 class="modal-title" id="setup-title">Welcome to Lost Kitties</h2>
            <p class="modal-subtitle">Lead five chaotic cat breeds on ascending expeditions — gamble treats wisely.</p>
          </div>
          ${
            ui.hasStartedGame
              ? `<button class="btn btn--sm btn--ghost" type="button" data-action="close-modal" aria-label="Close">Close</button>`
              : ''
          }
        </div>

        <div class="setup-showcase">
          ${previewCards
            .map(
              (c) => `
                <div class="breed-preview suit--${c.suit}">
                  ${getCardIllustrationSvg(c)}
                  <span class="breed-preview__name">${SUITS[c.suit].shortName}</span>
                </div>
              `
            )
            .join('')}
        </div>

        <div class="setup-section">
          <span class="setup-label">Play mode</span>
          <div class="segmented">
            <button
              class="seg-btn ${draft.mode === GAME_MODES.AI ? 'seg-btn--active' : ''}"
              type="button"
              data-action="setup-mode"
              data-value="${GAME_MODES.AI}"
              id="opt-mode-ai"
            >
              <span class="seg-btn__title">Solo vs. AI</span>
              <span class="seg-btn__desc">Battle a clever feline opponent</span>
            </button>
            <button
              class="seg-btn ${draft.mode === GAME_MODES.PASS_AND_PLAY ? 'seg-btn--active' : ''}"
              type="button"
              data-action="setup-mode"
              data-value="${GAME_MODES.PASS_AND_PLAY}"
              id="opt-mode-pnp"
            >
              <span class="seg-btn__title">Pass &amp; play</span>
              <span class="seg-btn__desc">Two players on one device</span>
            </button>
          </div>
        </div>

        ${
          draft.mode === GAME_MODES.AI
            ? `
              <div class="setup-section">
                <span class="setup-label">Feline opponent</span>
                <div class="segmented">
                  <button
                    class="seg-btn ${draft.difficulty === AI_DIFFICULTIES.CASUAL ? 'seg-btn--active' : ''}"
                    type="button"
                    data-action="setup-difficulty"
                    data-value="${AI_DIFFICULTIES.CASUAL}"
                  >
                    <span class="seg-btn__title">Sleepy Kitten</span>
                    <span class="seg-btn__desc">Relaxed &amp; forgiving</span>
                  </button>
                  <button
                    class="seg-btn ${draft.difficulty === AI_DIFFICULTIES.CLEVER ? 'seg-btn--active' : ''}"
                    type="button"
                    data-action="setup-difficulty"
                    data-value="${AI_DIFFICULTIES.CLEVER}"
                  >
                    <span class="seg-btn__title">Professor Whiskers</span>
                    <span class="seg-btn__desc">Guards discards &amp; times bets</span>
                  </button>
                </div>
              </div>
            `
            : `
              <div class="setup-section">
                <span class="setup-label">Player names</span>
                <div class="name-inputs">
                  <input class="text-input" id="input-p1-name" type="text" maxlength="20" value="${escapeHtml(draft.p1Name)}" placeholder="Player 1" aria-label="Player 1 name" />
                  <input class="text-input" id="input-p2-name" type="text" maxlength="20" value="${escapeHtml(draft.p2Name)}" placeholder="Player 2" aria-label="Player 2 name" />
                </div>
              </div>
            `
        }

        <div class="setup-section">
          <span class="setup-label">Match length</span>
          <div class="segmented">
            <button
              class="seg-btn ${draft.totalRounds === 3 ? 'seg-btn--active' : ''}"
              type="button"
              data-action="setup-rounds"
              data-value="3"
            >
              <span class="seg-btn__title">Classic 3 rounds</span>
              <span class="seg-btn__desc">Cumulative score across 3 deals</span>
            </button>
            <button
              class="seg-btn ${draft.totalRounds === 1 ? 'seg-btn--active' : ''}"
              type="button"
              data-action="setup-rounds"
              data-value="1"
            >
              <span class="seg-btn__title">Quick 1 round</span>
              <span class="seg-btn__desc">Single snappy showdown</span>
            </button>
          </div>
        </div>

        <div class="modal-footer">
          ${
            ui.hasStartedGame && state.phase !== PHASES.MATCH_OVER
              ? `<button class="btn" type="button" data-action="close-modal">Resume current game</button>`
              : ''
          }
          <button class="btn btn--primary btn--lg" id="btn-start-match" type="button" data-action="start-match">
            Deal cards
          </button>
        </div>
      </div>
    </div>
  `;
}

function renderPassCurtain(state) {
  const activePlayer = state.players[state.activePlayer];
  return `
    <div class="modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="pass-title">
      <div class="modal-card pass-curtain">
        <div class="pass-curtain__art">
          ${getCardIllustrationSvg({ suit: 'ragdoll', type: 'number', value: 3 })}
        </div>
        <h2 class="modal-title" id="pass-title">Pass to ${escapeHtml(activePlayer.name)}</h2>
        <p class="modal-subtitle">
          ${state.lastAction ? escapeHtml(state.lastAction.text) : `Round ${state.round} is ready.`}
          <br />
          No peeking at the other player’s kitties!
        </p>
        <div class="modal-footer" style="justify-content: center;">
          <button class="btn btn--primary btn--lg" id="btn-reveal-hand" type="button" data-action="reveal-hand">
            I’m ${escapeHtml(activePlayer.name)} — show my hand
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

  let headline = '';
  if (isMatchOver) {
    if (p0.matchScore > p1.matchScore) headline = `${p0.name} wins the match!`;
    else if (p1.matchScore > p0.matchScore) headline = `${p1.name} wins the match!`;
    else headline = 'A purrfect tie match!';
  } else {
    if (latest.scores[0] > latest.scores[1]) headline = `${p0.name} takes Round ${latest.round}!`;
    else if (latest.scores[1] > latest.scores[0]) headline = `${p1.name} takes Round ${latest.round}!`;
    else headline = `Round ${latest.round} ends in a tie!`;
  }

  return `
    <div class="modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="summary-title">
      <div class="modal-card modal-card--wide">
        <div class="modal-header">
          <div>
            <h2 class="modal-title" id="summary-title">${isMatchOver ? 'Match complete' : `Round ${latest.round} summary`}</h2>
            <p class="modal-subtitle">Every started expedition begins at -20, multiplies by treats, and adds +20 for 8+ cards.</p>
          </div>
        </div>

        <div class="winner-banner">
          <div class="winner-banner__title">${escapeHtml(headline)}</div>
          <div class="winner-banner__scores">
            ${escapeHtml(p0.name)} ${p0.matchScore} — ${p1.matchScore} ${escapeHtml(p1.name)}
          </div>
        </div>

        <table class="score-table">
          <thead>
            <tr>
              <th>Breed expedition</th>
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
                    <span class="suit-cell" style="color: ${suit.colorDark}">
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
              <td>Round ${latest.round} total</td>
              <td class="num">${formatSigned(latest.scores[0])}</td>
              <td class="num">${formatSigned(latest.scores[1])}</td>
            </tr>
            ${
              state.totalRounds > 1
                ? `
                  <tr>
                    <td>Cumulative match score</td>
                    <td class="num">${p0.matchScore}</td>
                    <td class="num">${p1.matchScore}</td>
                  </tr>
                `
                : ''
            }
          </tfoot>
        </table>

        <div class="modal-footer">
          ${
            isMatchOver
              ? `<button class="btn btn--primary btn--lg" id="btn-play-again" type="button" data-action="open-setup">Play again</button>`
              : `<button class="btn btn--primary btn--lg" id="btn-next-round" type="button" data-action="next-round">Deal Round ${state.round + 1}</button>`
          }
        </div>
      </div>
    </div>
  `;
}

function formatBreakdownCell(b) {
  if (!b.started) {
    return '<span style="color: var(--ink-muted)">0</span>';
  }
  const color = b.total >= 0 ? 'var(--positive)' : 'var(--negative)';
  const multStr = b.multiplier > 1 ? ` ×${b.multiplier}` : '';
  const bonusStr = b.bonus > 0 ? ' +20★' : '';
  return `
    <span style="font-weight: 700; color: ${color}">${formatSigned(b.total)}</span>
    <span class="formula-note">(-20 + ${b.cardSum})${multStr}${bonusStr}</span>
  `;
}

function renderRulesModal() {
  return `
    <div class="modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="rules-title">
      <div class="modal-card modal-card--wide">
        <div class="modal-header">
          <div>
            <h2 class="modal-title" id="rules-title">How to play Lost Kitties</h2>
            <p class="modal-subtitle">Faithful rules to Reiner Knizia’s classic 2-player Lost Cities.</p>
          </div>
          <button class="btn btn--sm btn--ghost" type="button" data-action="close-modal">Close</button>
        </div>

        <div class="rules-list">
          <div class="rules-block">
            <h3>The deck</h3>
            <p>Five cat-breed suits — <strong>Orange Chaos, Void Cats, Tuxedo Royalty, Calico Explorers, and Ragdoll Clouds</strong>. Each breed has <strong>3 Treat Multiplier cards (×)</strong> and numbered cards <strong>2 through 10</strong> (60 cards total).</p>
          </div>

          <div class="rules-block">
            <h3>On your turn</h3>
            <ul>
              <li><strong>Step 1 — Play or discard one card:</strong> Either place a card onto your matching breed expedition in <strong>strictly ascending order</strong> (Treat × cards must go before any numbers), or discard it face-up onto that breed’s center pile.</li>
              <li><strong>Step 2 — Draw one card:</strong> Draw the top card from the center deck, or rescue the top card from any discard pile — except the card you just discarded this turn.</li>
            </ul>
          </div>

          <div class="rules-block">
            <h3>Scoring expeditions</h3>
            <ul>
              <li><strong>Unstarted breed (0 cards):</strong> Scores <strong>0</strong>.</li>
              <li><strong>Started breed (1+ cards):</strong> Begins at <strong>-20 points</strong>, plus the sum of its numbered cards.</li>
              <li><strong>Treat multipliers:</strong> 1 / 2 / 3 Treat cards multiply that breed’s subtotal by <strong>×2 / ×3 / ×4</strong> (including negative scores!).</li>
              <li><strong>Purrfect bonus:</strong> Reach <strong>8 or more cards</strong> in one breed (Treats count!) for an extra <strong>+20 points</strong> added after multiplication.</li>
            </ul>
            <div class="rules-example">Example: 1 Treat (×2) + cards 2, 3, 4, 5, 6, 8, 9 (8 cards) = (-20 + 37) × 2 + 20 = +54 points!</div>
          </div>

          <div class="rules-block">
            <h3>Round end &amp; shortcuts</h3>
            <p>The round ends the instant the final card is drawn from the deck. Keyboard shortcuts: press <strong>1–8</strong> to pick a card, <strong>E</strong> to play to expedition, <strong>D</strong> to discard, <strong>Space</strong> to draw from deck.</p>
          </div>
        </div>

        <div class="modal-footer">
          <button class="btn btn--primary" type="button" data-action="close-modal">Got it!</button>
        </div>
      </div>
    </div>
  `;
}
