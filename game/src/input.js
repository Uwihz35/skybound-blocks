// Input is gathered into intents and spent once per frame. Event handlers never touch the player:
// they record a held key, a queued click, a hotbar digit or an accumulated mouse delta, and the
// loop pulls all of it with consume(). That keeps fast clicks and digit presses from being lost
// between frames.
//
// Look, mining and placing only happen while the pointer is locked, so the cursor can reach the
// title, pause and end panels without the camera spinning.

const HOTBAR_SLOTS = 6;

const MOVEMENT_KEYS = [
  'KeyW', 'KeyA', 'KeyS', 'KeyD',
  'ArrowUp', 'ArrowLeft', 'ArrowDown', 'ArrowRight',
  'Space',
];

const FORWARD = ['KeyW', 'ArrowUp'];
const BACKWARD = ['KeyS', 'ArrowDown'];
const RIGHT = ['KeyD', 'ArrowRight'];
const LEFT = ['KeyA', 'ArrowLeft'];

const held = (keys, codes) => codes.some((code) => keys.has(code));

export function createInput(canvas, hooks = {}) {
  const keys = new Set();
  let locked = false;

  // One-frame intents.
  let lookX = 0;
  let lookY = 0;
  let breakQueued = false;
  let placeQueued = false;
  let jumpQueued = false;
  let slotQueued = -1;
  let wheelQueued = 0;

  function forgetIntents() {
    lookX = 0;
    lookY = 0;
    breakQueued = false;
    placeQueued = false;
    jumpQueued = false;
    slotQueued = -1;
    wheelQueued = 0;
  }

  function handleKeyDown(event) {
    if (event.code === 'Space' && !event.repeat) jumpQueued = true;
    if (MOVEMENT_KEYS.includes(event.code)) event.preventDefault();

    if (event.code.startsWith('Digit')) {
      const digit = Number(event.code.slice(5));
      if (digit >= 1 && digit <= HOTBAR_SLOTS) slotQueued = digit - 1;
    }

    keys.add(event.code);
  }

  function handleKeyUp(event) {
    keys.delete(event.code);
  }

  function handleMouseDown(event) {
    if (!locked) return;
    if (event.button === 0) breakQueued = true;
    else if (event.button === 2) placeQueued = true;
  }

  function handleMouseMove(event) {
    if (!locked) return;
    lookX += event.movementX;
    lookY += event.movementY;
  }

  function handleWheel(event) {
    if (!locked) return;
    event.preventDefault();
    wheelQueued = event.deltaY > 0 ? 1 : -1;
  }

  function handleLockChange() {
    locked = document.pointerLockElement === canvas;
    if (!locked) keys.clear();
    hooks.onLockChange?.(locked);
  }

  function handleClick() {
    if (!locked) hooks.onCanvasClick?.();
  }

  window.addEventListener('keydown', handleKeyDown);
  window.addEventListener('keyup', handleKeyUp);
  window.addEventListener('mousemove', handleMouseMove);
  window.addEventListener('wheel', handleWheel, { passive: false });
  window.addEventListener('contextmenu', (event) => event.preventDefault());
  canvas.addEventListener('mousedown', handleMouseDown);
  canvas.addEventListener('click', handleClick);
  document.addEventListener('pointerlockchange', handleLockChange);

  return {
    /** Everything that happened since the last call, then the queues are emptied. */
    consume() {
      const actions = {
        fwd: (held(keys, FORWARD) ? 1 : 0) - (held(keys, BACKWARD) ? 1 : 0),
        strafe: (held(keys, RIGHT) ? 1 : 0) - (held(keys, LEFT) ? 1 : 0),
        jumpPressed: jumpQueued,
        jumpHeld: keys.has('Space'),
        break: breakQueued,
        place: placeQueued,
        slot: slotQueued,
        wheel: wheelQueued,
        lookX,
        lookY,
      };
      forgetIntents();
      return actions;
    },

    clear() {
      forgetIntents();
      keys.clear();
    },

    requestLock() {
      // The play-test harness reads these two counters to explain a refused pointer lock.
      window.__lockAttempts = (window.__lockAttempts ?? 0) + 1;
      const pending = canvas.requestPointerLock?.();
      if (pending && typeof pending.catch === 'function') {
        pending.catch((error) => {
          window.__lockError = String(error);
        });
      }
    },

    unlock() {
      if (document.pointerLockElement !== null) document.exitPointerLock();
    },

    isLocked: () => locked,
  };
}
