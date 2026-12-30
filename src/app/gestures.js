const LONG_PRESS_MS = 400;
const LONG_PRESS_MOVE_PX = 10;
const LONG_PRESS_CLICK_SUPPRESS_MS = 400;
const EDGE_START_PX = 24;
const EDGE_SWIPE_PX = 60;

function getTargetElement(target) {
  if (target instanceof Element) return target;
  return target?.parentElement || null;
}

function isSelectableTextTarget(target) {
  const el = getTargetElement(target);
  return Boolean(el && el.closest('input, textarea, .rules-list'));
}

function extractInspectableCard(target) {
  const targetEl = getTargetElement(target);
  if (!targetEl) return null;
  if (targetEl.closest('.discard-count')) return null;
  const el = targetEl.closest('[data-inspect-suit]');
  if (!el) return null;
  const suit = el.dataset.inspectSuit;
  if (!suit) return null;
  const type = el.dataset.inspectType === 'wager' ? 'wager' : 'number';
  const value = Number(el.dataset.inspectValue) || 0;
  const card = { suit, type, value };
  if (el.dataset.inspectWagerIndex) {
    card.wagerIndex = Number(el.dataset.inspectWagerIndex);
  }
  return card;
}

function findTouchById(touchList, id) {
  for (let i = 0; i < touchList.length; i++) {
    if (touchList[i].identifier === id) return touchList[i];
  }
  return null;
}

/** Cards that only open the viewer sit on screens that scroll, so they keep native scrolling and clicks. */
function isScrollableCard(target) {
  return Boolean(getTargetElement(target)?.closest('[data-action="inspect-card"]'));
}

/**
 * Swipe in from the left edge to go back, as in other iOS apps.
 * `canGoBack()` says whether the current screen has somewhere to go back to.
 */
export function attachEdgeBack({ root, canGoBack, onBack }) {
  let start = null;
  root.addEventListener(
    'touchstart',
    (event) => {
      const touch = event.touches[0];
      start =
        event.touches.length === 1 && touch.clientX <= EDGE_START_PX && canGoBack()
          ? { x: touch.clientX, y: touch.clientY }
          : null;
    },
    { passive: true }
  );
  root.addEventListener('touchend', (event) => {
    if (!start) return;
    const touch = event.changedTouches[0];
    const dx = touch.clientX - start.x;
    const dy = Math.abs(touch.clientY - start.y);
    start = null;
    if (dx > EDGE_SWIPE_PX && dx > dy * 1.4 && canGoBack()) {
      if (event.cancelable) event.preventDefault();
      onBack();
    }
  });
  root.addEventListener('touchcancel', () => {
    start = null;
  });
}

/**
 * Wire taps, clicks and long-presses on `root`.
 * - onTap(element): a tap or click landed on `element`
 * - onLongPress(card): a visible card was held
 * - isInspecting(): whether the full-screen card viewer is open
 */
export function attachGestures({ root, onTap, onLongPress, isInspecting, onSwipe = null }) {
  let activeLongPress = null;
  let longPressHeldPointerId = null;
  let suppressClickUntil = 0;
  let activeTouchTap = null;
  let activeSwipe = null;

  function cancelLongPress() {
    if (activeLongPress) {
      clearTimeout(activeLongPress.timerId);
      activeLongPress = null;
    }
  }

  function tap(target) {
    const el = getTargetElement(target);
    if (el) onTap(el);
  }

  root.addEventListener('pointerdown', (event) => {
    if (isInspecting()) return;
    if (!event.isPrimary) {
      cancelLongPress();
      return;
    }
    if (event.pointerType === 'mouse' && event.button !== 0) return;

    const card = extractInspectableCard(event.target);
    if (!card) return;

    cancelLongPress();
    const pointerId = event.pointerId;
    const timerId = setTimeout(() => {
      if (!activeLongPress || activeLongPress.pointerId !== pointerId) return;
      const inspected = activeLongPress.card;
      activeLongPress = null;
      longPressHeldPointerId = pointerId;
      if (activeTouchTap) {
        activeTouchTap.longPressed = true;
      }
      suppressClickUntil = performance.now() + LONG_PRESS_CLICK_SUPPRESS_MS;
      onLongPress(inspected);
    }, LONG_PRESS_MS);

    activeLongPress = {
      pointerId,
      startX: event.clientX,
      startY: event.clientY,
      card,
      timerId,
    };
  });

  window.addEventListener('pointermove', (event) => {
    if (!activeLongPress || event.pointerId !== activeLongPress.pointerId) return;
    const dist = Math.hypot(
      event.clientX - activeLongPress.startX,
      event.clientY - activeLongPress.startY
    );
    if (dist > LONG_PRESS_MOVE_PX) {
      cancelLongPress();
    }
  });

  function handlePointerEnd(event) {
    if (activeLongPress && event.pointerId === activeLongPress.pointerId) {
      cancelLongPress();
    }
    if (longPressHeldPointerId !== null && event.pointerId === longPressHeldPointerId) {
      longPressHeldPointerId = null;
      suppressClickUntil = performance.now() + LONG_PRESS_CLICK_SUPPRESS_MS;
    }
  }

  window.addEventListener('pointerup', handlePointerEnd);
  window.addEventListener('pointercancel', handlePointerEnd);
  window.addEventListener('blur', () => {
    cancelLongPress();
    longPressHeldPointerId = null;
    activeTouchTap = null;
    activeSwipe = null;
  });

  // Prevent iOS Safari's native long-press text-selection callout ("Copy | Look Up | Translate")
  // on inspectable cards and the full-screen card viewer, while dispatching quick taps & swipes cleanly.
  root.addEventListener(
    'touchstart',
    (event) => {
      if (event.touches.length !== 1) {
        activeTouchTap = null;
        activeSwipe = null;
        return;
      }
      const inspecting = isInspecting();
      const shouldPreventNativeCallout =
        inspecting ||
        (Boolean(extractInspectableCard(event.target)) && !isScrollableCard(event.target));
      if (!shouldPreventNativeCallout) {
        activeTouchTap = null;
        activeSwipe = null;
        return;
      }
      if (event.cancelable) {
        event.preventDefault();
      }
      const touch = event.touches[0];
      activeTouchTap = {
        id: touch.identifier,
        startX: touch.clientX,
        startY: touch.clientY,
        target: event.target,
        prevented: event.defaultPrevented,
        longPressed: false,
      };
      activeSwipe = inspecting
        ? { id: touch.identifier, startX: touch.clientX, startY: touch.clientY }
        : null;
    },
    { passive: false }
  );

  window.addEventListener(
    'touchmove',
    (event) => {
      if (!activeTouchTap) return;
      if (event.touches.length !== 1) {
        activeTouchTap = null;
        activeSwipe = null;
        return;
      }
      const touch = findTouchById(event.touches, activeTouchTap.id);
      if (!touch) return;
      const dist = Math.hypot(
        touch.clientX - activeTouchTap.startX,
        touch.clientY - activeTouchTap.startY
      );
      if (dist > LONG_PRESS_MOVE_PX) {
        activeTouchTap = null;
      }
    },
    { passive: true }
  );

  window.addEventListener('touchend', (event) => {
    if (activeSwipe) {
      const swTouch = findTouchById(event.changedTouches, activeSwipe.id);
      if (swTouch) {
        const dx = swTouch.clientX - activeSwipe.startX;
        const dy = swTouch.clientY - activeSwipe.startY;
        activeSwipe = null;
        if (onSwipe && Math.abs(dx) > 48 && Math.abs(dx) > Math.abs(dy) * 1.4) {
          activeTouchTap = null;
          onSwipe(dx > 0 ? -1 : 1);
          return;
        }
      }
    }
    if (!activeTouchTap) return;
    const touch = findTouchById(event.changedTouches, activeTouchTap.id);
    if (!touch) return;
    const ended = activeTouchTap;
    activeTouchTap = null;
    cancelLongPress();
    if (!ended.prevented || ended.longPressed) return;
    const dist = Math.hypot(touch.clientX - ended.startX, touch.clientY - ended.startY);
    if (dist <= LONG_PRESS_MOVE_PX) {
      tap(ended.target);
    }
  });

  window.addEventListener('touchcancel', () => {
    activeTouchTap = null;
    activeSwipe = null;
  });

  document.addEventListener('selectstart', (event) => {
    if (!isSelectableTextTarget(event.target)) {
      event.preventDefault();
    }
  });

  root.addEventListener('contextmenu', (event) => {
    if (!isSelectableTextTarget(event.target)) {
      event.preventDefault();
    }
  });

  // Swallow the synthetic click produced right after releasing a long-press
  root.addEventListener(
    'click',
    (event) => {
      if (longPressHeldPointerId !== null || performance.now() < suppressClickUntil) {
        event.preventDefault();
        event.stopPropagation();
        if (longPressHeldPointerId === null) {
          suppressClickUntil = 0;
        }
      }
    },
    true
  );

  root.addEventListener('click', (event) => tap(event.target));

  // Prevent browser page-level pinch-zoom (iOS Safari ignores CSS touch-action for multi-touch pinch)
  document.addEventListener(
    'touchmove',
    (event) => {
      if (event.touches.length > 1) {
        event.preventDefault();
      }
    },
    { passive: false }
  );
  document.addEventListener('gesturestart', (event) => event.preventDefault());
  document.addEventListener('gesturechange', (event) => event.preventDefault());
}
