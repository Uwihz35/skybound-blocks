// Keyboard and mouse, gathered once per frame: WASD, Space (jump and hold-to-glide), pointer-locked
// look, left/right clicks, digits 1-6 and the wheel. Events only queue intents; the loop spends them.
const HOTBAR_KEYS = 6;

const MOVE_CODES = new Set([
  'KeyW', 'KeyA', 'KeyS', 'KeyD',
  'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight',
  'Space',
]);

const FORWARD_CODES = ['KeyW', 'ArrowUp'];
const BACK_CODES = ['KeyS', 'ArrowDown'];
const RIGHT_CODES = ['KeyD', 'ArrowRight'];
const LEFT_CODES = ['KeyA', 'ArrowLeft'];

const anyHeld = (keys, codes) => codes.some((code) => keys.has(code));

export function createInput(canvas, hooks = {}) {
  const keys = new Set();

  // Intents collected since the last consume().
  let lookX = 0;
  let lookY = 0;
  let breakQueued = false;
  let placeQueued = false;
  let jumpQueued = false;
  let slotQueued = -1;
  let wheelQueued = 0;

  let locked = false;

  function resetQueues() {
    jumpQueued = false;
    breakQueued = false;
    placeQueued = false;
    slotQueued = -1;
    wheelQueued = 0;
    lookX = 0;
    lookY = 0;
  }

  function onKeyDown(event) {
    if (event.code === 'Space' && !event.repeat) jumpQueued = true;
    if (MOVE_CODES.has(event.code)) event.preventDefault();

    if (event.code.startsWith('Digit')) {
      const digit = Number(event.code.slice(5));
      if (digit >= 1 && digit <= HOTBAR_KEYS) slotQueued = digit - 1;
    }
    keys.add(event.code);
  }

  function onKeyUp(event) {
    keys.delete(event.code);
  }

  function onMouseDown(event) {
    if (!locked) return;
    if (event.button === 0) breakQueued = true;
    else if (event.button === 2) placeQueued = true;
  }

  function onMouseMove(event) {
    if (!locked) return;
    lookX += event.movementX;
    lookY += event.movementY;
  }

  function onWheel(event) {
    if (!locked) return;
    event.preventDefault();
    wheelQueued = event.deltaY > 0 ? 1 : -1;
  }

  function onLockChange() {
    locked = document.pointerLockElement === canvas;
    if (!locked) keys.clear();
    hooks.onLockChange?.(locked);
  }

  function onContextMenu(event) {
    event.preventDefault();
  }

  function onClick() {
    if (!locked) hooks.onCanvasClick?.();
  }

  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('keyup', onKeyUp);
  window.addEventListener('mousemove', onMouseMove);
  window.addEventListener('wheel', onWheel, { passive: false });
  window.addEventListener('contextmenu', onContextMenu);
  canvas.addEventListener('mousedown', onMouseDown);
  canvas.addEventListener('click', onClick);
  document.addEventListener('pointerlockchange', onLockChange);

  function consume() {
    const actions = {
      fwd: (anyHeld(keys, FORWARD_CODES) ? 1 : 0) - (anyHeld(keys, BACK_CODES) ? 1 : 0),
      strafe: (anyHeld(keys, RIGHT_CODES) ? 1 : 0) - (anyHeld(keys, LEFT_CODES) ? 1 : 0),
      jumpPressed: jumpQueued,
      jumpHeld: keys.has('Space'),
      break: breakQueued,
      place: placeQueued,
      slot: slotQueued,
      wheel: wheelQueued,
      lookX,
      lookY,
    };
    resetQueues();
    return actions;
  }

  function clear() {
    resetQueues();
    keys.clear();
  }

  function requestLock() {
    window.__lockAttempts = (window.__lockAttempts ?? 0) + 1;
    const request = canvas.requestPointerLock?.();
    if (request && request.catch) {
      request.catch((error) => {
        window.__lockError = String(error);
      });
    }
  }

  return {
    consume,
    clear,
    requestLock,
    unlock: () => {
      if (document.pointerLockElement) document.exitPointerLock();
    },
    isLocked: () => locked,
  };
}
