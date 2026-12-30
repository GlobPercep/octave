// Turns whatever sample rate the device records at into 16 kHz, 16-bit mono, in 100 ms pieces.
// Uses a windowed-sinc low-pass so that sound above 8 kHz does not fold back into speech.
const OUT_RATE = 16000;
const CHUNK = 1600;
const PHASES = 128;

class PcmWorklet extends AudioWorkletProcessor {
  constructor() {
    super();
    this.step = sampleRate / OUT_RATE;
    const cutoff = 0.46 * Math.min(1, 1 / this.step); // cycles per input sample
    this.half = Math.ceil(10 * Math.max(1, this.step));
    this.taps = this.half * 2;
    this.kernel = [];
    for (let p = 0; p <= PHASES; p++) {
      const row = new Float32Array(this.taps);
      let sum = 0;
      for (let k = 0; k < this.taps; k++) {
        const t = k - this.half + 1 - p / PHASES;
        const x = 2 * cutoff * t;
        const sinc = Math.abs(x) < 1e-9 ? 1 : Math.sin(Math.PI * x) / (Math.PI * x);
        const u = t / this.half;
        const win = Math.abs(u) >= 1 ? 0 : 0.42 + 0.5 * Math.cos(Math.PI * u) + 0.08 * Math.cos(2 * Math.PI * u);
        row[k] = sinc * win;
        sum += row[k];
      }
      for (let k = 0; k < this.taps; k++) row[k] /= sum;
      this.kernel.push(row);
    }
    this.buf = new Float32Array(this.taps + 4096);
    this.len = this.half - 1; // leading silence so that the first output lines up with the first input
    this.pos = this.half - 1;
    this.out = new Int16Array(CHUNK);
    this.n = 0;
  }

  process(inputs) {
    const channels = inputs[0];
    if (!channels || !channels.length || !channels[0]) return true;
    const size = channels[0].length;
    if (this.len + size > this.buf.length) {
      const bigger = new Float32Array((this.len + size) * 2);
      bigger.set(this.buf);
      this.buf = bigger;
    }
    for (let i = 0; i < size; i++) {
      let v = 0;
      for (let c = 0; c < channels.length; c++) v += channels[c][i];
      this.buf[this.len + i] = v / channels.length;
    }
    this.len += size;

    while (Math.floor(this.pos) + this.half < this.len) {
      const base = Math.floor(this.pos);
      const row = this.kernel[Math.round((this.pos - base) * PHASES)];
      const from = base - this.half + 1;
      let s = 0;
      for (let k = 0; k < this.taps; k++) s += this.buf[from + k] * row[k];
      s = s > 1 ? 1 : s < -1 ? -1 : s;
      this.out[this.n++] = s < 0 ? s * 32768 : s * 32767;
      if (this.n === CHUNK) {
        const done = this.out.buffer;
        this.port.postMessage(done, [done]);
        this.out = new Int16Array(CHUNK);
        this.n = 0;
      }
      this.pos += this.step;
    }
    const drop = Math.floor(this.pos) - this.half + 1;
    if (drop > 0) {
      this.buf.copyWithin(0, drop, this.len);
      this.len -= drop;
      this.pos -= drop;
    }
    return true;
  }
}
registerProcessor('pcm-worklet', PcmWorklet);
