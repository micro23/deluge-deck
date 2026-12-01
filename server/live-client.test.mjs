import http from 'node:http';
import { Readable } from 'node:stream';
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { DelugeClient, server, safeOrigin } from './index.mjs';

let upstream;
let base;
let upstreamUrl;
let connected = false;
let denyConnection = false;
let invalidResponse = false;
let expiredAt;
let logoutReply = async () => ({ result: true });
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
    else if (method === 'web.update_ui') result = { connected, torrents: {}, stats: {} };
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
