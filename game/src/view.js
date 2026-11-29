// Rendering. One WebGLRenderer, one scene, and one shader material shared by every chunk mesh. The
// material combines the painted atlas with a directional sun (or moon), per-face flat shading,
// baked corner occlusion, a pulsing glow channel for crystal and distance fog whose colour the sky
// hands over every frame.
//
// Chunk meshes are created on demand and rebuilt only when world.takeDirty() reports them; a player
// edit therefore costs one or two small geometry rebuilds, not a world remesh.

import * as THREE from '../vendor/three.module.min.js';
import { CRYSTAL } from './blocks.js';
import { buildChunkGeometry } from './mesher.js';
import { CHUNK } from './world.js';

const FOG_NEAR = 95;
const FOG_FAR = 310;
const CRYSTAL_TINT = 0x9ff4ff;
const HIGHLIGHT_TINT = 0xffffff;
const HIGHLIGHT_SCALE = 1.006;

const blockVertex = /* glsl */ `
  attribute float aShade;
  attribute float aGlow;

  varying vec2 vUv;
  varying vec3 vNormal;
  varying vec3 vWorldPosition;
  varying float vShade;
  varying float vGlow;

  void main() {
    vUv = uv;
    vNormal = normal;
    vShade = aShade;
    vGlow = aGlow;

    vec4 worldPosition = modelMatrix * vec4(position, 1.0);
    vWorldPosition = worldPosition.xyz;
    gl_Position = projectionMatrix * viewMatrix * worldPosition;
  }
`;

const blockFragment = /* glsl */ `
  uniform sampler2D uMap;
  uniform vec3 uSunDir;
  uniform vec3 uSunColor;
  uniform vec3 uAmbient;
  uniform vec3 uFogColor;
  uniform float uFogNear;
  uniform float uFogFar;
  uniform float uNight;
  uniform float uTime;

  varying vec2 vUv;
  varying vec3 vNormal;
  varying vec3 vWorldPosition;
  varying float vShade;
  varying float vGlow;

  void main() {
    vec4 texel = texture2D(uMap, vUv);
    // Leaves are cut out on alpha; the atlas keeps those pixels transparent.
    if (texel.a < 0.5) discard;

    vec3 normal = normalize(vNormal);
    float daylight = max(dot(normal, normalize(uSunDir)), 0.0);
    vec3 lit = texel.rgb * (uAmbient + uSunColor * daylight);
    lit *= vShade;

    // Crystal breathes rather than obeys the sun; the night factor only strengthens it.
    float pulse = 0.74 + 0.26 * sin(
      uTime * 1.6 + vWorldPosition.x * 0.55 + vWorldPosition.z * 0.75 + vWorldPosition.y * 0.4
    );
    vec3 crystal = texel.rgb * (0.85 + uNight * 0.9) * pulse;
    crystal += vec3(0.08, 0.3, 0.38) * (0.12 + uNight * 0.75) * pulse;
    lit = mix(lit, crystal, vGlow);

    float distanceToEye = length(vWorldPosition - cameraPosition);
    float haze = smoothstep(uFogNear, uFogFar, distanceToEye);
    gl_FragColor = vec4(mix(lit, uFogColor, haze), 1.0);
  }
`;

const splitKey = (key) => key.split(',').map(Number);

export function createView(canvas, atlas) {
  const renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: true,
    powerPreference: 'high-performance',
  });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
  renderer.setSize(window.innerWidth, window.innerHeight, false);
  renderer.setClearColor(0x0a1424, 1);

  const scene = new THREE.Scene();
  scene.fog = new THREE.Fog(0x9fc4dd, FOG_NEAR, FOG_FAR);

  const camera = new THREE.PerspectiveCamera(74, window.innerWidth / window.innerHeight, 0.08, 900);
  scene.add(camera);

  const uniforms = {
    uMap: { value: atlas.texture },
    uSunDir: { value: new THREE.Vector3(0.4, 0.9, -0.3) },
    uSunColor: { value: new THREE.Color(0xfff1d8) },
    uAmbient: { value: new THREE.Color(0x8fa8c0) },
    uFogColor: { value: new THREE.Color(0x9fc4dd) },
    uFogNear: { value: FOG_NEAR },
    uFogFar: { value: FOG_FAR },
    uNight: { value: 0 },
    uTime: { value: 0 },
  };

  const material = new THREE.ShaderMaterial({
    uniforms,
    vertexShader: blockVertex,
    fragmentShader: blockFragment,
    side: THREE.DoubleSide,
  });

  const chunkGroup = new THREE.Group();
  scene.add(chunkGroup);
  const meshes = new Map();

  function removeChunk(key) {
    const mesh = meshes.get(key);
    if (mesh === undefined) return;
    chunkGroup.remove(mesh);
    mesh.geometry.dispose();
    meshes.delete(key);
  }

  function rebuildChunk(world, cx, cz) {
    const key = `${cx},${cz}`;
    removeChunk(key);

    const geometry = buildChunkGeometry(world, cx, cz, atlas);
    if (geometry === null) return;

    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.set(cx * CHUNK, 0, cz * CHUNK);
    mesh.matrixAutoUpdate = false;
    mesh.updateMatrix();
    chunkGroup.add(mesh);
    meshes.set(key, mesh);
  }

  /** Drops every existing mesh and builds one per non-empty chunk. */
  function buildWorld(world) {
    for (const key of [...meshes.keys()]) removeChunk(key);
    for (const key of world.filledChunks()) {
      const [cx, cz] = splitKey(key);
      rebuildChunk(world, cx, cz);
    }
  }

  /** Rebuilds the chunks edited since the previous frame. */
  function sync(world) {
    for (const key of world.takeDirty()) {
      const [cx, cz] = splitKey(key);
      rebuildChunk(world, cx, cz);
    }
  }

  const highlight = new THREE.LineSegments(
    new THREE.EdgesGeometry(
      new THREE.BoxGeometry(HIGHLIGHT_SCALE, HIGHLIGHT_SCALE, HIGHLIGHT_SCALE),
    ),
    new THREE.LineBasicMaterial({ color: HIGHLIGHT_TINT, transparent: true, opacity: 0.9 }),
  );
  highlight.visible = false;
  highlight.renderOrder = 2;
  scene.add(highlight);

  let glowPoints = null;
  let glowVersion = -1;

  /** Adds the additive point cloud that turns natural crystals into visible night lights. */
  function createGlow(texture) {
    const glowMaterial = new THREE.PointsMaterial({
      map: texture,
      color: CRYSTAL_TINT,
      size: 3.4,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      sizeAttenuation: true,
    });

    glowPoints = new THREE.Points(new THREE.BufferGeometry(), glowMaterial);
    glowPoints.frustumCulled = false;
    scene.add(glowPoints);
    return glowPoints;
  }

  /** Rebuilds the halo positions only when a crystal changed, then tracks the night factor. */
  function updateGlow(world, night) {
    if (glowPoints === null) return;

    if (glowVersion !== world.crystalVersion) {
      glowVersion = world.crystalVersion;
      const crystals = world.crystalPoints();
      const centres = new Float32Array(crystals.length * 3);

      for (let i = 0; i < crystals.length; i += 1) {
        const [x, y, z] = crystals[i];
        centres[i * 3] = x + 0.5;
        centres[i * 3 + 1] = y + 0.5;
        centres[i * 3 + 2] = z + 0.5;
      }

      glowPoints.geometry.dispose();
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute('position', new THREE.BufferAttribute(centres, 3));
      glowPoints.geometry = geometry;
    }

    glowPoints.material.opacity = 0.06 + night * 0.78;
  }

  /** Copies the sky's palette and fog distances onto the shader and scene fog. */
  function applySky(sky) {
    uniforms.uSunDir.value.copy(sky.sunDir);
    uniforms.uSunColor.value.copy(sky.sunColor).multiplyScalar(sky.sunStrength);
    uniforms.uAmbient.value.copy(sky.ambient);
    uniforms.uFogColor.value.copy(sky.fog);
    uniforms.uNight.value = sky.night;
    uniforms.uFogNear.value = sky.fogNear;
    uniforms.uFogFar.value = sky.fogFar;

    scene.fog.color.copy(sky.fog);
    scene.fog.near = sky.fogNear;
    scene.fog.far = sky.fogFar;
  }

  /** Outlines the aimed block, tinted cyan when that block is crystal. */
  function setHighlight(hit) {
    if (hit === null || hit === undefined) {
      highlight.visible = false;
      return;
    }
    highlight.visible = true;
    highlight.position.set(hit.x + 0.5, hit.y + 0.5, hit.z + 0.5);
    highlight.material.color.setHex(hit.id === CRYSTAL ? CRYSTAL_TINT : HIGHLIGHT_TINT);
  }

  function resize() {
    const width = window.innerWidth;
    const height = window.innerHeight;
    renderer.setSize(width, height, false);
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
  }
  window.addEventListener('resize', resize);

  return {
    scene,
    camera,
    renderer,
    uniforms,
    buildWorld,
    sync,
    createGlow,
    updateGlow,
    applySky,
    setHighlight,
    setTime: (time) => {
      uniforms.uTime.value = time;
    },
    render: () => renderer.render(scene, camera),
  };
}
