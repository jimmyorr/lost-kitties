import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import { PHASES } from '../src/game/constants.js';
import { createEmptyPiles } from '../src/game/engine.js';
import { resolveShortcut } from '../src/app/keyboard.js';

const four = { id: 'orange-4', suit: 'orange', type: 'number', value: 4 };
const seven = { id: 'orange-7', suit: 'orange', type: 'number', value: 7 };
const nine = { id: 'calico-9', suit: 'calico', type: 'number', value: 9 };

function context(overrides = {}) {
  return {
    overlay: null,
    peekOpen: false,
    player: { hand: [four, seven, nine], expeditions: createEmptyPiles() },
    phase: PHASES.PLAY,
    selectedCardId: null,
    discards: createEmptyPiles(),
    justDiscardedSuit: null,
    deckCount: 44,
    controlFocused: false,
    ...overrides,
  };
}

describe('Keyboard shortcuts', () => {
  it('selects, plays with P, and discards with D during the play phase', () => {
    assert.deepEqual(resolveShortcut({ key: '2' }, context()), {
      action: 'select-card',
      cardId: 'orange-7',
    });
    assert.equal(resolveShortcut({ key: '4' }, context()), null);
    assert.equal(resolveShortcut({ key: 'd' }, context()), null);

    const selected = context({ selectedCardId: 'orange-4' });
    assert.deepEqual(resolveShortcut({ key: 'P' }, selected), {
      action: 'play-expedition',
      suit: 'orange',
    });
    assert.equal(resolveShortcut({ key: 'e' }, selected), null);
    assert.deepEqual(resolveShortcut({ key: 'd' }, selected), {
      action: 'discard-selected',
      suit: 'orange',
    });
    assert.deepEqual(resolveShortcut({ key: 'Escape' }, selected), { action: 'clear-selection' });
  });

  it('moves hand selection with Left and Right arrows and wraps cleanly', () => {
    assert.deepEqual(resolveShortcut({ key: 'ArrowRight' }, context()), {
      action: 'select-card',
      cardId: 'orange-4',
    });
    assert.deepEqual(resolveShortcut({ key: 'ArrowLeft' }, context()), {
      action: 'select-card',
      cardId: 'calico-9',
    });
    assert.deepEqual(resolveShortcut({ key: 'ArrowRight' }, context({ selectedCardId: 'orange-4' })), {
      action: 'select-card',
      cardId: 'orange-7',
    });
    assert.deepEqual(resolveShortcut({ key: 'ArrowRight' }, context({ selectedCardId: 'calico-9' })), {
      action: 'select-card',
      cardId: 'orange-4',
    });
    assert.deepEqual(resolveShortcut({ key: 'ArrowLeft' }, context({ selectedCardId: 'orange-4' })), {
      action: 'select-card',
      cardId: 'calico-9',
    });

    const oneCard = context({
      player: { hand: [four], expeditions: createEmptyPiles() },
      selectedCardId: 'orange-4',
    });
    assert.equal(resolveShortcut({ key: 'ArrowRight' }, oneCard), null);
  });

  it('does not play a card that would break ascending order', () => {
    const player = {
      hand: [four],
      expeditions: { ...createEmptyPiles(), orange: [seven] },
    };
    const blocked = context({ player, selectedCardId: 'orange-4' });
    assert.equal(resolveShortcut({ key: 'p' }, blocked), null);
  });

  it('ignores browser shortcuts and held keys', () => {
    const selected = context({ selectedCardId: 'orange-4' });
    for (const modifier of ['ctrlKey', 'metaKey', 'altKey', 'repeat']) {
      for (const key of ['1', 'd', 'p', 's', '?']) {
        assert.equal(resolveShortcut({ key, [modifier]: true }, selected), null);
      }
    }
  });

  it('draws from discard piles 1-5 (skipping empty/locked) and deck with 6 or Space', () => {
    const discards = {
      ...createEmptyPiles(),
      orange: [four],
      calico: [nine],
    };
    const draw = context({
      phase: PHASES.DRAW,
      discards,
      justDiscardedSuit: 'orange',
    });

    // 1 is locked (just discarded), 2 is empty, 4 (calico) is drawable
    assert.equal(resolveShortcut({ key: '1' }, draw), null);
    assert.equal(resolveShortcut({ key: '2' }, draw), null);
    assert.deepEqual(resolveShortcut({ key: '4' }, draw), {
      action: 'draw-discard',
      suit: 'calico',
    });

    // 6 always draws from deck; Space only when no control has focus
    assert.deepEqual(resolveShortcut({ key: '6' }, { ...draw, controlFocused: true }), {
      action: 'draw-deck',
    });
    assert.deepEqual(resolveShortcut({ key: ' ' }, draw), { action: 'draw-deck' });
    assert.equal(resolveShortcut({ key: ' ' }, { ...draw, controlFocused: true }), null);
    assert.equal(resolveShortcut({ key: ' ' }, context()), null);
    assert.equal(resolveShortcut({ key: '6' }, { ...draw, deckCount: 0 }), null);

    // U and Z undo only during draw phase when canUndo is true
    assert.equal(resolveShortcut({ key: 'u' }, draw), null);
    assert.equal(resolveShortcut({ key: 'z' }, draw), null);
    assert.deepEqual(resolveShortcut({ key: 'u' }, { ...draw, canUndo: true }), {
      action: 'undo-play',
    });
    assert.deepEqual(resolveShortcut({ key: 'Z' }, { ...draw, canUndo: true }), {
      action: 'undo-play',
    });
    assert.equal(resolveShortcut({ key: 'u' }, context({ canUndo: true })), null);
  });

  it('toggles sort with S during human turns and toggles shortcuts dialog with ?', () => {
    assert.deepEqual(resolveShortcut({ key: 's' }, context()), { action: 'toggle-sort' });
    assert.deepEqual(resolveShortcut({ key: 'S' }, context({ phase: PHASES.DRAW })), {
      action: 'toggle-sort',
    });
    assert.equal(resolveShortcut({ key: 's' }, context({ player: null })), null);

    // ? opens shortcuts even during AI turns, toggles itself closed, and yields to other overlays
    assert.deepEqual(resolveShortcut({ key: '?' }, context()), { action: 'open-shortcuts' });
    assert.deepEqual(resolveShortcut({ key: '?' }, context({ player: null })), {
      action: 'open-shortcuts',
    });
    assert.deepEqual(resolveShortcut({ key: '?' }, context({ overlay: 'shortcuts' })), {
      action: 'close-modal',
    });
    assert.equal(resolveShortcut({ key: '?' }, context({ overlay: 'modal' })), null);
    assert.equal(resolveShortcut({ key: '?' }, context({ overlay: 'lightbox' })), null);
    assert.equal(resolveShortcut({ key: '?' }, context({ overlay: 'pass' })), null);
    assert.equal(resolveShortcut({ key: '?' }, context({ overlay: 'summary' })), null);
  });

  it('only closes dismissible overlays, and does nothing on the AI turn', () => {
    assert.equal(resolveShortcut({ key: '1' }, context({ overlay: 'modal' })), null);
    assert.deepEqual(resolveShortcut({ key: 'Escape' }, context({ overlay: 'modal' })), {
      action: 'close-modal',
    });
    assert.deepEqual(resolveShortcut({ key: 'Escape' }, context({ overlay: 'shortcuts' })), {
      action: 'close-modal',
    });
    assert.deepEqual(resolveShortcut({ key: 'Escape' }, context({ overlay: 'lightbox' })), {
      action: 'close-card-lightbox',
    });
    assert.equal(resolveShortcut({ key: 'Escape' }, context({ overlay: 'pass' })), null);
    assert.equal(resolveShortcut({ key: 'Escape' }, context({ overlay: 'summary' })), null);
    assert.equal(resolveShortcut({ key: '1' }, context({ player: null })), null);
  });
});
