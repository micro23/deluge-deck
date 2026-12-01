import test from 'node:test';
import assert from 'node:assert/strict';
import { api } from '../src/app/api.js';

test('hosted session restoration reconnects a daemon using the existing cookie', async (t) => {
  const calls = [];
  let connected = false;
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    assert.equal(url, 'https://deluge.example/deck/json');
    assert.equal(options.credentials, 'same-origin');
    const { method } = JSON.parse(options.body);
    calls.push(method);
    const result = {
      'auth.check_session': true,
      'web.connected': connected,
      'core.get_libtorrent_version': '2.0.13.0',
      'web.get_hosts': [['local', 'localhost', 58846]],
      'web.get_host_status': ['local', 'Online'],
      'web.connect': true,
    }[method];
    if (method === 'web.connect') connected = true;
    return Response.json({ result });
  });
  globalThis.window = { __DELUGE_DECK_PLUGIN__: true, location: { origin: 'https://deluge.example' } };
  globalThis.document = { baseURI: 'https://deluge.example/deck/' };
  t.after(() => { delete globalThis.window; delete globalThis.document; });

  assert.deepEqual(await api.session(), {
    mode: 'plugin', authenticated: true, connected: true, delugeUrl: 'https://deluge.example',
  });
  assert.ok(calls.includes('web.connect'));
  assert.ok(!calls.includes('auth.login'), 'Restoring a session must not ask for the password again');

  calls.length = 0;
  await api.session();
  assert.deepEqual(calls, ['auth.check_session', 'web.connected', 'core.get_libtorrent_version']);
});

test('a valid cookie remains authenticated when all daemon hosts are offline', async (t) => {
  globalThis.window = { __DELUGE_DECK_PLUGIN__: true, location: { origin: 'https://deluge.example' } };
  globalThis.document = { baseURI: 'https://deluge.example/deck/' };
  t.after(() => { delete globalThis.window; delete globalThis.document; });
  const calls = [];
  let authenticated = true;
  t.mock.method(globalThis, 'fetch', async (_url, options) => {
    const { method } = JSON.parse(options.body);
    calls.push(method);
    return Response.json({ result: method === 'auth.check_session' ? authenticated : method === 'web.get_hosts' ? [] : false });
  });
  assert.equal((await api.session()).authenticated, true);
  assert.equal((await api.session()).connected, false);
  authenticated = false;
  calls.length = 0;
  assert.equal((await api.session()).authenticated, false);
  assert.deepEqual(calls, ['auth.check_session'], 'Expired sessions must still require login');
});

test('hosted login signs in once and opens the dashboard even with no online daemon', async (t) => {
  globalThis.window = { __DELUGE_DECK_PLUGIN__: true, location: { origin: 'https://deluge.example' } };
  globalThis.document = { baseURI: 'https://deluge.example/deck/' };
  t.after(() => { delete globalThis.window; delete globalThis.document; });
  const calls = [];
  t.mock.method(globalThis, 'fetch', async (_url, options) => {
    const { method } = JSON.parse(options.body);
    calls.push(method);
    return Response.json({ result: { 'auth.login': true, 'web.connected': false, 'web.get_hosts': [] }[method] });
  });
  assert.deepEqual(await api.connect('', 'fixture'), {
    mode: 'plugin', authenticated: true, connected: false, delugeUrl: 'https://deluge.example',
  });
  assert.deepEqual(calls, ['auth.login', 'web.connected', 'web.get_hosts']);
});

test('hosted discovery distinguishes an expired Web cookie from an offline daemon', async (t) => {
  globalThis.window = { __DELUGE_DECK_PLUGIN__: true, location: { origin: 'https://deluge.example' } };
  globalThis.document = { baseURI: 'https://deluge.example/deck/' };
  t.after(() => { delete globalThis.window; delete globalThis.document; });
  const calls = [];
  t.mock.method(globalThis, 'fetch', async (_url, options) => {
    const { method } = JSON.parse(options.body);
    calls.push(method);
    if (method === 'web.get_host_status') return Response.json({ error: { code: 1, message: 'Not authenticated' } });
    return Response.json({ result: { 'auth.login': true, 'auth.check_session': true, 'web.connected': false, 'web.get_hosts': [['local']] }[method] });
  });
  const restored = await api.session();
  assert.equal(restored.authenticated, false);
  assert.equal(restored.connected, false);
  await assert.rejects(api.connect('', 'fixture'), { status: 401 });
  assert.ok(!calls.includes('web.connect'));
});

test('hosted sign-out requires confirmation from Deluge and accepts an expired session', async (t) => {
  globalThis.window = { __DELUGE_DECK_PLUGIN__: true };
  globalThis.document = { baseURI: 'https://deluge.example/deck/' };
  t.after(() => { delete globalThis.window; delete globalThis.document; });
  let reply;
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    assert.equal(url, 'https://deluge.example/deck/json');
    assert.equal(JSON.parse(options.body).method, 'auth.delete_session');
    return reply;
  });
  reply = Response.json({ result: false });
  await assert.rejects(api.disconnect(), /did not confirm/);
  reply = new Response('Proxy requires authentication', { status: 401 });
  await assert.rejects(api.disconnect(), /denied the sign-out request/);
  reply = Response.json({ error: { code: 1, message: 'Not authenticated' } });
  await api.disconnect();
  reply = Response.json({ result: true });
  await api.disconnect();
});
