import test from 'node:test';
import assert from 'node:assert/strict';
import { createTorrentSorter, filterTorrents, formatShareRatio, knownEta, knownSwarmCount, mapTorrents, sortTorrents } from '../src/app/torrent-model.js';

test('identical polling feeds preserve snapshots even when hash enumeration changes', () => {
  const torrents = { a: { queue: 0, state: 'Paused', name: 'A' }, b: { queue: 1, state: 'Seeding', name: 'B' } };
  const first = mapTorrents({ torrents });
  const next = mapTorrents({ torrents: { b: { ...torrents.b }, a: { ...torrents.a } } }, first);
  assert.equal(next, first);
});

test('changed, added, removed and reordered torrents invalidate only the affected snapshots', () => {
  const first = mapTorrents({ torrents: { a: { queue: 0, progress: 10 }, b: { queue: 1, progress: 100 } } });
  const changed = mapTorrents({ torrents: { a: { queue: 0, progress: 11 }, b: { queue: 1, progress: 100 } } }, first);
  assert.notEqual(changed, first);
  assert.notEqual(changed[0], first[0]);
  assert.equal(changed[1], first[1]);
  const reordered = mapTorrents({ torrents: { a: { queue: 2, progress: 11 }, b: { queue: 1, progress: 100 } } }, changed);
  assert.deepEqual(reordered.map(row => row.hash), ['b', 'a']);
  const removed = mapTorrents({ torrents: { b: { queue: 1, progress: 100 } } }, reordered);
  assert.equal(removed[0], first[1]);
  const added = mapTorrents({ torrents: { b: { queue: 1, progress: 100 }, c: { queue: -1, progress: 0 } } }, removed);
  assert.deepEqual(added.map(row => row.hash), ['b', 'c']);
  assert.deepEqual(mapTorrents({ torrents: {} }, added), []);
});

test('removed fields and new nested values invalidate snapshots; the feed key supplies the hash', () => {
  const first = mapTorrents({ torrents: { a: { queue: 0, extra: 'old', hash: 'incorrect' } } });
  assert.equal(first[0].hash, 'a');
  const removed = mapTorrents({ torrents: { a: { queue: 0 } } }, first);
  assert.equal('extra' in removed[0], false);
  const nested = mapTorrents({ torrents: { a: { queue: 0, extra: ['new'] } } }, removed);
  assert.notEqual(mapTorrents({ torrents: { a: { queue: 0, extra: ['new'] } } }, nested), nested);
});

test('search finds words across name, tracker and hash in any order within the current filter', () => {
  const first = { name: 'Show.S02.E03', hash: 'abc123', tracker_host: 'media.example', state: 'Downloading' };
  const second = { ...first, hash: 'def456', state: 'Paused' };
  const library = [first, second];
  assert.equal(filterTorrents(library, 'all', '  '), library);
  assert.deepEqual(filterTorrents(library, 'active', ' EXAMPLE   show S02 '), [first]);
  assert.deepEqual(filterTorrents(library, 'paused', '456 show'), [second]);
  assert.deepEqual(filterTorrents(library, 'seeding', 'show'), []);
});

test('search can combine state, folder and title across companion and hosted snapshots', () => {
  const queued = { name: 'Archive volume 1', state: 'Queued', save_path: '/downloads/Live Albums' };
  const paused = { name: 'Archive volume 2', state: 'Paused', download_location: 'D:\\Media\\Albums' };
  const library = [queued, paused, { name: 'Empty metadata' }];
  assert.deepEqual(filterTorrents(library, 'all', 'path:"live albums" state:queued archive'), [queued]);
  assert.deepEqual(filterTorrents(library, 'paused', 'PATH:ALBUMS'), [paused]);
  assert.deepEqual(filterTorrents(library, 'all', 'path:Albums'), [queued, paused]);
  assert.deepEqual(filterTorrents(library, 'all', 'Albums'), []);
});

test('choosing a complete daemon state excludes other states with the same prefix', () => {
  const checking = { state: 'Checking' }, checkingResume = { state: 'Checking Resume Data' };
  const library = [checking, checkingResume, { state: 'Error' }];
  assert.deepEqual(filterTorrents(library, 'all', 'state:check'), [checking, checkingResume]);
  assert.deepEqual(filterTorrents(library, 'all', 'state:"Checking"'), [checking]);
  assert.deepEqual(filterTorrents(library, 'all', 'state:"Checking Resume Data"'), [checkingResume]);
});

test('queue sorting keeps unqueued torrents last in either direction and names sort naturally', () => {
  const library = [
    { queue: -1, name: 'Episode 10' }, { queue: 2, name: 'Episode 2' },
    { queue: 0, name: 'Episode 1' }, { queue: null, name: 'Episode 11' },
  ];
  const sorted = (key, direction) => sortTorrents(library, { key, direction }).map(torrent => torrent.name);
  assert.deepEqual(sorted('queue', 1), ['Episode 1', 'Episode 2', 'Episode 10', 'Episode 11']);
  assert.deepEqual(sorted('queue', -1), ['Episode 2', 'Episode 1', 'Episode 10', 'Episode 11']);
  assert.deepEqual(sorted('name', -1), ['Episode 11', 'Episode 10', 'Episode 2', 'Episode 1']);
  assert.equal(library[0].queue, -1);
});

test('title and folder search agree across composed and decomposed Unicode', () => {
  const name = 'Café 10';
  const path = '/media/Édition spéciale';
  const library = ['NFC', 'NFD'].map(form => ({ name: name.normalize(form), save_path: path.normalize(form) }));
  for (const form of ['NFC', 'NFD'])
    assert.deepEqual(filterTorrents(library, 'all', 'CAFÉ path:"édition spéciale"'.normalize(form)), library);
  assert.deepEqual(filterTorrents(library, 'all', 'cafe'), []);
});

test('live sorting updates row snapshots and preserves stable ordering across query and queue changes', () => {
  const sort = createTorrentSorter();
  const byName = { key: 'name', direction: 1 };
  const a = { hash: 'a', name: 'A', rate: 2 }, b = { hash: 'b', name: 'a', rate: 1 };
  const c = { hash: 'c', name: 'Z', rate: 0 };
  const initial = sort([c, a, b], byName);
  assert.deepEqual(initial, [a, b, c]);
  assert.equal(sort([c, a, b], byName), initial);
  const live = { ...a, rate: 3 };
  assert.deepEqual(sort([c, live, b], byName), [live, b, c]);
  assert.equal(initial[0], a, 'previous snapshots stay unchanged');
  assert.deepEqual(sort([c, b, live], byName), [b, live, c], 'ties follow the latest input order');
  const renamed = { ...b, name: 'ZZ' };
  assert.deepEqual(sort([c, renamed, live], byName), [live, c, renamed]);
  assert.deepEqual(sort([c, renamed, live], { ...byName, direction: -1 }), [renamed, c, live]);
  assert.deepEqual(sort([c, renamed, live], { key: 'rate', direction: 1 }), [c, renamed, live]);
  assert.deepEqual(sort([renamed, a], byName), [a, renamed]);
  assert.deepEqual(sort([], byName), []);
});

test('unknown ETAs and tracker totals sort last in both directions, preserving a reported zero', () => {
  assert.deepEqual([-1, 0, '6', null, '', undefined].map(knownSwarmCount), [null, 0, 6, null, null, null]);
  assert.deepEqual([-1, 0, 12, 8640000, 31557599, 31557600, Infinity].map(knownEta), [null, null, 12, 8640000, 31557599, null, null]);
  for (const [key, values] of [['eta', [0, 31557599, 10, 31557600]], ['total_seeds', [-1, 4, 0, null]], ['total_peers', [-1, 4, 0, null]]]) {
    const rows = values.map(value => ({ [key]: value }));
    assert.deepEqual(sortTorrents(rows, { key, direction: 1 }), [rows[2], rows[1], rows[0], rows[3]]);
    assert.deepEqual(sortTorrents(rows, { key, direction: -1 }), [rows[1], rows[2], rows[0], rows[3]]);
  }
});

test('share ratios distinguish infinity, finite zero and a missing value in both sort directions', () => {
  const rows = [null, 0, 2.5, -1, ' ', '-2', '1.25'].map(ratio => ({ ratio }));
  assert.deepEqual(rows.map(row => formatShareRatio(row.ratio)), ['—', '0.00', '2.50', '∞', '—', '—', '1.25']);
  assert.deepEqual(sortTorrents(rows, { key: 'ratio', direction: 1 }).map(row => row.ratio), [0, '1.25', 2.5, -1, null, ' ', '-2']);
  assert.deepEqual(sortTorrents(rows, { key: 'ratio', direction: -1 }).map(row => row.ratio), [-1, 2.5, '1.25', 0, null, ' ', '-2']);
});

test('a single rate update does not compare names across the library', () => {
  let nameReads = 0;
  const rows = Array.from({ length: 5000 }, (_, i) => ({
    hash: String(i),
    get name() { nameReads++; return `Volume ${(i * 97) % 5000}`; },
    rate: 0,
  }));
  const sort = createTorrentSorter(), byName = { key: 'name', direction: 1 };
  sort(rows, byName);
  const updated = rows.slice();
  updated[17] = { ...rows[17], rate: 901 };
  nameReads = 0;
  assert.ok(sort(updated, byName).includes(updated[17]));
  assert.ok(nameReads <= 2, `unexpected sort-key reads after one rate update: ${nameReads}`);
});
