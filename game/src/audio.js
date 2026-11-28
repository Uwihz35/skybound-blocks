// All sound is synthesised, no files: quiet thuds for blocks, a glassy chime for crystal shards, a
// wind hush when the glider opens, and short chords for winning or falling. Created on the first
// click so the browser allows audio.
import { CRYSTAL, STONE, WOOD } from './blocks.js';

const MASTER_GAIN = 0.55;
const FLOOR = 0.0001;
const MIN_HZ = 20;

export function createAudio() {
  let ctx = null;
  let master = null;
  let noiseBuffer = null;

  /** Builds the context and master bus on first use, and wakes it if the browser slept it. */
  function enable() {
    if (!ctx) {
      const AudioCtor = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtor) return null;
      ctx = new AudioCtor();
      master = ctx.createGain();
      master.gain.value = MASTER_GAIN;
      master.connect(ctx.destination);
    }
    if (ctx.state === 'suspended') ctx.resume();
    return ctx;
  }

  /** A small pitched blip with an exponential tail. */
  function tone(startHz, endHz, seconds, wave, level, delay = 0) {
    const audio = enable();
    if (!audio) return;

    const at = audio.currentTime + delay;
    const osc = audio.createOscillator();
    const amp = audio.createGain();

    osc.type = wave;
    osc.frequency.setValueAtTime(Math.max(MIN_HZ, startHz), at);
    if (endHz) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(MIN_HZ, endHz), at + seconds);
    }
    amp.gain.setValueAtTime(FLOOR, at);
    amp.gain.linearRampToValueAtTime(level, at + 0.012);
    amp.gain.exponentialRampToValueAtTime(FLOOR, at + seconds);

    osc.connect(amp).connect(master);
    osc.start(at);
    osc.stop(at + seconds + 0.03);
  }

  /** Filtered noise, from a one-second buffer built the first time it is needed. */
  function hiss(seconds, level, cutoff, delay = 0) {
    const audio = enable();
    if (!audio) return;

    if (!noiseBuffer) {
      noiseBuffer = audio.createBuffer(1, audio.sampleRate, audio.sampleRate);
      const samples = noiseBuffer.getChannelData(0);
      for (let i = 0; i < samples.length; i += 1) samples[i] = Math.random() * 2 - 1;
    }

    const at = audio.currentTime + delay;
    const source = audio.createBufferSource();
    source.buffer = noiseBuffer;

    const filter = audio.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(cutoff, at);
    filter.frequency.exponentialRampToValueAtTime(Math.max(120, cutoff * 0.4), at + seconds);

    const amp = audio.createGain();
    amp.gain.setValueAtTime(level, at);
    amp.gain.exponentialRampToValueAtTime(FLOOR, at + seconds);

    source.connect(filter).connect(amp).connect(master);
    source.start(at);
    source.stop(at + seconds + 0.02);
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
      const chord = [523, 659, 784, 1046];
      chord.forEach((hz, i) => tone(hz, null, 0.5, 'triangle', 0.045, i * 0.11));
    },

    lose() {
      tone(220, 70, 0.9, 'sine', 0.06);
      hiss(0.8, 0.035, 500);
    },
  };
}
