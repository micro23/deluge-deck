import { test } from 'node:test';
import assert from 'node:assert/strict';
import { networkRows, networkView } from '../src/app/network-rows.js';

const view = (rows, options) => networkView(rows, { query: '', column: -1, ...options });
const firstColumn = rows => rows.map(row => row.cells[0]);

test('peer progress never rounds partial transfers to zero or complete', () => {
  const progress = [0, 0.0001, 0.001, 0.999, 0.9999, '1', 2];
  const rows = networkRows(progress.map(progress => ({ progress })), 'peers');
  assert.deepEqual(rows.map(row => row.cells[3]), ['0.0%', '<0.1%', '0.1%', '99.9%', '>99.9%', '100.0%', '—']);
});

test('peer sorting compares unrounded rates, keeps missing data last and restores Deluge order', () => {
  const peers = networkRows([
    { ip: 'peer10', down_speed: 1033 },
    { ip: 'peer2', down_speed: 1037 },
    { ip: 'peer3', down_speed: null },
    { ip: 'peer1', down_speed: '0', up_speed: 10 },
  ], 'peers');
  assert.equal(peers[0].cells[4], peers[1].cells[4]);
  assert.deepEqual(firstColumn(view(peers, { column: 4, descending: true })), ['peer2', 'peer10', 'peer1', 'peer3']);
  assert.deepEqual(firstColumn(view(peers, { column: 4 })), ['peer1', 'peer10', 'peer2', 'peer3']);
  assert.deepEqual(firstColumn(view(peers, { column: 0 })), ['peer1', 'peer2', 'peer3', 'peer10']);
  assert.deepEqual(firstColumn(view(peers)), ['peer10', 'peer2', 'peer3', 'peer1']);
});

test('peer activity and Unicode search filter all records before paging', () => {
  const peers = networkRows([
    { ip: 'a', client: 'Cafe\u0301', country: 'DE', down_speed: '1', progress: 0 },
    { ip: 'b', client: 'Café', country: 'DE', up_speed: '15' },
    { ip: 'c', client: 'Café', country: 'DE', up_speed: 0, down_speed: 0, progress: null },
    { ip: 'd', client: 'Café', country: 'FR', up_speed: 7 },
    { ip: 'e', client: 'Café', country: 'DE', up_speed: -1, down_speed: ' ', progress: -1 },
    null, 'bad record', [],
  ], 'peers');
  assert.equal(peers.length, 5);
  assert.equal(peers[0].cells[3], '0.0%');
  assert.equal(peers[2].cells[3], '—');
  assert.deepEqual(peers[4].cells.slice(3), ['—', '—', '—']);
  assert.deepEqual(firstColumn(view(peers, { query: 'de CAFÉ', activeOnly: true })), ['a', 'b']);
});

test('trackers sort numerically by tier without retaining private URL components', () => {
  const trackers = networkRows([
    { url: 'https://name:private@one.example.test/secret/announce?token=hidden', tier: '10' },
    { url: 'udp://two.example.test:6969/announce', tier: 2 },
    { url: 'not a URL', tier: -1 },
  ], 'trackers');
  assert.doesNotMatch(JSON.stringify(trackers), /private|secret|token|hidden|announce|6969/);
  assert.deepEqual(firstColumn(view(trackers, { column: 1 })), ['two.example.test', 'one.example.test', 'Unknown tracker']);
  assert.deepEqual(view(trackers, { query: 'secret' }), []);
});
