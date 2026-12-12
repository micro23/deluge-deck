import http from 'node:http';
import { randomBytes } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { acceptedEncodings, serveStatic } from './static.mjs';
import { gzip, constants as zlib } from 'node:zlib';
import { promisify } from 'node:util';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { CookieJar } from 'tough-cookie';
import { CONNECTION_HEADER, connectDaemonHost, connectHostedDaemon, daemonUnavailable, endWebSession, readRpcResponse, MAX_TORRENT_FILE_BYTES, UI_KEYS } from './hosted-contracts.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PACKAGE = JSON.parse(await readFile(path.join(ROOT, 'package.json'), 'utf8'));
const VERSION = PACKAGE.version;
const PORT = Number(process.env.PORT || 8118);
const HOST = process.env.HOST || '127.0.0.1';
const DEMO = process.env.DELUGE_DEMO === '1' || process.argv.includes('--demo');
// The raw 64 MiB allowance is for metainfo. Multipart requests also carry
// per-file MIME headers, filenames, and boundaries.
const MAX_UPLOAD_BODY = MAX_TORRENT_FILE_BYTES + 1024 * 1024;
const ALLOWED_METHODS = new Set([
  'delugedeck.get_speed_history',
  'auth.login', 'auth.check_session', 'auth.delete_session', 'web.connected', 'web.connect', 'web.disconnect',
  'web.update_ui', 'web.get_torrent_status', 'web.get_torrent_files', 'web.get_torrent_info', 'core.get_torrent_status',
  'web.add_torrents', 'web.download_torrent_from_url', 'core.add_torrent_magnet', 'core.add_torrent_url', 'core.get_magnet_uri',
  'core.pause_torrents', 'core.resume_torrents', 'core.remove_torrents', 'core.force_recheck',
  'core.force_reannounce', 'core.queue_top', 'core.queue_up', 'core.queue_down', 'core.queue_bottom',
  'core.set_torrent_options', 'core.move_storage', 'core.set_torrent_file_priorities', 'core.rename_files', 'core.rename_folder',
  'core.pause_session', 'core.resume_session', 'core.get_session_status', 'core.get_config',
  'core.set_config', 'core.get_config_values', 'core.get_free_space', 'core.get_libtorrent_version', 'system.listMethods', 'web.get_hosts', 'web.get_host_status', 'web.add_host', 'web.remove_host', 'web.get_plugins',
]);
const readOnlyRpc = method => /^(?:core|web|label)\.get_/.test(method) ||
  ['web.update_ui', 'web.connected', 'auth.check_session', 'system.listMethods', 'delugedeck.get_speed_history'].includes(method);
const daemonChanges = new Set();
const discoveries = new Set();
const changesDaemon = method => method === 'web.connect' || method === 'web.disconnect';
const connectionBusy = () => Object.assign(new Error('A daemon switch is in progress. Try again when it finishes.'), { status: 503 });
function checkConnection(req, session, client) {
  const expected = req.headers[CONNECTION_HEADER];
  if (!expected || !session) return;
  if (session.client !== client || (client?.cookie && expected !== client.connectionId))
    throw Object.assign(new Error('The Deluge connection changed. Reopen the current library to continue.'), { status: 409, connectionChanged: true });
  if (!client?.cookie) return;
  if (daemonChanges.has(client.switchScope)) throw connectionBusy();
}

const json = (value) => JSON.stringify(value);
const gzipFeed = promisify(gzip);
function send(res, status, body, headers = {}) {
  const payload = typeof body === 'string' ? body : json(body);
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...headers });
  res.end(payload);
}
function error(res, status, message, { sessionExpired = false, connectionChanged = false } = {}) {
  if (connectionChanged) res.setHeader('x-deluge-deck-connection-changed', '1');
  send(res, status, { error: message, ...(sessionExpired && { sessionExpired: true }), ...(connectionChanged && { connectionChanged: true }) });
}
function cancelReadOnClose(res) {
  const controller = new AbortController();
  if (res.destroyed) controller.abort();
  else res.once('close', () => controller.abort());
  return controller.signal;
}
// All subscribers to one upstream poll receive the same timestamp and bytes.
// Do not retain the encoded snapshot once those responses have finished.
function prepareTorrentFeed(result) {
  const payload = json({ ...result, fetchedAt: Date.now() });
  let compressed;
  return {
    payload, size: Buffer.byteLength(payload),
    gzip: () => compressed ??= gzipFeed(payload, { level: zlib.Z_BEST_SPEED }),
  };
}
async function sendTorrentFeed(req, res, feed, check = () => {}) {
  const { payload, size } = feed;
  const accepted = acceptedEncodings(req.headers['accept-encoding']);
  const encoding = accepted.find(name => name === 'identity' ||
    (name === 'gzip' && (size >= 4096 || !accepted.includes('identity'))));
  res.setHeader('vary', 'Accept-Encoding');
  if (!encoding) return error(res, 406, 'No acceptable content encoding.');
  if (encoding === 'identity') return send(res, 200, payload, { 'content-length': size });
  const body = await feed.gzip();
  if (res.destroyed) return;
  check(); // A switch can finish while the compression worker is busy.
  res.writeHead(200, {
    'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store',
    'content-encoding': 'gzip', 'content-length': body.length,
  });
  res.end(body);
}
async function bodyBuffer(req, limit = MAX_UPLOAD_BODY) {
  const chunks = []; let size = 0;
  for await (const chunk of req) { size += chunk.length; if (size > limit) throw new Error('Request is too large.'); chunks.push(chunk); }
  return Buffer.concat(chunks);
}
async function bodyJson(req) {
  const raw = await bodyBuffer(req, 1024 * 1024);
  if (!raw.length) return {};
  try { return JSON.parse(raw.toString('utf8')); } catch { throw Object.assign(new Error('Request body must be valid JSON.'), { status: 400 }); }
}
function normalizeUrl(value) {
  const candidate = String(value || '').trim();
  let parsed;
  try { parsed = new URL(candidate || 'http://127.0.0.1:8112'); }
  catch { throw Object.assign(new Error('Enter a valid Deluge Web URL, including http:// or https://.'), { status: 400 }); }
  if (!['http:', 'https:'].includes(parsed.protocol) || parsed.username || parsed.password)
    throw Object.assign(new Error('Use an HTTP or HTTPS Deluge Web URL without embedded credentials.'), { status: 400 });
  parsed.hash = '';
  parsed.search = '';
  return parsed.toString().replace(/\/$/, '');
}
function delugeEndpoint(baseUrl, resource) {
  // A companion can target a reverse-proxy subpath such as /deluge.  Appending
  // with URL semantics retains that base path rather than silently using /json.
  return new URL(resource, `${baseUrl}/`).toString();
}
const signedOutSession = delugeUrl => ({ mode: 'live', authenticated: false, connected: false, delugeUrl });
function initialSession() {
  try {
    return signedOutSession(normalizeUrl(process.env.DELUGE_URL));
  } catch {
    return { ...signedOutSession(''), sessionMessage: 'The configured Deluge Web address is invalid. Enter the correct address to sign in.' };
  }
}
const loopbackAliases = new Set(['localhost', 'localhost.', '127.0.0.1', '[::1]', '[::ffff:7f00:1]']);
function safeOrigin(req) {
  try {
    const authority = new URL(`http://${req.headers.host || ''}`);
    // Loopback listeners must reject DNS rebinding hosts even without Origin.
    const loopback = ['127.0.0.1', 'localhost', '[::1]', '::1'];
    if (loopback.includes(HOST) && !loopback.includes(authority.hostname)) return false;
    if (req.headers['sec-fetch-site'] === 'cross-site') return false;
    if (!req.headers.origin) return true;
    const origin = new URL(req.headers.origin);
    return ['http:', 'https:'].includes(origin.protocol) && origin.host === authority.host;
  } catch { return false; }
}

class DelugeClient {
  connectionId = randomBytes(16).toString('hex');
  constructor(baseUrl = process.env.DELUGE_URL) {
    this.baseUrl = normalizeUrl(baseUrl);
  }
  cookies = new CookieJar();
  connected = false;
  host = null;
  methods = null;
  requestId = 1;
  knownHosts = [];
  restoring = null;
  pendingFeed = null;
  get switchScope() {
    const url = new URL(this.baseUrl);
    if (loopbackAliases.has(url.hostname)) url.hostname = 'localhost';
    return url.href;
  }
  get cookie() {
    return this.cookies.getCookieStringSync(delugeEndpoint(this.baseUrl, 'json'));
  }
  async post(resource, contentType, body, signal) {
    const url = delugeEndpoint(this.baseUrl, resource);
    const cookie = this.cookies.getCookieStringSync(url);
    const deadline = AbortSignal.timeout(30000);
    const response = await fetch(url, {
      method: 'POST', headers: { 'content-type': contentType, ...(cookie && { cookie }) },
      body, signal: signal ? AbortSignal.any([signal, deadline]) : deadline, redirect: 'error',
    });
    for (const value of response.headers.getSetCookie()) {
      this.cookies.setCookieSync(value, url, { ignoreError: true });
    }
    return response;
  }
  async rpc(method, params = [], signal, discovery) {
    if (!ALLOWED_METHODS.has(method) && !method.startsWith('label.')) throw new Error(`RPC method is not enabled: ${method}`);
    const writing = !readOnlyRpc(method);
    const switching = changesDaemon(method);
    const scope = switching && this.switchScope;
    if (switching) {
      if (daemonChanges.has(scope)) throw connectionBusy();
      daemonChanges.add(scope);
      // A host status check that started before this switch must not resume
      // afterwards and reconnect its old daemon. Include pending logins,
      // which have no browser session or connection header yet.
      for (const pending of discoveries) {
        if (pending.scope === scope && pending !== discovery) pending.controller.abort(connectionBusy());
      }
    }
    if (writing) this.pendingFeed = null;
    let result;
    try {
      const response = await this.post('json', 'application/json', json({ method, params, id: this.requestId++ }), signal);
      result = await readRpcResponse(response);
    } finally {
      // A refresh after an action must not reuse a snapshot started before
      // that action, including reads started while the write was in flight.
      if (writing) this.pendingFeed = null;
      if (switching) {
        daemonChanges.delete(scope);
        // Deluge Web shares its daemon connection across Web login cookies.
        const affected = new Set([this]);
        for (const session of sessions.values()) {
          if (session.client.switchScope === scope) affected.add(session.client);
        }
        const verified = method === 'web.connect' && (result === true || (Array.isArray(result) && result.length > 0));
        const [id, host, port] = verified ? this.knownHosts.find(entry => entry?.[0] === params[0]) || params : [];
        for (const client of affected) {
          client.connectionId = randomBytes(16).toString('hex');
          client.pendingFeed = null;
          client.connected = false;
          client.methods = null;
          if (client.baseUrl !== this.baseUrl) {
            // IPv4 and IPv6 loopback can also serve separate WebUIs. Let the
            // alias confirm its own connection when the user reopens it.
            client.host = null;
          } else if (verified) client.host = { id, host, port, status: 'Connected' };
        }
      }
    }
    if (method === 'web.get_hosts' && Array.isArray(result)) {
      this.knownHosts = result;
    }
    return result;
  }
  async torrentFeed(signal) {
    signal.throwIfAborted();
    if (!this.pendingFeed) {
      const read = { controller: new AbortController(), subscribers: 0 };
      read.promise = this.rpc('web.update_ui', [UI_KEYS, {}], read.controller.signal).then(prepareTorrentFeed).finally(() => {
        if (this.pendingFeed === read) this.pendingFeed = null;
      });
      this.pendingFeed = read;
    }
    const read = this.pendingFeed;
    read.subscribers++;
    let abort;
    const cancelled = new Promise((_, reject) => {
      abort = () => reject(signal.reason);
      signal.addEventListener('abort', abort, { once: true });
    });
    try {
      return await Promise.race([read.promise, cancelled]);
    } finally {
      signal.removeEventListener('abort', abort);
      if (--read.subscribers === 0) {
        if (this.pendingFeed === read) this.pendingFeed = null;
        read.controller.abort();
      }
    }
  }
  async login(password, hostId, isCurrent) {
    if (!password || typeof password !== 'string') throw Object.assign(new Error('Enter your Deluge Web password.'), { status: 400 });
    return this.discover(hostId, isCurrent, async () => {
      const ok = await this.rpc('auth.login', [password]).catch((e) => { throw new Error(`Could not reach Deluge Web: ${e.message}`); });
      if (typeof ok !== 'boolean') throw new Error('Deluge Web returned an invalid login response.');
      if (!ok) throw Object.assign(new Error('Deluge rejected that password.'), { status: 401 });
      if (!this.cookie) throw new Error('Deluge did not create a Web session.');
      return true;
    });
  }
  async discover(hostId, isCurrent = () => true, authenticate) {
    const pending = { scope: this.switchScope, controller: new AbortController() };
    const { signal } = pending.controller;
    const check = () => {
      signal.throwIfAborted();
      if (daemonChanges.has(pending.scope) || !isCurrent()) throw connectionBusy();
    };
    const call = async (method, params) => {
      check();
      return this.rpc(method, params, readOnlyRpc(method) ? signal : undefined, pending);
    };
    // A switch can start and finish during authentication. Register before
    // either handshake so even a candidate without a browser session is
    // invalidated. Only the read-only session check is safe to abort.
    discoveries.add(pending);
    try {
      check();
      const authenticated = await authenticate(signal);
      check();
      if (!authenticated) return signedOutSession(this.baseUrl);
      let connected;
      if (hostId) {
        const hosts = await call('web.get_hosts');
        const host = hosts?.find((item) => item[0] === hostId);
        if (!host) throw Object.assign(new Error('The selected Deluge daemon host is not configured.'), { status: 400 });
        if (await call('web.connected')) await call('web.disconnect');
        if (!await connectDaemonHost(call, hostId))
          throw new Error('Deluge Web could not connect to the selected daemon host.');
        connected = true;
      } else {
        connected = await connectHostedDaemon(call, this.host?.id).catch(daemonUnavailable);
      }
      // Discovery treats unavailable hosts as offline. Recheck our own
      // revision before committing a result, even when those reads failed.
      check();
      const methods = connected ? this.methods ?? await call('system.listMethods').catch(daemonUnavailable) : null;
      check();
      this.connected = connected;
      this.methods = Array.isArray(methods) ? methods : null;
      return { mode: 'live', authenticated: true, connected, delugeUrl: this.baseUrl, host: connected ? this.host : null, methods: this.methods ?? [] };
    } finally {
      discoveries.delete(pending);
    }
  }
  async authenticated(signal) {
    if (!this.cookie) return false;
    const authenticated = await this.rpc('auth.check_session', [], signal).catch((error) => {
      if (error.sessionExpired) return false;
      throw error;
    });
    if (typeof authenticated !== 'boolean') throw new Error('Deluge Web returned an invalid session check.');
    return authenticated;
  }
  session(isCurrent) {
    // Multiple tabs can restore the same browser session at once. Share the
    // handshake so they cannot issue competing web.connect calls.
    this.restoring ??= this.restoreSession(isCurrent).finally(() => { this.restoring = null; });
    return this.restoring;
  }
  async restoreSession(isCurrent) {
    try {
      return await this.discover(undefined, isCurrent, signal => this.authenticated(signal));
    } catch (error) {
      if (error.sessionExpired) return signedOutSession(this.baseUrl);
      throw error;
    }
  }
  async upload(req, check = () => {}) {
    const raw = await bodyBuffer(req);
    check();
    const response = await this.post('upload', req.headers['content-type'] || 'multipart/form-data', raw);
    const text = await response.text();
    if (!response.ok) throw new Error(`Deluge upload failed with HTTP ${response.status}.`);
    try { return JSON.parse(text); } catch { throw new Error('Deluge upload returned an invalid response.'); }
  }
}

const demoTorrents = new Map([
  ['a7f1c22d8e4b6a1098aa11f232d9e04d5801b8a1', { name: 'The Last Signal (2024) · 1080p WEB-DL', state: 'Downloading', progress: 68.4, total_size: 4850000000, total_done: 3317400000, total_uploaded: 1680000000, download_payload_rate: 18400000, upload_payload_rate: 2100000, eta: 824, ratio: 0.51, num_seeds: 42, total_seeds: 86, num_peers: 12, total_peers: 38, num_pieces: 1157, piece_length: 4194304, active_time: 6824, seeding_time: 0, queue: 0, tracker_host: 'tracker.cinemaclub.org', tracker_status: 'Announcing', save_path: 'D:\\Media\\Movies', time_added: 1718112000, label: 'Movies', message: '' }],
  ['b3e1f2c9a0d441e2bd8c32a1234567890abcde12', { name: 'Ambient Worlds — Focus Vol. 03', state: 'Seeding', progress: 100, total_size: 2180000000, total_done: 2180000000, total_uploaded: 8440000000, download_payload_rate: 0, upload_payload_rate: 420000, eta: 0, ratio: 3.87, num_seeds: 0, total_seeds: 24, num_peers: 3, total_peers: 18, num_pieces: 1040, piece_length: 2097152, active_time: 186420, seeding_time: 142800, queue: 1, tracker_host: 'tracker.opentrackr.org', tracker_status: 'OK', save_path: 'D:\\Media\\Audio', time_added: 1717940200, completed_time: 1718093200, label: 'Audio', message: '' }],
  ['d1c4a2f7e8894b70a6f4a8e2cf1200aa99887766', { name: 'Open Source Design Systems 2025', state: 'Paused', progress: 24.1, total_size: 952000000, total_done: 229000000, total_uploaded: 0, download_payload_rate: 0, upload_payload_rate: 0, eta: 0, ratio: 0, num_seeds: 15, total_seeds: 31, num_peers: 0, total_peers: 14, num_pieces: 908, piece_length: 1048576, active_time: 2380, seeding_time: 0, queue: 2, tracker_host: 'academictorrents.com', tracker_status: 'Error', save_path: 'D:\\Media\\Reference', time_added: 1717700400, label: 'Learning', message: '' }],
  ['e8c2a33d91b84714ac2a99e7f5b05c0a11aa8822', { name: 'Sundown Circuit — Live at Primavera', state: 'Queued', progress: 0, total_size: 7360000000, total_done: 0, total_uploaded: 0, download_payload_rate: 0, upload_payload_rate: 0, eta: 0, ratio: 0, num_seeds: 4, total_seeds: 12, num_peers: 0, total_peers: 8, num_pieces: 1755, piece_length: 4194304, active_time: 0, seeding_time: 0, queue: 3, tracker_host: 'tracker.example.net', tracker_status: 'Queued', save_path: 'D:\\Media\\Music', time_added: 1718129000, label: 'Music', message: '' }],
]);
const demoConfig = { add_paused: false, sequential_download: false, pre_allocate_storage: false, max_download_speed: 25000, max_upload_speed: 5000, max_connections_global: 200, download_location: 'D:\\Torrents', move_completed: false, move_completed_path: 'D:\\Completed', listen_ports: [6881, 6881], random_port: false, proxy: { hostname: '', port: 8080, type: 0, username: '', password: '', proxy_hostnames: true, proxy_peer_connections: true, proxy_tracker_connections: true, force_proxy: false, anonymous_mode: false }, cache_size: 512, cache_expiry: 60 };
const demoHosts = new Map([
  ['demo-local', ['demo-local', '127.0.0.1', 58846, 'demo']],
  ['demo-archive', ['demo-archive', '192.168.1.24', 58846, 'demo']],
]);
let demoHostId = 'demo-local';
let demoSessionPaused = false;
const demoFilePriorities = new Map();
const demoFilePaths = new Map([...demoTorrents].map(([id, torrent]) => {
  const paths = torrent.label === 'Learning' ? [`${torrent.name}.pdf`]
    : torrent.label === 'Audio' ? [`${torrent.name}/01 - Arrival.flac`, `${torrent.name}/02 - Nightfall.flac`]
    : [`${torrent.name}/readme.txt`, `${torrent.name}/${torrent.name}.mkv`];
  return [id, paths];
}));
function demoFiles(id) {
  const torrent = demoTorrents.get(id);
  if (!torrent) return [];
  const paths = demoFilePaths.get(id) || [torrent.name];
  const priorities = demoFilePriorities.get(id) || [];
  const firstSize = paths.length === 1 ? torrent.total_size
    : ['Movies', 'Music'].includes(torrent.label) ? Math.min(1200, torrent.total_size) : Math.floor(torrent.total_size / 2);
  return paths.map((path, index) => ({
    path, index, size: index === 0 ? firstSize : torrent.total_size - firstSize,
    priority: priorities[index] ?? 4, progress: torrent.progress / 100, availability: torrent.num_seeds ? 1 : 0,
  }));
}
function demoSessionInfo() {
  const host = demoHosts.get(demoHostId);
  return {
    mode: 'demo', authenticated: demoSession, connected: Boolean(demoSession && host),
    delugeUrl: 'demo://local', host: host ? { id: host[0], host: host[1], port: host[2] } : null, methods: [],
  };
}
function demoUpdate() {
  const torrents = {};
  let down = 0;
  let up = 0;
  for (const [hash, torrent] of demoTorrents) {
    const state = demoSessionPaused ? 'Paused' : torrent.state;
    const active = Boolean(demoHostId) && (state === 'Downloading' || state === 'Seeding');
    torrents[hash] = {
      ...torrent, state,
      download_payload_rate: active ? torrent.download_payload_rate : 0,
      upload_payload_rate: active ? torrent.upload_payload_rate : 0,
    };
    down += torrents[hash].download_payload_rate;
    up += torrents[hash].upload_payload_rate;
  }
  return {
    connected: Boolean(demoHostId), torrents, fetchedAt: Date.now(),
    stats: {
      download_rate: down, upload_rate: up,
      max_download: demoConfig.max_download_speed, max_upload: demoConfig.max_upload_speed,
      num_connections: demoHostId ? 17 : 0, max_num_connections: demoConfig.max_connections_global,
      dht_nodes: demoHostId ? 684 : 0, free_space: 428_600_000_000,
      has_incoming_connections: Boolean(demoHostId), external_ip: '203.0.113.42',
    },
    filters: { state: ['Downloading', 'Seeding', 'Paused', 'Queued'] },
  };
}
function orderedDemoTorrents() {
  return [...demoTorrents.entries()].sort((left, right) => left[1].queue - right[1].queue);
}
function renumberDemoQueue(ordered = orderedDemoTorrents()) {
  ordered.forEach(([, torrent], index) => { torrent.queue = index; });
}
function moveDemoQueue(ids, direction) {
  const selected = new Set(ids);
  const ordered = orderedDemoTorrents();
  const chosen = ordered.filter(([id]) => selected.has(id));
  const remaining = ordered.filter(([id]) => !selected.has(id));
  if (direction === 'top') ordered.splice(0, ordered.length, ...chosen, ...remaining);
  if (direction === 'bottom') ordered.splice(0, ordered.length, ...remaining, ...chosen);
  if (direction === 'up') for (let index = 1; index < ordered.length; index += 1) { if (selected.has(ordered[index][0]) && !selected.has(ordered[index - 1][0])) [ordered[index - 1], ordered[index]] = [ordered[index], ordered[index - 1]]; }
  if (direction === 'down') for (let index = ordered.length - 2; index >= 0; index -= 1) { if (selected.has(ordered[index][0]) && !selected.has(ordered[index + 1][0])) [ordered[index], ordered[index + 1]] = [ordered[index + 1], ordered[index]]; }
  renumberDemoQueue(ordered);
}
function addDemoTorrent(source, options = {}) {
  let url;
  try { url = new URL(source); } catch { /* Uploaded files have a local fixture path. */ }
  const magnet = url?.protocol === 'magnet:';
  const hash = magnet ? url.searchParams.getAll('xt').map(value => /^urn:btih:([a-f\d]{40})$/i.exec(value)?.[1]).find(Boolean) : null;
  const id = hash?.toLowerCase() || randomBytes(20).toString('hex');
  if (demoTorrents.has(id)) return null;
  const filename = url ? url.pathname.split('/').pop() : String(source).split('/').pop().replace(/^\d+-/, '');
  let name = filename || url?.hostname || id;
  try { name = decodeURIComponent(name); } catch { /* Keep literal percent signs in names. */ }
  name = (magnet ? url.searchParams.get('dn') || id : name.replace(/\.torrent$/i, '')) || id;
  demoTorrents.set(id, {
    ...(magnet ? { magnet_uri: source } : {}),
    name, state: (options.add_paused ?? demoConfig.add_paused) ? 'Paused' : 'Downloading',
    progress: 0, total_size: 0, total_done: 0, total_uploaded: 0,
    download_payload_rate: 0, upload_payload_rate: 0, eta: 0, ratio: 0,
    num_seeds: 0, total_seeds: 0, num_peers: 0, total_peers: 0,
    queue: Math.max(-1, ...Array.from(demoTorrents.values(), torrent => torrent.queue)) + 1,
    tracker_host: '', save_path: options.download_location || demoConfig.download_location,
    sequential_download: options.sequential_download ?? demoConfig.sequential_download,
    is_auto_managed: options.auto_managed !== false, prioritize_first_last: Boolean(options.prioritize_first_last_pieces),
    time_added: Math.floor(Date.now() / 1000), label: '', message: '',
  });
  if (Array.isArray(options.file_priorities)) demoFilePriorities.set(id, [...options.file_priorities]);
  return id;
}
function demoRpc(method, params) {
  const ids = params?.[0] || [];
  if (method === 'web.update_ui') return demoUpdate();
  if (method === 'web.connected') return Boolean(demoHostId);
  if (method === 'web.disconnect') { demoHostId = null; return true; }
  if (method === 'web.connect') {
    if (!demoHosts.has(params[0])) return false;
    demoHostId = params[0];
    return true;
  }
  if (method === 'web.get_hosts') return [...demoHosts.values()];
  if (method === 'web.add_host') {
    const [host, port, username] = params;
    if ([...demoHosts.values()].some(row => row[1] === host && row[2] === port && row[3] === username))
      return [false, 'Host already exists.'];
    const id = randomBytes(8).toString('hex');
    demoHosts.set(id, [id, host, port, username]);
    return [true, id];
  }
  if (method === 'web.remove_host') return params[0] !== demoHostId && demoHosts.delete(params[0]);
  if (method === 'web.get_host_status') return [params[0], params[0] === demoHostId ? 'Connected' : demoHosts.has(params[0]) ? 'Online' : 'Offline', '2.1.1'];
  if (method === 'web.get_plugins') return { enabled_plugins: ['Label', 'Scheduler', 'WebUi'], available_plugins: ['AutoAdd', 'Blocklist', 'Extractor', 'Label', 'Notifications', 'Scheduler', 'WebUi'] };
  if (method === 'core.get_config') return { ...demoConfig };
  if (method === 'core.get_config_values') return Object.fromEntries(
    (params[0] || []).map(key => [key, Object.hasOwn(demoConfig, key) ? demoConfig[key] : null]));
  if (method === 'core.set_config') { Object.assign(demoConfig, params[0] || {}); return true; }
  if (method === 'core.get_libtorrent_version') return '2.0.13.0';
  if (method === 'core.get_free_space') return 428_600_000_000;
  if (method === 'core.pause_session') { demoSessionPaused = true; return true; }
  if (method === 'core.resume_session') { demoSessionPaused = false; return true; }
  if (method === 'core.get_session_status') {
    const { stats } = demoUpdate();
    return { payload_download_rate: stats.download_rate, payload_upload_rate: stats.upload_rate };
  }
  if (method === 'core.force_reannounce') { ids.forEach((id) => { if (demoTorrents.has(id)) demoTorrents.get(id).tracker_status = 'Announcing'; }); return true; }
  if (method === 'core.get_torrent_status') {
    const torrent = demoTorrents.get(params[0]);
    if (!torrent) return {};
    const status = { ...torrent, download_location: torrent.save_path };
    if (params[1]?.length && !params[1].some(key => ['files', 'file_priorities', 'file_progress', 'deck_padding_indices'].includes(key))) return status;
    const files = demoFiles(params[0]);
    return { ...status, files, file_priorities: files.map(file => file.priority), file_progress: files.map(file => file.progress) };
  }
  if (method === 'web.get_torrent_status' || method === 'core.get_magnet_uri') {
    const torrent = demoTorrents.get(params[0]);
    if (!torrent) return method === 'core.get_magnet_uri' ? null : {};
    const magnet = torrent.magnet_uri || `magnet:?xt=urn:btih:${params[0]}&dn=${encodeURIComponent(torrent.name)}`;
    if (method === 'core.get_magnet_uri') return magnet;
    const status = { ...torrent, magnet_uri: magnet };
    if (params[1]?.includes('trackers')) status.trackers = torrent.tracker_host ? [{ url: `https://${torrent.tracker_host}/announce`, tier: 0 }] : [];
    if (params[1]?.includes('peers')) {
      const count = demoSessionPaused || !['Downloading', 'Seeding'].includes(torrent.state) ? 0 : torrent.num_peers;
      status.peers = Array.from({ length: count }, (_, index) => ({
        ip: `192.0.2.${index + 1}:6881`, client: 'Deluge', country: '',
        progress: (index + 1) / count, down_speed: Math.floor(torrent.download_payload_rate / count),
        up_speed: Math.floor(torrent.upload_payload_rate / count),
      }));
    }
    return status;
  }
  if (method === 'core.set_torrent_options') {
    const options = params[1] || {};
    for (const id of ids) {
      const torrent = demoTorrents.get(id);
      if (!torrent) continue;
      if ('auto_managed' in options) torrent.is_auto_managed = Boolean(options.auto_managed);
      if ('sequential_download' in options) torrent.sequential_download = Boolean(options.sequential_download);
      if ('prioritize_first_last_pieces' in options) torrent.prioritize_first_last = Boolean(options.prioritize_first_last_pieces);
      if (Array.isArray(options.file_priorities)) demoFilePriorities.set(id, [...options.file_priorities]);
    }
    return true;
  }
  if (method === 'web.get_torrent_files') return demoFiles(params[0]);
  if (method === 'core.set_torrent_file_priorities') { demoFilePriorities.set(params[0], Array.isArray(params[1]) ? params[1].map((value) => Number(value) || 0) : []); return true; }
  if (method === 'core.pause_torrents') ids.forEach((id) => { if (demoTorrents.has(id)) demoTorrents.get(id).state = 'Paused'; });
  if (method === 'core.resume_torrents') ids.forEach((id) => {
    const torrent = demoTorrents.get(id);
    if (torrent) torrent.state = torrent.progress >= 100 ? 'Seeding' : 'Downloading';
  });
  if (method.startsWith('core.queue_')) { moveDemoQueue(ids, method.slice('core.queue_'.length)); return true; }
  if (method === 'core.move_storage') { ids.forEach((id) => { if (demoTorrents.has(id)) demoTorrents.get(id).save_path = String(params[1] || ''); }); return true; }
  if (method === 'core.rename_files') {
    const [id, changes] = params;
    const torrent = demoTorrents.get(id);
    if (!torrent) return false;
    const paths = demoFiles(id).map(file => file.path);
    for (const [index, path] of changes) if (paths[index] !== undefined) paths[index] = path;
    demoFilePaths.set(id, paths);
    if (paths.length === 1) torrent.name = paths[0].split('/').pop();
    return true;
  }
  if (method === 'core.rename_folder') {
    const [id, oldPath, newPath] = params;
    const torrent = demoTorrents.get(id);
    if (!torrent) return false;
    const oldPrefix = oldPath.replace(/\/+$/, '');
    const newPrefix = newPath.replace(/\/+$/, '');
    const paths = demoFiles(id).map(({ path }) => path.startsWith(`${oldPrefix}/`) ? newPrefix + path.slice(oldPrefix.length) : path);
    demoFilePaths.set(id, paths);
    if (oldPrefix === torrent.name) torrent.name = newPrefix.split('/').pop();
    return true;
  }
  if (method === 'core.remove_torrents') {
    ids.forEach(id => { demoTorrents.delete(id); demoFilePriorities.delete(id); demoFilePaths.delete(id); });
    renumberDemoQueue();
    return [];
  }
  if (method === 'web.add_torrents') return params[0].map(file => {
    const id = addDemoTorrent(file.path, file.options);
    return id ? [true, id] : [false, 'Torrent already exists.'];
  });
  if (method === 'core.add_torrent_url' || method === 'core.add_torrent_magnet') return addDemoTorrent(...params);
  return true;
}
// Deluge cookies and endpoint choices belong to one browser. Only an opaque
// session token leaves the companion, and only after a successful login.
const sessions = new Map();
const idleLimit = 7 * 24 * 60 * 60 * 1000;
const maxSessions = 512;
// Cookies have no port attribute. Use the listener port in the name so two
// companions on localhost can be opened side by side in the same browser.
const sessionCookie = req => `deluge_deck_${req.socket.localPort}`;
function browserSession(req) {
  const name = sessionCookie(req);
  const token = req.headers.cookie?.split(';').map(part => part.trim())
    .find(part => part.startsWith(`${name}=`))?.slice(name.length + 1);
  const session = sessions.get(token);
  if (!session) return null;
  if (Date.now() - session.lastUsed >= idleLimit) {
    sessions.delete(token);
    return null;
  }
  session.lastUsed = Date.now();
  sessions.delete(token);
  sessions.set(token, session);
  return session;
}
function signedIn(req, previous, client) {
  // Reuse an authenticated browser's token so simultaneous tabs keep the same
  // session. A signed-out token gets replaced when the user next signs in.
  if (previous?.client.cookie && sessions.get(previous.token) === previous) {
    previous.client = client;
    return {};
  }
  if (previous) sessions.delete(previous.token);
  if (sessions.size >= maxSessions) sessions.delete(sessions.keys().next().value);
  const token = randomBytes(32).toString('hex');
  sessions.set(token, { token, client, lastUsed: Date.now() });
  const secure = req.socket.encrypted || req.headers.origin?.startsWith('https://');
  return { 'set-cookie': `${sessionCookie(req)}=${token}; HttpOnly; SameSite=Strict; Path=/${secure ? '; Secure' : ''}` };
}
setInterval(() => {
  const cutoff = Date.now() - idleLimit;
  for (const [token, session] of sessions) if (session.lastUsed <= cutoff) sessions.delete(token);
}, 60 * 60 * 1000).unref();
let demoSession = DEMO;

async function route(req, res) {
  if (!safeOrigin(req)) return error(res, 403, 'Origin not allowed.');
  try {
    const parsed = new URL(req.url, `http://${req.headers.host || 'localhost'}`); const pathname = parsed.pathname;
    if (req.method === 'GET' && pathname === '/api/health') return send(res, 200, { ok: true, mode: DEMO ? 'demo' : 'live', version: VERSION });
    const session = !DEMO && pathname.startsWith('/api/') ? browserSession(req) : null;
    const client = session?.client;
    const isCurrent = () => !session || (sessions.get(session.token) === session && session.client === client);
    if (req.method === 'GET' && pathname === '/api/session') {
      if (DEMO) return send(res, 200, demoSessionInfo());
      if (!client) return send(res, 200, initialSession());
      if (daemonChanges.has(client.switchScope)) throw connectionBusy();
      const result = await client.session(isCurrent);
      if (!isCurrent() || daemonChanges.has(client.switchScope)) throw connectionBusy();
      return send(res, 200, result, result.authenticated ? { [CONNECTION_HEADER]: client.connectionId } : {});
    }
    if (req.method === 'POST' && pathname === '/api/session/connect') {
      if (DEMO) { demoSession = true; demoHostId ??= demoHosts.keys().next().value; return send(res, 200, demoSessionInfo()); }
      const input = await bodyJson(req);
      if (!input || typeof input !== 'object' || Array.isArray(input)) return error(res, 400, 'Connection settings must be an object.');
      // Authenticate a fresh client so a changed endpoint never receives the old cookie.
      const candidate = new DelugeClient(input.url || client?.baseUrl);
      const result = await candidate.login(input.password, input.hostId, isCurrent);
      if (!isCurrent()) throw connectionBusy();
      return send(res, 200, result, { ...signedIn(req, session, candidate), [CONNECTION_HEADER]: candidate.connectionId });
    }
    if (req.method === 'POST' && pathname === '/api/session/disconnect') {
      if (DEMO) {
        demoSession = false;
      } else if (client?.cookie) {
        checkConnection(req, session, client);
        await endWebSession(method => client.rpc(method));
        // In-flight RPCs can still refresh cookies on the old client, and another
        // tab can complete a new login while upstream logout is in progress.
        if (session.client === client) {
          session.client = new DelugeClient(client.baseUrl);
        }
      }
      return send(res, 200, { ok: true });
    }
    if (req.method === 'GET' && pathname === '/api/torrents') {
      if (DEMO) return await sendTorrentFeed(req, res, prepareTorrentFeed(demoUpdate()));
      if (!client?.cookie) return error(res, 401, 'Sign in to Deluge to view torrents.', { sessionExpired: true });
      checkConnection(req, session, client);
      // Dashboard refreshes can supersede one another. Drop the upstream
      // read when that browser has left, without interrupting mutation RPCs.
      let feed;
      try { feed = await client.torrentFeed(cancelReadOnClose(res)); }
      finally { checkConnection(req, session, client); }
      if (!res.destroyed) return await sendTorrentFeed(req, res, feed, () => checkConnection(req, session, client));
      return;
    }
    if (req.method === 'POST' && pathname === '/api/rpc') {
      const input = await bodyJson(req); if (!input || typeof input.method !== 'string' || !input.method || !Array.isArray(input.params)) return error(res, 400, 'RPC method and params are required.');
      if (!ALLOWED_METHODS.has(input.method) && !input.method.startsWith('label.')) return error(res, 400, `RPC method is not enabled: ${input.method}`);
      if (DEMO) return send(res, 200, { result: demoRpc(input.method, input.params) });
      if (!client?.cookie) return error(res, 401, 'Sign in to Deluge to use torrent controls.', { sessionExpired: true });
      checkConnection(req, session, client);
      const readOnly = readOnlyRpc(input.method);
      let result;
      try {
        result = await client.rpc(input.method, input.params, readOnly ? cancelReadOnClose(res) : undefined);
      } finally {
        // The tab performing the switch needs its new revision, including
        // when Deluge rejected the target and the tab needs to restore it.
        if (changesDaemon(input.method) && session.client === client) res.setHeader(CONNECTION_HEADER, client.connectionId);
        if (readOnly) checkConnection(req, session, client);
      }
      if (!res.destroyed) return send(res, 200, { result });
      return;
    }
    if (req.method === 'POST' && pathname === '/api/upload') {
      if (DEMO) {
        const form = await new Request('http://localhost/api/upload', {
          method: 'POST', headers: { 'content-type': req.headers['content-type'] || '' }, body: await bodyBuffer(req),
        }).formData();
        const files = form.getAll('file').filter(file => typeof file.name === 'string');
        return send(res, 200, { success: files.length > 0, files: files.map((file, index) => `/demo/${index}-${file.name}`) });
      }
      checkConnection(req, session, client);
      if (!client || !await client.authenticated()) return error(res, 401, 'Your Deluge session expired. Sign in again.', { sessionExpired: true });
      const result = await client.upload(req, () => checkConnection(req, session, client));
      checkConnection(req, session, client);
      return send(res, 200, result);
    }
    if (pathname.startsWith('/api/')) return error(res, 404, 'API route not found.');
    if (req.method !== 'GET' && req.method !== 'HEAD') return error(res, 405, 'Method not allowed.');
    return await serveStatic(path.join(ROOT, 'dist'), pathname, req, res, error);
  } catch (e) {
    if (res.headersSent || res.destroyed) return;
    return error(res, e.status || (e.message?.includes('too large') ? 413 : 500), e.message || 'Unexpected server error.', e);
  }
}

const server = http.createServer((req, res) => route(req, res));
export { DelugeClient, safeOrigin, server };

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  server.listen(PORT, HOST, () => {
    const hostname = HOST.includes(':') ? `[${HOST}]` : HOST;
    console.log(`Deluge listening at http://${hostname}:${server.address().port}${DEMO ? ' (demo mode)' : ''}`);
  });
}
