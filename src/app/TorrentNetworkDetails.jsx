import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowDown, ArrowUp, Search } from 'lucide-react';
import { rpc } from './api.js';
import { createPoller } from '../../server/polling.mjs';
import { networkRows, networkView } from './network-rows.js';

const pageSize = 50;
const peerColumns = ['Address', 'Client', 'Country', 'Progress', 'Download', 'Upload'];
const trackerColumns = ['Tracker', 'Tier'];

export function TorrentNetworkDetails({ hash, kind }) {
  const peers = kind === 'peers';
  const columns = peers ? peerColumns : trackerColumns;
  const [rows, setRows] = useState(null);
  const [error, setError] = useState('');
  const [query, setQuery] = useState('');
  const [activeOnly, setActiveOnly] = useState(false);
  const [column, setColumn] = useState(-1);
  const [descending, setDescending] = useState(false);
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
        setRows(networkRows(result[kind], kind));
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
  }, [hash, kind]);

  const filtered = useMemo(() => networkView(rows || [], { query, activeOnly, column, descending }),
    [rows, query, activeOnly, column, descending]);
  const pageCount = Math.max(1, Math.ceil(filtered.length / pageSize));
  const currentPage = Math.min(page, pageCount - 1);
  // A temporary dip in peer count must not send the next update back to
  // a page the user already left.
  useEffect(() => {
    if (currentPage !== page) setPage(currentPage);
  }, [currentPage, page]);
  const start = currentPage * pageSize;
  const editSearch = value => { setQuery(value); setPage(0); };
  const count = amount => `${amount} ${amount === 1 ? kind.slice(0, -1) : kind}`;

  return <div className="drawer-content network-panel" id={`drawer-panel-${kind}`} role="tabpanel" aria-labelledby={`drawer-tab-${kind}`}>
    {rows !== null && <div className="network-controls">
      <label className="files-search network-search">
        <Search size={15} aria-hidden="true" />
        <input type="search" value={query} aria-label={`Search ${kind}`}
          placeholder={peers ? 'Address, client or country…' : 'Find a tracker…'}
          onChange={event => editSearch(event.target.value)}
          data-local-escape={query ? true : undefined}
          onKeyDown={event => {
            if (event.key !== 'Escape' || !query || event.nativeEvent.isComposing) return;
            event.preventDefault();
            event.stopPropagation();
            editSearch('');
          }} />
      </label>
      <div className="network-sort">
        <select aria-label={`Sort ${kind} by`} value={column} onChange={event => {
          const value = Number(event.target.value);
          setColumn(value);
          setDescending(peers && value >= 3);
          setPage(0);
        }}>
          <option value="-1">Deluge order</option>
          {columns.map((label, index) => <option key={label} value={index}>{label}</option>)}
        </select>
        <button type="button" className="icon-button" disabled={column < 0}
          aria-label={`Sort ${kind} ${descending ? 'ascending' : 'descending'}`}
          title={descending ? 'Switch to ascending order' : 'Switch to descending order'}
          onClick={() => { setDescending(value => !value); setPage(0); }}>
          {descending ? <ArrowDown size={16} aria-hidden="true" /> : <ArrowUp size={16} aria-hidden="true" />}
        </button>
        {peers && <label title="Show peers currently uploading or downloading">
          <input type="checkbox" checked={activeOnly} onChange={event => {
            setActiveOnly(event.target.checked);
            setPage(0);
          }} />
          Active only
        </label>}
      </div>
    </div>}
    {error && <div className="file-action-error" role="alert">
      <span>{error}{rows !== null && ' Showing the last available update.'}</span>
      <button className="secondary-button small" onClick={() => poll.current?.wake()}>Retry {kind}</button>
    </div>}
    <div className="network-results">
      <span role="status">{rows === null ? (error ? '' : `Loading ${kind}…`)
        : !rows.length ? `No ${kind} reported by Deluge.`
        : !filtered.length ? `No matching ${kind}.`
        : query.trim() || activeOnly ? `${filtered.length} of ${count(rows.length)}` : count(rows.length)}</span>
      {pageCount > 1 && <nav className="file-pagination" aria-label={`${peers ? 'Peer' : 'Tracker'} pages`}>
        <button className="secondary-button small" disabled={currentPage === 0} onClick={() => setPage(currentPage - 1)}>Previous</button>
        <span role="status">Page {currentPage + 1} of {pageCount}</span>
        <button className="secondary-button small" disabled={currentPage + 1 === pageCount} onClick={() => setPage(currentPage + 1)}>Next</button>
      </nav>}
    </div>
    {filtered.length > 0 && <div className="dh-network-scroll"><table className={peers ? 'network-peers' : 'network-trackers'} aria-label={peers ? 'Connected peers' : 'Trackers'}>
      <thead><tr>{columns.map((label, index) => <th key={label} scope="col"
        aria-sort={column === index ? (descending ? 'descending' : 'ascending') : undefined}>{label}</th>)}</tr></thead>
      <tbody>{filtered.slice(start, start + pageSize).map(({ cells }, index) => <tr key={start + index}>
        {cells.map((cell, column) => <td key={columns[column]}>
          {peers && <span className="network-cell-label" aria-hidden="true">{columns[column]}</span>}
          {cell}
        </td>)}
      </tr>)}</tbody>
    </table></div>}
  </div>;
}
