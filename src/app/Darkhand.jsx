import React, { memo, useEffect, useId, useMemo, useRef, useState } from 'react';
import { ArrowDown, ArrowUp, Activity, Network, HardDrive, Wifi } from 'lucide-react';
import { recordedSpeedSamples, speedHistorySegments, speedSampleAt, speedSampleIndex } from './browser-speed-history.js';
import { rpc } from './api.js';
import { createPoller } from '../../server/polling.mjs';
import { storage } from './storage.js';
import { formatBytes } from '../../server/hosted-contracts.mjs';
const reportedNumber = n => (typeof n === 'number' || typeof n === 'string' && n.trim()) && Number.isFinite(Number(n));
const rate = n => reportedNumber(n) && Number(n) >= 0 ? `${formatBytes(n)}/s` : '—';
const limit = n => !reportedNumber(n) ? 'Limit unavailable' : Number(n) >= 0 ? `${n} KiB/s limit` : 'No limit';

export function DarkhandSwitches({ layout, setLayout, restoreDashboard }) {
  const groups = [['stats', 'Stats', ['above', 'below']], ['details', 'Details', ['right', 'bottom']]];
  return <div className="dh-switches">{groups.map(([key, label, values]) =>
    key === 'stats' && restoreDashboard
      ? <div key={key}><div>
          <button type="button" onClick={event => {
            restoreDashboard();
            if (event.detail === 0) document.querySelector('.search-wrap input')?.focus({ preventScroll:true });
          }} title="Restore dashboard" aria-label="Show stats and restore dashboard">Show stats</button>
        </div></div>
      : <div key={key} role="group" aria-label={`${label} placement`}>
          <span>{label}</span>
          <div>{values.map(value =>
            <button key={value} aria-pressed={layout[key] === value} onClick={() => setLayout(current => ({ ...current, [key]: value }))}>
              {value[0].toUpperCase() + value.slice(1)}
            </button>)}
          </div>
        </div>
  )}</div>;
}

const chartTime = new Intl.DateTimeFormat(undefined, { hour: '2-digit', minute: '2-digit' });
const chartTimeWithSeconds = new Intl.DateTimeFormat(undefined, { hour: '2-digit', minute: '2-digit', second: '2-digit' });
const chartZonedTime = new Intl.DateTimeFormat(undefined, { hour: '2-digit', minute: '2-digit', timeZoneName: 'short' });
const chartDateTime = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
const chartDate = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric' });

const sampleTime = new Intl.DateTimeFormat(undefined, {
  month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit',
});

// Pointer movement only updates the readout and the cursor. Leave the SVG
// paths alone until the next batch of observations arrives.
const SpeedLines = memo(function SpeedLines({ history, start, clock, minutes, max }) {
  const id = useId().replaceAll(':', '');
  const { rows, peakDown, peakUp } = history;
  const segments = history.segments.map(segment => segment.map(([time, down, up]) => [
    ((time - start) / (clock - start) * 700).toFixed(2),
    (110 - down / max * 100).toFixed(2), (110 - up / max * 100).toFixed(2),
  ]));
  const paths = [1, 2].map(column => segments.map(points =>
    points.map(([x, down, up], i) => `${i ? 'L' : 'M'}${x},${column === 1 ? down : up}`).join(' ')));
  const area = segments.map((points, i) =>
    `${paths[0][i]}L${points.at(-1)[0]},110L${points[0][0]},110Z`).join(' ');
  const isolated = segments.filter(points => points.length === 1).map(points => points[0]);
  return <svg viewBox="0 0 700 125" preserveAspectRatio="none" role="img"
    aria-label={`${minutes} minutes of download and upload speeds. ${rows.length
      ? `Highest plotted download ${rate(peakDown)}, upload ${rate(peakUp)}. Gaps indicate missing samples.`
      : 'No samples in this range.'}`}>
    <defs><linearGradient id={`${id}-fill`} x1="0" y1="0" x2="0" y2="1">
      <stop stopColor="#3ecf8e" stopOpacity=".15" /><stop offset="1" stopColor="#3ecf8e" stopOpacity="0" />
    </linearGradient></defs>
    {[10, 60, 110].map(y => <path key={y} d={`M0 ${y}H700`} stroke="var(--line-strong)" strokeDasharray="2 5" />)}
    <path d={area} fill={`url(#${id}-fill)`} />
    {['#3ecf8e', '#5b9dff'].map((color, i) => <g key={color}>
      <path d={paths[i].join(' ')} fill="none" stroke={color} strokeWidth="1.8"
        strokeDasharray={i ? '6 3' : undefined} vectorEffect="non-scaling-stroke" />
      {isolated.map(([x, down, up], index) => <circle key={index} cx={x} cy={i ? up : down}
        r="2" fill={color} stroke={color} strokeWidth="2.5" vectorEffect="non-scaling-stroke" />)}
    </g>)}
  </svg>;
});

const SpeedPlot = memo(function SpeedPlot({ samples, minutes, clock, interval, download, upload }) {
  const start = clock - minutes * 60000;
  const history = useMemo(() => speedHistorySegments(samples, start, clock, interval), [samples, start, clock, interval]);
  const { rows, peakDown, peakUp } = history;
  const max = Math.max(1, peakDown, peakUp) * 1.2;
  const [cursor, setCursor] = useState(null);
  // Store time instead of a row index so a live refresh never silently
  // replaces a selected reading with a different one.
  const index = cursor ? speedSampleIndex(rows, cursor.time) : rows.length - 1;
  const row = rows[index];
  const active = cursor && rows.length > 0 && cursor.time >= start && cursor.time <= clock &&
    (cursor.gap ? row?.[0] !== cursor.time : row?.[0] === cursor.time);
  const reading = active ? (cursor.gap ? null : row) : rows.at(-1);
  const time = active ? cursor.time : reading?.[0];
  const inspect = event => {
    const { left, width } = event.currentTarget.getBoundingClientRect();
    if (!width) return;
    const unit = (clock - start) / width;
    const target = Math.round(start + Math.max(0, Math.min(width, event.clientX - left)) * unit);
    const hit = speedSampleAt(rows, target, interval, unit * (event.pointerType === 'touch' ? 9 : 4));
    const kind = event.pointerType;
    const selectedTime = hit?.[0] ?? target;
    if (kind === 'touch' && event.type === 'pointerdown' && cursor?.kind === kind &&
        Math.abs(cursor.time - selectedTime) < unit * 4) {
      setCursor(null);
    } else if (cursor?.time !== selectedTime || cursor.kind !== kind || cursor.gap !== !hit) {
      setCursor({ time: selectedTime, gap: !hit, kind });
    }
  };
  const onKeyDown = event => {
    if (event.altKey || event.metaKey || event.ctrlKey) return;
    const position = active ? index : rows.length - 1;
    const next = position + (active && cursor.gap ? 0 : 1);
    const targets = {
      Home: 0, End: rows.length - 1, ArrowLeft: position - 1, ArrowDown: position - 1,
      ArrowRight: next, ArrowUp: next, PageUp: position + 10, PageDown: position - 10,
    };
    if (event.key !== 'Escape' && !Object.hasOwn(targets, event.key)) return;
    event.preventDefault();
    event.stopPropagation();
    if (event.key === 'Escape') return setCursor(null);
    const target = Math.max(0, Math.min(rows.length - 1, targets[event.key]));
    setCursor({ time: rows[target][0], kind: 'keyboard' });
  };
  const clockChanges = new Date(start).getTimezoneOffset() !== new Date(clock).getTimezoneOffset();
  const axis = minutes > 2880 ? chartDate : minutes >= 1440 ? chartDateTime
    : minutes === 1 ? chartTimeWithSeconds : clockChanges ? chartZonedTime : chartTime;
  return <>
    <div className="dh-chart-legend">
      <span>Download <b>{rate(active ? reading?.[1] : download)}</b></span>
      <span>Upload <b>{rate(active ? reading?.[2] : upload)}</b></span>
    </div>
    <div className="dh-plot">
      <div className="dh-scale"><span>{rate(max)}</span>
        {active ? <strong>{sampleTime.format(time)}</strong> : rows.length > 0 && <span>Tap or use ← →</span>}
      </div>
      <div className="dh-traces">
        <SpeedLines history={history} start={start} clock={clock} minutes={minutes} max={max} />
        {!rows.length ? <div className="dh-no-sample">No speed samples in this range</div> :
          <div className="dh-inspector" role="slider" tabIndex={0} aria-label="Inspect transfer speed history"
            aria-valuemin={start} aria-valuemax={clock} aria-valuenow={time}
            aria-valuetext={`${sampleTime.format(time)}. ${reading ? `Download ${rate(reading[1])}, upload ${rate(reading[2])}` : 'No sample'}`}
            onFocus={() => setCursor(previous => previous ?? { time: rows.at(-1)[0], kind: 'keyboard' })}
            onBlur={() => setCursor(null)} onKeyDown={onKeyDown}
            onPointerDown={event => {
              event.currentTarget.focus({ preventScroll: true });
              event.currentTarget.setPointerCapture(event.pointerId);
              inspect(event);
            }}
            onPointerMove={inspect} onPointerCancel={() => setCursor(null)}
            onPointerLeave={() => setCursor(previous => ['mouse', 'pen'].includes(previous?.kind) ? null : previous)}>
            {active && <div className="dh-cursor" style={{ left: `${100 * (time - start) / (clock - start)}%` }}>
              {reading && [1, 2].map(i => <i key={i} style={{ top: `${(110 - reading[i] / max * 100) / 1.25}%` }} />)}
            </div>}
            {active && !reading && <div className="dh-no-sample">No sample</div>}
          </div>}
      </div>
      <div className="dh-axis">{[start, start + minutes * 30000, clock].map(t =>
        <span key={t}>{axis.format(t)}</span>)}</div>
    </div>
  </>;
});

export function DarkhandOverview({ stats, counts, browserSamples, onPreferences, fresh, sourceKey, daemonConnected }) {
  const [minutes, setMinutes] = useState(() => {
    const n = Number(storage.getItem('deck-darkhand-chart-minutes'));
    return Number.isInteger(n) && n >= 1 && n <= 129600 ? n : 5;
  });
  const [recording, setRecording] = useState(null);
  const [historySource, setHistorySource] = useState('browser');
  useEffect(() => { storage.setItem('deck-darkhand-chart-minutes', minutes); }, [minutes]);
  useEffect(() => {
    setHistorySource('browser');
    setRecording(null);
    if (!daemonConnected) return undefined;
    const controller = new AbortController();
    const regularDelay = minutes > 60 ? 60000 : 5000;
    let retryDelay = regularDelay;
    let received = false;
    const read = async () => {
      try {
        const result = await rpc('delugedeck.get_speed_history', [minutes * 60000, 600], { signal: controller.signal });
        if (!result || !Array.isArray(result.samples) || !Number.isFinite(result.now) || result.now < 0 ||
            !Number.isFinite(new Date(result.now).getTime()) || !Number.isFinite(result.interval) || result.interval <= 0)
          throw new Error('History unavailable');
        if (controller.signal.aborted) return;
        const samples = recordedSpeedSamples(result.samples, result.now);
        setRecording({ samples, interval: Math.max(2000, result.interval), clock: result.now });
        received = true;
        retryDelay = regularDelay;
        setHistorySource('daemon');
      } catch (error) {
        if (controller.signal.aborted) return;
        // Deluge Web reports "Unknown method" when the optional core plugin
        // is disabled. A range change or a returning tab can recheck sooner.
        if (error.message === 'Unknown method') {
          received = false;
          retryDelay = 300000;
          setRecording(null);
          setHistorySource('browser');
          return;
        }
        retryDelay = Math.min(60000, retryDelay * 2);
        // Keep the graph and its timestamp for this daemon and range during
        // a transient read failure. A later successful poll replaces both.
        if (received) setHistorySource('stale');
      }
    };
    const poller = createPoller({ refresh: read, visible: () => !document.hidden, delay: () => retryDelay });
    const wake = () => { void poller.wake(); };
    wake();
    document.addEventListener('visibilitychange', wake);
    return () => { controller.abort(); poller.stop(); document.removeEventListener('visibilitychange', wake); };
  }, [minutes, sourceKey, daemonConnected]);
  const samples = recording?.samples ?? browserSamples;
  const clock = recording?.clock ?? browserSamples.at(-1)?.[0] ?? Date.now();
  const interval = recording?.interval ?? 15000;
  const historyNote = historySource === 'stale' ? 'Daemon history · update interrupted, retrying'
    : historySource === 'daemon' ? 'Daemon history · recorded while your browser is closed'
    : 'Browser history · recorded in this tab' + (minutes > 60 ? ' · showing latest hour only' : '');
  const fields = [
    [ArrowDown, 'Download', rate(stats.download_rate), limit(stats.max_download), 'down'],
    [ArrowUp, 'Upload', rate(stats.upload_rate), limit(stats.max_upload), 'up'],
    [Activity, 'Active torrents', counts.active, `${counts.downloading} ↓ · ${counts.seeding} ↑`, 'up'],
    [Network, 'Connections', stats.num_connections ?? '—', `of ${Number(stats.max_num_connections) < 0 ? 'unlimited' : stats.max_num_connections ?? '—'} max`, 'purple'],
    [Wifi, 'DHT nodes', stats.dht_nodes ?? '—', stats.has_incoming_connections ? 'Incoming connections OK' : 'No incoming connections', 'neutral'],
    [HardDrive, 'Free space', stats.free_space == null ? 'Checking…' : stats.free_space < 0 ? 'Folder not found' : formatBytes(stats.free_space), stats.free_space < 0 ? <button aria-haspopup="dialog" onClick={onPreferences}>Open Preferences</button> : 'Download folder', 'amber'],
  ];
  return <div className="dh-overview"><section className="dh-stats" aria-label="Live session statistics">{fields.map(([Icon, label, value, caption, tone]) => <div className={`dh-stat ${tone}`} key={label}><i><Icon size={22} /></i><div><span>{label}</span><strong>{value}</strong><small>{caption}</small></div></div>)}</section>
    <section className="dh-chart" aria-label="Transfer speed history">
      <header>
        <strong>Transfer speed</strong>
        <label><select aria-label="Speed chart range" value={minutes} onChange={e => setMinutes(Number(e.target.value))}>
          {[[5, 'Last 5 minutes'], [60, 'Last hour'], [720, 'Last 12 hours'], [1440, 'Last day'], [43200, 'Last 30 days'], [129600, 'Last 90 days']].map(([n, label]) =>
            <option value={n} key={n}>{label}</option>)}
          {![5, 60, 720, 1440, 43200, 129600].includes(minutes) && <option value={minutes}>Last {minutes} minutes</option>}
        </select></label>
        <details key={minutes} onKeyDown={event => {
          if (event.key !== 'Escape' || !event.currentTarget.open) return;
          event.preventDefault();
          event.stopPropagation();
          event.currentTarget.open = false;
          event.currentTarget.querySelector('summary').focus();
        }}>
          <summary>Custom</summary>
          <form onSubmit={event => {
            event.preventDefault();
            const value = Number(new FormData(event.currentTarget).get('minutes'));
            if (Number.isInteger(value) && value >= 1 && value <= 129600) {
              setMinutes(value);
              event.currentTarget.closest('details').open = false;
            }
          }}>
            <label>Minutes (up to 90 days)<input name="minutes" type="number" min="1" max="129600" step="1" defaultValue={minutes} required /></label>
            <button>Apply</button>
          </form>
        </details>
      </header>
      <SpeedPlot key={`${sourceKey}-${minutes}-${Boolean(recording)}`} samples={samples}
        minutes={recording ? minutes : Math.min(60, minutes)} clock={clock} interval={interval}
        download={stats.download_rate} upload={stats.upload_rate} />
      <small className="dh-history-note">{historyNote}{!fresh && ' · connection interrupted'}</small>
    </section></div>;
}

export function DarkhandDetails({ layout, setLayout, torrentHash, children }) {
  const panel = useRef(null);
  const drag = useRef(null);
  const [autoFit, setAutoFit] = useState(true);
  useEffect(() => {
    if (!torrentHash) return;
    setAutoFit(true);
    setLayout(current => ({ ...current, collapsed: false }));
  }, [torrentHash, setLayout]);
  useEffect(() => { if (!layout.collapsed) setAutoFit(true); }, [layout.collapsed]);
  const [sideBySide, setSideBySide] = useState(() => window.matchMedia('(min-width:1101px)').matches);
  useEffect(() => {
    const media = window.matchMedia('(min-width:1101px)');
    const update = () => setSideBySide(media.matches);
    media.addEventListener('change', update);
    return () => media.removeEventListener('change', update);
  }, []);
  const [panelSize, setPanelSize] = useState(0);
  const vertical = layout.details === 'bottom' || !sideBySide;
  useEffect(() => {
    const measure = () => {
      const rect = panel.current?.getBoundingClientRect();
      if (rect) setPanelSize(Math.round(vertical ? rect.height : rect.width));
    };
    const observer = new ResizeObserver(measure);
    observer.observe(panel.current);
    measure();
    return () => observer.disconnect();
  }, [vertical]);
  useEffect(() => {
    if (!torrentHash || layout.collapsed || !vertical || !autoFit) return;
    let frame;
    const reveal = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => panel.current?.scrollIntoView({ block: 'nearest' }));
    };
    // Fonts and fetched tab contents can change the initial fitted height.
    const observer = new ResizeObserver(reveal);
    observer.observe(panel.current.querySelector('.dh-details-scroll'));
    reveal();
    return () => { observer.disconnect(); cancelAnimationFrame(frame); };
  }, [torrentHash, layout.collapsed, vertical, autoFit]);
  const resize = value => {
    if (vertical) setAutoFit(false);
    setLayout(current => ({ ...current, [vertical ? 'height' : 'width']: Math.max(vertical ? 140 : 320, Math.min(vertical ? 600 : 720, Math.round(value))) }));
  };
  return <section ref={panel} className={`dh-details-card ${layout.collapsed ? 'dh-collapsed' : ''} ${vertical && autoFit ? 'dh-auto-fit' : ''}`} aria-label="Torrent details panel">
    {!layout.collapsed && <div className="dh-details-resize" role="separator" aria-label="Resize torrent details" aria-orientation={vertical ? 'horizontal' : 'vertical'} aria-valuemin={vertical ? 140 : 320} aria-valuemax={vertical ? Math.max(600, panelSize) : 720} aria-valuenow={panelSize || (vertical ? layout.height || 250 : layout.width || 400)} tabIndex="0"
      onPointerDown={e => { if (e.button !== 0) return; e.preventDefault(); e.currentTarget.setPointerCapture(e.pointerId); const r = panel.current.getBoundingClientRect(); drag.current = { x: e.clientX, y: e.clientY, size: vertical ? r.height : r.width }; }}
      onPointerMove={e => { if (drag.current) resize(drag.current.size - (vertical ? e.clientY - drag.current.y : e.clientX - drag.current.x)); }}
      onPointerUp={() => { drag.current = null; }} onPointerCancel={() => { drag.current = null; }}
      onKeyDown={e => { if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.key)) { e.preventDefault(); const r = panel.current.getBoundingClientRect(); resize((vertical ? r.height : r.width) + (['ArrowUp', 'ArrowLeft'].includes(e.key) ? 20 : -20)); } }} />}
    <button className="dh-details-toggle" aria-expanded={!layout.collapsed} onClick={() => { setAutoFit(true); setLayout(current => ({ ...current, collapsed: !current.collapsed })); }}>{layout.collapsed ? 'Open torrent details' : 'Collapse torrent details'}</button>
    {!layout.collapsed && <div className="dh-details-scroll">{children || <p className="dh-details-empty">Select a torrent to see its details and files.</p>}</div>}
  </section>;
}
