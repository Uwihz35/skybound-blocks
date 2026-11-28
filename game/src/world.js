// The sky: a chunked voxel field with a cluster of floating islands grown from a seed. Islands are
// lenses of stone with grass on top, trees, crystal spires, and crystal teeth hanging underneath; the
// space around each island is a low-gravity aura, which is what makes the jump and the glide work.
import { AIR, CRYSTAL, DIRT, GRASS, LEAVES, STONE, WOOD } from './blocks.js';
import { makeFbm2, makeRng } from './random.js';

export const CHUNK = 16;
export const HEIGHT = 80;
export const MIN_CX = -8;
export const MAX_CX = 7;

const CHUNK_VOLUME = CHUNK * CHUNK * HEIGHT;
const chunkKey = (cx, cz) => `${cx},${cz}`;
const cellKey = (x, y, z) => `${x},${y},${z}`;
const cellIndex = (lx, lz, y) => (y * CHUNK + lz) * CHUNK + lx;

/** Inclusive offsets from -radius to +radius, so a square scan is just two nested for-of loops. */
function squareOffsets(radius) {
  const offsets = [];
  for (let i = -radius; i <= radius; i += 1) offsets.push(i);
  return offsets;
}

function emptyChunk() {
  return { data: new Uint8Array(CHUNK_VOLUME), solid: 0, minY: HEIGHT, maxY: -1 };
}

/** Reads and writes into one chunk's array without consulting the world again. */
function storeVoxel(chunk, lx, y, lz, id) {
  const i = cellIndex(lx, lz, y);
  const prev = chunk.data[i];
  if (prev === id) return false;
  chunk.data[i] = id;
  if (prev === AIR) {
    if (id !== AIR) {
      chunk.solid += 1;
      if (y < chunk.minY) chunk.minY = y;
      if (y > chunk.maxY) chunk.maxY = y;
    }
  } else if (id === AIR) {
    chunk.solid -= 1;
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

  // ---------------------------------------------------------------- storage

  /** The chunk record at these chunk coordinates, optionally created empty. */
  chunkAt(cx, cz, create = false) {
    const key = chunkKey(cx, cz);
    let chunk = this.chunks.get(key);
    if (chunk === undefined && create) {
      chunk = emptyChunk();
      this.chunks.set(key, chunk);
    }
    return chunk;
  }

  /** Voxel id at a world coordinate; anything outside the built box reads as air. */
  get(x, y, z) {
    if (y < 0 || y >= HEIGHT) return AIR;
    const cx = Math.floor(x / CHUNK);
    const cz = Math.floor(z / CHUNK);
    if (cx < MIN_CX || cx > MAX_CX || cz < MIN_CX || cz > MAX_CX) return AIR;
    const chunk = this.chunks.get(chunkKey(cx, cz));
    if (chunk === undefined) return AIR;
    return chunk.data[cellIndex(x - cx * CHUNK, z - cz * CHUNK, y)];
  }

  /** Generation-only write: no dirty chunk, no crystal bookkeeping. */
  rawSet(x, y, z, id) {
    if (y < 0 || y >= HEIGHT) return false;
    const cx = Math.floor(x / CHUNK);
    const cz = Math.floor(z / CHUNK);
    if (cx < MIN_CX || cx > MAX_CX || cz < MIN_CX || cz > MAX_CX) return false;
    const chunk = this.chunkAt(cx, cz, true);
    return storeVoxel(chunk, x - cx * CHUNK, y, z - cz * CHUNK, id);
  }

  /** A player edit. Returns true when the block changed. */
  set(x, y, z, id) {
    if (y < 0 || y >= HEIGHT) return false;
    const cx = Math.floor(x / CHUNK);
    const cz = Math.floor(z / CHUNK);
    if (cx < MIN_CX || cx > MAX_CX || cz < MIN_CX || cz > MAX_CX) return false;
    const chunk = this.chunkAt(cx, cz, true);
    const lx = x - cx * CHUNK;
    const lz = z - cz * CHUNK;
    const prev = chunk.data[cellIndex(lx, lz, y)];
    if (!storeVoxel(chunk, lx, y, lz, id)) return false;

    if (prev === CRYSTAL || id === CRYSTAL) {
      this.crystalVersion += 1;
      this.naturalCrystals.delete(cellKey(x, y, z));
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
    this.dirty.add(chunkKey(cx, cz));
  }

  takeDirty() {
    const keys = [...this.dirty];
    this.dirty.clear();
    return keys;
  }

  chunkData(cx, cz) {
    return this.chunks.get(chunkKey(cx, cz));
  }

  /** Keys of every chunk that holds at least one solid voxel. */
  filledChunks() {
    const keys = [];
    this.chunks.forEach((chunk, key) => {
      if (chunk.solid > 0) keys.push(key);
    });
    return keys;
  }

  // ---------------------------------------------------------------- worldgen

  generate(seed) {
    this.setSeed(seed);
    this.chunks.clear();
    this.dirty.clear();
    this.islands = [];
    this.spires = [];
    this.naturalCrystals = new Set();
    this.crystalVersion += 1;

    const rng = makeRng(this.seed ^ 0x2f6e2b1);
    this.planIslands(rng);

    for (const island of this.islands) this.shapeIsland(island);
    for (const island of this.islands) this.layerIsland(island, rng);
    for (const island of this.islands) this.plantTrees(island, rng);
    for (const island of this.islands) this.growSpires(island, rng);
    for (const island of this.islands) this.hangCrystals(island, rng);

    for (const island of this.islands) island.aura = island.r * 1.6;

    this.spawn = this.findSpawn();
    this.clearSpawnPad();
    this.trimSpawnTrees();
  }

  /** The home island, a ring of seven, then two small high ones. */
  planIslands(rng) {
    const islands = [{ x: 0, y: 46, z: 0, r: 31, ryTop: 10, ryBottom: 22, home: true, index: 0 }];

    const ring = 7;
    for (let i = 0; i < ring; i += 1) {
      const angle = (i / ring) * Math.PI * 2 + (rng() - 0.5) * 0.24;
      const dist = 63 + rng() * 24;
      islands.push({
        x: Math.round(Math.cos(angle) * dist),
        y: Math.round(33 + rng() * 26),
        z: Math.round(Math.sin(angle) * dist),
        r: Math.round(17 + rng() * 9),
        ryTop: 6 + rng() * 4,
        ryBottom: 13 + rng() * 8,
        index: i + 1,
      });
    }

    for (let i = 0; i < 2; i += 1) {
      const angle = rng() * Math.PI * 2;
      const dist = 24 + rng() * 18;
      islands.push({
        x: Math.round(Math.cos(angle) * dist),
        y: Math.round(64 + rng() * 6),
        z: Math.round(Math.sin(angle) * dist),
        r: Math.round(8 + rng() * 4),
        ryTop: 4.5,
        ryBottom: 7 + rng() * 3,
        index: ring + 1 + i,
      });
    }

    this.islands = islands;
  }

  /** Builds the stone lens: a warped disc with a noisy dome above and a deep tapered root below. */
  shapeIsland(island) {
    const crest = makeFbm2(this.seed + island.index * 1013, 2);
    const root = makeFbm2(this.seed + island.index * 7919 + 17, 3);
    const offsets = squareOffsets(Math.ceil(island.r * 1.22));

    for (const dx of offsets) {
      for (const dz of offsets) {
        const x = island.x + dx;
        const z = island.z + dz;
        const nx = dx / island.r;
        const nz = dz / island.r;
        const d2 = nx * nx + nz * nz;
        const warp = (crest(x * 0.052 + 11.3, z * 0.052 + 7.9) - 0.5) * 0.26;
        if (d2 * (1 + warp) > 1.04) continue;

        const t = Math.max(0, 1 - d2 * (1 + warp));
        const topY = island.y + Math.sqrt(t) * island.ryTop * (0.84 + 0.34 * crest(x * 0.09, z * 0.09));
        const botY = island.y - Math.pow(t, 0.82) * island.ryBottom * (0.78 + 0.44 * root(x * 0.075, z * 0.075));

        const yTop = Math.floor(topY);
        let yBot = Math.ceil(botY);
        if (yTop - yBot < 2) yBot = yTop - 2;

        for (let y = Math.max(0, yBot); y <= Math.min(HEIGHT - 1, yTop); y += 1) {
          this.rawSet(x, y, z, STONE);
        }
      }
    }
  }

  /** Highest solid voxel in a column, or -1 for an empty one. */
  surfaceHeight(x, z) {
    for (let y = HEIGHT - 1; y >= 0; y -= 1) {
      if (this.get(x, y, z) !== AIR) return y;
    }
    return -1;
  }

  /** Paints grass over the stone top and a few layers of dirt beneath it. */
  layerIsland(island, rng) {
    const offsets = squareOffsets(Math.ceil(island.r * 1.08));
    for (const dx of offsets) {
      for (const dz of offsets) {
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
   * The surface height of a spot whose whole neighbourhood is level within one block and open above,
   * or false when the ground there is uneven or already covered.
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

  /** Trunk plus a rounded crown, one tree per few blocks of island radius. */
  plantTrees(island, rng) {
    const wanted = Math.max(1, Math.round(island.r / 8));
    for (let i = 0; i < wanted; i += 1) {
      for (let attempt = 0; attempt < 16; attempt += 1) {
        const angle = rng() * Math.PI * 2;
        const dist = Math.sqrt(rng()) * island.r * 0.72;
        const x = island.x + Math.round(Math.cos(angle) * dist);
        const z = island.z + Math.round(Math.sin(angle) * dist);
        const h = this.flatEnough(x, z);
        if (h < 1 || this.get(x, h, z) !== GRASS) continue;
        if (island.home && Math.hypot(x - 2, z - 2) < 7) continue;

        const trunk = 4 + Math.floor(rng() * 3);
        for (let k = 1; k <= trunk; k += 1) this.rawSet(x, h + k, z, WOOD);

        const crownY = h + trunk;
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

  /** A crystal that belongs to the world rather than to a player's hand. */
  addNaturalCrystal(x, y, z) {
    this.rawSet(x, y, z, CRYSTAL);
    if (this.get(x, y, z) === CRYSTAL) this.naturalCrystals.add(cellKey(x, y, z));
  }

  /** Crystal spires standing on the grass, one to three per island. */
  growSpires(island, rng) {
    const wanted = island.home ? 3 : island.r > 14 ? 2 : 1;
    for (let i = 0; i < wanted; i += 1) {
      for (let attempt = 0; attempt < 18; attempt += 1) {
        const angle = rng() * Math.PI * 2;
        const dist = Math.sqrt(rng()) * island.r * 0.62;
        const x = island.x + Math.round(Math.cos(angle) * dist);
        const z = island.z + Math.round(Math.sin(angle) * dist);
        const h = this.flatEnough(x, z);
        if (h < 1 || this.get(x, h, z) !== GRASS) continue;
        if (island.home && Math.hypot(x - 2, z - 2) < 10) continue;

        const tall = 2 + Math.floor(rng() * 3);
        for (let k = 1; k <= tall; k += 1) this.addNaturalCrystal(x, h + k, z);
        if (rng() < 0.6) this.addNaturalCrystal(x + 1, h + 1, z);
        if (rng() < 0.45) this.addNaturalCrystal(x - 1, h + 1, z);
        this.spires.push({ x, y: h + 1, z, height: tall, island });
        break;
      }
    }
  }

  /** Crystal teeth growing down from the underside, sometimes stepping sideways as they fall. */
  hangCrystals(island, rng) {
    const wanted = 5 + Math.floor(rng() * 3);
    for (let i = 0; i < wanted; i += 1) {
      for (let attempt = 0; attempt < 20; attempt += 1) {
        const angle = rng() * Math.PI * 2;
        const dist = island.r * (0.35 + rng() * 0.5);
        const x = island.x + Math.round(Math.cos(angle) * dist);
        const z = island.z + Math.round(Math.sin(angle) * dist);
        if (this.get(x, island.y, z) === AIR) continue;

        let low = -1;
        for (let y = Math.max(0, island.y); y >= 0; y -= 1) {
          if (this.get(x, y, z) !== AIR) {
            low = y;
            break;
          }
        }
        if (low < 2) continue;

        const run = 2 + Math.floor(rng() * 3);
        let cx = x;
        let cz = z;
        for (let k = 1; k <= run; k += 1) {
          if (this.get(cx, low - k, cz) !== AIR) break;
          this.addNaturalCrystal(cx, low - k, cz);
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
    const h = this.surfaceHeight(x, z);
    return { x: x + 0.5, y: h < 1 ? 60 : h + 1.05, z: z + 0.5 };
  }

  /** Levels the spawn column and carves five blocks of headroom over a 3 x 3 pad. */
  clearSpawnPad() {
    const sx = Math.floor(this.spawn.x);
    const sz = Math.floor(this.spawn.z);
    const base = this.surfaceHeight(sx, sz);
    if (base < 1) return;

    this.rawSet(sx, base, sz, GRASS);
    for (let dx = -1; dx <= 1; dx += 1) {
      for (let dz = -1; dz <= 1; dz += 1) {
        for (let dy = 1; dy <= 5; dy += 1) this.rawSet(sx + dx, base + dy, sz + dz, AIR);
      }
    }
    this.spawn = { x: sx + 0.5, y: base + 1.05, z: sz + 0.5 };
  }

  /** Removes any tree that grew over the spawn pad. */
  trimSpawnTrees() {
    const sx = Math.floor(this.spawn.x);
    const sz = Math.floor(this.spawn.z);
    const eye = Math.round(this.spawn.y);
    for (let dx = -3; dx <= 3; dx += 1) {
      for (let dz = -3; dz <= 3; dz += 1) {
        for (let dy = 2; dy <= 9; dy += 1) {
          const id = this.get(sx + dx, eye + dy, sz + dz);
          if (id === LEAVES || id === WOOD) this.rawSet(sx + dx, eye + dy, sz + dz, AIR);
        }
      }
    }
  }

  // ---------------------------------------------------------------- queries

  /**
   * Islands hold a column of low gravity: wide as 1.6 island radii, from just under the root to a
   * little above the crown. Jumping inside it goes far higher and falling is slow.
   */
  lowGravityAt(x, y, z) {
    for (let i = 0; i < this.islands.length; i += 1) {
      const island = this.islands[i];
      const dx = x - island.x;
      const dz = z - island.z;
      const aura = island.aura;
      if (dx * dx + dz * dz > aura * aura) continue;
      if (y > island.y + island.ryTop * 2.1) continue;
      if (y < island.y - island.ryBottom * 1.45) continue;
      return true;
    }
    return false;
  }

  /** Voxel DDA. Returns the first non-air cell, its normal, and the distance to its face. */
  raycast(origin, dir, maxDistance = 6.5) {
    let x = Math.floor(origin.x);
    let y = Math.floor(origin.y);
    let z = Math.floor(origin.z);

    const stepX = dir.x > 0 ? 1 : -1;
    const stepY = dir.y > 0 ? 1 : -1;
    const stepZ = dir.z > 0 ? 1 : -1;
    const invX = dir.x !== 0 ? Math.abs(1 / dir.x) : Infinity;
    const invY = dir.y !== 0 ? Math.abs(1 / dir.y) : Infinity;
    const invZ = dir.z !== 0 ? Math.abs(1 / dir.z) : Infinity;

    let tMaxX = dir.x !== 0 ? ((stepX > 0 ? x + 1 - origin.x : origin.x - x) * invX) : Infinity;
    let tMaxY = dir.y !== 0 ? ((stepY > 0 ? y + 1 - origin.y : origin.y - y) * invY) : Infinity;
    let tMaxZ = dir.z !== 0 ? ((stepZ > 0 ? z + 1 - origin.z : origin.z - z) * invZ) : Infinity;

    let nx = 0;
    let ny = 1;
    let nz = 0;

    for (let guard = 0; guard < 512; guard += 1) {
      if (y >= 0 && y < HEIGHT) {
        const id = this.get(x, y, z);
        if (id !== AIR) return { x, y, z, id, nx, ny, nz };
      }

      // Step into whichever axis boundary comes first.
      if (tMaxX < tMaxY && tMaxX < tMaxZ) {
        if (tMaxX > maxDistance) break;
        x += stepX;
        tMaxX += invX;
        nx = -stepX;
        ny = 0;
        nz = 0;
      } else if (tMaxY < tMaxZ) {
        if (tMaxY > maxDistance) break;
        y += stepY;
        tMaxY += invY;
        nx = 0;
        ny = -stepY;
        nz = 0;
      } else {
        if (tMaxZ > maxDistance) break;
        z += stepZ;
        tMaxZ += invZ;
        nx = 0;
        ny = 0;
        nz = -stepZ;
      }
    }
    return null;
  }

  isNaturalCrystal(x, y, z) {
    return this.naturalCrystals.has(cellKey(x, y, z));
  }

  /** Centres of natural crystals that still exist and touch open air, for the night halo. */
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
