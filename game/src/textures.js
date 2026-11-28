// Everything the game draws is painted here on a canvas at load: a 4 x 4 pixel-art block atlas, a soft
// tileable cloud sheet, and the radial glow used for crystal haloes. No image files, no network.
import * as THREE from '../vendor/three.module.min.js';
import { makeRng } from './random.js';

const TILE = 32;
const GRID = 4;
const ATLAS = TILE * GRID;
const TILE_GUTTER = 0.35;
const CLOUD_SIZE = 256;
const GLOW_SIZE = 128;

function painter(ctx, rng) {
  return {
    px(x, y, color) {
      ctx.fillStyle = color;
      ctx.fillRect(x, y, 1, 1);
    },
    noise(x, y, w, h, colors) {
      for (let j = 0; j < h; j += 1) {
        for (let i = 0; i < w; i += 1) {
          ctx.fillStyle = colors[(rng() * colors.length) | 0];
          ctx.fillRect(x + i, y + j, 1, 1);
        }
      }
    },
    speckles(x, y, w, h, colors, count) {
      for (let i = 0; i < count; i += 1) {
        ctx.fillStyle = colors[(rng() * colors.length) | 0];
        ctx.fillRect(x + ((rng() * w) | 0), y + ((rng() * h) | 0), 1 + ((rng() * 2) | 0), 1);
      }
    },
  };
}

function grassTop(ctx, rng) {
  const p = painter(ctx, rng);
  p.noise(0, 0, TILE, TILE, ['#6fbf4a', '#68b745', '#79c851', '#61ae3e', '#74c44d']);
  p.speckles(0, 0, TILE, TILE, ['#8ada5e', '#4f9c37', '#93e068'], 34);
  for (let i = 0; i < 9; i += 1) {
    const x = (rng() * 30) | 0;
    const y = (rng() * 30) | 0;
    ctx.fillStyle = '#8ede62';
    ctx.fillRect(x, y, 1, 2);
  }
}

function dirtBase(ctx, rng, y = 0, h = TILE) {
  const p = painter(ctx, rng);
  p.noise(0, y, TILE, h, ['#8a5a3c', '#835337', '#93613f', '#7b4c31', '#966743']);
  p.speckles(0, y, TILE, h, ['#6d4229', '#a06d47', '#5f3822'], 44);
}

function grassSide(ctx, rng) {
  dirtBase(ctx, rng);
  for (let x = 0; x < TILE; x += 1) {
    const depth = 7 + ((rng() * 5) | 0);
    for (let y = 0; y < depth; y += 1) {
      ctx.fillStyle = ['#6fbf4a', '#67b744', '#7acb53', '#5da83c'][(rng() * 4) | 0];
      ctx.fillRect(x, y, 1, 1);
    }
    if (rng() < 0.3) {
      ctx.fillStyle = '#5da83c';
      ctx.fillRect(x, depth, 1, 1);
    }
  }
  const p = painter(ctx, rng);
  p.speckles(0, 12, TILE, 20, ['#6d4229', '#a06d47'], 14);
}

function stoneTile(ctx, rng) {
  const p = painter(ctx, rng);
  p.noise(0, 0, TILE, TILE, ['#8d949e', '#878e98', '#969da7', '#7f8690', '#9099a3']);
  p.speckles(0, 0, TILE, TILE, ['#7a818b', '#a2a9b3', '#727983'], 40);
  ctx.strokeStyle = 'rgba(94,101,112,0.65)';
  ctx.lineWidth = 1;
  for (let c = 0; c < 4; c += 1) {
    let x = (rng() * TILE) | 0;
    let y = (rng() * TILE) | 0;
    ctx.beginPath();
    ctx.moveTo(x + 0.5, y + 0.5);
    for (let s = 0; s < 3; s += 1) {
      x += ((rng() * 7) | 0) - 3;
      y += ((rng() * 7) | 0) - 3;
      ctx.lineTo(x + 0.5, y + 0.5);
    }
    ctx.stroke();
  }
}

function woodSide(ctx, rng) {
  const shades = ['#7b5330', '#75502d', '#825934', '#6d4a2a', '#875e38'];
  for (let x = 0; x < TILE; x += 1) {
    ctx.fillStyle = shades[(rng() * shades.length) | 0];
    ctx.fillRect(x, 0, 1, TILE);
  }
  for (let i = 0; i < 7; i += 1) {
    const x = (rng() * TILE) | 0;
    ctx.fillStyle = rng() < 0.5 ? '#5d3d22' : '#946a41';
    ctx.fillRect(x, 0, 1, TILE);
  }
  for (let i = 0; i < 4; i += 1) {
    const x = (rng() * 28) | 0;
    const y = (rng() * 26) | 0;
    ctx.fillStyle = '#5c3b20';
    ctx.fillRect(x, y, 3, 2);
    ctx.fillStyle = '#9a7044';
    ctx.fillRect(x, y, 3, 1);
  }
}

function woodTop(ctx, rng) {
  ctx.fillStyle = '#a3754a';
  ctx.fillRect(0, 0, TILE, TILE);
  const p = painter(ctx, rng);
  p.speckles(0, 0, TILE, TILE, ['#b3834f', '#966a41', '#ad7c4a'], 30);
  const cx = 16;
  const cy = 16;
  const ring = ['#7d5732', '#b8895a', '#8b6239', '#c09060'];
  for (let r = 2; r < 16; r += 2) {
    ctx.strokeStyle = ring[(r / 2) % ring.length];
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(cx + 0.5, cy + 0.5, r, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.fillStyle = '#6b4828';
  ctx.fillRect(cx - 1, cy - 1, 3, 3);
}

function leavesTile(ctx, rng) {
  const greens = ['#4f9e3f', '#57a945', '#61b44d', '#478f37', '#6bbd55'];
  for (let y = 0; y < TILE; y += 1) {
    for (let x = 0; x < TILE; x += 1) {
      if (rng() < 0.115) continue;
      ctx.fillStyle = greens[(rng() * greens.length) | 0];
      ctx.fillRect(x, y, 1, 1);
    }
  }
  for (let i = 0; i < 24; i += 1) {
    ctx.fillStyle = rng() < 0.5 ? '#7ccf63' : '#3d7d2f';
    ctx.fillRect((rng() * 30) | 0, (rng() * 30) | 0, 2, 1);
  }
}

function crystalTile(ctx, rng) {
  ctx.fillStyle = '#2f8fae';
  ctx.fillRect(0, 0, TILE, TILE);
  const facets = ['#9df3ff', '#6fd9f2', '#4db8d6', '#bff8ff', '#3fa3c1', '#86e9fa'];
  for (let i = 0; i < 9; i += 1) {
    ctx.fillStyle = facets[(rng() * facets.length) | 0];
    const ax = (rng() * TILE) | 0;
    const ay = (rng() * TILE) | 0;
    ctx.beginPath();
    ctx.moveTo(ax, ay);
    ctx.lineTo(ax + 6 + ((rng() * 14) | 0), ay + ((rng() * 10) | 0) - 5);
    ctx.lineTo(ax + ((rng() * 8) | 0) - 4, ay + 8 + ((rng() * 12) | 0));
    ctx.closePath();
    ctx.fill();
  }
  ctx.strokeStyle = 'rgba(235,254,255,0.85)';
  ctx.lineWidth = 1;
  for (let i = 0; i < 5; i += 1) {
    const x = 4 + ((rng() * 24) | 0);
    const y = 4 + ((rng() * 24) | 0);
    ctx.beginPath();
    ctx.moveTo(x + 0.5, y + 0.5);
    ctx.lineTo(x + 3.5, y - 4.5);
    ctx.stroke();
  }
  for (let i = 0; i < 10; i += 1) {
    ctx.fillStyle = '#f2ffff';
    ctx.fillRect((rng() * 30) | 0, (rng() * 30) | 0, 2, 1);
  }
}

export function createAtlas() {
  const canvas = document.createElement('canvas');
  canvas.width = ATLAS;
  canvas.height = ATLAS;
  const ctx = canvas.getContext('2d');
  ctx.imageSmoothingEnabled = false;

  const cells = [grassTop, grassSide, dirtBase, stoneTile, woodSide, woodTop, leavesTile, crystalTile];
  cells.forEach((paint, index) => {
    ctx.save();
    ctx.translate((index % GRID) * TILE, Math.floor(index / GRID) * TILE);
    ctx.beginPath();
    ctx.rect(0, 0, TILE, TILE);
    ctx.clip();
    paint(ctx, makeRng(0xa53f19 + index * 7919));
    ctx.restore();
  });

  const texture = new THREE.CanvasTexture(canvas);
  texture.magFilter = THREE.NearestFilter;
  texture.minFilter = THREE.NearestFilter;
  texture.generateMipmaps = false;
  texture.wrapS = THREE.ClampToEdgeWrapping;
  texture.wrapT = THREE.ClampToEdgeWrapping;

  const inset = TILE_GUTTER / ATLAS;
  function tileRect(index) {
    const col = index % GRID;
    const row = Math.floor(index / GRID);
    return {
      u0: (col * TILE) / ATLAS + inset,
      u1: ((col + 1) * TILE) / ATLAS - inset,
      v1: 1 - (row * TILE) / ATLAS - inset,
      v0: 1 - ((row + 1) * TILE) / ATLAS + inset,
    };
  }

  /** A crisp swatch of one tile, for the hotbar. */
  function tileCanvas(index, size = 48) {
    const out = document.createElement('canvas');
    out.width = size;
    out.height = size;
    const c = out.getContext('2d');
    c.imageSmoothingEnabled = false;
    const col = index % GRID;
    const row = Math.floor(index / GRID);
    c.drawImage(canvas, col * TILE, row * TILE, TILE, TILE, 0, 0, size, size);
    return out;
  }

  return { texture, tileRect, tileCanvas, source: canvas };
}

function blob(ctx, x, y, r, alpha) {
  const g = ctx.createRadialGradient(x, y, 0, x, y, r);
  g.addColorStop(0, `rgba(255,255,255,${alpha})`);
  g.addColorStop(0.55, `rgba(232,244,252,${alpha * 0.55})`);
  g.addColorStop(1, 'rgba(232,244,252,0)');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fill();
}

export function createCloudTexture() {
  const size = CLOUD_SIZE;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const rng = makeRng(0x51c10d);
  ctx.globalCompositeOperation = 'lighter';
  for (let i = 0; i < 34; i += 1) {
    const x = rng() * size;
    const y = rng() * size;
    const r = 18 + rng() * 38;
    const alpha = 0.16 + rng() * 0.2;
    for (const ox of [-size, 0, size]) {
      for (const oy of [-size, 0, size]) blob(ctx, x + ox, y + oy, r, alpha);
    }
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.anisotropy = 1;
  return texture;
}

export function createGlowTexture() {
  const size = GLOW_SIZE;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  g.addColorStop(0, 'rgba(245,255,255,1)');
  g.addColorStop(0.18, 'rgba(150,246,255,0.85)');
  g.addColorStop(0.45, 'rgba(92,224,255,0.32)');
  g.addColorStop(1, 'rgba(70,190,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  const texture = new THREE.CanvasTexture(canvas);
  return texture;
}
