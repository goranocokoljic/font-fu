#!/usr/bin/env node
// Serves the demo build under a sub-path, as the website will (E64.5), for the demo's
// Playwright smoke run: `node scripts/demo/serve.mjs <dir> [--base /demo/] [--port 4174]`.
// Anything outside the base is 404, so a path the build gets wrong shows as a failure.

import { createReadStream, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, join, normalize, resolve, sep } from 'node:path';
import { pathToFileURL } from 'node:url';

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.txt': 'text/plain; charset=utf-8',
  '.woff2': 'font/woff2',
};

/** The file `url` asks for under `base`, inside `root`; `null` outside them. */
export function fileFor(root, base, url) {
  const path = decodeURIComponent(new URL(url, 'http://x').pathname);
  if (!path.startsWith(base)) return null;
  const rest = normalize(path.slice(base.length) || 'index.html');
  const file = resolve(root, rest);
  if (file !== resolve(root) && !file.startsWith(resolve(root) + sep)) return null;
  return file;
}

/** Starts the server; resolves with it once it listens. */
export function serve(root, { base = '/demo/', port = 4174 } = {}) {
  const server = createServer((req, res) => {
    let file = fileFor(root, base, req.url ?? '/');
    try {
      if (file && statSync(file).isDirectory()) file = join(file, 'index.html');
      if (!file || !statSync(file).isFile()) throw new Error('not found');
    } catch {
      res.writeHead(404).end('not found');
      return;
    }
    // A font file has no extension (`fmfont/<id>`): the browser sniffs it.
    res.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream' });
    createReadStream(file).pipe(res);
  });
  return new Promise((ok) => server.listen(port, '127.0.0.1', () => ok(server)));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = process.argv.slice(2);
  const opt = (name, fallback) => {
    const i = args.indexOf(name);
    return i >= 0 ? args[i + 1] : fallback;
  };
  const root = resolve(
    args.find((a, i) => !a.startsWith('--') && !args[i - 1]?.startsWith('--')) ?? 'dist-demo',
  );
  const base = opt('--base', '/demo/');
  const port = Number(opt('--port', '4174'));
  await serve(root, { base, port });
  console.log(`The demo is at http://127.0.0.1:${port}${base}`);
}
