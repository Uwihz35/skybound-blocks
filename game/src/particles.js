// Block chips: a pooled InstancedMesh of tiny cubes thrown out when a block breaks, with a little
// gravity and spin. Used for feedback and to make the build screenshot feel mid-action.
import * as THREE from '../vendor/three.module.min.js';

const MAX_CHIPS = 260;
const CHIP_GRAVITY = 15;
const HIDDEN_Y = -999;
const CHIP_SIZE = 0.16;

export function createParticles(scene) {
  const geometry = new THREE.BoxGeometry(CHIP_SIZE, CHIP_SIZE, CHIP_SIZE);
  const material = new THREE.MeshBasicMaterial();
  const mesh = new THREE.InstancedMesh(geometry, material, MAX_CHIPS);
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  mesh.frustumCulled = false;
  scene.add(mesh);

  const dummy = new THREE.Object3D();
  const chips = [];
  const black = new THREE.Color(0x000000);
  const tint = new THREE.Color();

  // Every chip starts parked far below the world with zero scale.
  for (let i = 0; i < MAX_CHIPS; i += 1) {
    chips.push({
      life: 0,
      maxLife: 1,
      pos: new THREE.Vector3(0, HIDDEN_Y, 0),
      vel: new THREE.Vector3(),
      size: 1,
    });
    dummy.position.set(0, HIDDEN_Y, 0);
    dummy.scale.setScalar(0);
    dummy.updateMatrix();
    mesh.setMatrixAt(i, dummy.matrix);
    mesh.setColorAt(i, black);
  }
  mesh.instanceMatrix.needsUpdate = true;
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;

  let nextChip = 0;

  /** Throws a handful of chips out of the middle of a block. */
  function burst(x, y, z, hex, count = 11) {
    tint.set(hex);

    for (let i = 0; i < count; i += 1) {
      const index = nextChip;
      nextChip = (nextChip + 1) % MAX_CHIPS;
      const chip = chips[index];

      chip.life = 0.5 + Math.random() * 0.4;
      chip.maxLife = chip.life;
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
      chip.size = 0.65 + Math.random() * 1.05;
      mesh.setColorAt(index, tint);
    }

    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  }

  /** Advances every live chip; dead ones are parked out of sight. */
  function update(dt) {
    for (let i = 0; i < MAX_CHIPS; i += 1) {
      const chip = chips[i];

      if (chip.life > 0) {
        chip.life -= dt;
        chip.vel.y -= CHIP_GRAVITY * dt;
        chip.pos.addScaledVector(chip.vel, dt);

        const left = Math.max(0, chip.life / chip.maxLife);
        dummy.position.copy(chip.pos);
        dummy.rotation.set(chip.life * 6, chip.life * 4.5, 0);
        dummy.scale.setScalar(chip.size * (0.35 + left * 0.65));
      } else {
        dummy.position.set(0, HIDDEN_Y, 0);
        dummy.scale.setScalar(0);
        dummy.rotation.set(0, 0, 0);
      }

      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
    }
    mesh.instanceMatrix.needsUpdate = true;
  }

  return { burst, update, mesh };
}
