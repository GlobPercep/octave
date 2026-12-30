// Everything stays on the device: settings in localStorage, conversations in IndexedDB.
const SETTINGS = 'octave.settings';

export const loadSettings = () => {
  let saved = {};
  try { saved = JSON.parse(localStorage.getItem(SETTINGS)) || {}; } catch { /* first run, or storage is off */ }
  return { key: '', targets: null, size: 1, early: true, pair: null, phrase: null, words: [], best: true, aloud: false, flip: true, talks: 0, offline: [], wanted: null, heavy: 0, ...saved };
};
export const saveSettings = (s) => { try { localStorage.setItem(SETTINGS, JSON.stringify(s)); } catch { /* private browsing */ } };

let opening;
const db = () => (opening ??= new Promise((resolve, reject) => {
  const r = indexedDB.open('octave', 2);
  r.onupgradeneeded = () => {
    const has = r.result.objectStoreNames;
    if (!has.contains('talks')) r.result.createObjectStore('talks', { keyPath: 'id' });
    if (!has.contains('clips')) r.result.createObjectStore('clips');
  };
  r.onsuccess = () => { r.result.onversionchange = () => { r.result.close(); opening = null; }; resolve(r.result); };
  r.onerror = () => { opening = null; reject(r.error); };
}));
const run = async (mode, action, name = 'talks') => {
  const store = (await db()).transaction(name, mode).objectStore(name);
  return new Promise((resolve, reject) => {
    const r = action(store);
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
};

export const saveTalk = (talk) => run('readwrite', (s) => s.put(talk));
export const getTalk = (id) => run('readonly', (s) => s.get(id));
const clipsOf = (id) => IDBKeyRange.bound(`${id}/`, `${id}/\uffff`);
export const deleteTalk = async (id) => { await run('readwrite', (s) => s.delete(clipsOf(id)), 'clips'); return run('readwrite', (s) => s.delete(id)); };
export const listTalks = async () => (await run('readonly', (s) => s.getAll())).sort((a, b) => b.at - a.at);

// Sound that is waiting to be written out, 16 kHz samples. Keys look like '<conversation>/<number>'.
export const saveClip = (key, samples) => run('readwrite', (s) => s.put(samples, key), 'clips');
export const getClip = (key) => run('readonly', (s) => s.get(key), 'clips');
export const deleteClip = (key) => run('readwrite', (s) => s.delete(key), 'clips');
