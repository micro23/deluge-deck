import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowDown, ArrowUp, Search } from 'lucide-react';
import { rpc } from './api.js';
import { createPoller } from '../../server/polling.mjs';
import { networkRows, networkView } from './network-rows.js';

const pageSize = 50;
const peerColumns = ['Address', 'Client', 'Country', 'Progress', 'Download', 'Upload'];
const trackerColumns = ['Tracker', 'Tier'];

function NetworkPages({ label, page, pages, onChange }) {
  const picker = useRef(null);
  const move = (event, next) => {
    // The arrow just used becomes disabled at either end. Keep keyboard
    // focus in the pager rather than dropping it onto the document.
    if (event.detail === 0 && (next === 0 || next === pages - 1)) picker.current.focus({ preventScroll:true });
    onChange(next);
  };
  return <nav className="file-pagination network-pages" aria-label={`${label} pages`}>
    <button className="secondary-button small" disabled={page === 0} onClick={event => move(event, page - 1)}>Previous</button>
    <select ref={picker} aria-label={`${label} page`} value={page} onChange={event => onChange(Number(event.target.value))}>
      {Array.from({ length:pages }, (_, index) =>
        <option key={index} value={index}>{index + 1} of {pages}</option>)}
    </select>
    <button className="secondary-button small" disabled={page === pages - 1} onClick={event => move(event, page + 1)}>Next</button>
    <span className="deck-visually-hidden" role="status">Page {page + 1} of {pages}</span>
  </nav>;
}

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
  const keyboardRetry = useRef(null);
  const search = useRef(null);

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    const refresh = async () => {
      try {
        const result = await rpc('web.get_torrent_status', [hash, [kind]], { signal });
        if (signal.aborted) return;
        if (!Array.isArray(result?.[kind])) throw new Error(`Deluge did not return ${kind}.`);
        // A successful retry removes its button. Keep keyboard users in this
        // panel unless they have moved to another control during the request.
        if (document.activeElement !== keyboardRetry.current) keyboardRetry.current = null;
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

  useEffect(() => {
    if (keyboardRetry.current && document.activeElement === document.body) search.current?.focus({ preventScroll:true });
    keyboardRetry.current = null;
  }, [rows]);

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
        <input ref={search} type="search" value={query} aria-label={`Search ${kind}`}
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
      <button className="secondary-button small" onClick={event => {
        keyboardRetry.current = event.detail === 0 ? event.currentTarget : null;
        poll.current?.wake();
      }}>Retry {kind}</button>
    </div>}
    <div className="network-results">
      <span role="status">{rows === null ? (error ? '' : `Loading ${kind}…`)
        : !rows.length ? `No ${kind} reported by Deluge.`
        : !filtered.length ? `No matching ${kind}.`
        : query.trim() || activeOnly ? `${filtered.length} of ${count(rows.length)}` : count(rows.length)}</span>
      {pageCount > 1 && <NetworkPages label={peers ? 'Peer' : 'Tracker'} page={currentPage} pages={pageCount} onChange={setPage} />}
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
