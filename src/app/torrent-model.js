export function queueRank({ queue }) {
  const position = queue == null || queue === '' ? NaN : Number(queue);
  return Number.isInteger(position) && position >= 0 ? position : Number.MAX_SAFE_INTEGER;
}

const naturalOrder = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });

export function sortTorrents(torrents, { key, direction }) {
  return [...torrents].sort((left, right) => {
    if (key === 'queue') {
      const a = queueRank(left), b = queueRank(right);
      // Deluge uses -1 for torrents without a queue position. They belong
      // after the numbered entries in either direction.
      if (a === b) return 0;
      if (a === Number.MAX_SAFE_INTEGER) return 1;
      if (b === Number.MAX_SAFE_INTEGER) return -1;
      return (a - b) * direction;
    }
    const a = left[key] ?? '', b = right[key] ?? '';
    const comparison = typeof a === 'number' && typeof b === 'number'
      ? a - b
      : naturalOrder.compare(a, b);
    return comparison * direction;
  });
}

export function filterTorrents(torrents, filter, search) {
  const terms = search.trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (filter === 'all' && !terms.length) return torrents;
  return torrents.filter(torrent => {
    const state = (torrent.state || '').toLowerCase();
    const matchesState = filter === 'all' || (filter === 'active'
      ? state === 'downloading' || state === 'seeding'
      : state === filter);
    if (!matchesState) return false;
    if (!terms.length) return true;
    const text = [torrent.name, torrent.hash, torrent.tracker_host].join(' ').toLowerCase();
    return terms.every(term => text.includes(term));
  });
}

// Preserve unchanged snapshots so polling does not invalidate sorting, filters,
// and table measurements in an idle library. Compare every returned field;
// unknown/nested fields remain conservative and invalidate the snapshot.
export function mapTorrents(data, previous = []) {
  const byHash = new Map(previous.map(torrent => [torrent.hash, torrent]));
  const next = Object.entries(data?.torrents || {}).map(([hash, torrent]) => {
    const old = byHash.get(hash);
    const keys = Object.keys(torrent);
    if (old && Object.keys(old).length === keys.length + 1 &&
        keys.every(key => key !== 'hash' && Object.is(old[key], torrent[key]))) return old;
    return { ...torrent, hash };
  });
  if (next.length === previous.length && next.every(torrent => byHash.get(torrent.hash) === torrent)) return previous;
  return next.sort((left, right) => queueRank(left) - queueRank(right));
}
