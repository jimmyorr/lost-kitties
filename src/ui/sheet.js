/**
 * Bottom sheet behavior for dialogs on phones: pull or flick down to close, and slide out when
 * closed. The matching styles are under "Bottom sheets" in style.css.
 */
const SHEET_SELECTOR = '.modal-backdrop[data-backdrop-dismiss="true"]';
const DRAG_START_PX = 6;
const DISMISS_PX = 100;
const FLICK_PX = 28;
const FLICK_SPEED = 0.55; // px per ms
const EXIT_MS = 260;

const phoneQuery = globalThis.matchMedia?.('(max-width: 759px)');
const reducedMotionQuery = globalThis.matchMedia?.('(prefers-reduced-motion: reduce)');

export function shouldDismissSheet(offset, speed) {
  return offset > DISMISS_PX || (offset > FLICK_PX && speed > FLICK_SPEED);
}

/** The open sheet, or null when there is none or dialogs are centered cards. */
export function findOpenSheet(root) {
  return phoneQuery?.matches ? root.querySelector(SHEET_SELECTOR) : null;
}

/**
 * Rendering removes a closed dialog at once, so slide out a copy of it instead.
 * `sheet` is the element that was open before the render.
 */
export function animateSheetExit(sheet, offset = 0) {
  if (!sheet || sheet.isConnected || reducedMotionQuery?.matches) return;
  const ghost = sheet.cloneNode(true);
  ghost.removeAttribute('id');
  ghost.querySelectorAll('[id]').forEach((el) => el.removeAttribute('id'));
  for (const name of ['role', 'aria-modal', 'aria-labelledby', 'data-backdrop-dismiss']) {
    ghost.removeAttribute(name);
  }
  ghost.classList.add('sheet-ghost');
  ghost.setAttribute('aria-hidden', 'true');
  ghost.inert = true;
  document.body.appendChild(ghost);

  const card = ghost.querySelector('.modal-card');
  const options = { duration: EXIT_MS, easing: 'cubic-bezier(0.32, 0, 0.67, 0)', fill: 'forwards' };
  card?.animate(
    [{ transform: `translateY(${offset}px)` }, { transform: 'translateY(100%)' }],
    options
  );
  ghost.animate([{ opacity: 1 }, { opacity: 0 }], options);
  setTimeout(() => ghost.remove(), EXIT_MS);
}

/** Let the player pull the open sheet down. `onDismiss(offset)` runs when it should close. */
export function attachSheetDrag({ root, onDismiss }) {
  let drag = null;

  function settle(card) {
    card.style.transition = 'transform 0.3s cubic-bezier(0.16, 1, 0.3, 1)';
    card.style.transform = '';
  }

  root.addEventListener(
    'touchstart',
    (event) => {
      drag = null;
      if (event.touches.length !== 1) return;
      const card = findOpenSheet(root)?.querySelector('.modal-card');
      if (!card?.contains(event.target) || event.target.closest('input, textarea')) return;
      const { clientX, clientY } = event.touches[0];
      drag = {
        card,
        startX: clientX,
        startY: clientY,
        active: false,
        offset: 0,
        speed: 0,
        lastTime: event.timeStamp,
      };
    },
    { passive: true }
  );

  root.addEventListener(
    'touchmove',
    (event) => {
      if (!drag) return;
      const { clientX, clientY } = event.touches[0];
      const dy = clientY - drag.startY;
      if (!drag.active) {
        const dx = Math.abs(clientX - drag.startX);
        if (Math.max(dx, Math.abs(dy)) < DRAG_START_PX) {
          // Claim a pull early, or the browser starts scrolling and keeps the gesture
          if (dy > 0 && dy > dx && drag.card.scrollTop <= 0 && event.cancelable) event.preventDefault();
          return;
        }
        if (dy <= dx || drag.card.scrollTop > 0) {
          drag = null;
          return;
        }
        drag.active = true;
        drag.card.style.transition = 'none';
        drag.card.style.animation = 'none';
      }
      if (event.cancelable) event.preventDefault();
      const offset = Math.max(0, dy);
      const elapsed = Math.max(1, event.timeStamp - drag.lastTime);
      drag.speed = drag.speed * 0.4 + ((offset - drag.offset) / elapsed) * 0.6;
      drag.offset = offset;
      drag.lastTime = event.timeStamp;
      drag.card.style.transform = `translateY(${offset}px)`;
    },
    { passive: false }
  );

  root.addEventListener('touchend', (event) => {
    const ended = drag;
    drag = null;
    if (!ended?.active) return;
    // A pull that starts on a button must not press it
    if (event.cancelable) event.preventDefault();
    if (shouldDismissSheet(ended.offset, ended.speed)) onDismiss(ended.offset);
    else settle(ended.card);
  });

  root.addEventListener('touchcancel', () => {
    if (drag?.active) settle(drag.card);
    drag = null;
  });
}
