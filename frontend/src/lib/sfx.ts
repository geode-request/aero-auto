// Small UI sound effects, synthesized with Web Audio (no audio files). Browsers only allow sound
// after the visitor has clicked or pressed a key, so hover sounds start after the first interaction.
// Visitors can switch them off; the choice is kept in localStorage.
import { useSyncExternalStore } from 'react';

const KEY = 'aero.sounds';
const listeners = new Set<() => void>();
let ctx: AudioContext | null = null;
let lastHover = 0;

function readOn() {
  try { return localStorage.getItem(KEY) !== 'off'; } catch { return true; }
}
let on = readOn();

export function setSoundsOn(v: boolean) {
  on = v;
  try { localStorage.setItem(KEY, v ? 'on' : 'off'); } catch { /* ignore */ }
  listeners.forEach((l) => l());
}

export function useSoundsOn() {
  return useSyncExternalStore((l) => { listeners.add(l); return () => listeners.delete(l); }, () => on, () => true);
}

/** Create or resume the audio context. Only works inside a click/key handler (user gesture). */
function unlock() {
  if (typeof window === 'undefined' || !('AudioContext' in window)) return;
  if (!ctx) ctx = new AudioContext();
  if (ctx.state === 'suspended') void ctx.resume();
}
if (typeof window !== 'undefined') {
  const first = () => { if (on) unlock(); };
  window.addEventListener('pointerdown', first, { capture: true });
  window.addEventListener('keydown', first, { capture: true });
}

interface Note { freq: number; to?: number; dur: number; vol: number; type?: OscillatorType; delay?: number }
function play(notes: Note[], gesture: boolean) {
  if (!on) return;
  if (gesture) unlock();
  if (!ctx || ctx.state !== 'running') return;
  const now = ctx.currentTime;
  for (const n of notes) {
    const t = now + (n.delay ?? 0);
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = n.type ?? 'sine';
    osc.frequency.setValueAtTime(n.freq, t);
    if (n.to) osc.frequency.exponentialRampToValueAtTime(n.to, t + n.dur);
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.exponentialRampToValueAtTime(n.vol, t + 0.006);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + n.dur);
    osc.connect(gain).connect(ctx.destination);
    osc.start(t);
    osc.stop(t + n.dur + 0.02);
  }
}

const TARGET = 'a,button,[role="menuitem"],[role="tab"],[role="switch"],summary';

/** Click sound for every link/button inside an element. data-sfx="none" skips one, data-sfx="toggle" uses the switch sound. */
export const clickSounds = {
  onClickCapture(e: React.MouseEvent) {
    const el = (e.target as HTMLElement).closest<HTMLElement>(TARGET);
    if (!el || el.dataset.sfx === 'none' || (el as HTMLButtonElement).disabled) return;
    if (el.dataset.sfx === 'toggle' || el.getAttribute('role') === 'switch') sfx.toggle(); else sfx.click();
  },
};

/** For menus: click sounds plus a soft tick when the mouse moves onto an item. */
export const menuSounds = {
  ...clickSounds,
  onPointerOver(e: React.PointerEvent) {
    if (e.pointerType !== 'mouse') return;
    const el = (e.target as HTMLElement).closest(TARGET);
    const from = (e.relatedTarget as HTMLElement | null)?.closest?.(TARGET);
    if (el && el !== from) sfx.hover();
  },
};

export const sfx = {
  /** very soft tick when the pointer moves onto a menu item */
  hover() {
    const now = performance.now();
    if (now - lastHover < 45) return;
    lastHover = now;
    play([{ freq: 2200, dur: 0.035, vol: 0.012, type: 'triangle' }], false);
  },
  /** choosing a menu item or button */
  click() { play([{ freq: 880, to: 620, dur: 0.07, vol: 0.05, type: 'triangle' }], true); },
  /** opening a menu: two rising notes */
  open() {
    play([
      { freq: 520, to: 700, dur: 0.09, vol: 0.045, type: 'triangle' },
      { freq: 780, to: 1040, dur: 0.12, vol: 0.04, type: 'triangle', delay: 0.06 },
    ], true);
  },
  /** closing a menu: one falling note */
  close() { play([{ freq: 760, to: 420, dur: 0.11, vol: 0.045, type: 'triangle' }], true); },
  /** a switch, such as the theme */
  toggle() {
    play([
      { freq: 1200, dur: 0.04, vol: 0.035, type: 'square' },
      { freq: 1600, dur: 0.05, vol: 0.03, type: 'square', delay: 0.045 },
    ], true);
  },
};
