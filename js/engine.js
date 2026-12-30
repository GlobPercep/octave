// Hearing and translating on the device itself. No network and no page in here: it runs in engine-worker.js.
// Three speech models (SenseVoice, FastConformer and Zipformer) and Firefox's translation models, all run by ONNX Runtime.

/* ---------- sound to features ---------- */

const SIZE = 512, FRAME = 400, SHIFT = 160, MELS = 80;
const WINDOW = {
  hamming: (x) => 0.54 - 0.46 * Math.cos(x),
  povey: (x) => (0.5 - 0.5 * Math.cos(x)) ** 0.85,
  hann: (x) => 0.5 - 0.5 * Math.cos(x),
};
const SCALE = {
  kaldi: [(f) => 1127 * Math.log(1 + f / 700), (m) => 700 * (Math.exp(m / 1127) - 1)],
  slaney: [(f) => (f < 1000 ? f * 0.015 : 15 + Math.log(f / 1000) * (27 / Math.log(6.4))), (m) => (m < 15 ? m / 0.015 : 1000 * Math.exp((m - 15) * (Math.log(6.4) / 27)))],
};

/** 80 mel bands every hundredth of a second. kind: how the model that will read them was trained. */
export class Fbank {
  constructor({ window, scale = 'kaldi', low = 20, high = 8000, edges = false, centre = true, loud = 1, whole = false }) {
    Object.assign(this, { edges, centre, loud, whole });
    this.window = Float64Array.from({ length: FRAME }, (_, i) => WINDOW[window]((2 * Math.PI * i) / (FRAME - 1)));
    this.cos = Float64Array.from({ length: SIZE / 2 }, (_, i) => Math.cos((2 * Math.PI * i) / SIZE));
    this.sin = Float64Array.from({ length: SIZE / 2 }, (_, i) => Math.sin((2 * Math.PI * i) / SIZE));
    const bits = Math.log2(SIZE);
    this.order = Uint16Array.from({ length: SIZE }, (_, i) => { let r = 0; for (let b = 0; b < bits; b++) r |= ((i >> b) & 1) << (bits - 1 - b); return r; });
    const [to, from] = SCALE[scale];
    const step = (to(high) - to(low)) / (MELS + 1), hz = 16000 / SIZE;
    this.bands = Array.from({ length: MELS }, (_, m) => {
      const [l, c, r] = [0, 1, 2].map((k) => to(low) + (m + k) * step);
      const [L, C, R] = [l, c, r].map(from);
      const first = Math.max(0, Math.floor(L / hz)), weights = [];
      for (let k = first; k < SIZE / 2 && k * hz < R; k++) {
        // Kaldi draws its triangles on the mel scale, Slaney in hertz with equal areas.
        const x = scale === 'kaldi' ? to(k * hz) : k * hz, [a, b, d] = scale === 'kaldi' ? [l, c, r] : [L, C, R];
        weights.push(Math.max(0, x <= b ? (x - a) / (b - a) : (d - x) / (d - b)) * (scale === 'kaldi' ? 1 : 2 / (R - L)));
      }
      return { first, weights };
    });
  }

  /** samples: 16 kHz, 16-bit. Returns { data, frames }. */
  run(samples) {
    const { edges, whole, window, order, cos, sin, bands } = this;
    const n = samples.length, scale = this.loud / 32768;
    const frames = edges ? Math.max(0, 1 + Math.floor((n - FRAME) / SHIFT)) : whole ? 1 + Math.floor(n / SHIFT) : Math.floor((n + SHIFT / 2) / SHIFT);
    if (whole) { const s = new Float32Array(n); for (let i = n - 1; i >= 0; i--) s[i] = samples[i] - 0.97 * (samples[i - 1] || 0); samples = s; }
    const data = new Float32Array(frames * MELS), piece = new Float64Array(FRAME), re = new Float64Array(SIZE), im = new Float64Array(SIZE), power = new Float64Array(SIZE / 2);
    for (let f = 0; f < frames; f++) {
      const start = edges ? f * SHIFT : f * SHIFT + (whole ? 0 : SHIFT / 2) - FRAME / 2;
      let mean = 0;
      for (let i = 0; i < FRAME; i++) {
        let at = start + i;
        while (at < 0 || at >= n) at = at < 0 ? -at - 1 : 2 * n - 1 - at; // mirrored at both ends
        mean += piece[i] = samples[at] * scale;
      }
      mean = this.centre ? mean / FRAME : 0;
      for (let i = 0; i < SIZE; i++) {
        const k = order[i];
        re[i] = k < FRAME ? (piece[k] - mean - (whole ? 0 : 0.97 * (piece[Math.max(0, k - 1)] - mean))) * window[k] : 0;
        im[i] = 0;
      }
      for (let half = 1; half < SIZE; half *= 2) {
        const jump = SIZE / 2 / half;
        for (let i = 0; i < SIZE; i += 2 * half) for (let j = 0; j < half; j++) {
          const a = i + j, b = a + half, wr = cos[j * jump], wi = -sin[j * jump];
          const x = re[b] * wr - im[b] * wi, y = re[b] * wi + im[b] * wr;
          re[b] = re[a] - x; im[b] = im[a] - y; re[a] += x; im[a] += y;
        }
      }
      for (let i = 0; i < SIZE / 2; i++) power[i] = re[i] * re[i] + im[i] * im[i];
      for (let m = 0; m < MELS; m++) {
        const { first, weights } = bands[m];
        let sum = 0;
        for (let k = 0; k < weights.length; k++) sum += weights[k] * power[first + k];
        data[f * MELS + m] = whole ? Math.log(sum + 2 ** -24) : Math.log(Math.max(sum, 1.1920929e-7));
      }
    }
    return { data, frames };
  }
}

/** Every band gets mean 0 and spread 1 over the whole recording. */
export function levelOut({ data, frames }) {
  for (let m = 0; m < MELS; m++) {
    let sum = 0, square = 0;
    for (let f = 0; f < frames; f++) sum += data[f * MELS + m];
    const mean = sum / frames;
    for (let f = 0; f < frames; f++) square += (data[f * MELS + m] - mean) ** 2;
    const spread = Math.sqrt(square / Math.max(1, frames)) + 1e-5;
    for (let f = 0; f < frames; f++) data[f * MELS + m] = (data[f * MELS + m] - mean) / spread;
  }
}

/** Seven frames side by side, moving on six at a time. */
export function stack({ data, frames }, mean, spread, size = 7, step = 6) {
  const out = Math.ceil(frames / step), width = MELS * size, x = new Float32Array(out * width), before = (size - 1) / 2;
  for (let t = 0; t < out; t++) for (let k = 0; k < size; k++) {
    const f = Math.min(frames - 1, Math.max(0, t * step + k - before));
    for (let m = 0; m < MELS; m++) { const i = k * MELS + m; x[t * width + i] = (data[f * MELS + m] + mean[i]) * spread[i]; }
  }
  return { data: x, frames: out };
}

/** Seconds with the hum of a voice in them. Hiss, knocks and breath have none, yet the models make words out of them. */
export function voiced(samples) {
  const half = new Float32Array(samples.length >> 1);
  for (let i = 0; i < half.length; i++) half[i] = samples[2 * i] + samples[2 * i + 1];
  const SPAN = 320, LOW = 20, HIGH = 115; // 40 ms at 8 kHz, and pitches from 400 down to 70 Hz
  let count = 0;
  for (let at = 0; at + SPAN + HIGH <= half.length; at += 160) {
    let mean = 0;
    for (let i = 0; i < SPAN + HIGH; i++) mean += half[at + i] / (SPAN + HIGH);
    let first = 0;
    for (let i = 0; i < SPAN; i++) first += (half[at + i] - mean) ** 2;
    if (first < SPAN * 400) continue; // next to silent
    for (let lag = LOW; lag <= HIGH; lag++) {
      let both = 0, second = 0;
      for (let i = 0; i < SPAN; i++) { const a = half[at + i] - mean, b = half[at + i + lag] - mean; both += a * b; second += b * b; }
      if (both > 0.6 * Math.sqrt(first * second)) { count++; break; }
    }
  }
  return count * 0.02;
}

/* ---------- models that hear ---------- */

/** The likeliest symbol of a row, and how likely it is (as a logarithm). */
function best(row, from, size) {
  let top = from, sum = 0;
  for (let i = from + 1; i < from + size; i++) if (row[i] > row[top]) top = i;
  for (let i = from; i < from + size; i++) sum += Math.exp(row[i] - row[top]);
  return [top - from, -Math.log(sum)];
}
const written = (pieces) => pieces.join('').replace(/▁/g, ' ').replace(/\s+/g, ' ').trim();
/** score: how sure the model is of its words on the whole, from 0 (certain) down. */
const outcome = (found, tokens) => ({ text: written(found.map(([id]) => tokens[id]).filter((t) => !/^<.*>$/.test(t))).replace(/^[^\p{L}\p{N}]*$/u, ''), score: found.length ? found.reduce((n, [, p]) => n + p, 0) / found.length : -9, count: found.length });

const SPOKEN = { zh: 3, en: 4, yue: 7, ja: 11, ko: 12 };

/** English, Putonghua, Cantonese, Japanese and Korean. */
export class SenseVoice {
  constructor(ort, session, { tokens, mean, spread }) {
    Object.assign(this, { ort, session, tokens, mean, spread, fbank: new Fbank({ window: 'hamming', edges: true, loud: 32768 }) });
    this.marks = Object.fromEntries(Object.keys(SPOKEN).map((l) => [l, tokens.indexOf(`<|${l}|>`)]));
  }
  async hear(samples, langs) {
    const { Tensor } = this.ort;
    const x = stack(this.fbank.run(samples), this.mean, this.spread);
    const one = langs.length === 1 ? langs[0] : null;
    const { logits } = await this.session.run({
      x: new Tensor('float32', x.data, [1, x.frames, 560]), x_length: new Tensor('int32', [x.frames], [1]),
      language: new Tensor('int32', [one ? SPOKEN[one] : 0], [1]), text_norm: new Tensor('int32', [14], [1]),
    });
    const [, frames, size] = logits.dims, row = logits.data;
    // The first four symbols are the language, the mood, the kind of sound and the style.
    const lang = one || langs.reduce((a, b) => (row[this.marks[b]] > row[this.marks[a]] ? b : a));
    const found = [];
    for (let t = 4, last = 0; t < frames; t++) {
      const [id, p] = best(row, t * size, size);
      if (id && id !== last) found.push([id, p]);
      last = id;
    }
    logits.dispose();
    return { ...outcome(found, this.tokens), lang };
  }
}

// The FastConformer has 256 symbols for each language it knows, one block after the other.
const BLOCK = { en: 0, es: 2, fr: 3 };

/** English, French and Spanish. */
export class FastConformer {
  constructor(ort, session, { tokens }) { Object.assign(this, { ort, session, tokens, fbank: new Fbank({ window: 'hann', scale: 'slaney', low: 0, centre: false, whole: true }) }); }
  async hear(samples, langs) {
    const { Tensor } = this.ort;
    const x = this.fbank.run(samples);
    levelOut(x);
    const turned = new Float32Array(x.data.length);
    for (let f = 0; f < x.frames; f++) for (let m = 0; m < MELS; m++) turned[m * x.frames + f] = x.data[f * MELS + m];
    const { logprobs } = await this.session.run({ audio_signal: new Tensor('float32', turned, [1, MELS, x.frames]), length: new Tensor('int64', [BigInt(x.frames)], [1]) });
    const [, frames, size] = logprobs.dims, blank = size - 1, row = logprobs.data;
    // Read it once in each language it can be, and keep the likeliest.
    const read = (lang) => {
      const from = BLOCK[lang] * 256, found = [];
      let sum = 0;
      for (let t = 0, last = blank; t < frames; t++) {
        let id = blank;
        for (let i = from + 1; i < from + 256; i++) if (row[t * size + i] > row[t * size + id]) id = i;
        sum += row[t * size + id];
        if (id !== blank && id !== last) found.push([id, row[t * size + id]]);
        last = id;
      }
      return { sum, lang, ...outcome(found, this.tokens) };
    };
    const { sum, ...heard } = langs.map(read).reduce((a, b) => (b.sum > a.sum ? b : a));
    logprobs.dispose();
    return heard;
  }
}

/** Thai, or Indonesian. The Indonesian one listens in pieces and remembers what came before. */
export class Zipformer {
  constructor(ort, { encoder, decoder, joiner }, { tokens, lang, states }) {
    Object.assign(this, { ort, encoder, decoder, joiner, tokens, lang, states, fbank: new Fbank({ window: 'povey', high: 7600 }), after: new Map() });
  }
  async hear(samples) {
    const { Tensor } = this.ort;
    let x = this.fbank.run(samples);
    const found = [];
    let past = [0, 0];
    const read = async ({ data, dims: [, frames, size] }) => {
      for (let t = 0; t < frames; t++) {
        const { logit } = await this.joiner.run({ encoder_out: new Tensor('float32', data.slice(t * size, (t + 1) * size), [1, size]), decoder_out: await this.#next(past) });
        const [id, p] = best(logit.data, 0, logit.data.length);
        logit.dispose();
        if (id && this.tokens[id] !== '<unk>') { found.push([id, p]); past = [past[1], id]; }
      }
    };
    if (!this.states) {
      const out = await this.encoder.run({ x: new Tensor('float32', x.data, [1, x.frames, MELS]), x_lens: new Tensor('int64', [BigInt(x.frames)], [1]) });
      await read(out.encoder_out);
      Object.values(out).forEach((v) => v.dispose());
    } else {
      const { size, step } = this.states;
      let state = Object.fromEntries(this.states.list.map(([name, type, dims]) => [name, new Tensor(type, type === 'int64' ? new BigInt64Array(dims.reduce((a, b) => a * b, 1)) : new Float32Array(dims.reduce((a, b) => a * b, 1)), dims)]));
      const quiet = Math.log(1.1920929e-7);
      for (let at = 0; at < x.frames; at += step) {
        const piece = new Float32Array(size * MELS).fill(quiet);
        piece.set(x.data.subarray(at * MELS, Math.min(x.frames, at + size) * MELS));
        const out = await this.encoder.run({ x: new Tensor('float32', piece, [1, size, MELS]), ...state });
        await read(out.encoder_out);
        out.encoder_out.dispose();
        Object.values(state).forEach((v) => v.dispose());
        state = Object.fromEntries(this.states.list.map(([name]) => [name, out[`new_${name}`]]));
      }
      Object.values(state).forEach((v) => v.dispose());
    }
    const heard = outcome(found, this.tokens);
    if (this.lang === 'id') { heard.text = heard.text.toLowerCase(); heard.text = heard.text.charAt(0).toUpperCase() + heard.text.slice(1); }
    return { ...heard, text: neat(heard.text, this.lang), lang: this.lang };
  }
  /** What the decoder makes of the last two symbols. The same ones come back all the time. */
  async #next(past) {
    const key = past.join();
    let known = this.after.get(key);
    if (!known) {
      const { decoder_out: out } = await this.decoder.run({ y: new this.ort.Tensor('int64', past.map(BigInt), [1, 2]) });
      known = new this.ort.Tensor('float32', out.data.slice(), out.dims);
      out.dispose();
      if (this.after.size > 4000) this.after.clear();
      this.after.set(key, known);
    }
    return known;
  }
}

/** The punctuation and letters each language uses, which the models are careless about. */
export function neat(text, lang) {
  if (lang === 'th') return text.replace(/\u0e4d([\u0e48-\u0e4b]?)\u0e32/g, '$1\u0e33');
  if (!['zh', 'yue', 'ja'].includes(lang)) return text;
  const wide = { ',': lang === 'ja' ? '、' : '，', '?': '？', '!': '！', ':': '：', ';': '；', '.': '。' };
  return text.replace(/([\u3040-\u30ff\u3400-\u9fff”」）])\s*([,?!:;]|\.(?!\d))\s*/g, (_, before, mark) => before + wide[mark]).replace(/([\u3040-\u30ff\u3400-\u9fff，。？！、：；])\s+(?=[\u3040-\u30ff\u3400-\u9fff])/g, '$1');
}

/* ---------- models that translate ---------- */

/** Cuts text into the pieces a translation model knows: the likeliest way to do it, as SentencePiece does. */
export class Pieces {
  /** list: 'piece\tscore' per line, in order. */
  constructor(list) {
    this.pieces = [];
    this.index = new Map();
    this.longest = 1;
    let low = 0;
    for (const line of list.split('\n')) {
      const [piece, score] = line.split('\t');
      this.index.set(piece, [this.pieces.length, Number(score)]);
      this.pieces.push(piece);
      this.longest = Math.max(this.longest, piece.length);
      low = Math.min(low, Number(score));
    }
    this.unknown = low - 10;
    for (let i = 0; i < 5; i++) this.index.delete(this.pieces[i]); // </s>, <unk> and the like are not for text
    // Rare characters are spelled out byte by byte.
    this.bytes = new Map();
    this.pieces.forEach((p, i) => { const byte = /^<0x([0-9A-F]{2})>$/.exec(p); if (byte) { this.bytes.set(i, parseInt(byte[1], 16)); this.index.delete(p); } });
    this.spell = new Map([...this.bytes].map(([i, b]) => [b, i]));
  }
  encode(text) {
    const s = `▁${text.normalize('NFKC').replace(/\s+/g, ' ').trim().replace(/ /g, '▁')}`;
    const n = s.length, score = new Float64Array(n + 1).fill(-Infinity), from = new Int32Array(n + 1), ids = new Int32Array(n + 1);
    score[0] = 0;
    for (let i = 0; i < n; i++) {
      if (score[i] === -Infinity) continue;
      const one = s.codePointAt(i) > 0xffff ? 2 : 1;
      let single = false;
      for (let k = 1; k <= this.longest && i + k <= n; k++) {
        const hit = this.index.get(s.slice(i, i + k));
        if (!hit) continue;
        if (k === one) single = true;
        if (score[i] + hit[1] > score[i + k]) { score[i + k] = score[i] + hit[1]; from[i + k] = i; ids[i + k] = hit[0]; }
      }
      if (!single && score[i] + this.unknown > score[i + one]) { score[i + one] = score[i] + this.unknown; from[i + one] = i; ids[i + one] = 1; }
    }
    const out = [];
    for (let i = n; i > 0; i = from[i]) {
      if (ids[i] !== 1) out.push(ids[i]);
      else if (this.spell.size) out.push(...[...new TextEncoder().encode(s.slice(from[i], i))].reverse().map((b) => this.spell.get(b)));
      else if (out.at(-1) !== 1) out.push(1);
    }
    return out.reverse();
  }
  decode(ids) {
    let text = '', rare = [];
    const spelled = () => { if (rare.length) text += new TextDecoder().decode(new Uint8Array(rare)); rare = []; };
    for (const i of ids) {
      if (this.bytes.has(i)) { rare.push(this.bytes.get(i)); continue; }
      spelled();
      if (i >= 5) text += this.pieces[i];
    }
    spelled();
    return text.replace(/▁/g, ' ').trim();
  }
}

/** One direction, such as Thai to English. */
export class Translation {
  constructor(ort, { encoder, decoder }, { source, target, width, layers }) {
    Object.assign(this, { ort, encoder, decoder, source, target, width, layers });
    this.waves = Float64Array.from({ length: width / 2 }, (_, i) => Math.exp((-i * Math.log(10000)) / (width / 2 - 1)));
  }
  #places(from, to) {
    const half = this.width / 2, out = new Float32Array((to - from) * this.width);
    for (let p = from; p < to; p++) for (let i = 0; i < half; i++) { out[(p - from) * this.width + i] = Math.sin(p * this.waves[i]); out[(p - from) * this.width + half + i] = Math.cos(p * this.waves[i]); }
    return out;
  }
  async run(text) {
    const out = [];
    for (const part of sentences(text)) out.push(await this.#one(part));
    return out.reduce((a, b) => (!a || !b || /[\u3000-\u9fff\uff00-\uffef]$/.test(a) ? a + b : `${a} ${b}`), '');
  }
  async #one(text) {
    const { Tensor } = this.ort, { width, layers } = this;
    const ids = [...this.source.encode(text), 0], n = ids.length;
    if (n < 2) return '';
    const known = await this.encoder.run({ ids: new Tensor('int64', ids.map(BigInt), [1, n]), pos: new Tensor('float32', this.#places(0, n), [1, n, width]) });
    let cells = Array.from({ length: layers }, () => new Tensor('float32', new Float32Array(width), [1, 1, width]));
    const said = [];
    for (let i = 0, last = 0; i < n * 2 + 10; i++) {
      const out = await this.decoder.run({ id: new Tensor('int64', [BigInt(last)], [1, 1]), on: new Tensor('float32', [i ? 1 : 0], [1]), pos: new Tensor('float32', this.#places(i, i + 1), [1, 1, width]), ...known, ...Object.fromEntries(cells.map((c, l) => [`c${l + 1}`, c])) });
      last = Number(out.next.data[0]);
      out.next.dispose();
      cells.forEach((c) => c.dispose());
      cells = cells.map((_, l) => out[`n${l + 1}`]);
      if (!last) break;
      said.push(last);
      // A model that has lost the thread says the same thing over and over.
      const m = said.length;
      if (m > 12 && [1, 2, 3].some((w) => { for (let k = 0; k < 4 * w; k++) if (said[m - 1 - k] !== said[m - 1 - w - k]) return false; return true; })) break;
    }
    [...cells, ...Object.values(known)].forEach((t) => t.dispose());
    return this.target.decode(said).replace(/\s*\$[12]\b/g, '');
  }
}

const SHORT = /(?:^|\s)(?:\p{Lu}|Mr|Mrs|Ms|Dr|St|No|Sr|Sra|Dra|Mme|Mlle|vs|Jl|Bpk)\.$/u; // the dot is not the end

/** Whole sentences, one at a time, is how the translation models learned. */
export function sentences(text) {
  const cut = text.replace(/\s+/g, ' ').replace(/([。！？]+["'”’」』）)]*)/g, '$1\n').replace(/([.!?…]+["'”’)]*) (?=\P{Ll})/gu, '$1\n');
  const out = [];
  for (const p of cut.split('\n').map((x) => x.trim()).filter(Boolean)) {
    if (out.length && SHORT.test(out.at(-1))) out[out.length - 1] += ` ${p}`;
    else out.push(p);
  }
  return out;
}
