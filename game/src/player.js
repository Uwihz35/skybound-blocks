// The player's body and eye. Movement is a small AABB swept one axis at a time against the voxel
// field: move, and if the new box intersects anything, snap flush to the face that stopped it.
//
// Two numbers make the twist: inside an island's aura gravity is a third of normal and the jump
// impulse is much larger, and holding Space while falling opens a glider that caps the descent at a
// walking-ish speed while raising the top horizontal speed. That is how the gaps get crossed.

import * as THREE from '../vendor/three.module.min.js';

const HALF_WIDTH = 0.3;
const BODY_HEIGHT = 1.8;
const SKIN = 0.001;

const GRAVITY = 30;
const AURA_GRAVITY = 0.34;
const WALK_SPEED = 5.3;
const GLIDE_SPEED = 8.6;
const GLIDE_SINK = 1.5;
const JUMP_IN_AURA = 10.4;
const JUMP_PLAIN = 7.8;
const TERMINAL_FALL = 46;

const AIR_GRIP = 20;
const GROUND_GRIP = 55;
const GLIDE_LIFT = 0.16;

export const EYE = 1.62;

// Four canopy corners, then the same corners as a wire frame.
const CANOPY_CORNERS = [
  -2.6, 0.22, -1.35,
  0, 0.78, -2.9,
  2.6, 0.22, -1.35,
  0, 0.62, -1.1,
];
const CANOPY_COLOURS = [
  0.92, 0.48, 0.2,
  0.99, 0.66, 0.32,
  0.92, 0.48, 0.2,
  1.0, 0.88, 0.66,
];
const CANOPY_FACES = [0, 1, 3, 1, 2, 3, 0, 3, 2];
const FRAME_LINES = [
  -2.6, 0.22, -1.35, 0, 0.78, -2.9,
  0, 0.78, -2.9, 2.6, 0.22, -1.35,
  2.6, 0.22, -1.35, 0, 0.62, -1.1,
  0, 0.62, -1.1, -2.6, 0.22, -1.35,
];

function buildGlider() {
  const canopyGeometry = new THREE.BufferGeometry();
  canopyGeometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(CANOPY_CORNERS), 3));
  canopyGeometry.setAttribute('color', new THREE.BufferAttribute(new Float32Array(CANOPY_COLOURS), 3));
  canopyGeometry.setIndex(CANOPY_FACES);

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
      new THREE.BufferAttribute(new Float32Array(FRAME_LINES), 3),
    ),
    new THREE.LineBasicMaterial({ color: 0x3a2418, transparent: true, opacity: 0.9 }),
  );
  frame.frustumCulled = false;

  const group = new THREE.Group();
  group.add(canopy, frame);
  group.visible = false;
  return group;
}

/** Does the body box intersect one voxel? The 0.02 inset stops standing flush counting as a hit. */
function touchesVoxel(pos, x, y, z) {
  return (
    pos.x + HALF_WIDTH > x + 0.02 &&
    pos.x - HALF_WIDTH < x + 0.98 &&
    pos.y + BODY_HEIGHT > y + 0.02 &&
    pos.y < y + 0.98 &&
    pos.z + HALF_WIDTH > z + 0.02 &&
    pos.z - HALF_WIDTH < z + 0.98
  );
}

/** Walks every voxel the body box covers; true at the first solid one. */
function bodyInWorld(world, pos) {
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
  const position = new THREE.Vector3();
  const velocity = new THREE.Vector3();
  const glider = buildGlider();

  /**
   * Moves along one axis. On contact the position is clamped to the boundary of the block that was
   * entered, and that axis' velocity is cleared. Returns true when something was hit.
   */
  function sweep(axis, delta) {
    if (delta === 0) return false;

    const before = position[axis];
    position[axis] += delta;
    if (!bodyInWorld(world, position)) return false;

    if (axis === 'y') {
      position.y = delta > 0
        ? Math.floor(position.y + BODY_HEIGHT) - BODY_HEIGHT - SKIN
        : Math.floor(position.y) + 1 + SKIN;
      if (delta < 0) player.onGround = true;
    } else {
      position[axis] = delta > 0
        ? Math.floor(position[axis] + HALF_WIDTH) - HALF_WIDTH - SKIN
        : Math.floor(position[axis] - HALF_WIDTH) + 1 + HALF_WIDTH + SKIN;
    }
    velocity[axis] = 0;

    // Very tight corners can leave the snapped box inside a neighbour; give up the whole move then.
    if (bodyInWorld(world, position)) {
      position[axis] = before;
      velocity[axis] = 0;
    }
    return true;
  }

  const player = {
    pos: position,
    vel: velocity,
    glider,
    yaw: 1.75,
    pitch: -0.06,
    onGround: false,
    gliding: false,
    inAura: true,
    walkPhase: 0,

    spawn() {
      position.set(world.spawn.x, world.spawn.y, world.spawn.z);
      velocity.set(0, 0, 0);
      player.yaw = 1.75;
      player.pitch = -0.06;
      player.onGround = false;
      player.gliding = false;
      player.walkPhase = 0;
      player.inAura = world.lowGravityAt(position.x, position.y + 0.9, position.z);
      return player;
    },

    eye(out) {
      return out.set(position.x, position.y + EYE, position.z);
    },

    overlapsBlock(x, y, z) {
      return touchesVoxel(position, x, y, z);
    },

    collides() {
      return bodyInWorld(world, position);
    },

    moveAxis(axis, delta) {
      return sweep(axis, delta);
    },

    /** One physics tick. Jump input is only honoured on the first tick of a frame. */
    step(dt, input, allowJump) {
      player.inAura = world.lowGravityAt(position.x, position.y + 0.9, position.z);
      const gravity = GRAVITY * (player.inAura ? AURA_GRAVITY : 1);

      if (allowJump && input.jumpPressed && player.onGround) {
        velocity.y = player.inAura ? JUMP_IN_AURA : JUMP_PLAIN;
        player.onGround = false;
      }

      if (!player.onGround && input.jumpHeld && velocity.y < 0.4) player.gliding = true;
      if (player.onGround) player.gliding = false;

      // Heading from yaw: forward is -Z rotated, strafe is +X rotated.
      const sin = Math.sin(player.yaw);
      const cos = Math.cos(player.yaw);
      let wishX = -sin * input.fwd + cos * input.strafe;
      let wishZ = -cos * input.fwd - sin * input.strafe;

      const wishLength = Math.hypot(wishX, wishZ);
      if (wishLength > 1) {
        wishX /= wishLength;
        wishZ /= wishLength;
      }

      const topSpeed = player.gliding ? GLIDE_SPEED : WALK_SPEED;
      const grip = player.onGround ? GROUND_GRIP : AIR_GRIP;
      const blend = Math.min(1, grip * dt);

      if (wishLength > 0.05) {
        velocity.x += (wishX * topSpeed - velocity.x) * blend;
        velocity.z += (wishZ * topSpeed - velocity.z) * blend;
      } else {
        const drag = player.onGround ? Math.min(1, 12 * dt) : Math.min(1, 1.4 * dt);
        velocity.x -= velocity.x * drag;
        velocity.z -= velocity.z * drag;
      }

      if (player.gliding) {
        velocity.y = Math.max(velocity.y - gravity * GLIDE_LIFT * dt, -GLIDE_SINK);
      } else {
        velocity.y = Math.max(velocity.y - gravity * dt, -TERMINAL_FALL);
      }

      // Any ground contact from earlier in this tick is stale: the vertical sweep rediscovers it.
      player.onGround = false;
      sweep('x', velocity.x * dt);
      sweep('z', velocity.z * dt);
      sweep('y', velocity.y * dt);
      if (player.gliding && player.onGround) player.gliding = false;

      if (player.onGround) player.walkPhase += dt * (wishLength > 0.05 ? 9 : 1.2);
    },

    /** Splits a frame into ticks of at most ~18 ms so fast falls cannot tunnel through a block. */
    update(dt, input) {
      const ticks = Math.min(6, Math.max(1, Math.ceil(dt / 0.018)));
      const tick = dt / ticks;
      for (let i = 0; i < ticks; i += 1) player.step(tick, input, i === 0);
    },

    applyCamera(camera, time) {
      const bob = player.onGround && !player.gliding ? Math.sin(player.walkPhase) * 0.028 : 0;
      camera.position.set(position.x, position.y + EYE + bob, position.z);
      camera.rotation.order = 'YXZ';
      const roll = player.gliding ? Math.sin(time * 2.1) * 0.022 : 0;
      camera.rotation.set(player.pitch, player.yaw, roll);

      glider.visible = player.gliding;
      if (player.gliding) glider.rotation.z = Math.sin(time * 1.8) * 0.035;
    },
  };

  return player;
}
