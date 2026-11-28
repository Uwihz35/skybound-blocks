// The renderer and everything the camera sees: one shader material for all chunk meshes (atlas,
// sunlight, baked occlusion, crystal glow, distance fog), a block highlight, and one Points cloud of
// crystal haloes. Chunks rebuild only when the world says a block changed.
import * as THREE from '../vendor/three.module.min.js';
import { CRYSTAL } from './blocks.js';
import { buildChunkGeometry } from './mesher.js';
import { CHUNK } from './world.js';

const FOG_NEAR = 95;
const FOG_FAR = 310;
const HIGHLIGHT_COLOR = 0xffffff;
const CRYSTAL_COLOR = 0x9ff4ff;
const HIGHLIGHT_SIZE = 1.006;

const vertexShader = /* glsl */ `
  attribute float aShade;
  attribute float aGlow;
  varying vec2 vUv;
  varying vec3 vNormal;
  varying vec3 vWorld;
  varying float vShade;
  varying float vGlow;

  void main() {
    vUv = uv;
    vNormal = normal;
    vShade = aShade;
    vGlow = aGlow;
    vec4 world = modelMatrix * vec4(position, 1.0);
    vWorld = world.xyz;
    gl_Position = projectionMatrix * viewMatrix * world;
  }
`;

const fragmentShader = /* glsl */ `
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
  varying vec3 vWorld;
  varying float vShade;
  varying float vGlow;

  void main() {
    vec4 texel = texture2D(uMap, vUv);
    if (texel.a < 0.5) discard;

    vec3 n = normalize(vNormal);
    float sun = max(dot(n, normalize(uSunDir)), 0.0);
    vec3 lit = texel.rgb * (uAmbient + uSunColor * sun);
    lit *= vShade;

    float pulse = 0.74 + 0.26 * sin(uTime * 1.6 + vWorld.x * 0.55 + vWorld.z * 0.75 + vWorld.y * 0.4);
    vec3 crystal = texel.rgb * (0.85 + uNight * 0.9) * pulse;
    crystal += vec3(0.08, 0.3, 0.38) * (0.12 + uNight * 0.75) * pulse;
    lit = mix(lit, crystal, vGlow);

    float dist = length(vWorld - cameraPosition);
    float fog = smoothstep(uFogNear, uFogFar, dist);
    gl_FragColor = vec4(mix(lit, uFogColor, fog), 1.0);
  }
`;

const chunkKeyOf = (cx, cz) => `${cx},${cz}`;
const parseChunkKey = (key) => key.split(',').map(Number);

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
    vertexShader,
    fragmentShader,
    side: THREE.DoubleSide,
  });

  const chunkGroup = new THREE.Group();
  scene.add(chunkGroup);
  const meshes = new Map();

  function dropChunk(key) {
    const mesh = meshes.get(key);
    if (!mesh) return;
    chunkGroup.remove(mesh);
    mesh.geometry.dispose();
    meshes.delete(key);
  }

  function rebuildChunk(world, cx, cz) {
    const key = chunkKeyOf(cx, cz);
    dropChunk(key);

    const geometry = buildChunkGeometry(world, cx, cz, atlas);
    if (!geometry) return;

    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.set(cx * CHUNK, 0, cz * CHUNK);
    mesh.matrixAutoUpdate = false;
    mesh.updateMatrix();
    mesh.frustumCulled = true;
    chunkGroup.add(mesh);
    meshes.set(key, mesh);
  }

  /** Drops every chunk mesh and rebuilds from the current world. */
  function buildWorld(world) {
    [...meshes.keys()].forEach(dropChunk);
    for (const key of world.filledChunks()) {
      const [cx, cz] = parseChunkKey(key);
      rebuildChunk(world, cx, cz);
    }
  }

  /** Rebuilds only the chunks edited since the last call. */
  function sync(world) {
    const dirty = world.takeDirty();
    for (let i = 0; i < dirty.length; i += 1) {
      const [cx, cz] = parseChunkKey(dirty[i]);
      rebuildChunk(world, cx, cz);
    }
  }

  const highlight = new THREE.LineSegments(
    new THREE.EdgesGeometry(new THREE.BoxGeometry(HIGHLIGHT_SIZE, HIGHLIGHT_SIZE, HIGHLIGHT_SIZE)),
    new THREE.LineBasicMaterial({ color: HIGHLIGHT_COLOR, transparent: true, opacity: 0.9 }),
  );
  highlight.visible = false;
  highlight.renderOrder = 2;
  scene.add(highlight);

  let glowPoints = null;
  let glowVersion = -1;

  function createGlow(texture) {
    const glowMaterial = new THREE.PointsMaterial({
      map: texture,
      color: CRYSTAL_COLOR,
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

  /** Refreshes the halo positions only when a crystal changed, then follows the night factor. */
  function updateGlow(world, night) {
    if (!glowPoints) return;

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

  function applySky(sky) {
    uniforms.uSunDir.value.copy(sky.sunDir);
    uniforms.uSunColor.value.copy(sky.sunColor).multiplyScalar(sky.sunStrength);
    uniforms.uAmbient.value.copy(sky.ambient);
    uniforms.uFogColor.value.copy(sky.fog);
    uniforms.uNight.value = sky.night;
    scene.fog.color.copy(sky.fog);
    scene.fog.near = sky.fogNear;
    scene.fog.far = sky.fogFar;
    uniforms.uFogNear.value = sky.fogNear;
    uniforms.uFogFar.value = sky.fogFar;
  }

  function setHighlight(hit) {
    if (!hit) {
      highlight.visible = false;
      return;
    }
    highlight.visible = true;
    highlight.position.set(hit.x + 0.5, hit.y + 0.5, hit.z + 0.5);
    highlight.material.color.setHex(hit.id === CRYSTAL ? CRYSTAL_COLOR : HIGHLIGHT_COLOR);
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
    render: () => renderer.render(scene, camera),
    setTime: (t) => {
      uniforms.uTime.value = t;
    },
  };
}
