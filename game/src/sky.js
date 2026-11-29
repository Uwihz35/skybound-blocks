// The sky is drawn, not textured: one inward-facing dome whose shader paints a vertical gradient,
// a warm band around the horizon, the sun's disc and bloom, and a small moon on the opposite side.
// Two star fields fade in after dusk, and the same palette feeds the sunlight, ambient light and
// distance fog used on the blocks, so the whole scene turns over together.
//
// Phase runs 0 -> 1 over one full day: 0.25 is noon, 0.5 sunset, 0.75 midnight, 0 sunrise.

import * as THREE from '../vendor/three.module.min.js';
import { makeRng } from './random.js';

const DOME_RADIUS = 520;
const STAR_RADIUS = 470;

const domeVertex = /* glsl */ `
  varying vec3 vDirection;

  void main() {
    // The dome is centred on the camera every frame, so its local position is the view direction.
    vDirection = position;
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

  varying vec3 vDirection;

  void main() {
    vec3 dir = normalize(vDirection);
    float up = clamp(dir.y * 0.5 + 0.5, 0.0, 1.0);
    vec3 color = mix(uHorizon, uZenith, smoothstep(0.46, 0.96, up));

    // The sunset band clings to the horizon and dies away as the sun climbs or sinks.
    float band = 1.0 - smoothstep(0.0, 0.34, abs(dir.y));
    color = mix(color, uHorizon * 1.12, uWarm * band * 0.6);

    float sun = max(dot(dir, normalize(uSunDir)), 0.0);
    color += uSunColor * (pow(sun, 1300.0) * 3.2 + pow(sun, 28.0) * (0.16 + uWarm * 0.6));

    float moon = max(dot(dir, normalize(-uSunDir)), 0.0);
    color += vec3(0.62, 0.72, 0.98) * pow(moon, 1600.0) * 1.5 * uNight;

    color += uHorizon * 0.06;
    gl_FragColor = vec4(color, 1.0);
  }
`;

const PALETTES = {
  day: { zenith: 0x2f6fc4, horizon: 0xb6dcf0, sun: 0xfff4dc, ambient: 0xc6d6e2 },
  dusk: { zenith: 0x3d3a78, horizon: 0xff8b55, sun: 0xffc38a, ambient: 0xe0b49a },
  night: { zenith: 0x050b1e, horizon: 0x16224a, sun: 0x9db9e8, ambient: 0x46516e },
};

const clamp01 = (value) => Math.max(0, Math.min(1, value));

/** One colour triple per palette, made once so the frame loop only copies and lerps. */
function colorSet(palette) {
  return {
    zenith: new THREE.Color(palette.zenith),
    horizon: new THREE.Color(palette.horizon),
    sun: new THREE.Color(palette.sun),
    ambient: new THREE.Color(palette.ambient),
  };
}

const DAY = colorSet(PALETTES.day);
const DUSK = colorSet(PALETTES.dusk);
const NIGHT = colorSet(PALETTES.night);
const MOON_COOL = new THREE.Color(0x8fa8d8);
const MOON_WARM = new THREE.Color(0xa9c2ee);

/** A hemisphere of stars, thinning to nothing at the horizon line. */
function starPositions(count, seed) {
  const rng = makeRng(seed);
  const positions = new Float32Array(count * 3);

  for (let i = 0; i < count; i += 1) {
    const vertical = rng() * 2 - 1;
    const heading = rng() * Math.PI * 2;
    const ring = Math.sqrt(1 - vertical * vertical);
    positions[i * 3] = Math.cos(heading) * ring * STAR_RADIUS;
    positions[i * 3 + 1] = Math.abs(vertical) * STAR_RADIUS * 0.92 + 6;
    positions[i * 3 + 2] = Math.sin(heading) * ring * STAR_RADIUS;
  }
  return positions;
}

function starLayer(count, seed, color, size, spin) {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(starPositions(count, seed), 3));

  const points = new THREE.Points(
    geometry,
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
  points.userData.spin = spin;
  return points;
}

export function createSky() {
  const group = new THREE.Group();

  const uniforms = {
    uZenith: { value: new THREE.Color(PALETTES.night.zenith) },
    uHorizon: { value: new THREE.Color(PALETTES.night.horizon) },
    uSunColor: { value: new THREE.Color(PALETTES.night.sun) },
    uSunDir: { value: new THREE.Vector3(0, -1, 0) },
    uWarm: { value: 0 },
    uNight: { value: 0 },
  };

  const dome = new THREE.Mesh(
    new THREE.SphereGeometry(DOME_RADIUS, 32, 20),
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

  const faintStars = starLayer(1100, 0x57a1, 0xdfeaff, 1.4, 0.004);
  const brightStars = starLayer(70, 0x9f01, 0xffffff, 2.6, 0.003);
  group.add(faintStars, brightStars);

  const sunDirection = new THREE.Vector3();
  const moonDirection = new THREE.Vector3();
  const lightDirection = new THREE.Vector3();
  const sunColor = new THREE.Color();
  const ambient = new THREE.Color();
  const fog = new THREE.Color();
  const zenith = new THREE.Color();
  const horizon = new THREE.Color();
  const direct = new THREE.Color();

  // Mutated in place each frame; view.js and clouds.js read these same fields.
  const state = {
    sunDir: sunDirection,
    lightDir: lightDirection,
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
    sunDirection.set(Math.cos(orbit) * 0.96, Math.sin(orbit), -0.3).normalize();
    moonDirection.copy(sunDirection).multiplyScalar(-1);

    const elevation = sunDirection.y;
    const dayness = clamp01((elevation + 0.1) / 0.48);
    const night = clamp01((-elevation + 0.02) / 0.3);
    const warm = clamp01(1 - Math.abs(elevation) / 0.36) * (1 - night * 0.5);

    // Night first, then daylight by height, then the dusk wash over both.
    zenith.copy(NIGHT.zenith).lerp(DAY.zenith, dayness).lerp(DUSK.zenith, warm * 0.62);
    horizon.copy(NIGHT.horizon).lerp(DAY.horizon, dayness).lerp(DUSK.horizon, warm * 0.88);
    direct.copy(NIGHT.sun).lerp(DAY.sun, dayness).lerp(DUSK.sun, warm);
    ambient.copy(NIGHT.ambient).lerp(DAY.ambient, dayness).lerp(DUSK.ambient, warm * 0.75);
    fog.copy(horizon);

    uniforms.uZenith.value.copy(zenith);
    uniforms.uHorizon.value.copy(horizon);
    uniforms.uSunColor.value.copy(direct);
    uniforms.uSunDir.value.copy(sunDirection);
    uniforms.uWarm.value = warm;
    uniforms.uNight.value = night;

    // The block shader is lit by the sun while it is up and by the moon after it sets.
    if (elevation >= 0) {
      lightDirection.copy(sunDirection);
      sunColor.copy(direct);
      state.sunStrength = 0.62 + dayness * 0.34;
    } else {
      lightDirection.copy(moonDirection);
      sunColor.copy(MOON_COOL).lerp(MOON_WARM, night);
      state.sunStrength = 0.36 + night * 0.22;
    }

    state.ambient.copy(ambient);
    state.night = night;
    state.warm = warm;
    state.dayness = dayness;
    state.fogNear = 84 - night * 8;
    state.fogFar = 300 - night * 50;

    // The dome travels with the camera; the stars turn slowly all night.
    group.position.copy(camera.position);
    faintStars.rotation.y = elapsed * faintStars.userData.spin;
    brightStars.rotation.y = elapsed * brightStars.userData.spin;
    faintStars.material.opacity = night * 0.9;
    brightStars.material.opacity = night;

    return state;
  }

  return { group, update, state, uniforms };
}
