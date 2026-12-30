// Runs the models away from the page, so that nothing on screen waits for them. Everything it reads is already on the device.
import { InferenceSession, Tensor, env } from './ort/ort.js';
import { SenseVoice, FastConformer, Zipformer, Translation, Pieces, neat, voiced } from './engine.js';
import { Han, toMandarin } from './cantonese.js';
import { STORE, address, listenersFor, choose } from './packs-plan.js';
import { PACKS } from './packs.js';

const ort = { InferenceSession, Tensor };
const CJK = { yue: 'zh' };

async function bytes(pack, name) {
  const parts = PACKS[pack][name];
  const out = new Uint8Array(parts.reduce((n, p) => n + p[2], 0));
  const store = await caches.open(STORE);
  let at = 0;
  for (const [hash, , size] of parts) {
    const kept = await store.match(address(hash));
    if (!kept) throw new Error(`Missing: ${pack}/${name}`);
    out.set(new Uint8Array(await kept.arrayBuffer()), at);
    at += size;
  }
  return out;
}
const text = async (pack, name) => new TextDecoder().decode(await bytes(pack, name));
const about = async (pack) => JSON.parse(await text(pack, 'about.json'));

let starting;
const start = () => (starting ??= (async () => {
  env.wasm.numThreads = 1;
  env.logLevel = 'error';
  env.wasm.wasmBinary = (await bytes('engine', 'ort.wasm')).buffer;
  env.wasm.wasmPaths = { mjs: new URL('./ort/ort-wasm.js', import.meta.url).href };
})());

/** weights: the name inside the model file, and the file it stands for. */
async function open(pack, name, weights = ['weights', name.replace('.onnx', '.weights')]) {
  await start();
  return InferenceSession.create(await bytes(pack, name), {
    executionProviders: ['wasm'], enableCpuMemArena: false, enableMemPattern: false,
    externalData: [{ path: weights[0], data: await bytes(pack, weights[1]) }],
  });
}

const loaded = new Map();
/** Load something once. A failure is not remembered. */
const once = (key, make) => {
  if (!loaded.has(key)) loaded.set(key, make().catch((error) => { loaded.delete(key); throw error; }));
  return loaded.get(key);
};
const han = () => once('han', async () => new Han(await text('han', 'han')));

const LISTENER = {
  sense: async () => new SenseVoice(ort, await open('sense', 'hear.onnx'), await about('sense')),
  nemo: async () => new FastConformer(ort, await open('nemo', 'hear.onnx'), await about('nemo')),
};
const zipformer = async (pack) => new Zipformer(ort, { encoder: await open(pack, 'encoder.onnx'), decoder: await open(pack, 'decoder.onnx'), joiner: await open(pack, 'joiner.onnx') }, await about(pack));
const listener = (pack) => once(pack, () => (LISTENER[pack] || (() => zipformer(pack)))());

const direction = (from, to) => once(`${from}-${to}`, async () => {
  const pack = from === 'en' ? to : from, pair = `${from}-${to}`, one = !!PACKS[pack][`${pair}/emb`];
  const words = async (n) => new Pieces(await text(pack, `${pair}/${n}`));
  const source = await words(PACKS[pack][`${pair}/words`] ? 'words' : 'words-src'), target = PACKS[pack][`${pair}/words`] ? source : await words('words-trg');
  const model = (name, table) => open(pack, `${pair}/${name}.onnx`, [table, `${pair}/${table}`]);
  const encoder = await model('enc', one ? 'emb' : 'emb-src'), decoder = await model('dec', one ? 'emb' : 'emb-trg');
  return new Translation(ort, { encoder, decoder }, { source, target, width: pack === 'id' ? 256 : 384, layers: encoder.outputNames.length / 2 });
});

const jobs = {
  /** Get everything ready that these languages need. */
  async warm({ langs, into = langs }) {
    for (const { pack } of listenersFor(langs)) await listener(pack);
    const need = new Set([...langs, ...into].map((l) => CJK[l] || l).filter((l) => l !== 'en'));
    for (const l of need) { if (langs.some((x) => (CJK[x] || x) === l)) await direction(l, 'en'); if (into.some((x) => (CJK[x] || x) === l)) await direction('en', l); }
  },
  /** Which of these languages was it, and what was said? sure: 1 is as sure as these models get, 0 is a guess. */
  async hear({ samples, langs, also }) {
    if (voiced(samples) < 0.08) return null; // nobody spoke
    const ask = async ({ pack, langs: own }) => (await listener(pack)).hear(samples, own);
    const likely = listenersFor(langs);
    let found = await choose(likely, ask);
    if (!found || found.sure < 0.4) found = await choose(listenersFor(also).filter((a) => !likely.some((b) => a.pack === b.pack && a.langs.every((l) => b.langs.includes(l)))), ask, found);
    if (found?.lang === 'yue') found.text = (await han()).full(found.text);
    if (found) found.text = neat(found.text, found.lang);
    return found;
  },
  async translate({ text: line, from, to }) {
    if ([from, to].every((l) => (CJK[l] || l) === 'zh')) return to === 'yue' ? (await han()).full(line) : toMandarin((await han()).simple(line));
    let now = line;
    if (from === 'yue') now = toMandarin((await han()).simple(now));
    if (from !== 'en') now = await (await direction(CJK[from] || from, 'en')).run(now);
    if (to !== 'en') now = await (await direction('en', CJK[to] || to)).run(now);
    return neat(to === 'yue' ? (await han()).full(now) : now, to);
  },
};

// One thing at a time, in the order asked.
let last = Promise.resolve();
onmessage = ({ data: { id, job, ...what } }) => {
  last = last.then(async () => {
    try { postMessage({ id, ok: await jobs[job](what) }); } catch (error) { postMessage({ id, error: String(error?.message || error) }); }
  });
};
