// Meshing: turn one chunk of voxel ids into one BufferGeometry.
//
// Only faces that touch air become triangles. Each corner of a face samples the three neighbouring
// cells just outside it, and the count of those that are solid darkens the corner slightly — cheap
// ambient occlusion that makes the block edges read clearly without any lights. Crystal faces also
// carry a glow flag the shader uses to switch them over to a pulsing self-lit look at night.

import * as THREE from '../vendor/three.module.min.js';
import { AIR, BLOCKS, tileFor } from './blocks.js';
import { CHUNK, HEIGHT } from './world.js';

// Corners are shared by every face, listed anticlockwise as seen from outside the block.
// Each also carries the UV corner it should take from the atlas cell.
const FACES = [
  {
    normal: [1, 0, 0],
    kind: 'side',
    light: 0.84,
    corners: [[1, 0, 0], [1, 0, 1], [1, 1, 1], [1, 1, 0]],
    uvs: [[0, 0], [1, 0], [1, 1], [0, 1]],
  },
  {
    normal: [-1, 0, 0],
    kind: 'side',
    light: 0.78,
    corners: [[0, 0, 1], [0, 0, 0], [0, 1, 0], [0, 1, 1]],
    uvs: [[1, 0], [0, 0], [0, 1], [1, 1]],
  },
  {
    normal: [0, 1, 0],
    kind: 'top',
    light: 1.0,
    corners: [[0, 1, 1], [1, 1, 1], [1, 1, 0], [0, 1, 0]],
    uvs: [[0, 0], [1, 0], [1, 1], [0, 1]],
  },
  {
    normal: [0, -1, 0],
    kind: 'bottom',
    light: 0.55,
    corners: [[0, 0, 0], [1, 0, 0], [1, 0, 1], [0, 0, 1]],
    uvs: [[0, 0], [1, 0], [1, 1], [0, 1]],
  },
  {
    normal: [0, 0, 1],
    kind: 'side',
    light: 0.73,
    corners: [[0, 0, 1], [1, 0, 1], [1, 1, 1], [0, 1, 1]],
    uvs: [[0, 0], [1, 0], [1, 1], [0, 1]],
  },
  {
    normal: [0, 0, -1],
    kind: 'side',
    light: 0.68,
    corners: [[1, 0, 0], [0, 0, 0], [0, 1, 0], [1, 1, 0]],
    uvs: [[0, 0], [1, 0], [1, 1], [0, 1]],
  },
];

// Corner light by how many of its three outer cells are solid; 0 means wedged into a corner.
const CORNER_LIGHT = [0.58, 0.72, 0.86, 1.0];
const UINT16_LIMIT = 65535;

const cellOffset = (lx, lz, y) => (y * CHUNK + lz) * CHUNK + lx;

export function buildChunkGeometry(world, cx, cz, atlas) {
  const chunk = world.chunkData(cx, cz);
  if (!chunk || chunk.count === 0) return null;

  const positions = [];
  const normals = [];
  const uvs = [];
  const shades = [];
  const glows = [];
  const indices = [];

  const baseX = cx * CHUNK;
  const baseZ = cz * CHUNK;
  const lowest = Math.max(0, chunk.low);
  const highest = Math.min(HEIGHT - 1, chunk.high);

  const solid = (x, y, z) => world.get(x, y, z) !== AIR;

  for (let y = lowest; y <= highest; y += 1) {
    for (let lz = 0; lz < CHUNK; lz += 1) {
      for (let lx = 0; lx < CHUNK; lx += 1) {
        const id = chunk.data[cellOffset(lx, lz, y)];
        if (id === AIR) continue;
        const spec = BLOCKS[id];
        if (spec === undefined) continue;

        const worldX = baseX + lx;
        const worldZ = baseZ + lz;

        for (const face of FACES) {
          const nx = worldX + face.normal[0];
          const ny = y + face.normal[1];
          const nz = worldZ + face.normal[2];
          if (solid(nx, ny, nz)) continue;

          const cell = atlas.tileRect(tileFor(id, face.kind));
          // In-plane axes for this face: the two entries of the normal that are zero.
          const axes = [0, 1, 2].filter((axis) => face.normal[axis] === 0);
          const glow = spec.glow ? 1 : 0;
          const base = positions.length / 3;

          for (let c = 0; c < 4; c += 1) {
            const corner = face.corners[c];
            const uv = face.uvs[c];

            // Directions from the face centre toward this corner, one per tangent axis.
            const tangents = axes.map((axis) => {
              const step = corner[axis] === 1 ? 1 : -1;
              const vector = [0, 0, 0];
              vector[axis] = step;
              return vector;
            });

            const sideA = solid(nx + tangents[0][0], ny + tangents[0][1], nz + tangents[0][2]) ? 1 : 0;
            const sideB = solid(nx + tangents[1][0], ny + tangents[1][1], nz + tangents[1][2]) ? 1 : 0;
            const diagonal = solid(
              nx + tangents[0][0] + tangents[1][0],
              ny + tangents[0][1] + tangents[1][1],
              nz + tangents[0][2] + tangents[1][2],
            ) ? 1 : 0;
            const occlusion = sideA && sideB ? 0 : 3 - (sideA + sideB + diagonal);

            positions.push(lx + corner[0], y + corner[1], lz + corner[2]);
            normals.push(face.normal[0], face.normal[1], face.normal[2]);
            uvs.push(
              uv[0] === 0 ? cell.u0 : cell.u1,
              uv[1] === 0 ? cell.v0 : cell.v1,
            );
            shades.push(face.light * CORNER_LIGHT[occlusion]);
            glows.push(glow);
          }

          indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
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
  const IndexArray = vertexCount > UINT16_LIMIT ? Uint32Array : Uint16Array;
  geometry.setIndex(new THREE.BufferAttribute(new IndexArray(indices), 1));
  geometry.computeBoundingSphere();
  return geometry;
}
