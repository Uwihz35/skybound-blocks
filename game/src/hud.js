// The flat layer over the world: hotbar swatches painted from the atlas, shard pips, low-gravity and
// gliding tags, toasts, and the title, pause and end screens. Buttons call back into the game loop.
import { BLOCKS, blockName, HOTBAR, SHARD_GOAL } from './blocks.js';

function formatTime(seconds) {
  const s = Math.max(0, Math.floor(seconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

export function createHud(atlas, handlers = {}) {
  const hud = document.getElementById('hud');
  const hotbar = document.getElementById('hotbar');
  const pips = document.getElementById('pips');
  const shardCount = document.getElementById('shard-count');
  const shardGoal = document.getElementById('shard-goal');
  const selectedName = document.getElementById('selected-name');
  const gravityTag = document.getElementById('gravity');
  const glideTag = document.getElementById('glide');
  const toast = document.getElementById('toast');
  const title = document.getElementById('title');
  const pause = document.getElementById('pause');
  const end = document.getElementById('end');
  const boot = document.getElementById('boot');

  shardGoal.textContent = String(SHARD_GOAL);
  const slots = [];
  HOTBAR.forEach((id, i) => {
    const block = BLOCKS[id];
    const slot = document.createElement('div');
    slot.className = 'slot';
    const swatch = atlas.tileCanvas(block.top, 48);
    swatch.setAttribute('aria-hidden', 'true');
    const num = document.createElement('span');
    num.className = 'num';
    num.textContent = String(i + 1);
    slot.append(swatch, num);
    hotbar.append(slot);
    slots.push(slot);
  });

  for (let i = 0; i < SHARD_GOAL; i += 1) {
    const pip = document.createElement('i');
    pips.append(pip);
  }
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
      document.getElementById('end-eyebrow').textContent = won ? 'Run complete' : 'Run lost';
      const heading = document.getElementById('end-title');
      heading.textContent = won ? 'The sky is yours' : 'Lost to the sky';
      heading.className = won ? 'win' : 'lose';
      document.getElementById('end-reason').textContent = reason;
      document.getElementById('end-shards').textContent = `${shards} / ${SHARD_GOAL}`;
      document.getElementById('end-time').textContent = formatTime(time);
      end.classList.remove('hidden');
    },
    hideEnd() {
      end.classList.add('hidden');
    },
    formatTime,
  };

  document.getElementById('start-btn').addEventListener('click', () => handlers.onStart?.());
  document.getElementById('resume-btn').addEventListener('click', () => handlers.onResume?.());
  document.getElementById('again-btn').addEventListener('click', () => handlers.onAgain?.());
  pause.addEventListener('click', (event) => {
    if (event.target === pause) handlers.onResume?.();
  });

  api.setSlot(0);
  api.setShards(0);
  return api;
}
