// Block chips. One InstancedMesh holds every chip; a fixed pool of 260 records positions, spins and
// lifetimes, and dead chips are parked far below the world with zero scale instead of being removed.
// Breaking a block throws a burst in that block's colour, which is most of the feedback the game
// gives for mining.

import * as THREE from '../vendor/three.module.min.js';

const POOL_SIZE = 260;
const CHIP_SIZE = 0.16;
const CHIP_GRAVITY = 15;
const PARKED_Y = -999;

export function createParticles(scene) {
  const mesh = new THREE.InstancedMesh(
    new THREE.BoxGeometry(CHIP_SIZE, CHIP_SIZE, CHIP_SIZE),
    new THREE.MeshBasicMaterial(),
    POOL_SIZE,
  );
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  mesh.frustumCulled = false;
  scene.add(mesh);

  const dummy = new THREE.Object3D();
  const chips = [];
  const hidden = new THREE.Color(0x000000);
  const tint = new THREE.Color();

  for (let i = 0; i < POOL_SIZE; i += 1) {
    chips.push({
      life: 0,
      lifespan: 1,
      pos: new THREE.Vector3(0, PARKED_Y, 0),
      vel: new THREE.Vector3(),
      scale: 1,
    });

    dummy.position.set(0, PARKED_Y, 0);
    dummy.scale.setScalar(0);
    dummy.updateMatrix();
    mesh.setMatrixAt(i, dummy.matrix);
    mesh.setColorAt(i, hidden);
  }
  mesh.instanceMatrix.needsUpdate = true;
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;

  let cursor = 0;

  /** Throws a handful of chips from the middle of a block, in its colour. */
  function burst(x, y, z, color, count = 11) {
    tint.set(color);

    for (let i = 0; i < count; i += 1) {
      const index = cursor;
      cursor = (cursor + 1) % POOL_SIZE;
      const chip = chips[index];

      chip.life = 0.5 + Math.random() * 0.4;
      chip.lifespan = chip.life;
      chip.pos.set(
        x + 0.5 + (Math.random() - 0.5) * 0.85,
        y + 0.5 + (Math.random() - 0.5) * 0.7,
        z + 0.5 + (Math.random() - 0.5) * 0.85,
      );
      chip.vel.set(
        (Math.random() - 0.5) * 4.4,
        1.4 + Math.random() * 3.6,
        (Math.random() - 0.5) * 4.4,
      );
      chip.scale = 0.65 + Math.random() * 1.05;
      mesh.setColorAt(index, tint);
    }

    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  }

  /** Moves every live chip and re-parks the expired ones. */
  function update(dt) {
    for (let i = 0; i < POOL_SIZE; i += 1) {
      const chip = chips[i];

      if (chip.life > 0) {
        chip.life -= dt;
        chip.vel.y -= CHIP_GRAVITY * dt;
        chip.pos.addScaledVector(chip.vel, dt);

        const remaining = Math.max(0, chip.life / chip.lifespan);
        dummy.position.copy(chip.pos);
        dummy.rotation.set(chip.life * 6, chip.life * 4.5, 0);
        dummy.scale.setScalar(chip.scale * (0.35 + remaining * 0.65));
      } else {
        dummy.position.set(0, PARKED_Y, 0);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.setScalar(0);
      }

      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
    }
    mesh.instanceMatrix.needsUpdate = true;
  }

  return { burst, update, mesh };
}
