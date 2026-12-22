import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import { PHASES } from '../src/game/constants.js';
import { createEmptyPiles } from '../src/game/engine.js';
import { resolveShortcut } from '../src/app/keyboard.js';

const four = { id: 'orange-4', suit: 'orange', type: 'number', value: 4 };
const seven = { id: 'orange-7', suit: 'orange', type: 'number', value: 7 };

function context(overrides = {}) {
  return {
    overlay: null,
    peekOpen: false,
    player: { hand: [four, seven], expeditions: createEmptyPiles() },
    phase: PHASES.PLAY,
    selectedCardId: null,
    controlFocused: false,
    ...overrides,
  };
}

describe('Keyboard shortcuts', () => {
  it('selects, plays and discards during the play phase', () => {
    assert.deepEqual(resolveShortcut({ key: '2' }, context()), {
      action: 'select-card',
      cardId: 'orange-7',
    });
    assert.equal(resolveShortcut({ key: '3' }, context()), null);
    assert.equal(resolveShortcut({ key: 'd' }, context()), null);

    const selected = context({ selectedCardId: 'orange-4' });
    assert.deepEqual(resolveShortcut({ key: 'E' }, selected), {
      action: 'play-expedition',
      suit: 'orange',
    });
    assert.deepEqual(resolveShortcut({ key: 'd' }, selected), {
      action: 'discard-selected',
      suit: 'orange',
    });
    assert.deepEqual(resolveShortcut({ key: 'Escape' }, selected), { action: 'clear-selection' });
  });

  it('does not play a card that would break ascending order', () => {
    const player = {
      hand: [four],
      expeditions: { ...createEmptyPiles(), orange: [seven] },
    };
    const blocked = context({ player, selectedCardId: 'orange-4' });
    assert.equal(resolveShortcut({ key: 'e' }, blocked), null);
  });

  it('ignores browser shortcuts and held keys', () => {
    const selected = context({ selectedCardId: 'orange-4' });
    for (const modifier of ['ctrlKey', 'metaKey', 'altKey', 'repeat']) {
      for (const key of ['1', 'd', 'e']) {
        assert.equal(resolveShortcut({ key, [modifier]: true }, selected), null);
      }
    }
  });

  it('draws with Space only when no control has focus', () => {
    const draw = context({ phase: PHASES.DRAW });
    assert.deepEqual(resolveShortcut({ key: ' ' }, draw), { action: 'draw-deck' });
    assert.equal(resolveShortcut({ key: ' ' }, { ...draw, controlFocused: true }), null);
    assert.equal(resolveShortcut({ key: ' ' }, context()), null);
  });

  it('only closes the overlay while one is open, and does nothing on the AI turn', () => {
    assert.equal(resolveShortcut({ key: '1' }, context({ overlay: 'modal' })), null);
    assert.deepEqual(resolveShortcut({ key: 'Escape' }, context({ overlay: 'modal' })), {
      action: 'close-modal',
    });
    assert.deepEqual(resolveShortcut({ key: 'Escape' }, context({ overlay: 'lightbox' })), {
      action: 'close-card-lightbox',
    });
    assert.equal(resolveShortcut({ key: '1' }, context({ player: null })), null);
  });
});
