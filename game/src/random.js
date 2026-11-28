// Seeded randomness for worlds: one small PRNG plus smooth value noise. Every island, tree and crystal
// comes from these, so a seed always rebuilds the same sky.
export function makeRng(seed) {
  let state = seed >>> 0;
  return function next() {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hash2(ix, iz, seed) {
  let h = Math.imul(ix, 374761393) + Math.imul(iz, 668265263) + Math.imul(seed >>> 0, 1442695041);
  h = (h ^ (h >>> 13)) >>> 0;
  h = Math.imul(h, 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

const smooth = (t) => t * t * (3 - 2 * t);
const lerp = (a, b, t) => a + (b - a) * t;

/** Smooth 2D value noise in [0, 1]; floor handles negative coordinates. */
export function makeNoise2(seed) {
  return function noise(x, z) {
    const x0 = Math.floor(x);
    const z0 = Math.floor(z);
    const fx = smooth(x - x0);
    const fz = smooth(z - z0);
    const n00 = hash2(x0, z0, seed);
    const n10 = hash2(x0 + 1, z0, seed);
    const n01 = hash2(x0, z0 + 1, seed);
    const n11 = hash2(x0 + 1, z0 + 1, seed);
    return lerp(lerp(n00, n10, fx), lerp(n01, n11, fx), fz);
  };
}

/** Up to three octaves of value noise, still in [0, 1]. */
export function makeFbm2(seed, octaves = 3) {
  const count = Math.max(1, Math.min(3, octaves));
  const layers = [
    makeNoise2(seed),
    makeNoise2(seed ^ 0x9e3779b9),
    makeNoise2(seed ^ 0x85ebca6b),
  ].slice(0, count);
  return function fbm(x, z) {
    let sum = 0;
    let amp = 0.5;
    let total = 0;
    layers.forEach((noise, i) => {
      sum += noise(x * 2 ** i, z * 2 ** i) * amp;
      total += amp;
      amp *= 0.5;
    });
    return sum / total;
  };
}
