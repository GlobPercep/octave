// The whole app in a real browser, with a simulated microphone and stand-ins for Google's two services.
import { describe, test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execSync } from 'node:child_process';
import { createRequire } from 'node:module';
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

const SAY = { zh: '普通话译文', yue: '廣東話譯文', en: 'English translation', fr: 'Traduction française', es: 'Traducción', id: 'Terjemahan', ko: '번역문', ja: '翻訳文' };

async function open({ key = 'good-key-1234', size = { width: 390, height: 844 }, targets, permissions = ['microphone'], translate, setup } = {}) {
  const context = await browser.newContext({ viewport: size, permissions, locale: 'en-US' });
  const page = await context.newPage();
  const google = { sockets: [], texts: [], errors: [] };
  page.on('pageerror', (e) => google.errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) google.errors.push(m.text()); });
  if (key) await page.addInitScript(([k, t]) => { if (!localStorage['octave.settings']) localStorage['octave.settings'] = JSON.stringify({ key: k, ...(t && { targets: t }) }); }, [key, targets]);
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
    google.texts.push(body);
    if (translate) { const r = translate(body, google.texts.length); if (r) return route.fulfill({ headers, ...r }); }
    const fields = body.generationConfig.responseSchema.properties.lines.items.required.slice(2);
    const count = body.contents[0].parts[0].text.split('Translate:\n')[1].split('\n').length;
    const lines = Array.from({ length: count }, (_, i) => ({ n: i + 1, from: 'en', ...Object.fromEntries(fields.map((f) => [f, SAY[f]])) }));
    return route.fulfill({ headers, json: { candidates: [{ content: { parts: [{ text: JSON.stringify({ lines }) }] } }] } });
  });
  await page.goto(site.url);
  const heard = async (n = 0) => { const end = Date.now() + 8000; while (!(google.sockets[n]?.audio > 3)) { if (Date.now() > end) throw new Error('No sound reached the service'); await page.waitForTimeout(40); } return google.sockets[n]; };
  const done = async () => { assert.deepEqual(google.errors, []); await context.close(); };
  return { page, google, heard, done, context };
}
const text = (page, sel) => page.locator(sel).allInnerTexts();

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
  await page.click('.chip[data-id=ko]');
  await page.click('#langs .shut');
  await page.waitForFunction((t) => [...document.querySelectorAll('.into .text')].filter((x) => x.textContent === t).length === 2, SAY.ko);
  await page.waitForFunction(() => !document.querySelector('.wait'));

  await page.click('#share');
  const shared = await page.evaluate(() => window.shared.text);
  assert.match(shared, /普通话: 你们住在哪里？\n {2}English: English translation\n {2}한국어: 번역문/);

  await page.click('#end');
  await page.waitForSelector('#live.reading');
  assert.ok(s.ended >= 1 && !s.open, 'the last sentence is finished before hanging up');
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
  assert.equal(await page.locator('.pick').count(), 8);
  await done();
});

test('nothing spills over, at any size and with the largest text', async () => {
  await Promise.all([{ width: 320, height: 568 }, { width: 390, height: 844 }, { width: 844, height: 390 }, { width: 820, height: 1180 }, { width: 1366, height: 1024 }].map(async (size) => {
    const { page, done } = await open({ size, key: '' });
    await page.evaluate(() => { localStorage['octave.settings'] = JSON.stringify({ size: 1.55, targets: ['en', 'zh', 'yue', 'fr', 'es', 'id', 'ko', 'ja'] }); });
    await page.reload();
    const wide = () => page.evaluate(() => [...document.querySelectorAll('*')].filter((e) => e.checkVisibility() && !e.closest('.bloom, svg') && e.getBoundingClientRect().right > innerWidth + 1).map((e) => e.className || e.tagName));
    assert.deepEqual(await wide(), [], `home ${size.width}`);
    const cta = await page.locator('#start').boundingBox();
    assert.ok(cta.y + cta.height <= size.height, `start button on screen ${size.width}x${size.height}`);
    await page.click('#openSettings');
    assert.deepEqual(await wide(), [], `settings ${size.width}`);
    await page.click('#settings .shut');
    await page.click('#start');
    assert.deepEqual(await wide(), [], `setup ${size.width}`);
    await page.click('#setup .shut');
    await page.click('#demo');
    await page.waitForSelector('.into:not(.wait)');
    assert.deepEqual(await wide(), [], `live ${size.width}`);
    await done();
  }));
});

});
