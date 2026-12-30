import { LANGUAGES, BY_ID, detect, joinText, otherName } from './languages.js';
import { Mic } from './mic.js';
import { Transcriber } from './transcriber.js';
import { Translator, checkKey } from './translator.js';
import { PickerStrings, OctaveWave } from './strings.js';
import { DemoTranscriber } from './demo.js';
import { loadSettings, saveSettings, saveTalk, getTalk, deleteTalk, listTalks } from './store.js';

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

if (!Array.isArray(settings.targets)) {
  const mine = (navigator.languages || []).map((c) => detect(c, '').lang).find((l) => BY_ID[l]) || 'en';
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

for (const d of $$('dialog')) d.addEventListener('click', (e) => { if (e.target === d) d.close(); });

$('.mark').innerHTML = LANGUAGES.map((l, i) => {
  const place = (i - 3.5) / 3.5;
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

function drawTargets() {
  const on = new Set(settings.targets);
  for (const b of $$('.pick, .chip')) b.setAttribute('aria-pressed', on.has(b.dataset.id));
  for (const b of $$('.bloom i')) b.classList.toggle('on', on.has(b.dataset.id));
  for (const f of [pickerStrings, wave, seam]) f.on = on;
  $('#start').disabled = !on.size;
  $('#start span').textContent = on.size ? 'Start listening' : 'Choose a language';
  $('#openLangs').innerHTML = settings.targets.map((id) => `<i style="--hue:${BY_ID[id].hue}"></i>`).join('') + icon('plus');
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
let translator = null;
let phase = 'idle'; // connecting | live | reconnecting | paused | ended
const byUid = new Map();

const wordsOf = (e) => joinText(e.done, e.live);
const ENDED = /[.!?。！？…]["'”’」』）)]*$/;

function newTalk(demo = false) {
  talk = { id: Date.now(), at: Date.now(), targets: settings.targets, entries: [], demo };
  byUid.clear();
  $('#talk').replaceChildren();
  following = true;
}

function entryFor(uid, text, code) {
  const known = byUid.get(uid);
  if (known) return known;
  const { lang, sure } = detect(code, text);
  const last = talk.entries.at(-1);
  // The recogniser cuts at short breaths. Carry on the same line if the sentence was not finished.
  const carriesOn = last && !last.live && Date.now() - last.heard < 1600 && last.done.length < 220 && !ENDED.test(last.done) && last.lang === lang;
  const entry = carriesOn ? last : { id: talk.entries.length, at: Date.now(), lang, sure, done: '', live: '', heard: 0, rev: 0, finalRev: 0, shown: 0, t: {}, lost: false, draftAt: 0, draftOf: 0 };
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
  e.lost = false;
  byUid.delete(uid);
  if (ready) setTimeout(() => { e.t = Object.fromEntries(Object.entries(ready).map(([k, v]) => [k, { text: v, rev: e.finalRev }])); draw(e); drawFace(); }, 420);
  else request(e);
  draw(e);
  drawFace();
  keep();
}

const context = (e) => talk.entries.slice(Math.max(0, e.id - 4), e.id).map((x) => `${BY_ID[x.lang]?.english || 'Someone'}: ${wordsOf(x)}`);
const missing = (e) => settings.targets.filter((id) => !(e.sure && id === e.lang) && e.t[id]?.rev !== e.finalRev);

/** Translate a finished line into every chosen language it does not have yet. */
function request(e) {
  if (!translator || !e.done || e.live) return;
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

function onResult(owner, { id, rev, final, from, text }) {
  if (talk !== owner) return;
  const e = talk.entries[id];
  if (!e || (final ? rev !== e.finalRev : rev < e.finalRev || rev < e.shown)) return;
  e.shown = rev;
  if (!e.sure && BY_ID[from]) { e.lang = from; if (final) e.sure = true; }
  for (const [lang, value] of Object.entries(text)) e.t[lang] = { text: value, rev, early: !final };
  draw(e);
  drawFace();
  if (final) keep();
}

function startTranslator() {
  translator?.close();
  const owner = talk;
  translator = new Translator({
    key: settings.key,
    onResult: (r) => onResult(owner, r),
    onFail: (id, rev) => { const e = talk === owner && talk.entries[id]; if (e && rev === e.finalRev) { e.lost = true; draw(e); } },
    onError: (kind) => { if (talk === owner) problem(kind); },
  });
}

/* ---------- drawing the conversation ---------- */

let following = true;
const scroll = $('#scroll');
scroll.addEventListener('scroll', () => {
  following = scroll.scrollHeight - scroll.scrollTop - scroll.clientHeight < 90;
  $('#latest').hidden = following || phase === 'ended';
}, { passive: true });
$('#latest').addEventListener('click', () => { following = true; scroll.scrollTo({ top: scroll.scrollHeight, behavior: 'smooth' }); });

function draw(e) {
  if (!e.el) {
    e.el = make('article', 'turn', `<div class="lineup said"><span class="badge"></span><p class="text"><span></span><span class="live"></span></p><time title="${clock(e.at)}">${shortClock(e.at)}</time></div><div class="outs"></div>`);
    e.outs = {};
    $('#talk').append(e.el);
  }
  const said = $('.said', e.el);
  const lang = BY_ID[e.lang];
  tint(said, e.lang);
  $('.badge', said).textContent = lang?.badge || (e.lang ? e.lang.slice(0, 3).toUpperCase() : '···');
  $('.badge', said).title = lang?.english || (e.lang ? otherName(e.lang) : 'Unknown language');
  const text = $('.text', said);
  text.lang = lang?.tag || e.lang || '';
  text.children[0].textContent = e.done;
  text.children[1].textContent = e.live ? joinText(e.done, e.live).slice(e.done.length) : '';

  const wanted = talk.targets.filter((id) => id !== e.lang);
  e.el.classList.toggle('plain', !wanted.length);
  for (const id of Object.keys(e.outs)) if (!wanted.includes(id)) { e.outs[id].remove(); delete e.outs[id]; }
  wanted.forEach((id, i) => {
    let line = e.outs[id];
    if (!line) {
      line = e.outs[id] = make('div', 'lineup into', `<span class="badge" title="${BY_ID[id].english}">${BY_ID[id].badge}</span><p class="text" lang="${BY_ID[id].tag}"></p><button class="say" aria-label="Hear it in ${BY_ID[id].english}">${icon('say')}</button>`);
      tint(line, id);
      $('.say', line).addEventListener('click', (ev) => say(ev.currentTarget, e.t[id]?.text, id));
    }
    const box = $('.outs', e.el);
    if (box.children[i] !== line) box.insertBefore(line, box.children[i] || null);
    const got = e.t[id];
    const body = $('.text', line);
    const state = got ? 'text' : e.lost ? 'lost' : phase === 'ended' && !translator ? 'none' : 'wait';
    line.hidden = state === 'none' || (state === 'wait' && !e.done);
    line.classList.toggle('early', !!got && (got.early || got.rev !== e.finalRev || !!e.live));
    line.classList.toggle('wait', state === 'wait');
    line.classList.toggle('lost', state === 'lost');
    if (state === 'text') { if (body.textContent !== got.text || body.children.length) body.textContent = got.text; }
    else if (line.dataset.state !== state) {
      if (state === 'wait') body.innerHTML = '<i></i><i></i><i></i>';
      if (state === 'lost') {
        body.innerHTML = 'Not translated. <button>Try again</button>';
        $('button', body).addEventListener('click', () => { e.lost = false; if (!translator) startTranslator(); draw(e); request(e); });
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
function say(button, text, id) {
  if (!('speechSynthesis' in window)) return toast('This device can’t read aloud.');
  const again = speaking === button;
  hush();
  if (again || !text) return;
  const voice = voiceFor(id);
  if (voice === null) return toast(`This device has no ${BY_ID[id].english} voice. You can add one in its accessibility settings, under spoken content.`, 6000);
  const u = new SpeechSynthesisUtterance(text);
  u.lang = voice?.lang || BY_ID[id].voices[0];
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

/* ---------- listening ---------- */

const LABEL = { connecting: 'Connecting…', live: 'Listening', reconnecting: 'Reconnecting…', paused: 'Paused' };
function setPhase(next) {
  phase = next;
  const on = next === 'connecting' || next === 'live' || next === 'reconnecting';
  wave.alive = seam.alive = on;
  views.live.classList.toggle('reading', next === 'ended');
  $('#back').hidden = next !== 'ended';
  $('#status').textContent = next === 'ended' ? new Date(talk.at).toLocaleDateString([], { month: 'short', day: 'numeric' }) + ', ' + clock(talk.at)
    : talk?.demo ? 'Demo' : LABEL[next] || '';
  for (const b of $$('.play')) { b.innerHTML = icon(on ? 'pause' : 'mic'); b.setAttribute('aria-label', on ? 'Pause' : 'Keep listening'); }
  if (talk && !talk.entries.length) {
    $('#hush').textContent = next === 'live' ? 'Go ahead, speak. Your words and their translations appear here.' : next === 'connecting' ? 'Getting ready. You can already speak.' : '';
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

let hangUpLater;
async function listen() {
  clearTimeout(hangUpLater);
  hush();
  mic?.stop();
  mic = new Mic({ onChunk: (b) => ear?.push?.(b), onLost: regain });
  wave.source = seam.source = () => { mic?.sample(); return mic || { level: 0 }; };
  const mine = mic;
  setPhase(ear?.running ? 'live' : 'connecting');
  if (!ear?.running) {
    ear = new Transcriber({
      key: settings.key, onInterim, onFinal,
      onState: (s) => { if (phase !== 'paused' && phase !== 'ended') setPhase(s); },
      onError: (kind) => problem(kind),
    });
    ear.start();
  }
  if (!translator) startTranslator();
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
  if (!settings.key) return openSetup();
  listen();
}

/** The microphone stopped by itself: a phone call, another app, or time in the background. */
let regaining = false;
async function regain() {
  if (regaining || document.hidden || talk?.demo || !['live', 'connecting', 'reconnecting'].includes(phase)) return;
  regaining = true;
  const old = mic;
  old?.stop();
  mic = new Mic({ onChunk: old.onChunk, onLost: regain });
  try { await mic.start(); } catch (error) { pause(); toast('Paused while you were away. Tap the button to carry on.'); }
  regaining = false;
}

async function end() {
  hush();
  clearTimeout(hangUpLater);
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
  setPhase('ended');
  show('live');
  scroll.scrollTop = 0;
  await keep(true);
}

function goHome() {
  hush();
  translator?.close();
  translator = null;
  ear?.close?.();
  ear = null;
  talk = null;
  phase = 'idle';
  sleepAgain();
  show('home');
  drawTargets();
}

$('#start').addEventListener('click', () => {
  if (!settings.key) return openSetup();
  begin();
});
function begin() {
  newTalk();
  show('live');
  listen();
}
$('#demo').addEventListener('click', () => {
  newTalk(true);
  ear = new DemoTranscriber({ onInterim, onFinal, onEnd: () => { if (talk?.demo) { setPhase('paused'); $('#status').textContent = 'End of demo'; ear.i = 0; } } });
  wave.source = seam.source = () => { ear?.sample?.(); return ear?.bands ? ear : { level: 0 }; };
  show('live');
  setPhase('live');
  $('#hush').textContent = 'Eight friends order dinner, each in their own language.';
  ear.start();
});
$('#toggle').addEventListener('click', toggle);
$('#toggleFace').addEventListener('click', toggle);
$('#end').addEventListener('click', end);
$('#back').addEventListener('click', goHome);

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
  setTimeout(() => { if (mic && !mic.alive) regain(); }, 400);
});
addEventListener('online', () => ear?.nudge?.());

/* ---------- face to face ---------- */

const HELLO = { en: 'You can speak now', zh: '您可以讲话了', yue: '可以講嘢喇', fr: 'Vous pouvez parler', es: 'Ya puede hablar', id: 'Silakan bicara', ko: '이제 말씀하세요', ja: 'どうぞお話しください' };
const halves = [$('.far'), $('.near')];
for (const [i, half] of halves.entries()) {
  const select = $('select', half);
  select.innerHTML = LANGUAGES.map((l) => `<option value="${l.id}">${l.name}</option>`).join('');
  select.addEventListener('change', () => {
    const pair = [...settings.pair];
    if (pair[1 - i] === select.value) pair[1 - i] = pair[i];
    pair[i] = select.value;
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
$('#openFace').addEventListener('click', () => {
  const [far, near] = settings.pair || [];
  const mine = near && settings.targets.includes(near) ? near : settings.targets[0];
  const heard = talk.entries.map((e) => e.lang).reverse().find((l) => BY_ID[l] && l !== mine);
  const theirs = far && far !== mine && settings.targets.includes(far) ? far : settings.targets.find((l) => l !== mine) || heard || (mine === 'en' ? 'zh' : 'en');
  show('face');
  setPair([theirs, mine]);
});
$('#closeFace').addEventListener('click', () => { show('live'); talk.entries.forEach(draw); });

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

let keepTimer;
function keep(now = false) {
  clearTimeout(keepTimer);
  if (!talk || talk.demo || !talk.entries.some((e) => e.done)) return;
  const data = {
    id: talk.id, at: talk.at, targets: talk.targets,
    entries: talk.entries.filter((e) => e.done).map((e) => ({ at: e.at, lang: e.lang, text: e.done, t: Object.fromEntries(Object.entries(e.t).filter(([, v]) => v.rev === e.finalRev).map(([k, v]) => [k, v.text])) })),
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
    open.children[0].textContent = t.entries[0].text;
    open.children[0].lang = BY_ID[t.entries[0].lang]?.tag || '';
    open.children[1].textContent = `${new Date(t.at).toLocaleDateString([], { month: 'short', day: 'numeric' })}, ${clock(t.at)} · ${t.entries.length} ${t.entries.length === 1 ? 'line' : 'lines'}`;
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
  talk = { ...talk, id: data.id, at: data.at, targets: data.targets };
  talk.entries = data.entries.map((e, i) => ({ id: i, at: e.at, lang: e.lang, sure: true, done: e.text, live: '', heard: 0, rev: 1, finalRev: 1, shown: 1, lost: false,
    t: Object.fromEntries(Object.entries(e.t).map(([k, v]) => [k, { text: v, rev: 1 }])) }));
  translator = null;
  following = false;
  setPhase('ended');
  show('live');
  talk.entries.forEach(draw);
  scroll.scrollTop = 0;
}

function asText() {
  const head = `Octave, ${new Date(talk.at).toLocaleDateString([], { year: 'numeric', month: 'long', day: 'numeric' })}, ${clock(talk.at)}`;
  return [head, ...talk.entries.filter((e) => e.done).map((e) => [
    `${clock(e.at)}  ${BY_ID[e.lang]?.name || otherName(e.lang || 'und')}: ${e.done}`,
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
  save();
  $('#key').value = '';
  $('#setup').close();
  navigator.storage?.persist?.().catch(() => {});
  if (!talk) return begin();
  startTranslator();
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
  $('#keyState').textContent = settings.key ? `Saved, ends in ${settings.key.slice(-4)}` : 'Not added yet';
  $('#changeKey').textContent = settings.key ? 'Remove' : 'Add';
  const row = $('#installRow');
  row.hidden = isInstalled() || !(isApple || prompt);
  $('#installHow').textContent = isApple ? 'In Safari: Share, then Add to Home Screen' : 'Opens full screen and works like any app';
  $('#install').hidden = row.hidden;
}
$('.sizes').addEventListener('click', (e) => { const s = Number(e.target.dataset.size); if (s) { settings.size = s; save(); drawSettings(); } });
$('#early').addEventListener('change', (e) => { settings.early = e.target.checked; save(); });
$('#changeKey').addEventListener('click', () => {
  if (settings.key) { settings.key = ''; save(); drawSettings(); return; }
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
show('home');
settings.targets.forEach((id, n) => setTimeout(() => pickerStrings.pluck(LANGUAGES.findIndex((l) => l.id === id)), 350 + n * 160));
if ('serviceWorker' in navigator && location.protocol !== 'file:') navigator.serviceWorker.register('sw.js').catch(() => {});
