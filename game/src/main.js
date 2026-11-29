// Boot and the single frame loop. This module owns the run (title, play, paused, won, lost), the
// day clock, the shard goal and every world edit. Everything else — rendering, voxels, input, HUD,
// sky, sound — lives in its own file with a narrow interface.
//
// URL options:
//   ?seed=N                    build that world instead of a random one
//   ?shot=sunset|build|glide|night   stage a screenshot scene; sets window.__shotReady in two frames
//   ?debug=1                   expose window.__debug for the play-test harness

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

const SECONDS_PER_DAY = 480;
const START_PHASE = 0.34;
const REACH = 6.4;
const VOID_FLOOR = -12;
const TITLE_ORBIT = 52;
const TITLE_LIFT = 13;
const MAX_FRAME = 0.05;
const MOUSE_SENSITIVITY = 0.0023;

const params = new URLSearchParams(window.location.search);
const shotMode = params.has('shot');
const shotName = params.get('shot');
const seedParam = Number.parseInt(params.get('seed') ?? '', 10);
const initialSeed = Number.isFinite(seedParam) ? seedParam : Math.floor(Math.random() * 1e9);

// ------------------------------------------------------------------ build the world once

const canvas = document.getElementById('game');
const atlas = createAtlas();
const view = createView(canvas, atlas);

const sky = createSky();
view.scene.add(sky.group);

const clouds = createClouds(createCloudTexture());
view.scene.add(clouds.group);

view.createGlow(createGlowTexture());

const world = createWorld(initialSeed);
const particles = createParticles(view.scene);
const audio = createAudio();
const player = createPlayer(world);
view.camera.add(player.glider);

const run = { mode: 'title', shards: 0, elapsed: 0, selected: 0, phase: 0.492, seed: initialSeed };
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
let previousFrame = performance.now();
let visualTime = 0;
let firstFrame = true;
let shotFrames = 0;
let wasGliding = false;

const clamp = (value, lo, hi) => Math.max(lo, Math.min(hi, value));

// ------------------------------------------------------------------ state changes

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

/** Enters play. A fresh run also throws away the old world and grows a new one. */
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

function onResume() {
  if (run.mode !== 'paused') return;
  input.clear();
  hud.showPause(false);
  run.mode = 'play';
  input.requestLock();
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

  // Losing the pointer mid-run means the player reached for Escape: show the pause panel.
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

// ------------------------------------------------------------------ world edits

/** Removes the aimed block. A natural crystal pays a shard and may end the run. */
function breakBlock(hit) {
  const id = world.get(hit.x, hit.y, hit.z);
  if (id === 0) return false;

  const paysShard = id === CRYSTAL && world.isNaturalCrystal(hit.x, hit.y, hit.z);
  if (!world.set(hit.x, hit.y, hit.z, 0)) return false;

  particles.burst(hit.x, hit.y, hit.z, BLOCKS[id].color);
  audio.breakBlock(id);

  if (paysShard) {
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

/** Places the selected block against the aimed face, but never inside the player's body. */
function placeBlock(hit) {
  const x = hit.x + hit.nx;
  const y = hit.y + hit.ny;
  const z = hit.z + hit.nz;

  if (world.get(x, y, z) !== 0) return false;
  if (player.overlapsBlock(x, y, z)) return false;

  const id = HOTBAR[run.selected];
  if (!world.set(x, y, z, id)) return false;

  particles.burst(x, y, z, BLOCKS[id].color, 4);
  audio.place();
  return true;
}

// ------------------------------------------------------------------ per-mode updates

/** Title screen: a slow orbit that keeps the home island and its ring in view. */
function updateTitle(time) {
  const home = world.islands[0];
  const angle = 0.66 + Math.sin(time * 0.05) * 0.12;

  view.camera.position.set(
    home.x + Math.cos(angle) * TITLE_ORBIT,
    home.y + TITLE_LIFT + Math.sin(time * 0.09) * 1.4,
    home.z + Math.sin(angle) * TITLE_ORBIT,
  );
  view.camera.lookAt(home.x - 18, home.y + 8, home.z - 9);
}

function turnCamera(actions) {
  player.yaw -= actions.lookX * MOUSE_SENSITIVITY;
  player.pitch = clamp(player.pitch - actions.lookY * MOUSE_SENSITIVITY, -1.5, 1.5);
}

function chooseSlot(actions) {
  if (actions.slot >= 0) {
    run.selected = actions.slot;
    hud.setSlot(run.selected);
  }
  if (actions.wheel !== 0) {
    const count = HOTBAR.length;
    run.selected = (run.selected + actions.wheel + count) % count;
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
  run.phase = (run.phase + dt / SECONDS_PER_DAY) % 1;

  player.eye(aimEye);
  view.camera.getWorldDirection(aimDir);
  const hit = world.raycast(aimEye, aimDir, REACH);
  view.setHighlight(hit);

  if (actions.break && hit !== null) breakBlock(hit);
  if (actions.place && hit !== null) placeBlock(hit);

  if (player.pos.y < VOID_FLOOR) lose('You fell into the endless sky.');
}

// ------------------------------------------------------------------ the loop

function frame(now) {
  requestAnimationFrame(frame);

  const dt = Math.min((now - previousFrame) / 1000, MAX_FRAME);
  previousFrame = now;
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

// ------------------------------------------------------------------ staged screenshots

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

// ------------------------------------------------------------------ debug surface

/** Re-aims from the body and returns whatever the crosshair is on. */
function aimHit() {
  player.applyCamera(view.camera, 0);
  player.eye(aimEye);
  view.camera.getWorldDirection(aimDir);
  return world.raycast(aimEye, aimDir, REACH);
}

if (params.has('debug') || shotMode) {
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
      return hit === null ? null : breakBlock(hit);
    },
    placeAhead: () => {
      const hit = aimHit();
      return hit === null ? null : placeBlock(hit);
    },
    mode: () => run.mode,
  };
}

requestAnimationFrame(frame);
