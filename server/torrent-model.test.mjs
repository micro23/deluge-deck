import test from 'node:test';
import assert from 'node:assert/strict';
import { createTorrentSorter, filterTorrents, formatProgress, formatShareRatio, knownEta, knownProgress, knownSwarmCount, mapTorrents, ratioLimit, selectedSort, selectedTransferTotals, sortIdentity, sortTorrents, speedLimitBytes } from '../src/app/torrent-model.js';

test('torrent speed caps distinguish KiB/s, unlimited and absent measurements', () => {
  assert.equal(speedLimitBytes('1.5'),1536);
  assert.equal(speedLimitBytes(0),Infinity);
  assert.equal(speedLimitBytes(-1),Infinity);
  for (const bad of [undefined, null, '', false, -2, 1e308]) assert.equal(speedLimitBytes(bad),null);
  const rows = [{max_download_speed:null},{max_download_speed:-1},{max_download_speed:100},{max_download_speed:2}];
  for (const direction of [1,-1]) {
    const order = sortTorrents(rows,{key:'max_download_speed',direction}).map(t => t.max_download_speed);
    assert.deepEqual(order,direction === 1 ? [2,100,-1,null] : [-1,100,2,null]);
  }
});

test('turning off stop-at-ratio invalidates both primary and secondary cached ordering', () => {
  const a = {hash:'a',stop_at_ratio:true,stop_ratio:1,completed_time:0};
  const b = {hash:'b',stop_at_ratio:true,stop_ratio:2,completed_time:100};
  const disabled = {...a,stop_at_ratio:false};
  assert.equal(ratioLimit(disabled),Infinity);
  assert.equal(ratioLimit({stop_ratio:1}),null);
  const ratio = {key:'stop_ratio',direction:1};
  for (const rule of [ratio,{key:'state',direction:1,thenBy:ratio}]) {
    const sort = createTorrentSorter();
    assert.deepEqual(sort([a,b],rule),[a,b]);
    assert.deepEqual(sort([disabled,b],rule),[b,disabled]);
  }
  for (const direction of [-1,1])
    assert.deepEqual(sortTorrents([a,b],{key:'completed_time',direction}),[b,a]);
});

test('selection sums rates by hash across offscreen and reordered rows and updates live', () => {
  const rows = Array.from({length:5000}, (_, i) => ({
    hash:String(i), total_size:4096, download_payload_rate:i, upload_payload_rate:0,
  }));
  const selected = new Set(['0', '4999']);
  assert.deepEqual(selectedTransferTotals(rows, selected), {bytes:8192,down:4999,up:0});
  rows[0].upload_payload_rate = '512';
  assert.deepEqual(selectedTransferTotals(rows.reverse(), selected), {bytes:8192,down:4999,up:512});
});

test('missing selection values leave unrelated totals available and never show partial rates', () => {
  const rows = [
    {hash:'a', total_size:1000, download_payload_rate:0, upload_payload_rate:1024},
    {hash:'b', total_size:null, download_payload_rate:-1, upload_payload_rate:0},
  ];
  const selected = new Set(['a','b']);
  assert.deepEqual(selectedTransferTotals(rows, selected), {bytes:null,down:null,up:1024});
  selected.add('gone');
  assert.deepEqual(selectedTransferTotals(rows, selected), {bytes:null,down:null,up:null});
});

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

test('library search supports quoted phrases, exclusions and scoped names without searching private paths by default', () => {
  const episode = { name: 'Live album two', tracker_host: 'archive.test', hash: 'AA01', save_path: 'D:\\My Music' };
  const other = { name: 'Album live two', tracker_host: 'live.test', hash: 'bb10' };
  const all = [episode, other];
  assert.deepEqual(filterTorrents(all, 'all', '"live album"'), [episode]);
  assert.deepEqual(filterTorrents(all, 'all', 'name:"album two" tracker:ARCHIVE hash:aa'), [episode]);
  assert.deepEqual(filterTorrents(all, 'all', 'album -tracker:live -name:"live two"'), [episode]);
  assert.deepEqual(filterTorrents(all, 'all', '-path:"my music"'), [other]);
  assert.deepEqual(filterTorrents(all, 'all', 'music'), []);
  assert.deepEqual(filterTorrents(all, 'all', '"album live'), [other]);
  assert.deepEqual(filterTorrents([{name:'-test'}], 'all', '"-test"'), [{name:'-test'}]);
});

test('queue filters match displayed positions and connections are distinct from swarm totals', () => {
  const first = { queue:0, state:'Downloading', num_seeds:0, total_seeds:9, num_peers:2, total_peers:32 };
  const second = { queue:1, state:'Downloading', num_seeds:3, total_seeds:3, num_peers:0 };
  const rows = [first, second, { queue:-1, num_seeds:-1, num_peers:null }, { num_seeds:1.5 },
    { queue:' ' }, { queue:true }, { queue:false }, { queue:[] }];
  const find = query => filterTorrents(rows, 'all', query);
  assert.deepEqual(find('queue:1'), [first]);
  assert.deepEqual(find('queue:<=2'), [first, second]);
  assert.deepEqual(find('queue:0'), []);
  assert.deepEqual(find('queue:>0 connected-peers:0'), [second]);
  assert.deepEqual(find('connected-seeds:0 seeds:>5 connected-peers:2'), [first]);
  assert.deepEqual(find('connected-seeds:>=1'), [second]);
  assert.deepEqual(find('state:downloading connected-seeds:0'), [first]);
  assert.deepEqual(find('queue:1MB'), []);
});

test('live filters use Deluge units, actual payload traffic and known values', () => {
  const downloading = { state: 'Downloading', total_size: 1.5 * 1024 ** 3, progress: 99.9, download_payload_rate: 1024, total_seeds: 0, ratio: .75 };
  const seeding = { state: 'Seeding', total_size: 1024, upload_payload_rate: 1, progress: 100, ratio: -1, total_peers: 5 };
  const idle = { state: 'Downloading', progress: 14, download_payload_rate: 0, total_seeds: -1 };
  const all = [downloading, seeding, idle, {}];
  const find = query => filterTorrents(all, 'all', query);
  assert.deepEqual(find('is:transferring'), [downloading, seeding]);
  assert.deepEqual(find('state:"Downloading" down:0'), [idle]);
  assert.deepEqual(find('progress:>=90% progress:<100'), [downloading]);
  assert.deepEqual(find('size:>=1.5GiB down:=1KB/s ratio:<1'), [downloading]);
  assert.deepEqual(find('size:<1GB up:>0 ratio:>=2'), [seeding]);
  assert.deepEqual(find('seeds:0'), [downloading]);
  assert.deepEqual(find('peers:<=5'), [seeding]);
  assert.deepEqual(find('seeds:<=0 -is:transferring'), []);
  assert.deepEqual(find('progress:>10MB'), []);
  assert.deepEqual(find('size:12MB/s'), []);
  assert.deepEqual(filterTorrents([{ name: 'sample:2026' }], 'all', 'sample:2026'), [{ name: 'sample:2026' }]);
});

test('progress labels, numeric filters and sorting reserve completion for exactly 100%', () => {
  const rows = [null, 99.99, '100', 0, 0.001, '99.90', 'bad', 101, -1, Infinity].map(progress => ({ progress }));
  assert.deepEqual(rows.map(t => formatProgress(t.progress)), ['—', '>99.9%', '100%', '0%', '<0.1%', '99.9%', '—', '—', '—', '—']);
  assert.deepEqual(filterTorrents(rows, 'all', 'progress:>=100%'), [rows[2]]);
  assert.deepEqual(filterTorrents(rows, 'all', 'progress:>99.9% progress:<100%'), [rows[1]]);
  assert.equal(knownProgress(false), null);
  for (const direction of [-1, 1]) {
    const ordered = sortTorrents(rows, { key: 'progress', direction });
    assert.equal(ordered[0].progress, direction === 1 ? 0 : '100');
    assert.equal(ordered[5].progress, null);
  }
});

test('unknown rates sort last, while a reported zero matches the idle filter', () => {
  for (const key of ['download_payload_rate', 'upload_payload_rate']) {
    const rows = [null, '0', -1, '3.2', 20, Infinity, true, ''].map(value => ({ [key]: value }));
    const invalid = [rows[0], rows[2], rows[5], rows[6], rows[7]];
    assert.deepEqual(sortTorrents(rows, { key, direction: 1 }), [rows[1], rows[3], rows[4], ...invalid]);
    assert.deepEqual(sortTorrents(rows, { key, direction: -1 }), [rows[4], rows[3], rows[1], ...invalid]);
    assert.deepEqual(filterTorrents(rows, 'all', 'is:transferring'), [rows[3], rows[4]]);
    assert.deepEqual(filterTorrents(rows, 'all', key.startsWith('download') ? 'down:0' : 'up:0'), [rows[1]]);
  }
});

test('duration filters use seconds and exclude unavailable ETAs', () => {
  const rows = [0, 14, 900, -1, 31557600, null, true, '7200'].map(eta => ({ eta }));
  assert.deepEqual(filterTorrents(rows, 'all', 'eta:<15m'), [rows[1]]);
  assert.deepEqual(filterTorrents(rows, 'all', 'eta:>=900s eta:<=2H'), [rows[2], rows[7]]);
  const active = { seeding_time: 604801, total_uploaded: 2 ** 30 };
  for (const term of ['seeded:>7d uploaded:1GiB','seeded:604801 uploaded:>=1024MB'])
    assert.deepEqual(filterTorrents([active, {}], 'all', term), [active]);
  for (const term of ['seeded:1MB','uploaded:1GB/s','eta:15%','down:3h'])
    assert.deepEqual(filterTorrents([active, {}], 'all', term), []);
});

test('secondary sorts only resolve ties and live changes invalidate the right cached order', () => {
  const primary = { key: 'state', direction: 1 };
  const sort = { ...primary, thenBy: { key: 'download_payload_rate', direction: -1 } };
  const first = { hash: 'a', state: 'Downloading', download_payload_rate: 12 };
  const second = { hash: 'b', state: 'Downloading', download_payload_rate: 17 };
  const third = { hash: 'c', state: 'Seeding', download_payload_rate: 40 };
  const unknown = { hash: 'd', state: 'Downloading', download_payload_rate: -1 };
  const input = [unknown, first, second, third];
  const order = createTorrentSorter();
  const ordered = order(input, sort);
  assert.deepEqual(ordered, [second, first, unknown, third]);
  assert.equal(order(input, { ...sort }), ordered);
  const live = { ...first, download_payload_rate: 23 };
  const next = [unknown, live, second, third];
  assert.deepEqual(order(next, sort), [live, second, unknown, third]);
  assert.deepEqual(order(next, { ...sort, thenBy: { ...sort.thenBy, direction: 1 } }), [second, live, unknown, third]);
  assert.equal(order(next, primary)[0], unknown);
  assert.notEqual(sortIdentity(primary), sortIdentity(sort));
  assert.deepEqual(order([first, { ...second, download_payload_rate: 12 }], sort).map(t => t.hash), ['a','b']);
});

test('reading sort preferences drops invalid or duplicate secondary keys and keeps old settings', () => {
  const keys = ['queue', 'state', 'name'];
  const sort = { key: 'state', direction: -1 };
  for (const thenBy of [null, sort, { key: 'unknown', direction: 1 }, { key: 'name', direction: 0 }])
    assert.deepEqual(selectedSort({ ...sort, thenBy }, keys), sort);
  assert.deepEqual(selectedSort(sort, keys), sort);
  assert.deepEqual(selectedSort({ ...sort, thenBy: { key: 'name', direction: 1, thenBy: sort } }, keys),
    { ...sort, thenBy: { key: 'name', direction: 1 } });
  assert.deepEqual(selectedSort(null, keys), { key: 'queue', direction: 1 });
});
