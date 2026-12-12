import http from 'node:http';
import { Readable } from 'node:stream';
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { DelugeClient, server, safeOrigin } from './index.mjs';
import { CONNECTION_HEADER } from './hosted-contracts.mjs';

let upstream;
let base;
let upstreamUrl;
let connected = false;
let denyConnection = false;
let invalidResponse = false;
let expiredAt;
let logoutReply = async () => ({ result: true });
let feedReply = () => ({ connected, torrents: {}, stats: {} });
let heldRpc;
const calls = [];
const listen = async (instance) => {
  await new Promise(resolve => instance.listen(0, '127.0.0.1', resolve));
  return `http://127.0.0.1:${instance.address().port}`;
};
before(async () => {
  upstream = http.createServer(async (req, res) => {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const { method, params } = JSON.parse(Buffer.concat(chunks));
    calls.push({ method, params, cookie: req.headers.cookie, url: req.url });
    if (method === heldRpc?.method) return heldRpc.respond(res);
    let result;
    if (method === expiredAt) return res.end(JSON.stringify({ error: { code: 1, message: 'Not authenticated' } }));
    if (method === 'auth.login') {
      res.setHeader('set-cookie', 'session=fixture; Path=/');
      result = true;
    } else if (method === 'auth.delete_session') {
      res.setHeader('content-type', 'application/json');
      return res.end(JSON.stringify(await logoutReply()));
    } else if (method === 'auth.check_session') result = true;
    else if (method === 'web.connected') result = connected;
    else if (method === 'web.disconnect') { connected = false; result = true; }
    else if (method === 'web.get_hosts') result = [['offline', '127.0.0.1', 58846, 'alice'], ['online', '127.0.0.1', 58847, 'bob']];
    else if (method === 'web.get_host_status') result = [params[0], params[0] === 'offline' ? 'Offline' : 'Online', '2.1'];
    else if (method === 'web.connect') { connected = true; result = denyConnection ? null : ['core.get_libtorrent_version']; }
    else if (method === 'core.get_libtorrent_version') {
      if (denyConnection) return res.end(JSON.stringify({ error: { code: 4, message: 'Auth level too low: 0 < 5' } }));
      result = '2.0.13.0';
    }
    else if (method === 'system.listMethods') result = [];
    else if (method === 'core.set_config') result = null;
    else if (method === 'web.update_ui') result = await feedReply(res);
    res.setHeader('content-type', 'application/json');
    res.end(invalidResponse ? '{}' : JSON.stringify({ result }));
  });
  upstreamUrl = await listen(upstream);
  base = await listen(server);
});
after(async () => {
  await Promise.all([server, upstream].map(instance => new Promise(resolve => {
    instance.closeAllConnections();
    instance.close(resolve);
  })));
});
function browser() {
  let cookie;
  const request = async (route, options = {}) => {
    const response = await fetch(`${base}${route}`, {
      ...options, headers: { ...(cookie && { cookie }), ...options.headers },
    });
    const update = response.headers.get('set-cookie');
    if (update) cookie = update.split(';')[0];
    return response;
  };
  return {
    request,
    connect: (url = `${upstreamUrl}/deluge`) => request('/api/session/connect', {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ url, password: 'fixture' }),
    }),
    logout: () => request('/api/session/disconnect', { method: 'POST' }),
    session: () => request('/api/session').then(response => response.json()),
  };
}

test('an invalid companion default can be corrected in the sign-in form without restarting', async t => {
  const configured = process.env.DELUGE_URL;
  process.env.DELUGE_URL = 'http//deluge.local:8112';
  t.after(() => {
    if (configured === undefined) delete process.env.DELUGE_URL;
    else process.env.DELUGE_URL = configured;
  });
  const user = browser();
  const initial = await user.request('/api/session');
  assert.equal(initial.status, 200);
  const signedOut = await initial.json();
  assert.equal(signedOut.authenticated, false);
  assert.equal(signedOut.delugeUrl, '');
  assert.match(signedOut.sessionMessage, /address/i);
  const res = await user.connect();
  assert.equal(res.status, 200);
  assert.equal((await res.json()).delugeUrl, `${upstreamUrl}/deluge`);
  assert.ok((await user.logout()).ok);
  assert.equal((await user.session()).delugeUrl, `${upstreamUrl}/deluge`);
});

test('live companion discovers an online daemon, uses reverse-proxy paths, and isolates login cookies', async () => {
  const { connect } = browser();
  connected = false;
  calls.length = 0;
  const response = await connect();
  assert.equal(response.status, 200);
  assert.equal((await response.json()).connected, true);
  assert.deepEqual(calls.find(call => call.method === 'web.connect').params, ['online']);
  assert.ok(calls.every(call => call.url === '/deluge/json'));
  assert.equal(calls[0].cookie, undefined);
  assert.equal(calls[1].cookie, 'session=fixture');
  calls.length = 0;
  assert.equal((await connect(`${upstreamUrl}/other`)).status, 200);
  assert.equal(calls[0].cookie, undefined, 'A new target must never receive the prior session cookie');
  assert.ok(calls.every(call => call.url === '/other/json'));
});

test('live login preserves authentication while the daemon is offline and rejects invalid login responses', async () => {
  const user = browser();
  connected = false;
  denyConnection = true;
  let response = await user.connect();
  assert.equal(response.status, 200);
  const session = await response.json();
  assert.equal(session.authenticated, true);
  assert.equal(session.connected, false);
  const restored = await user.session();
  assert.equal(restored.authenticated, true);
  assert.equal(restored.connected, false);
  denyConnection = false;
  invalidResponse = true;
  response = await user.connect();
  assert.equal(response.status, 500);
  assert.match((await response.json()).error, /invalid RPC/);
  invalidResponse = false;
});

test('a selected-host login rejects bad credentials even when Deluge keeps the socket open', async t => {
  denyConnection = true;
  connected = false;
  t.after(() => { denyConnection = false; connected = false; });
  const user = browser();
  const response = await user.request('/api/session/connect', {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ url: upstreamUrl, password: 'fixture', hostId: 'online' }),
  });
  assert.equal(response.ok, false);
  assert.match((await response.json()).error, /could not connect to the selected daemon/);
  assert.equal(connected, false);
  assert.equal((await user.session()).authenticated, false);
});

test('different browsers retain their own companion login, endpoint, and logout', async () => {
  const first = browser();
  const second = browser();
  const guest = browser();
  const response = await first.connect(`${upstreamUrl}/first`);
  assert.equal(response.status, 200);
  assert.match(response.headers.get('set-cookie'), /HttpOnly; SameSite=Strict/);
  assert.match(response.headers.get('set-cookie'), /; Path=\/(?:;|$)/);
  assert.equal((await second.session()).authenticated, false);
  assert.equal((await second.connect(`${upstreamUrl}/second`)).status, 200);
  assert.equal((await first.session()).delugeUrl, `${upstreamUrl}/first`);
  assert.equal((await second.session()).delugeUrl, `${upstreamUrl}/second`);
  assert.equal((await guest.request('/api/torrents')).status, 401);
  assert.equal((await guest.request('/api/rpc', { method: 'POST', body: JSON.stringify({ method: 'web.connected', params: [] }) })).status, 401);
  assert.equal((await guest.request('/api/upload', { method: 'POST' })).status, 401);
  await first.logout();
  assert.equal((await first.session()).authenticated, false);
  assert.equal((await second.session()).authenticated, true);
  assert.equal((await second.request('/api/torrents')).status, 200);
});

test('restoring tabs reconnect a dropped daemon once with the existing Web session', async () => {
  const user = browser();
  connected = false;
  const signedIn = await (await user.connect()).json();
  assert.equal(signedIn.host?.id, 'online');
  connected = false;
  calls.length = 0;
  const sessions = await Promise.all([user.session(), user.session()]);
  for (const session of sessions) {
    assert.equal(session.authenticated, true);
    assert.equal(session.connected, true);
    assert.equal(session.host.id, 'online');
  }
  assert.deepEqual(calls.filter(call => call.method === 'web.connect').map(call => call.params), [['online']]);
  assert.ok(calls.every(call => call.method !== 'auth.login' && call.cookie === 'session=fixture'));
});

test('large polls compress the fresh torrent feed and respect browser encoding preferences', async t => {
  const user = browser();
  assert.ok((await user.connect()).ok);
  const smallFeed = feedReply;
  t.after(() => { feedReply = smallFeed; });
  const read = encoding => user.request('/api/torrents', { headers: { 'accept-encoding': encoding } });
  assert.equal((await read('gzip')).headers.get('content-encoding'), null);
  const torrents = Object.fromEntries(Array.from({ length: 1200 }, (_, i) => [
    String(i).padStart(40, '0'), { name: `Transfer ${i}`, state: 'Seeding', total_size: 2048000, progress: 100 },
  ]));
  feedReply = () => ({ connected: true, torrents, stats: {} });
  const encoded = await read('br, gzip');
  assert.equal(encoded.headers.get('content-encoding'), 'gzip');
  assert.equal(encoded.headers.get('cache-control'), 'no-store');
  assert.equal(encoded.headers.get('vary'), 'Accept-Encoding');
  const payload = await encoded.json();
  assert.deepEqual(payload.torrents, torrents);
  assert.ok(Number(encoded.headers.get('content-length')) < JSON.stringify(payload).length / 4);
  const plain = await read('identity, gzip;q=0.2');
  assert.equal(plain.headers.get('content-encoding'), null);
  assert.deepEqual((await plain.json()).torrents, torrents);
  assert.equal((await read('br, identity;q=0')).status, 406);
});

test('cancelling a browser poll releases the held upstream feed', { timeout: 5000 }, async t => {
  const user = browser();
  assert.ok((await user.connect()).ok);
  const originalFeed = feedReply;
  t.after(() => { feedReply = originalFeed; });
  let notifyStarted;
  const started = new Promise(resolve => { notifyStarted = resolve; });
  let notifyClosed;
  const closed = new Promise(resolve => { notifyClosed = resolve; });
  feedReply = async res => {
    res.once('close', notifyClosed);
    notifyStarted();
    await closed;
    return {};
  };
  const controller = new AbortController();
  const read = user.request('/api/torrents', { signal: controller.signal });
  await started;
  controller.abort();
  await assert.rejects(read, { name: 'AbortError' });
  await closed;
});

test('overlapping tabs share one upstream feed until a mutation, without sharing across sessions', { timeout: 5000 }, async t => {
  const sameBrowser = browser();
  const otherBrowser = browser();
  await sameBrowser.connect();
  await otherBrowser.connect();
  const initialFeed = feedReply;
  let release;
  const held = new Promise(resolve => { release = resolve; });
  let started;
  const upstreamStarted = new Promise(resolve => { started = resolve; });
  let reads = 0;
  feedReply = async () => {
    const sequence = ++reads;
    if (sequence === 1) { started(); await held; }
    return { connected: true, torrents: {}, stats: { sequence } };
  };
  t.after(() => { feedReply = initialFeed; release(); });
  const controller = new AbortController();
  const cancelled = sameBrowser.request('/api/torrents', { signal: controller.signal });
  await upstreamStarted;
  // Observe the second tab arriving at the companion before the first leaves.
  const joined = new Promise(resolve => server.once('request', resolve));
  const surviving = sameBrowser.request('/api/torrents').then(response => response.json());
  await joined;
  controller.abort();
  await assert.rejects(cancelled, { name: 'AbortError' });
  assert.equal((await (await otherBrowser.request('/api/torrents')).json()).stats.sequence, 2);
  const switched = await sameBrowser.request('/api/rpc', { method: 'POST', body: JSON.stringify({ method: 'web.connect', params: ['online'] }) });
  assert.equal(switched.status, 200);
  assert.equal((await (await sameBrowser.request('/api/torrents')).json()).stats.sequence, 3);
  release();
  assert.equal((await surviving).stats.sequence, 1);
  assert.equal(reads, 3);
});

test('closed panels cancel expensive companion reads while submitted mutations finish', { timeout: 5000 }, async t => {
  const user = browser();
  assert.ok((await user.connect()).ok);
  let heldResponse;
  t.after(() => { heldRpc = undefined; heldResponse?.end(); });
  for (const method of ['web.get_torrent_files', 'delugedeck.get_speed_history', 'core.pause_torrents']) {
    let onClose;
    const closed = new Promise(resolve => { onClose = resolve; });
    const started = new Promise(resolve => {
      heldRpc = { method, respond: res => {
        heldResponse = res;
        res.once('close', () => onClose(res.writableEnded));
        resolve();
      } };
    });
    const controller = new AbortController();
    const request = user.request('/api/rpc', { method: 'POST', body: JSON.stringify({ method, params: [] }), signal: controller.signal });
    await started;
    controller.abort();
    await assert.rejects(request, { name: 'AbortError' });
    if (method === 'core.pause_torrents') {
      await user.request('/api/health');
      heldResponse.end(JSON.stringify({ result: null }));
      assert.equal(await closed, true, 'a submitted mutation receives its normal upstream reply');
    } else {
      assert.equal(await closed, false, 'the upstream read ends without waiting for a reply');
    }
  }
});

test('restoration keeps the manually selected daemon when another host is available', async () => {
  const user = browser();
  await user.connect();
  await user.request('/api/rpc', { method: 'POST', body: JSON.stringify({ method: 'web.connect', params: ['offline'] }) });
  connected = false;
  calls.length = 0;
  const session = await user.session();
  assert.equal(session.authenticated, true);
  assert.equal(session.connected, false);
  assert.equal(session.host, null);
  assert.deepEqual(calls.filter(call => call.method === 'web.get_host_status').map(call => call.params), [['offline']]);
  assert.ok(!calls.some(call => call.method === 'web.connect'));
});

test('a tab opened on another endpoint cannot read, alter, upload to or sign out the replacement session', async t => {
  const user = browser();
  const original = (await user.connect()).headers.get(CONNECTION_HEADER);
  assert.ok(original);
  const oldHeaders = { [CONNECTION_HEADER]: original };
  let release;
  const held = new Promise(resolve => {
    heldRpc = { method: 'core.get_config', respond: res => {
      release = () => res.end(JSON.stringify({ result: { download_location: '/original' } }));
      resolve();
    } };
  });
  t.after(() => { heldRpc = undefined; });
  const priorRead = user.request('/api/rpc', { method: 'POST', headers: oldHeaders, body: JSON.stringify({ method: 'core.get_config', params: [] }) });
  await held;
  const next = (await user.connect(`${upstreamUrl}/replacement`)).headers.get(CONNECTION_HEADER);
  assert.notEqual(next, original);
  release();
  assert.equal((await priorRead).status, 409, 'a late read cannot complete an old draft');
  calls.length = 0;
  const edit = JSON.stringify({ method: 'core.set_config', params: [{ download_location: '/original-only' }] });
  for (const [url, options] of [
    ['/api/torrents', {}], ['/api/rpc', { method: 'POST', body: edit }],
    ['/api/upload', { method: 'POST', body: 'fixture' }], ['/api/session/disconnect', { method: 'POST' }],
  ]) {
    const response = await user.request(url, { ...options, headers: oldHeaders });
    assert.equal(response.status, 409);
    assert.equal((await response.json()).connectionChanged, true);
  }
  assert.equal(calls.length, 0, 'the stale tab sends no requests to either endpoint');
  const adopted = await user.request('/api/session');
  assert.equal(adopted.headers.get(CONNECTION_HEADER), next);
  const allowed = await user.request('/api/rpc', { method: 'POST', headers: { [CONNECTION_HEADER]: next }, body: edit });
  assert.equal(allowed.status, 200);
  assert.equal(calls.at(-1).url, '/replacement/json');
  const legacy = await user.request('/api/rpc', { method: 'POST', body: JSON.stringify({ method: 'web.connected', params: [] }) });
  assert.equal((await legacy.json()).result, true);
  assert.equal(calls.at(-1).url, '/replacement/json', 'old clients without the connection header retain their current-cookie behavior');
});

test('daemon switches guard other browser logins on that WebUI and issue the initiating tab a fresh revision', async t => {
  const first = browser(), second = browser(), unrelated = browser(), alias = browser();
  const a = (await first.connect()).headers.get(CONNECTION_HEADER);
  const b = (await second.connect()).headers.get(CONNECTION_HEADER);
  const c = (await unrelated.connect(`${upstreamUrl}/other`)).headers.get(CONNECTION_HEADER);
  const aliasUrl = upstreamUrl.replace('127.0.0.1', 'localhost') + '/deluge';
  const aliasRevision = (await alias.connect(aliasUrl)).headers.get(CONNECTION_HEADER);
  assert.ok(aliasRevision);
  let release;
  const started = new Promise(resolve => {
    heldRpc = { method: 'web.connect', respond: res => {
      release = () => res.end(JSON.stringify({ result: ['core.get_libtorrent_version'] }));
      resolve();
    } };
  });
  t.after(() => { heldRpc = undefined; });
  const action = (tab, id, method, params = []) => tab.request('/api/rpc', {
    method: 'POST', headers: { [CONNECTION_HEADER]: id }, body: JSON.stringify({ method, params }),
  });
  const switching = action(first, a, 'web.connect', ['online']);
  await started;
  assert.equal((await action(second, b, 'core.set_config', [{}])).status, 503);
  assert.equal((await action(second, b, 'web.disconnect')).status, 503);
  assert.equal((await alias.request('/api/session')).status, 503);
  release();
  const switched = await switching;
  assert.equal(switched.status, 200);
  const revision = switched.headers.get(CONNECTION_HEADER);
  assert.ok(revision && revision !== a);
  assert.equal((await action(second, b, 'core.set_config', [{}])).status, 409);
  assert.equal((await action(first, a, 'core.set_config', [{}])).status, 409);
  assert.equal((await action(first, revision, 'core.set_config', [{}])).status, 200);
  assert.equal((await action(unrelated, c, 'core.set_config', [{}])).status, 200);
  assert.equal((await alias.request('/api/torrents', { headers: { [CONNECTION_HEADER]: aliasRevision } })).status, 409);
  const aliasSession = await alias.request('/api/session');
  assert.notEqual(aliasSession.headers.get(CONNECTION_HEADER), aliasRevision);
  const restoredAlias = await aliasSession.json();
  assert.equal(restoredAlias.delugeUrl, aliasUrl, 'the alias retains its original HTTP and cookie endpoint');
  assert.equal(restoredAlias.host, null, 'an alias may point to a distinct listener');
  const reopened = await second.request('/api/session');
  assert.notEqual(reopened.headers.get(CONNECTION_HEADER), b);
  assert.equal((await reopened.json()).host.id, 'online');
});

test('loopback switch scope preserves scheme, port and WebUI path', () => {
  const client = new DelugeClient();
  const scope = url => { client.baseUrl = url; return client.switchScope; };
  const shared = scope('http://localhost:8112/deluge');
  for (const host of ['localhost.', '127.0.0.1', '[::1]', '[::ffff:127.0.0.1]'])
    assert.equal(scope(`http://${host}:8112/deluge`), shared);
  for (const distinct of ['https://localhost:8112/deluge', 'http://localhost:8113/deluge',
    'http://localhost:8112/other', 'http://example.test:8112/deluge'])
    assert.notEqual(scope(distinct), shared);
});

test('session expiry during daemon discovery returns a signed-out companion session', async t => {
  t.after(() => { expiredAt = undefined; });
  const user = browser();
  await user.connect();
  connected = false;
  expiredAt = 'web.get_host_status';
  const session = await user.session();
  assert.equal(session.authenticated, false);
  assert.equal(session.connected, false);
});

test('companion polling distinguishes a proxy challenge from an expired Deluge session', async t => {
  const user = browser();
  assert.ok((await user.connect()).ok);
  const previousFeed = feedReply;
  t.after(() => { expiredAt = undefined; feedReply = previousFeed; });
  feedReply = res => { res.statusCode = 401; return null; };
  const denied = await user.request('/api/torrents');
  assert.equal(denied.status, 401);
  assert.ok(!(await denied.json()).sessionExpired);
  assert.equal((await user.session()).authenticated, true);
  expiredAt = 'web.update_ui';
  const expired = await user.request('/api/torrents');
  assert.equal(expired.status, 401);
  assert.equal((await expired.json()).sessionExpired, true);
  const missing = await browser().request('/api/torrents');
  assert.equal((await missing.json()).sessionExpired, true);
});

test('TLS-terminated browser logins receive a secure cookie and retain the upstream base path', async () => {
  const user = browser();
  const response = await user.request('/api/session/connect', {
    method: 'POST',
    headers: { origin: base.replace('http:', 'https:'), 'content-type': 'application/json' },
    body: JSON.stringify({ url: `${upstreamUrl}/deluge/?tab=files#library`, password: 'fixture' }),
  });
  assert.equal(response.status, 200);
  assert.match(response.headers.get('set-cookie'), /; Secure(?:;|$)/);
  assert.equal((await response.json()).delugeUrl, `${upstreamUrl}/deluge`);
  assert.equal(calls.at(-1).url, '/deluge/json');
});

test('reverse-proxy and Deluge cookies rotate independently across RPCs and uploads', async t => {
  const client = new DelugeClient();
  client.baseUrl = 'https://deluge.example/deluge';
  const requests = [];
  const updates = [
    ['_session_id=first; Path=/deluge', 'route=primary; Path=/', 'upload_only=yes; Path=/deluge/upload'],
    ['_session_id=second; Path=/deluge'],
    ['route=secondary; Path=/', 'upload_only=; Path=/deluge/upload; Max-Age=0'],
    [],
    [],
  ];
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    const headers = new Headers();
    for (const cookie of updates[requests.length]) headers.append('set-cookie', cookie);
    requests.push({ url, cookies: new Set(options.headers.cookie?.split('; ')) });
    return Response.json(url.endsWith('/upload') ? { success: true } : { result: true }, { headers });
  });
  const upload = () => client.upload(Object.assign(Readable.from([Buffer.from('fixture')]), { headers: {} }));
  await client.rpc('auth.login', ['fixture']);
  await client.rpc('web.connected');
  await upload();
  await client.rpc('web.connected');
  await upload();
  assert.deepEqual(requests[2].cookies, new Set(['route=primary', '_session_id=second', 'upload_only=yes']));
  assert.deepEqual(requests[1].cookies, new Set(['route=primary', '_session_id=first']));
  assert.deepEqual(requests[3].cookies, new Set(['route=secondary', '_session_id=second']));
  assert.deepEqual(requests[4].cookies, requests[3].cookies);
});

test('companion rejects malformed RPC inputs and unknown API routes with client errors', async () => {
  for (const body of ['null', '{"method":3,"params":[]}', '{', '{"method":"core.pause_torrents","params":null}']) {
    const response = await fetch(`${base}/api/rpc`, { method: 'POST', body });
    assert.equal(response.status, 400, body);
  }
  assert.equal((await fetch(`${base}/api/unknown`, { method: 'POST' })).status, 404);
  assert.equal((await fetch(`${base}/`, { method: 'POST' })).status, 405);
  assert.equal((await fetch(`${base}/assets/missing.js`)).status, 404);
  assert.equal((await fetch(`${base}/api/rpc`, { method: 'POST', body: 'x'.repeat(1024 * 1024 + 1) })).status, 413);
});

test('companion logout can retry a failed revocation and preserves a newer login', { timeout: 5000 }, async (t) => {
  const previousReply = logoutReply;
  t.after(() => { logoutReply = previousReply; });
  const { connect, logout, session } = browser();

  await connect();
  logoutReply = async () => ({ result: false });
  assert.equal((await logout()).ok, false);
  assert.equal((await session()).authenticated, true);

  let finishLogout;
  const heldReply = new Promise(resolve => { finishLogout = resolve; });
  const started = new Promise(resolve => {
    logoutReply = () => { resolve(); return heldReply; };
  });
  const oldLogout = logout();
  try {
    await started;
    assert.equal((await connect(`${upstreamUrl}/new-session`)).ok, true);
  } finally {
    finishLogout({ result: true });
  }
  assert.equal((await oldLogout).ok, true);
  assert.equal((await session()).authenticated, true);

  logoutReply = async () => ({ error: { code: 1, message: 'Not authenticated' } });
  assert.equal((await logout()).ok, true);
  const signedOut = await session();
  assert.equal(signedOut.authenticated, false);
  assert.equal(signedOut.delugeUrl, `${upstreamUrl}/new-session`);
  const count = calls.length;
  assert.equal((await logout()).ok, true);
  assert.equal(calls.length, count);
});

test('loopback origin validation rejects unrelated ports, hostile hosts, and cross-site requests', async () => {
  const req = (headers) => ({ headers: { host: '127.0.0.1:8118', ...headers } });
  assert.equal(safeOrigin(req({ origin: 'http://127.0.0.1:8118' })), true);
  assert.equal(safeOrigin(req({})), true);
  assert.equal(safeOrigin(req({ origin: 'http://127.0.0.1:9999' })), false);
  assert.equal(safeOrigin(req({ origin: 'https://evil.example' })), false);
  assert.equal(safeOrigin(req({ host: 'evil.example:8118' })), false);
  assert.equal(safeOrigin(req({ origin: 'null' })), false);
  assert.equal(safeOrigin(req({ 'sec-fetch-site': 'cross-site' })), false);
  const response = await fetch(`${base}/api/health`, { headers: { origin: 'http://127.0.0.1:9999' } });
  assert.equal(response.status, 403);
});

test('a selected-host login waiting on authentication cannot undo a newer daemon switch', { timeout: 5000 }, async t => {
  const guest = browser(), active = browser();
  connected = true;
  const revision = (await active.connect()).headers.get(CONNECTION_HEADER);
  let release;
  const authenticating = new Promise(resolve => {
    heldRpc = { method: 'auth.login', respond: res => {
      release = () => {
        res.setHeader('set-cookie', 'session=fixture; Path=/');
        res.end(JSON.stringify({ result: true }));
      };
      resolve();
    } };
  });
  t.after(() => { heldRpc = undefined; release?.(); });
  const login = guest.request('/api/session/connect', {
    method: 'POST', body: JSON.stringify({ url: `${upstreamUrl}/deluge`, password: 'fixture', hostId: 'online' }),
  });
  await authenticating;
  calls.length = 0;
  const switched = await active.request('/api/rpc', {
    method: 'POST', headers: { [CONNECTION_HEADER]: revision },
    body: JSON.stringify({ method: 'web.connect', params: ['offline'] }),
  });
  assert.equal(switched.status, 200);
  release();
  release = null;
  const stale = await login;
  assert.equal(stale.status, 503);
  assert.equal(stale.headers.get('set-cookie'), null);
  assert.deepEqual(calls.map(call => [call.method, call.params]), [['web.connect', ['offline']]]);
  assert.equal((await active.session()).host.id, 'offline');
  assert.equal((await active.request('/api/torrents', {
    headers: { [CONNECTION_HEADER]: switched.headers.get(CONNECTION_HEADER) },
  })).status, 200, 'the newer daemon revision is still valid');
});

test('a pending Web session check cannot reconnect after a newer disconnect', { timeout: 5000 }, async t => {
  const user = browser();
  connected = false;
  const revision = (await user.connect()).headers.get(CONNECTION_HEADER);
  let release;
  const checking = new Promise(resolve => {
    heldRpc = { method: 'auth.check_session', respond: res => {
      release = () => res.end(JSON.stringify({ result: true }));
      resolve();
    } };
  });
  t.after(() => { heldRpc = undefined; release?.(); });
  const restoring = user.request('/api/session');
  await checking;
  calls.length = 0;
  const disconnected = await user.request('/api/rpc', {
    method: 'POST', headers: { [CONNECTION_HEADER]: revision },
    body: JSON.stringify({ method: 'web.disconnect', params: [] }),
  });
  assert.equal(disconnected.status, 200);
  release();
  release = null;
  assert.equal((await restoring).status, 503);
  assert.deepEqual(calls.map(call => call.method), ['web.disconnect']);
  assert.equal(connected, false);
});

test('a stale restore cannot reconnect the previous daemon after another tab selects a new one', { timeout: 5000 }, async t => {
  const first = browser(), second = browser();
  connected = false;
  await first.connect();
  const revision = (await second.connect()).headers.get(CONNECTION_HEADER);
  connected = false;
  let release, onClose;
  const closed = new Promise(resolve => { onClose = resolve; });
  const checking = new Promise(resolve => {
    heldRpc = { method: 'web.get_host_status', respond: res => {
      res.once('close', () => onClose(res.writableEnded));
      release = () => res.end(JSON.stringify({ result: ['online', 'Online', '2.2'] }));
      resolve();
    } };
  });
  t.after(() => { heldRpc = undefined; release?.(); });
  const restoring = first.request('/api/session');
  await checking;
  calls.length = 0;
  const switched = await second.request('/api/rpc', {
    method: 'POST', headers: { [CONNECTION_HEADER]: revision },
    body: JSON.stringify({ method: 'web.connect', params: ['offline'] }),
  });
  assert.equal(switched.status, 200);
  assert.equal((await restoring).status, 503);
  assert.equal(await closed, false, 'the outdated probe closes without waiting for its upstream timeout');
  assert.deepEqual(calls.filter(call => call.method === 'web.connect').map(call => call.params), [['offline']]);
  assert.equal((await first.session()).host.id, 'offline');
  const current = await second.request('/api/torrents', {
    headers: { [CONNECTION_HEADER]: switched.headers.get(CONNECTION_HEADER) },
  });
  assert.equal(current.status, 200, 'the manual switch remains current');
});

test('switching daemons reloads capabilities for all sessions and retries a failed lookup', async t => {
  connected = true;
  const first = browser(), second = browser();
  t.after(() => { heldRpc = undefined; });
  let methods = ['old.plugin'];
  heldRpc = { method: 'system.listMethods', respond: res => {
    res.end(JSON.stringify(methods ? { result: methods } : { error: { message: 'Transient error' } }));
  } };
  assert.deepEqual((await (await first.connect()).json()).methods, methods);
  assert.deepEqual((await (await second.connect()).json()).methods, methods);
  const switched = await first.request('/api/rpc', {
    method: 'POST', body: JSON.stringify({ method: 'web.connect', params: ['online'] }),
  });
  assert.ok(switched.ok);
  methods = null;
  assert.deepEqual((await first.session()).methods, []);
  methods = ['new.plugin'];
  assert.deepEqual((await first.session()).methods, methods);
  assert.deepEqual((await second.session()).methods, methods);
  calls.length = 0;
  await first.session();
  assert.ok(!calls.some(call => call.method === 'system.listMethods'), 'successful lookups are reused');
});

test('a signed-out session cannot resume an unfinished daemon discovery', { timeout: 5000 }, async t => {
  const user = browser();
  connected = false;
  await user.connect();
  connected = false;
  let release;
  const checking = new Promise(resolve => {
    heldRpc = { method: 'web.get_host_status', respond: res => {
      release = () => res.end(JSON.stringify({ result: ['online', 'Online', '2.2'] }));
      resolve();
    } };
  });
  t.after(() => { heldRpc = undefined; release?.(); });
  const restoring = user.request('/api/session');
  await checking;
  assert.ok((await user.logout()).ok);
  calls.length = 0;
  release();
  assert.equal((await restoring).status, 503);
  assert.ok(!calls.some(call => call.method === 'web.connect'));
  assert.equal((await user.session()).authenticated, false);
});

test('overlapping subscribers share serialization and gzip without caching the next poll', async t => {
  const client = new DelugeClient('http://127.0.0.1:8112');
  let reads = 0;
  t.mock.method(client, 'rpc', async () => ({
    connected: true,
    torrents: { sample: { name: 'Unicode fixture 🌊'.repeat(500) } },
    stats: { sequence: ++reads },
  }));
  const subscribe = () => client.torrentFeed(new AbortController().signal);
  const [first, second] = await Promise.all([subscribe(), subscribe()]);
  assert.equal(reads, 1);
  assert.equal(first, second);
  assert.equal(first.size, Buffer.byteLength(first.payload));
  assert.equal(JSON.parse(first.payload).stats.sequence, 1);
  assert.equal(first.gzip(), second.gzip(), 'compression work is shared even before it completes');
  assert.ok((await first.gzip()).length < first.size);
  const next = await subscribe();
  assert.equal(JSON.parse(next.payload).stats.sequence, 2, 'a subsequent poll gets a fresh snapshot');
});

test('a delayed login cannot replace a session signed out in another tab', { timeout: 5000 }, async t => {
  const user = browser();
  assert.ok((await user.connect()).ok);
  let release;
  const checking = new Promise(resolve => {
    heldRpc = { method: 'auth.login', respond: res => {
      release = () => {
        res.setHeader('set-cookie', 'session=fixture; Path=/');
        res.end(JSON.stringify({ result: true }));
      };
      resolve();
    } };
  });
  t.after(() => { heldRpc = undefined; release?.(); });
  const delayed = user.connect(`${upstreamUrl}/replacement`);
  await checking;
  assert.ok((await user.logout()).ok);
  calls.length = 0;
  release();
  release = null;
  assert.equal((await delayed).status, 503);
  assert.equal((await user.session()).authenticated, false);
  assert.equal(calls.length, 0, 'no daemon probes or changes follow the stale login');
});

test('expiry during capability discovery does not return a signed-in session', async t => {
  const user = browser();
  assert.ok((await user.connect()).ok);
  t.after(() => { expiredAt = undefined; });
  const switched = await user.request('/api/rpc', {
    method: 'POST', body: JSON.stringify({ method: 'web.connect', params: ['online'] }),
  });
  assert.ok(switched.ok);
  expiredAt = 'system.listMethods';
  assert.equal((await user.session()).authenticated, false);
});

test('a compressed response checks the connection again before delivering the library', { timeout: 5000 }, async t => {
  const user = browser();
  const revision = (await user.connect()).headers.get(CONNECTION_HEADER);
  let release, started;
  const held = new Promise(resolve => { release = resolve; });
  const compressing = new Promise(resolve => { started = resolve; });
  t.after(() => release());
  const original = DelugeClient.prototype.torrentFeed;
  t.mock.method(DelugeClient.prototype, 'torrentFeed', async function (signal) {
    const feed = await original.call(this, signal);
    return { ...feed, gzip: async () => { started(); await held; return feed.gzip(); } };
  });
  const old = user.request('/api/torrents', {
    headers: { [CONNECTION_HEADER]: revision, 'accept-encoding': 'gzip, identity;q=0' },
  });
  await compressing;
  assert.ok((await user.connect(`${upstreamUrl}/other`)).ok);
  release();
  const response = await old;
  assert.equal(response.status, 409);
  assert.equal((await response.json()).connectionChanged, true);
});
