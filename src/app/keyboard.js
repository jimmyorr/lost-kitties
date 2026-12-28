import { PHASES, SUIT_IDS } from '../game/constants.js';
import { canPlayToExpedition, canDrawFromDiscard } from '../game/engine.js';

/**
 * Map a key press to a game action, or null when the key does nothing.
 *
 * `context` describes what the player can currently do:
 * - overlay: 'lightbox' | 'shortcuts' | 'modal' | 'pass' | 'summary' | null
 * - peekOpen: whether a discard history popover is open
 * - player: the human whose turn it is, or null when nobody may act
 * - phase, selectedCardId
 * - discards, justDiscardedSuit, deckCount: board draw state
 * - controlFocused: whether an enabled control has focus (Space belongs to it)
 */
export function resolveShortcut(event, context) {
  // Leave browser shortcuts such as Ctrl+D and Cmd+1 alone.
  if (event.ctrlKey || event.metaKey || event.altKey || event.repeat) return null;

  const { key } = event;
  const {
    overlay,
    peekOpen,
    player,
    phase,
    selectedCardId,
    discards,
    justDiscardedSuit = null,
    deckCount = 1,
    canUndo = false,
    controlFocused,
  } = context;

  if (key === '?') {
    if (overlay === 'shortcuts') return { action: 'close-modal' };
    if (!overlay) return { action: 'open-shortcuts' };
    return null;
  }

  if (overlay) {
    if (overlay === 'lightbox') {
      if (key === 'Escape') return { action: 'close-card-lightbox' };
      if (key === 'ArrowLeft' && context.lightboxNavigable) return { action: 'lightbox-prev' };
      if (key === 'ArrowRight' && context.lightboxNavigable) return { action: 'lightbox-next' };
      if (key.toLowerCase() === 'v') return { action: 'toggle-lightbox-raw' };
      return null;
    }
    if (overlay === 'pass') {
      if ((key === 'Enter' || key === ' ') && !controlFocused) return { action: 'reveal-hand' };
      return null;
    }
    if (key !== 'Escape') return null;
    if (overlay === 'modal' || overlay === 'shortcuts') return { action: 'close-modal' };
    return null;
  }
  if (key === 'Escape' && peekOpen) return { action: 'close-peek' };
  if (!player) return null;

  const letter = key.toLowerCase();
  if (letter === 's' && (phase === PHASES.PLAY || phase === PHASES.DRAW)) {
    return { action: 'toggle-sort' };
  }

  if (phase === PHASES.DRAW) {
    if ((letter === 'u' || letter === 'z') && canUndo) {
      return { action: 'undo-play' };
    }
    if (key >= '1' && key <= '5') {
      const suit = SUIT_IDS[Number(key) - 1];
      if (discards && canDrawFromDiscard({ phase, discards, justDiscardedSuit }, suit)) {
        return { action: 'draw-discard', suit };
      }
      return null;
    }
    if (key === '6') {
      return deckCount > 0 ? { action: 'draw-deck' } : null;
    }
    if (key === ' ' && !controlFocused) {
      return deckCount > 0 ? { action: 'draw-deck' } : null;
    }
    return null;
  }
  if (phase !== PHASES.PLAY) return null;

  if (key >= '1' && key <= '8') {
    const card = player.hand[Number(key) - 1];
    return card ? { action: 'select-card', cardId: card.id } : null;
  }

  if (key === 'ArrowLeft' || key === 'ArrowRight') {
    const { hand } = player;
    if (!hand || hand.length === 0) return null;
    const currentIndex = hand.findIndex((card) => card.id === selectedCardId);
    let nextCard;
    if (currentIndex === -1) {
      nextCard = key === 'ArrowRight' ? hand[0] : hand[hand.length - 1];
    } else {
      if (hand.length === 1) return null;
      const step = key === 'ArrowRight' ? 1 : -1;
      nextCard = hand[(currentIndex + step + hand.length) % hand.length];
    }
    return { action: 'select-card', cardId: nextCard.id };
  }

  const selected = player.hand.find((card) => card.id === selectedCardId);
  if (!selected) return null;
  if (key === 'Escape') return { action: 'clear-selection' };

  if (letter === 'p' && canPlayToExpedition(selected, player.expeditions[selected.suit])) {
    return { action: 'play-expedition', suit: selected.suit };
  }
  if (letter === 'd') return { action: 'discard-selected', suit: selected.suit };
  return null;
}

function isEnabledControl(target) {
  const control = target.closest?.('button, a[href], [role="button"]');
  return Boolean(control && !control.disabled && control.getAttribute('aria-disabled') !== 'true');
}

/**
 * One listener handles both focused controls and global shortcuts, so a single
 * key press can never trigger two actions.
 */
export function attachKeyboard({ getContext, onAction }) {
  document.addEventListener('keydown', (event) => {
    const { target } = event;
    if (target.matches?.('input, textarea')) return;

    if (event.key === 'Enter' || event.key === ' ') {
      const button = target.closest?.('button');
      if (button && event.repeat) {
        // Holding the key must not carry on into the next step's button.
        event.preventDefault();
        return;
      }
      const lane = button ? null : target.closest?.('[role="button"][data-action]');
      if (lane) {
        event.preventDefault();
        if (!event.repeat) onAction(lane.dataset.action, lane.dataset);
        return;
      }
    }

    const shortcut = resolveShortcut(event, {
      ...getContext(),
      controlFocused: isEnabledControl(target),
    });
    if (!shortcut) return;
    event.preventDefault();
    const { action, ...data } = shortcut;
    onAction(action, data);
  });
}
