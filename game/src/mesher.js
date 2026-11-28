// Turns one 16 x 16 x 80 chunk of voxels into a single buffer geometry: only exposed faces, baked
// corner occlusion (the soft darkening where blocks meet), atlas UVs, and a 0/1 glow flag on crystal
// faces so the shader can light them at night.
import * as THREE from '../vendor/three.module.min.js';
import { AIR, BLOCKS, tileFor } from './blocks.js';
import { CHUNK, HEIGHT } from './world.js';

// The four corners of a quad, counter-clockwise seen from outside: (0,0), (1,0), (1,1), (0,1).
const QUAD_CORNERS = [
  [0, 0],
  [1, 0],
  [1, 1],
  [0, 1],
];

// One entry of the light table per corner-occlusion count: 0 is buried, 3 is fully open.
const OCCLUSION_LIGHT = [0.58, 0.72, 0.86, 1.0];
const MAX_U16_VERTICES = 65535;

/**
 * A face is described by its outward normal, the two in-plane axes (u x v = n), the origin corner and
 * how brightly the flat side catches the light. The per-corner geometry is derived once at load.
 */
function makeFace(normal, u, v, origin, light, kind) {
  const corners = QUAD_CORNERS.map(([du, dv]) => {
    const alongU = [u[0] * (du ? 1 : -1), u[1] * (du ? 1 : -1), u[2] * (du ? 1 : -1)];
    const alongV = [v[0] * (dv ? 1 : -1), v[1] * (dv ? 1 : -1), v[2] * (dv ? 1 : -1)];
    return {
      du,
      dv,
      offset: [
        origin[0] + u[0] * du + v[0] * dv,
        origin[1] + u[1] * du + v[1] * dv,
        origin[2] + u[2] * du + v[2] * dv,
      ],
      nearU: alongU,
      nearV: alongV,
    };
  });
  return { normal, u, v, origin, light, kind, corners };
}

const FACES = [
  makeFace([1, 0, 0], [0, 0, -1], [0, 1, 0], [1, 0, 1], 0.84, 'side'),
  makeFace([-1, 0, 0], [0, 0, 1], [0, 1, 0], [0, 0, 0], 0.78, 'side'),
  makeFace([0, 1, 0], [1, 0, 0], [0, 0, -1], [0, 1, 1], 1.0, 'top'),
  makeFace([0, -1, 0], [1, 0, 0], [0, 0, 1], [0, 0, 0], 0.55, 'bottom'),
  makeFace([0, 0, 1], [1, 0, 0], [0, 1, 0], [0, 0, 1], 0.73, 'side'),
  makeFace([0, 0, -1], [-1, 0, 0], [0, 1, 0], [1, 0, 0], 0.68, 'side'),
];

const cellAt = (lx, lz, y) => (y * CHUNK + lz) * CHUNK + lx;

export function buildChunkGeometry(world, cx, cz, atlas) {
  const chunk = world.chunkData(cx, cz);
  if (!chunk || chunk.solid === 0) return null;

  const positions = [];
  const normals = [];
  const uvs = [];
  const shades = [];
  const glows = [];
  const indices = [];
  const baseX = cx * CHUNK;
  const baseZ = cz * CHUNK;
  const solidAt = (x, y, z) => world.get(x, y, z) !== AIR;
  const yStart = Math.max(0, chunk.minY);
  const yEnd = Math.min(HEIGHT - 1, chunk.maxY);

  for (let y = yStart; y <= yEnd; y += 1) {
    for (let lz = 0; lz < CHUNK; lz += 1) {
      for (let lx = 0; lx < CHUNK; lx += 1) {
        const id = chunk.data[cellAt(lx, lz, y)];
        if (id === AIR) continue;
        const block = BLOCKS[id];
        if (!block) continue;

        const wx = baseX + lx;
        const wz = baseZ + lz;

        for (let f = 0; f < FACES.length; f += 1) {
          const face = FACES[f];
          const nx = wx + face.normal[0];
          const ny = y + face.normal[1];
          const nz = wz + face.normal[2];
          if (solidAt(nx, ny, nz)) continue;

          const rect = atlas.tileRect(tileFor(id, face.kind));
          const firstVertex = positions.length / 3;
          const glow = block.glow ? 1 : 0;

          for (let c = 0; c < 4; c += 1) {
            const corner = face.corners[c];
            const sideU = solidAt(nx + corner.nearU[0], ny + corner.nearU[1], nz + corner.nearU[2]) ? 1 : 0;
            const sideV = solidAt(nx + corner.nearV[0], ny + corner.nearV[1], nz + corner.nearV[2]) ? 1 : 0;
            const diagonal = solidAt(
              nx + corner.nearU[0] + corner.nearV[0],
              ny + corner.nearU[1] + corner.nearV[1],
              nz + corner.nearU[2] + corner.nearV[2],
            ) ? 1 : 0;
            const lightIndex = sideU && sideV ? 0 : 3 - (sideU + sideV + diagonal);

            positions.push(
              lx + corner.offset[0],
              y + corner.offset[1],
              lz + corner.offset[2],
            );
            normals.push(face.normal[0], face.normal[1], face.normal[2]);
            uvs.push(
              rect.u0 + (rect.u1 - rect.u0) * corner.du,
              rect.v0 + (rect.v1 - rect.v0) * corner.dv,
            );
            shades.push(face.light * OCCLUSION_LIGHT[lightIndex]);
            glows.push(glow);
          }

          indices.push(
            firstVertex,
            firstVertex + 1,
            firstVertex + 2,
            firstVertex,
            firstVertex + 2,
            firstVertex + 3,
          );
        }
      }
    }
  }

  if (indices.length === 0) return null;

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(positions), 3));
  geometry.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(normals), 3));
  geometry.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(uvs), 2));
  geometry.setAttribute('aShade', new THREE.BufferAttribute(new Float32Array(shades), 1));
  geometry.setAttribute('aGlow', new THREE.BufferAttribute(new Float32Array(glows), 1));

  const vertexCount = positions.length / 3;
  const IndexArray = vertexCount > MAX_U16_VERTICES ? Uint32Array : Uint16Array;
  geometry.setIndex(new THREE.BufferAttribute(new IndexArray(indices), 1));
  geometry.computeBoundingSphere();
  return geometry;
}
