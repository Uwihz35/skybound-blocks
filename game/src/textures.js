// All of Skybound Blocks' art is painted into canvases before the first frame: a 4 x 4 atlas of
// 32-pixel block faces, one tileable cloud sheet, and the soft radial sprite that becomes a crystal
// halo. Nothing is fetched, so the game keeps its look with the network switched off.
//
// Painting order in the atlas is the TILE table in blocks.js: grass top, grass side, dirt, stone,
// wood side, wood top, leaves, crystal. The other eight cells stay transparent and unused.

import * as THREE from '../vendor/three.module.min.js';
import { makeRng } from './random.js';

const CELL = 32;
const GRID = 4;
const SHEET = CELL * GRID;
// A sliver of padding pulled in from each cell edge stops neighbouring cells bleeding in when the
// atlas is sampled at sharp angles.
const UV_INSET = 0.35;
const CLOUD_SHEET = 256;
const GLOW_SHEET = 128;

/**
 * A tiny painter bound to one cell. Everything works in single pixels so the result stays crisp
 * when the camera is close; `px` and `rect` write, `noise` and `dab` sprinkle.
 */
function brush(ctx, rng) {
  return {
    px(x, y, color) {
      ctx.fillStyle = color;
      ctx.fillRect(Math.round(x), Math.round(y), 1, 1);
    },

    rect(x, y, w, h) {
      ctx.fillRect(Math.round(x), Math.round(y), w, h);
    },

    grain(x, y, w, h, palette) {
      for (let row = 0; row < h; row += 1) {
        for (let col = 0; col < w; col += 1) {
          ctx.fillStyle = palette[(rng() * palette.length) | 0];
          ctx.fillRect(x + col, y + row, 1, 1);
        }
      }
    },

    dab(x, y, w, h, palette, count) {
      for (let i = 0; i < count; i += 1) {
        ctx.fillStyle = palette[(rng() * palette.length) | 0];
        ctx.fillRect(
          Math.round(x + rng() * w),
          Math.round(y + rng() * h),
          1 + ((rng() * 2) | 0),
          1,
        );
      }
    },

    speckle(x, y, w, h, colors, count) {
      this.dab(x, y, w, h, colors, count);
    },
  };
}

// -------------------------------------------------------------------- block faces

const GRASS_GREENS = ['#6fbf4a', '#68b745', '#79c851', '#61ae3e', '#74c44d'];

function paintGrassTop(ctx, rng) {
  const p = brush(ctx, rng);
  p.grain(0, 0, CELL, CELL, GRASS_GREENS);
  p.dab(0, 0, CELL, CELL, ['#89da5f', '#4f9c37', '#93e068'], 30);

  // A handful of two-pixel blades catch the light.
  for (let i = 0; i < 10; i += 1) {
    const x = (rng() * 30) | 0;
    const y = (rng() * 29) | 0;
    ctx.fillStyle = '#8ede62';
    ctx.fillRect(x, y, 1, 2);
  }
}

function paintDirt(ctx, rng, top = 0, height = CELL) {
  const p = brush(ctx, rng);
  p.grain(0, top, CELL, height, ['#8a5a3c', '#835337', '#93613f', '#7b4c31', '#966743']);
  p.dab(0, top, CELL, height, ['#6d4229', '#a06d47', '#5f3822'], 42);
}

function paintGrassSide(ctx, rng) {
  paintDirt(ctx, rng);

  // The green fringe hangs over the dirt at an uneven depth, then a few stray blades below it.
  const fringe = ['#6fbf4a', '#67b744', '#7acb53', '#5da83c'];
  for (let x = 0; x < CELL; x += 1) {
    const depth = 7 + ((rng() * 5) | 0);
    for (let y = 0; y < depth; y += 1) {
      ctx.fillStyle = fringe[(rng() * fringe.length) | 0];
      ctx.fillRect(x, y, 1, 1);
    }
    if (rng() < 0.3) {
      ctx.fillStyle = '#5da83c';
      ctx.fillRect(x, depth, 1, 1);
    }
  }
  brush(ctx, rng).dab(0, 12, CELL, 20, ['#6d4229', '#a06d47'], 12);
}

function paintStone(ctx, rng) {
  const p = brush(ctx, rng);
  p.grain(0, 0, CELL, CELL, ['#8d949e', '#878e98', '#969da7', '#7f8690', '#9099a3']);
  p.dab(0, 0, CELL, CELL, ['#7a818b', '#a2a9b3', '#727983'], 36);

  // Three short cracks, drawn as broken polylines.
  ctx.strokeStyle = 'rgba(92,99,110,0.7)';
  ctx.lineWidth = 1;
  for (let c = 0; c < 4; c += 1) {
    let x = (rng() * CELL) | 0;
    let y = (rng() * CELL) | 0;
    ctx.beginPath();
    ctx.moveTo(x + 0.5, y + 0.5);
    for (let step = 0; step < 3; step += 1) {
      x += ((rng() * 7) | 0) - 3;
      y += ((rng() * 7) | 0) - 3;
      ctx.lineTo(x + 0.5, y + 0.5);
    }
    ctx.stroke();
  }
}

function paintWoodSide(ctx, rng) {
  const boards = ['#7b5330', '#75502d', '#825934', '#6d4a2a', '#875e38'];
  for (let x = 0; x < CELL; x += 1) {
    ctx.fillStyle = boards[(rng() * boards.length) | 0];
    ctx.fillRect(x, 0, 1, CELL);
  }

  // Darker grain lines running the height of the block.
  for (let i = 0; i < 8; i += 1) {
    ctx.fillStyle = rng() < 0.5 ? '#5d3d22' : '#946a41';
    ctx.fillRect((rng() * CELL) | 0, 0, 1, CELL);
  }

  // Two knots: a dark notch with a lit edge.
  for (let i = 0; i < 3; i += 1) {
    const x = (rng() * 27) | 0;
    const y = (rng() * 25) | 0;
    ctx.fillStyle = '#5c3b20';
    ctx.fillRect(x, y, 3, 2);
    ctx.fillStyle = '#9a7044';
    ctx.fillRect(x, y, 3, 1);
  }
}

function paintWoodTop(ctx, rng) {
  ctx.fillStyle = '#a3754a';
  ctx.fillRect(0, 0, CELL, CELL);
  brush(ctx, rng).dab(0, 0, CELL, CELL, ['#b3834f', '#966a41', '#ad7c4a'], 26);

  // Concentric growth rings and a darker heart.
  const rings = ['#7d5732', '#b8895a', '#8b6239', '#c09060'];
  for (let radius = 2; radius < 16; radius += 2) {
    ctx.strokeStyle = rings[(radius / 2) % rings.length];
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(16.5, 16.5, radius, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.fillStyle = '#6b4828';
  ctx.fillRect(15, 15, 3, 3);
}

function paintLeaves(ctx, rng) {
  const greens = ['#4f9e3f', '#57a945', '#61b44d', '#478f37', '#6bbd55'];
  for (let y = 0; y < CELL; y += 1) {
    for (let x = 0; x < CELL; x += 1) {
      // Skipped pixels stay transparent; the material discards them, so the canopy looks lacy.
      if (rng() < 0.115) continue;
      ctx.fillStyle = greens[(rng() * greens.length) | 0];
      ctx.fillRect(x, y, 1, 1);
    }
  }
  for (let i = 0; i < 22; i += 1) {
    ctx.fillStyle = rng() < 0.5 ? '#7ccf63' : '#3d7d2f';
    ctx.fillRect((rng() * 30) | 0, (rng() * 30) | 0, 2, 1);
  }
}

function paintCrystal(ctx, rng) {
  ctx.fillStyle = '#2f8fae';
  ctx.fillRect(0, 0, CELL, CELL);

  // Overlapping triangular facets in six blues.
  const facets = ['#9df3ff', '#6fd9f2', '#4db8d6', '#bff8ff', '#3fa3c1', '#86e9fa'];
  for (let i = 0; i < 10; i += 1) {
    const ax = (rng() * CELL) | 0;
    const ay = (rng() * CELL) | 0;
    ctx.fillStyle = facets[(rng() * facets.length) | 0];
    ctx.beginPath();
    ctx.moveTo(ax, ay);
    ctx.lineTo(ax + 6 + ((rng() * 14) | 0), ay + ((rng() * 10) | 0) - 5);
    ctx.lineTo(ax + ((rng() * 8) | 0) - 4, ay + 8 + ((rng() * 12) | 0));
    ctx.closePath();
    ctx.fill();
  }

  // White glints along the facet edges.
  ctx.strokeStyle = 'rgba(236,254,255,0.85)';
  ctx.lineWidth = 1;
  for (let i = 0; i < 6; i += 1) {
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

// -------------------------------------------------------------------- assembly

const PAINTERS = [
  paintGrassTop,
  paintGrassSide,
  paintDirt,
  paintStone,
  paintWoodSide,
  paintWoodTop,
  paintLeaves,
  paintCrystal,
];

export function createAtlas() {
  const canvas = document.createElement('canvas');
  canvas.width = SHEET;
  canvas.height = SHEET;
  const ctx = canvas.getContext('2d');
  ctx.imageSmoothingEnabled = false;

  PAINTERS.forEach((paint, index) => {
    const col = index % GRID;
    const row = Math.floor(index / GRID);
    ctx.save();
    ctx.translate(col * CELL, row * CELL);
    ctx.beginPath();
    ctx.rect(0, 0, CELL, CELL);
    ctx.clip();
    // A fixed seed per cell keeps every reload pixel-identical.
    paint(ctx, makeRng(0x3c9a11 + index * 7919));
    ctx.restore();
  });

  const texture = new THREE.CanvasTexture(canvas);
  texture.magFilter = THREE.NearestFilter;
  texture.minFilter = THREE.NearestFilter;
  texture.generateMipmaps = false;
  texture.wrapS = THREE.ClampToEdgeWrapping;
  texture.wrapT = THREE.ClampToEdgeWrapping;

  const pad = UV_INSET / SHEET;
  const cell = CELL / SHEET;

  /** Normalised UV rectangle of one atlas cell. v0 is the cell's bottom edge. */
  function tileRect(index) {
    const col = index % GRID;
    const row = Math.floor(index / GRID);
    return {
      u0: col * cell + pad,
      u1: (col + 1) * cell - pad,
      v1: 1 - row * cell - pad,
      v0: 1 - (row + 1) * cell + pad,
    };
  }

  /** A crisp copy of one cell, sized for a hotbar swatch. */
  function tileCanvas(index, size = 48) {
    const out = document.createElement('canvas');
    out.width = size;
    out.height = size;
    const c = out.getContext('2d');
    c.imageSmoothingEnabled = false;
    c.drawImage(
      canvas,
      (index % GRID) * CELL,
      Math.floor(index / GRID) * CELL,
      CELL,
      CELL,
      0,
      0,
      size,
      size,
    );
    return out;
  }

  return { texture, tileRect, tileCanvas, source: canvas };
}

// -------------------------------------------------------------------- sky sprites

/** One soft round puff, used many times to build the cloud sheet. */
function puff(ctx, x, y, radius, alpha) {
  const gradient = ctx.createRadialGradient(x, y, 0, x, y, radius);
  gradient.addColorStop(0, `rgba(255,255,255,${alpha})`);
  gradient.addColorStop(0.55, `rgba(232,244,252,${alpha * 0.55})`);
  gradient.addColorStop(1, 'rgba(232,244,252,0)');
  ctx.fillStyle = gradient;
  ctx.beginPath();
  ctx.arc(x, y, radius, 0, Math.PI * 2);
  ctx.fill();
}

export function createCloudTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = CLOUD_SHEET;
  canvas.height = CLOUD_SHEET;
  const ctx = canvas.getContext('2d');
  const rng = makeRng(0x51c10d);

  // Puffs near an edge are repeated on the opposite side, which makes the sheet tile seamlessly.
  ctx.globalCompositeOperation = 'lighter';
  for (let i = 0; i < 34; i += 1) {
    const x = rng() * CLOUD_SHEET;
    const y = rng() * CLOUD_SHEET;
    const radius = 18 + rng() * 38;
    const alpha = 0.16 + rng() * 0.2;
    for (const ox of [-CLOUD_SHEET, 0, CLOUD_SHEET]) {
      for (const oy of [-CLOUD_SHEET, 0, CLOUD_SHEET]) {
        puff(ctx, x + ox, y + oy, radius, alpha);
      }
    }
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.anisotropy = 1;
  return texture;
}

export function createGlowTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = GLOW_SHEET;
  canvas.height = GLOW_SHEET;
  const ctx = canvas.getContext('2d');
  const half = GLOW_SHEET / 2;

  const gradient = ctx.createRadialGradient(half, half, 0, half, half, half);
  gradient.addColorStop(0, 'rgba(245,255,255,1)');
  gradient.addColorStop(0.18, 'rgba(150,246,255,0.85)');
  gradient.addColorStop(0.45, 'rgba(92,224,255,0.32)');
  gradient.addColorStop(1, 'rgba(70,190,255,0)');
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, GLOW_SHEET, GLOW_SHEET);

  return new THREE.CanvasTexture(canvas);
}
