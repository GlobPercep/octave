import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { LANGUAGES, ORDER, detect, fromCode, guessLanguage, joinText } from '../js/languages.js';
import { Transcriber, SPEECH_MODELS, classify } from '../js/transcriber.js';
import { Translator, TEXT_MODELS, buildRequest, readLimit, readResponse, checkKey } from '../js/translator.js';
import { DEMO } from '../js/demo.js';

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (f, ms = 3000) => { const end = Date.now() + ms; while (!f()) { if (Date.now() > end) throw new Error(`Timed out: ${f}`); await wait(5); } };

/* ---------- languages ---------- */

test('codes from the recogniser map to the eight languages', () => {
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

test('pieces of speech join with a space only where the script uses one', () => {
  assert.equal(joinText('How are', 'you'), 'How are you');
  assert.equal(joinText('你好，', '请坐'), '你好，请坐');
  assert.equal(joinText('안녕', '하세요'), '안녕 하세요');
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
  assert.equal(s.sent[0].setup.inputAudioTranscription.languageCodes.length, 8);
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

/* ---------- translation ---------- */

const answer = (lines) => ({ ok: true, status: 200, json: async () => ({ candidates: [{ content: { parts: [{ text: JSON.stringify({ lines }) }] } }] }) });
const refusal = (status, error) => ({ ok: false, status, json: async () => ({ error }) });
const job = (id, more = {}) => ({ id, rev: 1, text: `line ${id}`, from: 'en', targets: ['zh', 'yue'], context: [], final: true, ...more });
function interpreter(fetch) {
  const log = { result: [], fail: [], error: [], calls: [] };
  const t = new Translator({ key: 'secret', onResult: (r) => log.result.push(r), onFail: (id) => log.fail.push(id), onError: (k) => log.error.push(k),
    fetch: async (url, init) => { const body = JSON.parse(init.body); const call = { url, init, body, count: body.contents[0].parts[0].text.split('Translate:\n')[1].split('\n').length }; log.calls.push(call); return fetch(call, log.calls.length); } });
  return { t, log };
}
const good = (c) => answer(Array.from({ length: c.count }, (_, i) => ({ n: i + 1, from: 'en', zh: `中${i}`, yue: `粵${i}` })));

test('one request asks for every language and never puts the key in the address', async () => {
  const { t, log } = interpreter(good);
  t.submit(job(1, { context: ['Korean: 안녕'] }));
  await until(() => log.result.length);
  const [{ url, init, body }] = log.calls;
  assert.ok(!url.includes('secret') && init.headers['x-goog-api-key'] === 'secret');
  assert.ok(url.includes(TEXT_MODELS[0]));
  assert.deepEqual(body.generationConfig.responseSchema.properties.lines.items.required, ['n', 'from', 'zh', 'yue']);
  assert.match(body.contents[0].parts[0].text, /안녕[\s\S]*Translate:\n1\. \(English\) line 1$/);
  assert.deepEqual(log.result[0].text, { zh: '中0', yue: '粵0' });
});

test('after a rate limit, waiting lines go out together', async () => {
  const { t, log } = interpreter((c, n) => (n === 1 ? refusal(429, { status: 'RESOURCE_EXHAUSTED', message: 'quota', details: [{ retryDelay: '0.1s' }] }) : good(c)));
  t.submit(job(1));
  await until(() => t.holdUntil > 0);
  t.holdUntil = Date.now() + 60;
  for (let i = 2; i <= 5; i++) t.submit(job(i));
  t.submit(job(9, { final: false }));
  await until(() => log.result.length === 5);
  assert.equal(log.calls.length, 2, 'five lines in one request, and no draft while limited');
  assert.equal(t.roomForPreview, false);
});

test('when a daily allowance ends, the next model carries on', async () => {
  const { t, log } = interpreter((c) => (c.url.includes(`${TEXT_MODELS[0]}:`) ? refusal(429, { message: 'quota', details: [{ violations: [{ quotaId: 'GenerateRequestsPerDayPerProjectPerModel-FreeTier' }] }] }) : good(c)));
  t.submit(job(1));
  await until(() => log.result.length === 1);
  assert.ok(log.calls[1].url.includes(TEXT_MODELS[1]));
  assert.deepEqual(readLimit({ error: { details: [{ retryDelay: '12.5s' }] } }), { wait: 12500, daily: false });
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

test('gives up on a line only after several tries', async () => {
  const { t, log } = interpreter(() => { t.holdUntil = 0; return answer([]); });
  t.submit(job(1));
  await until(() => log.fail.length === 1);
  assert.equal(log.calls.length, 4);
});

test('answers are matched by number, whatever their order', () => {
  const json = { candidates: [{ content: { parts: [{ text: '```json\n{"lines":[{"n":2,"en":"b"},{"n":1,"en":"a"}]}\n```' }] } }] };
  assert.deepEqual(readResponse(json, 2).map((l) => l.en), ['a', 'b']);
  assert.throws(() => readResponse({ promptFeedback: { blockReason: 'SAFETY' } }, 1), /SAFETY/);
});

test('Cantonese is asked for as spoken Cantonese', () => {
  assert.match(buildRequest([job(1)]).systemInstruction.parts[0].text, /yue: Cantonese .*never Standard Written Chinese/);
});

test('checking a key', async () => {
  assert.equal(await checkKey('a', async () => ({ ok: true })), 'ok');
  assert.equal(await checkKey('a', async () => refusal(400, { status: 'INVALID_ARGUMENT', message: 'API key not valid.' })), 'key');
  assert.equal(await checkKey('a', async () => { throw new TypeError('offline'); }), 'network');
});

test('installed copies will notice this version', () => {
  execFileSync(process.execPath, [new URL('../tools/stamp.mjs', import.meta.url).pathname, '--check']);
});
