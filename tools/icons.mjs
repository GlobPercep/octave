// Draws the app icon: the strings, one per language, swinging an octave up, which makes an 8. Needs Playwright.
import { createRequire } from 'node:module';
import { writeFileSync } from 'node:fs';
import { LANGUAGES } from '../js/languages.js';

const { chromium } = createRequire(import.meta.url)('playwright');
const browser = await chromium.launch();
const page = await browser.newPage();
const draw = ({ size, pad, hues }) => {
  const c = Object.assign(document.createElement('canvas'), { width: size, height: size });
  const g = c.getContext('2d');
  g.fillStyle = '#fff';
  g.fillRect(0, 0, size, size);
  g.globalCompositeOperation = 'multiply';
  g.lineCap = g.lineJoin = 'round';
  g.lineWidth = size * 0.036;
  const top = size * pad, tall = size - 2 * top, wide = tall * 0.41;
  hues.forEach((hue, i) => {
    const place = (i - (hues.length - 1) / 2) / ((hues.length - 1) / 2);
    g.beginPath();
    for (let s = 0; s <= 160; s++) {
      const u = s / 160;
      g.lineTo(size / 2 + Math.sin(Math.PI * 2 * u) * place * wide, top + u * tall);
    }
    g.strokeStyle = hue;
    g.stroke();
  });
  return c.toDataURL('image/png').split(',')[1];
};
for (const [name, size, pad] of [['icon-180', 180, 0.12], ['icon-192', 192, 0.12], ['icon-512', 512, 0.12], ['icon-maskable-512', 512, 0.19]]) {
  writeFileSync(new URL(`../icons/${name}.png`, import.meta.url), Buffer.from(await page.evaluate(draw, { size, pad, hues: LANGUAGES.map((l) => l.hue) }), 'base64'));
}
await browser.close();
