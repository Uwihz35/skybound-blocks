// Skybound Blocks hands in here. This is a plain Node 22+ program with no dependencies: it copies
// the playable game/ folder and the screenshots/ folder beside this file into the output directory,
// then writes dossier.json with the kit's vendored builder. The bytes the dossier hashes are the
// exact bytes game/ ships, because nothing rewrites them on the way through.
//
// Local hand-in:
//   mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts
//
// The scorer sets MAKEFUN_OUTPUT_DIR itself (it is /output there); the fallback keeps the same
// command working outside its container.

import { cpSync, existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDossier } from './vendor/makefun-game.ts';

const projectRoot = fileURLToPath(new URL('.', import.meta.url));
const outputDir = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

// The scorer's own caps, named once so the dossier call below reads as policy, not loose numbers.
const CAPS = {
  text_max_bytes: 163840,
  screenshots: { max: 4, max_bytes: 262144 },
  game_max_files: 993,
  game_max_bytes: 50331648,
  game_path_max_bytes: 1000,
};

/** Replace a previous copy so a removed file cannot linger in the hand-in. */
function stage(source: string, destination: string) {
  if (existsSync(destination)) rmSync(destination, { recursive: true, force: true });
  if (existsSync(source)) cpSync(source, destination, { recursive: true });
}

mkdirSync(outputDir, { recursive: true });
stage(join(projectRoot, 'game'), join(outputDir, 'game'));
stage(join(projectRoot, 'screenshots'), join(outputDir, 'screenshots'));

writeFileSync(join(outputDir, 'dossier.json'), buildDossier(outputDir, CAPS));

console.log(`Skybound Blocks handed in at ${join(outputDir, 'dossier.json')}`);
