function isFocusable(el) {
  return Boolean(
    el && el.isConnected && !el.disabled && el.tabIndex >= 0 && !el.closest('[inert]')
  );
}

/**
 * Keep keyboard focus somewhere sensible across renders: inside an open dialog, back on the
 * control that opened it once it closes, or on the next step when the focused control goes away.
 */
export function createFocusKeeper(root) {
  const openerIds = new Map();

  // The last dialog in the document is the one on top.
  const getTopDialog = () => [...root.querySelectorAll('[aria-modal="true"]')].at(-1) || null;

  const focus = (el) => el?.focus({ preventScroll: true });

  function focusNextStep() {
    focus(
      root.querySelector('#btn-draw-deck:not([disabled])') ||
        root.querySelector('button.hand-card--selected') ||
        root.querySelector('button.hand-card')
    );
  }

  return function keepFocus(update) {
    const active = root.contains(document.activeElement) ? document.activeElement : null;
    const activeId = active?.id || null;
    const previousId = getTopDialog()?.id || null;
    const hadBoard = Boolean(root.querySelector('.app-shell'));

    update();

    const dialog = getTopDialog();
    const dialogId = dialog?.id || null;
    const hasBoard = Boolean(root.querySelector('.app-shell'));

    if (dialogId === previousId) {
      if (!hadBoard && hasBoard && !dialog) {
        focusNextStep();
        return;
      }
      if (!active) return;
      if (active === dialog || isFocusable(active)) {
        if (document.activeElement !== active) focus(active);
      } else if (dialog) {
        focus(dialog);
      } else {
        focusNextStep();
      }
      return;
    }

    const previousClosed = previousId && !document.getElementById(previousId);
    if (!previousClosed) {
      openerIds.set(dialogId, activeId);
      focus(dialog);
      return;
    }

    const openerId = openerIds.get(previousId);
    openerIds.delete(previousId);
    const opener = openerId ? document.getElementById(openerId) : null;
    if (dialog) {
      if (!openerIds.has(dialogId)) openerIds.set(dialogId, openerId);
      focus(dialog.contains(opener) && isFocusable(opener) ? opener : dialog);
    } else if (isFocusable(opener)) {
      focus(opener);
    } else {
      focusNextStep();
    }
  };
}

/** Mark whether the last input was a tap or a key, so that focus rings show only for keys. */
export function trackInputMode(root = document.documentElement) {
  const setPointer = (isPointer) => () => root.classList.toggle('pointer-input', isPointer);
  document.addEventListener('pointerdown', setPointer(true), true);
  document.addEventListener('keydown', setPointer(false), true);
}
