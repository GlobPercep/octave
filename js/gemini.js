// Questions to Google's Gemini models, over plain HTTPS.
// Any one model can be slow, busy or out of allowance for a while, and on a free key each has an allowance of its own.
// So several share the work: when one dawdles the next is asked as well, and the first good answer wins.

import { classify } from './transcriber.js';

const BASE = 'https://generativelanguage.googleapis.com/v1beta/models';
// In order of preference. The names ending in "latest" keep working when Google retires the numbered ones.
export const FAST = ['gemini-3.1-flash-lite', 'gemini-3.5-flash-lite', 'gemini-flash-lite-latest', 'gemini-3-flash-preview'];
export const CAREFUL = ['gemini-3.1-flash-lite', 'gemini-3-flash-preview', 'gemini-helium', 'gemini-flash-latest', 'gemini-3.5-flash-lite'];
// For the few lines where it matters most. Neon needs a paid key; on a free one Google refuses at once and the others carry on.
export const NEON = 'gemini-4-neon';
export const HARD = [NEON, ...CAREFUL];

const MINUTE = 60_000;
const problem = (kind, message, more) => Object.assign(new Error(message), { kind }, more);

/** What Google says about a limit: how long to wait, whether it is today's allowance, and how many a minute are allowed. */
export function readLimit(json) {
  const details = json?.error?.details || [];
  const broken = details.flatMap((d) => d.violations || []);
  const name = (v) => `${v.quotaId || ''}${v.quotaMetric || ''}`;
  return {
    wait: (parseFloat(details.find((d) => d.retryDelay)?.retryDelay) || 0) * 1000,
    daily: broken.some((v) => /perday/i.test(name(v))),
    perMinute: Number(broken.find((v) => /requestsperminute/i.test(name(v)))?.quotaValue) || 0,
  };
}

/** Free allowances start again at midnight in California. */
export function untilReset(now = Date.now()) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: 'America/Los_Angeles', hour: 'numeric', minute: 'numeric', second: 'numeric', hourCycle: 'h23' }).formatToParts(now).map((x) => [x.type, Number(x.value)]));
  return 86_400_000 - ((p.hour * 60 + p.minute) * 60 + p.second) * 1000 + MINUTE;
}

export class Gemini {
  constructor({ key, fetch = (...a) => globalThis.fetch(...a) }) {
    this.key = key;
    this.fetch = fetch;
    this.models = new Map();
  }

  #state(model) {
    if (!this.models.has(model)) this.models.set(model, { until: 0, slowUntil: 0, sent: [], perMinute: Infinity });
    const s = this.models.get(model);
    const since = Date.now() - MINUTE;
    while (s.sent[0] < since) s.sent.shift();
    return s;
  }

  /** 'yes' once the model has answered on this key, 'no' once Google has said the key does not include it. */
  access(model) { return this.#state(model).access; }

  /** When this model can take another question: a time, or Infinity if it is gone. */
  #ready(model) {
    const s = this.#state(model);
    const full = s.sent.length >= s.perMinute ? s.sent[s.sent.length - s.perMinute] + MINUTE : 0;
    return Math.max(s.until, full);
  }

  /** Models that can answer now, the ones that have been slow lately last. */
  free(list) {
    const now = Date.now();
    return list.filter((m) => this.#ready(m) <= now).sort((a, b) => (this.#state(a).slowUntil > now) - (this.#state(b).slowUntil > now));
  }

  /** How many questions this minute still has room for. */
  room(list) { return this.free(list).reduce((n, m) => n + this.#state(m).perMinute - this.#state(m).sent.length, 0); }

  /** Milliseconds until one of them can answer. */
  wait(list) { return Math.max(0, Math.min(...list.map((m) => this.#ready(m))) - Date.now()); }

  /**
   * Ask, and hand the answer to read(), which throws if it is unusable.
   * hedge: how long to wait before also asking the next model.
   */
  ask(list, body, read, { hedge = 2500, timeout = 14_000 } = {}) {
    return new Promise((resolve, reject) => {
      const tried = new Set();
      const open = new Set();
      let timer, last, over = false;
      const finish = (how, what) => {
        if (over) return;
        over = true;
        clearTimeout(timer);
        for (const a of open) a.abort();
        how(what);
      };
      const next = () => {
        if (over) return;
        const model = this.free(list).find((m) => !tried.has(m));
        if (!model) {
          if (open.size) return;
          const wait = this.wait(list);
          const gone = list.every((m) => this.#state(m).gone);
          return finish(reject, gone ? problem('model', 'None of the models is available') : tried.size && last?.kind !== 'quota' ? last : problem('quota', 'Out of allowance for now', { wait }));
        }
        tried.add(model);
        const abort = new AbortController();
        open.add(abort);
        clearTimeout(timer);
        timer = setTimeout(() => { this.#state(model).slowUntil = Date.now() + 45_000; next(); }, hedge);
        this.#send(model, body, abort, timeout).then(read).then((answer) => { this.#state(model).access = 'yes'; finish(resolve, answer); }, (error) => {
          open.delete(abort);
          if (over) return;
          last = error;
          if (error.kind === 'key' || error.kind === 'region') return finish(reject, error);
          next();
        });
      };
      next();
    });
  }

  async #send(model, body, abort, timeout) {
    const s = this.#state(model);
    s.sent.push(Date.now());
    const timer = setTimeout(() => abort.abort(), timeout);
    try {
      const response = await this.fetch(`${BASE}/${model}:generateContent`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-goog-api-key': this.key },
        body: JSON.stringify(body),
        signal: abort.signal,
      });
      const json = await response.json().catch(() => ({}));
      if (!response.ok) throw this.#refused(s, response.status, json);
      return json;
    } catch (error) {
      throw error.kind ? error : problem('network', error.message || 'No answer');
    } finally {
      clearTimeout(timer);
    }
  }

  #refused(s, status, json) {
    const message = `${json?.error?.status || ''} ${json?.error?.message || ''}`;
    const kind = classify(message, status);
    const now = Date.now();
    if (kind === 'quota') {
      const { wait, daily, perMinute } = readLimit(json);
      if (perMinute) s.perMinute = perMinute;
      if (/limit: 0\b/.test(message)) s.access = 'no';
      s.until = now + (daily ? untilReset(now) : Math.min(MINUTE, Math.max(1500, wait || 15_000)));
    } else if (kind === 'model') { s.gone = true; s.access = 'no'; s.until = Infinity; }
    else if (status >= 500) s.slowUntil = now + 45_000;
    else if (status === 400 && kind !== 'key' && kind !== 'region') s.until = now + 10 * MINUTE; // this model does not take this kind of question
    return problem(kind, message.trim() || `HTTP ${status}`);
  }
}

/** The JSON that a model wrote. */
export function readJson(json) {
  const parts = json?.candidates?.[0]?.content?.parts || [];
  const text = parts.filter((p) => !p.thought).map((p) => p.text || '').join('').trim().replace(/^```\w*\s*|\s*```$/g, '');
  if (!text) throw problem('empty', json?.promptFeedback?.blockReason || json?.candidates?.[0]?.finishReason || 'Empty answer');
  return JSON.parse(text);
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
