import assert from 'node:assert/strict';
import { createServer, get } from 'node:http';
import { mkdir, mkdtemp, rm, utimes, writeFile } from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { after, before, test } from 'node:test';
import { brotliDecompressSync, gunzipSync } from 'node:zlib';
import { compressCompanionAssets } from '../scripts/companion-assets.mjs';
import { serveStatic } from './static.mjs';

const dir = await mkdtemp(path.join(os.tmpdir(), 'deck-http-'));
const manifest = JSON.stringify({ text: 'Dashboard theme '.repeat(700) });
const asset = 'assets/dashboard-a1b2c3d4.js';
const error = (res, status, message) => { res.writeHead(status); res.end(message); };
const server = createServer((req, res) => serveStatic(dir, req.url, req, res, error));
let origin;
before(async () => {
  await mkdir(path.join(dir, 'assets'));
  const entries = { 'index.html': '<p>Deck</p>', 'deck-themes.json': manifest, [asset]: 'var a = 1;\n'.repeat(120) };
  await Promise.all(Object.entries(entries).map(([name, body]) => writeFile(path.join(dir, name), body)));
  await compressCompanionAssets().writeBundle({ dir }, entries);
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  origin = 'http://127.0.0.1:' + server.address().port;
});
after(async () => {
  server.closeAllConnections();
  await new Promise(resolve => server.close(resolve));
  await rm(dir, { recursive: true, force: true });
});
function request(file, headers, method = 'GET') {
  return new Promise((resolve, reject) => {
    get(origin + file, { headers, method }, async response => {
      try {
        const chunks = [];
        for await (const chunk of response) chunks.push(chunk);
        resolve({ status: response.statusCode, headers: response.headers, body: Buffer.concat(chunks) });
      } catch (error) { reject(error); }
    }).on('error', reject);
  });
}

test('standalone delivery negotiates real encodings and validates the selected representation', async () => {
  const identity = await request('/deck-themes.json', {});
  const br = await request('/deck-themes.json', { 'accept-encoding': 'gzip, br' });
  const gzip = await request('/deck-themes.json', { 'accept-encoding': 'br;q=0.1, gzip;q=0.8' });
  assert.equal(br.headers['content-encoding'], 'br');
  assert.equal(gzip.headers['content-encoding'], 'gzip');
  assert.equal(br.headers.vary, 'Accept-Encoding');
  assert.equal(br.headers['cache-control'], 'no-cache');
  assert.equal(identity.body.toString(), manifest);
  assert.deepEqual(brotliDecompressSync(br.body), identity.body);
  assert.deepEqual(gunzipSync(gzip.body), identity.body);
  assert.notEqual(gzip.headers.etag, br.headers.etag);
  const cached = await request('/deck-themes.json', { 'accept-encoding': 'br', 'if-none-match': br.headers.etag });
  assert.equal(cached.status, 304);
  assert.equal(cached.body.length, 0);
  const head = await request('/deck-themes.json', { 'accept-encoding': 'gzip' }, 'HEAD');
  assert.equal(head.status, 200);
  assert.equal(head.headers['content-length'], String(gzip.body.length));
  assert.equal(head.body.length, 0);
  assert.equal((await request('/deck-themes.json', { 'accept-encoding': 'br;q=0, gzip;q=0' })).body.toString(), manifest);
  assert.equal((await request('/deck-themes.json', { 'accept-encoding': '*;q=0' })).status, 406);
});

test('static routes support fresh source files, cached bundles and extensionless page visits', async () => {
  const js = await request('/' + asset, { 'accept-encoding': 'br' });
  assert.match(js.headers['cache-control'], /immutable/);
  await utimes(path.join(dir, asset), new Date(), new Date(Date.now() + 2000));
  assert.equal((await request('/' + asset, { 'accept-encoding': 'br' })).headers['content-encoding'], undefined);
  const html = await request('/library', {});
  assert.match(html.headers['content-type'], /text\/html/);
  assert.equal((await request('/', { 'if-modified-since': html.headers['last-modified'] })).status, 304);
  assert.equal((await request('/themes/missing', {})).status, 404);
  assert.equal((await request('/.encoded/deck-themes.json.br', {})).status, 404);
});
