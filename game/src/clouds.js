// The cloud sea. Three large tiled sheets lie flat far below the islands, drifting at different
// speeds and directions. Their colour follows the sky (white by day, peach at sunset, slate at
// night) and their opacity lifts a little in daylight, so looking over an island edge reads as a
// very long fall into softness.

import * as THREE from '../vendor/three.module.min.js';

const DAY_COLOR = new THREE.Color(0xf3f7ff);
const NIGHT_COLOR = new THREE.Color(0x28344f);
const DUSK_COLOR = new THREE.Color(0xffb185);

const WRAP_LIMIT = 240;
const OPACITY_FLOOR = 0.75;
const DAY_OPACITY_LIFT = 0.3;

const LAYERS = [
  { y: 6, size: 880, repeat: 5, opacity: 0.5, speed: 0.7 },
  { y: -5, size: 760, repeat: 8, opacity: 0.34, speed: -1.1 },
  { y: -22, size: 1150, repeat: 3.2, opacity: 0.62, speed: 0.4 },
];

/** Builds one horizontal, tiled plane. Its texture clone gets its own repeat count. */
function makeSheet(texture, spec) {
  const map = texture.clone();
  map.needsUpdate = true;
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(spec.repeat, spec.repeat);

  const material = new THREE.MeshBasicMaterial({
    map,
    color: 0xffffff,
    transparent: true,
    opacity: spec.opacity,
    depthWrite: false,
    side: THREE.DoubleSide,
  });

  const plane = new THREE.Mesh(new THREE.PlaneGeometry(spec.size, spec.size), material);
  plane.rotation.x = -Math.PI / 2;
  plane.position.set(spec.y * 3, spec.y, 0);
  plane.frustumCulled = false;

  return { plane, material, spec };
}

export function createClouds(texture) {
  const group = new THREE.Group();
  const sheets = LAYERS.map((spec) => makeSheet(texture, spec));
  for (const sheet of sheets) group.add(sheet.plane);

  const tint = new THREE.Color();

  function update(dt, sky) {
    tint.copy(NIGHT_COLOR).lerp(DAY_COLOR, sky.dayness).lerp(DUSK_COLOR, sky.warm * 0.55);

    for (const { plane, material, spec } of sheets) {
      plane.position.x += spec.speed * dt;
      if (plane.position.x > WRAP_LIMIT) plane.position.x = -WRAP_LIMIT;
      if (plane.position.x < -WRAP_LIMIT) plane.position.x = WRAP_LIMIT;

      material.color.copy(tint);
      material.opacity = spec.opacity * (OPACITY_FLOOR + sky.dayness * DAY_OPACITY_LIFT);
    }
  }

  return { group, update };
}
