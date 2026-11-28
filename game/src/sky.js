// The sky: a gradient dome with the sun and moon drawn in the shader, a field of stars that fades in
// at night, and the palette that drives both the sky and the lighting on the blocks. A phase of 0.25
// is noon, 0.5 sunset, 0.75 midnight.
import * as THREE from '../vendor/three.module.min.js';
import { makeRng } from './random.js';

const domeVertex = /* glsl */ `
  varying vec3 vDir;
  void main() {
    vDir = position;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const domeFragment = /* glsl */ `
  uniform vec3 uZenith;
  uniform vec3 uHorizon;
  uniform vec3 uSunColor;
  uniform vec3 uSunDir;
  uniform float uWarm;
  uniform float uNight;

  varying vec3 vDir;

  void main() {
    vec3 d = normalize(vDir);
    float h = clamp(d.y * 0.5 + 0.5, 0.0, 1.0);
    vec3 col = mix(uHorizon, uZenith, smoothstep(0.46, 0.96, h));
    float band = 1.0 - smoothstep(0.0, 0.34, abs(d.y));
    col = mix(col, uHorizon * 1.12, uWarm * band * 0.6);

    float sun = max(dot(d, normalize(uSunDir)), 0.0);
    col += uSunColor * (pow(sun, 1300.0) * 3.2 + pow(sun, 28.0) * (0.16 + uWarm * 0.6));
    float moon = max(dot(d, normalize(-uSunDir)), 0.0);
    col += vec3(0.62, 0.72, 0.98) * pow(moon, 1600.0) * 1.5 * uNight;
    col += uHorizon * 0.06;

    gl_FragColor = vec4(col, 1.0);
  }
`;

const clamp01 = (v) => Math.max(0, Math.min(1, v));

/** Stars scattered over the upper hemisphere, thinning toward the horizon. */
function starField(count, radius, seed) {
  const rng = makeRng(seed);
  const points = new Float32Array(count * 3);

  for (let i = 0; i < count; i += 1) {
    const up = rng() * 2 - 1;
    const angle = rng() * Math.PI * 2;
    const ring = Math.sqrt(1 - up * up);
    points[i * 3] = Math.cos(angle) * ring * radius;
    points[i * 3 + 1] = Math.abs(up) * radius * 0.92 + 6;
    points[i * 3 + 2] = Math.sin(angle) * ring * radius;
  }
  return points;
}

const PALETTES = {
  day: { zen: 0x2f6fc4, hor: 0xb6dcf0, sun: 0xfff4dc, amb: 0xc6d6e2 },
  dusk: { zen: 0x3d3a78, hor: 0xff8b55, sun: 0xffc38a, amb: 0xe0b49a },
  night: { zen: 0x050b1e, hor: 0x16224a, sun: 0x9db9e8, amb: 0x46516e },
};

// Palette colours are built once: the per-frame update only copies and lerps them.
function paletteColors(palette) {
  return {
    zen: new THREE.Color(palette.zen),
    hor: new THREE.Color(palette.hor),
    sun: new THREE.Color(palette.sun),
    amb: new THREE.Color(palette.amb),
  };
}

const DAY_COLORS = paletteColors(PALETTES.day);
const DUSK_COLORS = paletteColors(PALETTES.dusk);
const NIGHT_COLORS = paletteColors(PALETTES.night);
const MOON_COOL = new THREE.Color(0x8fa8d8);
const MOON_WARM = new THREE.Color(0xa9c2ee);

function makeStars(count, radius, seed, color, size, rotationSpeed) {
  const points = new THREE.Points(
    new THREE.BufferGeometry().setAttribute(
      'position',
      new THREE.BufferAttribute(starField(count, radius, seed), 3),
    ),
    new THREE.PointsMaterial({
      color,
      size,
      sizeAttenuation: false,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      fog: false,
    }),
  );
  points.frustumCulled = false;
  points.userData.spin = rotationSpeed;
  return points;
}

export function createSky() {
  const group = new THREE.Group();

  const uniforms = {
    uZenith: { value: new THREE.Color(PALETTES.night.zen) },
    uHorizon: { value: new THREE.Color(PALETTES.night.hor) },
    uSunColor: { value: new THREE.Color(PALETTES.night.sun) },
    uSunDir: { value: new THREE.Vector3(0, -1, 0) },
    uWarm: { value: 0 },
    uNight: { value: 0 },
  };

  const dome = new THREE.Mesh(
    new THREE.SphereGeometry(520, 32, 20),
    new THREE.ShaderMaterial({
      uniforms,
      vertexShader: domeVertex,
      fragmentShader: domeFragment,
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
    }),
  );
  dome.frustumCulled = false;
  dome.renderOrder = -10;
  group.add(dome);

  const nearStars = makeStars(1100, 470, 0x57a1, 0xdfeaff, 1.4, 0.004);
  const brightStars = makeStars(70, 468, 0x9f01, 0xffffff, 2.6, 0.003);
  group.add(nearStars, brightStars);

  const sunDir = new THREE.Vector3();
  const moonDir = new THREE.Vector3();
  const lightDir = new THREE.Vector3();
  const sunColor = new THREE.Color();
  const ambient = new THREE.Color();
  const fog = new THREE.Color();
  const zen = new THREE.Color();
  const hor = new THREE.Color();
  const sun = new THREE.Color();

  const state = {
    sunDir,
    lightDir,
    sunColor,
    ambient,
    fog,
    sunStrength: 1,
    night: 0,
    warm: 0,
    dayness: 1,
    fogNear: 88,
    fogFar: 300,
  };

  function update(phase, elapsed, camera) {
    const orbit = phase * Math.PI * 2;
    sunDir.set(Math.cos(orbit) * 0.96, Math.sin(orbit), -0.3).normalize();
    moonDir.copy(sunDir).multiplyScalar(-1);

    const elevation = sunDir.y;
    const dayness = clamp01((elevation + 0.1) / 0.48);
    const night = clamp01((-elevation + 0.02) / 0.3);
    const warm = clamp01(1 - Math.abs(elevation) / 0.36) * (1 - night * 0.5);

    // Three palettes in a fixed order: night, then day by height, then dusk by warmth.
    zen.copy(NIGHT_COLORS.zen).lerp(DAY_COLORS.zen, dayness).lerp(DUSK_COLORS.zen, warm * 0.62);
    hor.copy(NIGHT_COLORS.hor).lerp(DAY_COLORS.hor, dayness).lerp(DUSK_COLORS.hor, warm * 0.88);
    sun.copy(NIGHT_COLORS.sun).lerp(DAY_COLORS.sun, dayness).lerp(DUSK_COLORS.sun, warm);
    ambient.copy(NIGHT_COLORS.amb).lerp(DAY_COLORS.amb, dayness).lerp(DUSK_COLORS.amb, warm * 0.75);
    fog.copy(hor);

    uniforms.uZenith.value.copy(zen);
    uniforms.uHorizon.value.copy(hor);
    uniforms.uSunColor.value.copy(sun);
    uniforms.uSunDir.value.copy(sunDir);
    uniforms.uWarm.value = warm;
    uniforms.uNight.value = night;

    // Sunlight by day, a cool moon by night.
    if (elevation >= 0) {
      lightDir.copy(sunDir);
      sunColor.copy(sun);
      state.sunStrength = 0.62 + dayness * 0.34;
    } else {
      lightDir.copy(moonDir);
      sunColor.copy(MOON_COOL).lerp(MOON_WARM, night);
      state.sunStrength = 0.36 + night * 0.22;
    }

    state.sunColor.copy(sunColor);
    state.ambient.copy(ambient);
    state.night = night;
    state.warm = warm;
    state.dayness = dayness;
    state.fogNear = 84 - night * 8;
    state.fogFar = 300 - night * 50;

    group.position.copy(camera.position);
    nearStars.rotation.y = elapsed * nearStars.userData.spin;
    brightStars.rotation.y = elapsed * brightStars.userData.spin;
    nearStars.material.opacity = night * 0.9;
    brightStars.material.opacity = night;
    return state;
  }

  return { group, update, state, uniforms };
}
