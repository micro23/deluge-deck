import test from 'node:test';
import assert from 'node:assert/strict';
import { decodeTorrentMetadata } from '../src/app/torrent-metadata.js';
import { proxyFormValues, proxyConfig } from '../src/app/preferences.js';
import { storage } from '../src/app/storage.js';
import { addedHostId, daemonHostStatus, connectHostedDaemon, readRpcResponse } from './hosted-contracts.mjs';

const encode = (value) => {
  if (typeof value === 'number') return `i${value}e`;
  if (typeof value === 'string') return `${Buffer.byteLength(value)}:${value}`;
  if (Array.isArray(value)) return `l${value.map(encode).join('')}e`;
  return `d${Object.entries(value).map(([key, entry]) => encode(key) + encode(entry)).join('')}e`;
};
const decode = (value) => decodeTorrentMetadata(Buffer.from(value));

test('torrent review reads single and multi-file metadata with UTF-8 names and byte lengths', () => {
  assert.deepEqual(decode(encode({ info: { name: 'café.txt', length: 12 } })), [{ index: 0, path: 'café.txt', size: 12 }]);
  assert.deepEqual(decode(encode({ info: { files: [
    { path: ['folder', 'fallback.txt'], 'path.utf-8': ['folder', '日本語.txt'], length: 42 },
    { path: ['empty.txt'], length: 0 },
  ] } })), [{ index: 0, path: 'folder/日本語.txt', size: 42 }, { index: 1, path: 'empty.txt', size: 0 }]);
});

test('torrent review preserves binary piece-layer keys in single-file hybrid metadata', () => {
  const info = encode({ 'file tree': { 'one.txt': { '': { length: 3 } } },
    length: 3, 'meta version': 2, name: 'one.txt', pieces: 'a'.repeat(20) });
  const key = Buffer.alloc(32, 0xff);
  const other = Buffer.from(key);
  other[0] = 0xfe;
  const metadata = Buffer.concat([Buffer.from('d4:info' + info + '12:piece layersd32:'), other,
    Buffer.from('0:32:'), key, Buffer.from('0:ee')]);
  assert.deepEqual(decodeTorrentMetadata(metadata), [{ index: 0, path: 'one.txt', size: 3 }]);
});

test('padding keeps its original priority slot and only the padding attribute marks it', () => {
  const info = { files: [{ path: ['a.txt'], length: 3 }, { attr: 'hp', length: 16381 },
    { path: ['.pad', 'real.txt'], length: 2 }] };
  assert.deepEqual(decode(encode({ info })), [{ index: 0, path: 'a.txt', size: 3 },
    { index: 1, padding: true, size: 16381 }, { index: 2, path: '.pad/real.txt', size: 2 }]);
});

for (const raw of ['', 'd', 'l', 'i12', 'i-0e', 'i01e', 'i9007199254740992e', 'x', '4:ab', '-1:a', '01:a', 'd1:ae', 'di1ei2ee', 'd1:ai1e1:ai2ee', 'letrailing']) {
  test(`torrent parser rejects malformed input ${JSON.stringify(raw)}`, () => assert.throws(() => decode(raw), /invalid|missing/));
}

test('torrent parser bounds nesting, validates payloads, and reports pure v2 explicitly', () => {
  assert.throws(() => decode('l'.repeat(100) + 'e'.repeat(100)), /invalid/);
  for (const info of [{ name: 'bad', length: -1 }, { name: 'bad' }, { files: [] }, { files: [{ length: 2, path: 'bad' }] }])
    assert.throws(() => decode(encode({ info })), /invalid/);
  assert.throws(() => decode(encode({ info: { 'meta version': 2, 'file tree': {} } })), /v2/);
});

test('host responses follow Deluge tuples, distinguish offline statuses, and surface add errors', () => {
  assert.equal(daemonHostStatus(['id', 'Connected', '2.1'], 'id'), 'Connected');
  assert.equal(daemonHostStatus(['Online', '2.1'], 'id'), 'Online');
  assert.equal(daemonHostStatus({ status: 'Available' }, 'id'), 'Online');
  for (const status of ['Disconnected', 'Not connected', ['id', 'Offline', '2.1']])
    assert.equal(daemonHostStatus(status, 'id'), 'Offline');
  assert.equal(addedHostId([true, 'new-id']), 'new-id');
  assert.equal(addedHostId('old-id'), 'old-id');
  assert.throws(() => addedHostId([false, 'Host already exists']), /already exists/);
});

test('daemon discovery skips an unavailable status request and confirms connection', async () => {
  const calls = [];
  const call = async (method, params = []) => {
    calls.push([method, params]);
    if (method === 'web.connected') return calls.filter(([name]) => name === method).length > 1;
    if (method === 'web.get_hosts') return [['bad'], ['good']];
    if (method === 'web.get_host_status') {
      if (params[0] === 'bad') throw new Error('Unreachable host');
      return ['good', 'Online', '2.1'];
    }
    if (method === 'web.connect') assert.deepEqual(params, ['good']);
  };
  assert.equal(await connectHostedDaemon(call), true);
});

test('daemon discovery falls through failed handshakes in saved host order', async () => {
  const attempts = [];
  let current;
  const call = async (method, [id] = []) => {
    if (method === 'web.connected') return current === 'working';
    if (method === 'web.get_hosts') return [['stale'], ['previous'], ['working']];
    if (method === 'web.get_host_status') return [id, id === 'previous' ? 'Connected' : 'Online'];
    if (method === 'web.connect') {
      attempts.push(id);
      if (id === 'previous') throw new Error('Lost connection');
      current = id;
    }
  };
  assert.equal(await connectHostedDaemon(call), true);
  assert.deepEqual(attempts, ['previous', 'stale', 'working']);
});

test('RPC rejects broken responses but accepts null results and preserves authentication errors', async () => {
  for (const body of ['<html>bad</html>', '{}', 'null'])
    await assert.rejects(() => readRpcResponse(new Response(body)), /invalid RPC/);
  assert.equal(await readRpcResponse(new Response('{"result":null}')), null);
  await assert.rejects(() => readRpcResponse(new Response('{"error":{"code":1,"message":"Not authenticated"}}')), { message: 'Not authenticated', status: 401 });
  await assert.rejects(() => readRpcResponse(new Response('{}', { status: 401 })), { message: /session expired/, status: 401 });
});

test('proxy settings use numeric Deluge types while preserving credentials and routing flags', () => {
  for (const [type, label] of [[1, 'SOCKS4'], [2, 'SOCKS5'], [3, 'SOCKS5_AUTH'], [4, 'HTTP'], [5, 'HTTP_AUTH'], [6, 'I2P']]) {
    const previous = { type, hostname: 'old', port: 8080, username: 'test', password: 'fixture', force_proxy: true, proxy_peer_connections: false };
    const form = { ...proxyFormValues(previous), proxyHost: ' new ', proxyPort: '9090' };
    assert.equal(form.proxyEnabled, true);
    assert.equal(form.proxyType, label);
    assert.deepEqual(proxyConfig(previous, form), { ...previous, hostname: 'new', port: 9090 });
    assert.equal(proxyConfig(previous, { ...form, proxyEnabled: false }).type, 0);
  }
  assert.equal(proxyFormValues({ type: 0 }).proxyEnabled, false);
  assert.throws(() => proxyConfig(null, {}), /load/);
});

test('storage stays usable when browser access is blocked or writes exceed quota', () => {
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  try {
    Object.defineProperty(globalThis, 'localStorage', { configurable: true, get() { throw new Error('Blocked'); } });
    assert.equal(storage.getItem('review-missing'), null);
    storage.setItem('review-setting', 'new');
    assert.equal(storage.getItem('review-setting'), 'new');
    Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: { getItem: () => 'old', setItem() { throw new Error('Quota'); } } });
    storage.setItem('review-quota', 'new');
    assert.equal(storage.getItem('review-quota'), 'new');
  } finally {
    if (previous) Object.defineProperty(globalThis, 'localStorage', previous);
    else delete globalThis.localStorage;
  }
});
