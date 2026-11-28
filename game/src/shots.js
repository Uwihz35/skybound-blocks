// The four screenshot scenes behind ?shot=sunset|build|glide|night. Each one places the real player
// and camera, and the build scene edits the real voxel world and throws real block chips, so every
// capture is a render of the game's own code rather than a posed painting.
import { AIR, BLOCKS, CRYSTAL, DIRT, GRASS, STONE, WOOD } from './blocks.js';
import { EYE } from './player.js';

function lookAt(player, x, y, z) {
  const eyeY = player.pos.y + EYE;
  const dx = x - player.pos.x;
  const dy = y - eyeY;
  const dz = z - player.pos.z;
  player.yaw = Math.atan2(-dx, -dz);
  player.pitch = Math.atan2(dy, Math.hypot(dx, dz));
}

/** A nearby column of grass with two clear blocks above it, for placing the camera cleanly. */
function isGrassSpot(world, x, z) {
  const h = world.surfaceHeight(x, z);
  if (h < 1) return null;
  if (world.get(x, h, z) !== GRASS) return null;
  if (world.get(x, h + 1, z) !== AIR || world.get(x, h + 2, z) !== AIR) return null;
  return { x, y: h + 1, z };
}

function findGrassSpot(world, cx, cz, radius = 9) {
  for (let r = 0; r <= radius; r += 1) {
    const steps = r === 0 ? 1 : Math.max(1, Math.round(r * 6));
    for (let i = 0; i < steps; i += 1) {
      const a = (i / steps) * Math.PI * 2;
      const spot = isGrassSpot(world, Math.round(cx + Math.cos(a) * r), Math.round(cz + Math.sin(a) * r));
      if (spot) return spot;
    }
  }
  return null;
}

/** How many blocks above the ground block the view along a direction. */
function blockedAhead(world, spot, dirX, dirZ, len) {
  let blocked = 0;
  for (let d = 2; d <= len; d += 1) {
    const x = Math.round(spot.x + dirX * d);
    const z = Math.round(spot.z + dirZ * d);
    for (let dy = 0; dy <= 3; dy += 1) {
      if (world.get(x, spot.y + dy, z) !== AIR) blocked += 1;
    }
  }
  return blocked;
}

function bestSpot(world, cx, cz, radius, dirX, dirZ, len) {
  let best = null;
  let bestScore = Infinity;
  for (let r = 0; r <= radius; r += 1) {
    const steps = r === 0 ? 1 : Math.max(1, Math.round(r * 8));
    for (let i = 0; i < steps; i += 1) {
      const a = (i / steps) * Math.PI * 2;
      const spot = isGrassSpot(world, Math.round(cx + Math.cos(a) * r), Math.round(cz + Math.sin(a) * r));
      if (!spot) continue;
      const score = blockedAhead(world, spot, dirX, dirZ, len) * 1000 + r;
      if (score < bestScore) {
        bestScore = score;
        best = spot;
      }
    }
  }
  return best;
}

function stand(player, spot) {
  player.pos.set(spot.x + 0.5, spot.y + 0.05, spot.z + 0.5);
  player.vel.set(0, 0, 0);
  player.onGround = true;
}

export function stageShot(name, ctx) {
  const { world, player, hud, view, particles, run } = ctx;
  player.vel.set(0, 0, 0);
  player.gliding = false;
  player.onGround = true;
  hud.setGravity(false);
  hud.setGliding(false);
  view.setHighlight(null);
  ctx.select(0);
  run.elapsed = 92;

  if (name === 'build') {
    ctx.setPhase(0.4);
    ctx.setShards(5);
    ctx.select(3);

    const spot = findGrassSpot(world, world.spawn.x + 3, world.spawn.z + 5, 5) ?? {
      x: Math.floor(world.spawn.x),
      y: Math.floor(world.spawn.y),
      z: Math.floor(world.spawn.z + 6),
    };
    const bx = spot.x;
    const bz = spot.z;
    const by = spot.y;
    for (let dx = -3; dx <= 3; dx += 1) {
      for (let dz = -5; dz <= 4; dz += 1) {
        for (let dy = 0; dy <= 4; dy += 1) world.set(bx + dx, by + dy, bz + dz, AIR);
      }
    }

    // A wall and a short tower, then one plank knocked out with real chips flying.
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

    stand(player, { x: bx, y: by, z: bz + 2 });
    player.pos.z = bz + 2.4;
    lookAt(player, bx + 0.3, by + 1.25, bz - 3);
    view.setHighlight({ x: bx, y: by + 1, z: bz - 3, id: WOOD });
    hud.toast('Place wood · break stone', 4000);
    particles.update(0);
    return;
  }

  if (name === 'glide') {
    ctx.setPhase(0.468);
    ctx.setShards(7);
    ctx.select(4);
    const home = world.islands[0];
    const west = world.islands
      .filter((island) => !island.home && island.y < 60)
      .sort((a, b) => a.x - b.x)[0];
    const target = west ?? home;
    player.pos.set((home.x + target.x) * 0.5, Math.max(home.y, target.y) + 15, (home.z + target.z) * 0.5);
    player.vel.set(0, -1.4, 0);
    player.onGround = false;
    player.gliding = true;
    lookAt(player, target.x, target.y + 7, target.z);
    hud.setGravity(true);
    hud.setGliding(true);
    hud.toast('Hold Space to glide', 4000);
    run.elapsed = 138;
    return;
  }

  if (name === 'night') {
    ctx.setPhase(0.665);
    ctx.setShards(9);
    ctx.select(5);
    const spires = world.spires.filter((spire) => !spire.island.home && spire.height >= 2);
    const spire = spires[0] ?? world.spires[0];
    if (spire) {
      const dirX = spire.x - (spire.x + 8);
      const dirZ = spire.z - (spire.z + 3);
      const len = Math.hypot(dirX, dirZ);
      const spot =
        bestSpot(world, spire.x + 8, spire.z + 3, 5, dirX / len, dirZ / len, len) ??
        findGrassSpot(world, spire.x + 8, spire.z + 3, 7) ?? {
          x: spire.x + 8,
          y: world.surfaceHeight(spire.x + 8, spire.z + 3) + 1,
          z: spire.z + 3,
        };
      stand(player, spot);
      lookAt(player, spire.x + 0.5, spire.y + 1.6, spire.z + 0.5);
      hud.setGravity(true);
      hud.toast('Crystal wakes after sunset', 4200);
      run.elapsed = 206;
    }
    return;
  }

  // sunset (default): near the spawn island's rim, looking west into the setting sun.
  ctx.setPhase(0.492);
  ctx.setShards(4);
  ctx.select(1);
  const home = world.islands[0];
  const sun = { x: -0.95, z: -0.29 };
  const spot =
    bestSpot(world, home.x + 21, home.z - 2, 7, sun.x, sun.z, 30) ??
    findGrassSpot(world, home.x + 21, home.z - 2, 12) ??
    findGrassSpot(world, home.x, home.z, 12);
  if (spot) {
    stand(player, spot);
    lookAt(player, player.pos.x + sun.x * 80, player.pos.y + 6, player.pos.z + sun.z * 80);
    hud.setGravity(true);
  }
  run.elapsed = 96;
}
