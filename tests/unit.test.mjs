import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { LANGUAGES, ORDER, detect, fromCode, guessLanguage, joinText } from '../js/languages.js';
import { Transcriber, SPEECH_MODELS, classify } from '../js/transcriber.js';
import { Gemini, FAST, CAREFUL, HARD, NEON, checkKey, readLimit, untilReset } from '../js/gemini.js';
import { Translator, Reviewer, buildRequest, readRows } from '../js/translator.js';
import { correct, numberTrouble, numbersIn, wrongLanguage } from '../js/checks.js';
import { buildRecap } from '../js/recap.js';
import { Keeper, SCRIBE, LISTENERS, hear, toWav } from '../js/clips.js';
import { PHRASES, findPhrases } from '../js/phrases.js';
import { tooNoisy } from '../js/mic.js';
import { DEMO } from '../js/demo.js';

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (f, ms = 3000) => { const end = Date.now() + ms; while (!f()) { if (Date.now() > end) throw new Error(`Timed out: ${f}`); await wait(5); } };

/* ---------- languages ---------- */

test('codes from the recogniser map to the nine languages', () => {
  const pairs = { 'en-GB': 'en', 'cmn-Hans-CN': 'zh', 'zh-CN': 'zh', zh: 'zh', 'yue-Hant-HK': 'yue', yue: 'yue', 'zh-HK': 'yue', 'zh-TW': 'zh', 'fr-CA': 'fr', 'es-419': 'es', 'id-ID': 'id', in: 'id', 'ko-KR': 'ko', ja: 'ja', 'th-TH': 'th', und: null };
  for (const [code, id] of Object.entries(pairs)) assert.equal(fromCode(code), id, code);
});

test('without a code, every demo line is recognised from its text', () => {
  for (const { text } of DEMO) for (const id of ORDER) assert.equal(guessLanguage(text[id]), id, text[id]);
});

test('Cantonese text labelled as Mandarin is still Cantonese', () => {
  assert.equal(detect('cmn-Hans-CN', '佢哋喺邊度呀').lang, 'yue');
  assert.equal(detect('cmn-Hans-CN', '他们在哪里').lang, 'zh');
});

test('the demo has every line in every language', () => {
  assert.deepEqual(DEMO.map((d) => d.from).sort(), [...ORDER].sort());
  for (const d of DEMO) assert.deepEqual(Object.keys(d.text).sort(), [...ORDER].sort());
});

test('Thai letters are Thai, whatever the label says', () => {
  assert.deepEqual(detect('en-US', 'ขอบคุณ'), { lang: 'th', sure: true });
});

test('pieces of speech join with a space only where the script uses one', () => {
  assert.equal(joinText('How are', 'you'), 'How are you');
  assert.equal(joinText('你好，', '请坐'), '你好，请坐');
  assert.equal(joinText('안녕', '하세요'), '안녕 하세요');
  assert.equal(joinText('ขอ', 'น้ำ'), 'ขอน้ำ');
  assert.equal(joinText('', 'a'), 'a');
});

test('text colours are readable on white and on their tints', () => {
  const lum = (hex) => { const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
  const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m); return (x + 0.05) / (y + 0.05); };
  const mix = (hex, part) => `#${[1, 3, 5].map((i) => Math.round(parseInt(hex.slice(i, i + 2), 16) * part + 255 * (1 - part)).toString(16).padStart(2, '0')).join('')}`;
  for (const l of LANGUAGES) {
    assert.ok(ratio(l.ink, mix(l.hue, 0.17)) >= 4.5, `${l.id} badge ${ratio(l.ink, mix(l.hue, 0.17)).toFixed(2)}`);
    assert.ok(ratio('#0a1024', l.hue) >= 4.5, `${l.id} filled badge ${ratio('#0a1024', l.hue).toFixed(2)}`);
  }
});

/* ---------- resampling ---------- */

async function resample(rate, tone) {
  let Worklet;
  const sent = [];
  const scope = { sampleRate: rate, AudioWorkletProcessor: class { constructor() { this.port = { postMessage: (b) => sent.push(new Int16Array(b)) }; } }, registerProcessor: (_, c) => { Worklet = c; } };
  new Function(...Object.keys(scope), readFileSync(new URL('../js/pcm-worklet.js', import.meta.url), 'utf8'))(...Object.values(scope));
  const w = new Worklet();
  for (let i = 0; i < rate; i += 128) w.process([[Float32Array.from({ length: 128 }, (_, k) => 0.5 * Math.sin((2 * Math.PI * tone * (i + k)) / rate))]]);
  const all = sent.flatMap((s) => [...s]);
  const mid = all.slice(3200, 12800);
  return { chunks: sent.map((s) => s.length), total: all.length, loud: Math.sqrt(mid.reduce((n, v) => n + v * v, 0) / mid.length) / 32768, crossings: mid.filter((v, i) => i && mid[i - 1] < 0 && v >= 0).length / 0.6 };
}
for (const rate of [48000, 44100, 24000, 16000]) {
  test(`${rate} Hz becomes 16 kHz in 100 ms pieces, at the right pitch`, async () => {
    const r = await resample(rate, 1000);
    assert.ok(r.chunks.every((n) => n === 1600));
    assert.ok(r.total >= 14400 && r.total <= 16000, `${r.total}`);
    assert.ok(Math.abs(r.loud - 0.3535) < 0.01, `loudness ${r.loud}`);
    assert.ok(Math.abs(r.crossings - 1000) < 10, `pitch ${r.crossings}`);
  });
}
test('sound above the 16 kHz range is removed, not folded into speech', async () => {
  assert.ok((await resample(48000, 11000)).loud < 0.002);
});

/* ---------- live transcription ---------- */

class FakeSocket {
  static all = [];
  constructor(url) { this.url = url; this.readyState = 0; this.bufferedAmount = 0; this.sent = []; FakeSocket.all.push(this); queueMicrotask(() => { this.readyState = 1; this.onopen?.(); }); }
  send(s) { this.sent.push(JSON.parse(s)); FakeSocket.onSend?.(this, this.sent.at(-1)); }
  reply(o) { this.onmessage?.({ data: new TextEncoder().encode(JSON.stringify(o)).buffer }); }
  close(code = 1000, reason = '') { if (this.readyState === 3) return; this.readyState = 3; queueMicrotask(() => this.onclose?.({ code, reason })); }
  get audio() { return this.sent.filter((m) => m.realtimeInput?.audio); }
}
function ear(onSend) {
  FakeSocket.all = [];
  FakeSocket.onSend = onSend || ((s, m) => { if (m.setup) s.reply({ setupComplete: {} }); });
  const log = { interim: [], final: [], state: [], error: [] };
  const t = new Transcriber({ key: 'k', Socket: FakeSocket, onInterim: (...a) => log.interim.push(a), onFinal: (...a) => log.final.push(a), onState: (s) => log.state.push(s), onError: (...a) => log.error.push(a) });
  t.start();
  return { t, log, sockets: FakeSocket.all };
}
const sound = () => new Int16Array(1600).buffer;

test('sets up the session, sends sound and reads interim and finished text', async () => {
  const { t, log, sockets } = ear();
  t.push(sound()); // spoken before the connection is ready
  await until(() => log.state.includes('live'));
  t.push(sound());
  const [s] = sockets;
  assert.match(s.url, /^wss:\/\/generativelanguage\.googleapis\.com\/ws\/.*v1beta.*BidiGenerateContent\?key=k$/);
  assert.equal(s.sent[0].setup.model, `models/${SPEECH_MODELS[0]}`);
  assert.deepEqual(s.sent[0].setup.generationConfig.responseModalities, ['TEXT']);
  assert.equal(s.sent[0].setup.inputAudioTranscription.languageCodes.length, 9);
  assert.equal(s.audio.length, 2);
  assert.equal(s.audio[0].realtimeInput.audio.mimeType, 'audio/pcm;rate=16000');
  assert.equal(Buffer.from(s.audio[0].realtimeInput.audio.data, 'base64').length, 3200);
  s.reply({ serverContent: { interimInputTranscription: { text: '你好' } } });
  s.reply({ serverContent: { interimInputTranscription: { text: '你好嗎' } } });
  s.reply({ serverContent: { inputTranscription: { text: '你好嗎？', languageCode: 'yue-Hant-HK' } } });
  s.reply({ serverContent: { interimInputTranscription: { text: 'Fine' } } });
  await until(() => log.interim.length === 3);
  assert.equal(log.interim[0][0], log.final[0][0]);
  assert.notEqual(log.interim[2][0], log.final[0][0]);
  assert.deepEqual(log.final[0].slice(1), ['你好嗎？', 'yue-Hant-HK']);
  t.close();
  assert.equal(log.final[1][1], 'Fine', 'words without a finished version are kept');
});

test('reconnects after a drop and sends what was said meanwhile', async () => {
  const { t, log, sockets } = ear();
  await until(() => log.state.includes('live'));
  sockets[0].close(1006);
  await until(() => log.state.includes('reconnecting'));
  t.push(sound()); t.push(sound()); t.push(sound());
  await until(() => sockets.length === 2 && sockets[1].audio.length === 3);
  assert.equal(log.error.length, 0);
  t.close();
});

test('a connection that stops sending is replaced', async () => {
  const { t, log, sockets } = ear();
  await until(() => log.state.includes('live'));
  sockets[0].bufferedAmount = 1e6;
  t.push(sound());
  await until(() => sockets.length === 2 && sockets[1].audio.length === 1);
  t.close();
});

test('a new connection takes over when the old one is about to end, without losing words', async () => {
  const { t, log, sockets } = ear();
  await until(() => log.state.includes('live'));
  sockets[0].reply({ serverContent: { interimInputTranscription: { text: 'last words' } } });
  sockets[0].reply({ goAway: { timeLeft: '10s' } });
  await until(() => sockets.length === 2 && sockets[0].sent.at(-1).realtimeInput?.audioStreamEnd);
  t.push(sound());
  assert.equal(sockets[1].audio.length, 1);
  sockets[0].reply({ serverContent: { inputTranscription: { text: 'Last words.', languageCode: 'en-US' } } });
  await until(() => log.final.length === 1);
  assert.equal(log.final[0][1], 'Last words.');
  assert.ok(!log.state.includes('reconnecting'));
  t.close();
});

test('a refused key stops at once and says so', async () => {
  const { log, sockets } = ear((s, m) => { if (m.setup) s.close(1007, 'API key not valid. Please pass a valid API key.'); });
  await until(() => log.error.length);
  assert.equal(log.error[0][0], 'key');
  await wait(30);
  assert.equal(sockets.length, 1);
});

test('falls back to the older model, and to no language hints', async () => {
  const a = ear((s, m) => { if (m.setup) m.setup.model.endsWith(SPEECH_MODELS[1]) ? s.reply({ setupComplete: {} }) : s.close(1008, 'models/x is not found for API version v1beta'); });
  await until(() => a.log.state.includes('live'));
  a.t.close();
  const b = ear((s, m) => { if (m.setup) m.setup.inputAudioTranscription.languageCodes ? s.close(1007, 'Invalid value at setup.input_audio_transcription.language_codes') : s.reply({ setupComplete: {} }); });
  await until(() => b.log.state.includes('live'));
  b.t.close();
});

test('problems are told apart', () => {
  assert.equal(classify('User location is not supported for the API use.', 400), 'region');
  assert.equal(classify('API key not valid', 400), 'key');
  assert.equal(classify('Generative Language API has not been used in project 1 before or it is disabled.', 403), 'key');
  assert.equal(classify('You exceeded your current quota', 429), 'quota');
  assert.equal(classify('', 503), 'network');
  assert.equal(classify('Host generativelanguage.googleapis.com unreachable'), 'network');
});

test('a sentence cut off by a lost connection is heard again and stays one line', async () => {
  const { t, log, sockets } = ear();
  await until(() => log.state.includes('live'));
  for (let i = 0; i < 40; i++) t.push(sound());
  sockets[0].reply({ serverContent: { interimInputTranscription: { text: 'The train to' } } });
  await until(() => log.interim.length === 1);
  for (let i = 0; i < 10; i++) t.push(sound());
  sockets[0].close(1006);
  await until(() => sockets.length === 2 && sockets[1].audio.length > 0);
  assert.equal(sockets[1].audio.length, 30, 'two seconds before the first word, and everything since');
  assert.equal(log.final.length, 0);
  sockets[1].reply({ serverContent: { inputTranscription: { text: 'The train to Osaka leaves at nine.', languageCode: 'en-US' } } });
  await until(() => log.final.length === 1);
  assert.equal(log.final[0][0], log.interim[0][0], 'same line');
  t.close();
  assert.equal(log.final.length, 1);
});

test('words cut off by a lost connection are kept if they are not heard again', async () => {
  const { t, log, sockets } = ear();
  await until(() => log.state.includes('live'));
  sockets[0].reply({ serverContent: { interimInputTranscription: { text: 'Half a sentence' } } });
  await until(() => log.interim.length === 1);
  sockets[0].close(1006);
  await until(() => sockets.length === 2);
  t.close();
  assert.deepEqual(log.final.map((f) => f[1]), ['Half a sentence']);
});

test('clear speech without an answer starts a new connection, once', async () => {
  const { t, log, sockets } = ear();
  await until(() => log.state.includes('live'));
  for (let i = 0; i < 400; i++) t.push(sound(), 100);
  assert.equal(sockets.length, 1, 'a quiet room is not a fault');
  for (let i = 0; i < 125; i++) t.push(sound(), 3000);
  await until(() => sockets.length === 2 && sockets[1].audio.length);
  for (let i = 0; i < 300; i++) t.push(sound(), 3000);
  await wait(30);
  assert.equal(sockets.length, 2);
  t.close();
});

test('taught names go to the recogniser, and are left out if it refuses them', async () => {
  FakeSocket.all = [];
  FakeSocket.onSend = (s, m) => { if (m.setup) m.setup.inputAudioTranscription.customVocabulary ? s.close(1007, 'Invalid value at setup.input_audio_transcription.custom_vocabulary') : s.reply({ setupComplete: {} }); };
  const state = [];
  const t = new Transcriber({ key: 'k', words: ['Priyanka'], Socket: FakeSocket, onState: (s) => state.push(s) });
  t.start();
  await until(() => state.includes('live'));
  assert.deepEqual(FakeSocket.all.map((s) => s.sent[0].setup.inputAudioTranscription.customVocabulary), [['Priyanka'], undefined]);
  assert.equal(FakeSocket.all[1].sent[0].setup.inputAudioTranscription.languageCodes.length, 9);
  t.close();
});

test('background noise is told from a quiet room', () => {
  const talk = (floor) => Array.from({ length: 100 }, (_, i) => (i % 5 === 0 ? floor : 3000));
  assert.equal(tooNoisy(talk(60)), false);
  assert.equal(tooNoisy(talk(1500)), true);
  assert.equal(tooNoisy(talk(1500).slice(0, 40)), false, 'not before there is enough to go on');
  assert.equal(tooNoisy(Array(100).fill(40)), false, 'nobody is talking');
});

/* ---------- without a connection ---------- */

const pieces = (keeper, plan) => { let n = 0; for (const [count, level] of plan) for (let i = 0; i < count; i++) keeper.push(new Int16Array(1600).fill(++n).buffer, level); };
function keeper() {
  const log = { starts: 0, clips: [] };
  const k = new Keeper({ onStart: () => log.starts++, onClip: (s) => log.clips.push([s[0], s.length / 1600]) });
  k.start();
  return { k, log };
}

test('offline, speech is cut into lines, with a little sound before and after', () => {
  const { k, log } = keeper();
  pieces(k, [[20, 40], [15, 2000], [5, 60], [10, 1800], [20, 40], [1, 3000], [20, 40], [12, 2500]]);
  assert.deepEqual(log.clips, [[16, 5 + 15 + 5 + 10 + 4]], 'a breath does not end a line, a click is not one');
  k.stop();
  assert.equal(log.clips.length, 2, 'the last words are kept too');
  assert.equal(log.starts, 2);
});

test('offline, long speech is cut at its quietest moment and nothing is lost', () => {
  const { k, log } = keeper();
  pieces(k, [[235, 2000], [1, 300], [200, 2000]]);
  k.stop();
  assert.equal(log.clips.length, 2);
  assert.equal(log.clips[0][1] + log.clips[1][1], 436);
  assert.equal(log.clips[1][0], 236, 'the cut is at the quiet piece');
});

test('offline, a quiet voice in a quiet room is kept', () => {
  const { k, log } = keeper();
  pieces(k, [[30, 12], [20, 45], [20, 12]]);
  k.stop();
  assert.deepEqual(log.clips, [[26, 5 + 20 + 4]]);
});

test('offline in a noisy place, everything is kept', () => {
  const { k, log } = keeper();
  pieces(k, [[300, 1500]]);
  k.stop();
  assert.equal(log.clips.reduce((n, c) => n + c[1], 0), 300);
});

test('kept sound becomes a proper WAV file', () => {
  const wav = Buffer.from(toWav(Int16Array.from([1, -2, 300])), 'base64');
  assert.equal(wav.length, 50);
  assert.equal(wav.toString('latin1', 0, 4) + wav.toString('latin1', 8, 12), 'RIFFWAVE');
  assert.deepEqual([wav.readUInt32LE(24), wav.readUInt32LE(40), wav.readInt16LE(46)], [16000, 6, -2]);
});

const written = (part) => ({ ok: true, status: 200, json: async () => ({ candidates: [{ content: { parts: [part] } }] }) });
test('kept lines go to the specialist, and the ones it cannot do go to another model together', async () => {
  const seen = [];
  const gemini = new Gemini({ key: 'k', fetch: async (url, init) => {
    const body = JSON.parse(init.body);
    seen.push([modelOf(url), body.contents[0].parts.filter((p) => p.inlineData).length]);
    if (modelOf(url) !== SCRIBE) return written({ text: JSON.stringify({ lines: [{ n: 2, from: 'yue', text: '' }, { n: 1, from: 'th', text: 'ขอบคุณ' }] }) });
    return seen.length === 1 ? written({ audioTranscription: { text: 'Good morning.', languageCode: 'en-US' } }) : written({ text: '' });
  } });
  const found = await hear(gemini, [1, 2, 3].map(() => new Int16Array(1600)), ['Priyanka']);
  assert.deepEqual(found, [{ text: 'Good morning.', code: 'en-US' }, { text: 'ขอบคุณ', code: 'th' }, { text: '', code: 'yue' }]);
  assert.deepEqual(seen, [[SCRIBE, 1], [SCRIBE, 1], [SCRIBE, 1], [LISTENERS[0], 2]]);
});

test('when the connection goes, the recogniser hands over what it had not finished', async () => {
  const { t, log, sockets } = ear();
  await until(() => log.state.includes('live'));
  for (let i = 0; i < 30; i++) t.push(sound());
  sockets[0].reply({ serverContent: { interimInputTranscription: { text: 'The train' } } });
  await until(() => log.interim.length === 1);
  for (let i = 0; i < 10; i++) t.push(sound());
  const left = t.leave();
  assert.equal(left.id, log.interim[0][0]);
  assert.equal(left.sound.length, 30);
  assert.equal(log.final.length, 0, 'the half sentence is not written down as if it were whole');
  assert.equal(t.running, false);
});

test('every phrase is there in every language, in the right script', () => {
  const all = PHRASES.flatMap((g) => g.list);
  assert.ok(all.length > 65);
  for (const p of all) for (const id of ORDER) { assert.ok(p[id], `${p.en}: ${id}`); assert.equal(wrongLanguage(id, p[id]), false, p[id]); }
  assert.equal(new Set(all.map((p) => p.en)).size, all.length);
});

test('phrases are found by a word in either language or by topic', () => {
  const found = (q, langs) => findPhrases(q, langs).flatMap((g) => g.list.map((p) => p.en));
  assert.deepEqual(found('allerg peanut', ['th']), ['I’m allergic to peanuts.']);
  assert.ok(found('toilettes', ['fr']).includes('Where is the toilet?'));
  assert.ok(found('hopital', ['fr']).length, 'without accents');
  assert.ok(found('ห้องน้ำ', ['th']).length);
  assert.ok(found('emergency', ['ko']).includes('Help!'));
  assert.deepEqual(found('zzz', ['ko']), []);
});

/* ---------- checks without a model ---------- */

test('text in the wrong language is noticed, names and short words are not', () => {
  for (const { text } of DEMO) for (const id of ORDER) {
    assert.equal(wrongLanguage(id, text[id]), false, `${id}: ${text[id]}`);
    const other = id === 'yue' ? 'ko' : 'yue';
    assert.equal(wrongLanguage(other, text[id]), true, `${id} as ${other}: ${text[id]}`);
  }
  assert.equal(wrongLanguage('yue', '他们说这个东西在哪里买的？我不知道。'), true, 'Putonghua is not Cantonese');
  assert.equal(wrongLanguage('zh', '佢哋話呢樣嘢喺邊度買㗎？我唔知。'), true, 'Cantonese is not Putonghua');
  assert.equal(wrongLanguage('ja', 'Priyanka'), true);
  assert.equal(wrongLanguage('th', 'OK'), false);
});

test('numbers are read in every way they are written', () => {
  assert.deepEqual(numbersIn('1,200 / 1.200 / 1 200 / 1200'), [1200, 1200, 1200, 1200]);
  assert.deepEqual(numbersIn('15.50, 15,50'), [15.5, 15.5]);
  assert.deepEqual(numbersIn('3万5000円, 1.5만, 150 ribu, ２０'), [35000, 15000, 150000, 20]);
  assert.deepEqual(numbersIn('at 18:30 or 18h30'), [], 'clock times are left out');
});

test('a number that turned into another one is noticed, a different way of writing it is not', () => {
  assert.equal(numberTrouble('ราคา 1200 บาท', '12,000バーツです'), '1200 became 12000');
  assert.equal(numberTrouble('150 ribu', '150,000 rupiah'), '');
  assert.equal(numberTrouble('It is 50 dollars', 'Cinquante dollars'), '');
  assert.equal(numberTrouble('Room 1204 at 18:30', '1204号房，下午6:30'), '');
  assert.equal(numberTrouble('Call 0912-345-678', '打 0912 345 678'), '');
  assert.equal(numberTrouble('35,000 won', '3만 5천 원'), '');
});

test('only small corrections to words that are there are accepted', () => {
  assert.equal(correct('ขอข้าวผัดกู้จานนึง', 'กู้', 'กุ้ง'), 'ขอข้าวผัดกุ้งจานนึง');
  assert.equal(correct('We want a table for too.', 'too', 'two'), 'We want a table for two.');
  assert.equal(correct('Hello there', 'goodbye', 'x'), null);
  assert.equal(correct('Bananas have no kilsuki so trees cost more.', 'Bananas have no kilsuki so trees', 'Because there was no technology'), null);
  assert.equal(correct('Fine.', '', 'x'), null);
});

/* ---------- translation ---------- */

const answer = (lines) => ({ ok: true, status: 200, json: async () => ({ candidates: [{ content: { parts: [{ text: JSON.stringify({ lines }) }] } }] }) });
const refusal = (status, error) => ({ ok: false, status, json: async () => ({ error }) });
const perMinute = (n, wait = '30s') => ({ status: 'RESOURCE_EXHAUSTED', message: 'You exceeded your current quota', details: [{ violations: [{ quotaId: 'GenerateRequestsPerMinutePerProjectPerModel-FreeTier', quotaValue: String(n) }] }, { retryDelay: wait }] });
const perDay = { message: 'You exceeded your current quota, limit: 0', details: [{ violations: [{ quotaId: 'GenerateRequestsPerDayPerProjectPerModel-FreeTier' }] }] };
const modelOf = (url) => url.match(/models\/([^:]+):/)[1];
const never = (init) => new Promise((_, no) => init.signal.addEventListener('abort', () => no(new DOMException('x', 'AbortError'))));
const job = (id, more = {}) => ({ id, rev: 1, text: `line ${id}`, from: 'en', targets: ['zh', 'yue'], context: [], final: true, ...more });
const countOf = (body) => body.contents[0].parts[0].text.split(/(?:Translate|Check):\n/)[1].split('\n').filter((l) => /^\d+\./.test(l)).length;
function interpreter(fetch, words) {
  const log = { result: [], fail: [], error: [], calls: [] };
  const gemini = new Gemini({ key: 'secret', fetch: async (url, init) => { const body = JSON.parse(init.body); const call = { url, init, body, model: modelOf(url), count: countOf(body) }; log.calls.push(call); return fetch(call, log.calls.length); } });
  const t = new Translator({ gemini, words, onResult: (r) => log.result.push(r), onFail: (id) => log.fail.push(id), onError: (k) => log.error.push(k) });
  return { t, log, gemini };
}
const row = (i, more) => ({ n: i + 1, from: 'en', misheard: '', meant: '', sense: 'clear', zh: `中${i}`, yue: `粵${i}`, ...more });
const good = (c) => answer(Array.from({ length: c.count }, (_, i) => row(i)));

test('one request asks for every language and never puts the key in the address', async () => {
  const { t, log } = interpreter(good, () => ['Priyanka']);
  t.submit(job(1, { context: ['Korean: 안녕'] }));
  await until(() => log.result.length);
  const [{ url, init, body, model }] = log.calls;
  assert.ok(!url.includes('secret') && init.headers['x-goog-api-key'] === 'secret');
  assert.equal(model, FAST[0]);
  assert.deepEqual(body.generationConfig.responseSchema.properties.lines.items.required, ['n', 'from', 'misheard', 'meant', 'sense', 'zh', 'yue']);
  assert.match(body.contents[0].parts[0].text, /안녕[\s\S]*Translate:\n1\. \(English\) line 1$/);
  assert.match(body.systemInstruction.parts[0].text, /Priyanka/);
  assert.deepEqual(log.result[0].text, { zh: '中0', yue: '粵0' });
});

test('a model at its limit is passed over at once, and its limit is remembered', async () => {
  const { t, log, gemini } = interpreter((c) => (c.model === FAST[0] ? refusal(429, perMinute(15)) : good(c)));
  const at = Date.now();
  t.submit(job(1));
  await until(() => log.result.length === 1);
  assert.ok(Date.now() - at < 300, 'no waiting');
  assert.equal(log.calls[1].model, FAST[1]);
  t.submit(job(2));
  await until(() => log.result.length === 2);
  assert.equal(log.calls[2].model, FAST[1], 'the full one is not asked again yet');
  assert.equal(gemini.models.get(FAST[0]).perMinute, 15);
});

test('when a model dawdles the next one is asked, and the first answer wins', async () => {
  const gemini = new Gemini({ key: 'k', fetch: (url, init) => (modelOf(url) === FAST[0] ? never(init) : Promise.resolve(answer([row(0)]))) });
  const at = Date.now();
  const rows = await gemini.ask(FAST, {}, (j) => readRows(j, 1), { hedge: 60 });
  assert.equal(rows[0].zh, '中0');
  assert.ok(Date.now() - at < 500);
  assert.equal(gemini.free(FAST).at(-1), FAST[0], 'it goes to the back for a while');
});

test('an unreadable answer or a busy model leads to the next one', async () => {
  const seen = [];
  const gemini = new Gemini({ key: 'k', fetch: async (url) => { seen.push(modelOf(url)); return seen.length === 1 ? { ok: true, status: 200, json: async () => ({ candidates: [{ content: { parts: [{ text: '{"lines": [' }] } }] }) } : seen.length === 2 ? refusal(503, { message: 'high demand' }) : answer([row(0)]); } });
  await gemini.ask(FAST, {}, (j) => readRows(j, 1));
  assert.deepEqual(seen, FAST.slice(0, 3));
});

test('with every model at its limit, lines wait and then go out together', async () => {
  let shut = true;
  const { t, log } = interpreter((c) => (shut ? refusal(429, perMinute(0, '1.5s')) : good(c)));
  t.submit(job(1));
  await until(() => log.calls.length === FAST.length && t.holdUntil > Date.now());
  shut = false;
  for (let i = 2; i <= 5; i++) t.submit(job(i));
  t.submit(job(9, { final: false }));
  assert.equal(t.roomForPreview, false);
  await until(() => log.result.length === 5, 4000);
  assert.equal(log.calls.length, FAST.length + 1, 'five lines in one request, and no draft');
  assert.deepEqual(log.error, []);
});

test('Neon is used where the key includes it, and skipped for the day where it does not', async () => {
  const seen = [];
  const make = (paid) => new Gemini({ key: 'k', fetch: async (url) => { const m = modelOf(url); seen.push(m); return m === NEON && !paid ? refusal(429, perDay) : answer([row(0)]); } });
  const free = make(false);
  await free.ask(HARD, {}, (j) => readRows(j, 1));
  await free.ask(HARD, {}, (j) => readRows(j, 1));
  assert.deepEqual(seen, [NEON, CAREFUL[0], CAREFUL[0]]);
  assert.equal(free.access(NEON), 'no');
  seen.length = 0;
  const paid = make(true);
  await paid.ask(HARD, {}, (j) => readRows(j, 1));
  assert.deepEqual(seen, [NEON]);
  assert.equal(paid.access(NEON), 'yes');
  assert.ok(!FAST.includes(NEON) && !CAREFUL.includes(NEON), 'never for ordinary lines');
});

test('limits are read from the answer, and the day starts at midnight in California', () => {
  assert.deepEqual(readLimit({ error: perMinute(5, '12.5s') }), { wait: 12500, daily: false, perMinute: 5 });
  assert.equal(readLimit({ error: perDay }).daily, true);
  assert.equal(untilReset(Date.UTC(2026, 11, 30, 7, 0, 0)), 61 * 60_000);
});

test('a field in the wrong language is asked for once more, the rest is shown at once', async () => {
  const { t, log } = interpreter((c, n) => answer([row(0, n === 1 ? { zh: '佢哋話呢樣嘢喺邊度買㗎？' } : { zh: '他们说这个在哪儿买的？' })]));
  t.submit(job(1));
  await until(() => log.result.length === 2);
  assert.deepEqual(log.result.map((r) => r.text), [{ yue: '粵0' }, { zh: '他们说这个在哪儿买的？' }]);
  assert.match(log.calls[1].body.systemInstruction.parts[0].text, /Chinese \(Putonghua\) field was not in that language/);
});

test('a newer version of a line replaces the one still waiting', async () => {
  let release;
  const { t, log } = interpreter(async (c, n) => { if (n === 1) await new Promise((r) => { release = r; }); return good(c); });
  t.submit(job(1, { final: false }));
  t.submit(job(1, { rev: 2, final: false, text: 'older' }));
  t.submit(job(1, { rev: 3, text: 'newer' }));
  await until(() => log.calls.length === 2);
  release();
  await until(() => log.result.length === 2);
  assert.match(log.calls[1].body.contents[0].parts[0].text, /newer/);
});

test('gives up on a line only after several tries, and a refused key stops at once', async () => {
  const { t, log } = interpreter(() => { t.holdUntil = 0; return answer([{ n: 1 }]); });
  t.submit(job(1));
  await until(() => log.fail.length === 1);
  assert.equal(log.calls.length, 5);
  const b = interpreter(() => refusal(400, { status: 'INVALID_ARGUMENT', message: 'API key not valid.' }));
  b.t.submit(job(1));
  await until(() => b.log.error.length);
  assert.deepEqual([b.log.error, b.log.calls.length], [['key'], 1]);
});

test('answers are matched by number, whatever their order', () => {
  const json = { candidates: [{ content: { parts: [{ text: '```json\n{"lines":[{"n":2,"en":"b"},{"n":1,"en":"a"}]}\n```' }] } }] };
  assert.deepEqual(readRows(json, 3).map((l) => l?.en), ['a', 'b', undefined]);
  assert.throws(() => readRows({ promptFeedback: { blockReason: 'SAFETY' } }, 1), /SAFETY/);
});

test('Cantonese is asked for as spoken Cantonese', () => {
  assert.match(buildRequest([job(1)]).systemInstruction.parts[0].text, /yue: Cantonese .*never Standard Written Chinese/);
});

/* ---------- the second reader ---------- */

function second(fetch, more) {
  const log = { read: [], calls: [] };
  const gemini = new Gemini({ key: 'k', fetch: async (url, init) => { const c = { model: modelOf(url), body: JSON.parse(init.body) }; log.calls.push(c); return fetch(c, log.calls.length); } });
  const r = new Reviewer({ gemini, onRead: (line, found) => log.read.push([line.id, found]), pause: 60, spacing: 80, ...more });
  return { r, log };
}
const seenLine = (id, more) => ({ id, rev: 1, from: 'fr', text: `phrase ${id}`, t: { en: `phrase ${id}` }, ...more });

test('lines are read again together after a pause, and only wrong ones come back changed', async () => {
  const { r, log } = second(() => answer([{ n: 2, misheard: '', meant: '', en: 'better' }]));
  r.add(seenLine(1)); r.add(seenLine(2)); r.add(seenLine(3));
  await until(() => log.read.length === 3);
  assert.equal(log.calls.length, 1);
  assert.equal(log.calls[0].model, CAREFUL[0]);
  assert.deepEqual(log.read.map(([id, found]) => [id, found?.en]), [[1, undefined], [2, 'better'], [3, undefined]]);
  assert.match(log.calls[0].body.contents[0].parts[0].text, /1\. \(French\) phrase 1\n {3}en: phrase 1/);
});

test('a line that already looks wrong goes to the best model, unless that is switched off', async () => {
  for (const best of [true, false]) {
    const { r, log } = second(() => answer([]), { best: () => best, pause: 60_000 });
    r.add(seenLine(1, { why: 'the numbers do not match: 1200 became 12000' }));
    await until(() => log.read.length === 1);
    assert.equal(log.calls[0].model, best ? NEON : CAREFUL[0]);
    assert.match(log.calls[0].body.systemInstruction.parts[0].text, /line 1, the numbers do not match: 1200 became 12000/);
  }
});

test('the hurry at the end of a conversation does not last into the next part', async () => {
  const { r, log } = second(() => answer([]), { pause: 60_000 });
  r.add(seenLine(1));
  r.flush();
  await until(() => log.read.length === 1 && r.idle);
  r.add(seenLine(2));
  await wait(400);
  assert.equal(log.calls.length, 1, 'the next line waits for company again');
  r.close();
});

test('if the second reader is out of reach the quick answers stand', async () => {
  const { r, log } = second(() => { throw new TypeError('offline'); });
  r.add(seenLine(1));
  await until(() => log.calls.length >= CAREFUL.length * 2 && r.idle);
  await wait(200);
  assert.equal(log.read.length, 0);
  assert.equal(log.calls.length, CAREFUL.length * 2);
});

test('the summary names speakers by language and drops the oldest lines of a very long talk', () => {
  const body = buildRecap(Array.from({ length: 900 }, (_, i) => ({ lang: 'th', text: `line ${i} ${'x'.repeat(40)}` })), 'en');
  assert.match(body.systemInstruction.parts[0].text, /Never write "I"/);
  assert.ok(body.contents[0].parts[0].text.length <= 24_000 && /line 899/.test(body.contents[0].parts[0].text));
});

test('checking a key', async () => {
  assert.equal(await checkKey('a', async () => ({ ok: true })), 'ok');
  assert.equal(await checkKey('a', async () => refusal(400, { status: 'INVALID_ARGUMENT', message: 'API key not valid.' })), 'key');
  assert.equal(await checkKey('a', async () => { throw new TypeError('offline'); }), 'network');
});

test('installed copies will notice this version', () => {
  execFileSync(process.execPath, [new URL('../tools/stamp.mjs', import.meta.url).pathname, '--check']);
});
