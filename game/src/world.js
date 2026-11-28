// The sky: a chunked voxel field with a cluster of floating islands grown from a seed. Islands are
// lenses of stone with grass on top, trees, crystal spires, and crystal teeth hanging underneath; the
// space around each island is a low-gravity aura, which is what makes the jump and the glide work.
import { AIR, CRYSTAL, DIRT, GRASS, LEAVES, STONE, WOOD } from './blocks.js';
import { makeFbm2, makeRng } from './random.js';

export const CHUNK = 16;
export const HEIGHT = 80;
export const MIN_CX = -8;
export const MAX_CX = 7;
const CHUNK_AREA = CHUNK * CHUNK * HEIGHT;
const keyOf = (cx, cz) => `${cx},${cz}`;
const idxOf = (x, z, y) => (y * CHUNK + z) * CHUNK + x;

function makeChunk() {
  return { data: new Uint8Array(CHUNK_AREA), solid: 0, minY: HEIGHT, maxY: -1 };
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

  chunkAt(cx, cz, create = false) {
    const key = keyOf(cx, cz);
    let chunk = this.chunks.get(key);
    if (!chunk && create) {
      chunk = makeChunk();
      this.chunks.set(key, chunk);
    }
    return chunk;
  }

  get(x, y, z) {
    if (y < 0 || y >= HEIGHT) return AIR;
    const cx = Math.floor(x / CHUNK);
    const cz = Math.floor(z / CHUNK);
    if (cx < MIN_CX || cx > MAX_CX || cz < MIN_CX || cz > MAX_CX) return AIR;
    const chunk = this.chunks.get(keyOf(cx, cz));
    if (!chunk) return AIR;
    return chunk.data[idxOf(x - cx * CHUNK, z - cz * CHUNK, y)];
  }

  /** Generation-only write: no dirty chunk, no crystal bookkeeping. */
  rawSet(x, y, z, id) {
    if (y < 0 || y >= HEIGHT) return false;
    const cx = Math.floor(x / CHUNK);
    const cz = Math.floor(z / CHUNK);
    if (cx < MIN_CX || cx > MAX_CX || cz < MIN_CX || cz > MAX_CX) return false;
    const chunk = this.chunkAt(cx, cz, true);
    const i = idxOf(x - cx * CHUNK, z - cz * CHUNK, y);
    const prev = chunk.data[i];
    if (prev === id) return false;
    chunk.data[i] = id;
    if (prev === AIR && id !== AIR) {
      chunk.solid += 1;
      if (y < chunk.minY) chunk.minY = y;
      if (y > chunk.maxY) chunk.maxY = y;
    } else if (prev !== AIR && id === AIR) chunk.solid -= 1;
    return true;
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
    const i = idxOf(lx, lz, y);
    const prev = chunk.data[i];
    if (prev === id) return false;
    chunk.data[i] = id;
    if (prev === AIR && id !== AIR) {
      chunk.solid += 1;
      if (y < chunk.minY) chunk.minY = y;
      if (y > chunk.maxY) chunk.maxY = y;
    } else if (prev !== AIR && id === AIR) chunk.solid -= 1;

    if (prev === CRYSTAL || id === CRYSTAL) {
      this.crystalVersion += 1;
      this.naturalCrystals.delete(`${x},${y},${z}`);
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
    this.dirty.add(keyOf(cx, cz));
  }

  takeDirty() {
    const out = [...this.dirty];
    this.dirty.clear();
    return out;
  }

  chunkData(cx, cz) {
    return this.chunks.get(keyOf(cx, cz));
  }

  filledChunks() {
    const out = [];
    this.chunks.forEach((chunk, key) => {
      if (chunk.solid > 0) out.push(key);
    });
    return out;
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

    const ring = 7;
    this.islands.push({ x: 0, y: 46, z: 0, r: 31, ryTop: 10, ryBottom: 22, home: true, index: 0 });
    for (let i = 0; i < ring; i += 1) {
      const angle = (i / ring) * Math.PI * 2 + (rng() - 0.5) * 0.24;
      const dist = 63 + rng() * 24;
      this.islands.push({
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
      this.islands.push({
        x: Math.round(Math.cos(angle) * dist),
        y: Math.round(64 + rng() * 6),
        z: Math.round(Math.sin(angle) * dist),
        r: Math.round(8 + rng() * 4),
        ryTop: 4.5,
        ryBottom: 7 + rng() * 3,
        index: ring + 1 + i,
      });
    }

    this.islands.forEach((island) => this.shapeIsland(island));
    this.islands.forEach((island) => this.layerIsland(island, rng));
    this.islands.forEach((island) => this.plantTrees(island, rng));
    this.islands.forEach((island) => this.growSpires(island, rng));
    this.islands.forEach((island) => this.hangCrystals(island, rng));

    const home = this.islands[0];
    home.aura = home.r * 1.6;
    this.islands.forEach((island) => {
      island.aura = island.r * 1.6;
    });

    this.spawn = this.findSpawn();
    this.clearSpawnPad();
    this.trimSpawnTrees();
  }

  shapeIsland(island) {
    const topNoise = makeFbm2(this.seed + island.index * 1013, 2);
    const botNoise = makeFbm2(this.seed + island.index * 7919 + 17, 3);
    const lim = Math.ceil(island.r * 1.22);
    for (let dx = -lim; dx <= lim; dx += 1) {
      for (let dz = -lim; dz <= lim; dz += 1) {
        const x = island.x + dx;
        const z = island.z + dz;
        const wx = dx / island.r;
        const wz = dz / island.r;
        const d2 = wx * wx + wz * wz;
        const warp = (topNoise(x * 0.052 + 11.3, z * 0.052 + 7.9) - 0.5) * 0.26;
        if (d2 * (1 + warp) > 1.04) continue;
        const t = Math.max(0, 1 - d2 * (1 + warp));
        const topY = island.y + Math.sqrt(t) * island.ryTop * (0.84 + 0.34 * topNoise(x * 0.09, z * 0.09));
        const botY = island.y - Math.pow(t, 0.82) * island.ryBottom * (0.78 + 0.44 * botNoise(x * 0.075, z * 0.075));
        let yTop = Math.floor(topY);
        let yBot = Math.ceil(botY);
        if (yTop - yBot < 2) yBot = yTop - 2;
        for (let y = Math.max(0, yBot); y <= Math.min(HEIGHT - 1, yTop); y += 1) {
          this.rawSet(x, y, z, STONE);
        }
      }
    }
  }

  surfaceHeight(x, z) {
    for (let y = HEIGHT - 1; y >= 0; y -= 1) {
      if (this.get(x, y, z) !== AIR) return y;
    }
    return -1;
  }

  layerIsland(island, rng) {
    const lim = Math.ceil(island.r * 1.08);
    for (let dx = -lim; dx <= lim; dx += 1) {
      for (let dz = -lim; dz <= lim; dz += 1) {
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

  flatEnough(x, z, radius = 1) {
    const h = this.surfaceHeight(x, z);
    if (h < 1) return false;
    for (let ox = -radius; ox <= radius; ox += 1) {
      for (let oz = -radius; oz <= radius; oz += 1) {
        if (Math.abs(this.surfaceHeight(x + ox, z + oz) - h) > 1) return false;
        if (this.get(x + ox, h + 1, z + oz) !== AIR) return false;
      }
    }
    return h;
  }

  plantTrees(island, rng) {
    const count = Math.max(1, Math.round(island.r / 8));
    for (let i = 0; i < count; i += 1) {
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
              const dd = ox * ox + oz * oz + oy * oy * 1.15;
              if (dd > 5.6) continue;
              const lx = x + ox;
              const ly = crownY + oy;
              const lz = z + oz;
              if (this.get(lx, ly, lz) === AIR) this.rawSet(lx, ly, lz, LEAVES);
            }
          }
        }
        break;
      }
    }
  }

  addNaturalCrystal(x, y, z) {
    this.rawSet(x, y, z, CRYSTAL);
    if (this.get(x, y, z) === CRYSTAL) this.naturalCrystals.add(`${x},${y},${z}`);
  }

  growSpires(island, rng) {
    const count = island.home ? 3 : island.r > 14 ? 2 : 1;
    for (let i = 0; i < count; i += 1) {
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

  hangCrystals(island, rng) {
    const count = 5 + Math.floor(rng() * 3);
    for (let i = 0; i < count; i += 1) {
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
    return { x: x + 0.5, y: (h < 1 ? 60 : h + 1.05), z: z + 0.5 };
  }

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

  trimSpawnTrees() {
    const sx = Math.floor(this.spawn.x);
    const sz = Math.floor(this.spawn.z);
    for (let dx = -3; dx <= 3; dx += 1) {
      for (let dz = -3; dz <= 3; dz += 1) {
        for (let dy = 2; dy <= 9; dy += 1) {
          const id = this.get(sx + dx, Math.round(this.spawn.y) + dy, sz + dz);
          if (id === LEAVES || id === WOOD) this.rawSet(sx + dx, Math.round(this.spawn.y) + dy, sz + dz, AIR);
        }
      }
    }
  }

  // ---------------------------------------------------------------- queries

  lowGravityAt(x, y, z) {
    for (let i = 0; i < this.islands.length; i += 1) {
      const island = this.islands[i];
      const dx = x - island.x;
      const dz = z - island.z;
      const rr = island.aura;
      if (dx * dx + dz * dz > rr * rr) continue;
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
        if (id !== AIR) {
          return { x, y, z, id, nx, ny, nz };
        }
      }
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
    return this.naturalCrystals.has(`${x},${y},${z}`);
  }

  crystalPoints() {
    const points = [];
    this.naturalCrystals.forEach((key) => {
      const [x, y, z] = key.split(',').map(Number);
      if (this.get(x, y, z) !== CRYSTAL) return;
      // Only exposed crystal makes a visible halo.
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
