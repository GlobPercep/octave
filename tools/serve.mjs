// A small static server for trying the app on a computer: npm start, then http://localhost:8000
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.woff2': 'font/woff2', '.webmanifest': 'application/manifest+json' };
export const serve = (port = 0) => new Promise((resolve) => {
  const server = createServer(async (req, res) => {
    const path = normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname)).replace(/^(\.\.[/\\])+/, '');
    try {
      const body = await readFile(join(root, path.endsWith('/') ? `${path}index.html` : path));
      res.writeHead(200, { 'content-type': types[extname(path)] || (path.endsWith('/') ? 'text/html' : 'application/octet-stream'), 'cache-control': 'no-store' }).end(body);
    } catch { res.writeHead(404).end('Not found'); }
  }).listen(port, '127.0.0.1', () => resolve({ server, url: `http://localhost:${server.address().port}/` }));
});
if (process.argv[1] === fileURLToPath(import.meta.url)) console.log(`Octave is at ${(await serve(8000)).url}`);
