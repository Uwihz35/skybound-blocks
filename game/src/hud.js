// The flat layer above the world: shard counter and pips, the two status tags, the crosshair,
// the hotbar (each swatch painted from the block atlas), transient toasts, and the title, pause and
// end panels. It owns no game state: main.js calls these setters and the buttons call back.

import { BLOCKS, blockName, HOTBAR, SHARD_GOAL } from './blocks.js';

/** Whole seconds as m:ss for the end-of-run stats. */
function formatTime(seconds) {
  const whole = Math.max(0, Math.floor(seconds));
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, '0')}`;
}

/** One hotbar cell: a crisp atlas swatch, a number badge, and a selected state. */
function buildSlot(atlas, blockId, index) {
  const slot = document.createElement('div');
  slot.className = 'slot';

  const swatch = atlas.tileCanvas(BLOCKS[blockId].top, 48);
  swatch.setAttribute('aria-hidden', 'true');

  const badge = document.createElement('span');
  badge.className = 'num';
  badge.textContent = String(index + 1);

  slot.append(swatch, badge);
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

  const slots = HOTBAR.map((blockId, index) => {
    const slot = buildSlot(atlas, blockId, index);
    hotbar.append(slot);
    return slot;
  });

  for (let i = 0; i < SHARD_GOAL; i += 1) pips.append(document.createElement('i'));
  const pipMarks = [...pips.children];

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
      const blockId = HOTBAR[index];
      selectedName.textContent = blockId === undefined ? '' : blockName(blockId);
    },

    setShards(count) {
      const shown = Math.max(0, Math.min(SHARD_GOAL, count));
      shardCount.textContent = String(shown);
      pipMarks.forEach((pip, i) => pip.classList.toggle('on', i < shown));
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
