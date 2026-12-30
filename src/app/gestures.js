const TAP_MOVE_PX = 10;
const CARD_SELECTOR = '.hand-card, .exp-chip, .discard-card';

function getTargetElement(target) {
  if (target instanceof Element) return target;
  return target?.parentElement || null;
}

function isSelectableTextTarget(target) {
  const el = getTargetElement(target);
  return Boolean(el && el.closest('input, textarea, .rules-list'));
}

function isCardTarget(target) {
  const el = getTargetElement(target);
  return Boolean(el && el.closest(CARD_SELECTOR) && !el.closest('.discard-count'));
}

function findTouchById(touchList, id) {
  for (let i = 0; i < touchList.length; i++) {
    if (touchList[i].identifier === id) return touchList[i];
  }
  return null;
}

/** Wire taps and clicks on `root`. onTap(element) runs when one lands on `element`. */
export function attachGestures({ root, onTap }) {
  let activeTouchTap = null;

  function tap(target) {
    const el = getTargetElement(target);
    if (el) onTap(el);
  }

  window.addEventListener('blur', () => {
    activeTouchTap = null;
  });

  // Prevent iOS Safari's native long-press text-selection callout ("Copy | Look Up | Translate")
  // on cards in play, while dispatching taps cleanly.
  root.addEventListener(
    'touchstart',
    (event) => {
      if (event.touches.length !== 1 || !isCardTarget(event.target)) {
        activeTouchTap = null;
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
      };
    },
    { passive: false }
  );

  window.addEventListener(
    'touchmove',
    (event) => {
      if (!activeTouchTap) return;
      if (event.touches.length !== 1) {
        activeTouchTap = null;
        return;
      }
      const touch = findTouchById(event.touches, activeTouchTap.id);
      if (!touch) return;
      const dist = Math.hypot(
        touch.clientX - activeTouchTap.startX,
        touch.clientY - activeTouchTap.startY
      );
      if (dist > TAP_MOVE_PX) {
        activeTouchTap = null;
      }
    },
    { passive: true }
  );

  window.addEventListener('touchend', (event) => {
    if (!activeTouchTap) return;
    const touch = findTouchById(event.changedTouches, activeTouchTap.id);
    if (!touch) return;
    const ended = activeTouchTap;
    activeTouchTap = null;
    if (!ended.prevented) return;
    const dist = Math.hypot(touch.clientX - ended.startX, touch.clientY - ended.startY);
    if (dist <= TAP_MOVE_PX) {
      tap(ended.target);
    }
  });

  window.addEventListener('touchcancel', () => {
    activeTouchTap = null;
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
