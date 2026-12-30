// The whole app in a real browser, with a simulated microphone and stand-ins for Google's two services.
import { describe, test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execSync } from 'node:child_process';
import { cpSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { createHash } from 'node:crypto';
import { tmpdir } from 'node:os';
import { gzipSync } from 'node:zlib';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { serve } from '../tools/serve.mjs';

const require = createRequire(import.meta.url);
let playwright;
try { playwright = require('playwright'); } catch { playwright = require(`${execSync('npm root -g').toString().trim()}/playwright`); }

let browser, site;
before(async () => {
  site = await serve();
  browser = await playwright.chromium.launch({ args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--autoplay-policy=no-user-gesture-required'] });
});
after(async () => { await browser?.close(); site?.server.close(); });

const SAY = { zh: '普通话译文', yue: '廣東話譯文', en: 'English translation', fr: 'Traduction française', es: 'Traducción', id: 'Terjemahan', ko: '번역문', ja: '翻訳文', th: 'คำแปล' };

async function open({ key = 'good-key-1234', size = { width: 390, height: 844 }, targets, settings, permissions = ['microphone'], translate, review, recap, setup, scribe, at } = {}) {
  const context = await browser.newContext({ viewport: size, permissions, locale: 'en-US' });
  context.setDefaultTimeout(12000);
  const page = await context.newPage();
  const google = { sockets: [], texts: [], reviews: [], recaps: [], heard: [], errors: [] };
  page.on('pageerror', (e) => google.errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) google.errors.push(m.text()); });
  if (key) await page.addInitScript(([k, t, more]) => { if (!localStorage['octave.settings']) localStorage['octave.settings'] = JSON.stringify({ key: k, ...(t && { targets: t }), ...more }); }, [key, targets, settings]);
  await page.addInitScript(() => { navigator.share = async (d) => { window.shared = d; }; });
  await page.routeWebSocket(/generativelanguage/, (ws) => {
    const s = { ws, audio: 0, bytes: 0, ended: 0, open: true, say: (text, code) => ws.send(JSON.stringify({ serverContent: { inputTranscription: { text, languageCode: code } } })), hear: (text) => ws.send(JSON.stringify({ serverContent: { interimInputTranscription: { text } } })) };
    google.sockets.push(s);
    ws.onClose(() => { s.open = false; });
    ws.onMessage((raw) => {
      const m = JSON.parse(raw);
      if (m.setup) { s.setup = m.setup; return setup ? setup(s) : ws.send(JSON.stringify({ setupComplete: {} })); }
      if (m.realtimeInput.audio) { s.audio++; s.bytes = Buffer.from(m.realtimeInput.audio.data, 'base64').length; s.loud ||= Buffer.from(m.realtimeInput.audio.data, 'base64').some((b) => b !== 0); }
      if (m.realtimeInput.audioStreamEnd) s.ended++;
    });
  });
  await page.route(/generativelanguage\.googleapis\.com\/v1beta/, async (route) => {
    const headers = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };
    const request = route.request();
    if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers });
    if (request.method() === 'GET') {
      const ok = (await request.headerValue('x-goog-api-key')).startsWith('good');
      return route.fulfill({ status: ok ? 200 : 400, headers, json: ok ? { models: [] } : { error: { status: 'INVALID_ARGUMENT', message: 'API key not valid. Please pass a valid API key.' } } });
    }
    const body = request.postDataJSON();
    const reply = (value) => route.fulfill({ headers, json: { candidates: [{ content: { parts: [{ text: JSON.stringify(value) }] } }] } });
    body.model = request.url().match(/models\/([^:]+):/)[1];
    if (body.model === 'gemini-transcribe-1') { google.heard.push(body); return route.fulfill({ headers, json: { candidates: [{ content: { parts: [{ text: scribe?.(google.heard.length) ?? `Kept line ${google.heard.length}.` }] } }] } }); }
    const asked = body.generationConfig.responseSchema.properties;
    if (body.model === 'gemini-4-neon') return route.fulfill({ status: 429, headers, json: { error: { status: 'RESOURCE_EXHAUSTED', message: 'Quota exceeded, limit: 0, model: gemini-4-neon', details: [{ violations: [{ quotaId: 'GenerateContentInputTokensPerModelPerDay-FreeTier' }] }] } } });
    if (asked.points) { google.recaps.push(body); return reply(recap || { title: 'A short talk', points: ['Meet at nine.'] }); }
    if (!asked.lines.items.properties.sense) { google.reviews.push(body); return reply({ lines: review?.(body) || [] }); }
    google.texts.push(body);
    if (translate) { const r = translate(body, google.texts.length); if (r) return route.fulfill({ headers, ...r }); }
    const fields = body.generationConfig.responseSchema.properties.lines.items.required.slice(5);
    const count = body.contents[0].parts[0].text.split('Translate:\n')[1].split('\n').length;
    const lines = Array.from({ length: count }, (_, i) => ({ n: i + 1, from: 'en', ...Object.fromEntries(fields.map((f) => [f, SAY[f]])) }));
    return reply({ lines });
  });
  await page.goto(at || site.url);
  const heard = async (n = 0) => { const end = Date.now() + 8000; while (!(google.sockets[n]?.audio > 3)) { if (Date.now() > end) throw new Error('No sound reached the service'); await page.waitForTimeout(40); } return google.sockets[n]; };
  const done = async () => { assert.deepEqual(google.errors, []); await context.close(); };
  return { page, google, heard, done, context };
}
const text = (page, sel) => page.locator(sel).allInnerTexts();

// A microphone that speaks when told to.
const voice = (page) => page.addInitScript(() => {
  navigator.mediaDevices.getUserMedia = async () => {
    const ctx = new AudioContext();
    const out = ctx.createMediaStreamDestination();
    const [tone, loud, hiss, soft] = [ctx.createOscillator(), ctx.createGain(), ctx.createOscillator(), ctx.createGain()];
    loud.gain.value = 0; soft.gain.value = 0.0008; hiss.frequency.value = 900;
    tone.connect(loud).connect(out); hiss.connect(soft).connect(out); tone.start(); hiss.start();
    window.talk = async (ms) => { loud.gain.value = 0.3; await new Promise((r) => setTimeout(r, ms)); loud.gain.value = 0; await new Promise((r) => setTimeout(r, 1500)); };
    return out.stream;
  };
});
const clipsLeft = (page) => page.evaluate(() => new Promise((r) => { const o = indexedDB.open('octave'); o.onsuccess = () => { const c = o.result.transaction('clips').objectStore('clips').count(); c.onsuccess = () => { o.result.close(); r(c.result); }; }; }));

describe('the app', { concurrency: 4 }, () => {

test('first run: choose languages, connect a key, speak, read translations', async () => {
  const { page, google, heard, done } = await open({ key: '' });
  await page.click('.pick[data-id=yue]');
  assert.equal(await page.getAttribute('.pick[data-id=yue]', 'aria-pressed'), 'true');
  await page.click('#start');
  await page.waitForSelector('#setup[open]');
  await page.fill('#key', 'bad');
  await page.click('#saveKey');
  await page.waitForFunction(() => /didn’t accept/.test(document.querySelector('#keyProblem').textContent));
  await page.fill('#key', ' good-key-1234\n');
  await page.click('#saveKey');
  const s = await heard();
  assert.equal(s.bytes, 3200);
  // The simulated microphone beeps once a second.
  for (let i = 0; i < 60 && !s.loud; i++) await page.waitForTimeout(50);
  assert.ok(s.loud, 'the sound is not silence');
  await page.waitForFunction(() => document.querySelector('#status').textContent === 'Listening');
  s.hear('How long');
  s.hear('How long are you staying in Jakarta');
  await page.waitForSelector('.said .live:text("Jakarta")');
  await page.waitForSelector('.into.early');
  s.say('How long are you staying in Jakarta?', 'en-US');
  await page.waitForFunction(() => document.querySelectorAll('.into:not(.early):not(.wait)').length === 2);
  assert.deepEqual(await text(page, '.into .text'), [SAY.zh, SAY.yue], 'English is not repeated for an English speaker');
  assert.equal(await page.getAttribute('.into .text >> nth=1', 'lang'), 'zh-Hant-HK');
  assert.ok(!JSON.stringify(google.texts).includes('good-key'));
  await done();
});

test('a conversation: two languages, a sentence cut by a breath, a new language, sharing, saving', async () => {
  const { page, google, heard, done } = await open({ targets: ['en', 'zh'] });
  await page.click('#start');
  const s = await heard();
  s.say('你们住在哪里？', 'cmn-Hans-CN');
  s.say('We live near', 'en-US');
  s.say('the old harbour.', 'en-US');
  await page.waitForSelector('.turn >> nth=1 >> text=We live near the old harbour.');
  assert.equal(await page.locator('.turn').count(), 2);
  assert.deepEqual(await text(page, '.said .badge'), ['普', 'EN']);

  await page.click('#openLangs');
  await page.click('#langs .chip[data-id=ko]');
  await page.click('#langs .shut');
  await page.waitForFunction((t) => [...document.querySelectorAll('.into .text')].filter((x) => x.textContent === t).length === 2, SAY.ko);
  await page.waitForFunction(() => !document.querySelector('.wait'));

  await page.click('#share');
  const shared = await page.evaluate(() => window.shared.text);
  assert.match(shared, /普通话: 你们住在哪里？\n {2}English: English translation\n {2}한국어: 번역문/);

  await page.click('#end');
  await page.waitForSelector('#live.reading');
  assert.ok(s.ended >= 1 && !s.open, 'the last sentence is finished before hanging up');
  assert.equal(await page.locator('#recap').innerText(), '', 'two lines need no summary');
  await page.click('#back');
  await page.reload();
  await page.click('#openTalks');
  await page.click('.list .open');
  await page.waitForSelector('.turn >> nth=1');
  assert.equal((await text(page, '.into .text')).length, 4);
  assert.equal(await page.locator('.wait, .lost').count(), 0);
  await page.click('#back');
  await page.click('#openTalks');
  await page.click('.list [aria-label=Delete]');
  assert.equal(await page.locator('.list .open').count(), 1, 'one tap does not delete');
  await page.click('.list .second');
  await page.waitForSelector('.list .none');
  assert.equal(google.sockets.length, 1);
  await done();
});

test('pause turns the microphone off; carrying on uses the same line', async () => {
  const { page, google, heard, done } = await open();
  await page.click('#start');
  const s = await heard();
  await page.click('#toggle');
  assert.equal(await page.textContent('#status'), 'Paused');
  await page.waitForTimeout(250);
  const n = s.audio;
  await page.waitForTimeout(500);
  assert.equal(s.audio, n);
  await page.click('#toggle');
  await page.waitForTimeout(900);
  assert.ok(s.audio > n);
  assert.equal(google.sockets.length, 1);
  await done();
});

test('a dropped connection comes back by itself', async () => {
  const { page, google, heard, done } = await open();
  await page.click('#start');
  const s = await heard();
  s.say('Before the tunnel.', 'en-US');
  await s.ws.close({ code: 1011, reason: 'Internal error' });
  const again = await heard(1);
  again.say('After the tunnel.', 'en-US');
  await page.waitForSelector('text=After the tunnel.');
  assert.equal(await page.locator('.turn').count(), 2);
  assert.equal(await page.textContent('#status'), 'Listening');
  assert.equal(google.sockets.length, 2);
  await done();
});

test('face to face: each side reads its own language, long lines still fit', async () => {
  const { page, heard, done } = await open({ targets: ['en', 'ja'] });
  await page.click('#start');
  const s = await heard();
  await page.click('#openFace');
  assert.deepEqual(await text(page, '.half .words p'), ['どうぞお話しください', 'You can speak now']);
  s.say('駅はどこですか？', 'ja-JP');
  await page.waitForFunction((t) => document.querySelector('.near .words').textContent === t, SAY.en);
  assert.equal(await page.textContent('.far .words'), '駅はどこですか？');
  await page.selectOption('.far select', 'yue');
  await page.waitForFunction((t) => document.querySelector('.far .words').textContent === t, SAY.yue);
  s.say(`${'It is a long way from here and you should take the train to the central station first. '.repeat(6)}`, 'en-US');
  await page.waitForFunction(() => /central station/.test(document.querySelector('.near .words').textContent));
  assert.ok(await page.evaluate(() => { const b = document.querySelector('.near .words'); return b.scrollHeight <= b.clientHeight + 1; }));
  await page.click('#closeFace');
  assert.equal(await page.locator('.turn').count(), 2);
  await done();
});

test('problems are explained: blocked microphone, used-up allowance, refused key', async () => {
  const a = await open();
  await a.page.evaluate(() => { navigator.mediaDevices.getUserMedia = async () => { throw new DOMException('x', 'NotAllowedError'); }; });
  await a.page.click('#start');
  await a.page.waitForSelector('#toast:text("microphone is blocked")');
  assert.equal(await a.page.textContent('#status'), 'Paused');
  await a.done();

  const b = await open({ setup: (s) => s.ws.close({ code: 1011, reason: 'You exceeded your current quota, please check your plan' }) });
  await b.page.click('#start');
  await b.page.waitForSelector('#toast:text("allowance")');
  assert.equal(b.google.sockets.length, 2, 'the older model was tried as well');
  await b.done();

  let broken = true;
  const c = await open({ translate: () => broken && { status: 400, json: { error: { status: 'INVALID_ARGUMENT', message: 'API key not valid.' } } } });
  await c.page.click('#start');
  (await c.heard()).say('Hello there.', 'en-US');
  await c.page.waitForSelector('#setup[open] #keyProblem:text("accept")');
  broken = false;
  await c.page.fill('#key', 'good-key-2');
  await c.page.click('#saveKey');
  await c.page.waitForFunction((t) => document.querySelector('.into .text')?.textContent === t, SAY.zh);
  await c.done();
});

test('once opened, it opens again without a connection', async () => {
  const { page, context, done } = await open();
  await page.waitForFunction(async () => (await navigator.serviceWorker.ready).active?.state === 'activated');
  await context.setOffline(true);
  await page.reload();
  assert.equal(await page.locator('.pick').count(), 9);
  await done();
});

test('nothing spills over, at any size and with the largest text', async () => {
  await Promise.all([{ width: 320, height: 568 }, { width: 390, height: 844 }, { width: 844, height: 390 }, { width: 820, height: 1180 }, { width: 1366, height: 1024 }].map(async (size) => {
    const { page, done } = await open({ size, key: '' });
    await page.evaluate(() => { localStorage['octave.settings'] = JSON.stringify({ size: 1.55, targets: ['en', 'zh', 'yue', 'fr', 'es', 'id', 'ko', 'ja', 'th'] }); });
    await page.reload();
    const wide = () => page.evaluate(() => [...document.querySelectorAll('*')].filter((e) => e.checkVisibility() && !e.closest('.bloom, svg') && e.getBoundingClientRect().right > innerWidth + 1).map((e) => e.className || e.tagName));
    assert.deepEqual(await wide(), [], `home ${size.width}`);
    for (const id of ['#start', '#startFace']) {
      const b = await page.locator(id).boundingBox();
      assert.ok(b.y + b.height <= size.height, `${id} on screen ${size.width}x${size.height}`);
    }
    await page.click('#openSettings');
    assert.deepEqual(await wide(), [], `settings ${size.width}`);
    await page.click('#settings .shut');
    await page.click('#start');
    assert.deepEqual(await wide(), [], `setup ${size.width}`);
    await page.click('#setup .shut');
    await page.click('#demo');
    await page.waitForSelector('.into:not(.wait)');
    assert.deepEqual(await wide(), [], `live ${size.width}`);
    await page.click('.into:not(.wait) .text');
    assert.deepEqual(await wide(), [], `full screen ${size.width}`);
    const p = await page.evaluate(() => { const b = document.querySelector('#big p'); return [b.scrollHeight, b.clientHeight]; });
    assert.ok(p[0] <= p[1] + 1, `full screen fits ${size.width}x${size.height}: ${p}`);
    await done();
  }));
});

test('a misheard word is put right, and a wrong translation is corrected a moment later', async () => {
  const { page, google, heard, done } = await open({
    targets: ['en', 'zh'], settings: { words: ['Priyanka'] },
    translate: (b, n) => ({ json: { candidates: [{ content: { parts: [{ text: JSON.stringify({ lines: [n === 1 ? { n: 1, from: 'th', misheard: 'กู้', meant: 'กุ้ง', sense: 'clear', en: 'One shrimp fried rice, 1,200 baht.', zh: '一份虾仁炒饭，12,000泰铢。' } : { n: 1, from: 'en', misheard: '', meant: '', sense: 'nonsense', zh: '紫色在下面跑。' }] }) }] } }] } }),
    review: (b) => (/12,000/.test(b.contents[0].parts[0].text) ? [{ n: 1, misheard: '', meant: '', en: 'One shrimp fried rice, 1,200 baht.', zh: '一份虾仁炒饭，1,200泰铢。' }] : []),
  });
  await page.click('#start');
  const s = await heard();
  assert.deepEqual(s.setup.inputAudioTranscription.customVocabulary, ['Priyanka']);
  s.say('ข้าวผัดกู้จานนึง 1200 บาท', 'th-TH');
  await page.waitForFunction(() => document.querySelector('.said .text')?.textContent === 'ข้าวผัดกุ้งจานนึง 1200 บาท');
  await page.waitForSelector('.remark:text("Corrected from “กู้”")');
  await page.waitForFunction(() => document.querySelectorAll('.into .text')[1]?.textContent === '一份虾仁炒饭，1,200泰铢。');
  await page.waitForSelector('.tick:not([hidden])');
  assert.match(google.reviews[0].systemInstruction.parts[0].text, /1200 became 12000/);
  s.say('The purple runs under why.', 'en-US');
  await page.waitForSelector('.remark.warn:text("may be misheard")');
  assert.equal(await page.locator('.tick:not([hidden])').count(), 1, 'no tick on a doubtful line');
  await done();
});

test('tap a translation to show it full screen, tap the words to fix them', async () => {
  const { page, google, heard, done } = await open({ targets: ['en', 'zh'] });
  await page.click('#start');
  const s = await heard();
  s.say('We arrive on the fifteenth.', 'en-US');
  await page.waitForSelector(`.into .text:text("${SAY.zh}")`);
  await page.click('.into .text');
  assert.equal(await page.textContent('#big p'), SAY.zh);
  await page.click('#big .turn-round');
  assert.ok(await page.evaluate(() => document.querySelector('#big').classList.contains('turned')));
  await page.click('#big .shut');
  await page.click('.said .text');
  await page.fill('#fixText', 'We arrive on the fiftieth.');
  await page.click('#saveFix');
  await page.waitForFunction(() => document.querySelector('.said .text').textContent === 'We arrive on the fiftieth.');
  await page.waitForFunction(() => !document.querySelector('.wait, .early'));
  assert.match(google.texts.at(-1).contents[0].parts[0].text, /fiftieth/);
  await done();
});

test('face to face from the start: the other side follows whoever speaks, and is read aloud when asked', async () => {
  const { page, heard, done } = await open({ targets: ['en', 'zh'] });
  await page.evaluate(() => {
    window.said = [];
    speechSynthesis.getVoices = () => ['en-US', 'th-TH', 'zh-CN'].map((lang) => ({ lang, localService: true, default: true }));
    window.SpeechSynthesisUtterance = class { constructor(text) { this.text = text; } };
    speechSynthesis.speak = (u) => { if (u.text.trim()) window.said.push([u.lang, u.text]); setTimeout(() => u.onend?.(), 80); };
  });
  await page.click('#startFace');
  const s = await heard();
  await page.click('#aloud');
  s.say('ห้องน้ำอยู่ที่ไหนครับ', 'th-TH');
  await page.waitForFunction(() => document.querySelector('.far .words').textContent === 'ห้องน้ำอยู่ที่ไหนครับ');
  await page.waitForFunction(() => window.said.length === 1);
  s.say('Upstairs, on the left.', 'en-US');
  await page.waitForFunction((t) => document.querySelector('.far .words').textContent.includes(t), SAY.th);
  await page.waitForFunction(() => window.said.length === 2);
  assert.deepEqual(await page.evaluate(() => window.said), [['en-US', SAY.en], ['th-TH', SAY.th]]);
  await page.selectOption('.far select', 'zh');
  s.say('ขอบคุณมากครับ', 'th-TH');
  await page.waitForFunction((t) => document.querySelector('.near .words').textContent.includes(t), SAY.en);
  assert.equal(await page.inputValue('.far select'), 'zh', 'a language chosen by hand stays');
  await page.click('#flip');
  assert.ok(await page.evaluate(() => document.querySelector('#face').classList.contains('beside')));
  await done();
});

test('afterwards: a summary, a name for the conversation, and carrying on', async () => {
  const { page, google, heard, done } = await open({ targets: ['en', 'zh'], recap: { title: 'Dinner plans', points: ['The Thai speaker is allergic to peanuts.'] } });
  await page.click('#start');
  const s = await heard();
  for (const t of ['Shall we eat at seven?', 'I booked a table.', 'See you there.']) { s.say(t, 'en-US'); await page.waitForTimeout(60); }
  await page.waitForFunction(() => document.querySelectorAll('.into:not(.wait)').length >= 3);
  await page.click('#end');
  await page.waitForSelector('.card h2:text("Dinner plans")');
  assert.ok(google.reviews.length >= 1, 'the last lines were read twice first');
  await page.click('#carryOn');
  const again = await heard(1);
  again.say('One more thing.', 'en-US');
  await page.waitForSelector('.turn >> nth=3');
  await page.click('#end');
  await page.waitForSelector('.card');
  await page.click('#back');
  await page.click('#openTalks');
  await page.waitForSelector('.list .open');
  assert.equal(await page.locator('.list .open').count(), 1, 'still one conversation');
  assert.equal(await page.locator('.list .open span').innerText(), 'Dinner plans');
  await page.click('.list .open');
  await page.click('#share');
  assert.match(await page.evaluate(() => window.shared.text), /Dinner plans\n• The Thai speaker is allergic to peanuts\./);
  await done();
});


test('without internet: phrases work, a conversation is kept, and it is written down later', async () => {
  const { page, google, done } = await open({ targets: ['en', 'th'] });
  await voice(page);
  await page.evaluate(async () => { await navigator.serviceWorker.ready; });
  await page.waitForFunction(() => navigator.serviceWorker.controller || navigator.serviceWorker.ready.then((r) => r.active?.state === 'activated'));
  await page.context().setOffline(true);
  await page.reload();
  await page.waitForSelector('#lead:text("No internet")');
  assert.equal(await page.innerText('#start'), 'Record for later');
  await page.click('#offPhrases');
  assert.equal(await page.inputValue('#phraseLang'), 'th');
  await page.fill('#findPhrase', 'peanut');
  await page.click('.phrase .open');
  assert.equal(await page.textContent('#big p'), 'ฉันแพ้ถั่วลิสง');
  await page.click('#big .shut');
  await page.click('#phrases .shut');
  await page.click('#start');
  await page.waitForFunction(() => window.talk);
  assert.equal(await page.textContent('#status'), 'No internet');
  await page.evaluate(() => window.talk(1200));
  await page.evaluate(() => window.talk(900));
  await page.waitForFunction(() => document.querySelectorAll('.said .text.kept').length === 2 && [...document.querySelectorAll('.said .text.kept')].every((x) => /\d s of sound kept/.test(x.textContent)));
  await page.click('#end');
  await page.waitForSelector('.later:text("2 lines are kept")');
  assert.equal(await clipsLeft(page), 2);
  await page.reload(); // even if the app is closed in between
  await page.waitForSelector('#lead:text("No internet")');
  await page.context().setOffline(false);
  await page.click('#pending:text("Translate the 2 lines kept offline")');
  await page.waitForFunction(() => document.querySelectorAll('.into .text').length === 2 && !document.querySelector('.wait'));
  assert.deepEqual(await page.locator('.said .text').allInnerTexts(), ['Kept line 1.', 'Kept line 2.']);
  assert.deepEqual(await page.locator('.into .text').allInnerTexts(), [SAY.th, SAY.th]);
  assert.equal(google.heard.length, 2);
  await page.waitForFunction(() => !document.querySelector('.later, .busy'));
  assert.equal(await clipsLeft(page), 0);
  await page.click('#back');
  await page.waitForFunction(() => document.querySelector('#pending').hidden);
  await done();
});

test('the internet goes and comes back in the middle of a conversation, and no line is lost', async () => {
  const { page, google, heard, done } = await open({ targets: ['en', 'zh'] });
  await voice(page);
  await page.reload();
  await page.click('#start');
  const s = await heard();
  s.say('This was heard at once.', 'en-US');
  await page.waitForSelector('.turn');
  await page.waitForTimeout(400);
  await page.context().setOffline(true);
  await page.waitForFunction(() => document.querySelector('#status').textContent === 'No internet');
  await page.evaluate(() => window.talk(1000));
  await page.waitForSelector('.said .text.kept');
  await page.context().setOffline(false);
  const again = await heard(1);
  again.say('And this afterwards.', 'en-US');
  await page.waitForFunction(() => document.querySelectorAll('.into:not(.wait):not(.lost)').length === 3);
  assert.deepEqual(await page.locator('.said .text').allInnerTexts(), ['This was heard at once.', 'Kept line 1.', 'And this afterwards.']);
  assert.equal(await page.textContent('#status'), 'Listening');
  assert.equal(google.heard.length, 1);
  await done();
});

test('a connection that looks fine but lets nothing through is treated as none', async () => {
  let shut = true;
  const { page, google, done } = await open({ targets: ['en', 'zh'], setup: (s) => { if (!shut) s.ws.send(JSON.stringify({ setupComplete: {} })); } });
  await voice(page);
  await page.route(/v1beta\/models\?pageSize/, (r) => (shut ? r.abort() : r.fallback()));
  await page.reload();
  await page.click('#start');
  await page.waitForFunction(() => window.talk);
  await page.evaluate(() => window.talk(1000)); // said while still connecting
  await page.waitForFunction(() => document.querySelector('#status').textContent === 'No internet', null, { timeout: 15000 });
  await page.waitForSelector('.said .text:has-text("of sound kept")');
  shut = false;
  await page.waitForFunction(() => document.querySelector('#status').textContent === 'Listening', null, { timeout: 15000 });
  await page.waitForSelector('.said .text:has-text("Kept line 1.")');
  assert.equal(google.heard.length, 1);
  await done();
});

test('lines that failed without a connection are translated when it returns', async () => {
  let off = true;
  const { page, heard, done } = await open({ targets: ['en', 'zh'], translate: () => off && { status: 503, json: { error: { message: 'busy' } } } });
  await page.click('#start');
  (await heard()).say('Is the bridge open today?', 'en-US');
  await page.waitForSelector('.lost', { timeout: 25000 });
  off = false;
  await page.evaluate(() => dispatchEvent(new Event('online')));
  await page.waitForSelector(`.into .text:text("${SAY.zh}")`);
  await done();
});

test('a silent or stopped microphone is started again by itself', async () => {
  const { page, heard, done } = await open();
  await page.evaluate(() => { const real = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices); window.opened = []; navigator.mediaDevices.getUserMedia = async (c) => { const m = await real(c); window.opened.push(m); return m; }; });
  await page.click('#start');
  const s = await heard();
  await page.evaluate(() => { const [t] = window.opened[0].getAudioTracks(); t.stop(); t.dispatchEvent(new Event('ended')); });
  await page.waitForFunction(() => window.opened.length === 2);
  const n = s.audio;
  await page.waitForTimeout(700);
  assert.ok(s.audio > n + 2, 'sound flows again');
  assert.equal(await page.textContent('#status'), 'Listening');
  await done();
});

});

/* ---------- languages kept on the device ---------- */

describe('on the device', { concurrency: 3 }, () => {
  // The real engine and its files are far too big for a test. These stand in for them.
  const files = new Map();
  let small;
  before(async () => {
    const root = mkdtempSync(join(tmpdir(), 'octave-'));
    cpSync(fileURLToPath(new URL('../', import.meta.url)), root, { recursive: true, filter: (f) => !/\.git$|node_modules/.test(f) });
    const packs = {};
    for (const pack of ['engine', 'sense', 'nemo', 'han', 'hear-th', 'hear-id', 'zh', 'fr', 'es', 'id', 'ko', 'ja', 'th']) {
      const raw = Buffer.from(`${pack} `.repeat(3000)), gz = gzipSync(raw), hash = createHash('sha256').update(gz).digest('hex');
      files.set(hash, { pack, gz });
      packs[pack] = { file: [[hash, gz.length, raw.length]] };
    }
    writeFileSync(join(root, 'js/packs.js'), `export const PACKS = ${JSON.stringify(packs)};`);
    writeFileSync(join(root, 'js/engine-worker.js'), `
      let n = 0;
      onmessage = async ({ data: { id, job, samples, langs, text, to } }) => {
        const mood = await (await caches.open('mood')).match('/mood').then((r) => r?.text());
        if (mood === 'broken') return postMessage({ id, error: 'out of memory' });
        if (mood === 'stuck' && job === 'warm') return;
        postMessage({ id, ok: job === 'warm' ? undefined : job === 'hear' ? { text: 'Line ' + (samples.length > 100 ? ++n : 0) + ' heard here.', lang: 'en', sure: mood === 'unsure' ? 0.1 : 1 } : to + ': ' + text });
      };`);
    execSync(`node "${join(root, 'tools/stamp.mjs')}"`);
    const types = { html: 'text/html', js: 'text/javascript', css: 'text/css', webmanifest: 'application/manifest+json' };
    const server = createServer((req, res) => {
      const path = new URL(req.url, 'http://x').pathname.replace(/\/$/, '/index.html');
      try { res.writeHead(200, { 'content-type': types[path.split('.').pop()] || 'application/octet-stream' }).end(readFileSync(join(root, path))); } catch { res.writeHead(404).end(); }
    });
    await new Promise((go) => server.listen(0, '127.0.0.1', go));
    small = { url: `http://localhost:${server.address().port}/`, close: () => server.close() };
  });
  after(() => small?.close());

  const start = async (more = {}) => {
    const it = await open({ targets: ['en', 'th'], at: small.url, ...more });
    await voice(it.page);
    const asked = [];
    it.spoil = null;
    await it.page.route('https://raw.githubusercontent.com/**', async (route) => {
      const hash = route.request().url().split('/').pop(), f = files.get(hash);
      asked.push(f.pack);
      if (it.spoil?.(f.pack, asked.length)) return it.spoil(f.pack, asked.length) === 'cut' ? route.abort() : route.fulfill({ headers: { 'access-control-allow-origin': '*' }, body: Buffer.alloc(f.gz.length, 7) });
      return route.fulfill({ headers: { 'access-control-allow-origin': '*' }, body: f.gz });
    });
    await it.page.evaluate(async () => { await navigator.serviceWorker.ready; });
    await it.page.waitForFunction(() => navigator.serviceWorker.controller);
    return { ...it, asked, it };
  };
  const mood = (page, m) => page.evaluate(async (m) => (await caches.open('mood')).put('/mood', new Response(m)), m);
  const fetchThem = async (page) => { await page.click('#getReady'); await page.click('#getOffline:has-text("Download")'); await page.waitForSelector('#getOffline:has-text("On this device")'); await page.click('#offline .shut'); };
  const kept = (page) => page.evaluate(async () => (await (await caches.open('offline-1')).keys()).length);

  test('downloaded languages are heard and translated without internet, and read again afterwards', async () => {
    const { page, google, asked, done } = await start();
    await page.click('#getReady');
    assert.deepEqual(await page.locator('#offline .chip[aria-pressed=true]').evaluateAll((l) => l.map((b) => b.dataset.id)), ['en', 'th']);
    await page.click('#getOffline');
    await page.waitForSelector('#getOffline:has-text("On this device")');
    assert.deepEqual([...asked].sort(), ['engine', 'hear-th', 'nemo', 'th']);
    await page.click('#offline .shut');
    assert.ok(await page.isHidden('#getReady'));
    await page.context().setOffline(true);
    await page.reload();
    await page.waitForSelector('#lead:text("English and Thai work on this device")');
    assert.equal(await page.innerText('#start'), 'Start listening');
    assert.ok(await page.isVisible('#startFace'));
    assert.equal(await page.locator('.pick.away').count(), 7);
    await page.click('#start');
    await page.waitForFunction(() => window.talk && document.querySelector('#status').textContent === 'On this device');
    await page.evaluate(() => window.talk(1200));
    await page.waitForSelector('.into .text:has-text("th: Line")');
    assert.match(await page.textContent('.said .text'), /^Line \d+ heard here\.$/);
    await page.click('#end');
    await page.waitForSelector('.later:has-text("Heard and translated on this device")');
    assert.equal(google.heard.length + google.texts.length, 0);
    assert.equal(await clipsLeft(page), 1);
    await page.reload(); // closed and opened again
    await page.waitForSelector('#lead:has-text("work on this device")');
    await page.context().setOffline(false);
    await page.click('#pending:text("Go over the line heard offline")');
    await page.waitForSelector(`.into .text:text("${SAY.th}")`);
    assert.equal(await page.textContent('.said .text'), 'Kept line 1.');
    await page.waitForFunction(() => !document.querySelector('.later, .busy'));
    assert.equal(await clipsLeft(page), 0);
    await done();
  });

  test('it works without a key, and then the sound is not kept', async () => {
    const { page, google, done } = await start({ key: '' });
    await page.evaluate(() => { localStorage['octave.settings'] = JSON.stringify({ targets: ['en', 'zh'] }); });
    await page.reload();
    await fetchThem(page);
    await page.click('#start');
    await page.waitForFunction(() => window.talk && document.querySelector('#status').textContent === 'On this device');
    await page.evaluate(() => window.talk(1200));
    await page.waitForSelector('.into .text:has-text("zh: Line")');
    await page.click('#end');
    await page.waitForFunction(() => document.querySelector('#live').classList.contains('reading'));
    await page.waitForTimeout(300);
    assert.equal(await clipsLeft(page), 0);
    assert.ok(!(await page.locator('.later').count()));
    assert.equal(google.sockets.length + google.heard.length, 0);
    await done();
  });

  test('when the connection drops halfway, the device takes over and hands back', async () => {
    const { page, google, heard, done } = await start();
    await page.reload();
    await fetchThem(page);
    await page.click('#start');
    (await heard()).say('This was heard at once.', 'en-US');
    await page.waitForSelector('.into .text:not(:empty)');
    await page.waitForTimeout(400);
    await page.context().setOffline(true);
    await page.waitForFunction(() => document.querySelector('#status').textContent === 'On this device');
    await page.evaluate(() => window.talk(1000));
    await page.waitForSelector('.into .text:has-text("th: Line")');
    await page.context().setOffline(false);
    (await heard(1)).say('And this afterwards.', 'en-US');
    await page.waitForFunction(() => document.querySelectorAll('.into:not(.wait):not(.lost)').length === 3 && ![...document.querySelectorAll('.text')].some((x) => /heard here/.test(x.textContent)));
    assert.deepEqual(await page.locator('.said .text').allInnerTexts(), ['This was heard at once.', 'Kept line 1.', 'And this afterwards.']);
    assert.equal(google.heard.length, 1);
    await done();
  });

  test('a used-up allowance is no reason to stop', async () => {
    let gone = false;
    const { page, heard, done } = await start({ setup: (s) => (gone ? s.ws.close({ code: 1011, reason: 'You exceeded your current quota' }) : s.ws.send(JSON.stringify({ setupComplete: {} }))) });
    await page.reload();
    await fetchThem(page);
    await page.click('#start');
    const s = await heard();
    gone = true;
    s.ws.close({ code: 1011, reason: 'You exceeded your current quota' });
    await page.waitForSelector('#toast:has-text("carries on with the languages on this device")', { timeout: 20000 });
    await page.evaluate(() => window.talk(1000));
    await page.waitForSelector('.into .text:has-text("th: Line")');
    await done();
  });

  test('a download carries on where it stopped, and a file that is not the right one is never kept', async () => {
    const { page, asked, it, done } = await start();
    it.spoil = (pack) => pack === 'th' && 'cut';
    await page.click('#getReady');
    await page.click('#getOffline');
    await page.waitForFunction(async () => (await (await caches.open('offline-1')).keys()).length === 3);
    // Size, progress and button are in sight without scrolling, whatever the screen.
    await page.setViewportSize({ width: 375, height: 667 });
    await page.evaluate(() => { document.querySelector('#offline').scrollTop = 0; });
    assert.ok(await page.evaluate(() => ['#offlineNote', '#offline .progress', '#getOffline'].every((q) => { const r = document.querySelector(q).getBoundingClientRect(); return r.height && document.querySelector(q).contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)); })));
    await page.click('#getOffline:has-text("Stop")');
    await page.waitForSelector('#getOffline:has-text("Download")');
    await page.waitForSelector('#offlineNote:has-text("left to download")');
    await page.click('#offline .shut');
    await page.waitForSelector('#getReady:text("Finish the offline download")');
    asked.length = 0;
    it.spoil = (pack, n) => n === 1 && 'swap';
    await page.click('#getReady');
    await page.click('#getOffline');
    await page.waitForSelector('#getOffline:has-text("On this device")');
    assert.deepEqual(asked, ['th', 'th'], 'only what was missing, and the wrong one once more');
    assert.equal(await kept(page), 4);
    // Choosing fewer languages frees the space.
    await page.click('#offline .chip[data-id=zh]');
    await page.click('#offline .chip[data-id=th]');
    await page.click('#getOffline:has-text("Download")');
    await page.waitForSelector('#getOffline:has-text("On this device")');
    assert.equal(await kept(page), 3); // engine, sense, zh
    await page.click('#offline .chip[data-id=zh]');
    await page.click('#offline .chip[data-id=en]');
    await page.click('#getOffline:has-text("Remove English and Chinese")');
    await page.waitForFunction(async () => !(await (await caches.open('offline-1')).keys()).length);
    await done();
  });

  test('a device that cannot run it goes back to keeping the sound', async () => {
    const { page, done } = await start();
    await page.reload();
    await fetchThem(page);
    await mood(page, 'broken');
    await page.context().setOffline(true);
    await page.reload();
    await page.click('#start');
    await page.waitForSelector('#toast:has-text("couldn’t run its own languages")');
    await page.evaluate(() => window.talk(1000));
    await page.waitForSelector('.said .text:has-text("of sound kept")');
    await page.click('#end');
    // Closed by the system while loading, twice: do not try again until asked to.
    await mood(page, 'stuck');
    for (let i = 0; i < 2; i++) {
      await page.reload();
      await page.click('#start');
      await page.waitForFunction(() => localStorage['octave.loading']);
      await page.evaluate(() => addEventListener('pagehide', () => { localStorage['octave.loading'] = '1'; }));
    }
    await page.reload();
    await page.waitForSelector('#start:has-text("Record for later")');
    await page.click('#openSettings');
    assert.match(await page.textContent('#offlineState'), /couldn’t run it/);
    await done();
  });

  test('a line that may be misheard says so, can be put right, and stays that way', async () => {
    const { page, google, done } = await start();
    await page.reload();
    await fetchThem(page);
    await mood(page, 'unsure');
    await page.context().setOffline(true);
    await page.click('#start');
    await page.waitForFunction(() => window.talk);
    await page.evaluate(() => window.talk(1000));
    await page.waitForSelector('.remark.warn:has-text("may be misheard")');
    await page.click('#toggle');
    await page.click('.said .text');
    await page.fill('#fixText', 'Where is the station?');
    await page.click('#saveFix');
    await page.waitForSelector('.into .text:has-text("สถานี")'); // one of the phrases, word for word
    assert.equal(await clipsLeft(page), 0);
    await page.context().setOffline(false);
    await page.waitForTimeout(500);
    assert.equal(await page.textContent('.said .text'), 'Where is the station?');
    assert.equal(google.heard.length, 0);
    await done();
  });
});

/* ---------- updating an installed copy ---------- */

describe('updating', { concurrency: 2 }, () => {
  // Serves one folder first and another later, from the same address, as a new release does.
  const release = async (first) => {
    let root = first;
    const types = { html: 'text/html', js: 'text/javascript', css: 'text/css', png: 'image/png', woff2: 'font/woff2', webmanifest: 'application/manifest+json' };
    const server = createServer((req, res) => {
      const path = new URL(req.url, 'http://x').pathname.replace(/\/$/, '/index.html');
      try { res.writeHead(200, { 'content-type': types[path.split('.').pop()] || 'text/plain' }).end(readFileSync(join(root, path))); } catch { res.writeHead(404).end(); }
    });
    await new Promise((go) => server.listen(0, '127.0.0.1', go));
    return { url: `http://localhost:${server.address().port}/`, ship: (next) => { root = next; }, close: () => server.close() };
  };
  const now = fileURLToPath(new URL('../', import.meta.url));
  const copy = (edit) => { const to = mkdtempSync(join(tmpdir(), 'octave-')); cpSync(now, to, { recursive: true, filter: (f) => !/\.git$|node_modules/.test(f) }); edit?.(to); return to; };
  const ready = (page) => page.waitForFunction(async () => (await navigator.serviceWorker.ready).active?.state === 'activated');

  test('version 1, as installed in December 2026, turns into this one when it is opened, and keeps the key', async (t) => {
    const old = mkdtempSync(join(tmpdir(), 'octave-'));
    try { execSync(`git -C "${now}" archive 3eeca4b | tar -x -C "${old}"`, { stdio: 'pipe' }); } catch { return t.skip('needs the full git history'); }
    const site = await release(old);
    const context = await browser.newContext();
    const page = await context.newPage();
    await page.goto(site.url);
    await ready(page);
    assert.equal(await page.locator('.pick').count(), 8);
    await page.evaluate(() => { localStorage['octave.settings'] = JSON.stringify({ key: 'good-key', targets: ['en', 'ko'] }); });
    await page.close();
    site.ship(now);
    const again = await context.newPage();
    await again.goto(site.url);
    await again.waitForFunction(() => document.querySelectorAll('.pick').length === 9, null, { timeout: 10000 });
    assert.deepEqual(await again.evaluate(() => { const s = JSON.parse(localStorage['octave.settings']); return [s.key, s.targets]; }), ['good-key', ['en', 'ko']]);
    await context.setOffline(true);
    await again.reload();
    assert.equal(await again.locator('.pick').count(), 9);
    await context.close();
    site.close();
  });

  test('later versions come in by themselves, but not during a conversation', async () => {
    const site = await release(copy());
    const context = await browser.newContext();
    const page = await context.newPage();
    await page.goto(site.url);
    await ready(page);
    await page.waitForFunction(() => navigator.serviceWorker.controller);
    await page.reload();
    await page.click('#demo');
    await page.waitForSelector('.turn');
    site.ship(copy((to) => { const f = join(to, 'index.html'); writeFileSync(f, readFileSync(f, 'utf8').replace('Translate into</h1>', 'Newer</h1>')); execSync(`node "${join(to, 'tools/stamp.mjs')}"`); }));
    await page.evaluate(async () => (await navigator.serviceWorker.ready).update());
    await page.waitForTimeout(1500);
    assert.ok(await page.locator('.turn').count(), 'the conversation goes on');
    await page.click('#end');
    await page.waitForSelector('h1:text("Newer")');
    await page.waitForSelector('#toast:text("up to date")');
    await context.close();
    site.close();
  });
});
