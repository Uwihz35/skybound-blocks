// Development tool (not shipped in game/): drives desktop Chrome over the DevTools protocol to
// play-test Skybound Blocks and save real screenshots. Needs only Node 22+ and Chrome.
//
//   node tools/capture.mjs shots     # write screenshots/*.jpg from the staged scenes
//   node tools/capture.mjs smoke     # start, move, jump, glide, break, place, lose, win, restart
//   node tools/capture.mjs all
import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const CHROME = process.env.CHROME_PATH ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const PORT = 9333;
const BASE = process.env.GAME_URL ?? 'http://localhost:8080';
const ROOT = new URL('..', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1');
const SHOTS = join(ROOT, 'screenshots');
const WIDTH = 1280;
const HEIGHT = 720;
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

class CDP {
  constructor(ws) {
    this.ws = ws;
    this.nextId = 1;
    this.pending = new Map();
    this.listeners = new Map();
    ws.addEventListener('message', (event) => {
      const msg = JSON.parse(event.data);
      if (msg.id) {
        const entry = this.pending.get(msg.id);
        if (entry) {
          this.pending.delete(msg.id);
          if (msg.error) entry.reject(new Error(`${msg.error.message} (${msg.error.code})`));
          else entry.resolve(msg.result);
        }
      } else if (msg.method) {
        (this.listeners.get(msg.method) ?? []).forEach((fn) => fn(msg.params));
      }
    });
  }

  send(method, params = {}) {
    return new Promise((resolve, reject) => {
      const id = this.nextId++;
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }

  on(method, fn) {
    if (!this.listeners.has(method)) this.listeners.set(method, []);
    this.listeners.get(method).push(fn);
  }
}

async function launchChrome() {
  const profile = join(tmpdir(), `skybound-chrome-${Date.now()}`);
  mkdirSync(profile, { recursive: true });
  const headful = process.env.HEADFUL === '1';
  const args = [
    `--remote-debugging-port=${PORT}`,
    `--user-data-dir=${profile}`,
    '--no-first-run',
    '--no-default-browser-check',
    '--hide-scrollbars',
    '--mute-audio',
    '--force-device-scale-factor=1',
    `--window-size=${WIDTH},${HEIGHT}`,
    '--enable-unsafe-swiftshader',
  ];
  if (headful) args.push('--window-position=40,40');
  else args.push('--headless=new');
  args.push('about:blank');
  const chrome = spawn(CHROME, args, { stdio: 'ignore' });

  for (let i = 0; i < 80; i += 1) {
    try {
      const res = await fetch(`http://127.0.0.1:${PORT}/json/list`);
      if (res.ok) {
        const pages = await res.json();
        const page = pages.find((p) => p.type === 'page');
        if (page) return { chrome, page };
      }
    } catch {
      /* not up yet */
    }
    await sleep(250);
  }
  throw new Error('Chrome did not open its debug port');
}

async function connect(page) {
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    ws.addEventListener('open', resolve, { once: true });
    ws.addEventListener('error', reject, { once: true });
  });
  return new CDP(ws);
}

function watchErrors(cdp) {
  const errors = [];
  cdp.on('Runtime.exceptionThrown', (event) => {
    const d = event.exceptionDetails;
    const stack = d.stackTrace?.callFrames?.[0];
    errors.push(`EXCEPTION ${d.text} ${d.exception?.description ?? ''} ${stack ? `at ${stack.url}:${stack.lineNumber}` : ''}`);
  });
  cdp.on('Runtime.consoleAPICalled', (event) => {
    if (event.type !== 'error' && event.type !== 'warning') return;
    const text = event.args.map((arg) => arg.value ?? arg.description ?? '').join(' ');
    errors.push(`${event.type.toUpperCase()} ${text}`);
  });
  cdp.on('Log.entryAdded', (event) => {
    if (event.entry.level === 'error') errors.push(`LOG ${event.entry.text}`);
  });
  return errors;
}

async function evaluate(cdp, expression, timeout = 15000) {
  const result = await cdp.send('Runtime.evaluate', {
    expression,
    returnByValue: true,
    awaitPromise: true,
  });
  if (result.exceptionDetails) {
    throw new Error(`evaluate failed: ${result.exceptionDetails.text} ${result.exceptionDetails.exception?.description ?? ''}`);
  }
  return result.result.value;
}

async function waitFor(cdp, expression, timeout = 25000) {
  const started = Date.now();
  while (Date.now() - started < timeout) {
    if (await evaluate(cdp, expression)) return true;
    await sleep(150);
  }
  throw new Error(`timed out waiting for ${expression}`);
}

async function openPage(cdp, url) {
  await cdp.send('Page.navigate', { url });
  await sleep(600);
}

async function lookAndHit(cdp) {
  await evaluate(cdp, `(() => {
    const d = window.__debug;
    d.player.applyCamera(d.view.camera, 0);
    return true;
  })()`);
}

async function capture(cdp, out) {
  const result = await cdp.send('Page.captureScreenshot', {
    format: 'jpeg',
    quality: 82,
    fromSurface: true,
    clip: { x: 0, y: 0, width: WIDTH, height: HEIGHT, scale: 1 },
  });
  writeFileSync(out, Buffer.from(result.data, 'base64'));
  return statSync(out).size;
}

async function shoot(cdp, name, url, out) {
  await openPage(cdp, url);
  await waitFor(cdp, 'window.__shotReady === true', 30000);
  await sleep(350);
  const size = await capture(cdp, out);
  console.log(`shot ${name}: ${out} (${(size / 1024).toFixed(0)} KiB)`);
  if (size > 262144) console.log(`  WARNING: ${name} is over the 256 KiB screenshot cap`);
  return size;
}

async function focusPage(cdp) {
  await cdp.send('Page.bringToFront');
  await cdp.send('Emulation.setFocusEmulationEnabled', { enabled: true }).catch(() => {});
}

async function clickElement(cdp, selector) {
  const rect = await evaluate(
    cdp,
    `(() => { const r = document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`,
  );
  await cdp.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: rect.x, y: rect.y, button: 'left', clickCount: 1 });
  await cdp.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: rect.x, y: rect.y, button: 'left', clickCount: 1 });
}

async function key(cdp, type, code, keyName) {
  await cdp.send('Input.dispatchKeyEvent', {
    type,
    code,
    key: keyName,
    windowsVirtualKeyCode: keyName.length === 1 ? keyName.toUpperCase().charCodeAt(0) : 32,
  });
}

async function smoke(cdp) {
  const problems = [];
  const check = (ok, label, detail = '') => {
    console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}${detail ? ` — ${detail}` : ''}`);
    if (!ok) problems.push(label);
  };

  await openPage(cdp, `${BASE}/?debug=1&seed=7`);
  await waitFor(cdp, '!!window.__debug && document.getElementById("boot").classList.contains("hidden")', 30000);
  check(true, 'page boots and hides the loading screen');
  check(await evaluate(cdp, 'window.__debug.run.mode === "title"'), 'starts on the title screen');
  check(await evaluate(cdp, 'document.getElementById("title").classList.contains("hidden") === false'), 'title overlay is visible');

  await focusPage(cdp);
  await clickElement(cdp, '#start-btn');
  await sleep(900);
  check(await evaluate(cdp, 'window.__debug.run.mode === "play"'), 'start button enters play');
  console.log(`INFO  focus=${await evaluate(cdp, 'document.hasFocus()')} activation=${await evaluate(cdp, 'navigator.userActivation?.isActive ?? "n/a"')} attempts=${await evaluate(cdp, 'window.__lockAttempts ?? 0')} error=${await evaluate(cdp, 'window.__lockError ?? "none"')}`);
  check(await evaluate(cdp, 'document.getElementById("hud").classList.contains("hidden") === false'), 'HUD is visible');
  check(await evaluate(cdp, 'document.getElementById("title").classList.contains("hidden")'), 'title screen is hidden');
  const locked = await evaluate(cdp, 'document.pointerLockElement === document.getElementById("game")');
  console.log(`INFO  pointer lock engaged: ${locked}`);
  if (process.env.HEADFUL === '1') check(locked, 'clicking Start engages pointer lock');

  const spawn = await evaluate(cdp, 'window.__debug.position()');
  check(spawn.y > 0, 'player spawned in the sky', `y=${spawn.y.toFixed(1)}`);

  await sleep(400);
  const before = await evaluate(cdp, 'window.__debug.position()');
  await key(cdp, 'keyDown', 'KeyW', 'w');
  await sleep(650);
  await key(cdp, 'keyUp', 'KeyW', 'w');
  const after = await evaluate(cdp, 'window.__debug.position()');
  const walked = Math.hypot(after.x - before.x, after.z - before.z);
  check(walked > 1.2, 'W walks the player', `${walked.toFixed(2)} blocks`);

  const beforeJump = await evaluate(cdp, 'window.__debug.position()');
  await key(cdp, 'keyDown', 'Space', ' ');
  await sleep(120);
  await key(cdp, 'keyUp', 'Space', ' ');
  await sleep(220);
  const jumping = await evaluate(cdp, 'window.__debug.position()');
  check(jumping.y > beforeJump.y + 0.35, 'Space jumps', `+${(jumping.y - beforeJump.y).toFixed(2)} y`);

  await evaluate(cdp, 'window.__debug.teleport(0, 72, 0)');
  await sleep(450);
  await key(cdp, 'keyDown', 'Space', ' ');
  await sleep(500);
  const glide = await evaluate(cdp, '({ gliding: window.__debug.soul().gliding, y: window.__debug.position().y })');
  await key(cdp, 'keyUp', 'Space', ' ');
  check(glide.gliding, 'holding Space in the air opens the glider', `y=${glide.y.toFixed(1)}`);

  // A clean column to break and place in.
  const blockTest = await evaluate(cdp, `(() => {
    const d = window.__debug;
    const x = Math.floor(d.world.spawn.x) + 3, z = Math.floor(d.world.spawn.z) + 3;
    const top = d.world.surfaceHeight(x, z);
    d.teleport(x + 0.5, top + 1.05, z + 0.5);
    d.look(Math.PI, -0.9);
    d.player.applyCamera(d.view.camera, 0);
    const hit = (() => {
      const eye = d.player.eye(new (d.view.camera.position.constructor)());
      const dir = d.view.camera.getWorldDirection(new (d.view.camera.position.constructor)());
      return d.world.raycast(eye, dir, 6.4);
    })();
    return { top, hit };
  })()`);
  check(Boolean(blockTest.hit), 'looking down finds a target block');
  const broke = await evaluate(cdp, `(() => {
    const d = window.__debug;
    const before = d.world.edits;
    const ok = window.__debug.breakAhead();
    return { ok, edits: d.world.edits - before };
  })()`);
  check(broke.ok === true && broke.edits === 1, 'left click path breaks a block');

  const placed = await evaluate(cdp, `(() => {
    const d = window.__debug;
    const before = d.world.edits;
    const ok = window.__debug.placeAhead();
    return { ok, edits: d.world.edits - before };
  })()`);
  check(placed.ok === true && placed.edits === 1, 'right click path places a block');

  if (locked) {
    const beforeClick = await evaluate(cdp, `(() => {
      const d = window.__debug;
      const x = Math.floor(d.world.spawn.x) - 2, z = Math.floor(d.world.spawn.z) + 4;
      const top = d.world.surfaceHeight(x, z);
      d.teleport(x + 0.5, top + 1.05, z + 0.5);
      d.look(0.4, -1.1);
      d.player.applyCamera(d.view.camera, 0);
      return { edits: d.world.edits, aim: Boolean(d.aim()) };
    })()`);
    await cdp.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: WIDTH / 2, y: HEIGHT / 2, button: 'left', clickCount: 1 });
    await cdp.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: WIDTH / 2, y: HEIGHT / 2, button: 'left', clickCount: 1 });
    await sleep(400);
    const afterClick = await evaluate(cdp, 'window.__debug.world.edits');
    check(beforeClick.aim && afterClick > beforeClick.edits, 'a real left click breaks a block under pointer lock');

    const beforePlace = await evaluate(cdp, 'window.__debug.world.edits');
    await cdp.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: WIDTH / 2, y: HEIGHT / 2, button: 'right', clickCount: 1 });
    await cdp.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: WIDTH / 2, y: HEIGHT / 2, button: 'right', clickCount: 1 });
    await sleep(400);
    check(await evaluate(cdp, 'window.__debug.world.edits') > beforePlace, 'a real right click places a block under pointer lock');

    const yawBefore = await evaluate(cdp, 'window.__debug.player.yaw');
    await evaluate(cdp, 'window.dispatchEvent(new MouseEvent("mousemove", { movementX: 140, movementY: 20, bubbles: true }))');
    await sleep(250);
    const yawAfter = await evaluate(cdp, 'window.__debug.player.yaw');
    check(Math.abs(yawAfter - yawBefore) > 0.05, 'pointer-locked mouse look turns the camera', `${(yawAfter - yawBefore).toFixed(3)} rad`);
  }

  const slots = await evaluate(cdp, `(() => {
    const ev = new KeyboardEvent('keydown', { code: 'Digit5', key: '5', bubbles: true });
    window.dispatchEvent(ev);
    return true;
  })()`);
  await sleep(250);
  const slotPick = await evaluate(cdp, 'window.__debug.run.selected');
  check(slots && slotPick === 4, 'digit keys pick a hotbar slot', `slot=${slotPick + 1}`);

  // Falling out of the world loses the run.
  await evaluate(cdp, 'window.__debug.teleport(0, -30, 0)');
  await sleep(400);
  check(await evaluate(cdp, 'window.__debug.run.mode === "lost"'), 'falling into the void loses');
  check(await evaluate(cdp, 'document.getElementById("end").classList.contains("hidden") === false'), 'lose screen is shown');

  await clickElement(cdp, '#again-btn');
  await sleep(1200);
  check(await evaluate(cdp, 'window.__debug.run.mode === "play"'), 'play again restarts a fresh run');
  check(await evaluate(cdp, 'window.__debug.position().y > 0'), 'restart spawns in the sky');

  // Mine a real crystal spire, starting one shard short of the goal.
  const win = await evaluate(cdp, `(() => {
    const d = window.__debug;
    const sp = d.world.spires.find((s) => s.height >= 2) ?? d.world.spires[0];
    if (!sp) return { error: 'no spire' };
    const px = sp.x + 3, pz = sp.z;
    const top = d.world.surfaceHeight(px, pz);
    d.teleport(px + 0.5, top + 1.05, pz + 0.5);
    const eyeY = top + 1.05 + 1.62;
    const dx = sp.x + 0.5 - (px + 0.5), dy = sp.y + 0.5 - eyeY, dz = sp.z + 0.5 - (pz + 0.5);
    d.look(Math.atan2(-dx, -dz), Math.atan2(dy, Math.hypot(dx, dz)));
    d.player.applyCamera(d.view.camera, 0);
    d.run.shards = 11;
    d.hud.setShards(11);
    let result = null;
    for (let i = 0; i < 8 && d.run.mode === 'play'; i += 1) result = d.breakAhead();
    return { result, mode: d.run.mode, shards: d.run.shards };
  })()`);
  check(win.mode === 'won', 'mining the twelfth shard wins the run', JSON.stringify(win));
  check(await evaluate(cdp, 'document.getElementById("end").classList.contains("hidden") === false'), 'win screen is shown');

  return problems;
}

const mode = process.argv[2] ?? 'all';
const { chrome, page } = await launchChrome();
let exitCode = 0;
try {
  const cdp = await connect(page);
  await cdp.send('Page.enable');
  await cdp.send('Runtime.enable');
  await cdp.send('Log.enable');
  await cdp.send('Emulation.setDeviceMetricsOverride', {
    width: WIDTH,
    height: HEIGHT,
    deviceScaleFactor: 1,
    mobile: false,
  });
  const errors = watchErrors(cdp);

  try {
    if (mode === 'shots' || mode === 'all') {
      mkdirSync(SHOTS, { recursive: true });
      await shoot(cdp, 'sunset', `${BASE}/?shot=sunset&seed=7`, join(SHOTS, '1-sunset.jpg'));
      await shoot(cdp, 'build', `${BASE}/?shot=build&seed=7`, join(SHOTS, '2-build.jpg'));
      await shoot(cdp, 'glide', `${BASE}/?shot=glide&seed=7`, join(SHOTS, '3-glide.jpg'));
      await shoot(cdp, 'night', `${BASE}/?shot=night&seed=7`, join(SHOTS, '4-night.jpg'));
      await openPage(cdp, `${BASE}/?seed=7`);
      await waitFor(cdp, 'document.getElementById("boot").classList.contains("hidden")', 25000);
      await sleep(900);
      const titleSize = await capture(cdp, join(tmpdir(), 'skybound-title.jpg'));
      console.log(`shot title: ${join(tmpdir(), 'skybound-title.jpg')} (${(titleSize / 1024).toFixed(0)} KiB)`);
    }

    if (mode === 'smoke' || mode === 'all') {
      const problems = await smoke(cdp);
      if (problems.length) {
        exitCode = 1;
        console.log(`SMOKE FAILURES: ${problems.join(', ')}`);
      } else {
        console.log('SMOKE OK');
      }
    }
  } finally {
    if (errors.length) {
      console.log('--- browser console errors ---');
      [...new Set(errors)].forEach((line) => console.log(line));
      exitCode = 1;
    } else {
      console.log('--- no browser console errors ---');
    }
  }
} finally {
  chrome.kill('SIGKILL');
}
process.exit(exitCode);
