// Listening without a connection. The sound is cut into lines that stay on the device,
// and are written out when there is a connection again.
import { HINTS } from './languages.js';
import { readJson } from './gemini.js';

// All in pieces of a tenth of a second.
const LEAD = 5;     // kept from before the first word
const START = 3;    // this much voice begins a line
const GAP = 9;      // this much quiet ends it
const TAIL = 4;     // and this much of the quiet is kept
const FAINT = 24;   // quieter than this is no voice, even from across a table
const ABOVE = 1.8;  // times as loud as the room
const MOST = 250;   // nobody talks longer than this without a breath

/** Stands in for the recogniser. onStart() when someone begins to talk, onClip(samples) when they stop. */
export class Keeper {
  constructor({ onStart, onClip }) { Object.assign(this, { onStart, onClip, running: false, levels: [], before: [], voice: 0, line: null }); }

  start() { this.running = true; }

  push(buffer, level = 0) {
    if (!this.running) return;
    this.levels.push(level);
    if (this.levels.length > 80) this.levels.shift();
    // Louder than the room. In a noisy one everything counts, so that nothing is lost.
    const room = [...this.levels].sort((a, b) => a - b)[Math.floor(this.levels.length * 0.15)];
    const voice = level > Math.max(FAINT, Math.min(room * ABOVE, 900));
    if (!this.line) {
      this.before.push(buffer);
      this.voice = voice ? this.voice + 1 : 0;
      if (this.before.length > LEAD + START) this.before.shift();
      if (this.voice >= START) this.#begin(this.before);
      return;
    }
    this.line.push({ buffer, level });
    this.quiet = voice ? 0 : this.quiet + 1;
    if (this.quiet >= GAP) return this.#finish(this.line.length - GAP + TAIL);
    if (this.line.length < MOST) return;
    // Cut at the quietest moment of the last three seconds.
    let at = this.line.length - 1;
    for (let i = this.line.length - 30; i < this.line.length; i++) if (this.line[i].level < this.line[at].level) at = i;
    const rest = this.line.slice(at).map((p) => p.buffer);
    this.#finish(at);
    this.#begin(rest);
  }

  #begin(buffers) {
    this.line = buffers.map((buffer) => ({ buffer, level: Infinity }));
    this.before = [];
    this.voice = this.quiet = 0;
    this.onStart?.();
  }

  #finish(length) {
    const samples = this.sofar(length);
    this.line = null;
    this.onClip?.(samples);
  }

  /** What has been said of this line until now. */
  sofar(length = this.line?.length) {
    if (!this.line) return null;
    const pieces = this.line.slice(0, length).map((p) => new Int16Array(p.buffer));
    const samples = new Int16Array(pieces.reduce((n, p) => n + p.length, 0));
    let at = 0;
    for (const p of pieces) { samples.set(p, at); at += p.length; }
    return samples;
  }

  flush() { if (this.line) this.#finish(); }
  stop() { this.flush(); this.running = false; }
  close() { this.stop(); }
}

/** 16 kHz samples as a WAV file, in base64. */
export function toWav(samples) {
  const bytes = new Uint8Array(44 + samples.length * 2);
  const v = new DataView(bytes.buffer);
  const word = (at, s) => { for (let i = 0; i < 4; i++) bytes[at + i] = s.charCodeAt(i); };
  word(0, 'RIFF'); v.setUint32(4, 36 + samples.length * 2, true); word(8, 'WAVE'); word(12, 'fmt ');
  v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true); v.setUint32(24, 16000, true); v.setUint32(28, 32000, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true);
  word(36, 'data'); v.setUint32(40, samples.length * 2, true);
  bytes.set(new Uint8Array(samples.buffer, samples.byteOffset, samples.length * 2), 44);
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

/* ---------- writing them out ---------- */

export const SCRIBE = 'gemini-transcribe-1';
export const LISTENERS = ['gemini-3-flash-preview', 'gemini-3.1-flash-lite', 'gemini-flash-latest', 'gemini-3.5-flash-lite'];
const sound = (data) => ({ inlineData: { mimeType: 'audio/wav', data } });

const scribeBody = (data, words) => ({
  contents: [{ role: 'user', parts: [sound(data)] }],
  generationConfig: { audioTranscriptionConfig: { languageCodes: HINTS, ...(words.length && { customVocabulary: words }) } },
});

/** Several recordings in one question, for when the specialist is not available. */
export const listenBody = (all, words) => ({
  systemInstruction: { parts: [{ text: [
    'Write down exactly what is said in each numbered recording, in the language and script it is spoken in.',
    'from: en, zh (Putonghua, in Simplified characters), yue (Cantonese, written the way it is spoken, in Traditional characters), fr, es, id, ko, ja or th.',
    'Leave text empty if nobody speaks. Never translate, never add or tidy anything.',
    ...(words.length ? [`Names and words that may come up, spelled this way: ${words.join(', ')}.`] : []),
  ].join('\n') }] },
  contents: [{ role: 'user', parts: all.flatMap((data, i) => [{ text: `Recording ${i + 1}:` }, sound(data)]) }],
  generationConfig: {
    responseMimeType: 'application/json',
    responseSchema: { type: 'OBJECT', required: ['lines'], properties: { lines: { type: 'ARRAY', items: { type: 'OBJECT', required: ['n', 'from', 'text'], propertyOrdering: ['n', 'from', 'text'],
      properties: { n: { type: 'INTEGER' }, from: { type: 'STRING' }, text: { type: 'STRING' } } } } } },
  },
});

function readScribe(json) {
  const parts = json?.candidates?.[0]?.content?.parts || [];
  const text = parts.map((p) => p.audioTranscription?.text ?? p.text ?? '').join(' ').replace(/\s+/g, ' ').trim();
  if (!text) throw Object.assign(new Error('No words'), { kind: 'empty' });
  return { text, code: parts.find((p) => p.audioTranscription?.languageCode)?.audioTranscription.languageCode };
}

/** Turn recordings into words: [{ text, code }], with an empty text where nobody spoke. */
export async function hear(gemini, clips, words = []) {
  const files = clips.map(toWav);
  const found = await Promise.all(files.map((data) => gemini.ask([SCRIBE], scribeBody(data, words), readScribe, { hedge: 60_000, timeout: 30_000 })
    .catch((error) => { if (error.kind === 'key' || error.kind === 'region') throw error; return null; })));
  const left = found.flatMap((f, i) => (f ? [] : [i]));
  if (left.length) {
    const lines = await gemini.ask(LISTENERS, listenBody(left.map((i) => files[i]), words), (json) => {
      const got = readJson(json).lines;
      if (!Array.isArray(got) || !left.every((_, n) => got.some((l) => l.n === n + 1))) throw Object.assign(new Error('Lines are missing'), { kind: 'empty' });
      return got;
    }, { hedge: 12_000, timeout: 45_000 });
    left.forEach((i, n) => { const l = lines.find((x) => x.n === n + 1); found[i] = { text: String(l.text || '').trim(), code: l.from }; });
  }
  return found;
}
