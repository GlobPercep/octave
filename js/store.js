// Everything stays on the device: settings in localStorage, conversations in IndexedDB.
const SETTINGS = 'octave.settings';

export const loadSettings = () => {
  let saved = {};
  try { saved = JSON.parse(localStorage.getItem(SETTINGS)) || {}; } catch { /* first run, or storage is off */ }
  return { key: '', targets: null, size: 1, early: true, pair: null, words: [], best: true, aloud: false, flip: true, talks: 0, ...saved };
};
export const saveSettings = (s) => { try { localStorage.setItem(SETTINGS, JSON.stringify(s)); } catch { /* private browsing */ } };

let opening;
const db = () => (opening ??= new Promise((resolve, reject) => {
  const r = indexedDB.open('octave', 1);
  r.onupgradeneeded = () => r.result.createObjectStore('talks', { keyPath: 'id' });
  r.onsuccess = () => resolve(r.result);
  r.onerror = () => { opening = null; reject(r.error); };
}));
const run = async (mode, action) => {
  const store = (await db()).transaction('talks', mode).objectStore('talks');
  return new Promise((resolve, reject) => {
    const r = action(store);
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
};

export const saveTalk = (talk) => run('readwrite', (s) => s.put(talk));
export const getTalk = (id) => run('readonly', (s) => s.get(id));
export const deleteTalk = (id) => run('readwrite', (s) => s.delete(id));
export const listTalks = async () => (await run('readonly', (s) => s.getAll())).sort((a, b) => b.at - a.at);
