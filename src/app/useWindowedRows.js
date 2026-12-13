import { useImperativeHandle, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { rowOffsets, rowAt, windowSlots } from './window-range.js';

function scrollParent(element) {
  for (let parent = element?.parentElement; parent; parent = parent.parentElement) {
    if (/(auto|scroll)/.test(getComputedStyle(parent).overflowY)) return parent;
  }
  return window;
}

function headingEdge(list) {
  const header = list.closest('table')?.tHead;
  // Single-line tables stick the cells. Multi-line tables stick the entire
  // heading, which can be taller than any one of the metric cells.
  if (header) return Math.max(header.getBoundingClientRect().bottom,
    header.rows[0]?.cells[0]?.getBoundingClientRect().bottom ?? 0);
  return list.closest('.app-shell')?.querySelector('.topbar')?.getBoundingClientRect().bottom ?? 0;
}

function revealControl(list, container, control) {
  const bounds = container === window ? { top: 0, bottom: innerHeight } : container.getBoundingClientRect();
  const top = Math.max(bounds.top, headingEdge(list));
  const actions = list.closest('.app-shell')?.querySelector('.bulk-bar')?.getBoundingClientRect();
  const row = control.closest('[data-virtual-index]')?.getBoundingClientRect();
  const overlapsActions = actions && row && row.right > actions.left && row.left < actions.right;
  const bottom = overlapsActions ? Math.min(bounds.bottom, actions.top) : bounds.bottom;
  // The checkbox may be unobstructed while the same row's rates are under
  // the bulk actions. Reveal the full transfer whenever it fits.
  const rect = row && row.height <= bottom - top ? row : control.getBoundingClientRect();
  const delta = rect.top < top ? rect.top - top : Math.max(0, rect.bottom - bottom);
  if (Math.abs(delta) > .5) container.scrollBy({ top: delta, behavior: 'instant' });
}

export function rowControlSelector(control) {
  if (control.matches('input')) return 'input';
  if (control.matches('.row-menu')) return '.row-menu';
  return '.torrent-open, .mobile-transfer-open';
}

export function useWindowedRows(items, { listRef, scrollRef, restoreFocus, firstResult, enabled = true, estimate = 48, resetKey = '', hasSelection = false }) {
  const active = enabled && items.length > 200;
  const heights = useRef(new Map());
  const rowObserver = useRef(null);
  const scroller = useRef(null);
  const pendingFocus = useRef(null);
  const lastRowFocus = useRef(null);
  const keyboardControl = useRef(null);
  const previousRows = useRef(null);
  const [version, setVersion] = useState(0);
  const [focusedHash, setFocusedHash] = useState(null);
  const [viewport, setViewport] = useState({ top: 0, height: 800, atEnd: false });
  const offsets = useMemo(() => active ? rowOffsets(items, heights.current, estimate) : null, [active, items, version, estimate]);
  const focused = useMemo(() => active && focusedHash ? items.findIndex(item => item.hash === focusedHash) : -1, [active, items, focusedHash]);
  const slots = useMemo(() => {
    if (!enabled) return [];
    if (!active) return items.map((_, index) => ({ type: 'row', index, key: index }));
    const top = viewport.atEnd ? Math.max(0, offsets.at(-1) - viewport.height) : viewport.top;
    return windowSlots(offsets, top, viewport.height, focused);
  }, [enabled, active, items, offsets, viewport, focused]);

  useLayoutEffect(() => {
    heights.current.clear();
    pendingFocus.current = null;
    keyboardControl.current = null;
    previousRows.current = null;
    setFocusedHash(null);
    if (scrollRef?.current) scrollRef.current.scrollTop = 0;
    setViewport(current => ({ ...current, top: 0, atEnd: false }));
    setVersion(value => value + 1);
  }, [resetKey, estimate, scrollRef]);

  useLayoutEffect(() => {
    const container = scrollRef?.current;
    const header = listRef.current?.closest('table')?.tHead;
    if (!enabled || !container || !header) return;
    const update = () => {
      const actions = hasSelection && container.closest('.app-shell')?.querySelector('.bulk-bar');
      const panel = container.getBoundingClientRect();
      const bottom = actions ? Math.min(panel.bottom, actions.getBoundingClientRect().top) : panel.bottom;
      container.toggleAttribute('data-crowded-header', bottom - panel.top - header.getBoundingClientRect().height < 64);
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(header);
    observer.observe(container);
    return () => {
      observer.disconnect();
      container.removeAttribute('data-crowded-header');
    };
  }, [enabled, listRef, scrollRef, hasSelection]);

  useLayoutEffect(() => {
    const list = listRef.current;
    if (!active || !list) return;
    const container = scrollRef?.current || scrollParent(list);
    scroller.current = container;
    const scrollElement = container === window ? document.scrollingElement : container;
    let frame = 0;
    const measure = () => {
      frame = 0;
      const rect = list.getBoundingClientRect();
      const containerRect = container === window ? { top: 0, bottom: innerHeight } : container.getBoundingClientRect();
      const start = Math.max(rect.top, containerRect.top, headingEdge(list));
      const top = Math.max(0, start - rect.top);
      const height = Math.max(1, containerRect.bottom - start);
      const atEnd = scrollElement.scrollTop > 0 && rect.bottom <= containerRect.bottom + 2;
      setViewport(current =>
        current.atEnd === atEnd && Math.abs(current.top - top) < .5 && Math.abs(current.height - height) < .5
          ? current : { top, height, atEnd });
    };
    const schedule = () => { if (!frame) frame = requestAnimationFrame(measure); };
    const manualScroll = () => { keyboardControl.current = null; };
    container.addEventListener('wheel', manualScroll, { passive: true });
    container.addEventListener('pointerdown', manualScroll, true);
    container.addEventListener('scroll', schedule, { passive: true });
    window.addEventListener('resize', schedule);
    const resize = new ResizeObserver(schedule);
    resize.observe(list);
    const header = list.closest('table')?.tHead;
    if (header) resize.observe(header);
    resize.observe(container === window ? document.documentElement : container);
    measure();
    return () => {
      scroller.current = null;
      cancelAnimationFrame(frame);
      resize.disconnect();
      container.removeEventListener('wheel', manualScroll);
      container.removeEventListener('pointerdown', manualScroll, true);
      container.removeEventListener('scroll', schedule);
      window.removeEventListener('resize', schedule);
    };
  }, [active, listRef, scrollRef, resetKey]);

  useLayoutEffect(() => {
    // When rows above the viewport rewrap, their new measured heights move
    // every following row. Compensate without overriding deliberate jumps.
    const previous = previousRows.current;
    const container = scrollRef?.current;
    previousRows.current = active && container ? { offsets, items, version } : null;
    if (!active || !container || !previous || previous.version === version ||
        viewport.atEnd || !container.scrollTop || pendingFocus.current ||
        keyboardControl.current === document.activeElement) return;
    const index = rowAt(previous.offsets, viewport.top);
    if (previous.items[index]?.hash !== items[index]?.hash) return;
    const delta = offsets[index] - previous.offsets[index];
    if (Math.abs(delta) > .5) container.scrollTop += delta;
  }, [active, offsets, items, version, scrollRef, viewport]);

  // Polling changes the snapshots even when all visible elements stay put.
  // Reconnecting the observer would request a fresh measurement of every row.
  useLayoutEffect(() => {
    if (!active) {
      heights.current.clear();
      return;
    }
    let frame = 0;
    const observer = new ResizeObserver(entries => {
      let changed = false;
      for (const entry of entries) {
        const hash = entry.target.dataset.virtualHash;
        const height = entry.borderBoxSize?.[0]?.blockSize ?? entry.target.getBoundingClientRect().height;
        if (hash && height > 0 && Math.abs((heights.current.get(hash) || 0) - height) > .5) {
          heights.current.set(hash, height);
          changed = true;
        }
      }
      if (changed && !frame) frame = requestAnimationFrame(() => {
        frame = 0;
        setVersion(value => value + 1);
      });
    });
    rowObserver.current = { observer, mounted: new Set() };
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      rowObserver.current = null;
    };
  }, [active, resetKey, estimate]);
  useLayoutEffect(() => {
    const state = rowObserver.current;
    if (!state || !listRef.current) return;
    const next = new Set(listRef.current.querySelectorAll('[data-virtual-index]'));
    for (const row of state.mounted) if (!next.has(row)) state.observer.unobserve(row);
    for (const row of next) if (!state.mounted.has(row)) state.observer.observe(row, { box: 'border-box' });
    state.mounted = next;
  }, [active, slots, listRef, resetKey, estimate]);
  useLayoutEffect(() => {
    // Bound stale measurements on long-running queues without scanning
    // thousands of hashes on every poll or keystroke.
    if (heights.current.size <= 2 * items.length) return;
    const current = new Set(items.map(item => item.hash));
    for (const hash of heights.current.keys()) if (!current.has(hash)) heights.current.delete(hash);
  }, [items]);

  useLayoutEffect(() => {
    const container = scrollRef?.current;
    if (!enabled || !hasSelection || !container) return;
    const actions = container.closest('.app-shell')?.querySelector('.bulk-bar');
    if (!actions) return;
    // Only the portion of the floating toolbar that covers the list needs a
    // scroll gutter. It sits entirely below the list in some layouts.
    const update = () => {
      const bottom = Math.min(innerHeight, container.getBoundingClientRect().bottom);
      const gap = Math.max(0, Math.ceil(bottom - actions.getBoundingClientRect().top));
      container.style.setProperty('--selection-gutter', gap + 'px');
    };
    update();
    const current = document.activeElement;
    if (listRef.current?.contains(current)) revealControl(listRef.current, container, current);
    const observer = new ResizeObserver(update);
    observer.observe(actions);
    observer.observe(container);
    window.addEventListener('resize', update);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', update);
      container.style.removeProperty('--selection-gutter');
    };
  }, [enabled, hasSelection, scrollRef, listRef]);

  const focusInRow = (list, row, selector) => {
    const control = selector ? row.querySelector(selector) : row;
    if (!control) return;
    keyboardControl.current = control;
    control.focus({ preventScroll: true });
    revealControl(list, scrollRef?.current || scroller.current || scrollParent(list), control);
  };
  useLayoutEffect(() => {
    const list = listRef.current;
    if (!pendingFocus.current || !list) return;
    const { hash, selector } = pendingFocus.current;
    const row = list.querySelector(`[data-virtual-hash="${CSS.escape(hash)}"]`);
    if (row) {
      focusInRow(list, row, selector);
      pendingFocus.current = null;
    }
  });
  useLayoutEffect(() => {
    // Replacing estimated spacers with measured rows can move a focused
    // control after the jump. Keep it in view until the user scrolls manually.
    const control = keyboardControl.current;
    if (active && control && control === document.activeElement && listRef.current?.contains(control))
      revealControl(listRef.current, scroller.current || scrollParent(listRef.current), control);
  }, [active, slots, version, listRef]);

  const focusRow = (index, selector = '', waitForSelection = false) => {
    if (!items.length) return;
    const list = listRef.current;
    if (!list) return;
    const row = list.querySelector(`[data-virtual-index="${index}"]`);
    if (row && !waitForSelection) {
      pendingFocus.current = null;
      focusInRow(list, row, selector);
      return;
    }
    // Mount the destination and any new bulk toolbar before measuring either.
    pendingFocus.current = { hash: items[index].hash, selector };
    setFocusedHash(items[index].hash);
  };
  useImperativeHandle(enabled ? firstResult : null, () => () => {
    if (!items.length || !listRef.current) return false;
    focusRow(0, '.torrent-open, .mobile-transfer-open');
    return true;
  });

  const handleFocus = event => {
    const control = event.target;
    const row = control.closest('[data-virtual-hash]');
    if (!row) return;
    const selector = rowControlSelector(control);
    lastRowFocus.current = { control, row, selector, region: row.closest('.table-shell, .mobile-transfers') };
    if (active) setFocusedHash(row.dataset.virtualHash);
  };
  const handleBlur = event => {
    const entry = lastRowFocus.current;
    if (!entry) return;
    if (event.relatedTarget) {
      lastRowFocus.current = null;
      if (active && !event.currentTarget.contains(event.relatedTarget)) setFocusedHash(null);
    } else {
      // Removing a focused control can also dispatch a blur without a target.
      queueMicrotask(() => {
        if (lastRowFocus.current === entry && entry.control.isConnected && document.activeElement !== entry.control) {
          lastRowFocus.current = null;
          if (active) setFocusedHash(null);
        }
      });
    }
  };
  useLayoutEffect(() => {
    const requested = restoreFocus?.current;
    if (!enabled || !requested) return;
    restoreFocus.current = null;
    if (document.activeElement !== document.body) return;
    if (!items.length) {
      document.querySelector('.library-empty button')?.focus();
      return;
    }
    const index = requested.hash ? items.findIndex(item => item.hash === requested.hash)
      : Math.min(requested.index, items.length - 1);
    if (index >= 0) focusRow(index, requested.selector);
  });
  useLayoutEffect(() => {
    // A remote removal or state change can take the focused transfer out of
    // the live results. Keep the same control at the closest logical position.
    const entry = lastRowFocus.current;
    if (!entry || entry.control.isConnected || pendingFocus.current) return;
    lastRowFocus.current = null;
    if (!enabled || document.activeElement !== document.body || !entry.region?.isConnected) return;
    if (!items.length) {
      entry.region.querySelector('.library-empty button')?.focus();
      return;
    }
    const oldIndex = Number(entry.row.dataset.virtualIndex);
    const sameRow = items.findIndex(item => item.hash === entry.row.dataset.virtualHash);
    focusRow(sameRow >= 0 ? sameRow : Math.min(oldIndex, items.length - 1), entry.selector);
  });

  const navigate = (event, index, selector, extendRange) => {
    if (!enabled || event.altKey || event.metaKey || event.ctrlKey) return;
    let page = 1;
    if (event.key === 'PageDown' || event.key === 'PageUp') {
      if (active) page = Math.max(1, rowAt(offsets, viewport.top + viewport.height) - rowAt(offsets, viewport.top));
      else {
        const container = scrollRef?.current || scrollParent(listRef.current);
        const bounds = container === window ? { top:0, bottom:innerHeight } : container.getBoundingClientRect();
        const height = bounds.bottom - Math.max(bounds.top, headingEdge(listRef.current));
        const rowHeight = event.target.closest('[data-virtual-index]')?.getBoundingClientRect().height || estimate;
        page = Math.max(1, Math.floor(height / rowHeight));
      }
    }
    const targets = { ArrowDown: index + 1, ArrowUp: index - 1, Home: 0, End: items.length - 1, PageDown: index + page, PageUp: index - page };
    if (!Object.hasOwn(targets, event.key)) return;
    event.preventDefault();
    event.stopPropagation();
    const target = Math.max(0, Math.min(items.length - 1, targets[event.key]));
    if (event.shiftKey) extendRange(index, target);
    focusRow(target, selector, event.shiftKey);
  };

  const tabAcrossBoundary = (event, index, lastSelector, firstSelector = '') => {
    if (!active || event.key !== 'Tab') return;
    const row = event.currentTarget;
    const target = event.shiftKey ? index - 1 : index + 1;
    const atBoundary = event.shiftKey ? event.target === (firstSelector ? row.querySelector(firstSelector) : row) : event.target === row.querySelector(lastSelector);
    if (!atBoundary || target < 0 || target >= items.length || slots.some(slot => slot.type === 'row' && slot.index === target)) return;
    event.preventDefault();
    focusRow(target, event.shiftKey ? lastSelector : firstSelector);
  };

  const handleRowKey = (event, index, openSelector, extendRange) => {
    if (event.key === 'Tab') {
      tabAcrossBoundary(event, index, 'button.row-menu', 'input');
      return;
    }
    const control = event.target.closest('button,input');
    if (!control) return;
    const selector = control.matches('input') ? 'input' : control.matches('.row-menu') ? '.row-menu' : openSelector;
    navigate(event, index, selector, extendRange);
  };
  return { slots, handleRowKey, handleFocus, handleBlur };
}
