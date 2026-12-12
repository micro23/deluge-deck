import test from 'node:test';
import assert from 'node:assert/strict';
import { api } from '../src/app/api.js';
import { decodeTorrentMetadata } from '../src/app/torrent-metadata.js';
import { reviewTorrentFiles, sameTorrentFile } from '../src/app/torrent-queue.js';
import { preferenceFormValues, proxyFormValues, proxyConfig, savePreferenceSection } from '../src/app/preferences.js';
import { storage } from '../src/app/storage.js';
import { addedHostId, daemonHostStatus, connectDaemonHost, connectHostedDaemon, readRpcResponse } from './hosted-contracts.mjs';

const encode = (value) => {
  if (typeof value === 'number') return `i${value}e`;
  if (typeof value === 'string') return `${Buffer.byteLength(value)}:${value}`;
  if (Array.isArray(value)) return `l${value.map(encode).join('')}e`;
  return `d${Object.entries(value).map(([key, entry]) => encode(key) + encode(entry)).join('')}e`;
};
const decode = (value, version = '2.0.13.0') => decodeTorrentMetadata(Buffer.from(value), () => version);

test('v1 review uses native collision names and keeps file indexes across folders and padding', async () => {
  const payload = [['Clip.mp4'], ['clip.mp4'], ['Clip.mp4'], ['clip.1.mp4'], ['a'], ['A', 'b'],
    ['pad.bin'], ['pad.bin'], ['PAD.bin'], ['Café.txt'], ['CAFÉ.txt'], ['café.TXT'], ['\ufeff中文.txt'],
    ['.', 'dir/name', 'x\u202ey.txt'], [''], ['_']];
  const files = payload.map((path, index) => ({ path, length: 1, ...([6, 7].includes(index) ? { attr: 'p' } : {}) }));
  const rows = await decode(encode({ info: { files } }));
  assert.deepEqual(rows.map(row => row.path ?? 'padding'), ['Clip.mp4', 'clip.1.mp4', 'Clip.2.mp4', 'clip.1.1.mp4',
    'a.1', 'A/b', 'padding', 'padding', 'PAD.1.bin', 'Café.txt', 'CAFÉ.txt', 'café.1.TXT', '\ufeff中文.txt',
    '_/dirname/xy.txt', '_.1', '_.2']);
  assert.deepEqual(rows.map(row => row.index), files.map((_, index) => index));
});

test('v1 ignores UTF-8 extension fields of the wrong type just as the native reader does', async () => {
  const single = { name: 'good.txt', 'name.utf-8': [], length: 1 };
  const multi = { files: [{ path: ['good.txt'], 'path.utf-8': 'not a list', length: 1 }] };
  for (const info of [single, multi]) {
    assert.deepEqual(await decode(encode({ info })), [{ index: 0, path: 'good.txt', size: 1 }]);
  }
});

test('pure v2 previews disambiguate file paths without changing native padding slots', async () => {
  const leaf = size => ({ '': { length: size, 'pieces root': 'a'.repeat(32) } });
  const tree = { 'Clip.mp4': leaf(1), 'clip.mp4': leaf(2) };
  const info = { 'file tree': tree, 'meta version': 2, name: 'Set', 'piece length': 16384 };
  const rows = await decode(encode({ info }));
  assert.deepEqual(rows.map(row => [row.index, row.path || 'padding']), [[0, 'Clip.mp4'], [1, 'padding'],
    [2, 'clip.1.mp4'], [3, 'padding']]);
});

test('torrent review reads single and multi-file metadata with UTF-8 names and byte lengths', async () => {
  assert.deepEqual(await decode(encode({ info: { name: 'café.txt', length: 12 } })), [{ index: 0, path: 'café.txt', size: 12 }]);
  assert.deepEqual(await decode(encode({ info: { files: [
    { path: ['folder', 'fallback.txt'], 'path.utf-8': ['folder', '日本語.txt'], length: 42 },
    { path: ['empty.txt'], length: 0 },
  ] } })), [{ index: 0, path: 'folder/日本語.txt', size: 42 }, { index: 1, path: 'empty.txt', size: 0 }]);
});

test('torrent review preserves binary piece-layer keys in single-file hybrid metadata', async () => {
  const info = encode({ 'file tree': { 'one.txt': { '': { length: 3 } } },
    length: 3, 'meta version': 2, name: 'one.txt', pieces: 'a'.repeat(20) });
  const key = Buffer.alloc(32, 0xff);
  const other = Buffer.from(key);
  other[0] = 0xfe;
  const metadata = Buffer.concat([Buffer.from('d4:info' + info + '12:piece layersd32:'), other,
    Buffer.from('0:32:'), key, Buffer.from('0:ee')]);
  assert.deepEqual(await decodeTorrentMetadata(metadata), [{ index: 0, path: 'one.txt', size: 3 }]);
});

test('v1 symlinks retain their file indexes and use no disk space', async () => {
  const info = { files: [
    { path: ['file.txt'], length: 12 },
    { attr: 'l', path: ['link'], 'symlink path': ['file.txt'] },
    { attr: 'l', path: ['alias'], 'symlink path': ['file.txt'], length: 12 },
  ] };
  assert.deepEqual(await decode(encode({ info })), [{ index: 0, path: 'file.txt', size: 12 },
    { index: 1, path: 'link', size: 0 }, { index: 2, path: 'alias', size: 0 }]);
});

test('damaged v1 piece tables are rejected before upload, counting explicit padding', async () => {
  const info = { name: 'set', 'piece length': 4, pieces: 'h'.repeat(40),
    files: [{ length: 1, path: ['file'] }, { attr: 'p', length: 4 }] };
  assert.equal((await decode(encode({ info }))).length, 2);
  for (const count of [20, 60]) {
    await assert.rejects(decode(encode({ info: { ...info, pieces: 'h'.repeat(count) } })), /do not match its file sizes/);
  }
  await assert.rejects(decode(encode({ info: { ...info, pieces: 'h'.repeat(39) } })), /incomplete BitTorrent v1 piece hash/);
  await assert.rejects(decode(encode({ info: { name: '.', length: 1 } })), /invalid/);
});

test('BEP 47 padding keeps its original slot and a .pad directory alone does not mark it', async () => {
  const info = { files: [{ path: ['a.txt'], length: 3 }, { attr: 'hp', length: 16381 },
    { path: ['.pad', 'real.txt'], length: 2 }] };
  assert.deepEqual(await decode(encode({ info })), [{ index: 0, path: 'a.txt', size: 3 },
    { index: 1, padding: true, size: 16381 }, { index: 2, path: '.pad/real.txt', size: 2 }]);
});

test('legacy BitComet alignment matches native v1 paths including alternate UTF-8 names', async () => {
  const info = { name: 'collection', files: [
    { length: 5, path: ['first'] },
    { length: 13, path: ['alternate'], 'path.utf-8': ['dir_____padding_file_0', 'alignment'] },
    { length: 7, path: ['_____padding_file_1'], 'path.utf-8': ['last'] },
  ] };
  assert.deepEqual(await decode(encode({ info })), [{ index: 0, path: 'first', size: 5 },
    { index: 1, padding: true, size: 13 }, { index: 2, path: 'last', size: 7 }]);
});

test('same-name intake preserves the original uploads and compares equal lengths through the last chunk', async () => {
  const make = c => new File(['x'.repeat(64 * 1024), c], 'collection.torrent', { lastModified: 42 });
  const [a, b, duplicate] = [make('a'), make('b'), make('a')];
  const items = reviewTorrentFiles([a, b]);
  assert.deepEqual(items.files.map(item => item.name), ['collection.torrent', 'collection.torrent (2)']);
  assert.equal(items.files[1].source, b);
  assert.equal(reviewTorrentFiles([duplicate], items.files.map(file => file.name)).files[0].name, 'collection.torrent (3)');
  const signal = new AbortController().signal;
  assert.equal(await sameTorrentFile(a, b, signal), false);
  assert.equal(await sameTorrentFile(a, duplicate, signal), true);
  // These equal-length strings share their FNV-1a fingerprint.
  const colliding = text => new File([text], 'collision.torrent');
  assert.equal(await sameTorrentFile(colliding('045e473a'), colliding('592c4464'), signal), false);
});

test('equal-size same-name batches read each distinct file a bounded number of times', async () => {
  let bytesRead = 0;
  const chunk = 64 * 1024;
  const files = Array.from({ length: 32 }, (_, index) => {
    const source = new Blob(['a'.repeat(3 * chunk - 2), String(index).padStart(2, '0')]);
    return { name: 'download.torrent', size: source.size, slice(start, end) {
      const part = source.slice(start, end);
      bytesRead += part.size;
      return part;
    } };
  });
  const signal = new AbortController().signal;
  for (let i = 0; i < files.length; i++) {
    for (let j = 0; j < i; j++) assert.equal(await sameTorrentFile(files[i], files[j], signal), false);
  }
  assert.equal(bytesRead, files.length * 3 * chunk, 'Each file is read exactly once, including its shared prefix');
});

test('cancelling a stalled duplicate read releases review and leaves no cached fingerprint', async () => {
  const controller = new AbortController();
  let release;
  const stalled = new Promise(resolve => { release = resolve; });
  let reads = 0;
  const file = { name: 'batch.torrent', size: 1, slice() {
    reads++;
    return reads === 1 ? { arrayBuffer: () => stalled } : new Blob(['a']);
  } };
  const peer = new File(['a'], file.name);
  const comparison = sameTorrentFile(file, peer, controller.signal);
  controller.abort();
  await assert.rejects(comparison, { name: 'AbortError' });
  release(new Uint8Array([0]).buffer);
  assert.equal(await sameTorrentFile(file, peer, new AbortController().signal), true);
  assert.equal(reads, 3, 'A retry recomputes the prefix and verifies exact bytes');
});

for (const raw of ['', 'd', 'l', 'i12', 'i-0e', 'i01e', 'i9007199254740992e', 'x', '4:ab', '-1:a', '01:a', 'd1:ae', 'di1ei2ee', 'd1:ai1e1:ai2ee', 'letrailing']) {
  test(`torrent parser rejects malformed input ${JSON.stringify(raw)}`, () => assert.rejects(decode(raw), /invalid|missing/));
}

test('torrent parser bounds nesting, validates payloads, and rejects empty v2 trees', async () => {
  await assert.rejects(decode('l'.repeat(100) + 'e'.repeat(100)), /invalid/);
  for (const info of [{ name: 'bad', length: -1 }, { name: 'bad' }, { files: [] }, { files: [{ length: 2, path: 'bad' }] }])
    await assert.rejects(decode(encode({ info })), /invalid/);
  await assert.rejects(decode(encode({ info: { 'file tree': {}, 'meta version': 2, 'piece length': 16384 } })), /invalid/);
});

test('v2 review keeps byte order, UTF-8 names, empty files and daemon-specific padding slots', async () => {
  const leaf = (length) => encode({ '': length ? { length, 'pieces root': 'x'.repeat(32) } : { length } });
  const tree = 'd2:10' + leaf(2) + '1:2' + leaf(0) + '3:dir' + 'd9:café.txt' + leaf(16384) + 'e' + '3:end' + leaf(1) + 'e';
  const torrent = 'd4:infod9:file tree' + tree + '12:meta versioni2e4:name4:root12:piece lengthi16384eee';
  const layout = rows => rows.map(row => [row.index, row.path || 'padding', row.size]);
  assert.deepEqual(layout(await decode(torrent)), [[0, '10', 2], [1, 'padding', 16382], [2, '2', 0],
    [3, 'dir/café.txt', 16384], [4, 'end', 1], [5, 'padding', 16383]]);
  assert.deepEqual(layout(await decode(torrent, '2.0.3.0')), [[0, '10', 2], [1, '2', 0],
    [2, 'padding', 16382], [3, 'dir/café.txt', 16384], [4, 'end', 1]]);
  await assert.rejects(decode(torrent, '1.2.19.0'), /libtorrent 2/);
  await assert.rejects(decode(torrent, ''), /identify/);
});

test('pure v2 requires canonical dictionary order inside info while allowing legacy v1 and outer metadata', async () => {
  const leaf = encode({ '': { length: 1, 'pieces root': 'x'.repeat(32) } });
  const info = tree => 'd9:file tree' + tree + '12:meta versioni2e4:name4:root12:piece lengthi16384ee';
  const ordered = 'd1:a' + leaf + '1:z' + leaf + 'e';
  const reversed = 'd1:z' + leaf + '1:a' + leaf + 'e';
  await assert.rejects(decode('d4:info' + info(reversed) + 'e'), /out-of-order metadata keys/);
  await assert.rejects(decode('d4:infod12:meta versioni2e9:file tree' + ordered + '4:name4:root12:piece lengthi16384eee'), /out-of-order metadata keys/);
  assert.equal((await decode('d4:info' + info(ordered) + '7:comment1:xe')).length, 4);
  assert.deepEqual(await decode(encode({ info: { name: 'legacy', length: 2 } })), [{ index: 0, path: 'legacy', size: 2 }]);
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
    if (method === 'web.connect') {
      assert.deepEqual(params, ['good']);
      return ['core.get_libtorrent_version'];
    }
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
      return id === 'working' ? ['core.get_libtorrent_version'] : null;
    }
  };
  assert.equal(await connectHostedDaemon(call), true);
  assert.deepEqual(attempts, ['previous', 'stale', 'working']);
});

test('a failed daemon login can leave a connected but unauthenticated transport', async () => {
  const calls = [];
  let valid = false;
  const call = async method => {
    calls.push(method);
    if (method === 'web.connect') return null;
    if (method === 'web.connected') return true;
    if (method === 'core.get_libtorrent_version') {
      if (!valid) throw new Error('NotAuthorizedError: Auth level too low: 0 < 5');
      return '2.0.13.0';
    }
  };
  assert.equal(await connectDaemonHost(call, 'denied'), false);
  assert.deepEqual(calls, ['web.connect', 'web.connected', 'core.get_libtorrent_version', 'web.disconnect']);
  valid = true;
  calls.length = 0;
  assert.equal(await connectDaemonHost(call, 'denied'), false);
  assert.ok(!calls.includes('web.disconnect'), 'preserve a working connection established by another client');
});

test('session restore recovers a bad transport left by another client without disconnecting on a read timeout', async () => {
  const calls = [];
  let failure = new Error('Auth level too low: 0 < 5');
  const call = async (method, params) => {
    calls.push(method);
    if (method === 'web.connected') return true;
    if (method === 'core.get_libtorrent_version') throw failure;
    if (method === 'web.get_hosts') return [['working']];
    if (method === 'web.get_host_status') return [params[0], 'Online'];
    if (method === 'web.connect') return ['core.get_libtorrent_version'];
  };
  assert.equal(await connectHostedDaemon(call), true);
  assert.ok(calls.indexOf('web.disconnect') < calls.indexOf('web.connect'));
  calls.length = 0;
  failure = new Error('Upstream timeout');
  await assert.rejects(connectHostedDaemon(call), /timeout/);
  assert.ok(!calls.includes('web.disconnect'));
});

test('RPC rejects broken responses but accepts null results and preserves authentication errors', async () => {
  for (const body of ['<html>bad</html>', '{}', 'null'])
    await assert.rejects(() => readRpcResponse(new Response(body)), /invalid RPC/);
  assert.equal(await readRpcResponse(new Response('{"result":null}')), null);
  await assert.rejects(() => readRpcResponse(new Response('{"error":{"code":1,"message":"Not authenticated"}}')), { message: 'Not authenticated', status: 401 });
  await assert.rejects(() => readRpcResponse(new Response('{}', { status: 401 })), error =>
    error.status === 401 && !error.sessionExpired && error.message.includes('HTTP 401'));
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

test('preferences keep saved proxy passwords out of the draft and verify the endpoint before replacing one', async () => {
  let config = { proxy: { type: 3, username: 'account', password: 'existing', port: 1080, hostname: 'one.test' } };
  const writes = [];
  const call = async (method, [changes] = []) => {
    if (method === 'core.get_config_values') return config;
    assert.equal(method, 'core.set_config');
    writes.push(changes);
    config = { ...config, ...changes };
  };
  const baseline = preferenceFormValues(config);
  assert.equal(baseline.proxyPassword, '');
  config = { proxy: { ...config.proxy, hostname: 'two.test', password: 'rotated' } };
  await assert.rejects(savePreferenceSection(call, 'proxy', baseline, { ...baseline, proxyPassword: 'replacement' }), /connection changed/);
  assert.equal(writes.length, 0);
  const latest = preferenceFormValues(config);
  const saved = await savePreferenceSection(call, 'proxy', latest, { ...latest, proxyPassword: 'replacement' });
  assert.equal(writes[0].proxy.password, 'replacement');
  assert.equal(saved.proxyPassword, '');
  assert.equal(saved.hasProxyPassword, true);
  await savePreferenceSection(call, 'proxy', saved, { ...saved, clearProxyPassword: true });
  assert.equal(writes[1].proxy.password, '');
});

test('preferences preserve both ends of a listen range across unrelated changes and reject invalid ranges', async () => {
  let config = { listen_ports: [50000, 50010], random_port: false };
  const writes = [];
  const call = async (method, [changes] = []) => {
    if (method === 'core.get_config_values') return config;
    writes.push(changes);
    config = { ...config, ...changes };
  };
  const baseline = preferenceFormValues(config);
  config = { ...config, listen_ports: [50100, 50150] };
  const saved = await savePreferenceSection(call, 'network', baseline, { ...baseline, randomPort: true });
  assert.deepEqual(writes, [{ random_port: true }]);
  assert.equal(saved.networkPort, '50100-50150');
  for (const port of ['50100-1','100-65536','0','1.5','']) {
    await assert.rejects(savePreferenceSection(call, 'network', saved, { ...saved, networkPort: port }), /Enter a port/);
  }
  assert.equal(writes.length, 1);
  await savePreferenceSection(call, 'network', saved, { ...saved, networkPort: '55000' });
  assert.deepEqual(writes[1], { listen_ports: [55000, 55000] });
});

test('retrying a partial path save preserves external edits and reads only path settings', async () => {
  let config = { download_location: '/old', move_completed_path: '/done', move_completed: true };
  let readOnly = true;
  const writes = [];
  const call = async (method, [argument]) => {
    if (method === 'core.get_config_values') {
      assert.deepEqual([...argument].sort(), Object.keys(config).sort());
      return { ...config };
    }
    assert.equal(method, 'core.set_config');
    writes.push(argument);
    for (const [key, value] of Object.entries(argument)) {
      if (!readOnly || key !== 'move_completed_path') config[key] = value;
    }
  };
  let baseline = preferenceFormValues(config);
  let draft = { ...baseline, downloadLocation:'/new', completedPath:'/finished' };
  await assert.rejects(savePreferenceSection(call, 'paths', baseline, draft), error => {
    assert.equal(error.field, 'completedPath');
    assert.deepEqual(error.remaining, { completedPath:'/finished' });
    baseline = { ...baseline, ...error.reported };
    draft = { ...draft, ...error.reported, ...error.remaining };
    return true;
  });
  config.download_location = '/external';
  readOnly = false;
  const saved = await savePreferenceSection(call, 'paths', baseline, draft);
  assert.deepEqual(writes[1], { move_completed_path:'/finished' });
  assert.equal(saved.downloadLocation, '/external');
  assert.equal(saved.completedPath, '/finished');
});

test('storage stays usable when browser access is blocked or writes exceed quota', () => {
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  try {
    Object.defineProperty(globalThis, 'localStorage', { configurable: true, get() { throw new Error('Blocked'); } });
    assert.equal(storage.getItem('review-missing'), null);
    storage.setItem('review-setting', 'new');
    assert.equal(storage.getItem('review-setting'), 'new');
    assert.equal(storage.removeItem('review-setting'), false);
    assert.equal(storage.getItem('review-setting'), null);
    Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: { getItem: () => 'old', setItem() { throw new Error('Quota'); } } });
    storage.setItem('review-quota', 'new');
    assert.equal(storage.getItem('review-quota'), 'new');
  } finally {
    if (previous) Object.defineProperty(globalThis, 'localStorage', previous);
    else delete globalThis.localStorage;
  }
});

test('bulk uploads preserve file order across size and part limits and stop on an incomplete reply', async t => {
  globalThis.window = {};
  t.after(() => { delete globalThis.window; });
  const files = Array.from({ length: 37 }, (_, index) => new File(['fixture'], `part-${index}.torrent`));
  // The request/progress decisions only use File.size. Small bodies keep this
  // unit test inexpensive while exercising the real FormData upload path.
  for (const file of files.slice(0, 2)) Object.defineProperty(file, 'size', { value: 33 * 1024 * 1024 });
  const batches = [];
  let failPart;
  t.mock.method(globalThis, 'fetch', async (url, { body }) => {
    assert.equal(url, '/api/upload');
    const names = body.getAll('file').map(file => file.name);
    batches.push(names);
    return Response.json({ success: true, files: names.includes(failPart) ? [] : names });
  });
  const progress = [];
  assert.deepEqual(await api.upload(files, (start, end) => progress.push([start, end])), files.map(file => file.name));
  assert.deepEqual(progress, [[1, 1], [2, 33], [34, 37]]);
  failPart = 'part-20.torrent';
  batches.length = 0;
  await assert.rejects(api.upload(files), /did not accept/);
  assert.equal(batches.length, 2);
});
