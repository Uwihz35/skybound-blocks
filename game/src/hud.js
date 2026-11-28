// The flat layer over the world: hotbar swatches painted from the atlas, shard pips, low-gravity and
// gliding tags, toasts, and the title, pause and end screens. Buttons call back into the game loop.
import { BLOCKS, blockName, HOTBAR, SHARD_GOAL } from './blocks.js';

/** mm:ss for the end screen. */
function formatTime(seconds) {
  const whole = Math.max(0, Math.floor(seconds));
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, '0')}`;
}

/** One hotbar cell: the block's top tile plus its number key. */
function makeSlot(atlas, id, index) {
  const block = BLOCKS[id];
  const slot = document.createElement('div');
  slot.className = 'slot';

  const swatch = atlas.tileCanvas(block.top, 48);
  swatch.setAttribute('aria-hidden', 'true');

  const number = document.createElement('span');
  number.className = 'num';
  number.textContent = String(index + 1);

  slot.append(swatch, number);
  return slot;
}

export function createHud(atlas, handlers = {}) {
  const byId = (id) => document.getElementById(id);
  const hud = byId('hud');
  const hotbar = byId('hotbar');
  const pips = byId('pips');
  const shardCount = byId('shard-count');
  const selectedName = byId('selected-name');
  const gravityTag = byId('gravity');
  const glideTag = byId('glide');
  const toast = byId('toast');
  const title = byId('title');
  const pause = byId('pause');
  const end = byId('end');
  const boot = byId('boot');

  byId('shard-goal').textContent = String(SHARD_GOAL);

  const slots = HOTBAR.map((id, index) => {
    const slot = makeSlot(atlas, id, index);
    hotbar.append(slot);
    return slot;
  });

  for (let i = 0; i < SHARD_GOAL; i += 1) pips.append(document.createElement('i'));
  const pipEls = [...pips.children];

  let toastTimer = 0;

  const api = {
    showHud(show) {
      hud.classList.toggle('hidden', !show);
    },

    hideBoot() {
      boot.classList.add('hidden');
    },

    setSlot(index) {
      slots.forEach((slot, i) => slot.classList.toggle('sel', i === index));
      const id = HOTBAR[index];
      selectedName.textContent = id ? blockName(id) : '';
    },

    setShards(count) {
      const shown = Math.max(0, Math.min(SHARD_GOAL, count));
      shardCount.textContent = String(shown);
      pipEls.forEach((pip, i) => pip.classList.toggle('on', i < shown));
    },

    setGravity(low) {
      gravityTag.classList.toggle('on', Boolean(low));
    },

    setGliding(on) {
      glideTag.classList.toggle('on', Boolean(on));
    },

    toast(text, ms = 1700) {
      toast.textContent = text;
      toast.classList.add('on');
      clearTimeout(toastTimer);
      toastTimer = setTimeout(() => toast.classList.remove('on'), ms);
    },

    showTitle(show) {
      title.classList.toggle('hidden', !show);
      if (show) api.showHud(false);
    },

    showPause(show) {
      pause.classList.toggle('hidden', !show);
    },

    showEnd({ won, reason, shards, time }) {
      byId('end-eyebrow').textContent = won ? 'Run complete' : 'Run lost';

      const heading = byId('end-title');
      heading.textContent = won ? 'The sky is yours' : 'Lost to the sky';
      heading.className = won ? 'win' : 'lose';

      byId('end-reason').textContent = reason;
      byId('end-shards').textContent = `${shards} / ${SHARD_GOAL}`;
      byId('end-time').textContent = formatTime(time);
      end.classList.remove('hidden');
    },

    hideEnd() {
      end.classList.add('hidden');
    },

    formatTime,
  };

  byId('start-btn').addEventListener('click', () => handlers.onStart?.());
  byId('resume-btn').addEventListener('click', () => handlers.onResume?.());
  byId('again-btn').addEventListener('click', () => handlers.onAgain?.());
  pause.addEventListener('click', (event) => {
    if (event.target === pause) handlers.onResume?.();
  });

  api.setSlot(0);
  api.setShards(0);
  return api;
}
