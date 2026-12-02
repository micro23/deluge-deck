export function queueRank({ queue }) {
  const position = queue == null || queue === '' ? NaN : Number(queue);
  return Number.isInteger(position) && position >= 0 ? position : Number.MAX_SAFE_INTEGER;
}

const naturalOrder = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });

export function knownSwarmCount(value) {
  if (value == null || value === '') return null;
  const n = Number(value);
  return Number.isInteger(n) && n >= 0 ? n : null;
}

export function knownEta(value) {
  const n = Number(value);
  // Deluge caps its ETA at one Julian year and reports -1 beyond that.
  return Number.isInteger(n) && n > 0 && n < 31557600 ? n : null;
}

function shareRatio(value) {
  if (typeof value !== 'number' && (typeof value !== 'string' || !value.trim())) return null;
  const n = Number(value);
  // Deluge's get_ratio returns -1.0 for an infinite share ratio.
  if (n === -1) return Infinity;
  return Number.isFinite(n) && n >= 0 ? n : null;
}

export function formatShareRatio(value) {
  const ratio = shareRatio(value);
  if (ratio === null) return '—';
  return ratio === Infinity ? '∞' : ratio.toFixed(2);
}

export function sortTorrents(torrents, { key, direction }) {
  const unknown = key === 'queue' ? Number.MAX_SAFE_INTEGER : null;
  const rank = key === 'queue' ? queueRank
    : key === 'eta' ? torrent => knownEta(torrent.eta)
    : key === 'ratio' ? torrent => shareRatio(torrent.ratio)
    : key === 'total_seeds' || key === 'total_peers' ? torrent => knownSwarmCount(torrent[key])
    : null;
  return [...torrents].sort((left, right) => {
    if (rank) {
      const a = rank(left), b = rank(right);
      // Unavailable values follow known values in either direction.
      if (a === b) return 0;
      if (a === unknown) return 1;
      if (b === unknown) return -1;
      return (a - b) * direction;
    }
    const a = left[key] ?? '', b = right[key] ?? '';
    const comparison = typeof a === 'number' && typeof b === 'number'
      ? a - b
      : naturalOrder.compare(a, b);
    return comparison * direction;
  });
}

// The daemon replaces changed rows with new snapshots. A rate or progress
// update can refresh those rows without re-sorting thousands of names.
export function createTorrentSorter() {
  let previous;
  let ordered;
  let previousKey, previousDirection;
  return (rows, { key, direction }) => {
    let canReuse = previous?.length === rows.length && previousKey === key && previousDirection === direction;
    if (canReuse) {
      const changed = new Map();
      for (let index = 0; index < rows.length; index++) {
        const before = previous[index], after = rows[index];
        if (before === after) continue;
        // Preserve stable tie ordering when the underlying queue changes.
        if (before.hash !== after.hash || !Object.is(before[key], after[key])) {
          canReuse = false;
          break;
        }
        changed.set(before, after);
      }
      if (canReuse && changed.size) ordered = ordered.map(row => changed.get(row) || row);
    }
    if (!canReuse) ordered = sortTorrents(rows, { key, direction });
    previous = rows;
    previousKey = key;
    previousDirection = direction;
    return ordered;
  };
}

const searchForm = value => value.toLowerCase().normalize('NFC');

export function filterTorrents(torrents, filter, search) {
  const tokens = searchForm(search).match(/(?:state|path):"[^"]*"?|\S+/g) || [];
  if (filter === 'all' && !tokens.length) return torrents;
  const terms = tokens.map(token => {
    const field = /^(state|path):(.+)$/.exec(token);
    if (!field) return { key: 'text', value: token };
    return { key: field[1], value: field[2].replace(/^"|"$/g, ''), exactState: field[1] === 'state' && /^".+"$/.test(field[2]) };
  });
  return torrents.filter(torrent => {
    const state = (torrent.state || '').toLowerCase();
    const matchesState = filter === 'all' || (filter === 'active'
      ? state === 'downloading' || state === 'seeding'
      : state === filter);
    if (!matchesState) return false;
    if (!terms.length) return true;
    let text, path;
    return terms.every(({ key, value, exactState }) => {
      if (key === 'state') return exactState ? state === value : state.includes(value);
      if (key === 'path') return (path ??= searchForm(torrent.save_path || torrent.download_location || '')).includes(value);
      return (text ??= searchForm([torrent.name, torrent.hash, torrent.tracker_host].join(' '))).includes(value);
    });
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
