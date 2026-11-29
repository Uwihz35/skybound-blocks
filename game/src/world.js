// The sky itself: a chunked voxel volume holding a seed-grown archipelago.
//
// Generation runs in five passes over the island plan — carve the stone lens, paint grass and dirt
// on it, plant trees, raise crystal spires, hang crystal teeth underneath — and only then picks the
// spawn. Around every island is a low-gravity aura column, which is the twist the whole game hangs
// on: inside one, jumps go more than twice as high and falls are slow enough to steer.
//
// Chunks are 16 x 16 x 80 slabs of Uint8Array. A chunk records how many blocks it holds and the
// lowest and highest occupied layer, which lets the mesher skip empty space instead of walking the
// full volume every rebuild.

import { AIR, CRYSTAL, DIRT, GRASS, LEAVES, STONE, WOOD } from './blocks.js';
import { makeFbm2, makeRng } from './random.js';

export const CHUNK = 16;
export const HEIGHT = 80;
// The archipelago never leaves this square of chunks; anything outside reads as open air.
export const MIN_CX = -8;
export const MAX_CX = 7;

const SLAB = CHUNK * CHUNK * HEIGHT;
const chunkId = (cx, cz) => `${cx},${cz}`;
const voxelId = (x, y, z) => `${x},${y},${z}`;
const offsetIn = (lx, lz, y) => (y * CHUNK + lz) * CHUNK + lx;

/** -n .. +n inclusive, ready for for-of. */
function span(radius) {
  const out = [];
  for (let i = -radius; i <= radius; i += 1) out.push(i);
  return out;
}

function blankChunk() {
  return { data: new Uint8Array(SLAB), count: 0, low: HEIGHT, high: -1 };
}

/**
 * Writes one voxel straight into a chunk's array and keeps its counters truthful. Returns whether
 * anything changed.
 */
function putVoxel(chunk, lx, y, lz, id) {
  const at = offsetIn(lx, lz, y);
  const before = chunk.data[at];
  if (before === id) return false;

  chunk.data[at] = id;
  if (before === AIR) {
    chunk.count += 1;
    if (y < chunk.low) chunk.low = y;
    if (y > chunk.high) chunk.high = y;
  } else if (id === AIR) {
    chunk.count -= 1;
  }
  return true;
}

export class World {
  constructor() {
    this.seed = 0;
    this.chunks = new Map();
    this.dirty = new Set();
    this.islands = [];
    this.spires = [];
    this.naturalCrystals = new Set();
    this.crystalVersion = 0;
    this.edits = 0;
    this.spawn = { x: 2.5, y: 60, z: 2.5 };
  }

  setSeed(seed) {
    this.seed = seed >>> 0;
  }

  // ------------------------------------------------------------------ storage

  chunkAt(cx, cz, create = false) {
    const key = chunkId(cx, cz);
    let chunk = this.chunks.get(key);
    if (chunk === undefined && create) {
      chunk = blankChunk();
      this.chunks.set(key, chunk);
    }
    return chunk;
  }

  /** Voxel id at a world coordinate. Outside the built box is air, never an error. */
  get(x, y, z) {
    if (y < 0 || y >= HEIGHT) return AIR;
    const cx = Math.floor(x / CHUNK);
    const cz = Math.floor(z / CHUNK);
    if (cx < MIN_CX || cx > MAX_CX || cz < MIN_CX || cz > MAX_CX) return AIR;
    const chunk = this.chunks.get(chunkId(cx, cz));
    if (chunk === undefined) return AIR;
    return chunk.data[offsetIn(x - cx * CHUNK, z - cz * CHUNK, y)];
  }

  /** Generator write: updates the chunk but not dirtiness or crystal bookkeeping. */
  rawSet(x, y, z, id) {
    if (y < 0 || y >= HEIGHT) return false;
    const cx = Math.floor(x / CHUNK);
    const cz = Math.floor(z / CHUNK);
    if (cx < MIN_CX || cx > MAX_CX || cz < MIN_CX || cz > MAX_CX) return false;
    const chunk = this.chunkAt(cx, cz, true);
    return putVoxel(chunk, x - cx * CHUNK, y, z - cz * CHUNK, id);
  }

  /**
   * A player or scene edit. Marks the chunk and any touched neighbour dirty, forgets the block's
   * natural-crystal status, and counts the edit.
   */
  set(x, y, z, id) {
    if (y < 0 || y >= HEIGHT) return false;
    const cx = Math.floor(x / CHUNK);
    const cz = Math.floor(z / CHUNK);
    if (cx < MIN_CX || cx > MAX_CX || cz < MIN_CX || cz > MAX_CX) return false;

    const chunk = this.chunkAt(cx, cz, true);
    const lx = x - cx * CHUNK;
    const lz = z - cz * CHUNK;
    const before = chunk.data[offsetIn(lx, lz, y)];
    if (!putVoxel(chunk, lx, y, lz, id)) return false;

    if (before === CRYSTAL || id === CRYSTAL) {
      this.crystalVersion += 1;
      this.naturalCrystals.delete(voxelId(x, y, z));
    }

    this.markDirty(cx, cz);
    if (lx === 0) this.markDirty(cx - 1, cz);
    if (lx === CHUNK - 1) this.markDirty(cx + 1, cz);
    if (lz === 0) this.markDirty(cx, cz - 1);
    if (lz === CHUNK - 1) this.markDirty(cx, cz + 1);

    this.edits += 1;
    return true;
  }

  markDirty(cx, cz) {
    if (cx < MIN_CX || cx > MAX_CX || cz < MIN_CX || cz > MAX_CX) return;
    this.dirty.add(chunkId(cx, cz));
  }

  takeDirty() {
    const keys = [...this.dirty];
    this.dirty.clear();
    return keys;
  }

  chunkData(cx, cz) {
    return this.chunks.get(chunkId(cx, cz));
  }

  filledChunks() {
    const keys = [];
    this.chunks.forEach((chunk, key) => {
      if (chunk.count > 0) keys.push(key);
    });
    return keys;
  }

  // ------------------------------------------------------------------ worldgen

  generate(seed) {
    this.setSeed(seed);
    this.chunks.clear();
    this.dirty.clear();
    this.islands = [];
    this.spires = [];
    this.naturalCrystals = new Set();
    this.crystalVersion += 1;

    const rng = makeRng(this.seed ^ 0x51ed270b);
    this.planIslands(rng);

    for (const island of this.islands) this.shapeIsland(island);
    for (const island of this.islands) this.layerIsland(island, rng);
    for (const island of this.islands) this.plantTrees(island, rng);
    for (const island of this.islands) this.growSpires(island, rng);
    for (const island of this.islands) this.hangCrystals(island, rng);

    // The aura is decided once the shape is known, so the HUD and physics agree with it.
    for (const island of this.islands) island.aura = island.r * 1.6;

    this.spawn = this.findSpawn();
    this.clearSpawnPad();
    this.trimSpawnTrees();
  }

  /** One broad home island, a ring of seven, then two small ones floating high overhead. */
  planIslands(rng) {
    const plan = [
      {
        x: 0, y: 46, z: 0,
        r: 31, ryTop: 10, ryBottom: 22,
        home: true, index: 0,
      },
    ];

    for (let i = 0; i < 7; i += 1) {
      const angle = (i / 7) * Math.PI * 2 + (rng() - 0.5) * 0.24;
      const spread = 63 + rng() * 24;
      plan.push({
        x: Math.round(Math.cos(angle) * spread),
        y: Math.round(33 + rng() * 26),
        z: Math.round(Math.sin(angle) * spread),
        r: Math.round(17 + rng() * 9),
        ryTop: 6 + rng() * 4,
        ryBottom: 13 + rng() * 8,
        index: i + 1,
      });
    }

    for (let i = 0; i < 2; i += 1) {
      const angle = rng() * Math.PI * 2;
      const spread = 24 + rng() * 18;
      plan.push({
        x: Math.round(Math.cos(angle) * spread),
        y: Math.round(64 + rng() * 6),
        z: Math.round(Math.sin(angle) * spread),
        r: Math.round(8 + rng() * 4),
        ryTop: 4.5,
        ryBottom: 7 + rng() * 3,
        index: 8 + i,
      });
    }

    this.islands = plan;
  }

  /**
   * Fills the stone lens for one island. A radial disc decides membership, then two noise fields
   * bend the crown up and draw the underside root down into a long tapered point.
   */
  shapeIsland(island) {
    const crest = makeFbm2(this.seed + island.index * 1013, 2);
    const root = makeFbm2(this.seed + island.index * 7919 + 17, 3);
    const reach = Math.ceil(island.r * 1.22);

    for (const dx of span(reach)) {
      for (const dz of span(reach)) {
        const x = island.x + dx;
        const z = island.z + dz;
        const nx = dx / island.r;
        const nz = dz / island.r;
        const warp = (crest(x * 0.052 + 11.3, z * 0.052 + 7.9) - 0.5) * 0.26;
        const radiusSq = (nx * nx + nz * nz) * (1 + warp);
        if (radiusSq > 1.04) continue;

        const drop = Math.max(0, 1 - radiusSq);
        const crownLift = Math.sqrt(drop) * island.ryTop * (0.84 + 0.34 * crest(x * 0.09, z * 0.09));
        const rootPull = Math.pow(drop, 0.82) * island.ryBottom * (0.78 + 0.44 * root(x * 0.075, z * 0.075));

        const top = Math.floor(island.y + crownLift);
        let bottom = Math.ceil(island.y - rootPull);
        if (top - bottom < 2) bottom = top - 2;

        for (let y = Math.max(0, bottom); y <= Math.min(HEIGHT - 1, top); y += 1) {
          this.rawSet(x, y, z, STONE);
        }
      }
    }
  }

  /** Topmost solid voxel in a column, or -1 when the column is empty sky. */
  surfaceHeight(x, z) {
    for (let y = HEIGHT - 1; y >= 0; y -= 1) {
      if (this.get(x, y, z) !== AIR) return y;
    }
    return -1;
  }

  /** Caps every stone column with grass and buries a few layers of dirt beneath it. */
  layerIsland(island, rng) {
    const reach = Math.ceil(island.r * 1.08);
    for (const dx of span(reach)) {
      for (const dz of span(reach)) {
        const x = island.x + dx;
        const z = island.z + dz;
        const top = this.surfaceHeight(x, z);
        if (top < 1) continue;
        if (this.get(x, top, z) !== STONE) continue;

        this.rawSet(x, top, z, GRASS);
        for (let d = 1; d <= 3; d += 1) {
          if (this.get(x, top - d, z) === STONE) this.rawSet(x, top - d, z, DIRT);
        }
        if (rng() < 0.05 && this.get(x, top - 4, z) === STONE) this.rawSet(x, top - 4, z, DIRT);
      }
    }
  }

  /**
   * Surface height for a spot whose 3 x 3 neighbourhood sits within one block of level and has open
   * air above it; false if the ground is rough or already occupied.
   */
  flatEnough(x, z, radius = 1) {
    const height = this.surfaceHeight(x, z);
    if (height < 1) return false;

    for (let ox = -radius; ox <= radius; ox += 1) {
      for (let oz = -radius; oz <= radius; oz += 1) {
        if (Math.abs(this.surfaceHeight(x + ox, z + oz) - height) > 1) return false;
        if (this.get(x + ox, height + 1, z + oz) !== AIR) return false;
      }
    }
    return height;
  }

  /** Trunk plus a round crown, one tree per few blocks of island radius. */
  plantTrees(island, rng) {
    const wanted = Math.max(1, Math.round(island.r / 8));

    for (let i = 0; i < wanted; i += 1) {
      for (let attempt = 0; attempt < 16; attempt += 1) {
        const angle = rng() * Math.PI * 2;
        const distance = Math.sqrt(rng()) * island.r * 0.72;
        const x = island.x + Math.round(Math.cos(angle) * distance);
        const z = island.z + Math.round(Math.sin(angle) * distance);

        const ground = this.flatEnough(x, z);
        if (ground < 1 || this.get(x, ground, z) !== GRASS) continue;
        if (island.home && Math.hypot(x - 2, z - 2) < 7) continue;

        const trunk = 4 + Math.floor(rng() * 3);
        for (let k = 1; k <= trunk; k += 1) this.rawSet(x, ground + k, z, WOOD);

        const crownY = ground + trunk;
        for (let ox = -2; ox <= 2; ox += 1) {
          for (let oz = -2; oz <= 2; oz += 1) {
            for (let oy = -2; oy <= 2; oy += 1) {
              if (ox * ox + oz * oz + oy * oy * 1.15 > 5.6) continue;
              if (this.get(x + ox, crownY + oy, z + oz) === AIR) {
                this.rawSet(x + ox, crownY + oy, z + oz, LEAVES);
              }
            }
          }
        }
        break;
      }
    }
  }

  /** Crystal placed by generation: remembered so it can pay a shard when mined. */
  addNaturalCrystal(x, y, z) {
    this.rawSet(x, y, z, CRYSTAL);
    if (this.get(x, y, z) === CRYSTAL) this.naturalCrystals.add(voxelId(x, y, z));
  }

  /** A short standing crystal, sometimes with a smaller shard leaning off its base. */
  growSpires(island, rng) {
    const wanted = island.home ? 3 : island.r > 14 ? 2 : 1;

    for (let i = 0; i < wanted; i += 1) {
      for (let attempt = 0; attempt < 18; attempt += 1) {
        const angle = rng() * Math.PI * 2;
        const distance = Math.sqrt(rng()) * island.r * 0.62;
        const x = island.x + Math.round(Math.cos(angle) * distance);
        const z = island.z + Math.round(Math.sin(angle) * distance);

        const ground = this.flatEnough(x, z);
        if (ground < 1 || this.get(x, ground, z) !== GRASS) continue;
        if (island.home && Math.hypot(x - 2, z - 2) < 10) continue;

        const height = 2 + Math.floor(rng() * 3);
        for (let k = 1; k <= height; k += 1) this.addNaturalCrystal(x, ground + k, z);
        if (rng() < 0.6) this.addNaturalCrystal(x + 1, ground + 1, z);
        if (rng() < 0.45) this.addNaturalCrystal(x - 1, ground + 1, z);

        this.spires.push({ x, y: ground + 1, z, height, island });
        break;
      }
    }
  }

  /** Crystal teeth under an island, occasionally stepping sideways as they grow downward. */
  hangCrystals(island, rng) {
    const wanted = 5 + Math.floor(rng() * 3);

    for (let i = 0; i < wanted; i += 1) {
      for (let attempt = 0; attempt < 20; attempt += 1) {
        const angle = rng() * Math.PI * 2;
        const distance = island.r * (0.35 + rng() * 0.5);
        const x = island.x + Math.round(Math.cos(angle) * distance);
        const z = island.z + Math.round(Math.sin(angle) * distance);
        if (this.get(x, island.y, z) === AIR) continue;

        let underside = -1;
        for (let y = Math.max(0, island.y); y >= 0; y -= 1) {
          if (this.get(x, y, z) !== AIR) {
            underside = y;
            break;
          }
        }
        if (underside < 2) continue;

        const run = 2 + Math.floor(rng() * 3);
        let cx = x;
        let cz = z;
        for (let k = 1; k <= run; k += 1) {
          if (this.get(cx, underside - k, cz) !== AIR) break;
          this.addNaturalCrystal(cx, underside - k, cz);
          if (k < run && rng() < 0.35) {
            cx += rng() < 0.5 ? -1 : 1;
            cz += rng() < 0.5 ? -1 : 1;
          }
        }
        break;
      }
    }
  }

  findSpawn() {
    const x = 2;
    const z = 2;
    const height = this.surfaceHeight(x, z);
    return { x: x + 0.5, y: height < 1 ? 60 : height + 1.05, z: z + 0.5 };
  }

  /** Levels the spawn block and clears five blocks of headroom over a 3 x 3 pad. */
  clearSpawnPad() {
    const sx = Math.floor(this.spawn.x);
    const sz = Math.floor(this.spawn.z);
    const ground = this.surfaceHeight(sx, sz);
    if (ground < 1) return;

    this.rawSet(sx, ground, sz, GRASS);
    for (let dx = -1; dx <= 1; dx += 1) {
      for (let dz = -1; dz <= 1; dz += 1) {
        for (let dy = 1; dy <= 5; dy += 1) this.rawSet(sx + dx, ground + dy, sz + dz, AIR);
      }
    }
    this.spawn = { x: sx + 0.5, y: ground + 1.05, z: sz + 0.5 };
  }

  /** Removes trunk or leaves that ended up over the spawn clearing. */
  trimSpawnTrees() {
    const sx = Math.floor(this.spawn.x);
    const sz = Math.floor(this.spawn.z);
    const eye = Math.round(this.spawn.y);

    for (let dx = -3; dx <= 3; dx += 1) {
      for (let dz = -3; dz <= 3; dz += 1) {
        for (let dy = 2; dy <= 9; dy += 1) {
          const y = eye + dy;
          const id = this.get(sx + dx, y, sz + dz);
          if (id === LEAVES || id === WOOD) this.rawSet(sx + dx, y, sz + dz, AIR);
        }
      }
    }
  }

  // ------------------------------------------------------------------ queries

  /**
   * Island gravity wells are 1.6 radii wide, starting just below the root and ending a little above
   * the tallest crown, so a glide from one island toward the next stays inside somebody's aura.
   */
  lowGravityAt(x, y, z) {
    for (let i = 0; i < this.islands.length; i += 1) {
      const island = this.islands[i];
      const dx = x - island.x;
      const dz = z - island.z;
      if (dx * dx + dz * dz > island.aura * island.aura) continue;
      if (y > island.y + island.ryTop * 2.1) continue;
      if (y < island.y - island.ryBottom * 1.45) continue;
      return true;
    }
    return false;
  }

  /**
   * Amanatides-Woo voxel traversal. Returns the first solid cell, the face normal that was crossed
   * to enter it, and stops as soon as the next boundary lies beyond maxDistance.
   */
  raycast(origin, direction, maxDistance = 6.5) {
    let x = Math.floor(origin.x);
    let y = Math.floor(origin.y);
    let z = Math.floor(origin.z);

    const stepX = direction.x > 0 ? 1 : -1;
    const stepY = direction.y > 0 ? 1 : -1;
    const stepZ = direction.z > 0 ? 1 : -1;

    const deltaX = direction.x === 0 ? Infinity : Math.abs(1 / direction.x);
    const deltaY = direction.y === 0 ? Infinity : Math.abs(1 / direction.y);
    const deltaZ = direction.z === 0 ? Infinity : Math.abs(1 / direction.z);

    let nextX = direction.x === 0
      ? Infinity
      : (stepX > 0 ? x + 1 - origin.x : origin.x - x) * deltaX;
    let nextY = direction.y === 0
      ? Infinity
      : (stepY > 0 ? y + 1 - origin.y : origin.y - y) * deltaY;
    let nextZ = direction.z === 0
      ? Infinity
      : (stepZ > 0 ? z + 1 - origin.z : origin.z - z) * deltaZ;

    let nx = 0;
    let ny = 1;
    let nz = 0;

    for (let guard = 0; guard < 512; guard += 1) {
      if (y >= 0 && y < HEIGHT) {
        const id = this.get(x, y, z);
        if (id !== AIR) return { x, y, z, id, nx, ny, nz };
      }

      if (nextX <= nextY && nextX <= nextZ) {
        if (nextX > maxDistance) break;
        x += stepX;
        nextX += deltaX;
        nx = -stepX;
        ny = 0;
        nz = 0;
      } else if (nextY <= nextZ) {
        if (nextY > maxDistance) break;
        y += stepY;
        nextY += deltaY;
        nx = 0;
        ny = -stepY;
        nz = 0;
      } else {
        if (nextZ > maxDistance) break;
        z += stepZ;
        nextZ += deltaZ;
        nx = 0;
        ny = 0;
        nz = -stepZ;
      }
    }
    return null;
  }

  isNaturalCrystal(x, y, z) {
    return this.naturalCrystals.has(voxelId(x, y, z));
  }

  /** Centres of still-present natural crystals that touch open air, for the night halo points. */
  crystalPoints() {
    const points = [];
    this.naturalCrystals.forEach((key) => {
      const [x, y, z] = key.split(',').map(Number);
      if (this.get(x, y, z) !== CRYSTAL) return;

      const exposed =
        this.get(x + 1, y, z) === AIR ||
        this.get(x - 1, y, z) === AIR ||
        this.get(x, y + 1, z) === AIR ||
        this.get(x, y - 1, z) === AIR ||
        this.get(x, y, z + 1) === AIR ||
        this.get(x, y, z - 1) === AIR;

      if (exposed) points.push([x, y, z]);
    });
    return points;
  }
}

export function createWorld(seed) {
  const world = new World();
  world.generate(seed);
  return world;
}
