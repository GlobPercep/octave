import { LANGUAGES, BY_ID, detect, guessLanguage, joinText, otherName } from './languages.js';
import { Mic, loudness } from './mic.js';
import { Transcriber } from './transcriber.js';
import { Gemini, NEON, checkKey } from './gemini.js';
import { Translator, Reviewer } from './translator.js';
import { correct, numberTrouble, wrongLanguage } from './checks.js';
import { recap } from './recap.js';
import { PickerStrings, OctaveWave } from './strings.js';
import { DemoTranscriber } from './demo.js';
import { Keeper, hear } from './clips.js';
import { PHRASES, findPhrases, knownPhrase } from './phrases.js';
import { Local, possible, complete, sizeOf, download, tidy, vanished } from './offline.js';
import { loadSettings, saveSettings, saveTalk, getTalk, deleteTalk, listTalks, saveClip, getClip, deleteClip } from './store.js';

const VERSION = '2.2';

const $ = (s, root = document) => root.querySelector(s);
const $$ = (s, root = document) => [...root.querySelectorAll(s)];
const icon = (name) => `<svg viewBox="0 0 24 24" aria-hidden="true"><use href="#i-${name}"/></svg>`;
const make = (tag, cls, html = '') => { const e = document.createElement(tag); if (cls) e.className = cls; e.innerHTML = html; return e; };
const clock = (t) => new Date(t).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
// Beside each line there is only room for the hour and minute.
const shortClock = (t) => new Intl.DateTimeFormat([], { hour: 'numeric', minute: '2-digit' }).formatToParts(t).filter((p) => p.type !== 'dayPeriod').map((p) => p.value).join('').trim();
const tint = (el, id) => { const l = BY_ID[id]; el.style.setProperty('--hue', l?.hue || '#c6cfde'); el.style.setProperty('--ink-hue', l?.ink || '#4a5469'); };

const views = { home: $('#home'), live: $('#live'), face: $('#face') };
const settings = loadSettings();
const isApple = /iP(hone|ad|od)/.test(navigator.userAgent) || (/Mac/.test(navigator.platform) && navigator.maxTouchPoints > 1);
const isInstalled = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;

const own = (navigator.languages || []).map((c) => detect(c, '').lang).find((l) => BY_ID[l]);
if (!Array.isArray(settings.targets)) {
  const mine = own || 'en';
  settings.targets = mine === 'en' ? ['en', 'zh'] : [mine, 'en'];
}
settings.targets = LANGUAGES.map((l) => l.id).filter((id) => settings.targets.includes(id));
const save = () => saveSettings(settings);

/* ---------- small things ---------- */

function show(name) {
  for (const [k, el] of Object.entries(views)) el.hidden = k !== name;
  name === 'home' ? pickerStrings.play() : pickerStrings.rest();
  name === 'live' ? wave.play() : wave.rest();
  name === 'face' ? seam.play() : seam.rest();
}

let toastTimer;
function toast(text, ms = 4200) {
  const el = $('#toast');
  // A sheet covers everything else on the page, so the message has to go inside it.
  ($('dialog[open]') || document.body).append(el);
  el.hidden = true;
  el.textContent = text;
  void el.offsetWidth;
  el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.hidden = true; document.body.append(el); }, ms);
}

for (const d of $$('dialog')) {
  d.addEventListener('click', (e) => { if (e.target === d) d.close(); });
  d.addEventListener('close', () => renew());
}
const until = async (test, ms) => { const end = Date.now() + ms; while (!test() && Date.now() < end) await new Promise((go) => setTimeout(go, 150)); };

$('.mark').innerHTML = LANGUAGES.map((l, i) => {
  const place = i / ((LANGUAGES.length - 1) / 2) - 1;
  let d = '';
  for (let s = 0; s <= 32; s++) d += `${s ? 'L' : 'M'}${(1.5 + (61 * s) / 32).toFixed(1)} ${(14 + Math.sin((Math.PI * 2 * s) / 32) * place * 12.5).toFixed(2)}`;
  return `<path d="${d}" stroke="${l.hue}"/>`;
}).join('');

/* ---------- choosing languages ---------- */

const rows = $('.rows');
rows.innerHTML = LANGUAGES.map((l) => `<button class="pick" data-id="${l.id}" style="--hue:${l.hue}">
  <span class="names"><b lang="${l.tag}">${l.name}</b>${l.name === l.english ? '' : `<small>${l.english}</small>`}</span><span class="peg">${icon('check')}</span></button>`).join('');
$('.bloom').innerHTML = LANGUAGES.map((l) => `<i style="background:${l.hue}" data-id="${l.id}"></i>`).join('');
$('#langs .chips').innerHTML = LANGUAGES.map((l) => `<button class="chip" data-id="${l.id}" style="--hue:${l.hue}"><span lang="${l.tag}">${l.name}</span>${l.name === l.english ? '' : `<small>${l.english}</small>`}</button>`).join('');

const pickerStrings = new PickerStrings($('.picker canvas'), $$('.pick'));
const wave = new OctaveWave($('#wave'));
const seam = new OctaveWave($('.seam canvas'));
document.fonts?.ready.then(() => pickerStrings.measure());

let noNet = navigator.onLine === false;
let spent = false; // Google's allowance is used up
let broken = false; // the engine does not run here
/** Languages that work on this device, without anyone's help. */
const ready = () => (settings.heavy < 2 && !broken ? settings.offline : []);
/** Without Google, for whatever reason. */
const alone = () => noNet || spent || !settings.key;

function drawTargets() {
  const on = new Set(settings.targets);
  for (const b of $$('.pick, #langs .chip')) b.setAttribute('aria-pressed', on.has(b.dataset.id));
  for (const b of $$('.bloom i')) b.classList.toggle('on', on.has(b.dataset.id));
  for (const f of [pickerStrings, wave, seam]) f.on = on;
  $('#start').disabled = !on.size;
  $('#start span').textContent = !on.size ? 'Choose a language' : noNet && !ready().length ? 'Record for later' : 'Start listening';
  $('#startFace').disabled = !on.size;
  $('#demo').hidden = settings.talks > 0; // it stays in Settings
  for (const b of $$('.pick')) b.classList.toggle('away', noNet && ready().length > 0 && !ready().includes(b.dataset.id));
  $('#openLangs').innerHTML = settings.targets.slice(0, 4).map((id) => `<i style="--hue:${BY_ID[id].hue}"></i>`).join('') + icon('plus');
  $('#openLangs').setAttribute('aria-label', `Translating into ${settings.targets.map((id) => BY_ID[id].english).join(', ')}. Change`);
}

function setTargets(ids) {
  settings.targets = LANGUAGES.map((l) => l.id).filter((id) => ids.includes(id));
  save();
  drawTargets();
}

rows.addEventListener('click', (e) => {
  const b = e.target.closest('.pick');
  if (!b) return;
  const { id } = b.dataset;
  setTargets(settings.targets.includes(id) ? settings.targets.filter((t) => t !== id) : [...settings.targets, id]);
  pickerStrings.pluck(LANGUAGES.findIndex((l) => l.id === id));
});

$('#langs .chips').addEventListener('click', (e) => {
  const id = e.target.closest('.chip')?.dataset.id;
  if (!id) return;
  const has = settings.targets.includes(id);
  if (has && settings.targets.length === 1) return toast('Keep at least one language on.');
  setTargets(has ? settings.targets.filter((t) => t !== id) : [...settings.targets, id]);
  if (!talk) return;
  talk.targets = settings.targets;
  talk.entries.forEach(draw);
  // Fill the new language in for what was already said, most recent first.
  if (!has) talk.entries.slice(-40).reverse().forEach(request);
});
$('#openLangs').addEventListener('click', () => $('#langs').showModal());

/* ---------- one conversation ---------- */

let talk = null; // { id, at, targets, entries, demo }
let mic = null;
let ear = null; // whoever turns sound into text: the real recogniser or the demo
let gemini = null;
let translator = null;
let reviewer = null;
let phase = 'idle'; // connecting | live | reconnecting | paused | ended
const byUid = new Map();

const wordsOf = (e) => joinText(e.done, e.live);
const ENDED = /[.!?。！？…]["'”’」』）)]*$/;

function newTalk(demo = false) {
  talk = { id: Date.now(), at: Date.now(), targets: settings.targets, entries: [], demo, recap: null };
  byUid.clear();
  spoken.length = 0;
  $('#talk').replaceChildren();
  $('#recap').replaceChildren();
  following = true;
}

// wrote: the line before a misheard word was put right. odd: it may be misheard. caution: the numbers do not match. checked: read twice.
// clip: the line is still sound, waiting for a connection. here: it was written down on this device, and before is what came before that.
const newEntry = (e) => ({ clip: null, here: false, before: '', gone: false, lang: null, sure: false, done: '', live: '', heard: 0, rev: 0, finalRev: 0, shown: 0, t: {}, lost: false, draftAt: 0, draftOf: 0, wrote: '', fix: '', odd: false, caution: false, checked: false, ...e });

function entryFor(uid, text, code) {
  const known = byUid.get(uid);
  if (known) return known;
  const { lang, sure } = detect(code, text);
  const last = talk.entries.at(-1);
  // The recogniser cuts at short breaths. Carry on the same line if the sentence was not finished.
  // Thai has no full stop to go by, so there only a short piece is taken to be unfinished.
  const most = lang === 'th' ? 30 : 220;
  const carriesOn = last && !last.live && Date.now() - last.heard < 1600 && last.done.length < most && !ENDED.test(last.done) && last.lang === lang;
  const entry = carriesOn ? last : newEntry({ id: talk.entries.length, at: Date.now(), lang, sure });
  if (!carriesOn) talk.entries.push(entry);
  byUid.set(uid, entry);
  return entry;
}

function onInterim(uid, text, code) {
  if (!talk) return;
  const e = entryFor(uid, text, code);
  e.live = text;
  if (!e.done) Object.assign(e, detect(code, text));
  draw(e);
  drawFace();
  draft(e);
}

function onFinal(uid, text, code, ready) {
  if (!talk) return;
  const e = entryFor(uid, text, code);
  const found = detect(code, text);
  if (!e.done || found.sure) { e.lang = found.lang; e.sure = found.sure; }
  e.done = joinText(e.done, text);
  e.live = '';
  e.heard = Date.now();
  e.finalRev = ++e.rev;
  e.lost = e.checked = e.odd = e.caution = false;
  byUid.delete(uid);
  if (ready) setTimeout(() => { e.t = Object.fromEntries(Object.entries(ready).map(([k, v]) => [k, { text: v, rev: e.finalRev }])); draw(e); drawFace(); }, 420);
  else request(e);
  draw(e);
  drawFace();
  keep();
}

const context = (e, lines = 6) => talk.entries.slice(Math.max(0, e.id - lines), e.id).filter((x) => x.done || x.live).map((x) => `${BY_ID[x.lang]?.english || 'Someone'}: ${wordsOf(x)}`);
const missing = (e) => talk.targets.filter((id) => !(e.sure && id === e.lang) && e.t[id]?.rev !== e.finalRev);

/** Translate a finished line into every chosen language it does not have yet. */
function request(e) {
  if (!e.done || e.live || (e.clip && !e.here)) return;
  if ((e.here || alone()) && ready().length) return translateHere(e);
  if (!translator || e.clip) return;
  const targets = missing(e);
  if (targets.length) translator.submit({ id: e.id, rev: e.finalRev, text: e.done, from: e.sure ? e.lang : null, targets, context: context(e), final: true });
}

/** Translate a line that is still being spoken, now and then. */
function draft(e) {
  if (!settings.early || !translator?.roomForPreview || Date.now() - e.draftAt < 1500) return;
  const text = wordsOf(e);
  const enough = /[\u3040-\u9fff\uac00-\ud7af]/.test(text) ? 5 : 14;
  if (Math.abs(text.length - e.draftOf) < enough) return;
  const targets = settings.targets.filter((id) => !(e.sure && id === e.lang));
  if (!targets.length) return;
  e.draftAt = Date.now();
  e.draftOf = text.length;
  translator.submit({ id: e.id, rev: ++e.rev, text, from: e.sure ? e.lang : null, targets, context: context(e), final: false });
}

/** Face to face, whoever speaks a third language gets the other side, unless the languages were chosen by hand. */
function followSpeaker(e) {
  if (views.face.hidden || talk.pairChosen || talk.demo || !BY_ID[e.lang] || settings.pair.includes(e.lang)) return;
  if (e.done.length < (/[\u0e00-\u0e7f\u3040-\u9fff\uac00-\ud7af]/.test(e.done) ? 4 : 12)) return;
  setPair([e.lang, settings.pair[1]]);
}

function onResult(owner, { id, rev, final, from, misheard, meant, sense, text }) {
  if (talk !== owner) return;
  const e = talk.entries[id];
  if (!e || (final ? rev !== e.finalRev : rev < e.finalRev || rev < e.shown)) return;
  e.shown = rev;
  // The recogniser can put the wrong language on a short line. Two others agreeing outweigh it.
  const relabelled = final && BY_ID[from] && from !== e.lang && (!e.sure || guessLanguage(e.done) === from);
  if (relabelled || (!e.sure && BY_ID[from])) e.lang = from;
  if (final) {
    e.sure = true;
    putRight(e, misheard, meant);
    if (sense && sense !== 'clear') e.odd = true;
  }
  for (const [lang, value] of Object.entries(text)) e.t[lang] = { text: value, rev, early: !final };
  draw(e);
  if (final) followSpeaker(e);
  drawFace();
  if (!final) return;
  keep();
  if (missing(e).length) { if (relabelled) request(e); return; }
  readAgain(e);
  aloud(e);
}

/** One misheard word. Anything bigger than that is not trusted, and the line is marked instead. */
function putRight(e, misheard, meant) {
  if (!misheard?.trim() || !meant?.trim() || misheard.trim() === meant.trim()) return false;
  const line = correct(e.done, misheard, meant);
  if (!line) { e.odd = true; return false; }
  e.wrote ||= e.done;
  e.fix = misheard.trim();
  e.done = line;
  e.odd = false;
  return true;
}

const finals = (e) => Object.fromEntries(Object.entries(e.t).filter(([id, v]) => v.rev === e.finalRev && id !== e.lang).map(([id, v]) => [id, v.text]));
const trouble = (e) => Object.values(finals(e)).map((v) => numberTrouble(e.done, v)).find(Boolean) || '';

/** Hand a translated line to the second reader. */
function readAgain(e) {
  if (e.live || !reviewer) return;
  const numbers = trouble(e);
  reviewer.add({ id: e.id, rev: e.finalRev, from: e.lang, text: e.done, t: finals(e), why: numbers ? `the numbers do not match: ${numbers}` : e.odd ? 'a word may be misheard' : '' });
}

function onRead(owner, line, row) {
  if (talk !== owner) return;
  const e = talk.entries[line.id];
  if (!e || e.finalRev !== line.rev) return;
  e.checked = true;
  const wrongWord = row?.misheard?.trim() && row.meant?.trim() && row.misheard.trim() !== row.meant.trim();
  if (row && (putRight(e, row.misheard, row.meant) || !wrongWord)) {
    for (const lang of Object.keys(finals(e))) {
      const value = String(row[lang] ?? '').trim();
      if (value && value !== e.t[lang].text && !wrongLanguage(lang, value)) e.t[lang] = { text: value, rev: e.finalRev, changed: true };
    }
  }
  e.caution = !!trouble(e);
  draw(e);
  drawFace();
  keep();
}

function startEngine() {
  translator?.close();
  reviewer?.close();
  const owner = talk;
  const words = () => settings.words;
  gemini = new Gemini({ key: settings.key });
  translator = new Translator({
    gemini, words,
    onResult: (result) => onResult(owner, result),
    onFail: (id, rev) => { const e = talk === owner && talk.entries[id]; if (e && rev === e.finalRev) { if (alone() && ready().length) return request(e); e.lost = true; draw(e); } },
    onError: (kind) => { if (talk === owner) problem(kind); },
  });
  reviewer = new Reviewer({
    gemini, words, best: () => settings.best,
    context: (line) => context(owner.entries[line.id], 8),
    onRead: (line, row) => { onRead(owner, line, row); rememberNeon(); },
  });
}
const rememberNeon = () => { const now = gemini?.access(NEON); if (now && now !== settings.neon) { settings.neon = now; save(); } };

/** Lines that failed while there was no connection. */
function retryLost() {
  if (!talk || !translator) return;
  translator.nudge();
  for (const e of talk.entries) if (e.lost) { e.lost = false; draw(e); request(e); }
}

/* ---------- drawing the conversation ---------- */

let following = true;
const scroll = $('#scroll');
scroll.addEventListener('scroll', () => {
  following = scroll.scrollHeight - scroll.scrollTop - scroll.clientHeight < 90;
  $('#latest').hidden = following || phase === 'ended';
}, { passive: true });
$('#latest').addEventListener('click', () => { following = true; scroll.scrollTo({ top: scroll.scrollHeight, behavior: 'smooth' }); });

function tappable(el, act, title) {
  el.tabIndex = 0;
  el.setAttribute('role', 'button');
  el.title = title;
  el.addEventListener('click', () => { if (!String(getSelection())) act(); });
  el.addEventListener('keydown', (ev) => { if (ev.target === el && (ev.key === 'Enter' || ev.key === ' ')) { ev.preventDefault(); act(); } });
}

function draw(e) {
  if (!e.el) {
    e.el = make('article', 'turn', `<div class="lineup said"><span class="badge"></span><p class="text"><span></span><span class="live"></span></p><span class="meta"><time title="${clock(e.at)}">${shortClock(e.at)}</time><i class="tick" title="Read twice" hidden>${icon('check')}</i></span><p class="remark" hidden></p></div><div class="outs"></div>`);
    e.outs = {};
    tappable($('.said .text', e.el), () => { if (e.clip && !e.here) playClip(e); else if (e.done && !e.live && !talk.demo) openFix(e); }, 'Fix the words');
    $('#talk').append(e.el);
  }
  const said = $('.said', e.el);
  const lang = BY_ID[e.lang];
  tint(said, e.lang);
  const sound = e.clip && !e.done && !e.live;
  $('.badge', said).textContent = sound ? '●' : lang?.badge || (e.lang ? e.lang.slice(0, 3).toUpperCase() : '···');
  $('.badge', said).title = lang?.english || (e.lang ? otherName(e.lang) : 'Unknown language');
  const text = $('.text', said);
  text.lang = lang?.tag || e.lang || '';
  text.classList.toggle('kept', !!sound);
  text.children[0].textContent = e.done || (!sound ? '' : e.busy ? 'Writing it down…' : e.clip.secs ? `${e.clip.secs} s of sound kept` : ready().length ? 'Listening…' : 'Keeping the sound…');
  text.children[1].textContent = e.live ? joinText(e.done, e.live).slice(e.done.length) : '';

  $('.tick', said).hidden = !e.checked || e.odd || e.caution;
  const note = $('.remark', said);
  note.textContent = e.live ? '' : e.odd && (e.checked || e.here || !reviewer) ? 'This may be misheard. Tap the words to fix them.' : e.caution ? 'Check the numbers in this line.' : e.fix ? `Corrected from “${e.fix}”` : '';
  note.hidden = !note.textContent;
  note.classList.toggle('warn', e.odd || e.caution);

  const wanted = talk.targets.filter((id) => id !== e.lang);
  e.el.classList.toggle('plain', !wanted.length);
  for (const id of Object.keys(e.outs)) if (!wanted.includes(id)) { e.outs[id].remove(); delete e.outs[id]; }
  wanted.forEach((id, i) => {
    let line = e.outs[id];
    if (!line) {
      line = e.outs[id] = make('div', 'lineup into', `<span class="badge" title="${BY_ID[id].english}">${BY_ID[id].badge}</span><p class="text" lang="${BY_ID[id].tag}"></p><button class="say" aria-label="Hear it in ${BY_ID[id].english}">${icon('say')}</button>`);
      tint(line, id);
      $('.say', line).addEventListener('click', (ev) => say(ev.currentTarget, e.t[id]?.text, id));
      tappable($('.text', line), () => { if (e.t[id] && line.dataset.state === 'text') openBig(e.t[id].text, id); }, 'Show full screen');
    }
    const box = $('.outs', e.el);
    if (box.children[i] !== line) box.insertBefore(line, box.children[i] || null);
    const got = e.t[id];
    const body = $('.text', line);
    const never = e.here && !(ready().includes(id) && ready().includes(e.lang)); // not a language this device has
    const state = got ? 'text' : e.lost ? 'lost' : never || (phase === 'ended' && !translator && !e.here) ? 'none' : 'wait';
    line.hidden = state === 'none' || (state === 'wait' && !e.done);
    line.classList.toggle('early', !!got && (got.early || got.rev !== e.finalRev || !!e.live));
    line.classList.toggle('wait', state === 'wait');
    line.classList.toggle('lost', state === 'lost');
    if (state === 'text') {
      if (body.textContent !== got.text || body.children.length) body.textContent = got.text;
      if (got.changed) { got.changed = false; line.classList.remove('changed'); void line.offsetWidth; line.classList.add('changed'); }
    }
    else if (line.dataset.state !== state) {
      if (state === 'wait') body.innerHTML = '<i></i><i></i><i></i>';
      if (state === 'lost') {
        body.innerHTML = 'Not translated. <button>Try again</button>';
        $('button', body).addEventListener('click', (ev) => { ev.stopPropagation(); e.lost = false; if (!translator && settings.key) startEngine(); draw(e); request(e); });
      }
    }
    line.dataset.state = state;
  });
  $('#hush').textContent = '';
  if (e === talk.entries.at(-1)) wave.voice = seam.voice = e.live ? e.lang : null;
  if (following && !views.live.hidden) scroll.scrollTop = scroll.scrollHeight;
}

/* ---------- reading aloud ---------- */

let speaking = null;
const norm = (c) => c.replace(/_/g, '-').toLowerCase();
function voiceFor(id) {
  const all = speechSynthesis.getVoices();
  for (const want of BY_ID[id].voices) {
    const hits = all.filter((v) => norm(v.lang).startsWith(want.toLowerCase()));
    if (hits.length) return hits.find((v) => v.localService && v.default) || hits.find((v) => v.localService) || hits[0];
  }
  return all.length ? null : undefined;
}
function hush() {
  if (!speaking) return;
  speaking.classList.remove('on');
  speaking = null;
  speechSynthesis.cancel();
  if (mic) mic.muted = false;
}
function say(button, text, id, { rate = 1, quietly = false } = {}) {
  if (!('speechSynthesis' in window)) return quietly || toast('This device can’t read aloud.');
  const again = speaking === button;
  hush();
  if ((again && !quietly) || !text) return;
  const voice = voiceFor(id);
  if (noNet && voice && !voice.localService) return toast(`The ${BY_ID[id].english} voice on this device needs internet.`);
  if (voice === null) return toast(`This device has no ${BY_ID[id].english} voice. You can add one in its accessibility settings, under spoken content.`, 6000);
  const u = new SpeechSynthesisUtterance(text);
  u.lang = voice?.lang || BY_ID[id].voices[0];
  u.rate = rate;
  if (voice) u.voice = voice;
  speaking = button;
  button.classList.add('on');
  if (mic) mic.muted = true; // so that Octave does not write down its own voice
  u.onend = u.onerror = () => { if (speaking === button) hush(); };
  speechSynthesis.speak(u);
  // iOS does not always say when it has finished, and the microphone must not stay off.
  let quiet = 0;
  const watch = setInterval(() => {
    if (speaking !== button) return clearInterval(watch);
    quiet = speechSynthesis.speaking || speechSynthesis.pending ? 0 : quiet + 1;
    if (quiet > 3) hush();
  }, 400);
}
if ('speechSynthesis' in window) speechSynthesis.getVoices(); // starts loading them

// Face to face, each translation can be read out by itself, once nobody is talking.
const spoken = [];
function aloud(e) {
  if (!settings.aloud || views.face.hidden || !settings.pair?.includes(e.lang)) return;
  const id = settings.pair.find((x) => x !== e.lang);
  if (e.t[id]) { spoken.push({ e, id, at: Date.now() }); sayNext(); }
}
let sayTimer;
function sayNext() {
  clearTimeout(sayTimer);
  while (spoken.length && Date.now() - spoken[0].at > 15_000) spoken.shift();
  if (!spoken.length || views.face.hidden || !settings.aloud) { spoken.length = 0; return; }
  const last = talk?.entries.at(-1);
  if (speaking || last?.live || Date.now() - (last?.heard || 0) < 500) { sayTimer = setTimeout(sayNext, 250); return; }
  const { e, id } = spoken.shift();
  say($('#aloud'), e.t[id]?.text, id, { quietly: true });
  sayTimer = setTimeout(sayNext, 400);
}
function drawAloud() {
  const b = $('#aloud');
  b.setAttribute('aria-pressed', settings.aloud);
  b.innerHTML = icon(settings.aloud ? 'say' : 'mute');
}
$('#aloud').addEventListener('click', () => {
  settings.aloud = !settings.aloud;
  save();
  drawAloud();
  if (!settings.aloud) { spoken.length = 0; hush(); return toast('Translations are no longer read aloud.', 2500); }
  // iOS only lets an app speak by itself after it has spoken from a tap.
  if ('speechSynthesis' in window) { const u = new SpeechSynthesisUtterance(' '); u.volume = 0; speechSynthesis.speak(u); }
  toast('Each translation is now read aloud.', 2500);
});

/* ---------- one line: full screen, or fixing the words ---------- */

let big = null;
function openBig(text, id) {
  big = { text, id };
  const p = $('#big p');
  p.textContent = text;
  p.lang = BY_ID[id].tag;
  tint($('#big'), id);
  $('#big').showModal();
  let size = Math.min(120, innerWidth / 5);
  do p.style.fontSize = `${size}px`; while ((p.scrollHeight > p.clientHeight + 1 || p.scrollWidth > p.clientWidth + 1) && (size *= 0.93) > 18);
}
$('#big .hear').addEventListener('click', (e) => say(e.currentTarget, big.text, big.id));
$('#big .slow').addEventListener('click', (e) => say(e.currentTarget, big.text, big.id, { rate: 0.6 }));
$('#big .turn-round').addEventListener('click', () => $('#big').classList.toggle('turned'));
$('#big').addEventListener('close', () => { hush(); $('#big').classList.remove('turned'); });

let fixing = null;
$('#fixLang').innerHTML = LANGUAGES.map((l) => `<option value="${l.id}">${l.name}</option>`).join('');
function openFix(e) {
  fixing = e;
  $('#fixText').value = e.done;
  $('#fixText').lang = BY_ID[e.lang]?.tag || '';
  $('#fixLang').value = BY_ID[e.lang] ? e.lang : 'en';
  $('#fixWas').textContent = e.wrote && e.wrote !== e.done ? `First written as: ${e.wrote}` : '';
  $('#fix').showModal();
}
$('#saveFix').addEventListener('click', () => {
  const e = fixing;
  const text = $('#fixText').value.replace(/\s+/g, ' ').trim();
  $('#fix').close();
  if (!text || !talk?.entries.includes(e) || (text === e.done && $('#fixLang').value === e.lang)) return;
  if (!settings.key && !ready().length) return openSetup();
  // What someone put right by hand is not read again.
  if (e.clip) deleteClip(e.clip.key).catch(() => {});
  Object.assign(e, { clip: null, here: false, done: text, lang: $('#fixLang').value, sure: true, wrote: '', fix: '', odd: false, caution: false, checked: false, lost: false, finalRev: ++e.rev });
  if (!translator && settings.key) startEngine();
  draw(e);
  drawFace();
  request(e);
  keep();
});

/* ---------- listening ---------- */

const LABEL = { connecting: 'Connecting…', live: 'Listening', reconnecting: 'Reconnecting…', paused: 'Paused' };
function setPhase(next) {
  phase = next;
  const on = next === 'connecting' || next === 'live' || next === 'reconnecting';
  wave.alive = seam.alive = on;
  views.live.classList.toggle('reading', next === 'ended');
  $('#back').hidden = next !== 'ended';
  $('#status').textContent = next === 'ended' ? new Date(talk.at).toLocaleDateString([], { month: 'short', day: 'numeric' }) + ', ' + clock(talk.at)
    : talk?.demo ? 'Demo' : alone() && on ? !ready().length ? 'No internet' : warming ? 'Getting ready…' : 'On this device' : LABEL[next] || '';
  for (const b of $$('.play')) { b.innerHTML = icon(on ? 'pause' : 'mic'); b.setAttribute('aria-label', on ? 'Pause' : 'Keep listening'); }
  if (talk && !talk.entries.length) {
    $('#hush').textContent = talk.demo ? '' : alone() && on && ready().length ? 'Go ahead, speak. Octave listens and translates on this device, without internet.' : noNet && on ? 'Go ahead, speak. Octave keeps the sound on this device, then writes it down and translates it when you’re back online.' : next === 'live' ? 'Go ahead, speak. Your words and their translations appear here.' : next === 'connecting' ? 'Getting ready. You can already speak.' : '';
  }
  $('#latest').hidden = true;
  on && !talk.demo ? stayAwake() : sleepAgain();
}

const PROBLEM = {
  key: 'Google didn’t accept this key. Check it and paste it again.',
  region: 'Google doesn’t offer this service in the place you are connecting from.',
  quota: 'This key has used up its Google allowance for now. The free daily allowance starts again at midnight Pacific time.',
  model: 'Google has changed its service and this version of Octave can’t use it. Close and reopen the app to update it.',
  network: 'Can’t reach Google’s speech service. Check your connection, then tap the button to carry on.',
};
function problem(kind) {
  if (kind === 'network' && phase !== 'ended' && phase !== 'paused') return setNet(false);
  if (kind === 'quota' && ready().length && ['connecting', 'live', 'reconnecting'].includes(phase)) {
    if (spent) return;
    spent = true;
    keepSound();
    return toast('Google’s allowance is used up for now. Octave carries on with the languages on this device.', 7000);
  }
  if (phase !== 'ended') pause();
  if (kind === 'key') { if (!views.face.hidden) show('live'); openSetup(PROBLEM.key); } else toast(PROBLEM[kind] || PROBLEM.network, 8000);
}
function micProblem(error) {
  if (error?.kind === 'cancelled') return;
  const name = error?.name;
  toast(error?.kind === 'tap' ? 'Tap the button to carry on.'
    : name === 'NotAllowedError' || name === 'SecurityError' ? 'The microphone is blocked. Allow it for Octave, then try again.'
      : name === 'NotFoundError' ? 'No microphone found.' : 'The microphone didn’t start. Close other apps that use it, then try again.', 6500);
}

/** Start whoever turns sound into words, or keeps it for later when there is no connection. */
let slowNet;
function connect() {
  clearTimeout(slowNet);
  if (alone()) return keepSound();
  const mine = ear = new Transcriber({
    key: settings.key, words: settings.words, onInterim, onFinal,
    onState: (s) => {
      if (ear !== mine) return;
      clearTimeout(slowNet);
      if (s !== 'live') slowNet = setTimeout(() => { if (ear === mine && !talk?.demo) setNet(false); }, 9000);
      if (phase !== 'paused' && phase !== 'ended') setPhase(s);
    },
    onError: (kind) => { if (ear === mine) problem(kind); },
  });
  ear.start();
}

let hangUpLater;
async function listen() {
  clearTimeout(hangUpLater);
  hush();
  mic?.stop();
  mic = new Mic({ onChunk: (b, level) => ear?.push?.(b, level), onLost: regain });
  wave.source = seam.source = () => { mic?.sample(); return mic || { level: 0 }; };
  const mine = mic;
  setPhase(ear?.running ? 'live' : 'connecting');
  if (!ear?.running) connect();
  if (!translator && settings.key) startEngine();
  try { await mine.start(); } catch (error) {
    if (mic !== mine) return;
    pause();
    micProblem(error);
  }
}

function pause() {
  if (phase === 'paused' || phase === 'ended') return;
  setPhase('paused');
  if (talk?.demo) return ear?.pause();
  mic?.stop();
  mic = null;
  ear?.flush?.();
  // Keep the line open for a while so that carrying on is instant.
  clearTimeout(hangUpLater);
  hangUpLater = setTimeout(() => { ear?.stop?.(); }, 90_000);
}

function toggle() {
  if (phase !== 'paused') return pause();
  if (talk.demo) { setPhase('live'); return ear.start(); }
  if (!settings.key && !noNet && !ready().length) return openSetup();
  listen();
}

/** The microphone stopped by itself: a phone call, another app, or time in the background. */
let regaining = false;
let silentAt = 0;
async function regain(why) {
  if (why === 'silent') {
    // Nothing but silence, not even the hiss of a room. Try the microphone once more before saying so.
    if (Date.now() - silentAt < 60_000) return toast('No sound is coming from the microphone. Is another app or a call using it?', 7000);
    silentAt = Date.now();
  }
  if (regaining || document.hidden || talk?.demo || !['live', 'connecting', 'reconnecting'].includes(phase)) return;
  regaining = true;
  const old = mic;
  old?.stop();
  mic = new Mic({ onChunk: old.onChunk, onLost: regain });
  try { await mic.start(); } catch (error) { pause(); toast('Paused while you were away. Tap the button to carry on.'); }
  regaining = false;
}

setInterval(() => {
  if (phase !== 'live' || !talk || talk.demo || talk.toldNoise || !mic?.noisy) return;
  talk.toldNoise = true;
  toast('It’s loud here. Hold the device closer to whoever is speaking.', 6000);
}, 2000);

async function end() {
  hush();
  clearTimeout(hangUpLater);
  clearTimeout(slowNet);
  const was = talk;
  const old = ear;
  mic?.stop();
  mic = null;
  if (was.demo) { old?.close(); ear = null; return goHome(); }
  $('#status').textContent = 'Finishing…';
  wave.alive = seam.alive = false;
  await old?.stop?.();
  if (talk !== was) return;
  ear = null;
  if (!was.entries.length) return goHome();
  settings.talks++;
  save();
  following = false;
  setPhase('ended');
  show('live');
  scroll.scrollTop = 0;
  await keep(true);
  finish(was);
}

/** After the last word: read what has not been read twice, then sum up. */
async function finish(was) {
  const here = () => talk === was && phase === 'ended';
  if (waiting(was).length) {
    if (noNet || !settings.key) { drawKept(); return hearKept(was); }
    drawRecap('Writing down what was kept…');
    if (!(await catchUp(was)) || !here()) return here() && drawKept();
    drawRecap();
  }
  if (was.recap || was.entries.length < 3 || !translator) return;
  drawRecap('Reading it through once more…');
  await until(() => !here() || translator.idle, 15_000);
  if (!here()) return;
  // Neon goes over the whole conversation, where the key includes it.
  if (settings.best && (gemini.access(NEON) || settings.neon) === 'yes') was.entries.slice(-96).forEach(readAgain);
  reviewer.flush();
  await until(() => !here() || reviewer.idle, 60_000);
  if (here()) sumUp(was);
}
async function sumUp(was) {
  if (!settings.key) return openSetup();
  if (!translator) startEngine();
  drawRecap('Writing a short summary…');
  try {
    const lines = was.entries.filter((e) => e.done).map((e) => ({ lang: e.lang, text: e.done }));
    was.recap = await recap(gemini, lines, own || was.targets[0], settings.best);
    rememberNeon();
  } catch { if (talk === was) toast('The summary didn’t come through. The transcript is saved.'); }
  if (talk !== was) return;
  drawRecap();
  keep(true);
}
function drawRecap(busy = '') {
  const box = $('#recap');
  box.replaceChildren();
  if (busy) return box.append(make('p', 'busy', `<i></i><i></i><i></i> ${busy}`));
  const made = talk.recap;
  if (!made) {
    if (talk.entries.length < 3 || talk.demo) return;
    const b = make('button', 'second', 'Sum it up');
    b.addEventListener('click', () => sumUp(talk));
    return box.append(b);
  }
  const card = make('section', 'card', '<h2></h2><ul></ul>');
  card.lang = BY_ID[made.lang]?.tag || '';
  card.firstChild.textContent = made.title;
  card.lastChild.append(...made.points.map((x) => { const li = make('li'); li.textContent = x; return li; }));
  box.append(card);
}
$('#carryOn').addEventListener('click', () => {
  if (!settings.key && !noNet && !ready().length) return openSetup();
  $('#recap').replaceChildren();
  talk.recap = null;
  settings.targets = talk.targets;
  drawTargets();
  following = true;
  listen();
  talk.entries.forEach(draw);
});

function goHome() {
  hush();
  translator?.close();
  reviewer?.close();
  translator = reviewer = gemini = null;
  ear?.close?.();
  ear = null;
  talk = null;
  phase = 'idle';
  clearTimeout(restLater);
  restLater = setTimeout(() => { if (phase === 'idle') { local?.close(); local = null; } }, 45_000); // it takes a lot of memory
  sleepAgain();
  show('home');
  drawTargets();
  drawNet();
  renew();
}

let wantsFace = false;
function begin(face = wantsFace) {
  wantsFace = face;
  if (!settings.key && !noNet && !ready().length) return openSetup();
  spent = false;
  newTalk();
  show('live');
  listen();
  if (face) openFace();
}
$('#start').addEventListener('click', () => begin(false));
$('#startFace').addEventListener('click', () => begin(true));
for (const b of [$('#demo'), $('#demoAgain')]) b.addEventListener('click', () => {
  $('#settings').close();
  newTalk(true);
  const shown = talk;
  const onFix = (misheard, meant) => { const e = talk === shown && talk.entries.at(-1); if (e && putRight(e, misheard, meant)) draw(e); };
  ear = new DemoTranscriber({ onInterim, onFinal, onFix, onEnd: () => { if (talk?.demo) { setPhase('paused'); $('#status').textContent = 'End of demo'; ear.i = 0; } } });
  wave.source = seam.source = () => { ear?.sample?.(); return ear?.bands ? ear : { level: 0 }; };
  show('live');
  setPhase('live');
  $('#hush').textContent = 'Nine friends order dinner, each in their own language.';
  ear.start();
});
$('#toggle').addEventListener('click', toggle);
$('#toggleFace').addEventListener('click', toggle);
$('#end').addEventListener('click', end);
$('#back').addEventListener('click', goHome);

/* ---------- without a connection ---------- */

const waiting = (t) => t.entries.filter((e) => e.clip?.secs && !e.gone);
const seconds = (samples) => Math.max(1, Math.round(samples.length / 16000));

/** The connection went or came back. The conversation carries on either way. */
let probe;
function setNet(on) {
  if (noNet === !on) { if (on) { retryLost(); if (talk && phase !== 'idle') catchUp(talk); } return; }
  noNet = !on;
  clearInterval(probe);
  // The device may think it is connected when nothing gets through, so keep trying quietly.
  if (noNet) probe = setInterval(async () => { if (navigator.onLine !== false && !document.hidden && (await checkKey(settings.key || 'x')) !== 'network') setNet(true); }, 8000);
  drawNet();
  drawTargets();
  if (!talk || talk.demo) return;
  if (['connecting', 'live', 'reconnecting'].includes(phase)) {
    if (noNet) { keepSound(); toast(ready().length ? 'No internet. Octave carries on with the languages on this device.' : 'No internet. Keep talking: Octave keeps the sound and translates it later.', 6000); } else if (settings.key) {
      ear?.stop?.();
      ear = null;
      connect();
      toast('Back online.', 2500);
    }
  } else if (phase === 'paused') { if (noNet) ear?.close?.(); else ear?.stop?.(); ear = null; }
  if (noNet) return;
  retryLost();
  phase === 'ended' && waiting(talk).length ? finish(talk) : catchUp(talk);
}

/** Take over from the recogniser, with the sound that it had not heard yet. */
function keepSound() {
  clearTimeout(slowNet);
  if (ear instanceof Keeper && ear.running) return setPhase('live');
  const owner = talk;
  const { sound = [], id } = ear?.leave?.() || {};
  let line = byUid.get(id) || null;
  byUid.delete(id);
  const mine = ear = new Keeper({
    onStart: () => {
      if (!line) { line = newEntry({ id: owner.entries.length, at: Date.now() }); owner.entries.push(line); }
      line.clip = { key: `${owner.id}/${String(line.id).padStart(5, '0')}`, secs: 0 };
      if (talk === owner) draw(line);
    },
    onClip: async (samples) => {
      const e = line;
      line = null;
      e.clip.secs = seconds(samples);
      e.live = '';
      e.busy = ready().length > 0;
      if (talk === owner) { draw(e); drawFace(); }
      e.saving = saveClip(e.clip.key, samples).then(() => { if (talk === owner) return keep(true); }, () => { e.sound = samples; toast('This device has no room to keep the sound.', 6000); });
      if (e.busy) writeHere(owner, e, samples);
    },
  });
  mine.start();
  if (ready().length) { getReady(); peek(mine, () => line); }
  for (const b of sound) mine.push(b, loudness(new Int16Array(b)));
  setPhase('live');
}

/** Write down and translate the lines that are still sound. Resolves to true when none are left. */
let catching = null;
let again;
function catchUp(owner) {
  if (catching) return catching;
  clearTimeout(again);
  if (!owner || owner.demo || !settings.key || noNet || !waiting(owner).length) return Promise.resolve(!owner || !waiting(owner).length);
  if (!translator) startEngine();
  catching = (async () => {
    while (talk === owner && waiting(owner).length) {
      const some = waiting(owner).slice(0, 6);
      const clips = await Promise.all(some.map(async (e) => { await e.saving; return e.sound || (await getClip(e.clip.key)) || new Int16Array(1600); }));
      const found = await hear(gemini, clips, settings.words);
      if (talk !== owner) return false;
      const keys = some.map((e) => e.clip.key);
      // Someone may have put a line right by hand in the meantime.
      some.forEach((e, i) => { if (e.clip) writeDown(e, found[i]); });
      await keep(true);
      await Promise.all(keys.map((k) => deleteClip(k).catch(() => {})));
    }
    return talk === owner;
  })().catch((error) => {
    if (talk !== owner) return false;
    if (error.kind === 'key' || error.kind === 'region') { problem(error.kind); return false; }
    again = setTimeout(() => { if (talk === owner) phase === 'ended' ? finish(owner) : catchUp(owner); }, Math.min(60_000, Math.max(8000, error.wait || 0)));
    return false;
  }).finally(() => { catching = null; });
  return catching;
}

function writeDown(e, { text, code }) {
  e.clip = e.sound = null;
  e.live = '';
  if (e.here) {
    e.here = false;
    if (!text) return draw(e);
    Object.assign(e, { done: e.before, before: '', odd: false, caution: false });
  }
  if (!text && !e.done) { e.gone = true; e.el?.remove(); return; }
  const { lang, sure } = detect(code, text);
  if (!e.done || sure) Object.assign(e, { lang, sure });
  e.done = joinText(e.done, text);
  e.finalRev = ++e.rev;
  draw(e);
  drawFace();
  request(e);
}

/** Hear a line that has not been written down yet. */
async function playClip(e) {
  if (!['ended', 'paused'].includes(phase) || !e.clip?.secs) return;
  const ctx = new (window.AudioContext || window.webkitAudioContext)();
  const samples = await getClip(e.clip.key).catch(() => null);
  if (!samples) return ctx.close();
  const b = ctx.createBuffer(1, samples.length, 16000);
  b.getChannelData(0).set(Float32Array.from(samples, (s) => s / 32768));
  const from = ctx.createBufferSource();
  from.buffer = b;
  from.connect(ctx.destination);
  from.onended = () => ctx.close();
  from.start();
}

function drawKept() {
  const all = waiting(talk), n = all.filter((e) => !e.here).length;
  const box = $('#recap');
  if (!all.length) return box.replaceChildren();
  const when = noNet ? 'Open this conversation when you have internet' : settings.key ? 'Octave will try again in a moment' : 'Connect your Google key';
  box.replaceChildren(make('p', 'later', n ? `${n === 1 ? 'One line is' : `${n} lines are`} kept on this device as sound. ${when} and Octave writes ${n === 1 ? 'it' : 'them'} down and translates ${n === 1 ? 'it' : 'them'}. Tap a line to hear it.`
    : `Heard and translated on this device. ${when} and Octave goes over it again to correct mistakes.`));
}

async function drawNet() {
  const here = ready();
  const names = here.length > 4 ? `${here.length} languages` : new Intl.ListFormat('en').format(here.map((l) => BY_ID[l].english));
  $('#lead').textContent = noNet && here.length ? `No internet. ${names} work on this device.` : noNet ? 'No internet. Phrases work now, and what you record is translated when you’re back online.' : 'Speak any of these nine. Octave hears which one it is.';
  views.home.classList.toggle('offline', noNet);
  $('#startFace').hidden = noNet && here.length < 2;
  $('#openFace').style.visibility = noNet && here.length < 2 ? 'hidden' : '';
  $('#getReady').hidden = noNet || !possible() || !!settings.offline.length;
  $('#getReady').textContent = settings.wanted ? 'Finish the offline download' : 'Use it without internet';
  $('#offPhrases').hidden = !noNet || here.length > 1; // there is a button for them at the top as well
  const b = $('#pending');
  const left = noNet ? [] : (await listTalks().catch(() => [])).filter((t) => t.entries.some((e) => e.clip));
  b.hidden = noNet || !left.length;
  if (b.hidden) return;
  const n = left[0].entries.filter((e) => e.clip).length, all = n === 1 ? 'line' : `${n} lines`;
  b.textContent = left[0].entries.some((e) => e.clip && !e.here) ? `Translate the ${all} kept offline` : `Go over the ${all} heard offline`;
  b.onclick = () => read(left[0].id);
}

/* ---------- hearing and translating on this device ---------- */

let local = null; // the engine, while it is needed
let warming = false;
let restLater;
let pace = 220; // milliseconds it takes to hear one second of speech, measured as it goes
const engine = () => { clearTimeout(restLater); return (local ??= new Local()); };

/** Which languages to listen for: the chosen ones, or all of them when that leaves only one. */
function expected() {
  const here = ready();
  const chosen = (views.face.hidden ? talk.targets : settings.pair).filter((l) => here.includes(l));
  return chosen.length > 1 ? chosen : here;
}

async function getReady() {
  if (warming) return;
  warming = true;
  const mine = engine();
  try {
    await mine.warm(expected(), talk.targets.filter((l) => ready().includes(l)));
    if (settings.heavy) { settings.heavy = 0; save(); }
  } catch (error) { if (mine === local) giveUp(error); }
  warming = false;
  if (talk && !talk.demo && phase === 'live') setPhase('live');
}

/** The engine does not run. Go back to keeping the sound for later. */
function giveUp(error) {
  local?.close();
  local = null;
  if (broken) return;
  const missing = /^Missing/.test(error.message);
  if (missing) { settings.wanted = settings.offline; settings.offline = []; save(); } else broken = true;
  toast(missing ? 'The downloaded languages are no longer on this device. Download them again in Settings.' : 'This device couldn’t run its own languages. Octave keeps the sound and translates it later.', 7000);
  talk?.entries.forEach((e) => { e.busy = false; draw(e); });
  drawNet();
}

async function writeHere(owner, e, samples) {
  const at = Date.now();
  let heard;
  try { heard = await engine().hear(samples, expected(), ready()); } catch (error) { e.busy = false; if (error.message !== 'Closed') giveUp(error); if (talk === owner) draw(e); return; }
  if (samples.length > 24_000 && !warming) pace = pace * 0.6 + 0.4 * (Date.now() - at) / (samples.length / 16000);
  e.busy = false;
  if (talk !== owner || !e.clip || e.here) return;
  if (!heard?.text) {
    // Nobody spoke, as far as this device can tell. Google has the last word, if there is a key.
    if (settings.key || e.done) return draw(e);
    e.gone = true;
    e.el?.remove();
    deleteClip(e.clip.key).catch(() => {});
    return;
  }
  Object.assign(e, { here: true, before: e.done, live: '', lang: e.done ? e.lang : heard.lang, sure: true, lost: false, checked: false, odd: heard.sure < 0.4 });
  e.done = joinText(e.before, heard.text);
  e.finalRev = ++e.rev;
  draw(e);
  followSpeaker(e);
  drawFace();
  await translateHere(e);
  if (talk !== owner) return;
  // Without a key nobody will read it again, so the sound can go.
  if (!settings.key && e.clip) { const { key } = e.clip; Promise.resolve(e.saving).then(() => deleteClip(key)).catch(() => {}); e.clip = null; keep(true); }
  if (phase === 'ended') drawKept();
}

async function translateHere(e) {
  const owner = talk, rev = e.finalRev, here = ready();
  const now = () => talk === owner && e.finalRev === rev;
  if (here.includes(e.lang)) {
    for (const id of missing(e).filter((l) => here.includes(l))) {
      let text = knownPhrase(e.done, e.lang, id);
      try { text ||= await engine().translate(e.done, e.lang, id); } catch (error) { if (error.message !== 'Closed') giveUp(error); return; }
      if (!now()) return;
      if (text) e.t[id] = { text, rev };
      draw(e);
      drawFace();
    }
  }
  if (!now()) return;
  e.caution = !!trouble(e);
  draw(e);
  keep();
  aloud(e);
}

/** Show the words while someone is still talking, as far as this device can keep up. */
function peek(mine, line) {
  let rest = 0;
  const timer = setInterval(async () => {
    if (ear !== mine || !mine.running) return clearInterval(timer);
    const e = line(), samples = mine.sofar();
    if (!e || !samples || warming || local?.busy || Date.now() < rest || !ready().length) return;
    const secs = samples.length / 16000;
    if (secs < 1.2 || secs * pace > 1100) return;
    const at = Date.now();
    const heard = await engine().hear(samples, expected()).catch(() => null);
    rest = Date.now() + (Date.now() - at) * 1.5;
    if (line() !== e || ear !== mine || !heard?.text || heard.sure < 0.3) return;
    e.live = heard.text;
    if (!e.done) e.lang = heard.lang;
    draw(e);
    drawFace();
  }, 350);
}

/** Lines that were kept as sound before this device had the languages. */
async function hearKept(owner) {
  if (!ready().length) return;
  for (const e of waiting(owner).filter((x) => !x.here && !x.busy)) {
    const samples = await getClip(e.clip.key).catch(() => null);
    if (talk !== owner || !e.clip) return;
    if (!samples) continue;
    e.busy = true;
    draw(e);
    await writeHere(owner, e, samples);
    if (talk !== owner) return;
  }
  await keep(true);
}

/* ---------- choosing what to keep on this device ---------- */

let want = [];
let fetching = null;
const mb = (n) => `${Math.max(1, Math.round(n / 1e6))} MB`;
const named = (list) => new Intl.ListFormat('en').format(list.map((l) => BY_ID[l].english));
$('#offline .chips').innerHTML = LANGUAGES.map((l) => `<button class="chip" data-id="${l.id}" style="--hue:${l.hue}"><span lang="${l.tag}">${l.name}</span>${l.name === l.english ? '' : `<small>${l.english}</small>`}</button>`).join('');

async function drawOffline(problem = '') {
  const have = settings.offline;
  for (const b of $$('#offline .chip')) { b.setAttribute('aria-pressed', want.includes(b.dataset.id)); b.disabled = !!fetching; }
  const main = $('#getOffline'), note = $('#offlineNote'), bar = $('#offline .progress');
  bar.hidden = !fetching;
  $('#offlineFirst').hidden = !(isApple && !isInstalled());
  $('#offlineProblem').textContent = problem;
  main.disabled = false;
  if (fetching) {
    const part = fetching.total ? fetching.done / fetching.total : 0;
    bar.firstElementChild.style.width = `${part * 100}%`;
    bar.setAttribute('aria-valuenow', Math.round(part * 100));
    note.textContent = `${Math.round(fetching.done / 1e6)} of ${mb(fetching.total)}. Keep Octave open until it is done.`;
    $('span', main).textContent = 'Stop';
    return;
  }
  const size = await sizeOf(want), gone = have.filter((l) => !want.includes(l)), added = want.filter((l) => !have.includes(l));
  const extra = want.includes('yue') ? ' Cantonese translations come out as standard written Chinese.' : '';
  if (want.length === 1 || (!want.length && !have.length)) { main.disabled = true; note.textContent = 'Choose two or more languages to translate between.'; $('span', main).textContent = 'Download'; }
  else if (added.length || (want.length && size.get)) { note.textContent = `${size.get < size.all ? `${mb(size.get)} left to download` : `${mb(size.get)} to download`}, best over Wi‑Fi. Takes up ${mb(size.keep)} on this device.${extra}`; $('span', main).textContent = `Download ${mb(size.get)}`; }
  else if (gone.length) { note.textContent = `Frees up space on this device.`; $('span', main).textContent = `Remove ${gone.length > 3 ? `${gone.length} languages` : named(gone)}`; }
  else { main.disabled = true; note.textContent = `Ready, taking up ${mb(size.keep)}. Turn on airplane mode to try it.${extra}`; $('span', main).textContent = 'On this device'; }
}

async function getOffline() {
  if (fetching) return fetching.stop.abort();
  const langs = [...want];
  let problem = '';
  const mine = fetching = { stop: new AbortController(), done: 0, total: 0 };
  settings.wanted = langs;
  save();
  drawOffline();
  let awake = null;
  try {
    if (langs.length) {
      navigator.storage?.persist?.().catch(() => {});
      awake = await navigator.wakeLock?.request('screen').catch(() => null);
      let drawn = 0;
      await download(langs, { signal: mine.stop.signal, onProgress: (done, total) => { mine.done = done; mine.total = total; if (Date.now() - drawn > 150) { drawn = Date.now(); drawOffline(); } } });
    }
    settings.offline = langs;
    settings.wanted = null;
    settings.heavy = 0;
    broken = false;
    save();
    local?.close();
    local = null;
    await tidy(langs);
    if (langs.length) toast('Octave now works without internet in these languages.', 4000);
  } catch (error) {
    if (!mine.stop.signal.aborted) {
      problem = error.name === 'QuotaExceededError' ? 'There isn’t enough room on this device. Free some up, or choose fewer languages.'
        : error.kind === 'wrong' ? 'A file didn’t arrive as it should, so Octave didn’t keep it. Try again later.' : 'The download stopped. Check your connection, then carry on where it left off.';
    }
  }
  awake?.release().catch(() => {});
  fetching = null;
  drawOffline(problem);
  drawSettings();
  drawTargets();
  drawNet();
}
const openOffline = () => {
  if (!fetching) want = settings.wanted || (settings.offline.length ? [...settings.offline] : LANGUAGES.map((l) => l.id).filter((id) => settings.targets.includes(id) || id === own));
  $('#settings').close();
  drawOffline();
  $('#offline').showModal();
};
$('#offline .chips').addEventListener('click', (e) => {
  const id = e.target.closest('.chip')?.dataset.id;
  if (!id || fetching) return;
  want = LANGUAGES.map((l) => l.id).filter((l) => (l === id ? !want.includes(l) : want.includes(l)));
  drawOffline();
});
$('#getOffline').addEventListener('click', getOffline);
for (const b of [$('#openOffline'), $('#getReady')]) b.addEventListener('click', () => {
  if (settings.heavy >= 2 || broken) { settings.heavy = 0; broken = false; save(); drawSettings(); drawNet(); drawTargets(); }
  openOffline();
});

// iPhones and iPads close an app that asks for too much memory. If that happens twice, Octave stops trying.
if (settings.offline.length) {
  if (vanished()) { settings.heavy++; save(); }
  complete(settings.offline).then((all) => {
    if (all) return;
    settings.wanted = settings.offline;
    settings.offline = [];
    save();
    drawTargets();
    drawNet();
  }).catch(() => {});
}

/* ---------- phrases ---------- */

const mine = () => own || 'en';
$('#phraseLang').innerHTML = LANGUAGES.map((l) => `<option value="${l.id}">${l.name}</option>`).join('');
$('#phrases .jump').innerHTML = PHRASES.map((g) => `<button class="hop" data-id="${g.id}">${g.name}</button>`).join('');
function drawPhrases() {
  const to = settings.phrase;
  const from = to === mine() ? (to === 'en' ? 'zh' : 'en') : mine();
  const top = $('#phrases');
  tint($('.who', top), to);
  $('.who span', top).textContent = BY_ID[to].name;
  $('#phraseLang').value = to;
  const query = $('#findPhrase').value;
  $('.jump', top).hidden = !!query.trim();
  const groups = findPhrases(query, [from, to]);
  $('.phrases', top).replaceChildren(...groups.map((g) => {
    const part = make('section', '', `<h3>${g.name}</h3>`);
    part.id = `phrases-${g.id}`;
    part.append(...g.list.map((p) => {
      const line = make('div', 'phrase', `<button class="open"><span lang="${BY_ID[to].tag}"></span><small lang="${BY_ID[from].tag}"></small></button><button class="say" aria-label="Hear it in ${BY_ID[to].english}">${icon('say')}</button>`);
      const [open, hearIt] = line.children;
      open.children[0].textContent = p[to];
      open.children[1].textContent = p[from];
      open.addEventListener('click', () => openBig(p[to], to));
      hearIt.addEventListener('click', () => say(hearIt, p[to], to));
      return line;
    }));
    return part;
  }));
  if (!groups.length) $('.phrases', top).append(make('p', 'none', 'No phrase like that. Try a shorter word.'));
}
for (const b of [$('#openPhrases'), $('#offPhrases')]) b.addEventListener('click', () => {
  if (!BY_ID[settings.phrase]) settings.phrase = settings.targets.find((id) => id !== mine()) || (mine() === 'en' ? 'zh' : 'en');
  $('#findPhrase').value = '';
  drawPhrases();
  $('#phrases').showModal();
  $('#phrases').scrollTop = 0;
});
$('#findPhrase').addEventListener('input', drawPhrases);
$('#phraseLang').addEventListener('change', (e) => { settings.phrase = e.target.value; save(); drawPhrases(); });
$('#phrases .jump').addEventListener('click', (e) => { const id = e.target.dataset.id; if (id) $(`#phrases-${id}`).scrollIntoView({ behavior: 'smooth', block: 'start' }); });
$('#phrases').addEventListener('close', hush);

/* ---------- keeping the screen on ---------- */

let lock = null;
async function stayAwake() {
  if (lock || !navigator.wakeLock || document.hidden) return;
  try { lock = await navigator.wakeLock.request('screen'); lock.addEventListener('release', () => { lock = null; }); } catch { /* low battery */ }
}
function sleepAgain() { lock?.release().catch(() => {}); lock = null; }
document.addEventListener('visibilitychange', () => {
  if (document.hidden) return keep(true);
  if (!['live', 'connecting', 'reconnecting'].includes(phase) || talk?.demo) return;
  stayAwake();
  ear?.nudge?.();
  retryLost();
  setTimeout(() => { if (mic && !mic.alive) regain(); }, 400);
});
addEventListener('online', () => { ear?.nudge?.(); setNet(true); });
addEventListener('offline', () => setNet(false));

/* ---------- face to face ---------- */

const HELLO = { en: 'You can speak now', zh: '您可以讲话了', yue: '可以講嘢喇', fr: 'Vous pouvez parler', es: 'Ya puede hablar', id: 'Silakan bicara', ko: '이제 말씀하세요', ja: 'どうぞお話しください', th: 'พูดได้เลย' };
const halves = [$('.far'), $('.near')];
for (const [i, half] of halves.entries()) {
  const select = $('select', half);
  select.innerHTML = LANGUAGES.map((l) => `<option value="${l.id}">${l.name}</option>`).join('');
  select.addEventListener('change', () => {
    const pair = [...settings.pair];
    if (pair[1 - i] === select.value) pair[1 - i] = pair[i];
    pair[i] = select.value;
    talk.pairChosen = true;
    setPair(pair);
  });
}
function setPair(pair) {
  settings.pair = pair;
  const added = pair.filter((id) => !settings.targets.includes(id));
  if (added.length) {
    setTargets([...settings.targets, ...added]);
    talk.targets = settings.targets;
    talk.entries.slice(-6).reverse().forEach(request);
  }
  save();
  drawFace();
}
function openFace() {
  const [far, near] = settings.pair || [];
  const mine = near && settings.targets.includes(near) ? near : settings.targets[0];
  const heard = talk.entries.map((e) => e.lang).reverse().find((l) => BY_ID[l] && l !== mine);
  const theirs = far && far !== mine && settings.targets.includes(far) ? far : settings.targets.find((l) => l !== mine) || heard || (mine === 'en' ? 'zh' : 'en');
  show('face');
  drawAloud();
  setPair([theirs, mine]);
}
$('#openFace').addEventListener('click', openFace);
const drawFlip = () => views.face.classList.toggle('beside', !settings.flip);
$('#flip').addEventListener('click', () => { settings.flip = !settings.flip; save(); drawFlip(); drawFace(); });
drawFlip();
$('#closeFace').addEventListener('click', () => { hush(); show('live'); talk.entries.forEach(draw); });

function drawFace() {
  if (views.face.hidden || !talk) return;
  halves.forEach((half, i) => {
    const id = settings.pair[i];
    const lang = BY_ID[id];
    half.lang = lang.tag;
    tint(half, id);
    $('.who span', half).textContent = lang.name;
    $('select', half).value = id;
    const lines = [];
    for (const e of talk.entries.slice(-3)) {
      const own = e.lang === id;
      const text = own ? wordsOf(e) : e.t[id]?.text;
      if (text) lines.push([text, own ? !!e.live : e.t[id].early || !!e.live]);
    }
    const box = $('.words', half);
    box.replaceChildren(...(lines.length ? lines.slice(-2) : [[HELLO[id], false, true]]).map(([text, live, hello]) => {
      const p = make('p', hello ? 'hello' : live ? 'live' : '');
      p.textContent = text;
      return p;
    }));
    // The newest line always fits, whatever its length.
    const last = box.lastElementChild;
    if (box.children.length > 1 && box.scrollHeight > box.clientHeight + 1) box.firstElementChild.remove();
    let size = parseFloat(getComputedStyle(last).fontSize);
    while (box.scrollHeight > box.clientHeight + 1 && size > 15) last.style.fontSize = `${(size *= 0.93)}px`;
  });
}
addEventListener('resize', drawFace);

/* ---------- saved conversations and sharing ---------- */

const kept = (e) => !e.gone && (e.done || e.clip?.secs);
let keepTimer;
function keep(now = false) {
  clearTimeout(keepTimer);
  if (!talk || talk.demo || !talk.entries.some(kept)) return;
  const data = {
    id: talk.id, at: talk.at, targets: talk.targets, recap: talk.recap,
    entries: talk.entries.filter(kept).map((e) => ({ at: e.at, lang: e.lang, text: e.done, ...(e.clip && { clip: { key: e.clip.key, secs: e.clip.secs } }), ...(e.here && { here: true, before: e.before }), ...(e.fix && { wrote: e.wrote, fix: e.fix }), ...(e.odd && { odd: true }), ...(e.caution && { caution: true }), ...(e.checked && { checked: true }), t: Object.fromEntries(Object.entries(e.t).filter(([, v]) => v.rev === e.finalRev).map(([k, v]) => [k, v.text])) })),
  };
  const write = () => saveTalk(data).catch(() => toast('This device has no room to save the conversation. Share it to keep a copy.'));
  if (now) return write();
  keepTimer = setTimeout(write, 700);
}

async function drawTalks() {
  const list = $('#talks .list');
  const all = await listTalks().catch(() => []);
  list.replaceChildren(...all.map((t) => {
    const li = make('li', '', `<button class="open"><span></span><small></small></button><button class="icon" aria-label="Delete">${icon('trash')}</button>`);
    const [open, bin] = li.children;
    const waits = t.entries.filter((e) => e.clip && !e.here).length;
    open.children[0].textContent = t.recap?.title || t.entries.find((e) => e.text)?.text || 'Kept as sound';
    open.children[0].lang = BY_ID[t.recap?.lang || t.entries[0].lang]?.tag || '';
    open.children[1].textContent = `${new Date(t.at).toLocaleDateString([], { month: 'short', day: 'numeric' })}, ${clock(t.at)} · ${t.entries.length} ${t.entries.length === 1 ? 'line' : 'lines'}${waits ? `, ${waits} to write down` : ''}`;
    open.addEventListener('click', () => { $('#talks').close(); read(t.id); });
    bin.addEventListener('click', async () => {
      if (!bin.dataset.sure) {
        bin.dataset.sure = 1;
        bin.className = 'second';
        bin.textContent = 'Delete';
        setTimeout(() => { delete bin.dataset.sure; bin.className = 'icon'; bin.innerHTML = icon('trash'); }, 3500);
        return;
      }
      await deleteTalk(t.id);
      drawTalks();
    });
    return li;
  }));
  if (!all.length) list.append(make('li', 'none', 'Nothing here yet. Conversations are saved when you end them.'));
}
$('#openTalks').addEventListener('click', async () => { await drawTalks(); $('#talks').showModal(); });

async function read(id) {
  const data = await getTalk(id);
  if (!data) return;
  newTalk();
  talk = { ...talk, id: data.id, at: data.at, targets: data.targets, recap: data.recap || null };
  talk.entries = data.entries.map((e, i) => newEntry({ id: i, at: e.at, lang: e.lang, sure: true, done: e.text, rev: 1, finalRev: 1, shown: 1, clip: e.clip || null, here: !!e.here, before: e.before || '', wrote: e.wrote || '', fix: e.fix || '', odd: !!e.odd, caution: !!e.caution, checked: !!e.checked,
    t: Object.fromEntries(Object.entries(e.t).map(([k, v]) => [k, { text: v, rev: 1 }])) }));
  translator = null;
  following = false;
  setPhase('ended');
  show('live');
  talk.entries.forEach(draw);
  drawRecap();
  scroll.scrollTop = 0;
  if (waiting(talk).length) finish(talk);
  // The app may have been closed before this device had translated everything.
  else talk.entries.filter((e) => e.here && missing(e).some((l) => ready().includes(l))).forEach(request);
}

function asText() {
  const head = `Octave, ${new Date(talk.at).toLocaleDateString([], { year: 'numeric', month: 'long', day: 'numeric' })}, ${clock(talk.at)}`;
  const top = talk.recap ? [[talk.recap.title, ...talk.recap.points.map((x) => `• ${x}`)].join('\n')] : [];
  return [head, ...top, ...talk.entries.filter(kept).map((e) => [
    e.done ? `${clock(e.at)}  ${BY_ID[e.lang]?.name || otherName(e.lang || 'und')}: ${e.done}` : `${clock(e.at)}  (${e.clip.secs} s of sound, not written down yet)`,
    ...talk.targets.filter((id) => id !== e.lang && e.t[id]).map((id) => `  ${BY_ID[id].name}: ${e.t[id].text}`),
  ].join('\n'))].join('\n\n');
}
$('#share').addEventListener('click', async () => {
  if (!talk?.entries.some((e) => e.done)) return toast('Nothing to share yet.');
  const text = asText();
  try {
    if (navigator.share) return await navigator.share({ title: 'Octave transcript', text });
  } catch (error) { if (error.name === 'AbortError') return; }
  try { await navigator.clipboard.writeText(text); toast('Transcript copied.'); } catch { toast('Couldn’t copy the transcript.'); }
});

/* ---------- key, settings, installing ---------- */

function openSetup(message = '') {
  $('#installFirst').hidden = !(isApple && !isInstalled());
  $('#keyProblem').textContent = message;
  $('#saveKey span').textContent = talk ? 'Save and carry on' : 'Save and start';
  if (!$('#setup').open) $('#setup').showModal();
}
$('#paste').addEventListener('click', async () => {
  const input = $('#key');
  try { input.value = (await navigator.clipboard.readText()).trim(); $('#keyProblem').textContent = ''; } catch { input.focus(); }
});
$('#key').addEventListener('input', () => { $('#keyProblem').textContent = ''; });
$('#key').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); $('#saveKey').click(); } });
$('#saveKey').addEventListener('click', async () => {
  const key = $('#key').value.replace(/\s+/g, '');
  const button = $('#saveKey');
  if (!key) { $('#keyProblem').textContent = 'Paste your key first.'; return $('#key').focus(); }
  button.disabled = true;
  $('span', button).textContent = 'Checking…';
  const result = await checkKey(key);
  button.disabled = false;
  if (result !== 'ok') { openSetup(result === 'network' ? 'Can’t reach Google to check the key. Check your connection and try again.' : PROBLEM[result] || PROBLEM.key); return; }
  settings.key = key;
  settings.neon = '';
  save();
  $('#key').value = '';
  $('#setup').close();
  navigator.storage?.persist?.().catch(() => {});
  if (!talk) return begin();
  startEngine();
  if (phase === 'ended' && waiting(talk).length) return finish(talk);
  ear?.close?.();
  ear = null;
  talk.entries.forEach((e) => { e.lost = false; draw(e); request(e); });
  if (phase === 'paused') listen();
});

$('.sizes').innerHTML = [[0.86, 'Small', 14], [1, 'Medium', 18], [1.25, 'Large', 23], [1.55, 'Extra large', 28]]
  .map(([v, name, px]) => `<button role="radio" data-size="${v}" aria-label="${name}" style="font-size:${px}px">A</button>`).join('');
function drawSettings() {
  document.documentElement.style.setProperty('--size', settings.size);
  for (const b of $$('.sizes button')) b.setAttribute('aria-checked', Number(b.dataset.size) === settings.size);
  $('#early').checked = settings.early;
  $('#best').checked = settings.best;
  $('#bestState').textContent = settings.neon === 'yes' ? 'Reads the hard lines and the finished conversation. About a cent each time.' : 'Reads the hard lines. Google includes it with paid keys only; until then Octave uses the free models.';
  $('#openOffline').closest('.row').hidden = !possible();
  $('#offlineState').textContent = settings.heavy >= 2 || broken ? 'Switched off, because this device couldn’t run it' : settings.offline.length ? `${settings.offline.length > 4 ? `${settings.offline.length} languages` : named(settings.offline)} on this device` : 'Download languages to use Octave anywhere';
  $('#openOffline').textContent = settings.heavy >= 2 || broken ? 'Try again' : settings.offline.length ? 'Change' : 'Choose';
  $('#words').value = settings.words.join(', ');
  $('#version').textContent = `Version ${VERSION}`;
  $('#keyState').textContent = settings.key ? `Saved, ends in ${settings.key.slice(-4)}` : 'Not added yet';
  $('#changeKey').textContent = settings.key ? 'Remove' : 'Add';
  const row = $('#installRow');
  row.hidden = isInstalled() || !(isApple || prompt);
  $('#installHow').textContent = isApple ? 'In Safari: Share, then Add to Home Screen' : 'Opens full screen and works like any app';
  $('#install').hidden = row.hidden;
}
$('.sizes').addEventListener('click', (e) => { const s = Number(e.target.dataset.size); if (s) { settings.size = s; save(); drawSettings(); } });
$('#best').addEventListener('change', (e) => { settings.best = e.target.checked; save(); });
$('#words').addEventListener('change', (e) => {
  settings.words = [...new Set(e.target.value.split(/[,，、;\n]+/).map((w) => w.trim()).filter((w) => w && w.length < 60))].slice(0, 100);
  save();
  drawSettings();
});
$('#early').addEventListener('change', (e) => { settings.early = e.target.checked; save(); });
$('#changeKey').addEventListener('click', () => {
  if (settings.key) { settings.key = ''; settings.neon = ''; save(); drawSettings(); return; }
  $('#settings').close();
  openSetup();
});
$('#openSettings').addEventListener('click', () => { drawSettings(); $('#settings').showModal(); });

let prompt = null;
addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); prompt = e; drawSettings(); });
addEventListener('appinstalled', () => { prompt = null; drawSettings(); });
const install = async () => {
  if (!prompt) return $('#howInstall').showModal();
  prompt.prompt();
  await prompt.userChoice;
  prompt = null;
  drawSettings();
};
$('#install').addEventListener('click', install);

/* ---------- go ---------- */

drawTargets();
drawSettings();
drawNet();
if (noNet) { noNet = false; setNet(false); }
show('home');
settings.targets.forEach((id, n) => setTimeout(() => pickerStrings.pluck(LANGUAGES.findIndex((l) => l.id === id)), 350 + n * 160));

/* ---------- updating ---------- */

let registration = null;
let fresh = false; // a newer version is ready
let lookedAt = 0;
/** Change over to it, but never in the middle of something. */
function renew() {
  if (!fresh || phase !== 'idle' || document.querySelector('dialog[open]')) return;
  fresh = false;
  try { sessionStorage['octave.updated'] = 1; } catch { /* private browsing */ }
  location.reload();
}
async function look() {
  lookedAt = Date.now();
  await registration?.update().catch(() => {});
}
if ('serviceWorker' in navigator && location.protocol !== 'file:') {
  const had = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (had) { fresh = true; renew(); } });
  navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).then((it) => { registration = it; lookedAt = Date.now(); }).catch(() => {});
  document.addEventListener('visibilitychange', () => { if (!document.hidden && Date.now() - lookedAt > 10 * 60_000) look(); });
}
$('#update').addEventListener('click', async (e) => {
  const b = e.currentTarget;
  b.disabled = true;
  b.textContent = 'Checking…';
  await look();
  const coming = registration?.installing || registration?.waiting;
  if (coming) await until(() => fresh, 20_000);
  b.disabled = false;
  b.textContent = 'Check';
  if (fresh) return $('#settings').close();
  toast(navigator.onLine === false ? 'You’re offline. Connect and try again.' : 'You have the latest version.', 3000);
});
try { if (sessionStorage['octave.updated']) { delete sessionStorage['octave.updated']; toast(`Octave is up to date: version ${VERSION}.`, 3500); } } catch { /* private browsing */ }
