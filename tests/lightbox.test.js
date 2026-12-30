import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import { GAME_MODES, PHASES } from '../src/game/constants.js';
import { createMatch } from '../src/game/engine.js';
import { renderApp, renderCardLightbox } from '../src/ui/components.js';

function makeUi(overrides = {}) {
  return {
    selectedCardId: null,
    justDrawnCardId: null,
    inspectedCard: null,
    peekSuit: null,
    theme: 'light',
    sortBy: 'suit',
    soundEnabled: true,
    aiThinking: false,
    peekingBoard: false,
    hasStartedGame: true,
    modal: null,
    setupDraft: {
      mode: GAME_MODES.AI,
      difficulty: 'medium',
      totalRounds: 3,
      p1Name: 'Player 1',
      p2Name: 'Player 2',
    },
    ...overrides,
  };
}

describe('Enlarged card & inspectable cards', () => {
  it('shows a held card enlarged, with its beach', () => {
    const html = renderCardLightbox({ suit: 'calico', type: 'wager', value: 0, wagerIndex: 1 });
    assert.match(html, /id="card-lightbox"/);
    assert.match(html, /card-lightbox__card--wager/);
    assert.match(html, /Mastic Wager/);
  });

  it('attaches data-inspect attributes to visible cards, not hidden hand cards, and keeps hand cards inspectable during DRAW phase', () => {
    const base = createMatch({ mode: GAME_MODES.AI });
    const state = {
      ...base,
      phase: PHASES.DRAW,
      discards: {
        ...base.discards,
        orange: [{ id: 'orange-5', suit: 'orange', type: 'number', value: 5 }],
      },
      players: [
        {
          ...base.players[0],
          expeditions: {
            ...base.players[0].expeditions,
            calico: [{ id: 'calico-w1', suit: 'calico', type: 'wager', value: 0, wagerIndex: 1 }],
          },
        },
        base.players[1],
      ],
    };

    const html = renderApp(state, makeUi());
    assert.match(html, /class="hand-card[^"]*hand-card--disabled"[^>]*data-inspect-suit="/);
    assert.doesNotMatch(html, /class="hand-card[^"]*"[^>]*\sdisabled[\s>]/);
    assert.match(html, /class="discard-card[^"]*"[^>]*data-inspect-suit="orange"[^>]*data-inspect-value="5"/);
    assert.match(html, /class="exp-chip[^"]*"[^>]*data-inspect-suit="calico"[^>]*data-inspect-type="wager"/);

    // Hidden hand during pass-and-play curtain must not expose card inspect attributes
    const hiddenHtml = renderApp({ ...state, awaitingPass: true }, makeUi());
    assert.doesNotMatch(hiddenHtml, /hand-card--hidden[^>]*data-inspect-suit=/);
  });

  it('renders the lightbox inside renderApp when ui.inspectedCard is set', () => {
    const state = createMatch({ mode: GAME_MODES.AI });
    const html = renderApp(
      state,
      makeUi({ inspectedCard: { suit: 'ragdoll', type: 'number', value: 10 } })
    );

    assert.match(html, /id="card-lightbox"/);
    assert.match(html, /Orient 10/);
  });
});
