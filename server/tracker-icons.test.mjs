import test from 'node:test';
import assert from 'node:assert/strict';
import { setImmediate } from 'node:timers/promises';
import { trackerBadge, subscribeTrackerIcon } from '../src/app/tracker-icons.js';

test('tracker badges are stable across case, ports and announce URLs without retaining passkeys', () => {
  const badge = trackerBadge('tracker.cedar.example.org');
  assert.equal(badge.letters, 'CE');
  assert.equal(badge.icon, 'https://tracker.cedar.example.org/favicon.ico');
  assert.deepEqual(trackerBadge('udp://TRACKER.cedar.example.org:1234/path/secret?token=private#frag'), badge);
  assert.notEqual(trackerBadge('tracker.birch.example.org').hue, badge.hue);
  assert.equal(trackerBadge('https://user:pass@tracker.cedar.example.org/announce').host, '');
  for (const host of ['127.0.0.1', '0x7f000001', '[::1]', 'localhost', 'local-service', 'home.local', 'router.lan',
    'service.onion', 'service.i2p', 'server.internal', 'not a host', 'site.example.org\\@other.example.org', null]) {
    assert.equal(trackerBadge(host).icon, null, String(host));
  }
});

test('direct icons omit credentials and referrers, reject redirects and share only live loads', async t => {
  const url = trackerBadge('tracker.cedar.example.org').icon;
  const request = t.mock.method(globalThis, 'fetch', async () =>
    new Response('icon', { headers: { 'content-type': 'image/x-icon' } }));
  const revoke = t.mock.method(URL, 'revokeObjectURL');
  const icons = [];
  const first = subscribeTrackerIcon(url, value => icons.push(value));
  const second = subscribeTrackerIcon(url, value => icons.push(value));
  await setImmediate();
  assert.equal(request.mock.callCount(), 1);
  const [target, options] = request.mock.calls[0].arguments;
  assert.equal(target, url);
  assert.equal(options.mode, 'cors');
  assert.equal(options.credentials, 'omit');
  assert.equal(options.referrerPolicy, 'no-referrer');
  assert.equal(options.redirect, 'error');
  assert.equal(icons.length, 2);
  assert.match(icons[0], /^blob:/);
  assert.equal(icons[0], icons[1]);
  first();
  assert.equal(revoke.mock.callCount(), 0);
  second();
  await setImmediate();
  assert.equal(revoke.mock.callCount(), 1);
  assert.equal(revoke.mock.calls[0].arguments[0], icons[0]);
});

test('untrusted responses cannot buffer an oversized icon with missing or understated lengths', async t => {
  for (const length of [null, '12', '800000']) {
    let pulls = 0, cancelled = false;
    const headers = { 'content-type': 'image/png' };
    if (length) headers['content-length'] = length;
    const request = t.mock.method(globalThis, 'fetch', async () =>
      new Response(new ReadableStream({
        pull(controller) {
          if (++pulls > 12) controller.close();
          else controller.enqueue(new Uint8Array(64 * 1024));
        },
        cancel() { cancelled = true; },
      }), { headers }));
    let loaded = false;
    const stop = subscribeTrackerIcon('https://tracker.example.org/favicon.ico', () => { loaded = true; });
    await setImmediate();
    stop();
    request.mock.restore();
    assert.ok(cancelled);
    assert.ok(pulls <= 6, 'Cancel once the decoded data exceeds 256 KiB');
    assert.equal(loaded, false);
  }
});

test('disabling site icons aborts pending loads and prevents a late result from appearing', async t => {
  let complete;
  const request = t.mock.method(globalThis, 'fetch', () => new Promise(resolve => { complete = resolve; }));
  let visible = false;
  const stop = subscribeTrackerIcon('https://tracker.example.org/favicon.ico', () => { visible = true; });
  stop();
  assert.equal(request.mock.calls[0].arguments[1].signal.aborted, true);
  complete(new Response('icon', { headers: { 'content-type': 'image/png' } }));
  await setImmediate();
  assert.equal(visible, false);
});
