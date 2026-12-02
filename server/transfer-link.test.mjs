import test from 'node:test';
import assert from 'node:assert/strict';
import { readDroppedTransferLink, readTransferLink } from '../src/app/transfer-link.js';

const hash = '953bad769164e8482c7785a21d12166f94b9e14d';
const base32 = 'SU5225URMTUEQLDXQWRB2EQWN6KLTYKN';
const v2 = '1220' + 'f'.repeat(64);

test('encoded, mixed-case, and base32 magnet topics resolve to the same Deluge hash', () => {
  const tracker = 'https://tracker.test/announce?token=a%2Bb+c&user=1';
  const source = `MAGNET:?xt=urn:btmh:${v2}&XT=URN%3ABTIH%3A${base32.toLowerCase()}&xt=urn:btih:${hash}&dn=Night+Sky&tr=${encodeURIComponent(tracker)}`;
  const link = readTransferLink(source);
  assert.equal(link.text, source);
  assert.equal(link.name, 'Night Sky');
  assert.equal(link.hash, hash);
  assert.ok(link.daemonUri.startsWith(`magnet:?xt=urn:btih:${hash}&`));
  const submitted = new URL(link.daemonUri).searchParams;
  assert.deepEqual(submitted.getAll('xt'), [`urn:btih:${hash}`, `urn:btmh:${v2}`]);
  assert.equal(submitted.get('tr'), tracker);
  assert.equal(submitted.get('dn'), link.name);
});

test('reviews v2-only and conflicting magnet topics without making an unusable daemon request', () => {
  const pure = readTransferLink(`magnet:?xt=urn:btmh:${v2}`);
  assert.equal(pure.kind, 'magnet');
  assert.match(pure.problem, /\.torrent file/);
  assert.equal(pure.daemonUri, undefined);
  const conflict = readTransferLink(`magnet:?xt=urn:btih:${hash}&xt=urn:btih:${'e'.repeat(40)}`);
  assert.match(conflict.problem, /multiple torrents/);
  assert.equal(conflict.daemonUri, undefined);
  assert.equal(readTransferLink(`magnet://wrong/path?xt=urn:btih:${hash}`), null);
  assert.equal(readTransferLink('magnet:?xt=urn:btih:abcd'), null);
  assert.equal(readTransferLink('https://example.test/a.torrent').kind, 'url');
});

test('link drops honor URI-list comments and require a single review target', () => {
  const single = 'https://example.test/one.torrent';
  const data = (uris, plain) => ({ getData: type => type === 'text/uri-list' ? uris : plain });
  assert.equal(readDroppedTransferLink(data('# Dragged from Firefox\r\n' + single + '\r\n', 'visible link label')).text, single);
  assert.equal(readDroppedTransferLink(data('', `magnet:?xt=urn:btih:${hash}`)).hash, hash);
  assert.equal(readDroppedTransferLink(data(single + '\nhttps://example.test/two.torrent', single)), null);
  assert.equal(readDroppedTransferLink(data('', 'Unrelated plain text')), null);
});
