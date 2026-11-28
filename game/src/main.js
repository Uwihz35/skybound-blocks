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
const params = new URLSearchParams(window.location.search);
const shotName = params.get('shot');
const isShot = Boolean(shotName);
const seedParam = Number.parseInt(params.get('seed') ?? '', 10);
const seed = Number.isFinite(seedParam) ? seedParam : Math.floor(Math.random() * 1e9);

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

const tmpEye = new THREE.Vector3();
const tmpDir = new THREE.Vector3();
let last = performance.now();
let visualTime = 0;
let firstFrame = true;
let shotFrames = 0;
let wasGliding = false;

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

// ---------------------------------------------------------------- modes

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
  hud.showHud(true);
  hud.setShards(run.shards);
  hud.setSlot(run.selected);
  hud.setGravity(false);
  hud.setGliding(false);
  run.mode = 'play';
  wasGliding = false;
  if (!isShot) {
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
  if (isShot) return;
  if (locked) {
    if (run.mode === 'paused') {
      hud.showPause(false);
      run.mode = 'play';
    }
  } else if (run.mode === 'play') {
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

function breakBlock(hit) {
  const id = world.get(hit.x, hit.y, hit.z);
  if (!id) return false;
  const natural = id === CRYSTAL && world.isNaturalCrystal(hit.x, hit.y, hit.z);
  if (!world.set(hit.x, hit.y, hit.z, 0)) return false;
  particles.burst(hit.x, hit.y, hit.z, BLOCKS[id].color);
  audio.breakBlock(id);
  if (natural) {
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

// ---------------------------------------------------------------- loop

function updateTitle(dt, time) {
  const home = world.islands[0];
  const angle = 0.66 + Math.sin(time * 0.05) * 0.12;
  const radius = 52;
  view.camera.position.set(
    home.x + Math.cos(angle) * radius,
    home.y + 13 + Math.sin(time * 0.09) * 1.4,
    home.z + Math.sin(angle) * radius,
  );
  view.camera.lookAt(home.x - 18, home.y + 8, home.z - 9);
}

function updatePlay(dt) {
  const actions = input.consume();
  player.yaw -= actions.lookX * 0.0023;
  player.pitch = clamp(player.pitch - actions.lookY * 0.0023, -1.5, 1.5);
  if (actions.slot >= 0) {
    run.selected = actions.slot;
    hud.setSlot(run.selected);
  }
  if (actions.wheel) {
    run.selected = (run.selected + actions.wheel + HOTBAR.length) % HOTBAR.length;
    hud.setSlot(run.selected);
  }

  player.update(dt, actions);
  if (player.gliding && !wasGliding) audio.glide();
  wasGliding = player.gliding;
  hud.setGliding(player.gliding);
  hud.setGravity(player.inAura);
  player.applyCamera(view.camera, visualTime);

  run.elapsed += dt;
  run.phase = (run.phase + dt / DAY_LENGTH) % 1;

  player.eye(tmpEye);
  view.camera.getWorldDirection(tmpDir);
  const hit = world.raycast(tmpEye, tmpDir, REACH);
  view.setHighlight(hit);
  if (actions.break && hit) breakBlock(hit);
  if (actions.place && hit) placeBlock(hit);

  if (player.pos.y < VOID_Y) lose('You fell into the endless sky.');
}

function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min((now - last) / 1000, 0.05);
  last = now;
  visualTime += dt;

  if (isShot) {
    // staged scene: the camera and world are fixed, nothing simulates
  } else if (run.mode === 'title') {
    updateTitle(dt, visualTime);
  } else if (run.mode === 'play') {
    updatePlay(dt);
  } else if (run.mode === 'paused') {
    input.clear();
  }

  const skyState = sky.update(run.phase, visualTime, view.camera);
  view.applySky(skyState);
  view.setTime(visualTime);
  clouds.update(isShot ? 0.016 : dt, skyState);
  if (!isShot) particles.update(dt);
  view.sync(world);
  view.updateGlow(world, skyState.night);
  view.render();

  if (firstFrame) {
    hud.hideBoot();
    firstFrame = false;
  }
  if (isShot && !window.__shotReady) {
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

if (isShot) {
  hud.showTitle(false);
  hud.showHud(true);
  hud.setSlot(0);
  run.mode = 'play';
  stageShot(shotName, shotContext);
  player.applyCamera(view.camera, 0);
}

function aimHit() {
  player.applyCamera(view.camera, 0);
  player.eye(tmpEye);
  view.camera.getWorldDirection(tmpDir);
  return world.raycast(tmpEye, tmpDir, REACH);
}

if (params.has('debug') || isShot) {
  window.__THREE = THREE;
  window.__debug = {
    run,
    world,
    player,
    view,
    hud,
    position: () => ({ x: player.pos.x, y: player.pos.y, z: player.pos.z }),
    soul: () => ({ yaw: player.yaw, pitch: player.pitch, gliding: player.gliding, grounded: player.onGround }),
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
