// Keyboard and mouse, gathered once per frame: WASD, Space (jump and hold-to-glide), pointer-locked
// look, left/right clicks, digits 1-6 and the wheel. Events only queue intents; the loop spends them.
const HOTBAR_KEYS = 6;

export function createInput(canvas, hooks = {}) {
  const keys = new Set();
  let lookX = 0;
  let lookY = 0;
  let breakQueued = false;
  let placeQueued = false;
  let jumpQueued = false;
  let slotQueued = -1;
  let wheelQueued = 0;
  let locked = false;

  const movementKeys = new Set(['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space']);

  function onKeyDown(event) {
    if (event.code === 'Space' && !event.repeat) jumpQueued = true;
    if (movementKeys.has(event.code)) event.preventDefault();
    if (event.code.startsWith('Digit')) {
      const n = Number(event.code.slice(5));
      if (n >= 1 && n <= HOTBAR_KEYS) slotQueued = n - 1;
    }
    keys.add(event.code);
  }

  function onKeyUp(event) {
    keys.delete(event.code);
  }

  function onMouseDown(event) {
    if (!locked) return;
    if (event.button === 0) breakQueued = true;
    if (event.button === 2) placeQueued = true;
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
    if (hooks.onLockChange) hooks.onLockChange(locked);
  }

  function onContextMenu(event) {
    event.preventDefault();
  }

  function onClick() {
    if (!locked && hooks.onCanvasClick) hooks.onCanvasClick();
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
    const out = {
      fwd: (keys.has('KeyW') || keys.has('ArrowUp') ? 1 : 0) - (keys.has('KeyS') || keys.has('ArrowDown') ? 1 : 0),
      strafe: (keys.has('KeyD') || keys.has('ArrowRight') ? 1 : 0) - (keys.has('KeyA') || keys.has('ArrowLeft') ? 1 : 0),
      jumpPressed: jumpQueued,
      jumpHeld: keys.has('Space'),
      break: breakQueued,
      place: placeQueued,
      slot: slotQueued,
      wheel: wheelQueued,
      lookX,
      lookY,
    };
    jumpQueued = false;
    breakQueued = false;
    placeQueued = false;
    slotQueued = -1;
    wheelQueued = 0;
    lookX = 0;
    lookY = 0;
    return out;
  }

  function clear() {
    jumpQueued = false;
    breakQueued = false;
    placeQueued = false;
    slotQueued = -1;
    wheelQueued = 0;
    lookX = 0;
    lookY = 0;
    keys.clear();
  }

  return {
    consume,
    clear,
    requestLock: () => {
      window.__lockAttempts = (window.__lockAttempts ?? 0) + 1;
      const request = canvas.requestPointerLock?.();
      if (request && request.catch) request.catch((error) => { window.__lockError = String(error); });
    },
    unlock: () => {
      if (document.pointerLockElement) document.exitPointerLock();
    },
    isLocked: () => locked,
  };
}
