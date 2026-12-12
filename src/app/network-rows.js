import { formatBytes } from '../../server/hosted-contracts.mjs';

const naturalOrder = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });
const searchKey = value => value.normalize('NFC').toLowerCase();

function numeric(value) {
  if (typeof value !== 'number' && !(typeof value === 'string' && value.trim())) return null;
  const number = Number(value);
  return Number.isFinite(number) && number >= 0 ? number : null;
}

const rate = bytes => bytes === null ? '—' : `${formatBytes(bytes)}/s`;

function progressLabel(fraction) {
  if (fraction === null) return '—';
  if (fraction > 0 && fraction < 0.001) return '<0.1%';
  if (fraction > 0.999 && fraction < 1) return '>99.9%';
  return `${(fraction * 100).toFixed(1)}%`;
}

// Retain only the host, never an announce URL or a private passkey, including
// in the keys used for sorting and search.
function trackerRow(row) {
  let host;
  try { host = new URL(row.url).hostname; } catch {}
  const tier = numeric(row.tier);
  const validTier = Number.isInteger(tier) ? tier : null;
  return {
    cells: [host || 'Unknown tracker', validTier === null ? '—' : String(validTier)],
    values: [host || null, validTier],
  };
}

function peerRow(row) {
  const fraction = numeric(row.progress);
  const progress = fraction !== null && fraction <= 1 ? fraction : null;
  const down = numeric(row.down_speed), up = numeric(row.up_speed);
  const [address, client, country] = [row.ip, row.client, row.country].map(value => String(value || '').trim() || null);
  return {
    cells: [address || '—', client || 'Unknown', country || '—',
      progressLabel(progress), rate(down), rate(up)],
    values: [address, client, country, progress, down, up],
    active: down > 0 || up > 0,
  };
}

export function networkRows(records, kind) {
  return records.filter(row => row && typeof row === 'object' && !Array.isArray(row))
    .map(record => {
      const row = kind === 'peers' ? peerRow(record) : trackerRow(record);
      return { ...row, search: searchKey(row.cells.join(' ')) };
    });
}

export function networkView(rows, { query, activeOnly, column, descending }) {
  const words = searchKey(query.trim()).split(/\s+/).filter(Boolean);
  const matches = rows.filter(row => (!activeOnly || row.active) &&
    words.every(word => row.search.includes(word)));
  if (column < 0) return matches;
  // Sort before paging. Display rounding must not reorder rates, and
  // missing fields always belong at the end, in either direction.
  return matches.sort((a, b) => {
    const x = a.values[column], y = b.values[column];
    if (x === null || y === null) return Number(x === null) - Number(y === null);
    const comparison = typeof x === 'number' ? x - y : naturalOrder.compare(x, y);
    return descending ? -comparison : comparison;
  });
}
