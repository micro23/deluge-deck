import assert from 'node:assert/strict';
import { createServer, get } from 'node:http';
import { mkdir, mkdtemp, rename, rm, utimes, writeFile } from 'node:fs/promises';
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

test('replacing a stable URL with the same size and modification time invalidates its validator', async () => {
  const file = path.join(dir, 'release.json');
  const modified = new Date('2025-07-01T12:00:00Z');
  await writeFile(file, '{"build":1}');
  await utimes(file, modified, modified);
  const before = await request('/release.json');
  await writeFile(file + '.new', '{"build":2}');
  await utimes(file + '.new', modified, modified);
  await rename(file + '.new', file);
  const validators = { 'if-none-match': before.headers.etag, 'if-modified-since': before.headers['last-modified'] };
  const head = await request('/release.json', validators, 'HEAD');
  assert.equal(head.status, 200);
  assert.equal(head.body.length, 0);
  assert.notEqual(head.headers.etag, before.headers.etag);
  const after = await request('/release.json', validators);
  assert.equal(after.headers.etag, head.headers.etag);
  assert.equal(after.body.toString(), '{"build":2}');
  assert.equal((await request('/release.json', { 'if-none-match': after.headers.etag }, 'HEAD')).status, 304);
});

test('a rollback to an older source cannot serve the previous build’s gzip or Brotli files', async () => {
  const name = 'rollback.json';
  const file = path.join(dir, name);
  const rolledBack = JSON.stringify({ text: 'Older dashboard '.repeat(700) });
  await writeFile(file, manifest);
  await compressCompanionAssets().writeBundle({ dir }, { [name]: true });
  const headers = { 'accept-encoding': 'br, gzip' };
  const before = await request('/' + name, headers);
  assert.equal(before.headers['content-encoding'], 'br');
  await writeFile(file + '.new', rolledBack);
  const older = new Date('2024-01-01T00:00:00Z');
  await utimes(file + '.new', older, older);
  await rename(file + '.new', file);
  const after = await request('/' + name, headers);
  assert.equal(after.headers['content-encoding'], undefined);
  assert.equal(after.body.toString(), rolledBack);
  const excluded = await request('/' + name, { 'accept-encoding': 'gzip, br, identity;q=0' }, 'HEAD');
  assert.equal(excluded.status, 406);
  assert.equal(excluded.body.length, 0);
  await compressCompanionAssets().writeBundle({ dir }, { [name]: true });
  const regenerated = await request('/' + name, headers);
  assert.deepEqual(brotliDecompressSync(regenerated.body), after.body);
});

test('only content-addressed assets and theme packs receive immutable caching', async () => {
  await mkdir(path.join(dir, 'themes'), { recursive: true });
  for (const [name, immutable] of [['assets/dashboard.js', false], ['themes/forest.json', false],
    ['themes/forest-abcdef012345.json', true], ['assets/logo-5xYy0-8_.svg', true]]) {
    await writeFile(path.join(dir, name), 'fixture');
    const response = await request('/' + name, {}, 'HEAD');
    assert.equal(response.status, 200);
    assert.equal(response.headers['cache-control'].includes('immutable'), immutable, name);
    assert.equal(response.headers.vary, 'Accept-Encoding');
  }
});

test('a replaced compressed representation falls back to a valid encoding and can recover', async () => {
  const name = 'styles.css';
  const url = '/' + name;
  const headers = { 'accept-encoding': 'br, gzip' };
  await writeFile(path.join(dir, name), '.deck { display: flex }\n'.repeat(100));
  await compressCompanionAssets().writeBundle({ dir }, { [name]: true });
  const [first, second] = await Promise.all([request(url, headers), request(url, headers)]);
  assert.equal(first.headers['content-encoding'], 'br');
  assert.deepEqual(second.body, first.body);
  const broken = path.join(dir, '.encoded', name + '.br');
  await writeFile(broken, 'broken');
  const conditional = { ...headers, 'if-none-match': first.headers.etag };
  const head = await request(url, conditional, 'HEAD');
  const fallback = await request(url, conditional);
  assert.equal(head.status, 200);
  assert.equal(head.headers['content-encoding'], 'gzip');
  assert.equal(head.headers['content-length'], String(fallback.body.length));
  assert.deepEqual(gunzipSync(fallback.body), brotliDecompressSync(first.body));
  await compressCompanionAssets().writeBundle({ dir }, { [name]: true });
  assert.equal((await request(url, conditional)).status, 304);
});
