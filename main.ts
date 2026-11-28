// Skybound Blocks hands in here (Node 22, standard library only). The game itself is game/: a plain
// static Three.js voxel sandbox of procedural floating islands, low-gravity auras, a glider and a
// day-night cycle, with every script, texture and vendor file local so it plays with the network off.
// This program copies game/ and screenshots/ from beside this file to /output and writes
// /output/dossier.json, the summary the judge reads, with the kit's vendored make.fun library, under
// the scorer's own size caps. It never rewrites the game: the bytes the gate hashes are the bytes the
// browser loads, so the dossier and the shipped game always agree.
//
// Serve it locally with `node serve.ts`, then open http://localhost:8080.
// Outside the grader's container, MAKEFUN_OUTPUT_DIR stands in for /output:
//   mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts

import { cpSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDossier } from './vendor/makefun-game.ts';

const here = fileURLToPath(new URL('.', import.meta.url));
const out = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

// The scorer's caps, named once so the dossier call reads as policy rather than loose numbers.
const TEXT_MAX_BYTES = 163840;
const SCREENSHOT_LIMITS = { max: 4, max_bytes: 262144 };
const GAME_LIMITS = { max_files: 993, max_bytes: 50331648, path_max_bytes: 1000 };

mkdirSync(out, { recursive: true });
cpSync(join(here, 'game'), join(out, 'game'), { recursive: true });
mkdirSync(join(out, 'screenshots'), { recursive: true });
if (existsSync(join(here, 'screenshots'))) cpSync(join(here, 'screenshots'), join(out, 'screenshots'), { recursive: true });

// The scorer's own caps (reference/gate.json): only text_max_bytes shapes the bytes; the others refuse an entry the
// scorer would refuse (more than 4 screenshots or one over 256 KiB; more than 993 files in game/ or 48 MiB of game
// files, in all, or a path under game/ over 1000 bytes: game/ counts beside /output's own 1000-entry cap, its
// screenshots/ and dossier.json).
writeFileSync(
  join(out, 'dossier.json'),
  buildDossier(out, {
    text_max_bytes: TEXT_MAX_BYTES,
    screenshots: SCREENSHOT_LIMITS,
    game_max_files: GAME_LIMITS.max_files,
    game_max_bytes: GAME_LIMITS.max_bytes,
    game_path_max_bytes: GAME_LIMITS.path_max_bytes,
  }),
);
