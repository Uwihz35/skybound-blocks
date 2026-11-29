// Sound is built from oscillators and one noise buffer; there are no audio files. The context is
// created on the first click (browsers refuse audio before a gesture) and every effect is a short
// shaped blip, so nothing lingers or overlaps into a drone.
//
// Each block has a voice: dirt is a soft tock, stone is a hiss with a low square thud, wood knocks,
// and crystal rings two glassy tones. Shards chime above those, and win/lose play short phrases.

import { CRYSTAL, STONE, WOOD } from './blocks.js';

const MASTER = 0.55;
const SILENCE = 0.0001;
const LOWEST_HZ = 20;

export function createAudio() {
  let context = null;
  let output = null;
  let noise = null;

  /** Lazily creates the audio context, then wakes it if the browser suspended it. */
  function enable() {
    if (context === null) {
      const AudioContextClass = window.AudioContext || window.webkitAudioContext;
      if (!AudioContextClass) return null;

      context = new AudioContextClass();
      output = context.createGain();
      output.gain.value = MASTER;
      output.connect(context.destination);
    }
    if (context.state === 'suspended') context.resume();
    return context;
  }

  /** A pitch-swept oscillator with a percussive attack and exponential tail. */
  function blip(fromHz, toHz, seconds, wave, level, delay = 0) {
    const audio = enable();
    if (audio === null) return;

    const start = audio.currentTime + delay;
    const oscillator = audio.createOscillator();
    const amp = audio.createGain();

    oscillator.type = wave;
    oscillator.frequency.setValueAtTime(Math.max(LOWEST_HZ, fromHz), start);
    if (toHz !== null) {
      oscillator.frequency.exponentialRampToValueAtTime(Math.max(LOWEST_HZ, toHz), start + seconds);
    }

    amp.gain.setValueAtTime(SILENCE, start);
    amp.gain.linearRampToValueAtTime(level, start + 0.012);
    amp.gain.exponentialRampToValueAtTime(SILENCE, start + seconds);

    oscillator.connect(amp).connect(output);
    oscillator.start(start);
    oscillator.stop(start + seconds + 0.03);
  }

  /** Filtered white noise, from a one-second buffer shared by every call. */
  function air(seconds, level, cutoff, delay = 0) {
    const audio = enable();
    if (audio === null) return;

    if (noise === null) {
      noise = audio.createBuffer(1, audio.sampleRate, audio.sampleRate);
      const samples = noise.getChannelData(0);
      for (let i = 0; i < samples.length; i += 1) samples[i] = Math.random() * 2 - 1;
    }

    const start = audio.currentTime + delay;
    const source = audio.createBufferSource();
    source.buffer = noise;

    const filter = audio.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(cutoff, start);
    filter.frequency.exponentialRampToValueAtTime(Math.max(120, cutoff * 0.4), start + seconds);

    const amp = audio.createGain();
    amp.gain.setValueAtTime(level, start);
    amp.gain.exponentialRampToValueAtTime(SILENCE, start + seconds);

    source.connect(filter).connect(amp).connect(output);
    source.start(start);
    source.stop(start + seconds + 0.02);
  }

  return {
    enable,

    breakBlock(id) {
      if (id === CRYSTAL) {
        blip(1320, 1980, 0.24, 'triangle', 0.045);
        blip(880, 1320, 0.32, 'sine', 0.03, 0.02);
      } else if (id === STONE) {
        air(0.16, 0.09, 1400);
        blip(150, 90, 0.12, 'square', 0.03);
      } else if (id === WOOD) {
        blip(190, 120, 0.11, 'triangle', 0.055);
        air(0.1, 0.035, 900);
      } else {
        air(0.14, 0.055, 900);
        blip(240, 160, 0.08, 'sine', 0.025);
      }
    },

    place() {
      blip(300, 210, 0.09, 'square', 0.035);
      air(0.07, 0.02, 700);
    },

    jump() {
      air(0.12, 0.025, 1600);
    },

    glide() {
      air(0.6, 0.05, 1100);
    },

    shard() {
      blip(980, null, 0.2, 'triangle', 0.05);
      blip(1470, null, 0.26, 'sine', 0.035, 0.06);
    },

    win() {
      [523, 659, 784, 1046].forEach((hz, i) => blip(hz, null, 0.5, 'triangle', 0.045, i * 0.11));
    },

    lose() {
      blip(220, 70, 0.9, 'sine', 0.06);
      air(0.8, 0.035, 500);
    },
  };
}
