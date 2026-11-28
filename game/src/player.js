// The player's body and camera: first-person walking, a jump that goes far higher inside an island's
// low-gravity aura, and a glider that catches the fall while Space is held. Collision is a swept AABB
// resolved one axis at a time against the voxel field.
import * as THREE from '../vendor/three.module.min.js';

const HALF = 0.3;
const BODY = 1.8;
export const EYE = 1.62;
const EPS = 0.001;
const GRAVITY = 30;
const LOW_GRAVITY = 0.34;
const WALK = 5.3;
const GLIDE_SPEED = 8.6;
const GLIDE_FALL = 1.5;
const JUMP_IN_AURA = 10.4;
const JUMP_NORMAL = 7.8;
const TERMINAL_FALL = 46;

function buildGlider() {
  const geometry = new THREE.BufferGeometry();
  const positions = new Float32Array([
    -2.6, 0.22, -1.35,
    0, 0.78, -2.9,
    2.6, 0.22, -1.35,
    0, 0.62, -1.1,
  ]);
  const colors = new Float32Array([
    0.92, 0.48, 0.2,
    0.99, 0.66, 0.32,
    0.92, 0.48, 0.2,
    1.0, 0.88, 0.66,
  ]);
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geometry.setIndex([0, 1, 3, 1, 2, 3, 0, 3, 2]);
  const material = new THREE.MeshBasicMaterial({
    vertexColors: true,
    transparent: true,
    opacity: 0.75,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const canopy = new THREE.Mesh(geometry, material);
  canopy.frustumCulled = false;
  canopy.renderOrder = 3;

  const frame = new THREE.LineSegments(
    new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(new Float32Array([
      -2.6, 0.22, -1.35, 0, 0.78, -2.9,
      0, 0.78, -2.9, 2.6, 0.22, -1.35,
      2.6, 0.22, -1.35, 0, 0.62, -1.1,
      0, 0.62, -1.1, -2.6, 0.22, -1.35,
    ]), 3)),
    new THREE.LineBasicMaterial({ color: 0x3a2418, transparent: true, opacity: 0.9 }),
  );
  frame.frustumCulled = false;
  const group = new THREE.Group();
  group.add(canopy, frame);
  group.visible = false;
  return group;
}

export function createPlayer(world) {
  const pos = new THREE.Vector3();
  const vel = new THREE.Vector3();
  const glider = buildGlider();

  const player = {
    pos,
    vel,
    glider,
    yaw: 1.75,
    pitch: -0.06,
    onGround: false,
    gliding: false,
    inAura: true,
    walkPhase: 0,

    spawn() {
      pos.set(world.spawn.x, world.spawn.y, world.spawn.z);
      vel.set(0, 0, 0);
      player.yaw = 1.75;
      player.pitch = -0.06;
      player.onGround = false;
      player.gliding = false;
      player.walkPhase = 0;
      player.inAura = world.lowGravityAt(pos.x, pos.y + 0.9, pos.z);
      return player;
    },

    eye(out) {
      return out.set(pos.x, pos.y + EYE, pos.z);
    },

    overlapsBlock(x, y, z) {
      const minX = x + 0.02;
      const maxX = x + 0.98;
      const minY = y + 0.02;
      const maxY = y + 0.98;
      const minZ = z + 0.02;
      const maxZ = z + 0.98;
      return (
        pos.x + HALF > minX &&
        pos.x - HALF < maxX &&
        pos.y + BODY > minY &&
        pos.y < maxY &&
        pos.z + HALF > minZ &&
        pos.z - HALF < maxZ
      );
    },

    collides() {
      const x0 = Math.floor(pos.x - HALF + EPS);
      const x1 = Math.floor(pos.x + HALF - EPS);
      const y0 = Math.floor(pos.y + EPS);
      const y1 = Math.floor(pos.y + BODY - EPS);
      const z0 = Math.floor(pos.z - HALF + EPS);
      const z1 = Math.floor(pos.z + HALF - EPS);
      for (let y = y0; y <= y1; y += 1) {
        for (let z = z0; z <= z1; z += 1) {
          for (let x = x0; x <= x1; x += 1) {
            if (world.get(x, y, z) !== 0) return true;
          }
        }
      }
      return false;
    },

    moveAxis(axis, delta) {
      if (delta === 0) return false;
      const before = pos[axis];
      pos[axis] += delta;
      if (!player.collides()) return false;

      if (axis === 'y') {
        if (delta > 0) {
          pos.y = Math.floor(pos.y + BODY) - BODY - EPS;
        } else {
          pos.y = Math.floor(pos.y) + 1 + EPS;
          player.onGround = true;
        }
        vel.y = 0;
      } else {
        if (delta > 0) pos[axis] = Math.floor(pos[axis] + HALF) - HALF - EPS;
        else pos[axis] = Math.floor(pos[axis] - HALF) + 1 + HALF + EPS;
        vel[axis] = 0;
      }
      if (player.collides()) {
        pos[axis] = before;
        vel[axis] = 0;
      }
      return true;
    },

    step(dt, input, allowJump) {
      player.inAura = world.lowGravityAt(pos.x, pos.y + 0.9, pos.z);
      const g = GRAVITY * (player.inAura ? LOW_GRAVITY : 1);

      if (allowJump && input.jumpPressed && player.onGround) {
        vel.y = player.inAura ? JUMP_IN_AURA : JUMP_NORMAL;
        player.onGround = false;
      }
      if (!player.onGround && input.jumpHeld && vel.y < 0.4) player.gliding = true;
      if (player.onGround) player.gliding = false;

      const sin = Math.sin(player.yaw);
      const cos = Math.cos(player.yaw);
      const fx = -sin;
      const fz = -cos;
      const rx = cos;
      const rz = -sin;
      let wishX = fx * input.fwd + rx * input.strafe;
      let wishZ = fz * input.fwd + rz * input.strafe;
      const wishLen = Math.hypot(wishX, wishZ);
      if (wishLen > 1) {
        wishX /= wishLen;
        wishZ /= wishLen;
      }
      const target = player.gliding ? GLIDE_SPEED : WALK;
      const accel = player.onGround ? 55 : 20;
      const blend = Math.min(1, accel * dt);
      if (wishLen > 0.05) {
        vel.x += (wishX * target - vel.x) * blend;
        vel.z += (wishZ * target - vel.z) * blend;
      } else {
        const drag = player.onGround ? Math.min(1, 12 * dt) : Math.min(1, 1.4 * dt);
        vel.x -= vel.x * drag;
        vel.z -= vel.z * drag;
      }

      if (player.gliding) {
        vel.y = Math.max(vel.y - g * 0.16 * dt, -GLIDE_FALL);
      } else {
        vel.y = Math.max(vel.y - g * dt, -TERMINAL_FALL);
      }

      player.onGround = false;
      player.moveAxis('x', vel.x * dt);
      player.moveAxis('z', vel.z * dt);
      player.moveAxis('y', vel.y * dt);
      if (player.gliding && player.onGround) player.gliding = false;

      if (player.onGround && wishLen > 0.05) player.walkPhase += dt * 9;
      else if (player.onGround) player.walkPhase += dt * 1.2;
    },

    update(dt, input) {
      const steps = Math.min(6, Math.max(1, Math.ceil(dt / 0.018)));
      const sub = dt / steps;
      for (let i = 0; i < steps; i += 1) player.step(sub, input, i === 0);
    },

    applyCamera(camera, time) {
      const bob = player.onGround && !player.gliding ? Math.sin(player.walkPhase) * 0.028 : 0;
      camera.position.set(pos.x, pos.y + EYE + bob, pos.z);
      camera.rotation.order = 'YXZ';
      const roll = player.gliding ? Math.sin(time * 2.1) * 0.022 : 0;
      camera.rotation.set(player.pitch, player.yaw, roll);
      glider.visible = player.gliding;
      if (player.gliding) glider.rotation.z = Math.sin(time * 1.8) * 0.035;
    },
  };

  return player;
}
