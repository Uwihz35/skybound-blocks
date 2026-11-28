// The player's body and camera: first-person walking, a jump that goes far higher inside an island's
// low-gravity aura, and a glider that catches the fall while Space is held. Collision is a swept AABB
// resolved one axis at a time against the voxel field.
import * as THREE from '../vendor/three.module.min.js';

const HALF_WIDTH = 0.3;
const BODY_HEIGHT = 1.8;
const SKIN = 0.001;
const GRAVITY = 30;
const AURA_GRAVITY_SCALE = 0.34;
const WALK_SPEED = 5.3;
const GLIDE_SPEED = 8.6;
const GLIDE_FALL_SPEED = 1.5;
const JUMP_AURA = 10.4;
const JUMP_PLAIN = 7.8;
const TERMINAL_FALL = 46;

export const EYE = 1.62;

// The wing is four corner points, fanned into a canopy plus a line frame.
const CANOPY_POINTS = [
  -2.6, 0.22, -1.35,
  0, 0.78, -2.9,
  2.6, 0.22, -1.35,
  0, 0.62, -1.1,
];
const CANOPY_COLORS = [
  0.92, 0.48, 0.2,
  0.99, 0.66, 0.32,
  0.92, 0.48, 0.2,
  1.0, 0.88, 0.66,
];
const CANOPY_TRIANGLES = [0, 1, 3, 1, 2, 3, 0, 3, 2];
const FRAME_SEGMENTS = [
  -2.6, 0.22, -1.35, 0, 0.78, -2.9,
  0, 0.78, -2.9, 2.6, 0.22, -1.35,
  2.6, 0.22, -1.35, 0, 0.62, -1.1,
  0, 0.62, -1.1, -2.6, 0.22, -1.35,
];

function buildGlider() {
  const canopyGeometry = new THREE.BufferGeometry();
  canopyGeometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(CANOPY_POINTS), 3));
  canopyGeometry.setAttribute('color', new THREE.BufferAttribute(new Float32Array(CANOPY_COLORS), 3));
  canopyGeometry.setIndex(CANOPY_TRIANGLES);

  const canopy = new THREE.Mesh(
    canopyGeometry,
    new THREE.MeshBasicMaterial({
      vertexColors: true,
      transparent: true,
      opacity: 0.75,
      side: THREE.DoubleSide,
      depthWrite: false,
    }),
  );
  canopy.frustumCulled = false;
  canopy.renderOrder = 3;

  const frame = new THREE.LineSegments(
    new THREE.BufferGeometry().setAttribute(
      'position',
      new THREE.BufferAttribute(new Float32Array(FRAME_SEGMENTS), 3),
    ),
    new THREE.LineBasicMaterial({ color: 0x3a2418, transparent: true, opacity: 0.9 }),
  );
  frame.frustumCulled = false;

  const group = new THREE.Group();
  group.add(canopy, frame);
  group.visible = false;
  return group;
}

/** True when the body box intersects the unit cube of a voxel. */
function bodyTouchesBlock(pos, x, y, z) {
  return (
    pos.x + HALF_WIDTH > x + 0.02 &&
    pos.x - HALF_WIDTH < x + 0.98 &&
    pos.y + BODY_HEIGHT > y + 0.02 &&
    pos.y < y + 0.98 &&
    pos.z + HALF_WIDTH > z + 0.02 &&
    pos.z - HALF_WIDTH < z + 0.98
  );
}

/** Walks the voxels the body box covers and reports the first solid one. */
function bodyOverlapsWorld(world, pos) {
  const x0 = Math.floor(pos.x - HALF_WIDTH + SKIN);
  const x1 = Math.floor(pos.x + HALF_WIDTH - SKIN);
  const y0 = Math.floor(pos.y + SKIN);
  const y1 = Math.floor(pos.y + BODY_HEIGHT - SKIN);
  const z0 = Math.floor(pos.z - HALF_WIDTH + SKIN);
  const z1 = Math.floor(pos.z + HALF_WIDTH - SKIN);

  for (let y = y0; y <= y1; y += 1) {
    for (let z = z0; z <= z1; z += 1) {
      for (let x = x0; x <= x1; x += 1) {
        if (world.get(x, y, z) !== 0) return true;
      }
    }
  }
  return false;
}

export function createPlayer(world) {
  const pos = new THREE.Vector3();
  const vel = new THREE.Vector3();
  const glider = buildGlider();

  /** Moves one axis by delta and lets the world stop the body at the contacted face. */
  function slide(axis, delta) {
    if (delta === 0) return false;
    const previous = pos[axis];
    pos[axis] += delta;
    if (!bodyOverlapsWorld(world, pos)) return false;

    if (axis === 'y') {
      pos.y = delta > 0
        ? Math.floor(pos.y + BODY_HEIGHT) - BODY_HEIGHT - SKIN
        : Math.floor(pos.y) + 1 + SKIN;
      if (delta < 0) player.onGround = true;
      vel.y = 0;
    } else {
      pos[axis] = delta > 0
        ? Math.floor(pos[axis] + HALF_WIDTH) - HALF_WIDTH - SKIN
        : Math.floor(pos[axis] - HALF_WIDTH) + 1 + HALF_WIDTH + SKIN;
      vel[axis] = 0;
    }

    if (bodyOverlapsWorld(world, pos)) {
      pos[axis] = previous;
      vel[axis] = 0;
    }
    return true;
  }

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
      return bodyTouchesBlock(pos, x, y, z);
    },

    collides() {
      return bodyOverlapsWorld(world, pos);
    },

    moveAxis(axis, delta) {
      return slide(axis, delta);
    },

    step(dt, input, allowJump) {
      player.inAura = world.lowGravityAt(pos.x, pos.y + 0.9, pos.z);
      const pull = GRAVITY * (player.inAura ? AURA_GRAVITY_SCALE : 1);

      if (allowJump && input.jumpPressed && player.onGround) {
        vel.y = player.inAura ? JUMP_AURA : JUMP_PLAIN;
        player.onGround = false;
      }
      if (!player.onGround && input.jumpHeld && vel.y < 0.4) player.gliding = true;
      if (player.onGround) player.gliding = false;

      // Heading: forward is -Z rotated by yaw, right is +X rotated by yaw.
      const sin = Math.sin(player.yaw);
      const cos = Math.cos(player.yaw);
      let wishX = -sin * input.fwd + cos * input.strafe;
      let wishZ = -cos * input.fwd - sin * input.strafe;
      const wishLen = Math.hypot(wishX, wishZ);
      if (wishLen > 1) {
        wishX /= wishLen;
        wishZ /= wishLen;
      }

      const topSpeed = player.gliding ? GLIDE_SPEED : WALK_SPEED;
      const grip = player.onGround ? 55 : 20;
      const blend = Math.min(1, grip * dt);
      if (wishLen > 0.05) {
        vel.x += (wishX * topSpeed - vel.x) * blend;
        vel.z += (wishZ * topSpeed - vel.z) * blend;
      } else {
        const drag = player.onGround ? Math.min(1, 12 * dt) : Math.min(1, 1.4 * dt);
        vel.x -= vel.x * drag;
        vel.z -= vel.z * drag;
      }

      if (player.gliding) {
        vel.y = Math.max(vel.y - pull * 0.16 * dt, -GLIDE_FALL_SPEED);
      } else {
        vel.y = Math.max(vel.y - pull * dt, -TERMINAL_FALL);
      }

      player.onGround = false;
      slide('x', vel.x * dt);
      slide('z', vel.z * dt);
      slide('y', vel.y * dt);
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
