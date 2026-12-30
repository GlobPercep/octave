// One string per language.
//   PickerStrings: straight strings beside the language names. Choosing one plucks it.
//   OctaveWave:    the same strings swinging together an octave up, which draws an 8 on its side.
//                  Silence closes them to a single line. A voice opens them into the spectrum.
import { LANGUAGES } from './languages.js';

const TAU = Math.PI * 2;
const N = LANGUAGES.length;
const MID = (N - 1) / 2;
const QUIET = '#c6cfde';
const still = matchMedia('(prefers-reduced-motion: reduce)');

const running = new Set();
let frame = 0;
let last = 0;
function tick(ms) {
  const dt = Math.min(0.05, (ms - last) / 1000 || 0.016);
  last = ms;
  for (const f of running) if (f.canvas.clientWidth) f.draw(ms / 1000, dt);
  frame = running.size && !document.hidden ? requestAnimationFrame(tick) : 0;
}
const wake = () => { if (!frame && running.size && !document.hidden) frame = requestAnimationFrame(tick); };
document.addEventListener('visibilitychange', wake);

class Field {
  constructor(canvas) {
    this.canvas = canvas;
    this.c = canvas.getContext('2d');
    this.on = new Set();
    new ResizeObserver(() => this.fit()).observe(canvas);
    this.fit();
  }
  fit() {
    const dpr = Math.min(3, devicePixelRatio || 1);
    this.w = this.canvas.clientWidth;
    this.h = this.canvas.clientHeight;
    this.canvas.width = Math.round(this.w * dpr);
    this.canvas.height = Math.round(this.h * dpr);
    this.c.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.c.lineCap = this.c.lineJoin = 'round';
    this.measure?.();
  }
  play() { running.add(this); wake(); }
  rest() { running.delete(this); }
}

export class PickerStrings extends Field {
  constructor(canvas, rows) {
    super(canvas);
    this.rows = rows; // the row buttons
    this.swing = new Float32Array(N);
    this.since = new Float32Array(N);
    this.mix = new Float32Array(N);
    this.measure();
  }
  measure() {
    if (!this.rows) return;
    const box = this.canvas.getBoundingClientRect();
    this.lines = this.rows.map((row) => {
      const name = row.querySelector('.names').getBoundingClientRect();
      const peg = row.querySelector('.peg').getBoundingClientRect();
      return { y: name.top + name.height / 2 - box.top, a: name.right - box.left + 18, b: peg.left - box.left - 6 };
    });
  }
  pluck(i) { this.swing[i] = 1; this.since[i] = 0; }
  draw(t, dt) {
    const { c } = this;
    c.clearRect(0, 0, this.w, this.h);
    this.lines.forEach(({ y, a, b }, i) => {
      const lit = this.on.has(LANGUAGES[i].id);
      this.mix[i] += ((lit ? 1 : 0) - this.mix[i]) * Math.min(1, dt * 9);
      this.since[i] += dt;
      this.swing[i] *= Math.exp(-dt * 2.6);
      const len = b - a;
      if (len < 24) return;
      const pluck = still.matches ? 0 : this.swing[i] * 15 * Math.cos(this.since[i] * TAU * 5.2);
      const hum = still.matches ? 0 : this.mix[i] * 2.6;
      c.beginPath();
      const steps = Math.max(24, Math.round(len / 6));
      for (let s = 0; s <= steps; s++) {
        const u = s / steps;
        const pin = Math.sin(Math.PI * u);
        const dy = pin * (pluck * Math.sin(Math.PI * u * (1 + (i % 3))) + hum * Math.sin(u * (7 + i) - t * (1.6 + i * 0.13) + i));
        s ? c.lineTo(a + u * len, y + dy) : c.moveTo(a, y);
      }
      c.globalAlpha = 1 - this.mix[i];
      c.strokeStyle = QUIET;
      c.lineWidth = 1.25;
      if (c.globalAlpha > 0.02) c.stroke();
      c.globalAlpha = this.mix[i];
      c.strokeStyle = LANGUAGES[i].hue;
      c.lineWidth = 3;
      if (c.globalAlpha > 0.02) c.stroke();
      c.globalAlpha = 1;
    });
  }
}

export class OctaveWave extends Field {
  constructor(canvas) {
    super(canvas);
    this.open = 0;
    this.bands = new Float32Array(N);
    this.level = 0;
    this.alive = false; // listening, rather than paused
    this.voice = null; // the language being spoken
  }
  /** source() returns { level, bands } for this frame. */
  draw(t, dt) {
    const { c, w, h } = this;
    const now = this.source?.() || { level: 0, bands: null };
    const goal = this.alive ? 0.1 + 0.03 * Math.sin(t * 1.3) + Math.min(1, now.level * 1.15) * 0.9 : 0;
    this.open += (goal - this.open) * Math.min(1, dt * (goal > this.open ? 11 : 3.2));
    c.clearRect(0, 0, w, h);
    c.globalCompositeOperation = 'multiply';
    const reach = h * 0.45;
    const steps = Math.max(48, Math.round(w / 7));
    for (let i = 0; i < N; i++) {
      const lang = LANGUAGES[i];
      const lit = this.on.has(lang.id) || this.voice === lang.id;
      const band = (now.bands?.[i] || 0) * (this.alive ? 1 : 0);
      this.bands[i] += (band - this.bands[i]) * Math.min(1, dt * (band > this.bands[i] ? 14 : 5));
      const place = (i - MID) / MID;
      const ripple = still.matches ? 0 : this.bands[i] * reach * 0.2;
      c.beginPath();
      for (let s = 0; s <= steps; s++) {
        const u = s / steps;
        const lobe = Math.sin(TAU * u);
        const y = h / 2 + lobe * place * reach * this.open * 0.92 + Math.abs(lobe) * ripple * Math.sin(u * (16 + i * 2.2) - t * (7 + i * 0.6) + i * 1.7);
        s ? c.lineTo(u * w, y) : c.moveTo(0, y);
      }
      c.strokeStyle = lit ? lang.hue : QUIET;
      c.globalAlpha = lit ? 1 : 0.75;
      c.lineWidth = this.voice === lang.id ? 4 : lit ? 2.6 : 1;
      c.stroke();
    }
    c.globalAlpha = 1;
    c.globalCompositeOperation = 'source-over';
  }
}
