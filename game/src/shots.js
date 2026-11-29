// The four scenes behind ?shot=sunset|build|glide|night. Every one of them moves the real player,
// aims the real camera, and (for build) edits the real voxel world, so a screenshot is a render of
// the game playing itself rather than a painted backdrop.

import { AIR, BLOCKS, CRYSTAL, DIRT, GRASS, STONE, WOOD } from './blocks.js';
import { EYE } from './player.js';

/** Turns the head toward a world point. */
function lookAtPoint(player, x, y, z) {
  const dx = x - player.pos.x;
  const dy = y - (player.pos.y + EYE);
  const dz = z - player.pos.z;
  player.yaw = Math.atan2(-dx, -dz);
  player.pitch = Math.atan2(dy, Math.hypot(dx, dz));
}

/** A grass block with two clear blocks above it: somewhere a camera can stand without clipping. */
function standingSpot(world, x, z) {
  const height = world.surfaceHeight(x, z);
  if (height < 1) return null;
  if (world.get(x, height, z) !== GRASS) return null;
  if (world.get(x, height + 1, z) !== AIR) return null;
  if (world.get(x, height + 2, z) !== AIR) return null;
  return { x, y: height + 1, z };
}

/** Counts solid blocks in the corridor ahead at head height, used to prefer an open view. */
function corridorBlockage(world, spot, dirX, dirZ, length) {
  let blocked = 0;
  for (let step = 2; step <= length; step += 1) {
    const x = Math.round(spot.x + dirX * step);
    const z = Math.round(spot.z + dirZ * step);
    for (let dy = 0; dy <= 3; dy += 1) {
      if (world.get(x, spot.y + dy, z) !== AIR) blocked += 1;
    }
  }
  return blocked;
}

/** The first standing spot found walking rings outward from a centre. */
function nearestSpot(world, cx, cz, radius = 9, accept = () => true) {
  for (let r = 0; r <= radius; r += 1) {
    const samples = r === 0 ? 1 : Math.max(1, Math.round(r * 6));
    for (let i = 0; i < samples; i += 1) {
      const angle = (i / samples) * Math.PI * 2;
      const spot = standingSpot(
        world,
        Math.round(cx + Math.cos(angle) * r),
        Math.round(cz + Math.sin(angle) * r),
      );
      if (spot !== null && accept(spot)) return spot;
    }
  }
  return null;
}

/** The closest standing spot whose view along (dirX, dirZ) is least blocked. */
function clearestSpot(world, cx, cz, radius, dirX, dirZ, length, accept = () => true) {
  let best = null;
  let bestScore = Infinity;

  for (let r = 0; r <= radius; r += 1) {
    const samples = r === 0 ? 1 : Math.max(1, Math.round(r * 8));
    for (let i = 0; i < samples; i += 1) {
      const angle = (i / samples) * Math.PI * 2;
      const spot = standingSpot(
        world,
        Math.round(cx + Math.cos(angle) * r),
        Math.round(cz + Math.sin(angle) * r),
      );
      if (spot === null || !accept(spot)) continue;

      const score = corridorBlockage(world, spot, dirX, dirZ, length) * 1000 + r;
      if (score < bestScore) {
        bestScore = score;
        best = spot;
      }
    }
  }
  return best;
}

/** Puts the body on a spot with no momentum left over. */
function plantFeet(player, spot) {
  player.pos.set(spot.x + 0.5, spot.y + 0.05, spot.z + 0.5);
  player.vel.set(0, 0, 0);
  player.onGround = true;
}

/** A half-built wall on the home island, one plank freshly knocked out of it. */
function stageBuild(ctx) {
  const { world, player, hud, view, particles } = ctx;
  ctx.setPhase(0.4);
  ctx.setShards(5);
  ctx.select(3);

  const near = nearestSpot(world, world.spawn.x + 3, world.spawn.z + 5, 5);
  const bx = near !== null ? near.x : Math.floor(world.spawn.x);
  const by = near !== null ? near.y : Math.floor(world.spawn.y);
  const bz = near !== null ? near.z : Math.floor(world.spawn.z + 6);

  // Flatten a small yard so the wall and camera have room.
  for (let dx = -3; dx <= 3; dx += 1) {
    for (let dz = -5; dz <= 4; dz += 1) {
      for (let dy = 0; dy <= 4; dy += 1) world.set(bx + dx, by + dy, bz + dz, AIR);
    }
  }

  for (let i = -1; i <= 1; i += 1) {
    world.set(bx + i, by, bz - 3, STONE);
    world.set(bx + i, by + 1, bz - 3, WOOD);
  }
  world.set(bx, by + 2, bz - 3, CRYSTAL);
  world.set(bx + 2, by, bz - 3, WOOD);
  world.set(bx + 2, by + 1, bz - 3, CRYSTAL);
  world.set(bx - 2, by, bz - 2, DIRT);
  world.set(bx - 1, by + 2, bz - 3, WOOD);
  world.set(bx - 1, by + 1, bz - 3, AIR);
  particles.burst(bx - 1, by + 1, bz - 3, BLOCKS[WOOD].color, 20);

  plantFeet(player, { x: bx, y: by, z: bz + 2 });
  player.pos.z = bz + 2.4;
  lookAtPoint(player, bx + 0.3, by + 1.25, bz - 3);

  view.setHighlight({ x: bx, y: by + 1, z: bz - 3, id: WOOD });
  hud.toast('Place wood · break stone', 4000);
  particles.update(0);
}

/** Between the home island and the next one west, canopy open over the cloud sea. */
function stageGlide(ctx) {
  const { world, player, hud, run } = ctx;
  ctx.setPhase(0.468);
  ctx.setShards(7);
  ctx.select(4);

  const home = world.islands[0];
  const westernIslands = world.islands
    .filter((island) => !island.home && island.y < 60)
    .sort((a, b) => a.x - b.x);
  const target = westernIslands[0] ?? home;

  player.pos.set(
    (home.x + target.x) * 0.5,
    Math.max(home.y, target.y) + 15,
    (home.z + target.z) * 0.5,
  );
  player.vel.set(0, -1.4, 0);
  player.onGround = false;
  player.gliding = true;
  lookAtPoint(player, target.x, target.y + 7, target.z);

  hud.setGravity(true);
  hud.setGliding(true);
  hud.toast('Hold Space to glide', 4000);
  run.elapsed = 138;
}

/** A crystal spire on a neighbouring island, seen after sunset. */
function stageNight(ctx) {
  const { world, player, hud, run } = ctx;
  ctx.setPhase(0.665);
  ctx.setShards(9);
  ctx.select(5);

  const candidates = world.spires.filter((spire) => !spire.island.home && spire.height >= 2);
  const spire = candidates[0] ?? world.spires[0];
  if (spire === undefined) return;

  const approachX = spire.x + 8;
  const approachZ = spire.z + 3;
  const dx = spire.x - approachX;
  const dz = spire.z - approachZ;
  const distance = Math.hypot(dx, dz);

  // Keep clear of the other spires so this one reads as a whole silhouette, not a wall of crystal.
  const awayFromSpires = (spot) =>
    world.spires.every((other) => Math.hypot(other.x - spot.x, other.z - spot.z) > 4.5);

  const spot =
    clearestSpot(world, approachX, approachZ, 7, dx / distance, dz / distance, distance, awayFromSpires) ??
    nearestSpot(world, approachX, approachZ, 9, awayFromSpires) ??
    nearestSpot(world, approachX, approachZ, 9) ?? {
      x: approachX,
      y: world.surfaceHeight(approachX, approachZ) + 1,
      z: approachZ,
    };

  plantFeet(player, spot);
  lookAtPoint(player, spire.x + 0.5, spire.y + 1.6, spire.z + 0.5);
  hud.setGravity(true);
  hud.toast('Crystal wakes after sunset', 4200);
  run.elapsed = 206;
}

/** Near the home island's western rim, looking into the setting sun. */
function stageSunset(ctx) {
  const { world, player, hud, run } = ctx;
  ctx.setPhase(0.492);
  ctx.setShards(4);
  ctx.select(1);

  const home = world.islands[0];
  const sunX = -0.95;
  const sunZ = -0.29;

  const spot =
    clearestSpot(world, home.x + 21, home.z - 2, 7, sunX, sunZ, 30) ??
    nearestSpot(world, home.x + 21, home.z - 2, 12) ??
    nearestSpot(world, home.x, home.z, 12);

  if (spot !== null) {
    plantFeet(player, spot);
    lookAtPoint(player, player.pos.x + sunX * 80, player.pos.y + 6, player.pos.z + sunZ * 80);
    hud.setGravity(true);
  }
  run.elapsed = 96;
}

const SCENES = {
  build: stageBuild,
  glide: stageGlide,
  night: stageNight,
  sunset: stageSunset,
};

export function stageShot(name, ctx) {
  const { world, player, hud, view, run } = ctx;

  // Every scene starts from a neutral body state.
  player.vel.set(0, 0, 0);
  player.gliding = false;
  player.onGround = true;
  hud.setGravity(false);
  hud.setGliding(false);
  view.setHighlight(null);
  ctx.select(0);
  run.elapsed = 92;

  const scene = SCENES[name] ?? SCENES.sunset;
  scene(ctx);
}
