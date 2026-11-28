// All sound is synthesised, no files: quiet thuds for blocks, a glassy chime for crystal shards, a
// wind hush when the glider opens, and short chords for winning or falling. Created on the first
// click so the browser allows audio.
import { CRYSTAL, STONE, WOOD } from './blocks.js';

const MASTER_GAIN = 0.55;

export function createAudio() {
  let ctx = null;
  let master = null;
  let noiseBuffer = null;

  function enable() {
    if (!ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      ctx = new AC();
      master = ctx.createGain();
      master.gain.value = MASTER_GAIN;
      master.connect(ctx.destination);
    }
    if (ctx.state === 'suspended') ctx.resume();
    return ctx;
  }

  function tone(freq, endFreq, dur, type, gain, delay = 0) {
    const c = enable();
    if (!c) return;
    const t0 = c.currentTime + delay;
    const osc = c.createOscillator();
    const amp = c.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(Math.max(20, freq), t0);
    if (endFreq) osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), t0 + dur);
    amp.gain.setValueAtTime(0.0001, t0);
    amp.gain.linearRampToValueAtTime(gain, t0 + 0.012);
    amp.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    osc.connect(amp).connect(master);
    osc.start(t0);
    osc.stop(t0 + dur + 0.03);
  }

  function hiss(dur, gain, cutoff, delay = 0) {
    const c = enable();
    if (!c) return;
    if (!noiseBuffer) {
      noiseBuffer = c.createBuffer(1, c.sampleRate, c.sampleRate);
      const data = noiseBuffer.getChannelData(0);
      for (let i = 0; i < data.length; i += 1) data[i] = Math.random() * 2 - 1;
    }
    const t0 = c.currentTime + delay;
    const src = c.createBufferSource();
    src.buffer = noiseBuffer;
    const filter = c.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(cutoff, t0);
    filter.frequency.exponentialRampToValueAtTime(Math.max(120, cutoff * 0.4), t0 + dur);
    const amp = c.createGain();
    amp.gain.setValueAtTime(gain, t0);
    amp.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    src.connect(filter).connect(amp).connect(master);
    src.start(t0);
    src.stop(t0 + dur + 0.02);
  }

  return {
    enable,
    breakBlock(id) {
      if (id === CRYSTAL) {
        tone(1320, 1980, 0.24, 'triangle', 0.045);
        tone(880, 1320, 0.32, 'sine', 0.03, 0.02);
      } else if (id === STONE) {
        hiss(0.16, 0.09, 1400);
        tone(150, 90, 0.12, 'square', 0.03);
      } else if (id === WOOD) {
        tone(190, 120, 0.11, 'triangle', 0.055);
        hiss(0.1, 0.035, 900);
      } else {
        hiss(0.14, 0.055, 900);
        tone(240, 160, 0.08, 'sine', 0.025);
      }
    },
    place() {
      tone(300, 210, 0.09, 'square', 0.035);
      hiss(0.07, 0.02, 700);
    },
    jump() {
      hiss(0.12, 0.025, 1600);
    },
    glide() {
      hiss(0.6, 0.05, 1100);
    },
    shard() {
      tone(980, null, 0.2, 'triangle', 0.05);
      tone(1470, null, 0.26, 'sine', 0.035, 0.06);
    },
    win() {
      [523, 659, 784, 1046].forEach((f, i) => tone(f, null, 0.5, 'triangle', 0.045, i * 0.11));
    },
    lose() {
      tone(220, 70, 0.9, 'sine', 0.06);
      hiss(0.8, 0.035, 500);
    },
  };
}
