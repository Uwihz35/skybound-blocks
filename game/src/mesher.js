// Turns one 16 x 16 x 80 chunk of voxels into a single buffer geometry: only exposed faces, baked
// corner occlusion (the soft darkening where blocks meet), atlas UVs, and a 0/1 glow flag on crystal
// faces so the shader can light them at night.
import * as THREE from '../vendor/three.module.min.js';
import { AIR, BLOCKS, tileFor } from './blocks.js';
import { CHUNK, HEIGHT } from './world.js';

// Each face: outward normal n, in-plane axes u and v (u x v = n), base corner o, and a flat shade.
// Corners run (0,0), (1,0), (1,1), (0,1), which is counter-clockwise seen from outside.
const FACES = [
  { n: [1, 0, 0], u: [0, 0, -1], v: [0, 1, 0], o: [1, 0, 1], shade: 0.84, side: 'side' },
  { n: [-1, 0, 0], u: [0, 0, 1], v: [0, 1, 0], o: [0, 0, 0], shade: 0.78, side: 'side' },
  { n: [0, 1, 0], u: [1, 0, 0], v: [0, 0, -1], o: [0, 1, 1], shade: 1.0, side: 'top' },
  { n: [0, -1, 0], u: [1, 0, 0], v: [0, 0, 1], o: [0, 0, 0], shade: 0.55, side: 'bottom' },
  { n: [0, 0, 1], u: [1, 0, 0], v: [0, 1, 0], o: [0, 0, 1], shade: 0.73, side: 'side' },
  { n: [0, 0, -1], u: [-1, 0, 0], v: [0, 1, 0], o: [1, 0, 0], shade: 0.68, side: 'side' },
];

const CORNERS = [
  [0, 0],
  [1, 0],
  [1, 1],
  [0, 1],
];

const AO_STEPS = [0.58, 0.72, 0.86, 1.0];
const MAX_U16_VERTICES = 65535;
const indexAt = (lx, lz, y) => (y * CHUNK + lz) * CHUNK + lx;

export function buildChunkGeometry(world, cx, cz, atlas) {
  const chunk = world.chunkData(cx, cz);
  if (!chunk || chunk.solid === 0) return null;

  const positions = [];
  const normals = [];
  const uvs = [];
  const shades = [];
  const glows = [];
  const indices = [];
  const originX = cx * CHUNK;
  const originZ = cz * CHUNK;

  const solidAt = (x, y, z) => world.get(x, y, z) !== AIR;

  for (let y = Math.max(0, chunk.minY); y <= Math.min(HEIGHT - 1, chunk.maxY); y += 1) {
    for (let lz = 0; lz < CHUNK; lz += 1) {
      for (let lx = 0; lx < CHUNK; lx += 1) {
        const id = chunk.data[indexAt(lx, lz, y)];
        if (id === AIR) continue;
        const block = BLOCKS[id];
        if (!block) continue;
        const wx = originX + lx;
        const wz = originZ + lz;

        for (let f = 0; f < FACES.length; f += 1) {
          const face = FACES[f];
          const nx = wx + face.n[0];
          const ny = y + face.n[1];
          const nz = wz + face.n[2];
          if (world.get(nx, ny, nz) !== AIR) continue;

          const rect = atlas.tileRect(tileFor(id, face.side));
          const vertexBase = positions.length / 3;
          const glow = block.glow ? 1 : 0;

          for (let c = 0; c < 4; c += 1) {
            const [du, dv] = CORNERS[c];
            const uSign = du ? 1 : -1;
            const vSign = dv ? 1 : -1;
            const su = [face.u[0] * uSign, face.u[1] * uSign, face.u[2] * uSign];
            const sv = [face.v[0] * vSign, face.v[1] * vSign, face.v[2] * vSign];
            const side1 = solidAt(nx + su[0], ny + su[1], nz + su[2]) ? 1 : 0;
            const side2 = solidAt(nx + sv[0], ny + sv[1], nz + sv[2]) ? 1 : 0;
            const corner = solidAt(nx + su[0] + sv[0], ny + su[1] + sv[1], nz + su[2] + sv[2]) ? 1 : 0;
            const ao = side1 && side2 ? 0 : 3 - (side1 + side2 + corner);

            positions.push(
              lx + face.o[0] + face.u[0] * du + face.v[0] * dv,
              y + face.o[1] + face.u[1] * du + face.v[1] * dv,
              lz + face.o[2] + face.u[2] * du + face.v[2] * dv,
            );
            normals.push(face.n[0], face.n[1], face.n[2]);
            uvs.push(
              rect.u0 + (rect.u1 - rect.u0) * du,
              rect.v0 + (rect.v1 - rect.v0) * dv,
            );
            shades.push(face.shade * AO_STEPS[ao]);
            glows.push(glow);
          }

          indices.push(vertexBase, vertexBase + 1, vertexBase + 2, vertexBase, vertexBase + 2, vertexBase + 3);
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
  geometry.setIndex(
    positions.length / 3 > MAX_U16_VERTICES
      ? new THREE.BufferAttribute(new Uint32Array(indices), 1)
      : new THREE.BufferAttribute(new Uint16Array(indices), 1),
  );
  geometry.computeBoundingSphere();
  return geometry;
}
