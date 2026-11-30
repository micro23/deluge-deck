import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

let processHandle;
let base;
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const packageJson = JSON.parse(await readFile(path.join(root, 'package.json'), 'utf8'));

before(async () => {
  processHandle = spawn(process.execPath, ['server/index.mjs', '--demo'], { env: { ...process.env, HOST: '127.0.0.1', PORT: '0' }, stdio: ['ignore', 'pipe', 'pipe'] });
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('demo server did not start')), 5000);
    processHandle.stdout.on('data', (chunk) => {
      const url = chunk.toString().match(/listening at (http:\/\/127\.0\.0\.1:\d+)/)?.[1];
      if (url) { base = url; clearTimeout(timer); resolve(); }
    });
    processHandle.once('error', reject);
  });
});
after(() => processHandle?.kill());

test('health and session are available in demo mode', async () => {
  const health = await fetch(`${base}/api/health`).then((response) => response.json());
  assert.deepEqual(health, { ok: true, mode: 'demo', version: packageJson.version });
  const session = await fetch(`${base}/api/session`).then((response) => response.json());
  assert.equal(session.connected, true);
});

test('torrent feed contains normalized live-style records', async () => {
  const payload = await fetch(`${base}/api/torrents`).then((response) => response.json());
  assert.equal(payload.connected, true);
  assert.equal(Object.keys(payload.torrents).length, 4);
  assert.equal(payload.torrents.a7f1c22d8e4b6a1098aa11f232d9e04d5801b8a1.state, 'Downloading');
  assert.equal(typeof payload.stats.download_rate, 'number');
});

test('rpc mutations reconcile with the next torrent feed', async () => {
  const hash = 'd1c4a2f7e8894b70a6f4a8e2cf1200aa99887766';
  const response = await fetch(`${base}/api/rpc`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ method: 'core.resume_torrents', params: [[hash]] }) });
  assert.equal(response.ok, true);
  const feed = await fetch(`${base}/api/torrents`).then((r) => r.json());
  assert.equal(feed.torrents[hash].state, 'Downloading');
});

test('queue movement RPCs update demo torrent positions', async () => {
  const hash = 'e8c2a33d91b84714ac2a99e7f5b05c0a11aa8822';
  const call = (method) => fetch(`${base}/api/rpc`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ method, params: [[hash]] }) });
  assert.equal((await call('core.queue_top')).ok, true);
  let feed = await fetch(`${base}/api/torrents`).then((response) => response.json());
  assert.equal(feed.torrents[hash].queue, 0);
  assert.equal((await call('core.queue_down')).ok, true);
  feed = await fetch(`${base}/api/torrents`).then((response) => response.json());
  assert.equal(feed.torrents[hash].queue, 1);
  assert.equal((await call('core.queue_bottom')).ok, true);
  feed = await fetch(`${base}/api/torrents`).then((response) => response.json());
  assert.equal(feed.torrents[hash].queue, 3);
});

test('move storage RPC updates the torrent destination', async () => {
  const hash = 'a7f1c22d8e4b6a1098aa11f232d9e04d5801b8a1';
  const destination = 'D:\\Media\\Archive';
  const response = await fetch(`${base}/api/rpc`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ method: 'core.move_storage', params: [[hash], destination] }) });
  assert.equal(response.ok, true);
  const feed = await fetch(`${base}/api/torrents`).then((result) => result.json());
  assert.equal(feed.torrents[hash].save_path, destination);
});

test('file and folder renames persist in the demo file tree and distinguish root from child names', async () => {
  const folderHash = 'b3e1f2c9a0d441e2bd8c32a1234567890abcde12';
  const fileHash = 'd1c4a2f7e8894b70a6f4a8e2cf1200aa99887766';
  const call = (method, params) => fetch(`${base}/api/rpc`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ method, params }) });
  assert.equal((await call('core.rename_folder', [folderHash, 'Ambient Worlds — Focus Vol. 03', 'Ambient Focus Collection'])).ok, true);
  assert.equal((await call('core.rename_files', [fileHash, [[0, 'Design Systems Handbook.pdf']]])).ok, true);
  const feed = await fetch(`${base}/api/torrents`).then((result) => result.json());
  assert.equal(feed.torrents[folderHash].name, 'Ambient Focus Collection');
  assert.equal(feed.torrents[fileHash].name, 'Design Systems Handbook.pdf');
  const list = async (hash) => (await (await call('web.get_torrent_files', [hash])).json()).result;
  assert.ok((await list(folderHash)).every(file => file.path.startsWith('Ambient Focus Collection/')));
  assert.equal((await list(fileHash))[0].path, 'Design Systems Handbook.pdf');
  await call('core.rename_files', [folderHash, [[0, 'Ambient Focus Collection/Intro.flac']]]);
  assert.equal((await list(folderHash))[0].path, 'Ambient Focus Collection/Intro.flac');
  assert.equal((await (await call('web.get_torrent_status', [folderHash])).json()).result.name, 'Ambient Focus Collection');
});

test('file priority RPC toggles a demo file between wanted and skipped', async () => {
  const hash = 'a7f1c22d8e4b6a1098aa11f232d9e04d5801b8a1';
  const call = (method, params) => fetch(`${base}/api/rpc`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ method, params }) });
  assert.equal((await call('core.set_torrent_file_priorities', [hash, [4, 0]])).ok, true);
  const payload = await (await call('web.get_torrent_files', [hash])).json();
  assert.equal(payload.result[1].priority, 0);
  assert.ok(payload.result.every(file => Number.isFinite(file.progress) && Number.isFinite(file.availability)));
  const snapshot = (await (await call('core.get_torrent_status', [hash, ['files', 'file_priorities']])).json()).result;
  assert.deepEqual(snapshot.files, payload.result);
  assert.deepEqual(snapshot.file_priorities, [4, 0]);
  assert.equal((await call('core.set_torrent_options', [[hash], { file_priorities: [4, 4] }])).ok, true);
  assert.deepEqual((await (await call('core.get_torrent_status', [hash, ['file_priorities']])).json()).result.file_priorities, [4, 4]);
});

test('torrent status provides a copyable magnet URI', async () => {
  const hash = 'a7f1c22d8e4b6a1098aa11f232d9e04d5801b8a1';
  const response = await fetch(`${base}/api/rpc`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ method: 'web.get_torrent_status', params: [hash, ['magnet_uri']] }) });
  assert.equal(response.ok, true);
  const payload = await response.json();
  assert.match(payload.result.magnet_uri, new RegExp(`^magnet:\\?xt=urn:btih:${hash}&dn=`));
});

test('unknown rpc methods are rejected', async () => {
  const response = await fetch(`${base}/api/rpc`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ method: 'core.secret_method', params: [] }) });
  assert.equal(response.status, 400);
});

test('global limits, connection health, hosts, and plugins are live in demo mode', async () => {
  const call = (method, params = []) => fetch(`${base}/api/rpc`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ method, params }) }).then((response) => response.json()).then((payload) => payload.result);
  const before = await fetch(`${base}/api/torrents`).then(response => response.json());
  assert.equal(await call('core.pause_session'), true);
  let feed = await fetch(`${base}/api/torrents`).then((response) => response.json());
  assert.equal(feed.stats.download_rate, 0);
  assert.equal(typeof feed.stats.free_space, 'number');
  assert.equal(feed.stats.has_incoming_connections, true);
  assert.equal(await call('core.set_config', [{ max_download_speed: 2048, max_upload_speed: 512, max_connections_global: 80 }]), true);
  feed = await fetch(`${base}/api/torrents`).then((response) => response.json());
  assert.equal(feed.stats.max_download, 2048);
  assert.equal(feed.stats.max_upload, 512);
  assert.equal(feed.stats.max_num_connections, 80);
  assert.ok((await call('web.get_hosts')).length >= 2);
  const [, host] = await call('web.add_host', ['fixture.test', 58847, 'guest', '']);
  assert.equal(await call('web.connect', [host]), true);
  assert.equal((await fetch(`${base}/api/session`).then(response => response.json())).host.id, host);
  assert.equal((await call('web.get_host_status', [host]))[1], 'Connected');
  assert.equal(await call('web.connect', ['demo-local']), true);
  assert.equal(await call('web.remove_host', [host]), true);
  assert.ok(!(await call('web.get_hosts')).some(([id]) => id === host));
  const plugins = await call('web.get_plugins');
  assert.ok(plugins.enabled_plugins.includes('Label'));
  assert.ok(plugins.available_plugins.includes('Blocklist'));
  assert.equal(await call('core.resume_session'), true);
  feed = await fetch(`${base}/api/torrents`).then(response => response.json());
  assert.deepEqual(feed.torrents, before.torrents);
});

test('demo multi-file uploads and adds follow real Deluge result contracts', async () => {
  const form = new FormData();
  for (const name of ['first.torrent', 'second.torrent']) form.append('file', new Blob(['fixture']), name);
  const upload = await fetch(`${base}/api/upload`, { method: 'POST', body: form }).then(response => response.json());
  assert.equal(upload.success, true);
  assert.equal(upload.files.length, 2);
  const call = (method, params) => fetch(`${base}/api/rpc`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ method, params }) }).then(response => response.json()).then(payload => payload.result);
  const result = await call('web.add_torrents', [upload.files.map(file => ({ path: file, options: {} }))]);
  assert.equal(result.length, 2);
  assert.ok(result.every(([success, id]) => success === true && typeof id === 'string'));
  assert.notEqual(result[0][1], result[1][1]);
  const urlId = await call('core.add_torrent_url', ['https://example.test/Demo%20Archive.torrent', { add_paused: true, download_location: '/media/demo', sequential_download: true }]);
  assert.equal(typeof urlId, 'string');
  const feed = await fetch(`${base}/api/torrents`).then(response => response.json());
  for (const id of [...result.map(item => item[1]), urlId]) assert.ok(feed.torrents[id]);
  assert.equal(feed.torrents[urlId].name, 'Demo Archive');
  assert.equal(feed.torrents[urlId].state, 'Paused');
  assert.equal(feed.torrents[urlId].save_path, '/media/demo');
  assert.equal(feed.torrents[urlId].sequential_download, true);
  await call('core.set_torrent_options', [[urlId], { sequential_download: false }]);
  assert.equal((await call('web.get_torrent_status', [urlId])).sequential_download, false);
  await call('core.remove_torrents', [[...result.map(item => item[1]), urlId], false]);
});
