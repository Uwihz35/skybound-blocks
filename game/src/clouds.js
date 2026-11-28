// The cloud sea under the islands: three big soft sheets that drift, tint with the sky and fade into
// the distance fog, so looking down past an island edge reads as a very long fall.
import * as THREE from '../vendor/three.module.min.js';

const DAY_CLOUD = new THREE.Color(0xf3f7ff);
const NIGHT_CLOUD = new THREE.Color(0x28344f);
const DUSK_CLOUD = new THREE.Color(0xffb185);
const DRIFT_WRAP = 240;
const BASE_OPACITY = 0.75;
const DAY_OPACITY = 0.3;

const LAYERS = [
  { y: 6, size: 880, repeat: 5, opacity: 0.5, speed: 0.7 },
  { y: -5, size: 760, repeat: 8, opacity: 0.34, speed: -1.1 },
  { y: -22, size: 1150, repeat: 3.2, opacity: 0.62, speed: 0.4 },
];

/** One textured sheet, laid flat and tiled. */
function makeSheet(texture, spec) {
  const map = texture.clone();
  map.needsUpdate = true;
  map.repeat.set(spec.repeat, spec.repeat);
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;

  const material = new THREE.MeshBasicMaterial({
    map,
    transparent: true,
    opacity: spec.opacity,
    depthWrite: false,
    side: THREE.DoubleSide,
    color: 0xffffff,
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
    tint.copy(NIGHT_CLOUD).lerp(DAY_CLOUD, sky.dayness).lerp(DUSK_CLOUD, sky.warm * 0.55);

    for (const { plane, material, spec } of sheets) {
      plane.position.x += spec.speed * dt;
      if (plane.position.x > DRIFT_WRAP) plane.position.x = -DRIFT_WRAP;
      if (plane.position.x < -DRIFT_WRAP) plane.position.x = DRIFT_WRAP;

      material.color.copy(tint);
      material.opacity = spec.opacity * (BASE_OPACITY + sky.dayness * DAY_OPACITY);
    }
  }

  return { group, update };
}
