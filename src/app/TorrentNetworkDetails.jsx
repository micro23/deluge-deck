import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Search } from 'lucide-react';
import { rpc } from './api.js';
import { createPoller } from '../../server/polling.mjs';
import { formatBytes } from '../../server/hosted-contracts.mjs';

const pageSize = 50;
const peerColumns = ['Address', 'Client', 'Country', 'Progress', 'Download', 'Upload'];
const trackerColumns = ['Tracker', 'Tier'];

function numberField(value) {
  return typeof value === 'number' || (typeof value === 'string' && value.trim()) ? Number(value) : NaN;
}

function rate(value) {
  const bytes = numberField(value);
  return Number.isFinite(bytes) && bytes >= 0 ? `${formatBytes(bytes)}/s` : '—';
}

function peerCells(row) {
  const fraction = numberField(row.progress);
  const progress = Number.isFinite(fraction)
    ? `${(Math.max(0, Math.min(1, fraction)) * 100).toFixed(1)}%` : '—';
  return [String(row.ip || '—'), String(row.client || 'Unknown'), String(row.country || '—'),
    progress, rate(row.down_speed), rate(row.up_speed)];
}

function trackerCells(row) {
  // Announce URLs can contain private passkeys. Keep only the display host.
  let host = 'Unknown tracker';
  try { host = new URL(row.url).hostname || host; } catch {}
  const tier = numberField(row.tier);
  return [host, Number.isInteger(tier) ? String(tier) : '—'];
}

export function TorrentNetworkDetails({ hash, kind }) {
  const peers = kind === 'peers';
  const columns = peers ? peerColumns : trackerColumns;
  const [rows, setRows] = useState(null);
  const [error, setError] = useState('');
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(0);
  const poll = useRef(null);

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    const refresh = async () => {
      try {
        const result = await rpc('web.get_torrent_status', [hash, [kind]], { signal });
        if (signal.aborted) return;
        if (!Array.isArray(result?.[kind])) throw new Error(`Deluge did not return ${kind}.`);
        setRows(result[kind]
          .filter(row => row && typeof row === 'object' && !Array.isArray(row))
          .map(peers ? peerCells : trackerCells));
        setError('');
      } catch (reason) {
        if (!signal.aborted) setError(reason.message || `Unable to load ${kind}.`);
      }
    };
    const poller = createPoller({ refresh, visible: () => !document.hidden, delay: () => 5000 });
    poll.current = poller;
    const wake = () => { void poller.wake(); };
    wake();
    document.addEventListener('visibilitychange', wake);
    return () => {
      poll.current = null;
      poller.stop();
      controller.abort();
      document.removeEventListener('visibilitychange', wake);
    };
  }, [hash, kind, peers]);

  const terms = query.trim().toLowerCase();
  const filtered = useMemo(() => {
    if (!terms || !rows) return rows || [];
    const words = terms.split(/\s+/);
    return rows.filter(cells => {
      const fields = cells.join(' ').toLowerCase();
      return words.every(word => fields.includes(word));
    });
  }, [rows, terms]);
  const pageCount = Math.max(1, Math.ceil(filtered.length / pageSize));
  const currentPage = Math.min(page, pageCount - 1);
  const start = currentPage * pageSize;
  const editSearch = value => { setQuery(value); setPage(0); };
  const count = amount => `${amount} ${amount === 1 ? kind.slice(0, -1) : kind}`;

  return <div className="drawer-content network-panel" id={`drawer-panel-${kind}`} role="tabpanel" aria-labelledby={`drawer-tab-${kind}`}>
    {(rows?.length > 0 || query) && <label className="files-search network-search">
      <Search size={15} aria-hidden="true" />
      <input type="search" value={query} aria-label={`Search ${kind}`}
        placeholder={peers ? 'Find an address, client or country…' : 'Find a tracker…'}
        onChange={event => editSearch(event.target.value)}
        data-local-escape={query ? true : undefined}
        onKeyDown={event => {
          if (event.key !== 'Escape' || !query || event.nativeEvent.isComposing) return;
          event.preventDefault();
          event.stopPropagation();
          editSearch('');
        }} />
    </label>}
    {error && <div className="file-action-error" role="alert">
      <span>{error}{rows !== null && ' Showing the last available update.'}</span>
      <button className="secondary-button small" onClick={() => poll.current?.wake()}>Retry {kind}</button>
    </div>}
    <div className="network-results">
      <span role="status">{rows === null ? (error ? '' : `Loading ${kind}…`)
        : !rows.length ? `No ${kind} reported by Deluge.`
        : !filtered.length ? `No matching ${kind}.`
        : terms ? `${filtered.length} of ${count(rows.length)}` : count(rows.length)}</span>
      {pageCount > 1 && <nav className="file-pagination" aria-label={`${peers ? 'Peer' : 'Tracker'} pages`}>
        <button className="secondary-button small" disabled={currentPage === 0} onClick={() => setPage(currentPage - 1)}>Previous</button>
        <span role="status">Page {currentPage + 1} of {pageCount}</span>
        <button className="secondary-button small" disabled={currentPage + 1 === pageCount} onClick={() => setPage(currentPage + 1)}>Next</button>
      </nav>}
    </div>
    {filtered.length > 0 && <div className="dh-network-scroll"><table className={peers ? 'network-peers' : 'network-trackers'} aria-label={peers ? 'Connected peers' : 'Trackers'}>
      <thead><tr>{columns.map(label => <th key={label} scope="col">{label}</th>)}</tr></thead>
      <tbody>{filtered.slice(start, start + pageSize).map((cells, index) => <tr key={start + index}>
        {cells.map((cell, column) => <td key={columns[column]}>
          {peers && <span className="network-cell-label" aria-hidden="true">{columns[column]}</span>}
          {cell}
        </td>)}
      </tr>)}</tbody>
    </table></div>}
  </div>;
}
