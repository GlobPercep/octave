// What has to be on the device for which languages, and who listens to what.
import { PACKS } from './packs.js';

export const STORE = 'offline-1';
export const HOST = 'https://raw.githubusercontent.com/GlobPercep/octave/offline/';
/** Where a part is kept. Not a real address: only the name it has in the device's store. */
export const address = (hash) => `/offline/${hash}`;

const HEARS = { sense: ['zh', 'yue', 'ja', 'ko', 'en'], nemo: ['en', 'fr', 'es'], 'hear-th': ['th'], 'hear-id': ['id'] };
// How sure a listener is when it hears its own language badly, measured on recordings. Beyond this it is most likely another one.
const LIMIT = { sense: 0.4, nemo: 0.4, 'hear-th': 0.25, 'hear-id': 0.28 };

/** Who listens, for these languages: [{ pack, langs }]. English goes to whoever is needed anyway. */
export function listenersFor(langs) {
  const out = [];
  for (const [pack, own] of Object.entries(HEARS)) {
    const mine = own.filter((l) => langs.includes(l));
    if (mine.some((l) => l !== 'en')) out.push({ pack, langs: mine });
  }
  if (langs.includes('en') && !out.some((o) => o.langs.includes('en'))) out.unshift({ pack: 'nemo', langs: ['en'] });
  // With both at hand, the one for European languages takes the English: it makes fewer mistakes.
  const both = out.filter((o) => o.langs.includes('en'));
  if (both.length > 1) both[0].langs = both[0].langs.filter((l) => l !== 'en');
  return out;
}

/** Let everyone listen until one is sure. */
export async function choose(listeners, hear, best = null) {
  for (const who of listeners) {
    const heard = await hear(who);
    if (!heard.text) continue;
    const doubt = -heard.score / LIMIT[who.pack];
    if (!best || doubt < best.doubt) best = { ...heard, doubt };
    if (doubt < 0.45) break;
  }
  return best && { text: best.text, lang: best.lang, doubt: best.doubt, sure: Math.max(0, Math.min(1, 1.5 - best.doubt)) };
}

/** Everything these languages need. */
export function packsFor(langs) {
  if (!langs.length) return [];
  const words = new Set(langs.map((l) => (l === 'yue' ? 'zh' : l)).filter((l) => l !== 'en'));
  return ['engine', ...listenersFor(langs).map((l) => l.pack), ...words, ...(langs.includes('yue') ? ['han'] : [])];
}
export const partsOf = (packs) => { const all = new Map(); for (const p of packs) for (const parts of Object.values(PACKS[p])) for (const part of parts) all.set(part[0], part); return [...all.values()]; };
