// Development harness (not shipped inside game/). It drives desktop Chrome through the DevTools
// protocol to play Skybound Blocks and save real screenshots.
//
//   node tools/capture.mjs shots    # write screenshots/*.jpg from the staged scenes
//   node tools/capture.mjs smoke    # boot, walk, jump, glide, break, place, lose, win, restart
//   node tools/capture.mjs all
//
// Start the game first with `node serve.ts` (or set GAME_URL). Requires Node 22+ and Chrome.
// CHROME_PATH overrides the browser location; HEADFUL=1 shows the window and enables the real
// pointer-lock check.

import { spawn } from 'node:child_process';
import { mkdirSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const CHROME = process.env.CHROME_PATH ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const BASE = process.env.GAME_URL ?? 'http://localhost:8080';
const DEBUG_PORT = 9333;
const VIEWPORT = { width: 1280, height: 720 };
const HEADFUL = process.env.HEADFUL === '1';
const SCREENSHOT_DIR = join(new URL('..', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'), 'screenshots');
const SCREENSHOT_CAP = 262144;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** Minimal DevTools-protocol client over the browser's WebSocket. */
class Devtools {
  constructor(socket) {
    this.socket = socket;
    this.lastId = 0;
    this.waiting = new Map();
    this.subscribers = new Map();

    socket.addEventListener('message', (event) => {
      const message = JSON.parse(event.data);

      if (typeof message.id === 'number') {
        const pending = this.waiting.get(message.id);
        if (pending === undefined) return;
        this.waiting.delete(message.id);
        if (message.error) pending.reject(new Error(`${message.error.message} (${message.error.code})`));
        else pending.resolve(message.result);
        return;
      }

      if (typeof message.method === 'string') {
        for (const listener of this.subscribers.get(message.method) ?? []) listener(message.params);
      }
    });
  }

  send(method, params = {}) {
    return new Promise((resolve, reject) => {
      const id = this.lastId + 1;
      this.lastId = id;
      this.waiting.set(id, { resolve, reject });
      this.socket.send(JSON.stringify({ id, method, params }));
    });
  }

  on(method, listener) {
    if (!this.subscribers.has(method)) this.subscribers.set(method, []);
    this.subscribers.get(method).push(listener);
  }
}

async function launchChrome() {
  const profile = join(tmpdir(), `skybound-capture-${Date.now()}`);
  mkdirSync(profile, { recursive: true });

  const args = [
    `--remote-debugging-port=${DEBUG_PORT}`,
    `--user-data-dir=${profile}`,
    '--no-first-run',
    '--no-default-browser-check',
    '--hide-scrollbars',
    '--mute-audio',
    '--force-device-scale-factor=1',
    `--window-size=${VIEWPORT.width},${VIEWPORT.height}`,
    '--enable-unsafe-swiftshader',
  ];
  args.push(HEADFUL ? '--window-position=40,40' : '--headless=new');
  args.push('about:blank');

  const chrome = spawn(CHROME, args, { stdio: 'ignore' });

  for (let attempt = 0; attempt < 80; attempt += 1) {
    try {
      const response = await fetch(`http://127.0.0.1:${DEBUG_PORT}/json/list`);
      if (response.ok) {
        const targets = await response.json();
        const page = targets.find((target) => target.type === 'page');
        if (page !== undefined) return { chrome, page };
      }
    } catch {
      // Debug port not open yet.
    }
    await sleep(250);
  }
  throw new Error('Chrome never opened its DevTools port');
}

async function attach(page) {
  const socket = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    socket.addEventListener('open', resolve, { once: true });
    socket.addEventListener('error', reject, { once: true });
  });
  return new Devtools(socket);
}

/** Collects page errors, error/warning console calls and error-level log entries. */
function watchForErrors(devtools) {
  const problems = [];

  devtools.on('Runtime.exceptionThrown', (params) => {
    const detail = params.exceptionDetails;
    const frame = detail.stackTrace?.callFrames?.[0];
    problems.push(`EXCEPTION ${detail.text} ${detail.exception?.description ?? ''} ${frame ? `at ${frame.url}:${frame.lineNumber}` : ''}`.trim());
  });

  devtools.on('Runtime.consoleAPICalled', (params) => {
    if (params.type !== 'error' && params.type !== 'warning') return;
    const text = params.args.map((arg) => arg.value ?? arg.description ?? '').join(' ');
    problems.push(`${params.type.toUpperCase()} ${text}`);
  });

  devtools.on('Log.entryAdded', (params) => {
    if (params.entry.level === 'error') problems.push(`LOG ${params.entry.text}`);
  });

  return problems;
}

async function evaluate(devtools, expression) {
  const result = await devtools.send('Runtime.evaluate', {
    expression,
    returnByValue: true,
    awaitPromise: true,
  });

  if (result.exceptionDetails) {
    const description = result.exceptionDetails.exception?.description ?? result.exceptionDetails.text;
    throw new Error(`evaluate failed: ${description}`);
  }
  return result.result.value;
}

async function waitFor(devtools, expression, timeout = 30000) {
  const started = Date.now();
  while (Date.now() - started < timeout) {
    if (await evaluate(devtools, expression)) return;
    await sleep(150);
  }
  throw new Error(`timed out waiting for ${expression}`);
}

async function open(devtools, url) {
  await devtools.send('Page.navigate', { url });
  await sleep(600);
}

async function saveScreenshot(devtools, file) {
  const shot = await devtools.send('Page.captureScreenshot', {
    format: 'jpeg',
    quality: 82,
    fromSurface: true,
    clip: { x: 0, y: 0, width: VIEWPORT.width, height: VIEWPORT.height, scale: 1 },
  });

  writeFileSync(file, Buffer.from(shot.data, 'base64'));
  const bytes = statSync(file).size;
  console.log(`saved ${file} (${(bytes / 1024).toFixed(0)} KiB)`);
  if (bytes > SCREENSHOT_CAP) console.log(`  WARNING: over the ${SCREENSHOT_CAP}-byte screenshot cap`);
  return bytes;
}

async function stagedShot(devtools, scene, file) {
  await open(devtools, `${BASE}/?shot=${scene}&seed=7`);
  await waitFor(devtools, 'window.__shotReady === true');
  await sleep(350);
  await saveScreenshot(devtools, file);
}

async function pressKey(devtools, type, code, keyName) {
  const virtualKey = keyName.length === 1 ? keyName.toUpperCase().charCodeAt(0) : 32;
  await devtools.send('Input.dispatchKeyEvent', {
    type,
    code,
    key: keyName,
    windowsVirtualKeyCode: virtualKey,
  });
}

async function clickCenter(devtools, button) {
  const point = { x: VIEWPORT.width / 2, y: VIEWPORT.height / 2 };
  await devtools.send('Input.dispatchMouseEvent', {
    type: 'mousePressed', ...point, button, clickCount: 1,
  });
  await devtools.send('Input.dispatchMouseEvent', {
    type: 'mouseReleased', ...point, button, clickCount: 1,
  });
}

async function clickSelector(devtools, selector) {
  const point = await evaluate(
    devtools,
    `(() => {
      const rect = document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect();
      return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
    })()`,
  );

  await devtools.send('Input.dispatchMouseEvent', {
    type: 'mousePressed', x: point.x, y: point.y, button: 'left', clickCount: 1,
  });
  await devtools.send('Input.dispatchMouseEvent', {
    type: 'mouseReleased', x: point.x, y: point.y, button: 'left', clickCount: 1,
  });
}

async function focusPage(devtools) {
  await devtools.send('Page.bringToFront');
  await devtools.send('Emulation.setFocusEmulationEnabled', { enabled: true }).catch(() => {});
}

/** The scripted play-test. Returns the list of failed check labels. */
async function smoke(devtools) {
  const failures = [];

  function check(ok, label, detail = '') {
    console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}${detail === '' ? '' : ` — ${detail}`}`);
    if (!ok) failures.push(label);
  }

  await open(devtools, `${BASE}/?debug=1&seed=7`);
  await waitFor(
    devtools,
    '!!window.__debug && document.getElementById("boot").classList.contains("hidden")',
  );

  check(true, 'loads and hides the loading screen');
  check(await evaluate(devtools, 'window.__debug.run.mode === "title"'), 'opens on the title screen');
  check(
    await evaluate(devtools, '!document.getElementById("title").classList.contains("hidden")'),
    'title overlay is visible',
  );

  await focusPage(devtools);
  await clickSelector(devtools, '#start-btn');
  await sleep(900);

  check(await evaluate(devtools, 'window.__debug.run.mode === "play"'), 'Start enters play');
  check(
    await evaluate(devtools, '!document.getElementById("hud").classList.contains("hidden")'),
    'HUD becomes visible',
  );
  check(
    await evaluate(devtools, 'document.getElementById("title").classList.contains("hidden")'),
    'title screen hides',
  );

  const locked = await evaluate(
    devtools,
    'document.pointerLockElement === document.getElementById("game")',
  );
  console.log(
    `INFO  focus=${await evaluate(devtools, 'document.hasFocus()')} ` +
    `attempts=${await evaluate(devtools, 'window.__lockAttempts ?? 0')} ` +
    `error=${await evaluate(devtools, 'window.__lockError ?? "none"')} ` +
    `pointerLock=${locked}`,
  );
  if (HEADFUL) check(locked, 'Start engages pointer lock');

  const spawn = await evaluate(devtools, 'window.__debug.position()');
  check(spawn.y > 0, 'spawn is in the sky', `y=${spawn.y.toFixed(1)}`);

  // Walking.
  await sleep(400);
  const walkStart = await evaluate(devtools, 'window.__debug.position()');
  await pressKey(devtools, 'keyDown', 'KeyW', 'w');
  await sleep(650);
  await pressKey(devtools, 'keyUp', 'KeyW', 'w');
  const walkEnd = await evaluate(devtools, 'window.__debug.position()');
  const walked = Math.hypot(walkEnd.x - walkStart.x, walkEnd.z - walkStart.z);
  check(walked > 1.2, 'W walks the body', `${walked.toFixed(2)} blocks`);

  // Jumping.
  const jumpStart = await evaluate(devtools, 'window.__debug.position()');
  await pressKey(devtools, 'keyDown', 'Space', ' ');
  await sleep(120);
  await pressKey(devtools, 'keyUp', 'Space', ' ');
  await sleep(220);
  const jumpEnd = await evaluate(devtools, 'window.__debug.position()');
  check(jumpEnd.y > jumpStart.y + 0.35, 'Space jumps', `+${(jumpEnd.y - jumpStart.y).toFixed(2)} y`);

  // Gliding.
  await evaluate(devtools, 'window.__debug.teleport(0, 72, 0)');
  await sleep(450);
  await pressKey(devtools, 'keyDown', 'Space', ' ');
  await sleep(500);
  const glide = await evaluate(
    devtools,
    '({ gliding: window.__debug.soul().gliding, y: window.__debug.position().y })',
  );
  await pressKey(devtools, 'keyUp', 'Space', ' ');
  check(glide.gliding, 'Space in mid-air opens the glider', `y=${glide.y.toFixed(1)}`);

  // Aim at a clean column, then break and place through the same path a click takes.
  const target = await evaluate(devtools, `(() => {
    const d = window.__debug;
    const x = Math.floor(d.world.spawn.x) + 3;
    const z = Math.floor(d.world.spawn.z) + 3;
    const top = d.world.surfaceHeight(x, z);
    d.teleport(x + 0.5, top + 1.05, z + 0.5);
    d.look(Math.PI, -0.9);
    d.player.applyCamera(d.view.camera, 0);
    const Vector3 = d.view.camera.position.constructor;
    const eye = d.player.eye(new Vector3());
    const dir = d.view.camera.getWorldDirection(new Vector3());
    return { top, hit: d.world.raycast(eye, dir, 6.4) };
  })()`);
  check(Boolean(target.hit), 'looking down targets a block');

  const broken = await evaluate(devtools, `(() => {
    const before = window.__debug.world.edits;
    const ok = window.__debug.breakAhead();
    return { ok, edits: window.__debug.world.edits - before };
  })()`);
  check(broken.ok === true && broken.edits === 1, 'breakAhead removes exactly one block');

  const placed = await evaluate(devtools, `(() => {
    const before = window.__debug.world.edits;
    const ok = window.__debug.placeAhead();
    return { ok, edits: window.__debug.world.edits - before };
  })()`);
  check(placed.ok === true && placed.edits === 1, 'placeAhead adds exactly one block');

  if (locked) {
    const beforeClick = await evaluate(devtools, `(() => {
      const d = window.__debug;
      const x = Math.floor(d.world.spawn.x) - 2;
      const z = Math.floor(d.world.spawn.z) + 4;
      const top = d.world.surfaceHeight(x, z);
      d.teleport(x + 0.5, top + 1.05, z + 0.5);
      d.look(0.4, -1.1);
      d.player.applyCamera(d.view.camera, 0);
      return { edits: d.world.edits, aim: Boolean(d.aim()) };
    })()`);

    await clickCenter(devtools, 'left');
    await sleep(400);
    const afterLeft = await evaluate(devtools, 'window.__debug.world.edits');
    check(
      beforeClick.aim && afterLeft > beforeClick.edits,
      'a real left click breaks a block under pointer lock',
    );

    const beforeRight = await evaluate(devtools, 'window.__debug.world.edits');
    await clickCenter(devtools, 'right');
    await sleep(400);
    check(
      await evaluate(devtools, 'window.__debug.world.edits') > beforeRight,
      'a real right click places a block under pointer lock',
    );

    const yawBefore = await evaluate(devtools, 'window.__debug.player.yaw');
    await evaluate(
      devtools,
      'window.dispatchEvent(new MouseEvent("mousemove", { movementX: 140, movementY: 20, bubbles: true }))',
    );
    await sleep(250);
    const yawAfter = await evaluate(devtools, 'window.__debug.player.yaw');
    check(
      Math.abs(yawAfter - yawBefore) > 0.05,
      'pointer-locked mouse movement turns the view',
      `${(yawAfter - yawBefore).toFixed(3)} rad`,
    );
  }

  // Digit keys choose a hotbar slot.
  await evaluate(
    devtools,
    'window.dispatchEvent(new KeyboardEvent("keydown", { code: "Digit5", key: "5", bubbles: true }))',
  );
  await sleep(250);
  const selected = await evaluate(devtools, 'window.__debug.run.selected');
  check(selected === 4, 'digit keys pick a hotbar slot', `slot=${selected + 1}`);

  // The void claims the run.
  await evaluate(devtools, 'window.__debug.teleport(0, -30, 0)');
  await sleep(400);
  check(await evaluate(devtools, 'window.__debug.run.mode === "lost"'), 'falling into the void loses');
  check(
    await evaluate(devtools, '!document.getElementById("end").classList.contains("hidden")'),
    'lose screen appears',
  );

  await clickSelector(devtools, '#again-btn');
  await sleep(1200);
  check(await evaluate(devtools, 'window.__debug.run.mode === "play"'), 'Play again starts a fresh run');
  check(await evaluate(devtools, 'window.__debug.position().y > 0'), 'the fresh run spawns in the sky');

  // Mine a real crystal spire, one shard short of the goal.
  const finale = await evaluate(devtools, `(() => {
    const d = window.__debug;
    const spire = d.world.spires.find((s) => s.height >= 2) ?? d.world.spires[0];
    if (!spire) return { error: 'no spire' };

    const px = spire.x + 3;
    const pz = spire.z;
    const top = d.world.surfaceHeight(px, pz);
    d.teleport(px + 0.5, top + 1.05, pz + 0.5);

    const eyeY = top + 1.05 + 1.62;
    const dx = spire.x + 0.5 - (px + 0.5);
    const dy = spire.y + 0.5 - eyeY;
    const dz = spire.z + 0.5 - (pz + 0.5);
    d.look(Math.atan2(-dx, -dz), Math.atan2(dy, Math.hypot(dx, dz)));
    d.player.applyCamera(d.view.camera, 0);

    d.run.shards = 11;
    d.hud.setShards(11);

    let result = null;
    for (let i = 0; i < 8 && d.run.mode === 'play'; i += 1) result = d.breakAhead();
    return { result, mode: d.run.mode, shards: d.run.shards };
  })()`);
  check(finale.mode === 'won', 'the twelfth shard wins the run', JSON.stringify(finale));
  check(
    await evaluate(devtools, '!document.getElementById("end").classList.contains("hidden")'),
    'win screen appears',
  );

  return failures;
}

// ---------------------------------------------------------------------- main

const mode = process.argv[2] ?? 'all';
const { chrome, page } = await launchChrome();
let exitCode = 0;

try {
  const devtools = await attach(page);
  await devtools.send('Page.enable');
  await devtools.send('Runtime.enable');
  await devtools.send('Log.enable');
  await devtools.send('Emulation.setDeviceMetricsOverride', {
    width: VIEWPORT.width,
    height: VIEWPORT.height,
    deviceScaleFactor: 1,
    mobile: false,
  });

  const problems = watchForErrors(devtools);

  try {
    if (mode === 'shots' || mode === 'all') {
      mkdirSync(SCREENSHOT_DIR, { recursive: true });
      await stagedShot(devtools, 'sunset', join(SCREENSHOT_DIR, '1-sunset.jpg'));
      await stagedShot(devtools, 'build', join(SCREENSHOT_DIR, '2-build.jpg'));
      await stagedShot(devtools, 'glide', join(SCREENSHOT_DIR, '3-glide.jpg'));
      await stagedShot(devtools, 'night', join(SCREENSHOT_DIR, '4-night.jpg'));

      // The title screen is captured for review only, so it stays out of the four shipped shots.
      await open(devtools, `${BASE}/?seed=7`);
      await waitFor(devtools, 'document.getElementById("boot").classList.contains("hidden")');
      await sleep(900);
      await saveScreenshot(devtools, join(tmpdir(), 'skybound-title.jpg'));
    }

    if (mode === 'smoke' || mode === 'all') {
      const failures = await smoke(devtools);
      if (failures.length > 0) {
        exitCode = 1;
        console.log(`SMOKE FAILURES: ${failures.join(', ')}`);
      } else {
        console.log('SMOKE OK');
      }
    }
  } finally {
    if (problems.length > 0) {
      exitCode = 1;
      console.log('--- browser console problems ---');
      [...new Set(problems)].forEach((problem) => console.log(problem));
    } else {
      console.log('--- no browser console errors ---');
    }
  }
} finally {
  chrome.kill('SIGKILL');
}

process.exit(exitCode);
