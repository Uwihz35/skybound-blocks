// Deterministic randomness for the sky. Two separate tools live here:
//
//   makeRng(seed)      a small fast generator for choices (how many trees, which way a crystal leans)
//   makeFbm2(seed, n)  smooth value noise for shapes (where an island's crown rises and its root tapers)
//
// Every island, tree and crystal is grown from these, so the same seed always rebuilds the same sky
// and a screenshot scene can rely on finding its landmark.

const TWO32 = 4294967296;

/**
 * A 32-bit xorshift stream, with the output passed through two multiplications so the low bits are
 * as well mixed as the high ones. Returns floats in [0, 1).
 */
export function makeRng(seed) {
  let state = (seed ^ 0x9e3779b9) >>> 0;
  if (state === 0) state = 0x1b873593;

  return function next() {
    state ^= state << 13;
    state >>>= 0;
    state ^= state >>> 17;
    state ^= state << 5;
    state >>>= 0;

    let mixed = state;
    mixed = Math.imul(mixed ^ (mixed >>> 16), 0x21f0aaad);
    mixed = Math.imul(mixed ^ (mixed >>> 15), 0x735a2d97);
    return ((mixed ^ (mixed >>> 15)) >>> 0) / TWO32;
  };
}

/** A stable pseudo-random value for one integer lattice point. */
function latticeValue(ix, iz, salt) {
  let h = Math.imul(ix | 0, 0x27d4eb2d) ^ Math.imul(iz | 0, 0x165667b1) ^ (salt | 0);
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return ((h ^ (h >>> 16)) >>> 0) / TWO32;
}

/** Quintic fade, so the blend between lattice cells has no visible ridge at the seams. */
function fade(t) {
  return t * t * t * (t * (t * 6 - 15) + 10);
}

const mix = (a, b, t) => a + (b - a) * t;

/**
 * Smooth 2D value noise in [0, 1]. Negative coordinates are fine: Math.floor keeps each lattice
 * cell whole and the fractional part stays in [0, 1).
 */
export function makeNoise2(seed) {
  return function noise(x, z) {
    const ix = Math.floor(x);
    const iz = Math.floor(z);
    const fx = fade(x - ix);
    const fz = fade(z - iz);

    const near = mix(
      latticeValue(ix, iz, seed),
      latticeValue(ix + 1, iz, seed),
      fx,
    );
    const far = mix(
      latticeValue(ix, iz + 1, seed),
      latticeValue(ix + 1, iz + 1, seed),
      fx,
    );
    return mix(near, far, fz);
  };
}

/**
 * Up to three octaves of value noise, normalised back into [0, 1]. More octaves sharpen an
 * island's rim; one is enough for a broad dome.
 */
export function makeFbm2(seed, octaves = 3) {
  const count = Math.max(1, Math.min(3, Math.floor(octaves)));
  const layers = [];
  let salt = seed >>> 0;
  for (let i = 0; i < count; i += 1) {
    layers.push(makeNoise2(salt));
    salt = Math.imul(salt ^ 0x9e3779b9, 0x85ebca6b) >>> 0;
  }

  return function fbm(x, z) {
    let sum = 0;
    let weight = 0;
    let amplitude = 1;
    for (let i = 0; i < layers.length; i += 1) {
      sum += layers[i](x * 2 ** i, z * 2 ** i) * amplitude;
      weight += amplitude;
      amplitude *= 0.5;
    }
    return sum / weight;
  };
}
