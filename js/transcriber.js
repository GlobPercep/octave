// Live speech to text over one WebSocket to Google's Gemini Live API.
//
// What the server sends:
//   serverContent.interimInputTranscription.text        the sentence so far, replaced as it grows
//   serverContent.inputTranscription.{text,languageCode} the finished sentence
//   voiceActivity.type                                  ACTIVITY_START / ACTIVITY_END
//   goAway                                              this connection is about to end
// A connection lasts ten minutes at most, so a fresh one takes over before that, in a pause.

import { HINTS } from './languages.js';

const ENDPOINT = 'wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent';
export const SPEECH_MODELS = ['gemini-transcribe-live-1', 'gemini-3.5-transcribe-live'];

const SETUP_MS = 10_000;
const ROTATE_MS = 8 * 60_000;
const ROTATE_HARD_MS = 9 * 60_000;
const DRAIN_MS = 5_000;
const BACKLOG = 600; // pieces of 100 ms kept while there is no connection
const SENTENCE = 300; // and of the sentence being spoken, so that it can be heard again after a break
const LEAD = 20; // sound from just before the first word
const DEAF_LOUD = 120; // pieces of clear sound without a single word back
const DEAF_AGAIN_MS = 90_000;
const STALL_BYTES = 450_000; // about ten seconds of sound that has not left the device
const MAX_TRIES = 14;

/** Sort a failure into something the app can explain. */
export function classify(text = '', status = 0) {
  const s = String(text).toLowerCase();
  if (/location is not supported|region not supported|not available in your (country|region)/.test(s)) return 'region';
  if (/api key|api_key|has not been used in project|it is disabled|unregistered callers|unauthenticated|authentication|permission|leaked/.test(s) || status === 401 || status === 403) return 'key';
  if (/quota|resource_exhausted|resource has been exhausted|rate limit|too many requests|billing/.test(s) || status === 429) return 'quota';
  if (/not found|is not supported for|no longer available|unknown model/.test(s) || status === 404) return 'model';
  if (/language.?codes?\b|vocabulary|(unsupported|invalid|unknown) (language|name|value|json|argument)/.test(s)) return 'setup';
  return 'network';
}

const toBase64 = (buffer) => {
  const bytes = new Uint8Array(buffer);
  let s = '';
  for (let i = 0; i < bytes.length; i += 8192) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 8192));
  return btoa(s);
};

export class Transcriber {
  /** words: names and terms to listen for. handlers: onInterim(id, text, code), onFinal(id, text, code), onState('connecting'|'live'|'reconnecting'), onError(kind, detail) */
  constructor({ key, words = [], onInterim, onFinal, onState, onError, Socket = globalThis.WebSocket }) {
    Object.assign(this, { key, words, onInterim, onFinal, onState, onError, Socket });
    this.model = 0;
    this.hints = true;
    this.active = null;
    this.next = null;
    this.retiring = new Set();
    this.backlog = [];
    this.broken = null; // a sentence that was cut off by a lost connection: { id, text }
    this.loud = 0;
    this.count = 0;
    this.tries = 0;
    this.wanted = false;
  }

  start() {
    if (this.wanted) return;
    this.wanted = true;
    this.tries = 0;
    this.onState?.('connecting');
    this.#connect();
  }

  get running() { return this.wanted; }

  /** level: how loud this piece is, 0 to 32767. */
  push(buffer, level = 0) {
    if (!this.wanted) return;
    const s = this.active;
    if (s?.ready && s.ws.readyState === 1) {
      // Someone has been talking for a good while and nothing comes back: start afresh.
      if (level > 700) this.loud++;
      if (this.loud > DEAF_LOUD && Date.now() - (this.deafAt || 0) > DEAF_AGAIN_MS) { this.deafAt = Date.now(); this.loud = 0; this.#lost(s, 'No words came back'); this.backlog.push(buffer); return; }
      if (s.ws.bufferedAmount > STALL_BYTES) this.#lost(s, 'The connection stalled');
      else return this.#sendAudio(s, buffer);
    }
    this.backlog.push(buffer);
    if (this.backlog.length > BACKLOG) this.backlog.shift();
  }

  /** Finish the sentence in progress now. The connection stays open. */
  flush() {
    if (this.active?.ready) this.#send(this.active, { realtimeInput: { audioStreamEnd: true } });
  }

  /** Finish the last sentence, then hang up. */
  async stop() {
    if (!this.wanted) return;
    this.flush();
    const s = this.active;
    if (s?.ready) {
      const until = Date.now() + 3000;
      const atLeast = Date.now() + 600;
      while (Date.now() < until && (Date.now() < atLeast || s.interim) && s.ws.readyState === 1) await new Promise((r) => setTimeout(r, 80));
    }
    this.close();
  }

  /** There is no connection. Hand over the sound nobody has heard yet, and the line it belongs to. */
  leave() {
    const s = this.active;
    const mid = this.broken?.id ?? (s?.interim ? s.id : null);
    const sound = [...(s?.interim || s?.talking ? s.sentence : []), ...this.backlog];
    this.#takeBroken();
    if (s) { s.interim = ''; s.id = null; }
    this.close();
    return { sound, id: mid };
  }

  close() {
    this.wanted = false;
    clearTimeout(this.retry);
    this.#clearRotation();
    const all = [this.active, this.next, ...this.retiring].filter(Boolean);
    this.active = this.next = null;
    this.retiring.clear();
    this.backlog = [];
    this.#giveUpBroken();
    for (const s of all) { this.#finishInterim(s); this.#hangUp(s); }
  }

  /** The device came back online or to the front: do not wait out the delay. */
  nudge() {
    if (!this.wanted || this.active?.ready || !this.retry) return;
    clearTimeout(this.retry);
    this.retry = null;
    this.tries = Math.min(this.tries, 2);
    this.#connect();
  }

  // ---- connections

  #connect() {
    const s = this.#open();
    this.active = s;
    s.opened.then(() => {
      if (this.active !== s) return this.#hangUp(s);
      this.tries = 0;
      this.onState?.('live');
      const waiting = this.backlog;
      this.backlog = [];
      for (const b of waiting) this.#sendAudio(s, b);
      if (this.broken) this.brokenTimer = setTimeout(() => this.#giveUpBroken(), 12_000);
      this.#scheduleRotation();
    }, (error) => {
      if (this.active !== s) return;
      this.active = null;
      this.#recover(error);
    });
  }

  #recover(error) {
    if (!this.wanted) return;
    const kind = error?.kind || 'network';
    // Taught names first, then the list of languages: the service may not take one of them.
    if (kind === 'setup' && this.words.length) { this.words = []; return this.#connect(); }
    if (kind === 'setup' && this.hints) { this.hints = false; return this.#connect(); }
    if ((kind === 'model' || kind === 'quota') && this.model < SPEECH_MODELS.length - 1) { this.model++; return this.#connect(); }
    if (kind !== 'network' && kind !== 'setup') { this.close(); return this.onError?.(kind, error.message); }
    if (++this.tries > MAX_TRIES) { this.close(); return this.onError?.('network', error?.message); }
    this.onState?.('reconnecting');
    clearTimeout(this.retry);
    this.retry = setTimeout(() => { this.retry = null; this.#connect(); }, Math.min(8000, 400 * 2 ** (this.tries - 1)));
  }

  #open() {
    const s = { n: ++this.count, line: 0, ready: false, interim: '', id: null, sentence: [], talking: false, closing: false, inbox: Promise.resolve() };
    s.opened = new Promise((resolve, reject) => {
      const fail = (message, kind) => { clearTimeout(timer); reject(Object.assign(new Error(message), { kind: kind || classify(message) })); };
      const timer = setTimeout(() => { fail('No answer from the speech service', 'network'); this.#hangUp(s); }, SETUP_MS);
      const ws = (s.ws = new this.Socket(`${ENDPOINT}?key=${encodeURIComponent(this.key)}`));
      ws.binaryType = 'arraybuffer';
      ws.onopen = () => this.#send(s, {
        setup: {
          model: `models/${SPEECH_MODELS[this.model]}`,
          generationConfig: { responseModalities: ['TEXT'] },
          inputAudioTranscription: { ...(this.hints && { languageCodes: HINTS }), ...(this.words.length && { customVocabulary: this.words.slice(0, 100) }) },
        },
      });
      ws.onmessage = ({ data }) => {
        // Decoding can be asynchronous, and the order of messages matters.
        s.inbox = s.inbox.then(async () => {
          const text = typeof data === 'string' ? data : data instanceof ArrayBuffer ? new TextDecoder().decode(data) : await data.text();
          let message;
          try { message = JSON.parse(text); } catch { return; }
          if (message.setupComplete && !s.ready) { s.ready = true; clearTimeout(timer); return resolve(); }
          if (message.error) {
            const kind = classify(`${message.error.status || ''} ${message.error.message || ''}`, message.error.code);
            if (!s.ready) return fail(message.error.message || 'Speech service error', kind);
            return this.#lost(s, message.error.message, kind);
          }
          this.#read(s, message);
        }).catch((e) => console.error(e));
      };
      ws.onclose = ({ code, reason }) => s.inbox.then(() => {
        if (!s.ready) return fail(reason || `Connection closed (${code})`);
        this.#lost(s, reason || `Connection closed (${code})`);
      });
    });
    s.opened.catch(() => {});
    return s;
  }

  /** A connection that was working has gone. */
  #lost(s, message, kind) {
    if (s.closing) return;
    s.ready = false;
    if (s === this.active && this.wanted) {
      // Keep the sound of the sentence that was cut off, to hear it again on the next connection.
      if (s.interim) { this.#giveUpBroken(); this.broken = { id: s.id, text: s.interim }; s.interim = ''; s.id = null; }
      this.backlog = [...s.sentence, ...this.backlog].slice(-BACKLOG);
      s.sentence = [];
    }
    this.#finishInterim(s);
    this.#hangUp(s);
    if (this.retiring.delete(s) || s !== this.active) return;
    this.active = null;
    this.#clearRotation();
    if (this.next) { const n = this.next; this.next = null; this.#hangUp(n); }
    this.#recover(Object.assign(new Error(message), { kind: kind || classify(message) }));
  }

  #hangUp(s) {
    s.closing = true;
    clearTimeout(s.drain);
    try { s.ws.close(); } catch { /* already closed */ }
  }

  // ---- taking over before the ten-minute limit

  #scheduleRotation() {
    this.#clearRotation();
    this.softTimer = setTimeout(() => { this.due = true; if (!this.active?.talking) this.#rotate(); }, ROTATE_MS);
    this.hardTimer = setTimeout(() => this.#rotate(), ROTATE_HARD_MS);
  }

  #clearRotation() { clearTimeout(this.softTimer); clearTimeout(this.hardTimer); this.due = false; }

  #rotate() {
    if (!this.wanted || this.next || !this.active?.ready) return;
    this.due = false;
    const s = (this.next = this.#open());
    s.opened.then(() => {
      if (this.next !== s) return this.#hangUp(s);
      this.next = null;
      const old = this.active;
      this.active = s;
      this.#scheduleRotation();
      if (!old) return;
      this.retiring.add(old);
      this.#send(old, { realtimeInput: { audioStreamEnd: true } });
      old.drain = setTimeout(() => { this.#finishInterim(old); this.retiring.delete(old); this.#hangUp(old); }, DRAIN_MS);
    }, () => {
      if (this.next !== s) return;
      this.next = null;
      clearTimeout(this.softTimer);
      this.softTimer = setTimeout(() => this.#rotate(), 5000);
    });
  }

  // ---- messages

  #read(s, message) {
    const interim = message.serverContent?.interimInputTranscription;
    const final = message.serverContent?.inputTranscription;
    if (interim || final) this.loud = 0;
    if (interim?.text?.trim()) {
      s.id ??= this.#takeBroken() ?? `${s.n}.${++s.line}`;
      s.interim = interim.text.trim();
      s.talking = true;
      if (!this.retiring.has(s)) this.onInterim?.(s.id, s.interim, interim.languageCode);
    }
    if (final && typeof final.text === 'string') {
      const text = final.text.trim();
      if (text) {
        const id = s.id ?? this.#takeBroken() ?? `${s.n}.${++s.line}`;
        s.id = null;
        s.interim = '';
        s.sentence = s.sentence.slice(-5);
        this.onFinal?.(id, text, final.languageCode);
      } else this.#finishInterim(s);
      s.talking = false;
      if (this.due && s === this.active) this.#rotate();
    }
    const activity = message.voiceActivity?.type;
    if (activity === 'ACTIVITY_START') s.talking = true;
    if (activity === 'ACTIVITY_END') { s.talking = false; if (this.due && s === this.active) this.#rotate(); }
    if (message.goAway && s === this.active) this.#rotate();
  }

  /** The sentence that was cut off is being heard again: carry on in the same place. */
  #takeBroken() { const id = this.broken?.id; this.broken = null; clearTimeout(this.brokenTimer); return id; }

  /** It was not heard again, so keep the words there were. */
  #giveUpBroken() {
    clearTimeout(this.brokenTimer);
    const b = this.broken;
    this.broken = null;
    if (b) this.onFinal?.(b.id, b.text, undefined);
  }

  /** No finished version is coming, so keep the last words that were heard. */
  #finishInterim(s) {
    if (!s.interim || !s.id) return;
    const { id, interim } = s;
    s.id = null;
    s.interim = '';
    this.onFinal?.(id, interim, undefined);
  }

  #sendAudio(s, buffer) {
    s.sentence.push(buffer);
    const most = s.interim || s.talking ? SENTENCE : LEAD;
    if (s.sentence.length > most) s.sentence.splice(0, s.sentence.length - most);
    this.#send(s, { realtimeInput: { audio: { data: toBase64(buffer), mimeType: 'audio/pcm;rate=16000' } } });
  }

  #send(s, message) { try { s.ws.send(JSON.stringify(message)); } catch { /* onclose reports it */ } }
}
