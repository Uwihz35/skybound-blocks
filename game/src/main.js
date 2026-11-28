// Boot and the one loop. It owns the run state (title, play, paused, won, lost), the day clock, block
// edits and the shard goal. Rendering, world data, input and HUD each live in their own module.
//
// ?seed=N fixes the world. ?shot=sunset|build|glide|night stages that screenshot scene and sets
// window.__shotReady once two frames are painted. ?debug=1 exposes window.__debug for play-testing.
import * as THREE from '../vendor/three.module.min.js';
import { BLOCKS, CRYSTAL, HOTBAR, SHARD_GOAL } from './blocks.js';
import { createAtlas, createCloudTexture, createGlowTexture } from './textures.js';
import { createWorld } from './world.js';
import { createPlayer } from './player.js';
import { createView } from './view.js';
import { createSky } from './sky.js';
import { createClouds } from './clouds.js';
import { createHud } from './hud.js';
import { createInput } from './input.js';
import { createAudio } from './audio.js';
import { createParticles } from './particles.js';
import { stageShot } from './shots.js';

const DAY_LENGTH = 480;
const START_PHASE = 0.34;
const REACH = 6.4;
const VOID_Y = -12;
const TITLE_ORBIT = 52;
const TITLE_HEIGHT = 13;
const MAX_STEP = 0.05;

const query = new URLSearchParams(window.location.search);
const shotMode = Boolean(query.get('shot'));
const shotName = query.get('shot');
const seedArg = Number.parseInt(query.get('seed') ?? '', 10);
const seed = Number.isFinite(seedArg) ? seedArg : Math.floor(Math.random() * 1e9);

// ---------------------------------------------------------------- construction

const canvas = document.getElementById('game');
const atlas = createAtlas();
const view = createView(canvas, atlas);
const sky = createSky();
view.scene.add(sky.group);
const clouds = createClouds(createCloudTexture());
view.scene.add(clouds.group);
view.createGlow(createGlowTexture());

const world = createWorld(seed);
const particles = createParticles(view.scene);
const audio = createAudio();
const player = createPlayer(world);
view.camera.add(player.glider);

const run = { mode: 'title', shards: 0, elapsed: 0, selected: 0, phase: 0.492, seed };
const input = createInput(canvas, { onLockChange, onCanvasClick });
const hud = createHud(atlas, { onStart, onResume, onAgain });

view.buildWorld(world);
player.spawn();
hud.setSlot(0);
hud.setShards(0);
hud.setGravity(false);
hud.setGliding(false);

const aimEye = new THREE.Vector3();
const aimDir = new THREE.Vector3();
let lastFrame = performance.now();
let visualTime = 0;
let firstFrame = true;
let shotFrames = 0;
let wasGliding = false;

const clamp = (value, lo, hi) => Math.max(lo, Math.min(hi, value));

// ---------------------------------------------------------------- run state

/** Puts the HUD back into the state a fresh run starts in. */
function resetHud() {
  hud.showHud(true);
  hud.setShards(run.shards);
  hud.setSlot(run.selected);
  hud.setGravity(false);
  hud.setGliding(false);
}

function onStart() {
  audio.enable();
  startRun(false);
}

function onAgain() {
  audio.enable();
  startRun(true);
}

function startRun(freshWorld) {
  if (freshWorld) {
    run.seed = Math.floor(Math.random() * 1e9);
    world.generate(run.seed);
    view.buildWorld(world);
    run.shards = 0;
    run.elapsed = 0;
    run.selected = 0;
    player.spawn();
    hud.hideEnd();
  }

  run.phase = START_PHASE;
  audio.enable();
  input.clear();
  hud.showTitle(false);
  hud.showPause(false);
  resetHud();
  run.mode = 'play';
  wasGliding = false;

  if (!shotMode) {
    input.requestLock();
    hud.toast('Low gravity: jump high, hold Space in the air to glide', 3600);
  }
}

function resumeRun() {
  if (run.mode !== 'paused') return;
  input.clear();
  hud.showPause(false);
  run.mode = 'play';
  input.requestLock();
}

function onResume() {
  resumeRun();
}

function onCanvasClick() {
  if (run.mode === 'play' && !input.isLocked()) input.requestLock();
}

function onLockChange(locked) {
  if (shotMode) return;

  if (locked) {
    if (run.mode === 'paused') {
      hud.showPause(false);
      run.mode = 'play';
    }
    return;
  }

  if (run.mode === 'play') {
    run.mode = 'paused';
    input.clear();
    hud.setGliding(false);
    hud.showPause(true);
  }
}

function win() {
  run.mode = 'won';
  input.unlock();
  hud.setGliding(false);
  hud.setGravity(false);
  hud.showEnd({
    won: true,
    reason: 'Every shard the sky was hiding is yours. The islands keep their light.',
    shards: run.shards,
    time: run.elapsed,
  });
  audio.win();
}

function lose(reason) {
  if (run.mode !== 'play') return;
  run.mode = 'lost';
  input.unlock();
  hud.setGliding(false);
  hud.setGravity(false);
  hud.showEnd({ won: false, reason, shards: run.shards, time: run.elapsed });
  audio.lose();
}

// ---------------------------------------------------------------- edits

/** Removes the aimed block; a natural crystal pays a shard and may end the run. */
function breakBlock(hit) {
  const id = world.get(hit.x, hit.y, hit.z);
  if (!id) return false;

  const isShard = id === CRYSTAL && world.isNaturalCrystal(hit.x, hit.y, hit.z);
  if (!world.set(hit.x, hit.y, hit.z, 0)) return false;

  particles.burst(hit.x, hit.y, hit.z, BLOCKS[id].color);
  audio.breakBlock(id);

  if (isShard) {
    run.shards += 1;
    hud.setShards(run.shards);
    audio.shard();
    if (run.shards >= SHARD_GOAL) {
      win();
    } else {
      hud.toast(`Sky shard ${run.shards} / ${SHARD_GOAL}`);
    }
  }
  return true;
}

/** Places the selected hotbar block against the aimed face, never inside the player. */
function placeBlock(hit) {
  const id = HOTBAR[run.selected];
  const x = hit.x + hit.nx;
  const y = hit.y + hit.ny;
  const z = hit.z + hit.nz;

  if (world.get(x, y, z) !== 0) return false;
  if (player.overlapsBlock(x, y, z)) return false;
  if (!world.set(x, y, z, id)) return false;

  particles.burst(x, y, z, BLOCKS[id].color, 4);
  audio.place();
  return true;
}

// ---------------------------------------------------------------- per mode

/** Title screen: a slow orbit around the home island, always looking back at it. */
function updateTitle(time) {
  const home = world.islands[0];
  const angle = 0.66 + Math.sin(time * 0.05) * 0.12;
  view.camera.position.set(
    home.x + Math.cos(angle) * TITLE_ORBIT,
    home.y + TITLE_HEIGHT + Math.sin(time * 0.09) * 1.4,
    home.z + Math.sin(angle) * TITLE_ORBIT,
  );
  view.camera.lookAt(home.x - 18, home.y + 8, home.z - 9);
}

function turnCamera(actions) {
  player.yaw -= actions.lookX * 0.0023;
  player.pitch = clamp(player.pitch - actions.lookY * 0.0023, -1.5, 1.5);
}

function chooseSlot(actions) {
  if (actions.slot >= 0) {
    run.selected = actions.slot;
    hud.setSlot(run.selected);
  }
  if (actions.wheel) {
    const total = HOTBAR.length;
    run.selected = (run.selected + actions.wheel + total) % total;
    hud.setSlot(run.selected);
  }
}

function updatePlay(dt) {
  const actions = input.consume();
  turnCamera(actions);
  chooseSlot(actions);

  player.update(dt, actions);
  if (player.gliding && !wasGliding) audio.glide();
  wasGliding = player.gliding;
  hud.setGliding(player.gliding);
  hud.setGravity(player.inAura);
  player.applyCamera(view.camera, visualTime);

  run.elapsed += dt;
  run.phase = (run.phase + dt / DAY_LENGTH) % 1;

  player.eye(aimEye);
  view.camera.getWorldDirection(aimDir);
  const hit = world.raycast(aimEye, aimDir, REACH);
  view.setHighlight(hit);
  if (actions.break && hit) breakBlock(hit);
  if (actions.place && hit) placeBlock(hit);

  if (player.pos.y < VOID_Y) lose('You fell into the endless sky.');
}

// ---------------------------------------------------------------- frames

function frame(now) {
  requestAnimationFrame(frame);

  const dt = Math.min((now - lastFrame) / 1000, MAX_STEP);
  lastFrame = now;
  visualTime += dt;

  if (!shotMode) {
    switch (run.mode) {
      case 'title':
        updateTitle(visualTime);
        break;
      case 'play':
        updatePlay(dt);
        break;
      case 'paused':
        input.clear();
        break;
      default:
        break;
    }
  }

  const skyState = sky.update(run.phase, visualTime, view.camera);
  view.applySky(skyState);
  view.setTime(visualTime);
  clouds.update(shotMode ? 0.016 : dt, skyState);
  if (!shotMode) particles.update(dt);
  view.sync(world);
  view.updateGlow(world, skyState.night);
  view.render();

  if (firstFrame) {
    hud.hideBoot();
    firstFrame = false;
  }

  if (shotMode && !window.__shotReady) {
    shotFrames += 1;
    if (shotFrames >= 2) window.__shotReady = true;
  }
}

// ---------------------------------------------------------------- staged shots

const shotContext = {
  world,
  player,
  run,
  hud,
  view,
  particles,
  camera: view.camera,
  setPhase: (phase) => {
    run.phase = phase;
  },
  select: (index) => {
    run.selected = index;
    hud.setSlot(index);
  },
  setShards: (count) => {
    run.shards = count;
    hud.setShards(count);
  },
};

if (shotMode) {
  hud.showTitle(false);
  hud.showHud(true);
  hud.setSlot(0);
  run.mode = 'play';
  stageShot(shotName, shotContext);
  player.applyCamera(view.camera, 0);
}

/** Re-aims from the body and returns what the crosshair is on right now. */
function aimHit() {
  player.applyCamera(view.camera, 0);
  player.eye(aimEye);
  view.camera.getWorldDirection(aimDir);
  return world.raycast(aimEye, aimDir, REACH);
}

if (query.has('debug') || shotMode) {
  window.__THREE = THREE;
  window.__debug = {
    run,
    world,
    player,
    view,
    hud,
    position: () => ({ x: player.pos.x, y: player.pos.y, z: player.pos.z }),
    soul: () => ({
      yaw: player.yaw,
      pitch: player.pitch,
      gliding: player.gliding,
      grounded: player.onGround,
    }),
    setPhase: (phase) => {
      run.phase = phase;
    },
    teleport: (x, y, z) => {
      player.pos.set(x, y, z);
      player.vel.set(0, 0, 0);
      player.applyCamera(view.camera, 0);
    },
    look: (yaw, pitch) => {
      player.yaw = yaw;
      player.pitch = pitch;
      player.applyCamera(view.camera, 0);
    },
    aim: () => aimHit(),
    breakAhead: () => {
      const hit = aimHit();
      return hit ? breakBlock(hit) : null;
    },
    placeAhead: () => {
      const hit = aimHit();
      return hit ? placeBlock(hit) : null;
    },
    mode: () => run.mode,
  };
}

requestAnimationFrame(frame);
