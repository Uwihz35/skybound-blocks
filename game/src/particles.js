// Block chips: a pooled InstancedMesh of tiny cubes thrown out when a block breaks, with a little
// gravity and spin. Used for feedback and to make the build screenshot feel mid-action.
import * as THREE from '../vendor/three.module.min.js';

const MAX = 260;
const PARTICLE_GRAVITY = 15;
const HIDDEN_Y = -999;

export function createParticles(scene) {
  const geometry = new THREE.BoxGeometry(0.16, 0.16, 0.16);
  const material = new THREE.MeshBasicMaterial();
  const mesh = new THREE.InstancedMesh(geometry, material, MAX);
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  mesh.frustumCulled = false;
  scene.add(mesh);

  const dummy = new THREE.Object3D();
  const parts = [];
  const hidden = new THREE.Color(0x000000);

  for (let i = 0; i < MAX; i += 1) {
    parts.push({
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
    mesh.setColorAt(i, hidden);
  }
  mesh.instanceMatrix.needsUpdate = true;
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;

  let cursor = 0;
  const color = new THREE.Color();

  function burst(x, y, z, hex, count = 11) {
    color.set(hex);
    for (let i = 0; i < count; i += 1) {
      const index = cursor;
      cursor = (cursor + 1) % MAX;
      const p = parts[index];
      p.life = 0.5 + Math.random() * 0.4;
      p.maxLife = p.life;
      p.pos.set(
        x + 0.5 + (Math.random() - 0.5) * 0.85,
        y + 0.5 + (Math.random() - 0.5) * 0.7,
        z + 0.5 + (Math.random() - 0.5) * 0.85,
      );
      p.vel.set((Math.random() - 0.5) * 4.4, 1.4 + Math.random() * 3.6, (Math.random() - 0.5) * 4.4);
      p.size = 0.65 + Math.random() * 1.05;
      mesh.setColorAt(index, color);
    }
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  }

  function update(dt) {
    for (let i = 0; i < MAX; i += 1) {
      const p = parts[i];
      if (p.life > 0) {
        p.life -= dt;
        p.vel.y -= PARTICLE_GRAVITY * dt;
        p.pos.addScaledVector(p.vel, dt);
        const k = Math.max(0, p.life / p.maxLife);
        dummy.position.copy(p.pos);
        dummy.rotation.set(p.life * 6, p.life * 4.5, 0);
        dummy.scale.setScalar(p.size * (0.35 + k * 0.65));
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
