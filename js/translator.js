// Text translation. One request fills every chosen language at once.
// Finished sentences always go first; sentences still being spoken use whatever capacity is left.
//   Translator: a quick answer for the screen.
//   Reviewer:   reads the last few lines again a moment later and corrects the ones that are wrong.

import { BY_ID, ORDER, otherName } from './languages.js';
import { FAST, CAREFUL, HARD, readJson } from './gemini.js';
import { wrongLanguage } from './checks.js';

const MAX_TRIES = 5;
const PARALLEL = 3;
const BATCH = 6;

// An interpreter repeats what people say, rude words included.
const SAFETY = ['HARASSMENT', 'HATE_SPEECH', 'SEXUALLY_EXPLICIT', 'DANGEROUS_CONTENT'].map((c) => ({ category: `HARM_CATEGORY_${c}`, threshold: 'BLOCK_NONE' }));

const howTo = (id) => `${BY_ID[id].write}.${BY_ID[id].mind ? ` ${BY_ID[id].mind}` : ''}`;

/** What the interpreter is asked. One request covers up to BATCH lines and every chosen language. */
export function buildRequest(jobs, { words = [], check = '' } = {}) {
  const targets = jobs[0].targets;
  const context = jobs[0].context || [];
  const fields = targets.map((id) => `- ${id}: ${howTo(id)}`).join('\n');
  const system = `You are the interpreter in a live conversation. Each numbered line is what speech recognition wrote down. It can lack punctuation, contain a misheard word, or stop in the middle of a sentence.

First, about every line:
- from: the language it was spoken in.
- misheard, meant: recognition sometimes writes a different word that sounds the same or nearly the same. If one word or short phrase in the line does not fit but a similar-sounding one does, copy the wrong words into misheard exactly as written, and put what was said into meant. Otherwise leave both empty. Slang, dialect, informal grammar and surprising opinions are not mistakes.
- sense: "clear" when the line is something a person would say here, "odd" when an important word looks wrong and you cannot tell what was meant, "nonsense" when it does not add up to anything.

Then translate the line, with that word put right, into each of these fields:
${fields}

How to translate:
- Say what the speaker said, all of it and nothing more. Never answer, finish, explain or soften it.
- Carry the meaning, the way a native speaker would say it aloud, not word by word. Idioms become the idiom or the plain meaning.
- Numbers, prices, dates, amounts and names stay exact. Write digits where the line has digits. Never convert money or units.
- When the line tells morning from evening (18:30, 下午三点, บ่ายสองโมง), the translation does too.
- "Not", "never", "only", "before" and "after" must survive. Be sure who does what to whom.
- One person stays one person, and she stays she. Never write two versions with a slash.
- Write each field entirely in its own language and script.
- If a line is already in the language of a field, repeat it there.${words.length ? `

Names and words that come up in this conversation. When a line has something that sounds like one of them, that is what was said. Spell them exactly like this: ${words.join(', ')}.` : ''}${check ? `

An earlier attempt went wrong: ${check}. Take particular care with that.` : ''}`;
  const before = context.length ? `The conversation so far, for context only:\n${context.map((c) => `- ${c}`).join('\n')}\n\n` : '';
  const lines = jobs.map((j, i) => {
    const from = j.from ? ` (${BY_ID[j.from]?.english || otherName(j.from)})` : '';
    return `${i + 1}.${from} ${j.text.replace(/\s+/g, ' ')}`;
  }).join('\n');
  const order = ['n', 'from', 'misheard', 'meant', 'sense', ...targets];
  const text = { type: 'STRING' };
  const item = {
    type: 'OBJECT',
    properties: {
      n: { type: 'INTEGER' },
      from: { type: 'STRING', enum: [...ORDER, 'other'] },
      misheard: text,
      meant: text,
      sense: { type: 'STRING', enum: ['clear', 'odd', 'nonsense'] },
      ...Object.fromEntries(targets.map((id) => [id, text])),
    },
    required: order,
    propertyOrdering: order,
  };
  return {
    systemInstruction: { parts: [{ text: system }] },
    contents: [{ role: 'user', parts: [{ text: `${before}Translate:\n${lines}` }] }],
    generationConfig: {
      responseMimeType: 'application/json',
      responseSchema: { type: 'OBJECT', properties: { lines: { type: 'ARRAY', items: item } }, required: ['lines'] },
      maxOutputTokens: 6000,
    },
    safetySettings: SAFETY,
  };
}

/** A second, slower reader goes over lines that are already on screen and returns only the ones that are wrong. */
export function buildReview(lines, { context = [], words = [] } = {}) {
  const targets = ORDER.filter((id) => lines.some((l) => l.t[id]));
  const text = { type: 'STRING' };
  const system = `You check the work of a fast interpreter in a live conversation. For each numbered line you get what speech recognition wrote down and the translations people are reading now. Most lines are fine. Return only the lines with a mistake that matters:
- Recognition wrote a word that sounds like what was said but does not fit the conversation. Copy the wrong words exactly as written into misheard and put what was said into meant. Then correct the translations to match.
- A translation says something else than the speaker did: a wrong number, date, name or person, a lost "not", a wrong sense of a word, something left out or added.
- A translation is not in its own language, or a native speaker would not understand it.
Leave a line out when you would only word it differently, or when you are not sure. An empty list is a good answer.${lines.some((l) => l.why) ? `
Look hard at these: ${lines.map((l, i) => l.why && `line ${i + 1}, ${l.why}`).filter(Boolean).join('; ')}.` : ''}

For a line you return, fill in every translation it came with, corrected where needed. Leave the other fields empty. How each is written:
${targets.map((id) => `- ${id}: ${howTo(id)}`).join('\n')}${words.length ? `

Names and words that come up in this conversation, spelled like this: ${words.join(', ')}.` : ''}`;
  const order = ['n', 'misheard', 'meant', ...targets];
  return {
    systemInstruction: { parts: [{ text: system }] },
    contents: [{ role: 'user', parts: [{ text: `${context.length ? `Before this:\n${context.map((c) => `- ${c}`).join('\n')}\n\n` : ''}Check:\n${lines.map((l, i) => `${i + 1}. (${BY_ID[l.from]?.english || otherName(l.from || 'und')}) ${l.text}\n${targets.filter((id) => l.t[id]).map((id) => `   ${id}: ${l.t[id]}`).join('\n')}`).join('\n')}` }] }],
    generationConfig: {
      responseMimeType: 'application/json',
      responseSchema: { type: 'OBJECT', properties: { lines: { type: 'ARRAY', items: { type: 'OBJECT', properties: { n: { type: 'INTEGER' }, misheard: text, meant: text, ...Object.fromEntries(targets.map((id) => [id, text])) }, required: order, propertyOrdering: order } } }, required: ['lines'] },
      thinkingConfig: { thinkingLevel: 'LOW' },
      maxOutputTokens: 6000,
    },
    safetySettings: SAFETY,
  };
}

/** Rows by line number, whatever order they came in. A missing one is null. */
export function readRows(json, count) {
  const { lines } = readJson(json);
  if (!Array.isArray(lines)) throw new Error('Unexpected answer');
  return Array.from({ length: count }, (_, i) => lines.find((l) => l.n === i + 1) || null);
}

export class Translator {
  /**
   * onResult({ id, rev, final, from, misheard, meant, sense, text: { en, zh, ... } }), onFail(id, rev), onError(kind)
   * words(): names and terms to listen for.
   */
  constructor({ gemini, onResult, onFail, onError, words = () => [] }) {
    Object.assign(this, { gemini, onResult, onFail, onError, words });
    this.jobs = new Map();
    this.busy = 0;
    this.holdUntil = 0;
    this.closed = false;
  }

  /** job: { id, rev, text, from, targets, context, final }. A newer job for the same id replaces the older one. */
  submit(job) {
    if (this.closed || !job.targets.length || !job.text.trim()) return;
    this.jobs.set(job.id, { tries: 0, ...job });
    this.#pump();
  }

  /** Is there room to translate a sentence that is still being spoken, and leave enough for finished ones? */
  get roomForPreview() {
    return !this.closed && !this.busy && !this.jobs.size && Date.now() >= this.holdUntil && this.gemini.room(FAST) > 6;
  }

  /** Nothing waiting and nothing on its way. */
  get idle() { return !this.busy && !this.jobs.size; }

  /** The connection is back: do not wait out the delay. */
  nudge() { this.holdUntil = 0; this.#pump(); }

  close() { this.closed = true; this.jobs.clear(); clearTimeout(this.timer); }

  #pump() {
    if (this.closed) return;
    const now = Date.now();
    clearTimeout(this.timer);
    if (now < this.holdUntil) {
      for (const j of [...this.jobs.values()]) if (!j.final) this.jobs.delete(j.id);
      this.timer = setTimeout(() => this.#pump(), this.holdUntil - now + 10);
      return;
    }
    while (this.busy < PARALLEL && this.jobs.size) {
      const all = [...this.jobs.values()];
      const first = all.find((j) => j.final) || (this.busy === 0 ? all[0] : null);
      if (!first) break;
      const alike = (j) => j.final && j.targets.join() === first.targets.join() && j.check === first.check;
      const batch = first.final ? all.filter(alike).slice(0, BATCH) : [first];
      batch.forEach((j) => this.jobs.delete(j.id));
      this.busy++;
      this.#run(batch).finally(() => { this.busy--; this.#pump(); });
    }
  }

  async #run(batch) {
    const [first] = batch;
    let rows;
    try {
      rows = await this.gemini.ask(FAST, buildRequest(batch, { words: this.words(), check: first.check }), (json) => {
        const found = readRows(json, batch.length);
        if (!found.some(Boolean)) throw new Error('No lines came back');
        return found;
      }, { hedge: first.final ? 2500 : 4000 });
    } catch (error) {
      if (!this.closed) this.#failed(batch, error);
      return;
    }
    if (this.closed) return;
    batch.forEach((job, i) => {
      const row = rows[i];
      const text = row && Object.fromEntries(job.targets.map((t) => [t, String(row[t] ?? '').trim()]).filter(([, v]) => v));
      if (!text || !Object.keys(text).length) return this.#again([job]);
      const off = job.final && !job.check ? Object.keys(text).filter((t) => wrongLanguage(t, text[t])) : [];
      for (const t of off) delete text[t];
      if (Object.keys(text).length) this.onResult?.({ id: job.id, rev: job.rev, final: job.final, from: row.from, misheard: row.misheard, meant: row.meant, sense: row.sense, text });
      // Ask once more for a field that came back in the wrong language. After that, take what there is.
      if (off.length) this.#requeue([{ ...job, targets: off, check: `the ${off.map((t) => BY_ID[t].english).join(' and ')} field was not in ${off.length > 1 ? 'those languages' : 'that language'}` }]);
    });
  }

  #failed(batch, error) {
    const kind = error.kind;
    if (kind === 'key' || kind === 'region' || kind === 'model') { this.onError?.(kind); return this.#drop(batch); }
    if (kind === 'quota') {
      if (error.wait > 5 * 60_000) { this.onError?.('quota'); return this.#drop(batch); }
      this.holdUntil = Date.now() + Math.max(500, error.wait);
      return this.#requeue(batch);
    }
    this.#again(batch, 800);
  }

  #again(batch, delay = 0) {
    const keep = [];
    for (const job of batch) {
      job.tries++;
      if (!job.final) continue;
      if (job.tries < MAX_TRIES) keep.push(job);
      else this.onFail?.(job.id, job.rev);
    }
    if (keep.length && delay) this.holdUntil = Math.max(this.holdUntil, Date.now() + delay * 2 ** (keep[0].tries - 1));
    this.#requeue(keep);
  }

  /** Put finished sentences back, unless a newer version of the same one is already waiting. */
  #requeue(batch) {
    for (const job of batch) if (job.final && !this.jobs.has(job.id)) this.jobs.set(job.id, job);
  }

  #drop(batch) { for (const job of batch) if (job.final) this.onFail?.(job.id, job.rev); }
}

export class Reviewer {
  /** onRead(line, row): row is the correction, or null when the line is fine. context(line): what came before it. best(): use the best model for hard lines. */
  constructor({ gemini, onRead, context = () => [], words = () => [], best = () => true, pause = 3500, spacing = 7000 }) {
    Object.assign(this, { gemini, onRead, context, words, best, pause, spacing });
    this.lines = new Map();
    this.last = 0;
    this.closed = false;
  }

  /** line: { id, rev, from, text, t: { en, ... }, why }. why: something already looks wrong, so do not wait. */
  add(line) {
    if (this.closed || !Object.keys(line.t).length) return;
    this.lines.delete(line.id);
    this.lines.set(line.id, line);
    while (this.lines.size > 40) this.lines.delete(this.lines.keys().next().value);
    this.#plan();
  }

  get idle() { return !this.busy && !this.lines.size; }

  /** The conversation is over: read what is left now. */
  flush() { this.hurry = true; this.#plan(); }

  close() { this.closed = true; this.lines.clear(); clearTimeout(this.timer); }

  #plan() {
    clearTimeout(this.timer);
    if (!this.lines.size && !this.busy) this.hurry = false;
    if (this.closed || this.busy || !this.lines.size) return;
    const urgent = this.hurry || [...this.lines.values()].some((l) => l.why);
    const quiet = urgent ? 150 : this.lines.size > 4 ? 0 : this.pause;
    const spaced = this.hurry ? 0 : this.last + (urgent ? 2500 : this.spacing) - Date.now();
    const wait = Math.max(quiet, spaced, this.gemini.wait(CAREFUL));
    if (wait > 10 * 60_000) return this.lines.clear(); // no allowance left today: the quick answers stand
    this.timer = setTimeout(() => this.#read(), wait);
  }

  async #read() {
    const batch = [...this.lines.values()].slice(0, this.hurry ? 16 : 8);
    const list = this.best() && (this.hurry || batch.some((l) => l.why)) ? HARD : CAREFUL;
    batch.forEach((l) => this.lines.delete(l.id));
    this.busy = true;
    this.last = Date.now();
    try {
      const found = await this.gemini.ask(list, buildReview(batch, { context: this.context(batch[0]), words: this.words() }), (json) => readRows(json, batch.length), { hedge: this.hurry ? 9000 : 5000, timeout: 25_000 });
      if (!this.closed) batch.forEach((line, i) => this.onRead(line, found[i]));
    } catch (error) {
      // One more chance, then the quick answer stands.
      if (!this.closed && !['key', 'region', 'model'].includes(error.kind)) for (const l of batch) if (!l.again && !this.lines.has(l.id)) this.lines.set(l.id, { ...l, again: true });
    }
    this.busy = false;
    this.#plan();
  }
}
