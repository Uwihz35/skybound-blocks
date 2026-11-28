// Seeded randomness for worlds: one small PRNG plus smooth value noise. Every island, tree and crystal
// comes from these, so a seed always rebuilds the same sky.

/** mulberry32: a fast 32-bit generator returning floats in [0, 1). */
export function makeRng(seed) {
  let state = seed >>> 0;
  return function next() {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), state | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Deterministic hash of a lattice point, in [0, 1). */
function latticeHash(ix, iz, seed) {
  let h = Math.imul(ix, 374761393) + Math.imul(iz, 668265263) + Math.imul(seed >>> 0, 1442695041);
  h = (h ^ (h >>> 13)) >>> 0;
  h = Math.imul(h, 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

const ease = (t) => t * t * (3 - 2 * t);
const blend = (a, b, t) => a + (b - a) * t;

/** Smooth 2D value noise in [0, 1]; floor handles negative coordinates. */
export function makeNoise2(seed) {
  return function noise(x, z) {
    const ix = Math.floor(x);
    const iz = Math.floor(z);
    const tx = ease(x - ix);
    const tz = ease(z - iz);

    const south = blend(
      latticeHash(ix, iz, seed),
      latticeHash(ix + 1, iz, seed),
      tx,
    );
    const north = blend(
      latticeHash(ix, iz + 1, seed),
      latticeHash(ix + 1, iz + 1, seed),
      tx,
    );
    return blend(south, north, tz);
  };
}

/** Up to three octaves of value noise, still in [0, 1]. */
export function makeFbm2(seed, octaves = 3) {
  const count = Math.max(1, Math.min(3, octaves));
  const seeds = [seed, seed ^ 0x9e3779b9, seed ^ 0x85ebca6b];
  const noises = seeds.slice(0, count).map((s) => makeNoise2(s));

  return function fbm(x, z) {
    let sum = 0;
    let total = 0;
    let amplitude = 0.5;

    for (let i = 0; i < noises.length; i += 1) {
      sum += noises[i](x * 2 ** i, z * 2 ** i) * amplitude;
      total += amplitude;
      amplitude *= 0.5;
    }
    return sum / total;
  };
}
