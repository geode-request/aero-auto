// Synthesizes the intro video's sound effects into public/sfx/*.wav (no samples, no licenses).
// Run: node scripts/make-sfx.mjs
import fs from 'node:fs';
import path from 'node:path';

const RATE = 44100;
const out = path.join(path.dirname(new URL(import.meta.url).pathname.replace(/^\/(\w:)/, '$1')), '..', 'public', 'sfx');
fs.mkdirSync(out, { recursive: true });

// Deterministic noise so re-running gives identical files.
let seed = 1234567;
const rand = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff) * 2 - 1;

function write(name, samples) {
  let peak = 0;
  for (const s of samples) peak = Math.max(peak, Math.abs(s));
  const gain = peak > 0.95 ? 0.95 / peak : 1;
  const buf = Buffer.alloc(44 + samples.length * 2);
  buf.write('RIFF', 0); buf.writeUInt32LE(36 + samples.length * 2, 4); buf.write('WAVE', 8);
  buf.write('fmt ', 12); buf.writeUInt32LE(16, 16); buf.writeUInt16LE(1, 20); buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(RATE, 24); buf.writeUInt32LE(RATE * 2, 28); buf.writeUInt16LE(2, 32); buf.writeUInt16LE(16, 34);
  buf.write('data', 36); buf.writeUInt32LE(samples.length * 2, 40);
  samples.forEach((s, i) => buf.writeInt16LE(Math.round(Math.max(-1, Math.min(1, s * gain)) * 32767), 44 + i * 2));
  fs.writeFileSync(path.join(out, `${name}.wav`), buf);
}

const len = (sec) => new Float32Array(Math.round(sec * RATE));
const env = (t, attack, decay) => (t < attack ? t / attack : Math.exp(-(t - attack) / decay));

/** Sine tone with exponential decay and optional pitch glide. */
function tone(arr, { at = 0, freq, to = freq, dur, vol = 0.5, attack = 0.004, decay = dur / 4, harmonics = [1] }) {
  const start = Math.round(at * RATE);
  let phase = 0;
  for (let i = 0; i < dur * RATE && start + i < arr.length; i++) {
    const t = i / RATE;
    const f = freq * Math.pow(to / freq, t / dur);
    phase += (2 * Math.PI * f) / RATE;
    let v = 0;
    harmonics.forEach((h, k) => { v += Math.sin(phase * (k + 1)) * h; });
    arr[start + i] += v * vol * env(t, attack, decay);
  }
  return arr;
}

/** Noise through a one-pole low-pass whose cutoff glides from `from` to `to` Hz. */
function noise(arr, { at = 0, dur, vol = 0.4, from = 3000, to = from, attack = 0.002, decay = dur / 4, highpass = 0 }) {
  const start = Math.round(at * RATE);
  let lp = 0; let prev = 0;
  for (let i = 0; i < dur * RATE && start + i < arr.length; i++) {
    const t = i / RATE;
    const fc = from * Math.pow(to / from, t / dur);
    const a = 1 - Math.exp((-2 * Math.PI * fc) / RATE);
    lp += a * (rand() - lp);
    let v = lp;
    if (highpass) { const hp = v - prev; prev = v; v = hp * highpass; }
    arr[start + i] += v * vol * env(t, attack, decay);
  }
  return arr;
}

// keyboard clicks (two variants)
write('key1', tone(noise(len(0.05), { dur: 0.05, from: 5000, vol: 0.9, decay: 0.008, highpass: 4 }), { freq: 1800, dur: 0.03, vol: 0.15, decay: 0.006 }));
write('key2', tone(noise(len(0.05), { dur: 0.05, from: 4200, vol: 0.9, decay: 0.01, highpass: 4 }), { freq: 1500, dur: 0.03, vol: 0.15, decay: 0.007 }));
// send / beam whoosh
write('whoosh', noise(len(0.45), { dur: 0.45, from: 300, to: 4500, vol: 1, attack: 0.18, decay: 0.09 }));
// soft UI pop (message or card appearing)
write('pop', tone(len(0.12), { freq: 660, to: 360, dur: 0.12, vol: 0.7, attack: 0.002, decay: 0.035, harmonics: [1, 0.25] }));
// success tick (check mark)
write('tick', tone(tone(len(0.18), { freq: 1320, dur: 0.1, vol: 0.35, decay: 0.03 }), { at: 0.06, freq: 1760, dur: 0.12, vol: 0.4, decay: 0.04 }));
// approval needed: two-note attention chime
write('alert', tone(tone(len(0.7), { freq: 659.25, dur: 0.5, vol: 0.45, decay: 0.16, harmonics: [1, 0.3, 0.1] }), { at: 0.16, freq: 880, dur: 0.55, vol: 0.45, decay: 0.2, harmonics: [1, 0.3, 0.1] }));
// finger tap on the phone
write('tap', tone(noise(len(0.08), { dur: 0.08, from: 1800, vol: 0.8, decay: 0.012 }), { freq: 220, to: 140, dur: 0.06, vol: 0.5, decay: 0.02 }));
// approved: quick rising two notes
write('approve', tone(tone(len(0.45), { freq: 783.99, dur: 0.25, vol: 0.4, decay: 0.08, harmonics: [1, 0.2] }), { at: 0.08, freq: 1046.5, dur: 0.35, vol: 0.45, decay: 0.12, harmonics: [1, 0.2] }));
// done: bright major arpeggio
{
  const a = len(1.4);
  [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => tone(a, { at: i * 0.07, freq: f, dur: 1.2 - i * 0.07, vol: 0.32, decay: 0.35, harmonics: [1, 0.35, 0.12] }));
  write('success', a);
}
// logo shimmer for the title and end cards
{
  const a = len(1.8);
  noise(a, { dur: 0.8, from: 800, to: 6000, vol: 0.25, attack: 0.3, decay: 0.2 });
  [392, 587.33, 783.99, 1174.66].forEach((f, i) => tone(a, { at: 0.15 + i * 0.09, freq: f, dur: 1.5, vol: 0.22, attack: 0.02, decay: 0.45, harmonics: [1, 0.2] }));
  write('logo', a);
}
console.log('wrote', fs.readdirSync(out).join(', '));
