// Writes a version made from the app's own files into sw.js, so installed copies know when to update.
// `node tools/stamp.mjs --check` only reports whether the version is current.
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';

const root = new URL('../', import.meta.url);
const sw = readFileSync(new URL('sw.js', root), 'utf8');
const files = [...sw.match(/const FILES = \[([\s\S]*?)\];/)[1].matchAll(/'([^']+)'/g)].map((m) => (m[1] === './' ? 'index.html' : m[1]));
const hash = createHash('sha256').update(sw.replace(/const VERSION = '.*?'/, ''));
for (const f of files) hash.update(f).update(readFileSync(new URL(f, root)));
const version = hash.digest('hex').slice(0, 10);
const now = sw.match(/const VERSION = '(.*?)'/)[1];
if (process.argv.includes('--check')) {
  if (now !== version) { console.error(`sw.js says ${now}, the files say ${version}. Run: npm run stamp`); process.exit(1); }
  console.log(`Version ${version} is current`);
} else {
  writeFileSync(new URL('sw.js', root), sw.replace(/const VERSION = '.*?'/, `const VERSION = '${version}'`));
  console.log(`Stamped ${version}`);
}
