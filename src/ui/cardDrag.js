/**
 * Drag a hand card onto a column or discard pile, as an alternative to tapping.
 * A copy of the card follows the pointer, so nothing on the board moves and rendering can go on
 * underneath. The matching styles are under "Dragging a card" in style.css.
 */
const TOUCH_START_PX = 10; // the same distance at which a touch stops being a tap
const MOUSE_START_PX = 5;
const LIFT_SCALE = 1.08;
const RETURN_MS = 200;
const LAND_MS = 150;

const reducedMotionQuery = globalThis.matchMedia?.('(prefers-reduced-motion: reduce)');

function contains(rect, { x, y }) {
  return x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom;
}

/**
 * Pick the target being pointed at: the one under the pointer, or else under the card's center.
 * `targets` is a list of { action, rect }. Returns an action or null.
 */
export function pickDropTarget(targets, pointer, cardCenter) {
  const hit =
    targets.find(({ rect }) => contains(rect, pointer)) ||
    targets.find(({ rect }) => contains(rect, cardCenter));
  return hit ? hit.action : null;
}

/**
 * - canDrag(cardId): whether the card can be played or discarded right now
 * - getTargets(cardId): [{ action, el }] for each place the card may go
 * - onStart(): runs as the card lifts, before the first render
 * - onDrop(action, cardId): make the move
 * - isPending(): whether the move still waits for the server's answer
 * - render(): redraw, because getView() changed
 */
export function createCardDrag({ root, canDrag, getTargets, onStart, onDrop, isPending, render }) {
  // phase: 'pressed' -> 'dragging' -> 'dropping' (move made) or 'returning' -> null
  let drag = null;
  let suppressClick = false;

  const findCard = (cardId) => document.getElementById(`hand-card-${cardId}`);

  function createGhost(card, rect) {
    const ghost = card.cloneNode(true);
    for (const name of ['id', 'data-action', 'data-card-id', 'aria-label', 'aria-pressed']) {
      ghost.removeAttribute(name);
    }
    ghost.classList.remove('hand-card--selected', 'hand-card--just-drawn', 'hand-card--blocked');
    ghost.classList.add('hand-card--ghost');
    ghost.setAttribute('aria-hidden', 'true');
    ghost.tabIndex = -1;
    Object.assign(ghost.style, {
      left: `${rect.left}px`,
      top: `${rect.top}px`,
      width: `${rect.width}px`,
      height: `${rect.height}px`,
    });
    document.body.appendChild(ghost);
    return ghost;
  }

  const transformAt = (dx, dy, scale) => `translate3d(${dx}px, ${dy}px, 0) scale(${scale})`;

  /** Move the ghost's center onto an element's center. */
  function animateOnto(el, { scale = 1, opacity = 1, duration }) {
    const { ghost, rect } = drag;
    const to = el.getBoundingClientRect();
    const transform = transformAt(
      to.left + to.width / 2 - (rect.left + rect.width / 2),
      to.top + to.height / 2 - (rect.top + rect.height / 2),
      scale
    );
    return ghost.animate([{}, { transform, opacity }], {
      duration,
      easing: 'cubic-bezier(0.2, 0.8, 0.3, 1)',
      fill: 'forwards',
    });
  }

  /** Remove the ghost at once. */
  function clear() {
    drag?.ghost?.remove();
    drag = null;
    document.documentElement.classList.remove('is-dragging-card');
  }

  function finishAfter(animation) {
    const ended = drag;
    const finish = () => {
      if (drag !== ended) return;
      clear();
      render();
    };
    animation.onfinish = finish;
    animation.oncancel = finish;
  }

  function returnToHand() {
    const card = findCard(drag.cardId);
    drag.phase = 'returning';
    drag.over = null;
    if (!card || reducedMotionQuery?.matches) {
      clear();
      render();
      return;
    }
    finishAfter(animateOnto(card, { duration: RETURN_MS }));
    render();
  }

  function land() {
    const { ghost, rect, cardId } = drag;
    const placed = root.querySelector(`[data-key="${CSS.escape(cardId)}"]`);
    if (placed && !reducedMotionQuery?.matches) {
      const scale = Math.min(1, placed.getBoundingClientRect().height / rect.height);
      const animation = animateOnto(placed, { scale, opacity: 0, duration: LAND_MS });
      // The card is on the board already, so the ghost can fade on its own
      drag.ghost = null;
      animation.onfinish = () => ghost.remove();
      animation.oncancel = () => ghost.remove();
    }
    clear();
  }

  /** Call after every render: the move may have been answered, or the turn may be over. */
  function sync() {
    if (!drag) return;
    if (drag.phase === 'dragging' && !canDrag(drag.cardId)) {
      if (root.querySelector('.app-shell:not([inert])')) returnToHand();
      else {
        clear();
        render();
      }
    } else if (drag.phase === 'dropping' && !isPending()) {
      if (findCard(drag.cardId)) returnToHand();
      else land();
    }
  }

  function cancel() {
    if (drag?.phase === 'pressed') drag = null;
    else if (drag?.phase === 'dragging') returnToHand();
  }

  function start(pointer) {
    const card = findCard(drag.cardId);
    if (!card || !canDrag(drag.cardId)) {
      drag = null;
      return;
    }
    drag.phase = 'dragging';
    drag.rect = card.getBoundingClientRect();
    drag.ghost = createGhost(card, drag.rect);
    document.documentElement.classList.add('is-dragging-card');
    onStart();
    move(pointer);
    render();
  }

  function move(pointer) {
    const { rect, startX, startY, ghost, cardId } = drag;
    const dx = pointer.x - startX;
    const dy = pointer.y - startY;
    ghost.style.transform = transformAt(dx, dy, LIFT_SCALE);
    const targets = getTargets(cardId)
      .filter(({ el }) => el)
      .map(({ action, el }) => ({ action, rect: el.getBoundingClientRect() }));
    drag.over = pickDropTarget(targets, pointer, {
      x: rect.left + rect.width / 2 + dx,
      y: rect.top + rect.height / 2 + dy,
    });
  }

  function drop() {
    const { cardId, over } = drag;
    const target = getTargets(cardId).find(({ action }) => action === over)?.el;
    if (!target) {
      returnToHand();
      return;
    }
    drag.phase = 'dropping';
    drag.over = null;
    const dropped = drag;
    onDrop(over, cardId);
    sync();
    // Rest on the target until the server answers
    if (drag === dropped && drag.phase === 'dropping' && !reducedMotionQuery?.matches) {
      animateOnto(target, { duration: LAND_MS });
    }
  }

  root.addEventListener('pointerdown', (event) => {
    suppressClick = false;
    if (!event.isPrimary || event.button !== 0) return;
    const cardId = event.target.closest?.('button.hand-card')?.dataset.cardId;
    if (!cardId || !canDrag(cardId)) return;
    // A card still sliding back must not hold up the next one
    if (drag) {
      clear();
      render();
    }
    drag = {
      phase: 'pressed',
      cardId,
      pointerId: event.pointerId,
      startPx: event.pointerType === 'mouse' ? MOUSE_START_PX : TOUCH_START_PX,
      startX: event.clientX,
      startY: event.clientY,
      over: null,
      ghost: null,
      rect: null,
    };
  });

  const isActivePointer = (event) =>
    drag?.pointerId === event.pointerId && (drag.phase === 'pressed' || drag.phase === 'dragging');

  window.addEventListener('pointermove', (event) => {
    if (!isActivePointer(event)) return;
    const pointer = { x: event.clientX, y: event.clientY };
    if (drag.phase === 'pressed') {
      if (Math.hypot(pointer.x - drag.startX, pointer.y - drag.startY) > drag.startPx) start(pointer);
      return;
    }
    const before = drag.over;
    move(pointer);
    if (drag.over !== before) render();
  });

  window.addEventListener('pointerup', (event) => {
    if (!isActivePointer(event)) return;
    if (drag.phase === 'pressed') {
      drag = null;
      return;
    }
    // Letting go of a mouse drag can also count as a click on whatever is underneath
    suppressClick = true;
    setTimeout(() => {
      suppressClick = false;
    }, 0);
    move({ x: event.clientX, y: event.clientY });
    drop();
  });

  window.addEventListener('pointercancel', (event) => {
    if (isActivePointer(event)) cancel();
  });
  window.addEventListener('blur', cancel);
  // The card's place on screen is no longer where it was picked up
  window.addEventListener('resize', () => {
    if (!drag) return;
    if (drag.phase === 'dropping') {
      drag.ghost.style.visibility = 'hidden';
      return;
    }
    clear();
    render();
  });

  window.addEventListener(
    'click',
    (event) => {
      if (!suppressClick) return;
      suppressClick = false;
      event.stopPropagation();
      event.preventDefault();
    },
    true
  );

  // Shortcuts would move cards around under the drag
  window.addEventListener(
    'keydown',
    (event) => {
      if (drag?.phase !== 'dragging') return;
      event.stopImmediatePropagation();
      event.preventDefault();
      if (event.key === 'Escape') cancel();
    },
    true
  );

  return {
    sync,
    /** What the board shows: the card whose place is empty, and the target being pointed at. */
    getView() {
      if (!drag || drag.phase === 'pressed') return null;
      return { cardId: drag.cardId, active: drag.phase === 'dragging', over: drag.over };
    },
  };
}
