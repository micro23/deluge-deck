export function queueRank({ queue }) {
  const position = knownQuantity(queue);
  return Number.isSafeInteger(position) ? position : Number.MAX_SAFE_INTEGER;
}

const naturalOrder = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });

export function knownQuantity(value) {
  if (typeof value !== 'number' && (typeof value !== 'string' || !value.trim())) return null;
  const n = Number(value);
  return Number.isFinite(n) && n >= 0 ? n : null;
}

// A missing measurement invalidates only its own total. Avoid reporting a
// partial sum as the speed of the entire selection when a daemon omits a field.
export function selectedTransferTotals(torrents, selected) {
  const add = (total, value) => {
    const amount = knownQuantity(value);
    return total === null || amount === null ? null : total + amount;
  };
  let bytes = 0, down = 0, up = 0, matched = 0;
  for (const torrent of torrents) {
    if (!selected.has(torrent.hash)) continue;
    bytes = add(bytes, torrent.total_size);
    down = add(down, torrent.download_payload_rate);
    up = add(up, torrent.upload_payload_rate);
    if (++matched === selected.size) break;
  }
  return matched === selected.size ? { bytes, down, up } : { bytes:null, down:null, up:null };
}

export function knownProgress(value) {
  const n = knownQuantity(value);
  return n !== null && n <= 100 ? n : null;
}

// Keep the two endpoints reserved for actual zero and completion. Deluge
// reports percentages for torrents, unlike the fractions it uses for peers.
export function formatProgress(value) {
  const n = knownProgress(value);
  if (n === null) return '—';
  if (n > 0 && n < 0.1) return '<0.1%';
  if (n > 99.9 && n < 100) return '>99.9%';
  return `${Number(n.toFixed(1))}%`;
}

export function knownSwarmCount(value) {
  const n = knownQuantity(value);
  return Number.isInteger(n) ? n : null;
}

export function knownEta(value) {
  const n = knownQuantity(value);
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

// Deluge reports per-torrent limits in KiB/s and live rates in bytes/s.
// A missing value is distinct from an explicitly unlimited transfer.
export function speedLimitBytes(value) {
  if (value === -1 || value === '-1') return Infinity;
  const limit = knownQuantity(value);
  if (limit === 0) return Infinity;
  return limit !== null && Number.isFinite(limit * 1024) ? limit * 1024 : null;
}

export function ratioLimit(torrent) {
  if (torrent.stop_at_ratio === false) return Infinity;
  return torrent.stop_at_ratio === true ? knownQuantity(torrent.stop_ratio) : null;
}

function compareBy({ key, direction }) {
  const unknown = key === 'queue' ? Number.MAX_SAFE_INTEGER : null;
  const rank = key === 'queue' ? queueRank
    : key === 'eta' ? torrent => knownEta(torrent.eta)
    : key === 'max_download_speed' || key === 'max_upload_speed' ? torrent => speedLimitBytes(torrent[key])
    : key === 'stop_ratio' ? ratioLimit
    : key === 'completed_time' ? torrent => knownQuantity(torrent.completed_time) || null
    : ['download_payload_rate', 'upload_payload_rate', 'total_size', 'total_uploaded', 'seeding_time'].includes(key)
      ? torrent => knownQuantity(torrent[key])
    : key === 'progress' ? torrent => knownProgress(torrent.progress)
    : key === 'ratio' ? torrent => shareRatio(torrent.ratio)
    : key === 'total_seeds' || key === 'total_peers' ? torrent => knownSwarmCount(torrent[key])
    : null;
  return (left, right) => {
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
  };
}

export function sortTorrents(torrents, sort) {
  const primary = compareBy(sort);
  const secondary = sort.thenBy && compareBy(sort.thenBy);
  return [...torrents].sort(secondary ? (a, b) => primary(a, b) || secondary(a, b) : primary);
}

export function selectedSort(saved, keys) {
  const valid = rule => rule && keys.includes(rule.key) && [1, -1].includes(rule.direction);
  if (!valid(saved)) return { key: 'queue', direction: 1 };
  const result = { key: saved.key, direction: saved.direction };
  if (valid(saved.thenBy) && saved.thenBy.key !== saved.key)
    result.thenBy = { key: saved.thenBy.key, direction: saved.thenBy.direction };
  return result;
}

export function sortIdentity({ key, direction, thenBy }) {
  return thenBy ? `${key}:${direction}:${thenBy.key}:${thenBy.direction}` : `${key}:${direction}`;
}

// The daemon replaces changed rows with new snapshots. A rate or progress
// update can refresh those rows without re-sorting thousands of names.
export function createTorrentSorter() {
  let previous;
  let ordered;
  let previousIdentity;
  return (rows, sort) => {
    const { key, thenBy } = sort;
    const identity = sortIdentity(sort);
    let canReuse = previous?.length === rows.length && previousIdentity === identity;
    if (canReuse) {
      const changed = new Map();
      for (let index = 0; index < rows.length; index++) {
        const before = previous[index], after = rows[index];
        if (before === after) continue;
        // Preserve stable tie ordering when the underlying queue changes.
        if (before.hash !== after.hash || !Object.is(before[key], after[key]) ||
            ((key === 'stop_ratio' || thenBy?.key === 'stop_ratio') && before.stop_at_ratio !== after.stop_at_ratio) ||
            (thenBy && !Object.is(before[thenBy.key], after[thenBy.key]))) {
          canReuse = false;
          break;
        }
        changed.set(before, after);
      }
      if (canReuse && changed.size) ordered = ordered.map(row => changed.get(row) || row);
    }
    if (!canReuse) ordered = sortTorrents(rows, sort);
    previous = rows;
    previousIdentity = identity;
    return ordered;
  };
}

const searchForm = value => String(value ?? '').toLowerCase().normalize('NFC');

const comparisons = {
  '>': (a, b) => a > b,
  '>=': (a, b) => a >= b,
  '<': (a, b) => a < b,
  '<=': (a, b) => a <= b,
  '=': (a, b) => a === b,
};
const byteUnits = { b: 1, kb: 1024, mb: 1024 ** 2, gb: 1024 ** 3, tb: 1024 ** 4 };
const timeUnits = { s: 1, m: 60, h: 3600, d: 86400 };
const numericFields = {
  eta: 'eta', seeded: 'seeding_time', uploaded: 'total_uploaded',
  size: 'total_size', down: 'download_payload_rate', up: 'upload_payload_rate',
  progress: 'progress', seeds: 'total_seeds', peers: 'total_peers', ratio: 'ratio',
  'connected-seeds': 'num_seeds', 'connected-peers': 'num_peers', queue: 'queue',
};
const textFields = { name: 'name', tracker: 'tracker_host', hash: 'hash', state: 'state' };

function numericTerm(token) {
  const match = /^([a-z-]+):(>=?|<=?|=)?(\d+(?:\.\d+)?|\.\d+)(%|[smhd]|(?:[kmgt]i?)?b(?:\/s)?)?$/.exec(token);
  if (!match || !Object.hasOwn(numericFields, match[1])) return null;
  const [, field, operator = '=', amount, suffix = ''] = match;
  const unit = suffix.replace('ib', 'b').replace('/s', '');
  const speed = field === 'down' || field === 'up';
  const bytes = speed || field === 'size' || field === 'uploaded';
  const duration = field === 'eta' || field === 'seeded';
  if (suffix.endsWith('/s') && !speed) return null;
  if (suffix && !(duration && timeUnits[unit]) && !(bytes && byteUnits[unit]) && !(field === 'progress' && suffix === '%')) return null;
  const threshold = Number(amount) * (byteUnits[unit] || timeUnits[unit] || 1);
  if (!Number.isFinite(threshold)) return null;
  const key = numericFields[field];
  const compare = comparisons[operator];
  if (field === 'queue') return torrent => {
    const rank = queueRank(torrent);
    return rank !== Number.MAX_SAFE_INTEGER && compare(rank + 1, threshold);
  };
  const read = field === 'ratio' ? shareRatio
    : field === 'eta' ? knownEta
    : field === 'progress' ? knownProgress
    : ['seeds', 'peers', 'connected-seeds', 'connected-peers'].includes(field) ? knownSwarmCount : knownQuantity;
  return torrent => {
    const value = read(torrent[key]);
    return value !== null && compare(value, threshold);
  };
}

// Parse once per query. Unknown qualifiers remain literal text, so names
// containing colons and paths still work. An open quote is valid while typing.
function searchTerm(token) {
  if (token === 'is:transferring') return t => knownQuantity(t.download_payload_rate) > 0 || knownQuantity(t.upload_payload_rate) > 0;
  const numeric = numericTerm(token);
  if (numeric) return numeric;
  const field = /^(name|tracker|hash|state|path):(.+)$/.exec(token);
  const raw = field ? field[2] : token;
  const value = raw.replace(/^"|"$/g, '');
  if (!field) return (torrent, text) => text().includes(value);
  const key = field[1];
  if (key === 'path') return t => searchForm(t.save_path || t.download_location).includes(value);
  if (key === 'state' && /^".+"$/.test(raw)) return t => searchForm(t.state) === value;
  return t => searchForm(t[textFields[key]]).includes(value);
}

export function filterTorrents(torrents, filter, search) {
  const tokens = searchForm(search).match(/-?(?:(?:name|tracker|hash|state|path):)?"[^"]*"?|\S+/gu) || [];
  if (filter === 'all' && !tokens.length) return torrents;
  const terms = tokens.map(token => {
    const exclude = token.length > 1 && token.startsWith('-');
    const match = searchTerm(exclude ? token.slice(1) : token);
    return exclude ? (torrent, text) => !match(torrent, text) : match;
  });
  return torrents.filter(torrent => {
    if (filter !== 'all') {
      const state = searchForm(torrent.state);
      if (filter === 'active' ? state !== 'downloading' && state !== 'seeding' : state !== filter) return false;
    }
    if (!terms.length) return true;
    let combined;
    const text = () => combined ??= searchForm([torrent.name, torrent.hash, torrent.tracker_host].join(' '));
    return terms.every(match => match(torrent, text));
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
