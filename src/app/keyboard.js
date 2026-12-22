import { PHASES } from '../game/constants.js';
import { canPlayToExpedition } from '../game/engine.js';

/**
 * Map a key press to a game action, or null when the key does nothing.
 *
 * `context` describes what the player can currently do:
 * - overlay: 'lightbox' | 'modal' | null
 * - peekOpen: whether a discard history popover is open
 * - player: the human whose turn it is, or null when nobody may act
 * - phase, selectedCardId
 * - controlFocused: whether an enabled control has focus (Space belongs to it)
 */
export function resolveShortcut(event, context) {
  // Leave browser shortcuts such as Ctrl+D and Cmd+1 alone.
  if (event.ctrlKey || event.metaKey || event.altKey || event.repeat) return null;

  const { key } = event;
  const { overlay, peekOpen, player, phase, selectedCardId, controlFocused } = context;

  if (overlay) {
    if (key !== 'Escape') return null;
    return { action: overlay === 'lightbox' ? 'close-card-lightbox' : 'close-modal' };
  }
  if (key === 'Escape' && peekOpen) return { action: 'close-peek' };
  if (!player) return null;

  if (phase === PHASES.DRAW) {
    return key === ' ' && !controlFocused ? { action: 'draw-deck' } : null;
  }
  if (phase !== PHASES.PLAY) return null;

  if (key >= '1' && key <= '8') {
    const card = player.hand[Number(key) - 1];
    return card ? { action: 'select-card', cardId: card.id } : null;
  }

  const selected = player.hand.find((card) => card.id === selectedCardId);
  if (!selected) return null;
  if (key === 'Escape') return { action: 'clear-selection' };

  const letter = key.toLowerCase();
  if (letter === 'e' && canPlayToExpedition(selected, player.expeditions[selected.suit])) {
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
