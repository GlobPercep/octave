// Languages kept on the device: downloading and removing them, and asking the engine to hear or translate.
import { STORE, HOST, address, packsFor, partsOf } from './packs-plan.js';

const LOADING = 'octave.loading';
const wait = (ms) => new Promise((go) => setTimeout(go, ms));
const sha256 = async (data) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', data))].map((b) => b.toString(16).padStart(2, '0')).join('');

export const possible = () => typeof WebAssembly === 'object' && 'caches' in window && 'DecompressionStream' in window && !!window.Worker && !!crypto.subtle;

/** Which parts are already here. */
async function present() {
  const store = await caches.open(STORE);
  return new Set((await store.keys()).map((r) => new URL(r.url).pathname.split('/').pop()));
}
export const complete = async (langs) => { const have = await present(); return !!langs.length && partsOf(packsFor(langs)).every((p) => have.has(p[0])); };

/** For these languages: bytes still to download, and bytes used in the end. */
export async function sizeOf(langs) {
  const have = await present(), parts = partsOf(packsFor(langs));
  const add = (list, i) => list.reduce((n, p) => n + p[i], 0);
  return { get: add(parts.filter((p) => !have.has(p[0])), 1), all: add(parts, 1), keep: add(parts, 2), room: add(parts.filter((p) => !have.has(p[0])), 2) };
}

/** Throw away what these languages do not need. */
export async function tidy(langs) {
  const store = await caches.open(STORE), need = new Set(partsOf(packsFor(langs)).map((p) => p[0]));
  for (const hash of await present()) if (!need.has(hash)) await store.delete(address(hash));
}

async function fetchPart([hash, size, kept], store, signal, onBytes) {
  for (let turn = 0; ; turn++) {
    let got = 0;
    try {
      const r = await fetch(HOST + hash, { signal, cache: 'no-store', credentials: 'omit', referrerPolicy: 'no-referrer' });
      if (!r.ok) throw Object.assign(new Error(`HTTP ${r.status}`), { kind: r.status === 429 ? 'busy' : 'network' });
      const small = new Uint8Array(size), reader = r.body.getReader();
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        if (got + value.length > size) throw Object.assign(new Error('Longer than it should be'), { kind: 'wrong' });
        small.set(value, got);
        got += value.length;
        onBytes(value.length);
      }
      // Nothing is kept unless it is exactly what this version of Octave expects.
      if (got !== size || (await sha256(small)) !== hash) throw Object.assign(new Error('Not the expected file'), { kind: 'wrong' });
      const data = await new Response(new Blob([small]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
      if (data.byteLength !== kept) throw Object.assign(new Error('Not the expected size'), { kind: 'wrong' });
      await store.put(address(hash), new Response(data, { headers: { 'content-type': 'application/octet-stream' } }));
      return;
    } catch (error) {
      onBytes(-got);
      if (signal.aborted || error.name === 'QuotaExceededError') throw error;
      if (turn >= 4) throw error;
      await wait(error.kind === 'busy' ? 15_000 * (turn + 1) : 1500 * 2 ** turn);
      if (signal.aborted) throw error;
    }
  }
}

/** Bring these languages onto the device. Stops and carries on where it was. */
export async function download(langs, { signal, onProgress }) {
  const have = await present(), store = await caches.open(STORE);
  const all = partsOf(packsFor(langs)), left = all.filter((p) => !have.has(p[0]));
  const total = all.reduce((n, p) => n + p[1], 0);
  let done = total - left.reduce((n, p) => n + p[1], 0);
  const room = await navigator.storage?.estimate?.().catch(() => null);
  if (room?.quota && room.quota - room.usage < left.reduce((n, p) => n + p[2], 0) * 1.05) throw Object.assign(new Error('No room'), { name: 'QuotaExceededError' });
  onProgress(done, total);
  // One failure stops the others too.
  const stop = new AbortController();
  signal.addEventListener('abort', () => stop.abort(), { once: true });
  const next = async () => { for (let p = left.shift(); p; p = left.shift()) await fetchPart(p, store, stop.signal, (n) => { done += n; onProgress(done, total); }); };
  try { await Promise.all([next(), next()]); } catch (error) { stop.abort(); throw error; }
}

/** The engine, in its own worker. */
export class Local {
  constructor() { this.asked = new Map(); this.n = 0; this.busy = 0; }

  #ask(job, what, transfer = []) {
    if (!this.worker) {
      this.worker = new Worker(new URL('./engine-worker.js', import.meta.url), { type: 'module' });
      this.worker.onmessage = ({ data }) => { const a = this.asked.get(data.id); this.asked.delete(data.id); this.busy--; if (data.error) a?.no(new Error(data.error)); else a?.ok(data.ok); };
      this.worker.onerror = (e) => { e.preventDefault?.(); this.close(new Error(e.message || 'The engine did not start')); };
    }
    this.busy++;
    return new Promise((ok, no) => { const id = ++this.n; this.asked.set(id, { ok, no }); this.worker.postMessage({ id, job, ...what }, transfer); });
  }

  /** Load what these languages need. If the device closes the app for using too much memory, the mark stays behind. */
  async warm(langs, into) {
    const mark = (on) => { try { on ? localStorage.setItem(LOADING, '1') : localStorage.removeItem(LOADING); } catch { /* private browsing */ } };
    const leaving = () => mark(false);
    mark(true);
    addEventListener('pagehide', leaving);
    try { await this.#ask('warm', { langs, into }); } finally { mark(false); removeEventListener('pagehide', leaving); }
  }
  /** langs: the likely ones. also: all it could be, for when none of those fits. */
  hear(samples, langs, also = langs) { return this.#ask('hear', { samples, langs, also }); }
  translate(text, from, to) { return this.#ask('translate', { text, from, to }); }

  close(error = new Error('Closed')) {
    this.worker?.terminate();
    this.worker = null;
    this.busy = 0;
    for (const { no } of this.asked.values()) no(error);
    this.asked.clear();
  }
}

/** Did the app vanish the last time it loaded the engine? Asking clears it. */
export function vanished() {
  try { const was = !!localStorage.getItem(LOADING); localStorage.removeItem(LOADING); return was; } catch { return false; }
}
