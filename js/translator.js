// Text translation with Gemini. One request fills every chosen language at once.
// Finished sentences always go first; sentences still being spoken use whatever capacity is left.

import { BY_ID, ORDER, otherName } from './languages.js';
import { classify } from './transcriber.js';

const BASE = 'https://generativelanguage.googleapis.com/v1beta/models';
// Free keys have a separate daily allowance for each model, so later ones double as reserves.
export const TEXT_MODELS = ['gemini-3.5-flash-lite', 'gemini-3.1-flash-lite', 'gemini-3.8-flash'];

const TIMEOUT_MS = 15_000;
const MAX_TRIES = 4;
const PARALLEL = 3;
const BATCH = 6;

export function buildRequest(jobs) {
  const targets = jobs[0].targets;
  const context = jobs[0].context || [];
  const fields = targets.map((id) => `- ${id}: ${BY_ID[id].write}.`).join('\n');
  const system = `You translate live captions for people who are talking with each other.
Each numbered line comes straight from speech recognition. It can lack punctuation, contain a misheard word, or stop in the middle of a sentence.
Translate what was said. Never answer it, finish it, explain it or add to it. Correct a misheard word only when the conversation makes the intended word obvious.
Keep names, numbers, prices, dates and times exact. Keep the speaker's tone.
For every line, fill in "from" with the language it was spoken in, and each of these fields with the translation:
${fields}
When a line is already in the language of a field, repeat the line in that field.`;
  const before = context.length ? `Earlier in the conversation, for context only:\n${context.map((c) => `- ${c}`).join('\n')}\n\n` : '';
  const lines = jobs.map((j, i) => {
    const from = j.from ? ` (${BY_ID[j.from]?.english || otherName(j.from)})` : '';
    return `${i + 1}.${from} ${j.text.replace(/\s+/g, ' ')}`;
  }).join('\n');
  const item = {
    type: 'OBJECT',
    properties: {
      n: { type: 'INTEGER' },
      from: { type: 'STRING', enum: [...ORDER, 'other'] },
      ...Object.fromEntries(targets.map((id) => [id, { type: 'STRING' }])),
    },
    required: ['n', 'from', ...targets],
  };
  return {
    systemInstruction: { parts: [{ text: system }] },
    contents: [{ role: 'user', parts: [{ text: `${before}Translate:\n${lines}` }] }],
    generationConfig: {
      responseMimeType: 'application/json',
      responseSchema: { type: 'OBJECT', properties: { lines: { type: 'ARRAY', items: item } }, required: ['lines'] },
    },
    // An interpreter repeats what people say, rude words included.
    safetySettings: ['HARASSMENT', 'HATE_SPEECH', 'SEXUALLY_EXPLICIT', 'DANGEROUS_CONTENT'].map((c) => ({ category: `HARM_CATEGORY_${c}`, threshold: 'BLOCK_NONE' })),
  };
}

export function readResponse(json, count) {
  const parts = json?.candidates?.[0]?.content?.parts || [];
  const text = parts.filter((p) => !p.thought).map((p) => p.text || '').join('').trim().replace(/^```\w*\s*|\s*```$/g, '');
  if (!text) throw new Error(json?.promptFeedback?.blockReason || json?.candidates?.[0]?.finishReason || 'Empty answer');
  const { lines } = JSON.parse(text);
  if (!Array.isArray(lines)) throw new Error('Unexpected answer');
  return Array.from({ length: count }, (_, i) => lines.find((l) => l.n === i + 1) || (count === 1 ? lines[0] : null));
}

/** How long Google asks us to wait, and whether today's allowance is what ran out. */
export function readLimit(json) {
  const details = json?.error?.details || [];
  const wait = parseFloat(details.find((d) => d.retryDelay)?.retryDelay) || 0;
  const daily = details.some((d) => (d.violations || []).some((v) => /perday/i.test(`${v.quotaId || ''}${v.quotaMetric || ''}`)));
  return { wait: wait * 1000, daily };
}

export class Translator {
  /** onResult({ id, rev, final, from, text: { en, zh, ... } }), onFail(id, rev), onError(kind) */
  constructor({ key, onResult, onFail, onError, fetch = (...a) => globalThis.fetch(...a) }) {
    Object.assign(this, { key, onResult, onFail, onError, fetch });
    this.model = 0;
    this.jobs = new Map();
    this.busy = 0;
    this.holdUntil = 0;
    this.previewsFrom = 0;
    this.closed = false;
  }

  /** job: { id, rev, text, from, targets, context, final }. A newer job for the same id replaces the older one. */
  submit(job) {
    if (this.closed || !job.targets.length || !job.text.trim()) return;
    this.jobs.set(job.id, { tries: 0, ...job });
    this.#pump();
  }

  /** Is there room to translate a sentence that is still being spoken? */
  get roomForPreview() {
    return !this.closed && this.busy === 0 && this.jobs.size === 0 && Date.now() >= Math.max(this.holdUntil, this.previewsFrom);
  }

  close() { this.closed = true; this.jobs.clear(); clearTimeout(this.timer); }

  #pump() {
    if (this.closed) return;
    const now = Date.now();
    clearTimeout(this.timer);
    if (now < this.holdUntil) { this.timer = setTimeout(() => this.#pump(), this.holdUntil - now + 10); return; }
    if (now < this.previewsFrom) for (const j of [...this.jobs.values()]) if (!j.final) this.jobs.delete(j.id);
    while (this.busy < PARALLEL && this.jobs.size) {
      const all = [...this.jobs.values()];
      const first = all.find((j) => j.final) || (this.busy === 0 ? all[0] : null);
      if (!first) break;
      const key = first.targets.join();
      const batch = first.final ? all.filter((j) => j.final && j.targets.join() === key).slice(0, BATCH) : [first];
      batch.forEach((j) => this.jobs.delete(j.id));
      this.busy++;
      this.#run(batch).finally(() => { this.busy--; this.#pump(); });
    }
  }

  async #run(batch) {
    const model = this.model;
    const abort = new AbortController();
    const timer = setTimeout(() => abort.abort(), TIMEOUT_MS);
    try {
      const response = await this.fetch(`${BASE}/${TEXT_MODELS[model]}:generateContent`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-goog-api-key': this.key },
        body: JSON.stringify(buildRequest(batch)),
        signal: abort.signal,
      });
      const json = await response.json().catch(() => ({}));
      if (this.closed) return;
      if (!response.ok) return this.#refused(batch, model, response.status, json);
      const rows = readResponse(json, batch.length);
      batch.forEach((job, i) => {
        const row = rows[i];
        const text = row && Object.fromEntries(job.targets.map((t) => [t, String(row[t] ?? '').trim()]).filter(([, v]) => v));
        if (row && Object.keys(text).length) this.onResult?.({ id: job.id, rev: job.rev, final: job.final, from: row.from, text });
        else this.#again([job]);
      });
    } catch {
      if (!this.closed) this.#again(batch, 700);
    } finally {
      clearTimeout(timer);
    }
  }

  #refused(batch, model, status, json) {
    const message = `${json?.error?.status || ''} ${json?.error?.message || ''}`;
    const kind = classify(message, status);
    if (kind === 'quota') {
      const { wait, daily } = readLimit(json);
      this.previewsFrom = Date.now() + 60_000;
      if (daily) {
        if (model === this.model && !this.#nextModel()) { this.onError?.('quota'); return this.#drop(batch); }
      } else this.holdUntil = Date.now() + Math.min(60_000, Math.max(2000, wait || 5000));
      return this.#requeue(batch);
    }
    if (kind === 'model') {
      if (model === this.model && !this.#nextModel()) { this.onError?.('model'); return this.#drop(batch); }
      return this.#requeue(batch);
    }
    if (kind === 'key' || kind === 'region') { this.onError?.(kind); return this.#drop(batch); }
    this.#again(batch, 700);
  }

  #nextModel() {
    if (this.model >= TEXT_MODELS.length - 1) return false;
    this.model++;
    return true;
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

/** Try a key without using any of its allowance. Resolves to 'ok' or the kind of problem. */
export async function checkKey(key, fetcher = (...a) => globalThis.fetch(...a)) {
  try {
    const r = await fetcher(`${BASE}?pageSize=1`, { headers: { 'x-goog-api-key': key } });
    if (r.ok) return 'ok';
    const json = await r.json().catch(() => ({}));
    return classify(`${json?.error?.status || ''} ${json?.error?.message || ''}`, r.status);
  } catch {
    return 'network';
  }
}
