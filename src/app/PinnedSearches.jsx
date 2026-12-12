import React, { useEffect, useMemo, useState } from 'react';
import { Pin, PinOff } from 'lucide-react';
import { storage } from './storage.js';
import { filterTorrents } from './torrent-model.js';

const key = 'deck-pinned-searches';

function readPins() {
  try {
    const values = JSON.parse(storage.getItem(key));
    if (Array.isArray(values)) return [...new Set(values.filter(value => typeof value === 'string' && value.trim()))];
  } catch { /* Discard malformed browser data. */ }
  return [];
}

export function usePinnedSearches(librarySearch, query) {
  const [pins, setPins] = useState(readPins);
  const [notice, setNotice] = useState('');
  useEffect(() => {
    const sync = event => {
      if (event.key !== key && event.key !== null) return;
      setPins(readPins());
      setNotice('');
    };
    window.addEventListener('storage', sync);
    return () => window.removeEventListener('storage', sync);
  }, []);

  const current = librarySearch.trim();
  const words = query.toLowerCase().split(/\s+/);
  const matching = value => words.every(word => ('pinned searches ' + value.toLowerCase()).includes(word));
  const visible = pins.filter(matching);
  const canPin = Boolean(current && !pins.includes(current) && words.every(word => 'pin current search pinned searches'.includes(word)));
  const change = (value, add) => {
    // Merge with the latest browser list in case another tab changed it.
    const rest = readPins().filter(pin => pin !== value);
    const next = add ? [value, ...rest] : rest;
    const saved = next.length ? storage.setItem(key, JSON.stringify(next)) : storage.removeItem(key);
    setPins(next);
    setNotice(saved ? (add ? 'Search pinned.' : 'Search unpinned.') : add
      ? 'Browser storage is unavailable. This pin lasts only in this tab.'
      : 'This pin was hidden in this tab. It may return when you reload.');
  };
  return {current, visible, canPin, notice, change};
}

function PinnedQuery({ query, torrents, open, remove }) {
  const count = useMemo(() => filterTorrents(torrents, 'all', query).length, [torrents, query]);
  return <div className="pin-row">
    <button type="button" onClick={open} title={query} aria-label={`Apply pinned search ${query}, ${count} ${count === 1 ? 'match' : 'matches'}`}>
      <Pin size={15} aria-hidden="true" />
      <span dir="auto">{query}</span><strong>{count}</strong>
    </button>
    <button type="button" onClick={remove} aria-label={`Unpin ${query}`} title="Unpin search">
      <PinOff size={16} aria-hidden="true" />
    </button>
  </div>;
}

export function PinnedSearches({ model, torrents, apply, paletteRef }) {
  const {current, visible, canPin, notice, change} = model;
  if (!visible.length && !canPin && !notice) return null;
  const update = (value, add) => {
    change(value, add);
    // Return to a nearby pin without opening a soft keyboard after a tap.
    const index = add ? 0 : visible.indexOf(value);
    requestAnimationFrame(() => {
      const group = paletteRef.current?.querySelector('.command-pins');
      if (!group || document.activeElement !== document.body) return;
      const buttons = group.querySelectorAll('.pin-row > button:first-child');
      const next = buttons[Math.min(index, buttons.length - 1)] || group.querySelector('.pin-search') || group;
      next.focus({preventScroll:true});
      next.scrollIntoView({block:'nearest'});
    });
  };
  return <section className="command-pins" tabIndex={-1} aria-label="Pinned searches">
    <div className="command-section-title">Pinned searches</div>
    {visible.map(query => <PinnedQuery key={query} query={query} torrents={torrents}
      open={() => apply(query)} remove={() => update(query, false)} />)}
    {canPin && <button type="button" className="pin-search" onClick={() => update(current, true)}>
      <Pin size={16} aria-hidden="true" />
      <span>Pin current search in this browser<small dir="auto" title={current}>{current}</small></span>
    </button>}
    {notice && <div className="pin-notice" role="status">{notice}</div>}
  </section>;
}
