import { LibrarySort } from './app/LibrarySort.jsx';
import { PinnedSearches, usePinnedSearches } from './app/PinnedSearches.jsx';
import { useColumnResize } from './app/useColumnResize.js';
import { transferBands, transferLayout } from './app/fit-column-widths.js';
import React, { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal, flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import {
  Activity,
  AlertTriangle,
  ArrowDown,
  ArrowDownToLine,
  ArrowUp,
  ArrowUpFromLine,
  Check,
  ChevronRight,
  CirclePause,
  Clock3,
  Copy,
  Download,
  Eye,
  EyeOff,
  FileArchive,
  FolderOpen,
  Gauge,
  HardDrive,
  HardDriveDownload,
  Info,
  Keyboard,
  LayoutDashboard,
  ListFilter,
  LogOut,
  Magnet,
  Menu,
  MoreHorizontal,
  Network,
  Palette,
  PanelTopClose,
  PanelTopOpen,
  Pause,
  Pencil,
  Play,
  Plus,
  RefreshCw,
  RotateCcw,
  Save,
  Search,
  Server,
  Settings2,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Sun,
  Trash2,
  UploadCloud,
  Wifi,
  WifiOff,
  X,
  Zap,
} from 'lucide-react';
import {
  createRequestGate,
  formatBytes,
} from '../server/hosted-contracts.mjs';
import { rowControlSelector, useWindowedRows } from './app/useWindowedRows.js';
import { prepareTheme, activateTheme, loadThemeGallery, activateBaseStyles } from './app/theme-loader.js';
import { createTorrentSorter, filterTorrents, formatProgress, formatShareRatio, knownEta, knownProgress, knownQuantity, knownSwarmCount, mapTorrents, queueRank, ratioLimit, selectedSort, selectedTransferTotals, sortIdentity, speedLimitBytes } from './app/torrent-model.js';
import { api, pluginMode, rememberHostedDaemon, rpc } from './app/api.js';
import { readDroppedTransferLink, readTransferLink } from './app/transfer-link.js';
import { browseFiles, buildFileTree, filesFromSnapshot, fileProgressLabel, matchesFileFilter, refreshedSelection, changeFilePriorities, displayFilePriority, isEntryName, planFileRename, reconcileFilePriorities, topLevelRenameTarget } from './app/file-tree.js';
import { inspectTorrentFile } from './app/torrent-inspection.js';
import { reviewTorrentFiles, sameTorrentFile } from './app/torrent-queue.js';
import { daemonHostStatus, addedHostId, connectDaemonHost } from '../server/hosted-contracts.mjs';
import { changedPreferenceSections, preferenceFormValues, preferenceKeys, preferenceSectionValues, proxyFormValues, savePreferenceSection, sectionForField } from './app/preferences.js';
import { saveDaemonConfig, assertRemovalResult, sameStoragePath, torrentOptionConfig, saveTorrentOptions, assertTorrentAdded, torrentBatchResult } from './app/action-results.js';
import { storage as localStorage } from './app/storage.js';
import { savedBandedWidths, savedColumnOrder, savedColumnVisibility, savedColumnWidths, updateBandedWidths } from './app/column-preferences.js';
import { APP_VERSION } from './app/version.js';
import { REFRESH_OPTIONS, THEMES, THEME_CATEGORIES, THEME_ORDER } from './app/themes.js';
import { SPORTS_CLUBS } from './app/sports-clubs.js';
import { SportsIdentity, SportsMasthead } from './app/SportsIdentity.jsx';
import { PaperRuling } from './app/PaperMasthead.jsx';
import { SportsStatIcon } from './app/SportsStatIcon.jsx';
import { MatrixCodeProgress, MatrixIdentity, MatrixMasthead, MatrixStatIcon } from './app/MatrixTheme.jsx';
import { CORE_THEMES, CoreIdentity, CoreMasthead, CoreProgress, CoreStatIcon } from './app/CoreThemes.jsx';
import { MidnightObservationStrip } from './app/MidnightTheme.jsx';
import { SunsetTicketStrip } from './app/SunsetMasthead.jsx';
import { USAFlagProgress, USAIdentity, USAMasthead } from './app/IndependenceTheme.jsx';
import { ForestIdentity, ForestProgress, ForestStatIcon } from './app/ForestTheme.jsx';
import { terminalColumnWidths, terminalColumnLabels, tableStorageKey } from './app/terminal-theme.js';
import { TorrentNetworkDetails } from './app/TorrentNetworkDetails.jsx';
import { trackerBadge, trackerIconPreference, subscribeTrackerIcon } from './app/tracker-icons.js';
import { DarkhandOverview, DarkhandSwitches, DarkhandDetails } from './app/Darkhand.jsx';
import { appendSpeedSample } from './app/browser-speed-history.js';
import { ThemeDetail } from './app/ThemeDetail.jsx';
import './styles.css';
import './theme-gallery.css';
import './dashboard-polish.css';
import './mobile-overrides.css';
import './native-deluge.css';
import './themes/valentine.css';
import './themes/halloween.css';
import './themes/christmas.css';
import './themes/new-year.css';
import './themes/independence.css';
import './themes/core.css';
import './themes/tablet.css';
import './themes/mobile.css';
import './themes/signatures.css';
import './themes/sidebar.css';
import './themes/sizing.css';
// Terminal owns its geometry as well as its palette; load after shared sizing.
import './themes/terminal.css';
import './themes/matrix.css';
// Independence owns its reference styling without changing shared geometry.
import './themes/independence-reference.css';
import './themes/sports-expansion.css';
import './themes/sports.css';
import './themes/darkhand.css';
import './themes/mets.css';
import './themes/sports-bespoke.css';
import './themes/yankees.css';
import './themes/sports-heritage.css';
import './themes/core-refined.css';
import './themes/forest.css';
import './themes/paper-folio.css';
import './themes/ocean-expedition.css';
import './themes/sunset-horizon.css';
import './themes/midnight-observatory.css';
import './windowed-list.css';
import './menu-layout.css';
import './fit-columns.css';
import './transfer-forms.css';
import './themes/dashboard-density.css';
import './torrent-details.css';
import './tracker-icons.css';
import './bulk-selection.css';
import './themes/st-patricks.css';
import './themes/club-surfaces.css';
import { createPoller } from '../server/polling.mjs';

const VERSION = APP_VERSION;
const stateKey = (state = '') => state.toLowerCase().replaceAll(' ', '-');
const countTorrentStates = (torrents) => torrents.reduce((counts, torrent) => {
  counts.all += 1;
  if (torrent.state === 'Downloading') counts.downloading += 1;
  if (torrent.state === 'Seeding') counts.seeding += 1;
  if (torrent.state === 'Paused') counts.paused += 1;
  if (torrent.state === 'Downloading' || torrent.state === 'Seeding') counts.active += 1;
  return counts;
}, { all: 0, active: 0, downloading: 0, seeding: 0, paused: 0 });
const shortHash = (hash = '') => `${hash.slice(0, 7)}…${hash.slice(-5)}`;
const rate = (value = 0) => (value ? `${formatBytes(value)}/s` : '0');
const transferRate = value => {
  const amount = knownQuantity(value);
  return amount === null ? '—' : rate(amount);
};
const speedLimitText = value => {
  const bytes = speedLimitBytes(value);
  return bytes === Infinity ? '∞' : transferRate(bytes);
};
const ratioLimitText = torrent => {
  const limit = ratioLimit(torrent);
  return limit === Infinity ? 'Off' : formatShareRatio(limit);
};
const eta = (value = 0) => {
  const n = knownEta(value);
  if (n === null) return '—';
  return n < 60 ? '<1m' : elapsedTime(n);
};
function describeShareRatio(formatted) {
  if (formatted === '∞') return 'Infinite share ratio';
  if (formatted === '—') return 'Share ratio unavailable';
  return `Share ratio ${formatted}`;
}

function TrackerFavicon({ host, fetchIcons }) {
  const badge = useMemo(() => trackerBadge(host), [host]);
  const [src, setSrc] = useState(null);
  const element = useRef(null);
  useEffect(() => {
    if (!fetchIcons || !badge.icon || !element.current) return;
    // Compact themes can hide badges. Only contact a tracker for an icon
    // that has actually entered the viewport.
    let unsubscribe;
    const observer = new IntersectionObserver(entries => {
      if (!element.current || unsubscribe || !entries.some(entry => entry.isIntersecting)) return;
      observer.disconnect();
      unsubscribe = subscribeTrackerIcon(badge.icon, setSrc);
    });
    observer.observe(element.current);
    return () => { observer.disconnect(); unsubscribe?.(); };
  }, [fetchIcons, badge.icon]);
  const title = badge.host ? `${badge.host} tracker` : 'Tracker';
  if (fetchIcons && src) return <img className="tracker-favicon-small tracker-favicon-controlled"
    src={src} alt={title} title={title} onError={() => setSrc(null)} />;
  return <span ref={element} className="tracker-favicon-small tracker-favicon-fallback"
    style={{ '--badge-hue': badge.hue }} role="img" aria-label={title} title={title}>
    <span aria-hidden="true">{badge.letters}</span>
  </span>;
}
async function copyText(value) {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(value);
      return true;
    }
  } catch {}
  const opener = document.activeElement;
  const field = document.createElement('textarea');
  field.value = value;
  field.readOnly = true;
  field.style.position = 'fixed';
  field.style.opacity = '0';
  document.body.appendChild(field);
  field.select();
  try {
    return Boolean(document.execCommand?.('copy'));
  } catch {
    return false;
  } finally {
    field.remove();
    if (opener?.isConnected) opener.focus({ preventScroll: true });
  }
}
const icons = {
  downloading: ArrowDownToLine,
  seeding: ArrowUpFromLine,
  paused: CirclePause,
  queued: Clock3,
  checking: RefreshCw,
  error: AlertTriangle,
};
const deckModalState = { locked: false };
const modalStack = [];
const nativeDialogActive = () => document.getElementById('deluge-deck-root')?.inert;

function Brand() {
  return (
    <div className="brand">
      <div className="brand-mark">
        <span />
        <span />
        <span />
      </div>
      <div>
        <strong>Deluge</strong>
        <small>control center</small>
      </div>
    </div>
  );
}
function Login({ onConnect, mode, delugeUrl, sessionMessage = '' }) {
  const [url, setUrl] = useState(delugeUrl ?? 'http://127.0.0.1:8112');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const submit = async (event) => {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      await onConnect(url, password);
    } catch (reason) {
      setError(reason.message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <main className="login-shell">
      <div className="login-orb orb-one" />
      <div className="login-orb orb-two" />
      <section className="login-card">
        <Brand />
        <div className="login-intro">
          <h1>Connect to Deluge</h1>
          <p>{pluginMode() ? 'Sign in with your Deluge Web password.' : 'Enter your Deluge Web address and password to open your torrent library.'}</p>
        </div>
        <form onSubmit={submit} className="login-form">
          {!pluginMode() && (
            <label>
              Deluge Web address
              <input
                type="url"
                inputMode="url"
                autoCapitalize="none"
                spellCheck={false}
                required
                readOnly={busy}
                value={url}
                onChange={(event) => setUrl(event.target.value)}
                placeholder="http://127.0.0.1:8112"
              />
            </label>
          )}
          <div className="login-password">
            <label htmlFor="web-password">Web password</label>
            <input
              id="web-password"
              type={showPassword ? 'text' : 'password'}
              readOnly={busy}
              required={mode !== 'demo'}
              aria-describedby={error || sessionMessage ? 'login-message' : undefined}
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              placeholder="Your Deluge Web password"
              autoComplete="current-password"
              autoCapitalize="none"
              spellCheck={false}
              autoFocus
            />
            <button type="button" aria-label={showPassword ? 'Hide password' : 'Show password'}
              onClick={() => setShowPassword(value => !value)}>
              {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
            </button>
          </div>
          {(error || sessionMessage) && (
            <div className="form-error" id="login-message" role="alert">
              <AlertTriangle size={15} />
              {error || sessionMessage}
            </div>
          )}
          <button className="primary-button wide" disabled={busy}>
            {busy ? (
              <RefreshCw className="spin" size={17} />
            ) : (
              <Zap size={17} />
            )}
            {busy ? 'Connecting…' : 'Connect to Deluge'}
          </button>
        </form>
        <div className="login-foot">
          <span>
            <span className="status-dot live" />{' '}
            {pluginMode() ? 'Deluge Web plugin' : 'Standalone companion'}
          </span>
          <span>Deluge {mode === 'demo' ? 'demo' : VERSION}</span>
        </div>
      </section>
    </main>
  );
}
function Sidebar({
  theme,
  filter,
  setFilter,
  counts,
  stats,
  onAdd,
  onPreferences,
  collapsed,
  setCollapsed,
}) {
  const items = [
    ['all', 'All torrents', LayoutDashboard],
    ['active', 'Active now', Activity],
    ['downloading', 'Downloading', ArrowDownToLine],
    ['seeding', 'Seeding', ArrowUpFromLine],
    ['paused', 'Paused', CirclePause],
  ];
  return (
    <>
      <aside
        className={`sidebar ${collapsed ? 'collapsed' : ''}`}
      >
        <SportsIdentity theme={theme} />
        {theme === 'forest' ? <ForestIdentity /> : <CoreIdentity theme={theme} />}
        {theme === 'darkhand' && <div className="dh-brand"><svg width="28" height="32" viewBox="0 0 28 32" aria-hidden="true"><path d="M14 2C12 8 3 15 3 22a11 11 0 0 0 22 0C25 15 16 8 14 2Z" fill="#094491" stroke="#4c90e8" strokeWidth="2" /><path d="M14 13c-3 3-6 6-6 10a6 6 0 0 0 12 0c0-3-3-5-6-5-3 0-5 2-4 5 1 3 5 3 6 0" fill="none" stroke="#4c90e8" strokeWidth="2" /></svg><span>DELUGE</span></div>}
        {theme === 'terminal' && <pre className="terminal-cli-logo" role="img" aria-label="CLI">{'  CCC  L      III\n C     L       I\n C     L       I\n C     L       I\n  CCC  LLLLL  III'}</pre>}
        {theme === 'matrix' && <MatrixIdentity />}
        {theme === 'independence' && <USAIdentity />}
        <div className="sidebar-command-row">
          <button className="add-button" onClick={onAdd} aria-haspopup="dialog" aria-label="Add torrent" title="Add torrent">
            <Plus size={18} />
            <span>Add torrent</span>
          </button>
        </div>
        <nav aria-label="Torrent filters">
          <div className="nav-label">Library</div>
          {items.map(([key, label, Icon]) => (
            <button
              key={key}
              className={`nav-item ${filter === key ? 'active' : ''}`}
              onClick={() => setFilter(key)}
              aria-label={`${label}, ${counts[key]} torrents`}
              aria-pressed={filter === key}
              title={label}
            >
              <Icon size={17} />
              <span>{label}</span>
              <b>{counts[key]}</b>
            </button>
          ))}
        </nav>
        <div className="sidebar-spacer" />
        <div className="sidebar-bottom">
          <button className="nav-item" onClick={onPreferences} aria-haspopup="dialog" aria-label="Preferences" title="Preferences">
            <Settings2 size={17} />
            <span>Preferences</span>
          </button>
          <button
            className="icon-button sidebar-toggle"
            onClick={() => setCollapsed((value) => !value)}
            aria-label={collapsed ? 'Expand navigation' : 'Collapse navigation'}
            aria-expanded={!collapsed}
            title={collapsed ? 'Expand navigation' : 'Collapse navigation'}
          >
            <Menu size={20} />
          </button>
        </div>
      </aside>
      <div className="external-ip" title="Public IP address reported by Deluge">
        <Network size={13} />
        <span>
          External IP<strong>{stats?.external_ip || '—'}</strong>
        </span>
      </div>
    </>
  );
}
const signalPopover = (name) =>
  window.dispatchEvent(
    new CustomEvent('deluge-deck:close-popovers', { detail: name }),
  );
const themesById = new Map(THEMES.map(theme => [theme[0], theme]));
const galleryFilters = [['all', 'All'], ['regular', 'Regular'], ['holiday', 'Holiday'], ['sports', 'Sports']];
const gallerySearchText = text => text.normalize('NFD').toLowerCase()
  .replace(/[\u0300-\u036f'’]/g, '').replace(/[.-]/g, ' ');

function ThemeGallery({ theme, setTheme, onClose }) {
  const backdropRef = useRef(null);
  const dialogRef = useRef(null);
  const scrollRef = useRef(null);
  const searchRef = useRef(null);
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [previewError, setPreviewError] = useState('');
  const [previewAttempt, setPreviewAttempt] = useState(0);
  const [nearbyPreviews, setNearbyPreviews] = useState(() => new Set());
  useTransferViewport(backdropRef, true);
  useModalFocus(dialogRef);
  useDialogDismiss(onClose, dialogRef);

  useEffect(() => {
    let active = true;
    loadThemeGallery().catch(error => { if (active) setPreviewError(error.message); });
    return () => { active = false; };
  }, [previewAttempt]);
  useLayoutEffect(() => { scrollRef.current.scrollTop = 0; }, [search, categoryFilter]);
  useEffect(() => {
    const scroller = scrollRef.current;
    if (!window.IntersectionObserver) return undefined;
    const observer = new IntersectionObserver(entries => {
      const visible = entries.filter(entry => entry.isIntersecting);
      if (!visible.length) return;
      setNearbyPreviews(current => new Set([...current, ...visible.map(entry => entry.target.dataset.preview)]));
      visible.forEach(entry => observer.unobserve(entry.target));
    }, { root: scroller, rootMargin: '160px 0px' });
    scroller.querySelectorAll('[data-preview]').forEach(preview => observer.observe(preview));
    return () => observer.disconnect();
  }, [search, categoryFilter]);

  const terms = gallerySearchText(search).split(/\s+/).filter(Boolean);
  const visibleCategories = THEME_CATEGORIES
    .filter(category => categoryFilter === 'all' || category.id === categoryFilter)
    .map(category => ({
      ...category,
      groups: (category.groups || [{ id: category.id, themes: category.themes }]).map(group => ({
        ...group,
        themes: group.themes.map(id => themesById.get(id)).filter(([id, label, description]) => {
          if (!terms.length) return true;
          const text = gallerySearchText([id, label, SPORTS_CLUBS[id]?.name, description, category.label, group.label].join(' '));
          return terms.every(term => text.includes(term));
        }),
      })).filter(group => group.themes.length),
    })).filter(category => category.groups.length);
  const resultCount = visibleCategories.reduce((total, category) =>
    category.groups.reduce((count, group) => count + group.themes.length, total), 0);
  const showCurrent = () => {
    flushSync(() => {
      setSearch('');
      setCategoryFilter('all');
    });
    const current = scrollRef.current.querySelector('.theme-gallery-option[aria-pressed="true"]');
    current?.focus({ preventScroll: true });
    current?.scrollIntoView({ block: 'center' });
  };
  const navigateGallery = (event) => {
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey ||
        !['ArrowDown', 'ArrowUp', 'ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
    event.preventDefault();
    const items = [...scrollRef.current.querySelectorAll('.theme-gallery-option')];
    const current = items.indexOf(event.currentTarget);
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      // Categories can have incomplete last rows and a different number of
      // columns after a resize. Follow the rendered grid across group headings.
      const positions = items.map(item => {
        const rect = item.getBoundingClientRect();
        return { item, y: Math.round(rect.top), x: rect.left + rect.width / 2 };
      });
      const rows = [...new Set(positions.map(position => position.y))];
      const origin = positions[current];
      const step = event.key === 'ArrowDown' ? 1 : -1;
      const nextY = rows[(rows.indexOf(origin.y) + step + rows.length) % rows.length];
      const nextRow = positions.filter(position => position.y === nextY);
      const closest = nextRow.reduce((best, position) =>
        Math.abs(position.x - origin.x) < Math.abs(best.x - origin.x) ? position : best);
      closest.item.focus();
      return;
    }
    const next = event.key === 'Home' ? 0 : event.key === 'End' ? items.length - 1
      : (current + (event.key === 'ArrowRight' ? 1 : -1) + items.length) % items.length;
    items[next]?.focus();
  };

  return (
    <div ref={backdropRef} className="modal-backdrop theme-gallery-backdrop">
      <section ref={dialogRef} className="theme-gallery-dialog" role="dialog" aria-modal="true" aria-labelledby="theme-gallery-title"
        data-local-escape={search ? true : undefined} onKeyDown={event => {
          if (event.nativeEvent.isComposing || !search || event.key !== 'Escape') return;
          event.preventDefault();
          event.stopPropagation();
          setSearch('');
          searchRef.current.focus();
        }}>
        <header className="theme-gallery-heading">
          <div className="theme-gallery-title">
            <div><h2 id="theme-gallery-title">Dashboard themes</h2>
              <p>Current theme <button type="button" onClick={showCurrent}
                aria-label={`Show current theme, ${themesById.get(theme)?.[1]}`}>{themesById.get(theme)?.[1]}</button></p>
            </div>
            <button type="button" className="theme-gallery-close" aria-label="Close themes" onClick={onClose}><X size={19} /></button>
          </div>
          <div className="theme-gallery-tools">
            <label className="theme-gallery-search">
              <Search size={17} aria-hidden="true" />
              <input type="search" ref={searchRef} data-initial-focus value={search} onChange={event => setSearch(event.target.value)}
                aria-label="Search themes" placeholder="Theme or team…"
                onKeyDown={event => {
                  if (event.nativeEvent.isComposing || !['ArrowDown', 'ArrowUp', 'Enter'].includes(event.key)) return;
                  const items = scrollRef.current.querySelectorAll('.theme-gallery-option');
                  const target = items[event.key === 'ArrowUp' ? items.length - 1 : 0];
                  if (target) { event.preventDefault(); target.focus(); }
                }} />
            </label>
            <span className="deck-visually-hidden" role="status">
              {resultCount > 0 && `${resultCount} ${resultCount === 1 ? 'theme' : 'themes'} available`}
            </span>
            <div className="theme-gallery-filters" role="group" aria-label="Theme categories">
              {galleryFilters.map(([key, label]) => <button type="button" key={key}
                aria-pressed={categoryFilter === key} onClick={() => setCategoryFilter(key)}>{label}</button>)}
            </div>
          </div>
        </header>
        <div className="theme-gallery-scroll" ref={scrollRef}>
          {previewError && <div className="theme-preview-error" role="status">
            Theme previews are unavailable.
            <button type="button" onClick={() => { setPreviewError(''); setPreviewAttempt(value => value + 1); }}>Retry previews</button>
          </div>}
          {visibleCategories.map(category => (
            <section key={category.id} className="theme-category" aria-labelledby={`theme-category-${category.id}`}>
              <h3 id={`theme-category-${category.id}`}>{category.label}</h3>
              {category.groups.map(group => (
                <div key={group.id} className="theme-subcategory" role={group.label ? 'group' : undefined}
                  aria-labelledby={group.label ? `theme-sport-${group.id}` : undefined}>
                  {group.label && <h4 id={`theme-sport-${group.id}`}>{group.label}</h4>}
                  {group.themes.map(([key, label, description]) => (
                    <button type="button" key={key} className="theme-gallery-option"
                      aria-pressed={theme === key} aria-label={label} aria-description={description}
                      onKeyDown={navigateGallery} onClick={() => { setTheme(key); onClose(); }}>
                      <span className={`theme-preview${!window.IntersectionObserver || nearbyPreviews.has(key) ? ` ${key}` : ''}`}
                        data-preview={key} aria-hidden="true" />
                      <span className="theme-gallery-caption"><strong>{label}</strong><small>{description}</small></span>
                      {theme === key && <Check size={16} className="theme-gallery-active" aria-hidden="true" />}
                    </button>
                  ))}
                </div>
              ))}
            </section>
          ))}
          {!visibleCategories.length && <div className="theme-gallery-empty" role="status">
            <Search size={23} aria-hidden="true" />
            <p>No matching themes</p>
            <button type="button" onClick={() => {
              setSearch('');
              setCategoryFilter('all');
              searchRef.current.focus();
            }}>Clear filters</button>
          </div>}
        </div>
      </section>
    </div>
  );
}
function ThemeMenu({ theme, setTheme }) {
  const [open, setOpen] = useState(false);
  const host = useViewportOverlayHost();
  const selected = themesById.get(theme) || THEMES[0];
  return (
    <div className="theme-menu">
      <button className="icon-button theme-trigger" onClick={() => {
        signalPopover('theme');
        setOpen(value => !value);
      }}
        aria-label={`Choose color theme; current theme ${selected[1]}`}
        title={`Theme: ${selected[1]}`} aria-expanded={open} aria-haspopup="dialog">
        <Palette size={17} />
        <span className="theme-name">{selected[1]}</span>
      </button>
      {open && createPortal(<ThemeGallery theme={theme} setTheme={setTheme} onClose={() => setOpen(false)} />, host)}
    </div>
  );
}
function SearchField({ search, setSearch, onOpenCommands, restoreDashboard, firstResult, placeholder = 'Search torrents…' }) {
  const input = useRef(null);
  const clear = () => {
    setSearch('');
    input.current?.focus();
  };
  return (
    <div className="search-wrap">
      {restoreDashboard ? (
        <button type="button" className="restore-dashboard" aria-label="Restore dashboard"
          title="Restore dashboard artwork and stats" onClick={event => {
            restoreDashboard();
            if (event.detail === 0) input.current?.focus({ preventScroll:true });
          }}>
          <PanelTopOpen size={17} aria-hidden="true" />
        </button>
      ) : <Search size={17} />}
      <input
        ref={input}
        value={search}
        onChange={(event) => setSearch(event.target.value)}
        onKeyDown={event => {
          if (event.nativeEvent.isComposing) return;
          if (event.key === 'ArrowDown' && !event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey) {
            if (firstResult.current?.()) event.preventDefault();
          } else if (event.key === 'Escape' && search) {
            event.preventDefault();
            event.stopPropagation();
            clear();
          }
        }}
        autoComplete="off"
        autoCapitalize="none"
        spellCheck={false}
        dir="auto"
        aria-label="Search torrents"
        aria-keyshortcuts="/ ArrowDown"
        title={'Find names, hashes or trackers. Try is:transferring, size:>1GB or path:"My Downloads". Open commands for search tips.'}
        placeholder={placeholder}
      />
      {search && (
        <button
          className="clear-search"
          onClick={clear}
          aria-label="Clear search"
        >
          <X size={14} />
        </button>
      )}
      <button
        type="button" className="command-launcher" onClick={onOpenCommands}
        aria-label="Find torrents and commands" title="Find torrents and commands (Ctrl+K or ⌘K)"
        aria-haspopup="dialog" aria-keyshortcuts="Control+K Meta+K"
      ><Keyboard size={16} aria-hidden="true" /></button>
    </div>
  );
}
function limitLabel(value, suffix = ' KiB/s') {
  if (value == null || value === '') return '—';
  const number = Number(value);
  return Number.isFinite(number) && number >= 0
    ? `${number.toLocaleString()}${suffix}`
    : 'Unlimited';
}
function usePopoverDismiss(open, setOpen, ref) {
  useEffect(() => {
    if (!open) return undefined;
    const dismiss = (event) => {
      const insidePortalPopover =
        event.target instanceof Element &&
        event.target.closest?.('.portal-popover');
      if (event.key === 'Escape' && !modalStack.length) {
        event.preventDefault();
        event.stopPropagation();
        setOpen(false);
      } else if (event.type === 'pointerdown' && !ref.current?.contains(event.target) && !insidePortalPopover) {
        setOpen(false);
      }
    };
    document.addEventListener('keydown', dismiss, true);
    document.addEventListener('pointerdown', dismiss, true);
    return () => {
      document.removeEventListener('keydown', dismiss, true);
      document.removeEventListener('pointerdown', dismiss, true);
    };
  }, [open, setOpen, ref]);
}
function usePopoverFocus(open, triggerRef, focusRef) {
  useLayoutEffect(() => {
    if (!open) return;
    const trigger = triggerRef.current;
    focusRef.current?.focus({ preventScroll: true });
    return () => {
      if (document.activeElement === document.body && trigger?.isConnected) trigger.focus({ preventScroll: true });
    };
  }, [open, triggerRef, focusRef]);
}
function useDialogDismiss(onClose, ref, blocked = false, enabled = true) {
  useEffect(() => {
    if (!enabled) return;
    const dismiss = (event) => {
      const escape = event.type === 'keydown' && event.key === 'Escape';
      if (escape && event.target.closest?.('[data-local-escape]')) return;
      const outside =
        event.type === 'pointerdown' &&
        ref.current &&
        !ref.current.contains(event.target);
      if ((!escape && !outside) || modalStack.at(-1) !== ref) return;
      event.preventDefault();
      event.stopPropagation();
      if (!blocked) onClose();
    };
    document.addEventListener('keydown', dismiss, true);
    document.addEventListener('pointerdown', dismiss, true);
    return () => {
      document.removeEventListener('keydown', dismiss, true);
      document.removeEventListener('pointerdown', dismiss, true);
    };
  }, [onClose, ref, blocked, enabled]);
}
function ensureViewportOverlayHost() {
  let overlay = document.getElementById('deluge-deck-viewport-overlay');
  if (!overlay) {
    overlay = document.createElement('div');
    overlay.id = 'deluge-deck-viewport-overlay';
    overlay.dataset.delugeDeckOverlay = 'true';
    document.body.appendChild(overlay);
  }
  return overlay;
}
function useViewportOverlayHost() {
  const host = useRef(null);
  if (!host.current) host.current = ensureViewportOverlayHost();
  return host.current;
}
function GlobalControls({ stats, torrents, selectedCount, actionBusy, daemonOffline, daemonGeneration, onTorrentAction, onFeedback, onError, onRefresh, onOpenConnections }) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const anchor = useRef();
  const popoverRef = useRef(null);
  const triggerRef = useRef(null);
  const portalHost = useViewportOverlayHost();
  const [limitEdits, setLimitEdits] = useState({});
  const generation = daemonGeneration.current;
  const isCurrent = () => generation === daemonGeneration.current;
  const liveLimits = {
    max_download_speed: stats.max_download,
    max_upload_speed: stats.max_upload,
    max_connections_global: stats.max_num_connections,
  };
  const limits = { ...liveLimits, ...limitEdits };
  const changeLimit = (key, value) => {
    setLimitEdits(current => {
      const next = { ...current, [key]: value };
      if (value === String(liveLimits[key] ?? '')) delete next[key];
      return next;
    });
    setError('');
    setMessage('');
  };
  usePopoverDismiss(open, setOpen, anchor);
  usePopoverFocus(open, triggerRef, popoverRef);
  useTransferViewport(popoverRef, open, true);
  useEffect(() => {
    const close = (event) => {
      if (event.detail !== 'global') setOpen(false);
    };
    window.addEventListener('deluge-deck:close-popovers', close);
    return () =>
      window.removeEventListener('deluge-deck:close-popovers', close);
  }, []);
  useEffect(() => {
    if (!open) setLimitEdits({});
  }, [open]);
  const operate = async (calls, label) => {
    const operations = typeof calls === 'string' ? [[calls, []]] : calls;
    setBusy(operations[0]?.[0] || 'session');
    setError('');
    setMessage('');
    try {
      for (const [method, params = []] of operations) {
        if (!isCurrent()) return;
        if (await rpc(method, params) === false) throw new Error('Deluge declined the session action.');
      }
      if (!isCurrent()) return;
      setMessage(label);
      if (!popoverRef.current) onFeedback(label);
      await onRefresh();
    } catch (reason) {
      if (!isCurrent()) return;
      setError(reason.message);
      if (!popoverRef.current) onError(reason.message || 'Deluge could not complete that action.');
    } finally {
      if (isCurrent()) setBusy('');
    }
  };
  const resumeAll = () => {
    const hashes = torrents.map((torrent) => torrent.hash);
    return operate(
      [
        ['core.resume_session', []],
        ...(hashes.length ? [['core.resume_torrents', [hashes]]] : []),
      ],
      'Entire session resumed.',
    );
  };
  const save = async (event) => {
    event.preventDefault();
    const config = {};
    for (const [key, raw] of Object.entries(limitEdits)) {
      const value = Number(raw);
      if (!raw.trim() || !Number.isFinite(value) || (value < 0 && value !== -1) ||
          (key === 'max_connections_global' && !Number.isSafeInteger(value))) {
        setError('Use -1 for unlimited or enter a nonnegative value. Connections must be a whole number.');
        return;
      }
      config[key] = value;
    }
    if (!Object.keys(config).length || busy) return;
    setBusy('save');
    setError('');
    setMessage('');
    try {
      const sessionRpc = (method, params) => {
        if (!isCurrent()) throw new Error('The daemon connection changed.');
        return rpc(method, params);
      };
      await saveDaemonConfig(sessionRpc, config);
      if (!isCurrent()) return;
      await onRefresh();
      if (!isCurrent()) return;
      setLimitEdits({});
      setMessage('Global limits saved.');
      if (!popoverRef.current) onFeedback('Global limits saved.');
    } catch (reason) {
      if (!isCurrent()) return;
      let detail = reason.message;
      if (reason.missing?.length && reason.readback && typeof reason.readback === 'object') {
        const pending = new Set(reason.missing);
        setLimitEdits(current => Object.fromEntries(Object.entries(current).filter(([key]) => pending.has(key))));
        const labels = { max_download_speed:'download speed', max_upload_speed:'upload speed', max_connections_global:'connections' };
        detail = `Deluge did not confirm the limits for ${reason.missing.map(key => labels[key]).join(', ')}. Check the server’s read-only settings.`;
        if (pending.size < Object.keys(config).length) detail += ' Other limits were saved.';
      }
      setError(detail);
      if (!popoverRef.current) onError(detail);
    } finally {
      if (isCurrent()) setBusy('');
    }
  };
  const popover =
    open &&
    portalHost &&
    createPortal(
      <section
        ref={popoverRef}
        id="global-session-panel"
        className="global-popover portal-popover"
        role="dialog"
        tabIndex={-1}
        aria-label="Global session controls"
        onKeyDown={event => {
          if (event.key !== 'Tab') return;
          const stops = [...event.currentTarget.querySelectorAll('button:enabled,input:enabled')].filter(item => item.getClientRects().length);
          const leaving = event.shiftKey ? event.target === event.currentTarget || event.target === stops[0] : event.target === stops.at(-1);
          if (leaving) {
            setOpen(false);
            triggerRef.current?.focus({ preventScroll: true });
          }
        }}
      >
        <div className="popover-heading">
          <div>
            <span>SESSION COMMAND</span>
            <strong>Global controls</strong>
          </div>
          <Gauge size={20} />
          <button type="button" className="icon-button session-panel-close" aria-label="Close session panel"
            onClick={() => { setOpen(false); triggerRef.current?.focus(); }}><X size={18} /></button>
        </div>
        <div className="health-grid">
          <div>
            <HardDrive size={17} />
            <span>Free space</span>
            <strong>
              {stats.free_space == null
                ? 'Checking…'
                : formatBytes(stats.free_space)}
            </strong>
          </div>
          <div>
            <Network size={17} />
            <span>Connections</span>
            <strong>
              {stats.num_connections ?? '—'} /{' '}
              {limitLabel(stats.max_num_connections, '')}
            </strong>
          </div>
        </div>
        <div className="session-operations">
          <button
            className="secondary-button"
            disabled={Boolean(busy || daemonOffline || actionBusy)}
            onClick={() => operate('core.pause_session', 'Session paused.')}
          >
            <Pause size={15} /> Pause all
          </button>
          <button
            className="secondary-button"
            disabled={Boolean(busy || daemonOffline || actionBusy)}
            onClick={resumeAll}
          >
            <Play size={15} /> Resume all
          </button>
        </div>
        <form className="limit-form" onSubmit={save}>
          <div className="panel-label">
            Global speed &amp; connection limits
          </div>
          <label>
            <span>
              <ArrowDown size={14} /> Download
            </span>
            <div>
              <input
                type="number"
                min="-1"
                step="any"
                value={limits.max_download_speed ?? ''}
                disabled={Boolean(busy || daemonOffline)}
                onChange={(event) =>
                  changeLimit('max_download_speed', event.target.value)
                }
              />
              <small>KiB/s</small>
            </div>
          </label>
          <label>
            <span>
              <ArrowUp size={14} /> Upload
            </span>
            <div>
              <input
                type="number"
                min="-1"
                step="any"
                value={limits.max_upload_speed ?? ''}
                disabled={Boolean(busy || daemonOffline)}
                onChange={(event) =>
                  changeLimit('max_upload_speed', event.target.value)
                }
              />
              <small>KiB/s</small>
            </div>
          </label>
          <label>
            <span>
              <Network size={14} /> Connections
            </span>
            <div>
              <input
                type="number"
                min="-1"
                step="1"
                value={limits.max_connections_global ?? ''}
                disabled={Boolean(busy || daemonOffline)}
                onChange={(event) =>
                  changeLimit('max_connections_global', event.target.value)
                }
              />
              <small>max</small>
            </div>
          </label>
          <p>{daemonOffline ? 'Connect to a daemon to change limits.' : 'Use −1 for unlimited.'}</p>
          <button className="primary-button" disabled={Boolean(busy || daemonOffline) || !Object.keys(limitEdits).length}>
            {busy === 'save' ? (
              <RefreshCw className="spin" size={15} />
            ) : (
              <Save size={15} />
            )}{' '}
            Save limits
          </button>
        </form>
        {error && (
          <div className="control-message error" role="alert">
            <AlertTriangle size={14} />
            {error}
          </div>
        )}
        {message && (
          <div className="control-message success" role="status">
            <Check size={14} />
            {message}
          </div>
        )}
        <div className="manager-links">
          <button
            disabled={Boolean(busy)}
            onClick={() => {
              setOpen(false);
              triggerRef.current?.focus({ preventScroll: true });
              onOpenConnections();
            }}
          >
            <Server size={16} />
            <span>
              <strong>Connection manager</strong>
              <small>Switch Deluge daemon</small>
            </span>
            <ChevronRight size={15} />
          </button>
        </div>
      </section>,
      portalHost,
    );
  return (
    <div className="global-controls" ref={anchor}>
      <div
        className="session-quick-actions"
        role="group"
        aria-label={selectedCount ? 'Selected torrent controls' : 'Entire session controls'}
      >
        <button
          type="button"
          disabled={Boolean(busy || actionBusy || daemonOffline)}
          onClick={() =>
            selectedCount
              ? onTorrentAction('pause')
              : operate('core.pause_session', 'Entire session paused.')
          }
          title={selectedCount ? `Pause ${selectedCount} selected torrents` : 'Pause every torrent in the session'}
          aria-label={selectedCount ? 'Pause selected torrents' : 'Pause entire session'}
        >
          <Pause size={14} />
          <span>{selectedCount ? `Pause (${selectedCount})` : 'Pause all'}</span>
        </button>
        <button
          type="button"
          disabled={Boolean(busy || actionBusy || daemonOffline)}
          onClick={() => selectedCount ? onTorrentAction('resume') : resumeAll()}
          title={selectedCount ? `Resume ${selectedCount} selected torrents` : 'Resume every torrent in the session'}
          aria-label={selectedCount ? 'Resume selected torrents' : 'Resume entire session'}
        >
          <Play size={14} />
          <span>{selectedCount ? `Resume (${selectedCount})` : 'Resume all'}</span>
        </button>
      </div>
      <button
        className="icon-button global-trigger"
        ref={triggerRef}
        onClick={() => {
          signalPopover('global');
          setOpen((value) => !value);
        }}
        aria-label={open ? 'Close global session controls' : 'Open global session controls'}
        aria-expanded={open}
        aria-haspopup="dialog"
        aria-controls={open ? 'global-session-panel' : undefined}
        title="Global session controls"
      >
        <SlidersHorizontal size={18} />
      </button>
      {popover}
    </div>
  );
}
function hostAddress({ host, port, username }) {
  const hostname = host.includes(':') && !host.startsWith('[') ? `[${host}]` : host;
  return `${username ? username + '@' : ''}${hostname}:${port}`;
}
function ConnectionManagerModal({ onClose, onChanging, onChanged }) {
  const modalRef = useRef(null);
  const backdropRef = useRef(null);
  useModalFocus(modalRef);
  useTransferViewport(backdropRef, true, true);
  const [hosts, setHosts] = useState([]);
  const [listFailed, setListFailed] = useState(false);
  const [busy, setBusy] = useState('');
  const [loading, setLoading] = useState(true);
  const [loadAttempt, setLoadAttempt] = useState(0);
  useDialogDismiss(onClose, modalRef, Boolean(busy));
  const [error, setError] = useState('');
  const [adding, setAdding] = useState(false);
  const [removingHost, setRemovingHost] = useState(null);
  const emptyHost = { host: '', port: '58846', username: '', password: '' };
  const [newHost, setNewHost] = useState(emptyHost);
  const statusChecks = useRef(null);
  const managerRpc = async (method, params = [], { signal = statusChecks.current.signal } = {}) => {
    signal.throwIfAborted();
    const result = await rpc(method, params, { signal });
    signal.throwIfAborted();
    return result;
  };
  const showStatus = (id, status) => {
    setHosts(current => current.map(host => host.id === id ? { ...host, status } : host));
  };
  const hostStatus = async (id, signal) =>
    daemonHostStatus(await managerRpc('web.get_host_status', [id], { signal }), id);
  const checkStatus = async (id, signal) => {
    const status = await hostStatus(id, signal).catch(() => 'Unknown');
    if (!signal.aborted) showStatus(id, status);
  };
  useLayoutEffect(() => {
    const controller = new AbortController();
    statusChecks.current = controller;
    const { signal } = controller;
    const load = async () => {
      setLoading(true);
      setListFailed(false);
      try {
        const result = await managerRpc('web.get_hosts', [], { signal });
        if (!Array.isArray(result)) throw new Error('Deluge did not return its configured hosts.');
        if (signal.aborted) return;
        const listed = result.map(([id, host, port, username]) => ({ id, host, port, username, status: 'Checking…' }));
        setHosts(listed);
        setLoading(false);
        // An unreachable host can take seconds to answer. Show each known
        // daemon as soon as its status arrives and keep the dialog dismissible.
        await Promise.all(listed.map(({ id }) => checkStatus(id, signal)));
      } catch (reason) {
        if (!signal.aborted) {
          setHosts([]);
          setListFailed(true);
          setLoading(false);
          setError(reason.message || 'Unable to load configured hosts.');
        }
      }
    };
    load();
    return () => controller.abort();
  }, [loadAttempt]);
  const connect = async (host) => {
    setBusy(host.id);
    setError('');
    let switching = false;
    let previous;
    let restoreBrowserHistory;
    const connectTo = async target => {
      if (!await connectDaemonHost(managerRpc, target.id))
        throw new Error(`Deluge could not connect to ${hostAddress(target)}.`);
    };
    try {
      const status = await hostStatus(host.id);
      showStatus(host.id, status);
      if (status === 'Connected') {
        onChanged({ ...host, status });
        onClose();
        return;
      }
      const connected = await managerRpc('web.connected');
      if (connected && status === 'Offline') throw new Error(`${hostAddress(host)} is offline.`);
      if (connected) {
        const current = hosts.find(item => item.status === 'Connected');
        if (current && await hostStatus(current.id) === 'Connected') previous = current;
      }
      switching = true;
      restoreBrowserHistory = onChanging(previous);
      if (connected) await managerRpc('web.disconnect');
      await connectTo(host);
      onChanged({ ...host, status: 'Connected' });
      onClose();
    } catch (reason) {
      if (statusChecks.current.signal.aborted) return;
      let message = reason.message || 'Deluge could not switch daemons.';
      if (switching) {
        let restored = null;
        if (previous) {
          try {
            // Another Web client may have selected a daemon in the meantime.
            // Reconnect our old host only if the WebUI is still disconnected.
            if (!await managerRpc('web.connected')) await connectTo(previous);
            if (await hostStatus(previous.id) === 'Connected') restored = previous;
          } catch { /* Keep the switch failure visible and refresh the host list. */ }
        }
        if (statusChecks.current.signal.aborted) return;
        if (restored) {
          restoreBrowserHistory?.(restored.id);
          message += ` Connected to ${hostAddress(restored)}.`;
        }
        onChanged(restored);
        setLoadAttempt(attempt => attempt + 1);
      }
      setError(message);
    } finally {
      setBusy('');
    }
  };
  const addHost = async (event) => {
    event.preventDefault();
    const host = newHost.host.trim();
    const port = Number(newHost.port);
    if (!host || !Number.isInteger(port) || port < 1 || port > 65535) {
      setError('Enter a host name and a valid port.');
      return;
    }
    setBusy('add');
    setError('');
    try {
      const result = await managerRpc('web.add_host', [
        host,
        port,
        newHost.username.trim(),
        newHost.password,
      ]);
      const id = addedHostId(result);
      setHosts(current => [...current, { id, host, port, username: newHost.username.trim(), status: 'Checking…' }]);
      void checkStatus(id, statusChecks.current.signal);
      setNewHost(emptyHost);
      setAdding(false);
    } catch (reason) {
      setError(reason.message || 'Deluge could not add this host.');
    } finally {
      setBusy('');
    }
  };
  const removeHost = async (host) => {
    setBusy(`remove:${host.id}`);
    setError('');
    try {
      const status = await hostStatus(host.id);
      showStatus(host.id, status);
      if (status === 'Connected') {
        setRemovingHost(null);
        throw new Error('Switch to another daemon before removing the connected host.');
      }
      if (!await managerRpc('web.remove_host', [host.id]))
        throw new Error('Deluge could not remove this host.');
      setHosts((current) => current.filter((item) => item.id !== host.id));
      setRemovingHost(null);
    } catch (reason) {
      setError(reason.message || 'Deluge could not remove this host.');
    } finally {
      setBusy('');
    }
  };
  return (
    <div
      className="modal-backdrop manager-backdrop"
      ref={backdropRef}
      onMouseDown={(event) =>
        event.target === event.currentTarget && !busy && onClose()
      }
    >
      <section
        ref={modalRef}
        className="manager-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="connections-title"
      >
        <div className="manager-head">
          <div className="manager-icon">
            <Server size={22} />
          </div>
          <div>
            <h2 id="connections-title">Connection manager</h2>
          </div>
          <button
            className="icon-button"
            onClick={onClose}
            disabled={Boolean(busy)}
            aria-label="Close connection manager"
          >
            <X size={20} />
          </button>
        </div>
        <div className="manager-list">
          {loading ? (
            <div className="manager-empty" role="status">
              <RefreshCw className="spin" size={21} />
              Discovering configured hosts…
            </div>
          ) : hosts.length ? (
            hosts.map((host) => {
              const connected = host.status === 'Connected';
              const removing = removingHost === host.id;
              return (
                <div key={host.id} className="host-card-wrap">
                  <button
                    className={`host-card ${connected ? 'connected' : ''}`}
                    onClick={() => connect(host)}
                    disabled={Boolean(busy) || removing || host.status === 'Checking…'}
                  >
                    <span
                      className={`host-signal ${connected ? 'online' : ''}`}
                    >
                      <Server size={18} />
                    </span>
                    <span>
                      <strong>{host.host}</strong>
                      <small>
                        {hostAddress(host)}
                      </small>
                    </span>
                    <span className="host-status">
                      <i />
                      {busy === host.id ? 'Connecting…' : host.status}
                    </span>
                  </button>
                  {removing ? (
                    <div className="host-remove-confirm">
                      <span>Remove {hostAddress(host)}?</span>
                      <button
                        className="secondary-button small"
                        autoFocus
                        onClick={event => {
                          const row = event.currentTarget.closest('.host-card-wrap');
                          setRemovingHost(null);
                          requestAnimationFrame(() => row?.querySelector('.host-remove-button')?.focus());
                        }}
                        disabled={Boolean(busy)}
                      >
                        Cancel
                      </button>
                      <button
                        className="danger-button small"
                        onClick={() => removeHost(host)}
                        disabled={Boolean(busy)}
                      >
                        {busy === `remove:${host.id}` ? 'Removing…' : 'Remove'}
                      </button>
                    </div>
                  ) : (
                    <button
                      className="host-remove-button"
                      onClick={() => setRemovingHost(host.id)}
                      disabled={Boolean(busy) || connected || host.status === 'Checking…'}
                      aria-label={`Remove host ${hostAddress(host)}`}
                      title={
                        connected
                          ? 'Disconnect before removing this host'
                          : 'Remove host'
                      }
                    >
                      <Trash2 size={14} />
                    </button>
                  )}
                </div>
              );
            })
          ) : !listFailed && (
            <div className="manager-empty" role="status">
              <WifiOff size={22} />
              No daemon hosts are configured in Deluge Web.
            </div>
          )}
          {error && (
            <div className="control-message error" role="alert">
              <AlertTriangle size={14} />
              <span>{error}</span>
              <button className="secondary-button small" disabled={Boolean(busy) || loading} onClick={() => {
                setError('');
                setLoadAttempt(attempt => attempt + 1);
              }}>Refresh hosts</button>
            </div>
          )}
          {adding && (
            <form className="host-add-form" onSubmit={addHost}>
              <label>
                Host
                <input
                  disabled={Boolean(busy)}
                  required
                  autoCapitalize="none"
                  spellCheck={false}
                  value={newHost.host}
                  onChange={(event) =>
                    setNewHost({ ...newHost, host: event.target.value })
                  }
                  placeholder="127.0.0.1"
                  autoFocus
                />
              </label>
              <label>
                Port
                <input
                  type="number"
                  min="1"
                  max="65535"
                  disabled={Boolean(busy)}
                  value={newHost.port}
                  onChange={(event) =>
                    setNewHost({ ...newHost, port: event.target.value })
                  }
                />
              </label>
              <label>
                Username
                <input
                  disabled={Boolean(busy)}
                  value={newHost.username}
                  onChange={(event) =>
                    setNewHost({ ...newHost, username: event.target.value })
                  }
                />
              </label>
              <label>
                Password
                <input
                  type="password"
                  disabled={Boolean(busy)}
                  value={newHost.password}
                  onChange={(event) =>
                    setNewHost({ ...newHost, password: event.target.value })
                  }
                />
              </label>
              <div>
                <button
                  type="button"
                  className="secondary-button"
                  onClick={() => { setNewHost(emptyHost); setAdding(false); setError(''); }}
                  disabled={Boolean(busy)}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="primary-button"
                  disabled={Boolean(busy)}
                >
                  {busy === 'add' ? 'Adding…' : 'Add host'}
                </button>
              </div>
            </form>
          )}
        </div>
        <div className="manager-foot">
          <span>Switching hosts keeps your Web session signed in.</span>
          <div>
            <button
              className="secondary-button"
              onClick={() => setAdding((value) => !value)}
              disabled={Boolean(busy) || loading}
            >
              {adding ? 'Hide form' : 'Add host'}
            </button>
            <button
              className="secondary-button"
              onClick={onClose}
              disabled={Boolean(busy)}
            >
              Done
            </button>
          </div>
        </div>
      </section>
    </div>
  );
}
function AccountMenu({ session, onLogout, onError }) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const anchor = useRef(null);
  const triggerRef = useRef(null);
  const logoutRef = useRef(null);
  usePopoverDismiss(open, setOpen, anchor);
  usePopoverFocus(open, triggerRef, logoutRef);
  useEffect(() => {
    const close = (event) => {
      if (event.detail !== 'account') setOpen(false);
    };
    window.addEventListener('deluge-deck:close-popovers', close);
    return () =>
      window.removeEventListener('deluge-deck:close-popovers', close);
  }, []);
  const offline = session?.connected === false;
  const daemon = session?.host;
  const host = daemon?.host && daemon.port ? hostAddress(daemon) : daemon?.host;
  const endpoint = pluginMode() ? window.location.host : session?.delugeUrl;
  const mode =
    session?.mode === 'plugin'
      ? 'Hosted plugin'
      : session?.mode === 'demo'
        ? 'Demo session'
        : 'Companion session';
  const logout = async () => {
    setBusy(true);
    try {
      await onLogout();
    } catch (error) {
      onError(`Sign-out could not be confirmed. ${error?.message || 'Try again.'}`);
    } finally {
      setBusy(false);
      setOpen(false);
    }
  };
  return (
    <div className="account-menu" ref={anchor}>
      <button
        className="avatar"
        ref={triggerRef}
        onClick={() => {
          signalPopover('account');
          setOpen((value) => !value);
        }}
        aria-label="Open account menu"
        aria-expanded={open}
        aria-haspopup="menu"
      >
        DD
        {!offline && <span className="avatar-presence" />}
      </button>
      {open && (
        <div className="account-popover" role="menu" aria-label="Account" onKeyDown={event => {
          if (event.key === 'Tab') {
            setOpen(false);
            triggerRef.current?.focus({ preventScroll: true });
          }
        }}>
          <div className="account-profile">
            <span className="account-avatar">DD</span>
            <div>
              <strong>Deluge Deck</strong>
              <small>{mode}</small>
            </div>
          </div>
          <div className="account-host">
            <Server size={15} />
            <div>
              <span>{offline ? 'Daemon connection' : host ? 'Connected daemon' : 'Deluge Web'}</span>
              <strong>{offline ? 'Disconnected' : host || endpoint || 'Connected'}</strong>
            </div>
            <span className={offline ? 'status-dot' : 'status-dot live'} aria-hidden="true" />
          </div>
          <button
            className="logout-button"
            ref={logoutRef}
            onClick={logout}
            disabled={busy}
            role="menuitem"
          >
            <LogOut size={16} />
            {busy ? 'Signing out…' : 'Log out'}
            <span>End Web session</span>
          </button>
        </div>
      )}
    </div>
  );
}
function Topbar({
  restoreDashboard,
  search,
  setSearch,
  onOpenCommands,
  firstResult,
  stats,
  torrents,
  selectedCount,
  actionBusy,
  onTorrentAction,
  onFeedback,
  onError,
  theme,
  setTheme,
  session,
  disconnect,
  onPreferences,
  onRefresh,
  onConnectionChanging,
  onConnectionChanged,
  daemonGeneration,
  layoutControls,
}) {
  const [connectionsOpen, setConnectionsOpen] = useState(false);
  const mobile = useMobileLayout();
  const viewportOverlayHost = useViewportOverlayHost();
  return (
    <>
      <header className="topbar">
        <div className="mobile-brand">
          {theme === 'forest' ? <ForestIdentity compact /> : theme === 'matrix' ? <MatrixIdentity /> : theme === 'independence' ? <USAIdentity /> : <SportsIdentity theme={theme} compact fallback={<CoreIdentity theme={theme} compact fallback={<Brand />} />} />}
        </div>
        <div className="topbar-heading">
          <h1>{{ dark: 'Midnight', sunset: 'Deluge Deck' }[theme] || 'Deluge'}</h1>
        </div>
        {layoutControls}
        {(theme === 'darkhand' || ((theme === 'terminal' || theme === 'matrix' || theme === 'independence' || CORE_THEMES[theme]) && !mobile)) && <SearchField restoreDashboard={restoreDashboard} search={search} setSearch={setSearch} onOpenCommands={onOpenCommands} firstResult={firstResult} />}
        <div className="top-actions">
          <GlobalControls
            key={daemonGeneration.current}
            daemonGeneration={daemonGeneration}
            stats={stats}
            daemonOffline={session?.connected === false}
            torrents={torrents}
            selectedCount={selectedCount}
            actionBusy={actionBusy}
            onTorrentAction={onTorrentAction}
            onFeedback={onFeedback}
            onError={onError}
            onRefresh={onRefresh}
            onOpenConnections={() => setConnectionsOpen(true)}
          />
          <ThemeMenu theme={theme} setTheme={setTheme} />
          <button
            className="icon-button mobile-preferences"
            onClick={onPreferences}
            aria-haspopup="dialog"
            aria-label="Open Deluge Preferences"
          >
            <Settings2 size={18} />
          </button>
          <AccountMenu session={session} onLogout={disconnect} onError={onError} />
        </div>
        <div className="mobile-stats">
          <span>
            <ArrowDown size={13} />
            {rate(stats.download_rate)}
          </span>
          <span>
            <ArrowUp size={13} />
            {rate(stats.upload_rate)}
          </span>
        </div>
      </header>
      {connectionsOpen && viewportOverlayHost &&
        createPortal(
          <ConnectionManagerModal
            onClose={() => setConnectionsOpen(false)}
            onChanging={onConnectionChanging}
            onChanged={onConnectionChanged}
          />,
          viewportOverlayHost,
        )}
    </>
  );
}
function Progress({ value, state, theme }) {
  const known = knownProgress(value);
  const progress = known ?? 0;
  const label = formatProgress(known);
  const potionId = useId();
  return (
    <div className="progress-wrap">
      <div className="progress-track" role="progressbar" aria-label="Transfer progress" aria-valuemin={0} aria-valuemax={100} aria-valuenow={known ?? undefined} aria-valuetext={known === null ? 'Unknown' : label}>
        <div
          className={`progress-bar ${stateKey(state)}${progress >= 100 ? ' complete' : ''}`}
          style={{
            width: `${progress}%`,
          }}
        />
        {theme === 'forest' && <ForestProgress progress={progress} state={stateKey(state)} id={`${potionId}-forest`} />}
        {theme === 'independence' && <USAFlagProgress progress={progress} id={`${potionId}-usa`} />}
        {theme === 'matrix' && <MatrixCodeProgress progress={progress} state={stateKey(state)} id={`${potionId}-matrix`} />}
        {theme !== 'forest' && CORE_THEMES[theme] && <CoreProgress theme={theme} progress={progress} state={stateKey(state)} id={`${potionId}-core`} />}
        {theme === 'halloween' && (<svg className="potion-vial" viewBox="0 0 160 32" preserveAspectRatio="none" aria-hidden="true">
          <defs>
            <clipPath id={`${potionId}-inside`}>
              <path d="M22 11H133C137 11 138 6 145 6C152 6 156 10 156 16S152 26 145 26C138 26 137 21 133 21H22Z" />
            </clipPath>
            <linearGradient id={`${potionId}-glass`} x2="0" y2="1">
              <stop stopColor="#e0e0e0" stopOpacity=".8" />
              <stop offset=".45" stopColor="#737373" stopOpacity=".7" />
              <stop offset="1" stopColor="#b6b6b6" stopOpacity=".8" />
            </linearGradient>
            <linearGradient id={`${potionId}-liquid`} x2="0" y2="1">
              <stop stopColor="#ffd779" />
              <stop offset=".45" stopColor="#f7a52e" />
              <stop offset="1" stopColor="#ba4f13" />
            </linearGradient>
          </defs>
          <path d="M17 8H132C137 8 137 3 145 3C154 3 159 8 159 16S154 29 145 29C137 29 137 24 132 24H17Z" fill="#252525" stroke={`url(#${potionId}-glass)`} strokeWidth="1.5" />
          <g clipPath={`url(#${potionId}-inside)`}>
            <rect x="22" y="6" width={134 * progress / 100} height="20" fill={`url(#${potionId}-liquid)`} />
            {progress > 0 && <path d={`M22 12H${Math.min(133, 22 + 134 * progress / 100)}`} stroke="#ffe5a1" strokeOpacity=".65" />}
          </g>
          <path d="M23 9H132C138 9 140 5 145 5C149 5 152 7 153 9" fill="none" stroke="#f0f0f0" strokeOpacity=".55" strokeWidth="1" strokeLinecap="round" />
          <path d="M23 23H132C137 23 140 27 145 27" fill="none" stroke="#9c9c9c" strokeOpacity=".5" strokeWidth="1" />
          <rect x="3" y="10" width="12" height="12" rx="2" fill="#805029" stroke="#b88648" strokeWidth="1" />
          <path d="M6 12V20M10 12V20" stroke="#d2a365" strokeOpacity=".35" />
          <rect x="14" y="7" width="7" height="18" rx="2" fill="#353535" stroke={`url(#${potionId}-glass)`} strokeWidth="1.2" />
          <path d="M16 9V22" stroke="#e6e6e6" strokeOpacity=".65" />
        </svg>)}
        {theme === 'christmas' && (<svg className="candy-cane" viewBox="0 0 160 32" preserveAspectRatio="none" aria-hidden="true">
          <defs>
            <pattern id={`${potionId}-candy-stripes`} patternUnits="userSpaceOnUse" width="12" height="12" patternTransform="rotate(35)">
              <rect width="12" height="12" fill="#fff5e9" />
              <rect width="5" height="12" fill="#d93443" />
            </pattern>
          </defs>
          <path d="M7 23H139C157 23 157 7 143 7H134" fill="none" stroke="#675553" strokeWidth="10" strokeLinecap="round" />
          {progress > 0 && <path
            className="candy-cane-fill"
            d="M7 23H139C157 23 157 7 143 7H134"
            pathLength="100"
            fill="none"
            stroke={`url(#${potionId}-candy-stripes)`}
            strokeWidth="10"
            strokeLinecap={progress >= 100 ? 'round' : 'butt'}
            strokeDasharray={`${progress} 100`}
          />}
          <path d="M7 20H139C152 20 152 8 143 8H135" fill="none" stroke="#ffffff" strokeOpacity=".35" strokeWidth="1.2" strokeLinecap="round" />
        </svg>)}
      </div>
      <span aria-hidden="true">{label}</span>
    </div>
  );
}
const COLUMN_PRESETS = [
  ['Essentials', ['state', 'progress', 'download', 'upload', 'eta']],
  ['Downloading', ['state', 'size', 'progress', 'download', 'eta', 'seeds', 'peers', 'queue']],
  ['Seeding', ['state', 'size', 'upload', 'uploaded', 'ratio', 'peers', 'seedingTime']],
  ['All columns', null],
];

function ColumnChooser({ columns, visibility, onToggle, onClose, onReset, customized, onPreset, fetchIcons, onFetchIcons }) {
  const overlayHost = useViewportOverlayHost();
  const dialogRef = useRef(null);
  const [undoReset, setUndoReset] = useState(null);
  const [undoPreset, setUndoPreset] = useState(null);
  const [iconWarning, setIconWarning] = useState('');
  useModalFocus(dialogRef);
  useDialogDismiss(onClose, dialogRef);
  const visibleCount = columns.filter(({ key }) => visibility[key]).length;
  return createPortal(
    <div
      className="modal-backdrop column-chooser-backdrop"
      onMouseDown={(event) => event.target === event.currentTarget && onClose()}
    >
      <section
        ref={dialogRef}
        className="column-chooser-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="column-chooser-title"
      >
        <header className="column-chooser-head">
          <div>
            <span>TABLE LAYOUT</span>
            <h2 id="column-chooser-title">Choose columns</h2>
          </div>
          <button
            className="icon-button"
            onClick={onClose}
            aria-label="Close column chooser"
          >
            <X size={22} />
          </button>
        </header>
        <div className="column-chooser-content">
          <p>
            {visibleCount} of {columns.length} optional columns shown. To change
            their order, drag a heading or focus it and press Shift with the left or right arrow key.
          </p>
          <div className="column-presets" role="group" aria-label="Column presets">
            {COLUMN_PRESETS.map(([label, keys]) => (
              <button type="button" key={label}
                aria-pressed={columns.every(({ key }) => visibility[key] === (!keys || keys.includes(key)))}
                onClick={() => {
                  setUndoReset(null);
                  setUndoPreset(previous => previous || visibility);
                  onPreset(Object.fromEntries(columns.map(({ key }) => [key, !keys || keys.includes(key)])));
                }}
              >{label}</button>
            ))}
          </div>
          <div
            className="column-chooser-options"
            role="group"
            aria-label="Column visibility"
          >
            {columns.map(({ key, label }) => (
              <label key={key}>
                <input
                  type="checkbox"
                  checked={visibility[key]}
                  onChange={() => { setUndoReset(null); setUndoPreset(null); onToggle(key); }}
                />
                <span>{label}</span>
              </label>
            ))}
          </div>
          <label className="tracker-icon-option">
            <input type="checkbox" checked={fetchIcons} aria-label="Fetch tracker icons"
              aria-describedby="tracker-icon-notice" onChange={event => {
                const enabled = event.target.checked;
                const saved = onFetchIcons(enabled);
                setIconWarning(saved ? '' : enabled
                  ? 'Browser storage is blocked. Icons are enabled only in this tab.'
                  : 'Icons are off in this tab. Browser storage is blocked, so your old setting may return after a reload.');
              }} />
            <span>
              <strong>Fetch tracker icons</strong>
              <small id="tracker-icon-notice">This browser contacts tracker sites directly over HTTPS. They can see your IP address and Deck’s site address.</small>
              {iconWarning && <small role="alert">{iconWarning}</small>}
            </span>
          </label>
        </div>
        <footer className="column-chooser-foot">
          <span aria-live="polite">{undoPreset
            ? <button className="secondary-button" type="button" aria-label="Undo preset" onClick={() => { onPreset(undoPreset); setUndoPreset(null); }}>Undo preset</button>
            : undoReset ? 'Default order, widths and columns restored.' : 'Wide and stacked widths are saved separately.'}</span>
          <div className="column-chooser-actions">
            <button className="secondary-button" aria-label={undoReset ? 'Undo reset' : 'Reset layout'} disabled={!customized && !undoReset} onClick={() => {
              if (undoReset) { undoReset(); setUndoReset(null); }
              else { setUndoPreset(null); const restore = onReset(); setUndoReset(() => restore); }
            }}>{undoReset ? 'Undo reset' : 'Reset layout'}</button>
            <button className="primary-button" onClick={onClose} aria-label="Done">Done</button>
          </div>
        </footer>
      </section>
    </div>,
    overlayHost,
  );
}
const TABLE_COLUMN_ORDER = [
  'name',
  'state',
  'size',
  'progress',
  'download',
  'upload',
  'eta',
  'ratio',
  'seeds',
  'peers',
  'seedingTime',
  'uploaded',
  'added',
  'tracker',
  'queue',
  'downloadLimit',
  'uploadLimit',
  'ratioLimit',
  'finished',
];
// Shared default columns stay consistent across palettes; Terminal keeps its
// own compact widths and separate stored preferences.
const TABLE_LAYOUT_VERSION = '2026-09-content-aware-columns';
const COLUMN_DEFAULTS_VERSION = '2026-10-requested-default-columns';
const DEFAULT_COLUMN_VISIBILITY = {
  state: true,
  progress: true,
  size: true,
  ratio: true,
  download: true,
  upload: true,
  eta: true,
  seeds: true,
  peers: true,
  added: false,
  seedingTime: true,
  uploaded: false,
  tracker: false,
  queue: false,
  downloadLimit: false, uploadLimit: false, ratioLimit: false, finished: false,
};
// These are only the first-paint fallbacks. Once the table is mounted every
// data column is measured from its real header and cell content. Each column,
// including Torrent, can then be resized and reset independently.
const AUTO_COLUMN_FALLBACKS = {
  name: 360,
  state: 104,
  progress: 154,
  size: 78,
  ratio: 68,
  download: 104,
  upload: 96,
  eta: 68,
  seeds: 88,
  peers: 88,
  added: 104,
  seedingTime: 116,
  tracker: 150,
  queue: 70,
  uploaded: 100,
  downloadLimit: 108, uploadLimit: 96, ratioLimit: 84, finished: 136,
};
const MIN_COLUMN_WIDTHS = {
  name: 220,
  state: 84,
  progress: 142,
  size: 68,
  ratio: 62,
  download: 92,
  upload: 84,
  eta: 58,
  seeds: 72,
  peers: 72,
  added: 88,
  seedingTime: 104,
  tracker: 112,
  queue: 60,
  uploaded: 80,
  downloadLimit: 78, uploadLimit: 78, ratioLimit: 68, finished: 86,
};
const MAX_COLUMN_WIDTHS = {
  name: 720,
  state: 170,
  progress: 188,
  size: 116,
  ratio: 92,
  download: 142,
  upload: 142,
  eta: 118,
  seeds: 132,
  peers: 132,
  added: 142,
  seedingTime: 158,
  tracker: 240,
  queue: 92,
  uploaded: 160,
  downloadLimit: 142, uploadLimit: 142, ratioLimit: 112, finished: 160,
};
// The checkbox and actions tracks use the same dimensions in both layouts.
const CHECK_WIDTH = 32;
const ACTIONS_WIDTH = 36;
const clampColumnWidth = (key, width) =>
  Math.min(
    MAX_COLUMN_WIDTHS[key],
    Math.max(MIN_COLUMN_WIDTHS[key], Math.round(width)),
  );
const hasCurrentTableLayout = (theme) =>
  localStorage.getItem(['terminal', 'darkhand'].includes(theme) ? `deck-${theme}-table-layout-version` : 'deck-table-layout-version') === TABLE_LAYOUT_VERSION;
const hasCurrentColumnDefaults = (theme) =>
  localStorage.getItem(['terminal', 'darkhand'].includes(theme) ? `deck-${theme}-column-defaults-version` : 'deck-column-defaults-version') === COLUMN_DEFAULTS_VERSION;
const TABLE_COLUMN_LABELS = {
  name: 'Torrent',
  state: 'State',
  progress: 'Progress',
  size: 'Size',
  download: 'Download',
  upload: 'Upload',
  eta: 'ETA',
  ratio: 'Ratio',
  seeds: 'Seeds',
  peers: 'Peers',
  added: 'Added',
  seedingTime: 'Seeding time',
  tracker: 'Tracker',
  queue: 'Queue',
  uploaded: 'Uploaded',
  downloadLimit: 'Download limit',
  uploadLimit: 'Upload limit',
  ratioLimit: 'Max ratio',
  finished: 'Finished',
};
const COMPACT_COLUMN_LABELS = {
  progress: 'Done',
  download: 'Down',
  upload: 'Up',
  seedingTime: 'Seed time',
};
const DARKHAND_COLUMN_LABELS = { name: 'Name', download: 'Down speed', upload: 'Up speed', queue: '#' };
const RATE_COLUMN_LABELS = { download: '↓ Download', upload: '↑ Upload' };
const TABLE_SORT_KEYS = {
  name: 'name',
  state: 'state',
  progress: 'progress',
  size: 'total_size',
  download: 'download_payload_rate',
  upload: 'upload_payload_rate',
  eta: 'eta',
  ratio: 'ratio',
  seeds: 'total_seeds',
  peers: 'total_peers',
  added: 'time_added',
  seedingTime: 'seeding_time',
  tracker: 'tracker_host',
  queue: 'queue',
  uploaded: 'total_uploaded',
  downloadLimit: 'max_download_speed',
  uploadLimit: 'max_upload_speed',
  ratioLimit: 'stop_ratio',
  finished: 'completed_time',
};

const SORT_LABELS = Object.fromEntries(Object.entries(TABLE_SORT_KEYS).map(([column, key]) => [key, TABLE_COLUMN_LABELS[column]]));
// The first rate sort brings busy transfers into view, even in a mostly idle library.
const initialSort = key => ({ key, direction: ['download_payload_rate', 'upload_payload_rate'].includes(key) ? -1 : 1 });

const MOBILE_QUERY = '(max-width:760px), (max-width:950px) and (max-height:540px)';
const COMPACT_TRANSFER_QUERY = '(max-width:760px), (max-height:540px)';
function useViewportQuery(mediaQuery, restoreFocus) {
  const [matches, setMatches] = useState(() => window.matchMedia?.(mediaQuery)?.matches ?? window.innerWidth <= 760);
  useEffect(() => {
    const query = window.matchMedia?.(mediaQuery);
    const update = () => {
      const control = document.activeElement;
      const row = restoreFocus && control?.closest('[data-virtual-hash]');
      if (row) restoreFocus.current = { hash: row.dataset.virtualHash, selector: rowControlSelector(control) };
      setMatches(query?.matches ?? window.innerWidth <= 760);
    };
    if (query?.addEventListener) query.addEventListener('change', update);
    else if (query?.addListener) query.addListener(update);
    else window.addEventListener('resize', update);
    update();
    return () => {
      if (query?.removeEventListener) query.removeEventListener('change', update);
      else if (query?.removeListener) query.removeListener(update);
      else window.removeEventListener('resize', update);
    };
  }, [mediaQuery, restoreFocus]);
  return matches;
}

function useMobileLayout(restoreFocus) {
  return useViewportQuery(MOBILE_QUERY, restoreFocus);
}

function useTransferViewport(ref, enabled, revealInput = false) {
  useLayoutEffect(() => {
    const viewport = window.visualViewport;
    const element = ref.current;
    if (!enabled || !viewport || !element) return;
    const scroller = revealInput && element.querySelector('[data-keyboard-scroll]');
    const revealField = () => {
      const field = document.activeElement;
      if (!element.contains(field) || !field.matches('input,textarea')) return;
      const rect = field.getBoundingClientRect();
      if (scroller && scroller.contains(field)) {
        const bounds = scroller.getBoundingClientRect();
        const top = Math.max(viewport.offsetTop, bounds.top) + 3;
        const bottom = Math.min(viewport.offsetTop + viewport.height, bounds.bottom) - 3;
        if (rect.top < top) scroller.scrollTop += rect.top - top;
        else if (rect.bottom > bottom) scroller.scrollTop += rect.bottom - bottom;
      } else if (rect.top < viewport.offsetTop || rect.bottom > viewport.offsetTop + viewport.height) {
        field.scrollIntoView({ block: 'nearest', inline: 'nearest' });
      }
    };
    // Container queries can resize the header and footer a frame after the
    // keyboard event. Keep the focused field inside the final scrollport.
    const observer = scroller ? new ResizeObserver(revealField) : null;
    if (scroller) observer.observe(scroller);
    let frame;
    const update = () => {
      element.style.setProperty('--transfer-viewport-top', `${Math.round(viewport.offsetTop)}px`);
      element.style.setProperty('--transfer-viewport-height', `${Math.round(viewport.height)}px`);
      if (revealInput) {
        cancelAnimationFrame(frame);
        frame = requestAnimationFrame(revealField);
      }
    };
    update();
    viewport.addEventListener('resize', update);
    viewport.addEventListener('scroll', update);
    return () => {
      observer?.disconnect();
      cancelAnimationFrame(frame);
      viewport.removeEventListener('resize', update);
      viewport.removeEventListener('scroll', update);
      element.style.removeProperty('--transfer-viewport-top');
      element.style.removeProperty('--transfer-viewport-height');
    };
  }, [enabled, ref, revealInput]);
}

function TransferActionBackdrop({ children, onMouseDown }) {
  const backdropRef = useRef(null);
  const compact = useViewportQuery(COMPACT_TRANSFER_QUERY);
  useTransferViewport(backdropRef, compact);
  return <div ref={backdropRef} className="modal-backdrop transfer-backdrop transfer-action-backdrop" onMouseDown={onMouseDown}>
    {children}
  </div>;
}

function SelectAllTorrents({ torrents, selected, setSelected }) {
  const allSelected = torrents.length > 0 && selected.size === torrents.length;
  const mixed = selected.size > 0 && !allSelected;
  const ref = useRef(null);
  useLayoutEffect(() => {
    ref.current.indeterminate = mixed;
  }, [mixed]);
  return (
    <input
      ref={ref}
      type="checkbox"
      aria-label="Select all filtered torrents"
      aria-keyshortcuts="Control+A Meta+A Escape"
      checked={allSelected}
      disabled={!torrents.length}
      onChange={() => setSelected(allSelected ? new Set() : new Set(torrents.map(torrent => torrent.hash)))}
    />
  );
}

function LibraryEmptyState({ query, filter, librarySize, refreshError, onClearSearch, onShowAll, onAdd, onRetry }) {
  let title = 'Your library is empty';
  let description = 'Add a .torrent file, magnet link, or URL to start your first transfer.';
  let label = 'Add torrent';
  let action = onAdd;
  let Icon = Download;
  let ActionIcon = Plus;
  if (!librarySize && refreshError) {
    title = 'Waiting for your library';
    description = 'Your torrents will appear when Deluge reconnects.';
    label = 'Retry connection';
    action = onRetry;
    Icon = WifiOff;
    ActionIcon = RefreshCw;
  } else if (librarySize && query) {
    title = 'No matching torrents';
    description = 'Try a name, hash, or tracker. Narrow results with state:queued or path:movies.';
    label = 'Clear search';
    action = onClearSearch;
    Icon = Search;
    ActionIcon = X;
  } else if (librarySize && filter !== 'all') {
    title = `No ${filter} torrents`;
    description = `Your library contains ${librarySize} ${librarySize === 1 ? 'torrent' : 'torrents'}.`;
    label = 'Show all torrents';
    action = onShowAll;
    Icon = ListFilter;
    ActionIcon = LayoutDashboard;
  }
  return (
    <>
      <div className="empty-icon" aria-hidden="true"><Icon size={22} /></div>
      <h3>{title}</h3>
      <p>{description}</p>
      <button className="secondary-button" aria-haspopup={action === onAdd ? 'dialog' : undefined} onClick={action}><ActionIcon size={16} />{label}</button>
    </>
  );
}

function MobileTorrentList({ torrents, theme, selected, setSelected, selectRow, extendRange, onSelectionKey, onOpen, onMenu, menuHash, loading, emptyState, sort, setSort, restoreFocus, firstResult }) {
  const listRef = useRef(null);
  const rows = useWindowedRows(torrents, { listRef, restoreFocus, firstResult, enabled: !loading, estimate: 120, resetKey: `${theme}:${sortIdentity(sort)}` });
  return (
    <section className="mobile-transfers" aria-label="Torrent list" onKeyDown={onSelectionKey}>
      <div className="mobile-list-toolbar">
        <label className="mobile-select-all"><SelectAllTorrents torrents={torrents} selected={selected} setSelected={setSelected} />{selected.size ? `${selected.size} selected` : `${torrents.length} torrents`}</label>
        <label className="mobile-sort">Sort<select aria-label="Sort torrents" value={sort.key} onChange={e => setSort(initialSort(e.target.value))}>
          <option value="queue">Queue</option>
          {Object.entries(TABLE_SORT_KEYS).filter(([key]) => key !== 'queue').map(([key, value]) =>
            <option key={key} value={value}>{key === 'name' ? 'Name' : TABLE_COLUMN_LABELS[key]}</option>
          )}
        </select></label>
        <button className="mobile-sort-direction" aria-label={sort.direction === 1 ? 'Sort descending' : 'Sort ascending'} onClick={() => setSort(s => ({ ...s, direction: -s.direction }))}>{sort.direction === 1 ? <ArrowDown size={16} /> : <ArrowUp size={16} />}</button>
      </div>
      {loading ? <p className="mobile-list-empty" role="status">Loading torrents…</p> : torrents.length ? <ul className="mobile-transfer-list" ref={listRef} role="list" onFocusCapture={rows.handleFocus} onBlurCapture={rows.handleBlur}>
        {rows.slots.map(slot => {
          if (slot.type === 'spacer') return <React.Fragment key={slot.key}><li className="virtual-spacer" aria-hidden="true" style={{ height: slot.height }} />{slot.parity === 0 && <li className="virtual-spacer" aria-hidden="true" style={{ height: 0 }} />}</React.Fragment>;
          const index = slot.index, t = torrents[index];
          const downloadRate = transferRate(t.download_payload_rate);
          const uploadRate = transferRate(t.upload_payload_rate);
          const size = formatBytes(t.total_size);
          const ratio = formatShareRatio(t.ratio);
          const remaining = eta(t.eta);
          const progress = knownProgress(t.progress) === null ? 'Progress unknown' : `${formatProgress(t.progress)} complete`;
          return <li data-virtual-index={index} data-virtual-hash={t.hash} key={t.hash} aria-posinset={index + 1} aria-setsize={torrents.length} onKeyDown={event => rows.handleRowKey(event, index, '.mobile-transfer-open', extendRange)} className={`mobile-transfer ${selected.has(t.hash) ? 'selected' : ''}`}>
          <label className="mobile-row-select"><input type="checkbox" aria-label={`Select ${t.name}`} aria-keyshortcuts="Shift+ArrowUp Shift+ArrowDown Shift+Home Shift+End" checked={selected.has(t.hash)} onChange={event => selectRow(index, event)} /></label>
          <button className="mobile-transfer-open" aria-haspopup="dialog" aria-label={`Open details for ${t.name}`} aria-description={`${t.state}, ${progress}. Size ${size}. ${describeShareRatio(ratio)}. ETA ${remaining === '—' ? 'unavailable' : remaining}. Download ${downloadRate}. Upload ${uploadRate}.`} onClick={() => onOpen(t)}>
            <strong className="mobile-transfer-name" dir="auto">{t.name}</strong>
            <span className="mobile-transfer-meta"><span className={`state-badge ${stateKey(t.state)}`}><i />{t.state}</span><span>{size}</span><span>Ratio {ratio}</span></span>
            <Progress value={t.progress} state={t.state} theme={theme} />
            <span className="mobile-transfer-rates">
              <span title="Download rate"><ArrowDown aria-hidden="true" />{downloadRate}</span>
              <span title="Upload rate"><ArrowUp aria-hidden="true" />{uploadRate}</span>
              <span title="Estimated time remaining"><Clock3 aria-hidden="true" />{remaining}</span>
            </span>
          </button>
          <button className="row-menu mobile-row-menu" aria-haspopup="dialog" aria-expanded={menuHash === t.hash} aria-label={`Actions for ${t.name}`} onClick={event => onMenu(t, event)}><MoreHorizontal size={19} /></button>
        </li>; })}
      </ul> : <div className="mobile-list-empty library-empty">{emptyState}</div>}
    </section>
  );
}

const COLUMN_MEASURE_ROWS = 16;
const emptyWidths = {};
const limitText = {
  downloadLimit: torrent => speedLimitText(torrent.max_download_speed),
  uploadLimit: torrent => speedLimitText(torrent.max_upload_speed),
  ratioLimit: ratioLimitText,
};
const measurementText = {
  ...limitText,
  name: torrent => torrent.name,
  state: torrent => torrent.state,
  size: torrent => formatBytes(torrent.total_size),
  progress: torrent => formatProgress(torrent.progress),
  download: torrent => transferRate(torrent.download_payload_rate),
  upload: torrent => transferRate(torrent.upload_payload_rate),
  eta: torrent => eta(torrent.eta),
  ratio: torrent => formatShareRatio(torrent.ratio),
  seeds: torrent => swarmCount(torrent.num_seeds, torrent.total_seeds, true),
  peers: torrent => swarmCount(torrent.num_peers, torrent.total_peers, true),
  added: torrent => torrent.time_added ? '00 September 0000, 00:00' : '—',
  seedingTime: torrent => elapsedTime(torrent.seeding_time),
  tracker: torrent => `${torrent.tracker_status || ''} ${torrent.tracker_host || ''}`,
  queue: torrent => queueRank(torrent) === Number.MAX_SAFE_INTEGER ? '—' : queueRank(torrent) + 1,
  uploaded: torrent => formatBytes(torrent.total_uploaded),
  finished: torrent => torrent.completed_time ? '00 September 0000, 00:00' : '—',
};
function columnMeasureKey(sample, visibleColumns) {
  // Changes to the shape of a number can affect the layout. New digits within
  // the same format and unrendered RPC fields do not need another layout probe.
  return JSON.stringify(visibleColumns.map(column => sample.map(torrent => {
    const text = String(measurementText[column](torrent) ?? '');
    return ['name', 'state', 'tracker'].includes(column) ? text : text.replace(/\d/g, '0');
  })));
}

function TorrentTable({
  sort, setSort,
  torrents,
  mobile,
  viewKey,
  restoreFocus,
  firstResult,
  selectionHistory,
  theme,
  selected,
  setSelected,
  onOpen,
  onMenu,
  menuHash,
  loading,
  emptyState,
}) {
  const [columnMenuOpen, setColumnMenuOpen] = useState(false);
  const [fetchIcons, setFetchIcons] = useState(() => localStorage.getItem(trackerIconPreference) === 'true');
  const [draggingColumn, setDraggingColumn] = useState(null);
  const visibilityKey = ['terminal', 'valentine', 'halloween', 'darkhand'].includes(theme)
    ? `deck-${theme}-column-visibility` : 'deck-column-visibility';
  const readVisibility = () => {
    if (!hasCurrentColumnDefaults(theme)) return DEFAULT_COLUMN_VISIBILITY;
    try {
      return savedColumnVisibility(JSON.parse(localStorage.getItem(visibilityKey)), DEFAULT_COLUMN_VISIBILITY);
    } catch {
      return DEFAULT_COLUMN_VISIBILITY;
    }
  };
  const [columnVisibility, setColumnVisibility] = useState(readVisibility);
  const tableRef = useRef(null);
  const bodyRef = useRef(null);
  const scrollRef = useRef(null);
  useLayoutEffect(() => {
    if (scrollRef.current) scrollRef.current.scrollTop = 0;
  }, [viewKey]);
  const [autoColumnWidths, setAutoColumnWidths] = useState(
    AUTO_COLUMN_FALLBACKS,
  );
  const readWidths = () => {
    if (!hasCurrentTableLayout(theme)) return {};
    try {
      return savedColumnWidths(JSON.parse(localStorage.getItem(tableStorageKey(theme, 'widths'))), TABLE_COLUMN_ORDER);
    } catch {
      return {};
    }
  };
  const [columnWidths, setWideWidths] = useState(readWidths);
  const bandedKey = tableStorageKey(theme, 'banded-widths');
  const readBandedWidths = () => {
    try {
      return savedBandedWidths(JSON.parse(localStorage.getItem(bandedKey)), TABLE_COLUMN_ORDER);
    } catch { return {}; }
  };
  const [bandedWidths, setBandedWidths] = useState(readBandedWidths);
  const readOrder = () => {
    if (!hasCurrentColumnDefaults(theme)) return TABLE_COLUMN_ORDER;
    try {
      return savedColumnOrder(JSON.parse(localStorage.getItem(tableStorageKey(theme, 'order'))), TABLE_COLUMN_ORDER);
    } catch {
      return TABLE_COLUMN_ORDER;
    }
  };
  const [columnOrder, setColumnOrder] = useState(readOrder);
  useEffect(() => {
    const changed = event => {
      if (event.key === null || event.key === trackerIconPreference)
        setFetchIcons(localStorage.getItem(trackerIconPreference) === 'true');
      if (event.key === null || event.key === visibilityKey) setColumnVisibility(readVisibility());
      if (event.key === null || event.key === tableStorageKey(theme, 'widths')) setWideWidths(readWidths());
      if (event.key === null || event.key === bandedKey) setBandedWidths(readBandedWidths());
      if (event.key === null || event.key === tableStorageKey(theme, 'order')) setColumnOrder(readOrder());
    };
    window.addEventListener('storage', changed);
    return () => window.removeEventListener('storage', changed);
  }, [theme, visibilityKey, bandedKey]);
  useEffect(() => {
    localStorage.setItem(visibilityKey, JSON.stringify(columnVisibility));
  }, [columnVisibility, visibilityKey]);
  useEffect(() => {
    localStorage.setItem(tableStorageKey(theme, 'widths'), JSON.stringify(columnWidths));
  }, [columnWidths, theme]);
  useEffect(() => {
    localStorage.setItem(bandedKey, JSON.stringify(bandedWidths));
  }, [bandedKey, bandedWidths]);
  useEffect(() => {
    localStorage.setItem(tableStorageKey(theme, 'order'), JSON.stringify(columnOrder));
  }, [columnOrder, theme]);
  useEffect(() => {
    localStorage.setItem(['terminal', 'darkhand'].includes(theme) ? `deck-${theme}-table-layout-version` : 'deck-table-layout-version', TABLE_LAYOUT_VERSION);
  }, [theme]);
  useEffect(() => {
    localStorage.setItem(['terminal', 'darkhand'].includes(theme) ? `deck-${theme}-column-defaults-version` : 'deck-column-defaults-version', COLUMN_DEFAULTS_VERSION);
  }, [theme]);
  useEffect(() => {
    const close = () => setColumnMenuOpen(false);
    window.addEventListener('deluge-deck:close-popovers', close);
    return () =>
      window.removeEventListener('deluge-deck:close-popovers', close);
  }, []);
  const toggleSort = (key) =>
    setSort((current) =>
      current.key === key
        ? { ...current, direction: current.direction * -1 }
        : initialSort(key),
    );
  const toggleSecondary = key => setSort(current => {
    const { key: primary, direction, thenBy } = current;
    if (key === primary) return { key, direction };
    return { ...current, thenBy: key === thenBy?.key ? { key, direction: -thenBy.direction } : initialSort(key) };
  });
  const toggleColumn = (key) =>
    setColumnVisibility((current) => ({ ...current, [key]: !current[key] }));
  const moveColumn = (source, target) => {
    if (!source || !target || source === 'name' || target === 'name' || source === target) return;
    setColumnOrder((current) => {
      const targetIndex = current.indexOf(target);
      if (targetIndex < 0 || !current.includes(source)) return current;
      const next = current.filter((key) => key !== source);
      next.splice(targetIndex, 0, source);
      return next;
    });
  };
  const toggleColumnMenu = () => {
    if (!columnMenuOpen) signalPopover('columns');
    setColumnMenuOpen((open) => !open);
  };
  const visibleColumns = useMemo(() => columnOrder.filter(
    (key) => key === 'name' || columnVisibility[key],
  ), [columnOrder, columnVisibility]);
  const sortLibrary = useMemo(createTorrentSorter, []);
  const sortedTorrents = useMemo(
    () => sortLibrary(torrents, sort),
    [torrents, sort, sortLibrary],
  );
  const handleSelectionKey = event => {
    if (event.defaultPrevented || event.shiftKey || event.altKey || event.nativeEvent.isComposing ||
        !event.target.closest('[data-virtual-index], .check-cell, .mobile-select-all')) return;
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'a') {
      event.preventDefault();
      event.stopPropagation();
      if (selected.size !== torrents.length) setSelected(new Set(torrents.map(torrent => torrent.hash)));
    } else if (event.key === 'Escape' && !event.ctrlKey && !event.metaKey && selected.size) {
      event.preventDefault();
      event.stopPropagation();
      setSelected(new Set());
    }
  };
  useEffect(() => {
    if (selectionHistory.range?.selection !== selected) selectionHistory.range = null;
    if (!selected.size) selectionHistory.anchor = null;
  }, [selected, selectionHistory]);
  const extendRange = (from, to) => {
    const last = selectionHistory.range;
    const continuing = last && last.lead === sortedTorrents[from].hash && last.selection === selected &&
      last.viewKey === viewKey && last.sortKey === sortIdentity(sort);
    const anchor = continuing ? sortedTorrents.findIndex(row => row.hash === last.anchor) : from;
    const start = anchor < 0 ? from : anchor;
    const base = continuing && anchor >= 0 ? last.base : selected;
    const next = new Set(base);
    for (let index = Math.min(start, to); index <= Math.max(start, to); index++) next.add(sortedTorrents[index].hash);
    selectionHistory.anchor = sortedTorrents[start].hash;
    selectionHistory.range = {
      anchor: selectionHistory.anchor, lead: sortedTorrents[to].hash, base, selection: next,
      viewKey, sortKey: sortIdentity(sort),
    };
    setSelected(next);
  };
  const selectRow = (index, event) => {
    const checked = event.target.checked;
    const anchorIndex = event.nativeEvent.shiftKey && selected.size
      ? sortedTorrents.findIndex(torrent => torrent.hash === selectionHistory.anchor)
      : -1;
    const start = anchorIndex < 0 ? index : Math.min(anchorIndex, index);
    const end = anchorIndex < 0 ? index : Math.max(anchorIndex, index);
    selectionHistory.anchor = sortedTorrents[index].hash;
    setSelected(current => {
      const next = new Set(current);
      for (let row = start; row <= end; row++) {
        const hash = sortedTorrents[row].hash;
        if (checked) next.add(hash);
        else next.delete(hash);
      }
      return next;
    });
  };
  const rows = useWindowedRows(sortedTorrents, { listRef: bodyRef, scrollRef, restoreFocus, firstResult, enabled: !loading && !mobile, hasSelection: selected.size > 0, resetKey: `${theme}:${sortIdentity(sort)}` });
  const [tableAvailableWidth, setTableAvailableWidth] = useState(0);
  useLayoutEffect(() => {
    const container = scrollRef.current;
    if (!container) return;
    const measure = () => {
      const style = getComputedStyle(container);
      setTableAvailableWidth(container.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight));
    };
    const observer = new ResizeObserver(measure);
    observer.observe(container);
    measure();
    return () => observer.disconnect();
  }, [mobile, theme]);
  const tableDataWidth = Math.max(0, tableAvailableWidth - CHECK_WIDTH - ACTIONS_WIDTH);
  const bandCount = transferBands(visibleColumns, tableDataWidth);
  const layoutKey = [bandCount, ...visibleColumns].join('|');
  const profile = bandCount > 1 ? layoutKey : null;
  const setColumnWidths = useCallback(change => {
    if (!profile) return setWideWidths(change);
    setBandedWidths(current => updateBandedWidths(current, profile,
      typeof change === 'function' ? change(current[profile] || {}) : change));
  }, [profile]);
  const activeWidths = profile ? bandedWidths[profile] || emptyWidths : columnWidths;
  const [layoutWidths, startResize] = useColumnResize(activeWidths, setColumnWidths, layoutKey);
  const { bands, widths, resolvedColumnWidths, floors, resizeRoom, resizeColumn, resetColumn } = useMemo(
    () => transferLayout(visibleColumns, tableDataWidth, theme === 'terminal' ? terminalColumnWidths : autoColumnWidths, layoutWidths),
    [visibleColumns, tableDataWidth, theme, autoColumnWidths, layoutWidths],
  );
  const compactColumns = bands > 1 || tableDataWidth < 96 * visibleColumns.length;
  const themeLabels = theme === 'terminal' ? terminalColumnLabels : theme === 'darkhand' ? DARKHAND_COLUMN_LABELS : {};
  const columnHeading = (key) => {
    const width = resolvedColumnWidths[key];
    if (theme === 'terminal' && themeLabels[key]) return themeLabels[key];
    if (key === 'progress' && width < 58) return '%';
    if (key === 'downloadLimit' && width < 128) return '↓ Limit';
    if (key === 'uploadLimit' && width < 112) return '↑ Limit';
    if (key === 'ratioLimit' && width < 70) return 'R. cap';
    if (key === 'finished' && width < 66) return 'End';
    if (key === 'queue' && width < 58) return '#';
    if (key === 'uploaded' && width < 78) return 'Sent';
    if (key === 'tracker' && width < 65) return 'Host';
    if (key === 'seedingTime' && width < 90) return 'Seeded';
    if (key === 'download' || key === 'upload') {
      const shortRates = Math.min(resolvedColumnWidths.download ?? Infinity, resolvedColumnWidths.upload ?? Infinity) < 102;
      if (shortRates) return COMPACT_COLUMN_LABELS[key];
    }
    if (COMPACT_COLUMN_LABELS[key] && width < (key === 'progress' ? 80 : 100)) return COMPACT_COLUMN_LABELS[key];
    return themeLabels[key] || RATE_COLUMN_LABELS[key] || TABLE_COLUMN_LABELS[key];
  };

  const measureKey = useMemo(
    () => {
      if (mobile || theme === 'terminal') return '';
      // The probe reads mounted rows, which need not start at library index
      // zero after a long scroll, a filter change or a keyboard jump.
      const sample = [];
      for (const slot of rows.slots) {
        if (slot.type === 'row') sample.push(sortedTorrents[slot.index]);
        if (sample.length === COLUMN_MEASURE_ROWS) break;
      }
      return columnMeasureKey(sample, visibleColumns);
    },
    [sortedTorrents, visibleColumns, mobile, theme, rows.slots],
  );
  // An intrinsic probe avoids measuring assigned widths and bounds the amount
  // of HTML copied even when a non-virtual table contains hundreds of rows.
  useLayoutEffect(() => {
    const table = tableRef.current;
    if (!table || mobile || loading || theme === 'terminal') return undefined;
    let cancelled = false;
    let frame = 0;
    const measure = () => {
      if (cancelled || !table.isConnected) return;
      const clone = table.cloneNode(false);
      clone.removeAttribute('style');
      clone.setAttribute('aria-hidden', 'true');
      clone.appendChild(table.tHead.cloneNode(true));
      const body = clone.createTBody();
      const rows = table.tBodies[0].querySelectorAll('[data-virtual-index]');
      for (let index = 0; index < Math.min(rows.length, COLUMN_MEASURE_ROWS); index += 1)
        body.appendChild(rows[index].cloneNode(true));
      clone.classList.add('column-measure-table');
      clone.querySelectorAll('th[data-column]').forEach((header) => {
        header.style.width = 'auto';
      });
      table.parentElement.appendChild(clone);
      const measured = {};
      visibleColumns.forEach((key) => {
        const header = clone.querySelector(`th[data-column="${key}"]`);
        if (header) {
          measured[key] = clampColumnWidth(
            key,
            Math.ceil(header.getBoundingClientRect().width) + 2,
          );
        }
      });
      clone.remove();
      setAutoColumnWidths((current) => {
        const changed = Object.entries(measured).some(
          ([key, width]) => current[key] !== width,
        );
        return changed ? { ...current, ...measured } : current;
      });
    };
    const schedule = () => {
      if (cancelled) return;
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(measure);
    };
    // Avoid content probes on every frame of a long virtual scroll.
    const timer = setTimeout(() => {
      schedule();
      if (document.fonts?.status === 'loading') document.fonts.ready.then(schedule);
    }, sortedTorrents.length > 200 ? 90 : 0);
    return () => {
      cancelled = true;
      clearTimeout(timer);
      cancelAnimationFrame(frame);
    };
  }, [loading, measureKey, visibleColumns, compactColumns, mobile, theme, sortedTorrents.length > 200]);
  const sortLabel = SORT_LABELS[sort.key];
  const secondLabel = sort.thenBy
    ? `then by ${SORT_LABELS[sort.thenBy.key]}, ${sort.thenBy.direction === 1 ? 'ascending' : 'descending'}` : '';
  const sortValue = (key) =>
    sort.key === key
      ? sort.direction === 1
        ? 'ascending'
        : 'descending'
      : 'none';
  if (mobile) return <MobileTorrentList torrents={sortedTorrents} theme={theme} selected={selected} setSelected={setSelected} selectRow={selectRow} extendRange={extendRange} onSelectionKey={handleSelectionKey} onOpen={onOpen} onMenu={onMenu} menuHash={menuHash} loading={loading} emptyState={emptyState} sort={sort} setSort={setSort} restoreFocus={restoreFocus} firstResult={firstResult} />;
  const renderCell = (key, torrent, Icon, index) => {
    if (key === 'name')
      return (
        <td key={key} className="name-cell" data-column={key}>
          <div className="name-content">
            {(!columnVisibility.state || resolvedColumnWidths.name >= 185) && (
              <div className={`state-icon ${stateKey(torrent.state)}`}>
                <Icon size={15} />
              </div>
            )}
            {torrent.tracker_host && <TrackerFavicon key={`${fetchIcons}:${torrent.tracker_host}`}
              host={torrent.tracker_host} fetchIcons={fetchIcons} />}
            <div className="torrent-name">
              <button
                className="torrent-open"
                aria-label={`Open details for ${torrent.name}`}
                aria-haspopup={theme === 'darkhand' ? undefined : 'dialog'}
                onClick={() => onOpen(torrent)}
              >
                <strong title={torrent.name} dir="auto">{torrent.name}</strong>
              </button>
            </div>
          </div>
        </td>
      );
    if (key === 'state')
      return (
        <td key={key} data-column={key}>
          <span className={`state-badge ${stateKey(torrent.state)}`}>
            <i />
            <span className="table-state-label" title={torrent.state}>{torrent.state}</span>
          </span>
        </td>
      );
    if (key === 'progress')
      return (
        <td key={key} data-column={key} className={resolvedColumnWidths.progress < (theme === 'darkhand' ? 52 : 90) ? 'stacked-progress' : undefined}>
          <Progress value={torrent.progress} state={torrent.state} theme={theme} />
        </td>
      );
    if (key === 'uploaded')
      return <td key={key} data-column={key}>{formatBytes(torrent.total_uploaded)}</td>;
    if (key === 'size')
      return <td key={key} data-column={key}>{formatBytes(torrent.total_size)}</td>;
    if (key === 'download')
      return (
        <td key={key} className="rate-cell down" data-column={key}>
          {transferRate(torrent.download_payload_rate)}
        </td>
      );
    if (key === 'upload')
      return (
        <td key={key} className="rate-cell up" data-column={key}>
          {transferRate(torrent.upload_payload_rate)}
        </td>
      );
    if (key === 'eta') return <td key={key} data-column={key}>{eta(torrent.eta)}</td>;
    if (key === 'ratio') {
      const ratio = formatShareRatio(torrent.ratio);
      return <td key={key} className="ratio-cell" data-column={key} aria-label={describeShareRatio(ratio)}>{ratio}</td>;
    }
    if (key === 'seeds')
      return (
        <td
          key={key}
          data-column={key}
        >{swarmCount(torrent.num_seeds, torrent.total_seeds, true)}</td>
      );
    if (key === 'peers')
      return (
        <td
          key={key}
          data-column={key}
        >{swarmCount(torrent.num_peers, torrent.total_peers, true)}</td>
      );
    if (key === 'downloadLimit' || key === 'uploadLimit' || key === 'ratioLimit') {
      const value = limitText[key](torrent);
      const description = value === '∞' ? 'Unlimited' : value === '—' ? 'Unavailable' : value;
      return <td key={key} data-column={key} title={TABLE_COLUMN_LABELS[key] + ' · ' + description}>{value}</td>;
    }
    if (key === 'added' || key === 'finished') {
      const timestamp = key === 'added' ? torrent.time_added : torrent.completed_time;
      return <td key={key} data-column={key} title={torrentDate(timestamp)}>
        {torrentDate(timestamp, '—', resolvedColumnWidths[key] < 130)}
      </td>;
    }
    if (key === 'seedingTime')
      return <td key={key} data-column={key}>{elapsedTime(torrent.seeding_time)}</td>;
    if (key === 'tracker')
      return (
        <td key={key} data-column={key}>
          <span
            title={torrent.tracker_status || 'Unknown'}
            className={`tracker-status ${stateKey(torrent.tracker_status || 'unknown')}`}
          >
            {torrent.tracker_status || 'Unknown'}
          </span>
          <small className="tracker-host" title={torrent.tracker_host}>{torrent.tracker_host || '—'}</small>
        </td>
      );
    return (
      <td key={key} data-column={key}>
        {queueRank(torrent) === Number.MAX_SAFE_INTEGER
          ? '—'
          : queueRank(torrent) + 1}
      </td>
    );
  };
  return (
    <div className={`table-shell${compactColumns ? ' compact-columns' : ''}${resolvedColumnWidths.name < 320 ? ' compact-name' : ''}${bands > 1 ? ' banded-columns' : ''}`}
      style={{
        '--check-width': `${CHECK_WIDTH}px`, '--actions-width': `${ACTIONS_WIDTH}px`,
        '--table-bands': bands,
        '--table-tracks': widths.map(width => `minmax(0,${width}fr)`).join(' '),
      }}
      ref={scrollRef} onKeyDown={handleSelectionKey}>
      <div className="table-tools">
        <span className="sort-announcement" role="status" aria-live="polite">
          Sorted by {sortLabel},{' '}
          {sort.direction === 1 ? 'ascending' : 'descending'} {secondLabel}
        </span>
        <button
          className="column-menu-trigger"
          onClick={toggleColumnMenu}
          aria-haspopup="dialog"
          aria-expanded={columnMenuOpen}
          aria-label="Choose visible columns"
          title={`Choose visible columns · Sorted by ${sortLabel} ${sort.direction === 1 ? '↑' : '↓'} ${secondLabel}`.trim()}
        >
          <Menu size={17} />
        </button>
        {columnMenuOpen && (
          <ColumnChooser
            columns={columnOrder
              .filter((key) => key !== 'name')
              .map((key) => ({ key, label: TABLE_COLUMN_LABELS[key] }))}
            visibility={columnVisibility}
            fetchIcons={fetchIcons}
            onFetchIcons={enabled => {
              setFetchIcons(enabled);
              return enabled ? localStorage.setItem(trackerIconPreference, 'true') : localStorage.removeItem(trackerIconPreference);
            }}
            onToggle={toggleColumn}
            onPreset={setColumnVisibility}
            customized={Object.keys(columnWidths).length > 0 || Object.keys(bandedWidths).length > 0 || columnOrder.some((key, index) => key !== TABLE_COLUMN_ORDER[index]) ||
              Object.keys(DEFAULT_COLUMN_VISIBILITY).some(key => columnVisibility[key] !== DEFAULT_COLUMN_VISIBILITY[key])}
            onReset={() => {
              setColumnVisibility(DEFAULT_COLUMN_VISIBILITY);
              setWideWidths({});
              setBandedWidths({});
              setColumnOrder(TABLE_COLUMN_ORDER);
              return () => {
                setColumnVisibility(columnVisibility);
                setWideWidths(columnWidths);
                setBandedWidths(bandedWidths);
                setColumnOrder(columnOrder);
              };
            }}
            onClose={() => setColumnMenuOpen(false)}
          />
        )}
      </div>
      <table
        ref={tableRef}
        className="auto-sized-table"
        aria-label="Torrents"
        aria-rowcount={sortedTorrents.length + 1}
        style={{ width: '100%', minWidth: 0, tableLayout: 'fixed' }}
      >
        <thead>
          <tr aria-rowindex="1">
            <th className="check-cell">
              <SelectAllTorrents torrents={torrents} selected={selected} setSelected={setSelected} />
            </th>
            {visibleColumns.map((key, index) => {
              const heading = columnHeading(key);
              const sortHint = TABLE_SORT_KEYS[key] === sort.key
                ? (sort.thenBy ? 'Shift-click to clear the second sort' : 'Shift-click another heading to sort ties')
                : TABLE_SORT_KEYS[key] === sort.thenBy?.key ? 'Shift-click to reverse the second sort' : 'Shift-click to sort ties';
              return (
              <th
                key={key}
                aria-sort={sortValue(TABLE_SORT_KEYS[key])}
                className={`resizable-th ${draggingColumn === key ? 'column-dragging' : ''}`}
                data-column={key}
                style={{ width: `${resolvedColumnWidths[key]}px` }}
                draggable={key !== 'name'}
                onDragStart={(event) => {
                  if (key === 'name') return;
                  event.dataTransfer.effectAllowed = 'move';
                  event.dataTransfer.setData('text/plain', key);
                  setDraggingColumn(key);
                }}
                onDragOver={(event) => {
                  if (draggingColumn && key !== draggingColumn)
                    event.preventDefault();
                }}
                onDrop={(event) => {
                  event.preventDefault();
                  moveColumn(
                    event.dataTransfer.getData('text/plain') || draggingColumn,
                    key,
                  );
                  setDraggingColumn(null);
                }}
                onDragEnd={() => setDraggingColumn(null)}
                title={
                  key === 'name' ? 'Torrent column' : 'Drag to move this column'
                }
              >
                <button
                  className="sort-button"
                  onClick={event => event.shiftKey ? toggleSecondary(TABLE_SORT_KEYS[key]) : toggleSort(TABLE_SORT_KEYS[key])}
                  title={`${TABLE_COLUMN_LABELS[key]} · ${sortHint}`}
                  aria-description={TABLE_SORT_KEYS[key] === sort.thenBy?.key ? secondLabel : sortHint}
                  aria-label={heading.includes(TABLE_COLUMN_LABELS[key])
                    ? undefined
                    : `${heading} (${TABLE_COLUMN_LABELS[key]})`}
                  aria-keyshortcuts={key === 'name' ? 'Shift+Enter' : 'Shift+Enter Shift+ArrowLeft Shift+ArrowRight'}
                  onKeyDown={(event) => {
                    if (event.shiftKey && event.key === 'Enter') {
                      event.preventDefault();
                      toggleSecondary(TABLE_SORT_KEYS[key]);
                      return;
                    }
                    if (key === 'name' || !event.shiftKey || !['ArrowLeft', 'ArrowRight'].includes(event.key)) return;
                    event.preventDefault();
                    const step = event.key === 'ArrowLeft' ? -1 : 1;
                    moveColumn(key, visibleColumns[visibleColumns.indexOf(key) + step]);
                    // Moving a focused header can make the browser lose focus.
                    const button = event.currentTarget;
                    requestAnimationFrame(() => button.focus({ preventScroll: true }));
                  }}
                >
                  {heading}
                </button>
                {TABLE_SORT_KEYS[key] === sort.key && <span className="column-sort-indicator" aria-hidden="true" />}
                {TABLE_SORT_KEYS[key] === sort.thenBy?.key && <span className="column-sort-indicator secondary-sort" data-direction={sort.thenBy.direction} aria-hidden="true" />}
                {visibleColumns.length > 1 && <span
                  className="column-resize-handle"
                  role="separator"
                  aria-orientation="vertical"
                  aria-label={`Resize ${TABLE_COLUMN_LABELS[key]} column`}
                  aria-valuemin={Math.round(floors[index])}
                  aria-valuemax={Math.round(floors[index] + resizeRoom)}
                  aria-valuenow={Math.round(resolvedColumnWidths[key])}
                  aria-valuetext={`${Math.round(resolvedColumnWidths[key])} pixels`}
                  tabIndex="0"
                  title="Drag to resize · Escape to cancel · Double-click or Home for automatic width"
                  onPointerDown={event => startResize(event, resolvedColumnWidths[key], width => resizeColumn(index, width))}
                  onDoubleClick={(event) => {
                    event.stopPropagation();
                    setColumnWidths(current => resetColumn(index, current));
                  }}
                  onKeyDown={(event) => {
                    if (!['ArrowLeft', 'ArrowRight', 'Home'].includes(event.key))
                      return;
                    event.preventDefault();
                    event.stopPropagation();
                    if (event.key === 'Home') {
                      setColumnWidths(current => resetColumn(index, current));
                      return;
                    }
                    const delta = (event.shiftKey ? 24 : 8) *
                      (event.key === 'ArrowRight' ? 1 : -1);
                    setColumnWidths((current) => ({
                      ...current,
                      ...resizeColumn(index, resolvedColumnWidths[key] + delta),
                    }));
                  }}
                />}
              </th>
              );
            })}
            <th scope="col"><span className="deck-visually-hidden">Torrent actions</span></th>
          </tr>
        </thead>
        <tbody ref={bodyRef} onFocusCapture={rows.handleFocus} onBlurCapture={rows.handleBlur}>
          {loading ? (
            Array.from({ length: 5 }).map((_, index) => (
              <tr key={index} className="skeleton-row">
                <td />
                {visibleColumns.map((key) => (
                  <td key={key} data-column={key}>
                    <i />
                  </td>
                ))}
                <td />
              </tr>
            ))
          ) : torrents.length ? (
            rows.slots.map((slot) => {
              if (slot.type === 'spacer') return <React.Fragment key={slot.key}><tr className="virtual-spacer" aria-hidden="true"><td colSpan={visibleColumns.length + 2} style={{ '--virtual-gap': `${slot.height}px` }} /></tr>{slot.parity === 0 && <tr className="virtual-spacer" aria-hidden="true"><td colSpan={visibleColumns.length + 2} style={{ '--virtual-gap': '0px' }} /></tr>}</React.Fragment>;
              const index = slot.index, torrent = sortedTorrents[index];
              const Icon = icons[stateKey(torrent.state)] || Info;
              return (
                <tr
                  key={torrent.hash}
                  data-virtual-index={index}
                  data-virtual-hash={torrent.hash}
                  className={selected.has(torrent.hash) ? 'selected' : ''}
                  onClick={(event) => {
                    if (event.target.closest('button,input,select,a')) return;
                    event.currentTarget.querySelector('.torrent-open')?.focus({ preventScroll: true });
                    onOpen(torrent);
                  }}
                  aria-rowindex={index + 2}
                  onKeyDown={event => rows.handleRowKey(event, index, '.torrent-open', extendRange)}
                >
                  <td className="check-cell">
                    <input
                      type="checkbox"
                      checked={selected.has(torrent.hash)}
                      onChange={event => selectRow(index, event)}
                      title="Shift-click or use Shift with the arrow keys to select a range"
                      aria-keyshortcuts="Shift+ArrowUp Shift+ArrowDown Shift+Home Shift+End"
                      aria-label={`Select ${torrent.name}`}
                    />
                  </td>
                  {visibleColumns.map((key) => renderCell(key, torrent, Icon, index))}
                  <td>
                    <button
                      className="row-menu"
                      aria-expanded={menuHash === torrent.hash}
                      onClick={(event) => {
                        event.stopPropagation();
                        onMenu(torrent, event);
                      }}
                      aria-label={`Actions for ${torrent.name}`}
                    >
                      <MoreHorizontal size={17} />
                    </button>
                  </td>
                </tr>
              );
            })
          ) : (
            <tr>
              <td colSpan={visibleColumns.length + 2}>
                <div className="empty-table library-empty">{emptyState}</div>
              </td>
            </tr>
          )}
        </tbody>
      </table>
      {theme === 'light' && <PaperRuling tableRef={tableRef} columns={visibleColumns} />}
      {selected.size > 0 && <div className="selection-gutter" aria-hidden="true" />}
    </div>
  );
}

function CopyDetailValue({ label, value }) {
  const [feedback, setFeedback] = useState('');
  useEffect(() => {
    if (!feedback) return;
    const timer = setTimeout(() => setFeedback(''), 3500);
    return () => clearTimeout(timer);
  }, [feedback]);
  return <>
    <button type="button" className="icon-button detail-copy" aria-label={label} title={label}
      onClick={async () => {
        const copied = await copyText(value);
        setFeedback(copied ? 'Copied' : 'Select the text to copy it manually.');
      }}>
      <Copy size={16} aria-hidden="true" />
    </button>
    <span className="detail-copy-feedback" role="status">{feedback}</span>
  </>;
}
function Detail({ label, value, wide, copyLabel }) {
  return (
    <div className={wide ? 'detail-item detail-item-wide' : 'detail-item'}>
      <span>{label}</span>
      <strong dir="auto">{value}</strong>
      {copyLabel && <CopyDetailValue key={value} label={copyLabel} value={value} />}
    </div>
  );
}
function MagnetLinkDialog({ torrent, link, onClose }) {
  const dialog = useRef(null);
  useModalFocus(dialog);
  useDialogDismiss(onClose, dialog);
  return <TransferActionBackdrop>
    <section ref={dialog} className="add-modal magnet-copy" role="dialog" aria-modal="true" aria-labelledby="magnet-copy-title">
      <div className="modal-head"><div><h2 id="magnet-copy-title">Copy magnet link</h2><p>{torrent.name}</p></div>
        <button className="icon-button" onClick={onClose} aria-label="Close magnet link"><X size={18} /></button>
      </div>
      <label className="path-label">Copy this link using your browser’s copy command.
        <input aria-label="Magnet link" data-initial-focus readOnly value={link} onFocus={event => event.target.select()} />
      </label>
    </section>
  </TransferActionBackdrop>;
}
function navigateActionButtons(event, selector) {
  if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey || event.nativeEvent.isComposing) return;
  if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return;
  if (event.target.tagName === 'INPUT' && ['Home', 'End'].includes(event.key)) return;
  const buttons = [...event.currentTarget.querySelectorAll(selector)].filter(button => !button.disabled);
  if (!buttons.length) return;
  const current = buttons.indexOf(event.target);
  const count = buttons.length;
  const next = {
    Home: 0, End: count - 1,
    ArrowDown: (current + 1) % count,
    ArrowUp: current < 0 ? count - 1 : (current + count - 1) % count,
  };
  event.preventDefault();
  event.stopPropagation();
  buttons[next[event.key]].focus();
}
const LIVE_SEARCHES = [
  { label: 'Transferring now', query: 'is:transferring', Icon: Activity },
  { label: 'Nearly finished', query: 'progress:>=90% progress:<100%', Icon: Clock3 },
  { label: 'No download traffic', query: 'state:"Downloading" down:0', Icon: CirclePause },
  { label: 'Seeding below 1.0', query: 'state:"Seeding" ratio:<1', Icon: ArrowUpFromLine },
  { label: 'No seed connections', query: 'state:"Downloading" connected-seeds:0', Icon: WifiOff },
  { label: 'Uploading now', query: 'up:>0', Icon: ArrowUp },
];

function CommandPalette({
  librarySearch,
  compactDashboard, toggleDashboard,
  sort, setSort,
  onClose,
  onRun: run,
  onAdd,
  onPreferences,
  onRefresh,
  onSearch,
  torrents,
  onOpenTorrent,
  onShowMatches,
  selectedCount,
  onSelectionAction,
}) {
  const paletteRef = useRef(null);
  const [query, setQuery] = useState('');
  useModalFocus(paletteRef);
  useDialogDismiss(onClose, paletteRef);
  const target = `${selectedCount} selected ${selectedCount === 1 ? 'torrent' : 'torrents'}`;
  const search = query.trim();
  const pins = usePinnedSearches(librarySearch, search);
  const terms = search.toLowerCase().split(/\s+/);
  const matches = useMemo(() => search ? filterTorrents(torrents, 'all', search) : [], [search, torrents]);
  const stateCounts = useMemo(() => {
    const counts = new Map();
    for (const { state } of torrents) {
      if (state) counts.set(state, (counts.get(state) || 0) + 1);
    }
    return [...counts].sort(([left], [right]) => left.localeCompare(right));
  }, [torrents]);
  const statePrefix = search.toLowerCase().replace(/^state:/, '').replace(/^"|"$/g, '');
  const stateChoices = search ? stateCounts.filter(([state]) => state.toLowerCase().includes(statePrefix)) : [];
  const showSort = terms.every(term => 'sort library order then by'.includes(term));
  const browseStates = stateCounts.length > 0 && terms.every(term => 'filter by state'.includes(term));
  const liveSearches = useMemo(() => {
    const words = search.toLowerCase().split(/\s+/);
    return LIVE_SEARCHES.filter(({ label }) => words.every(word => (label + ' live filters').toLowerCase().includes(word)))
      .map(item => ({ ...item, count: filterTorrents(torrents, 'all', item.query).length }));
  }, [search, torrents]);
  const previewCount = 8;
  const paletteChoices = '.command-list button, .command-list summary';
  const commands = [
    ['Add torrent', onAdd, Plus],
    ['Open Preferences', onPreferences, Settings2],
    ['Refresh torrents', onRefresh, RefreshCw],
    ['Focus search', onSearch, Search],
    [compactDashboard ? 'Restore dashboard' : 'Compact dashboard', toggleDashboard,
      compactDashboard ? PanelTopOpen : PanelTopClose, 'compact dashboard stats summary'],
    ...(selectedCount ? [
      [`Resume ${target}`, () => onSelectionAction('resume'), Play],
      [`Pause ${target}`, () => onSelectionAction('pause'), Pause],
      [`Recheck ${target}`, () => onSelectionAction('recheck'), RotateCcw],
      [`Remove ${target}…`, () => onSelectionAction('remove'), Trash2],
    ] : []),
  ].filter(([label, , , keywords = '']) => terms.every(term => (label.toLowerCase() + ' ' + keywords).includes(term)));
  return (
    <div
      className="modal-backdrop command-backdrop"
      onMouseDown={(event) => event.target === event.currentTarget && onClose()}
    >
      <section
        ref={paletteRef}
        className="command-palette"
        role="dialog"
        aria-modal="true"
        aria-label="Command palette"
        onKeyDown={event => {
          if (event.target.tagName !== 'SELECT') navigateActionButtons(event, paletteChoices);
        }}
      >
        <div className="command-search">
          <Search size={17} />
          <input
            value={query}
            onChange={event => setQuery(event.target.value)}
            onKeyDown={event => {
              if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
                event.preventDefault();
                if (event.ctrlKey || event.metaKey) {
                  if (matches.length) run(() => onShowMatches(search));
                  return;
                }
                const first = paletteRef.current.querySelector(paletteChoices);
                const sortField = first?.closest('.library-sort[open]')?.querySelector('select');
                if (sortField) sortField.focus();
                else if (first?.classList.contains('pin-search')) first.focus();
                else first?.click();
              }
            }}
            placeholder="Find or run…"
            dir="auto"
            aria-label="Command search"
            aria-keyshortcuts={matches.length ? 'Control+Enter Meta+Enter' : undefined}
          />
          <button className="icon-button" onClick={onClose} aria-label="Close command palette"><X size={16} /></button>
        </div>
        <div className="command-list">
          {!commands.length && !matches.length && !liveSearches.length && !showSort && !browseStates && !stateChoices.length && !pins.visible.length && !pins.canPin && <p className="command-empty" role="status">No matching torrents or commands.</p>}
          {commands.map(([label, action, Icon]) => (
            <button
              key={label}
              onClick={() => run(action)}
            >
              <Icon size={16} />
              <span>{label}</span>
            </button>
          ))}
          {browseStates && <button type="button" onClick={() => {
            setQuery('state:');
            paletteRef.current.querySelector('input').focus();
          }}><ListFilter size={16} /><span>Filter by state</span></button>}
          {showSort && <LibrarySort sort={sort} setSort={setSort} choices={SORT_LABELS} initialSort={initialSort} expanded={Boolean(search)} />}
          {matches.length > 0 && <div className="command-torrents" role="group" aria-label="Matching torrents">
            <div className="command-section-title">Torrents <span>{matches.length}</span></div>
            {matches.slice(0, previewCount).map(torrent => (
              <button type="button" key={torrent.hash} onClick={() => run(() => onOpenTorrent(torrent))}>
                <FileArchive size={16} aria-hidden="true" />
                <span className="command-torrent-copy">
                  <strong title={torrent.name} dir="auto">{torrent.name}</strong>
                  <small>{[torrent.state, torrent.tracker_host || torrent.save_path || torrent.download_location || shortHash(torrent.hash)].filter(Boolean).join(' · ')}</small>
                </span>
                <ChevronRight size={14} aria-hidden="true" />
              </button>
            ))}
            {matches.length > 1 && <button type="button" className="command-show-all" onClick={() => run(() => onShowMatches(search))}>
              <Search size={15} />Show all {matches.length} matching torrents
            </button>}
          </div>}
          {stateChoices.length > 0 && <div className="command-torrents" role="group" aria-label="Torrent states">
            <div className="command-section-title">Torrent states</div>
            {stateChoices.map(([state, count]) => <button key={state} type="button" onClick={() => run(() => onShowMatches(`state:"${state}"`))}>
              <ListFilter size={16} aria-hidden="true" />
              <span>{state} · {count} {count === 1 ? 'torrent' : 'torrents'}</span>
            </button>)}
          </div>}
          {liveSearches.length > 0 && <div className="command-live" role="group" aria-label="Live filters">
            <div className="command-section-title">Live filters</div>
            {liveSearches.map(({ label, query, count, Icon }) => (
              <button key={query} type="button" title={query} onClick={() => run(() => onShowMatches(query))}>
                <Icon size={16} aria-hidden="true" />
                <span>{label}</span>
                <strong>{count}</strong>
              </button>
            ))}
          </div>}
          <PinnedSearches model={pins} torrents={torrents} apply={value => run(() => onShowMatches(value))} paletteRef={paletteRef} />
          {!search && <details className="command-help" onToggle={event => {
            if (event.currentTarget.open) event.currentTarget.scrollIntoView({ block: 'nearest' });
          }}>
            <summary>Search tips</summary>
            <dl>
              <dt><code>name:"Live set" -demo</code></dt><dd>Match a phrase and exclude a word</dd>
              <dt><code>tracker:example.org</code></dt><dd>Search tracker hosts</dd>
              <dt><code>path:"My Downloads"</code></dt><dd>Search a download folder</dd>
              <dt><code>size:&gt;2GB seeds:0</code></dt><dd>Find large torrents with no reported seeds</dd>
              <dt><code>queue:&lt;=5 connected-seeds:0</code></dt><dd>Find torrents in the first five positions with no connected seeds</dd>
              <dt><code>pin</code></dt><dd>Type this in the command palette to pin the current library search in this browser</dd>
              <dt><code>down:&gt;1MB/s</code></dt><dd>Filter by download speed</dd>
              <dt><code>state:downloading eta:&lt;15m</code></dt><dd>Find downloads due within 15 minutes</dd>
              <dt><code>seeded:&gt;7d uploaded:&gt;1GB</code></dt><dd>Check seeding time and total upload</dd>
            </dl>
          </details>}
        </div>
        <div className="command-hint">
          <kbd>↑</kbd> <kbd>↓</kbd> choose · <kbd>Enter</kbd> run · <kbd>Esc</kbd> close
          {matches.length > 0 && <> · <kbd>Ctrl/⌘+Enter</kbd> show in library</>}
        </div>
      </section>
    </div>
  );
}
function swarmCount(connected, total, compact = false) {
  const available = knownSwarmCount(connected), reported = knownSwarmCount(total);
  return compact ? `${available ?? '—'} / ${reported ?? '—'}`
    : `${available ?? 'Unknown'} connected · ${reported ?? 'unknown'} total`;
}
function pieceCount(value) {
  const count = Number(value);
  return Number.isFinite(count) && count > 0 ? count.toLocaleString() : '—';
}
function pieceSize(value) {
  return Number(value) > 0 ? formatBytes(value) : '—';
}
function elapsedTime(value) {
  const seconds = Number(value);
  if (!Number.isFinite(seconds) || seconds <= 0) return '—';
  if (seconds < 60) return '< 1m';
  const days = Math.floor(seconds / 86400);
  const hours = Math.floor((seconds % 86400) / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  if (days) return `${days}d ${hours}h`;
  if (hours) return `${hours}h ${minutes}m`;
  return `${minutes}m`;
}
const timestampFormat = new Intl.DateTimeFormat(undefined, {
  dateStyle: 'medium',
  timeStyle: 'short',
});
const shortDateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: 'short' });
function torrentDate(value, emptyLabel = '—', compact = false) {
  const timestamp = Number(value);
  if (!Number.isFinite(timestamp) || timestamp <= 0) return emptyLabel;
  const date = new Date(timestamp > 1e12 ? timestamp : timestamp * 1000);
  if (Number.isNaN(date.getTime())) return emptyLabel;
  return (compact ? shortDateFormat : timestampFormat).format(date);
}
function InlineRename({ initialName, onSave, onCancel, busy = false, error }) {
  const [name, setName] = useState(initialName);
  const input = useRef(null);
  useEffect(() => {
    input.current?.focus();
    input.current?.select();
  }, []);
  useEffect(() => {
    if (error) input.current?.focus({ preventScroll: true });
  }, [error]);
  return (
    <span className="inline-rename" data-local-escape onKeyDown={event => {
      if (event.key !== 'Escape') return;
      event.stopPropagation();
      if (event.nativeEvent.isComposing) return;
      event.preventDefault();
      if (!busy) onCancel();
    }}>
      <input
        ref={input}
        value={name}
        onChange={(event) => setName(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Enter' && !event.nativeEvent.isComposing && !busy) {
            event.preventDefault();
            onSave(name);
          }
        }}
        aria-label={`New name for ${initialName}`}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? 'file-edit-error' : undefined}
        disabled={busy}
      />
      <button
        className="icon-button"
        onClick={() => onSave(name)}
        disabled={busy}
        aria-label={`Save name for ${initialName}`}
      >
        {busy ? <RefreshCw className="spin" size={13} /> : <Check size={13} />}
      </button>
      <button
        className="icon-button"
        onClick={onCancel}
        disabled={busy}
        aria-label="Cancel rename"
      >
        <X size={13} />
      </button>
    </span>
  );
}
function TorrentProgressSummary({ torrent }) {
  const progress = knownProgress(torrent.progress);
  const seeding = torrent.state === 'Seeding';
  const remaining = seeding || torrent.state === 'Downloading' ? eta(torrent.eta) : '—';
  return (
    <section className="torrent-progress-summary" aria-label="Transfer status">
      <div className="torrent-progress-heading">
        <span className={`state-badge ${stateKey(torrent.state)}`}><i />{torrent.state}</span>
        <strong>{formatProgress(progress)}</strong>
      </div>
      <progress aria-label="Torrent progress" aria-valuetext={progress === null ? 'Unknown' : formatProgress(progress)} value={progress ?? undefined} max={100} />
      <div className="torrent-progress-meta">
        {torrent.total_done != null && <span>{formatBytes(torrent.total_done)} downloaded</span>}
        {torrent.total_size > 0 && <span>{formatBytes(torrent.total_size)} total</span>}
        {remaining !== '—' && <span>{remaining} {seeding ? 'until share ratio target' : 'left'}</span>}
      </div>
    </section>
  );
}
function TorrentDetailHeading({ name }) {
  const heading = useRef(null);
  const [scrollable, setScrollable] = useState(false);
  useLayoutEffect(() => {
    const node = heading.current;
    const measure = () => setScrollable(node.scrollHeight > node.clientHeight + 1);
    node.scrollTop = 0;
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    return () => observer.disconnect();
  }, [name]);
  return <h2 ref={heading} title={name} dir="auto" tabIndex={scrollable ? 0 : undefined}
    aria-description={scrollable ? 'Scroll to read the full torrent name.' : undefined}>{name}</h2>;
}
function DetailDrawer({ torrent, selectedTab, onTabChange: setTab, onClose, onAction, inline = false }) {
  const drawerRef = useRef(null);
  const compact = useViewportQuery(COMPACT_TRANSFER_QUERY) && !inline;
  useTransferViewport(drawerRef, compact);
  useModalFocus(drawerRef, !inline);
  useDialogDismiss(onClose, drawerRef, false, !inline);
  const tabs = ['overview', 'files', 'peers', 'trackers'];
  const tab = tabs.includes(selectedTab) ? selectedTab : 'overview';
  const [files, setFiles] = useState([]);
  const [fileState, setFileState] = useState({ status: 'idle', error: '' });
  const [fileAction, setFileAction] = useState({ index: null, error: '' });
  const [selectedFiles, setSelectedFiles] = useState(new Set());
  const [fileQuery, setFileQuery] = useState('');
  const [filePriorityFilter, setFilePriorityFilter] = useState('all');
  const [collapsedFolders, setCollapsedFolders] = useState(new Set());
  const [filePage, setFilePage] = useState(0);
  const fileSearch = useRef(null);
  const fileList = useRef(null);
  const filePanel = useRef(null);
  const pendingFileFocus = useRef(null);
  const [editingPath, setEditingPath] = useState('');
  const renameFocus = useRef('');
  const [renameState, setRenameState] = useState({ busy: false, error: '' });
  const [savedOptions, setSavedOptions] = useState(() => torrentOptionConfig(torrent));
  const [optionEdits, setOptionEdits] = useState({});
  const options = { ...savedOptions, ...optionEdits };
  const [optionsState, setOptionsState] = useState({
    busy: false,
    message: '',
    error: '',
  });
  const gate = useRef(createRequestGate());
  const readFileStateForEdit = async (refreshProgress = false) => {
    const snapshot = refreshProgress
      ? await rpc('core.get_torrent_status', [torrent.hash, ['files', 'file_priorities', 'file_progress']])
      : await rpc('core.get_torrent_status', [torrent.hash, ['files', 'file_priorities']]);
    return reconcileFilePriorities(files, snapshot, refreshProgress);
  };
  const preserveFileFocus = () => {
    const trigger = document.activeElement;
    const kind = trigger?.dataset?.fileControl;
    const list = fileList.current;
    const drawer = drawerRef.current;
    if (!kind || !list || !drawer?.contains(trigger)) return;
    const selector = `[data-file-control="${kind}"]`;
    const position = [...drawer.querySelectorAll(selector)].indexOf(trigger);
    // Disabling a focused control can throw focus back to the dialog's close
    // button. Keep it in the list while Deluge verifies the new priorities.
    pendingFileFocus.current = { trigger, list, selector, position };
    list.focus({ preventScroll: true });
  };
  useLayoutEffect(() => {
    const pending = pendingFileFocus.current;
    if (!pending || fileAction.index !== null) return;
    pendingFileFocus.current = null;
    // Respect a user who moved to another control or tab during the request.
    if (document.activeElement !== pending.list || fileList.current !== pending.list) return;
    const controls = drawerRef.current.querySelectorAll(pending.selector);
    const nearest = controls[Math.min(pending.position, controls.length - 1)];
    const target = pending.trigger.isConnected ? pending.trigger : nearest ||
      pending.list.querySelector('.file-select') || filePanel.current.querySelector('.files-priority-filter');
    target?.focus();
  }, [fileAction]);
  const loadFiles = async ({ expectedPaths, preserveView = false } = {}) => {
    const token = gate.current.begin();
    if (preserveView) {
      preserveFileFocus();
      setFileAction({ index: 'refresh', error: '' });
      setRenameState({ busy: false, error: '' });
    } else if (!expectedPaths) {
      setFileState({ status: 'loading', error: '' });
      setFiles([]);
      setSelectedFiles(new Set());
      setCollapsedFolders(new Set());
      setFilePage(0);
    }
    // A rename acknowledgement can precede libtorrent's file-renamed event.
    const delays = expectedPaths ? [0, 150, 350, 1150] : [0, 0];
    let failure;
    for (let attempt = 0; attempt < delays.length; attempt += 1) {
      if (delays[attempt]) await new Promise(resolve => setTimeout(resolve, delays[attempt]));
      if (!gate.current.isCurrent(token)) return;
      try {
        const result = filesFromSnapshot(await rpc('core.get_torrent_status', [
          torrent.hash, ['files', 'file_priorities', 'file_progress', 'deck_padding_indices'],
        ]));
        if (!gate.current.isCurrent(token)) return;
        const confirmed = !expectedPaths || result.filter((file, position) =>
          expectedPaths.get(Number(file.index ?? position)) === file.path).length === expectedPaths.size;
        if (!confirmed && attempt < delays.length - 1) continue;
        setFiles(result);
        if (expectedPaths) setSelectedFiles(new Set());
        if (preserveView) {
          setSelectedFiles(selected => refreshedSelection(files, result, selected, filePriorityFilter));
          setFileAction({ index: null, error: '', message: 'File details refreshed.' });
        }
        setFileState({ status: 'ready', error: '' });
        return confirmed;
      } catch (error) {
        if (!gate.current.isCurrent(token)) return;
        failure = error;
        if (error.status === 401) break;
      }
    }
    if (!gate.current.isCurrent(token)) return;
    const error = failure?.message || 'Deluge did not return file details.';
    if (preserveView) setFileAction({ index: null, error: `Showing the previous file details. ${error}` });
    else setFileState({ status: 'error', error });
  };
  const saveFilePriorities = async (indexes, priority, target) => {
    if (fileAction.index !== null || renameState.busy || !indexes.size) return;
    preserveFileFocus();
    const token = gate.current.begin();
    setFileAction({ index: target, error: '' });
    const byProgress = filePriorityFilter === 'complete' || filePriorityFilter === 'incomplete';
    const updateView = snapshot => {
      setFiles(snapshot);
      if (filePriorityFilter !== 'all') {
        setSelectedFiles(selected => new Set([...selected].filter(position =>
          matchesFileFilter(snapshot[position], filePriorityFilter))));
      }
    };
    try {
      const current = await readFileStateForEdit(byProgress);
      if (!gate.current.isCurrent(token)) return;
      const requested = indexes.size;
      if (byProgress && typeof target !== 'number') {
        // A folder or bulk edit can only shrink to the original matches
        // still in this view. An explicit single-file edit names its target.
        indexes = new Set([...indexes].filter(position => matchesFileFilter(current[position], filePriorityFilter)));
        if (!indexes.size) {
          updateView(current);
          setFileAction({ index: null, error: '', message: 'No files still match. No priorities changed.' });
          return;
        }
      }
      const { priorities } = changeFilePriorities(current, indexes, priority);
      const result = await rpc('core.set_torrent_options', [[torrent.hash], { file_priorities: priorities }]);
      if (!gate.current.isCurrent(token)) return;
      if (result === false) throw new Error('Deluge declined the priority change.');
      // Deluge's setter returns null even when it ignores the supplied priorities.
      let confirmed;
      try {
        confirmed = await readFileStateForEdit(byProgress);
      } catch (reason) {
        if (reason.code === 'FILE_LIST_CHANGED') throw reason;
        throw Object.assign(new Error('Could not verify the priority change. Refresh the files to see their current priorities.'), { code: 'VERIFY_FILES' });
      }
      if (!gate.current.isCurrent(token)) return;
      updateView(confirmed);
      const unchanged = [...indexes].filter(position => confirmed[position]?.priority !== Number(priority)).length;
      if (unchanged) throw new Error(`Deluge did not apply the requested priority to ${unchanged} ${unchanged === 1 ? 'file' : 'files'}. Current priorities are shown.`);
      const action = Number(priority) === 0 ? 'Skipped' : 'Updated';
      const excluded = requested - indexes.size;
      const note = excluded ? ` ${excluded} ${excluded === 1 ? 'file no longer matches' : 'files no longer match'}.` : '';
      setFileAction({ index: null, error: '', message: `${action} ${indexes.size} ${indexes.size === 1 ? 'file' : 'files'}.${note}` });
    } catch (reason) {
      if (!gate.current.isCurrent(token)) return;
      setFileAction({ index: null, refresh: ['FILE_LIST_CHANGED', 'VERIFY_FILES'].includes(reason.code), error: reason.message || 'Deluge could not change file priorities.' });
    }
  };
  const setFilePriority = (position, priority) => saveFilePriorities(new Set([position]), priority, position);
  const setFileWanted = (position) => setFilePriority(position, Number(files[position]?.priority ?? 4) === 0 ? 4 : 0);
  const setSelectedPriority = priority => saveFilePriorities(selectedFiles, priority, 'selection');
  const setFolderPriority = entry => saveFilePriorities(
    new Set(entry.indexes), entry.wantedCount > 0 ? 0 : 4, entry.folder,
  );

  const fileTree = useMemo(() => buildFileTree(files), [files]);
  const fileView = useMemo(
    () => browseFiles(fileTree, fileQuery, collapsedFolders, filePriorityFilter),
    [fileTree, fileQuery, collapsedFolders, filePriorityFilter],
  );
  const filteringFiles = Boolean(fileQuery.trim()) || filePriorityFilter !== 'all';
  const compactFiles = compact && tab === 'files';
  const fileEditsBusy = fileAction.index !== null || renameState.busy;
  const resetFileSelection = () => {
    setFilePage(0);
    setSelectedFiles(new Set());
    setEditingPath('');
    setFileAction({ index: null, error: '' });
    setRenameState({ busy: false, error: '' });
  };
  const editFileSearch = value => { setFileQuery(value); resetFileSelection(); };
  const selectedFileSummary = useMemo(() => {
    let bytes = 0;
    for (const index of selectedFiles) {
      const size = files[index]?.size;
      if (!Number.isFinite(size) || size < 0) return `${selectedFiles.size} selected`;
      bytes += size;
    }
    return `${selectedFiles.size} selected · ${formatBytes(bytes)}`;
  }, [files, selectedFiles]);
  const bulkFileControls = selectedFiles.size > 0 && <>
    <select className="file-priority bulk-file-priority" data-file-control="bulk" value="" onChange={event => setSelectedPriority(event.target.value)}
      disabled={fileEditsBusy} aria-label="Priority for selected files">
      <option value="" disabled>Set priority…</option>
      <option value="0">Skip selected</option>
      <option value="1">Low selected</option>
      <option value="4">Normal selected</option>
      <option value="7">High selected</option>
    </select>
    <button type="button" className="secondary-button small" disabled={fileEditsBusy} onClick={() => {
      setSelectedFiles(new Set());
      (compactFiles ? fileList : fileSearch).current?.focus({ preventScroll: true });
    }}>Clear selection</button>
  </>;
  const filePageSize = 80;
  const filePageCount = Math.max(1, Math.ceil(fileView.rows.length / filePageSize));
  const visibleFilePage = Math.min(filePage, filePageCount - 1);
  const visibleFileRows = fileView.rows.slice(visibleFilePage * filePageSize, (visibleFilePage + 1) * filePageSize);
  // A page can begin hundreds of entries after its parent folder's row.
  const firstEntry = visibleFileRows[0];
  const firstPath = firstEntry?.folder ?? firstEntry?.file?.path;
  const continuedFolder = firstEntry?.depth ? firstPath.slice(0, firstPath.lastIndexOf('/')) : '';
  const toggleFolder = folder => setCollapsedFolders(current => {
    const next = new Set(current);
    if (next.has(folder)) next.delete(folder);
    else next.add(folder);
    return next;
  });
  const moveFilePage = (page, keepPickerFocus = false) => {
    setFilePage(page);
    const panel = filePanel.current;
    const pager = panel?.querySelector('.file-pagination');
    if (pager) requestAnimationFrame(() => {
      // WebKit can restore the previous scroll position while committing a
      // native picker change. Wait until the new rows have been laid out.
      if (!pager.isConnected) return;
      // In short landscape windows the search controls alone can fill the
      // panel. Keep the pager and start of the new page together in view.
      const top = panel.scrollTop + pager.getBoundingClientRect().top - panel.getBoundingClientRect().top;
      panel.scrollTop = top + pager.offsetHeight + 100 > panel.clientHeight ? Math.max(0, top - 4) : 0;
    });
    if (!keepPickerFocus) fileList.current?.focus({ preventScroll: true });
  };
  const toggleFileSelection = (position) =>
    setSelectedFiles((current) => {
      const next = new Set(current);
      if (next.has(position)) next.delete(position);
      else next.add(position);
      return next;
    });
  const startRename = path => {
    setRenameState({ busy: false, error: '' });
    setEditingPath(path);
  };
  const finishRename = (path = editingPath) => {
    renameFocus.current = path;
    setEditingPath('');
  };
  const cancelRename = () => {
    finishRename();
    setRenameState({ busy: false, error: '' });
  };
  useLayoutEffect(() => {
    if (editingPath || !renameFocus.current) return;
    const target = fileList.current?.querySelector(`[data-rename-path="${CSS.escape(renameFocus.current)}"]`);
    (target || fileSearch.current)?.focus({ preventScroll: true });
    renameFocus.current = '';
  }, [editingPath]);
  const renameEntry = async (entry, nextName) => {
    const trimmed = String(nextName || '').trim();
    if (!isEntryName(trimmed)) {
      setRenameState({
        busy: false,
        error: 'Use a name without folder separators or control characters.',
      });
      return;
    }
    if (trimmed === entry.name) {
      cancelRename();
      return;
    }
    const token = gate.current.begin();
    setRenameState({ busy: true, error: '' });
    let renameSent = false;
    try {
      const current = await readFileStateForEdit();
      if (!gate.current.isCurrent(token)) return;
      const { method, args, expectedPaths } = planFileRename(entry, trimmed, current);
      renameSent = true;
      const result = await rpc(method, [torrent.hash, ...args]);
      if (!gate.current.isCurrent(token)) return;
      if (result === false) throw new Error('Deluge declined the rename.');
      const confirmed = await loadFiles({ expectedPaths });
      const parent = editingPath.slice(0, editingPath.lastIndexOf('/') + 1);
      finishRename(confirmed ? parent + trimmed : editingPath);
      setRenameState({ busy: false, unconfirmed: confirmed === false, message: confirmed ? `Renamed to ${trimmed}.` : '',
        error: confirmed === false ? 'Deluge has not confirmed the new name.' : '' });
    } catch (reason) {
      if (!gate.current.isCurrent(token)) return;
      setRenameState({
        busy: false,
        refresh: renameSent || reason.code === 'FILE_LIST_CHANGED',
        error: reason.message || 'Deluge could not rename this item.',
      });
    }
  };
  useEffect(() => {
    setSavedOptions(torrentOptionConfig(torrent));
  }, [torrent.is_auto_managed, torrent.sequential_download, torrent.prioritize_first_last]);
  const editOption = (key, checked) => {
    setOptionEdits(current => {
      const next = { ...current };
      if (checked === savedOptions[key]) delete next[key];
      else next[key] = checked;
      return next;
    });
    setOptionsState({ busy: false, message: '', error: '' });
  };
  const saveOptions = async () => {
    if (optionsState.busy || !Object.keys(optionEdits).length) return;
    setOptionsState({ busy: true, message: '', error: '' });
    try {
      const { reported, remaining, error } = await saveTorrentOptions(rpc, torrent.hash, optionEdits);
      setSavedOptions(current => ({ ...current, ...reported }));
      setOptionEdits(remaining);
      setOptionsState({ busy: false, message: error ? '' : 'Options saved.', error });
    } catch (reason) {
      setOptionsState({
        busy: false,
        message: '',
        error: reason.message || 'Deluge could not save torrent options.',
      });
    }
  };
  useEffect(() => {
    setFileQuery('');
    setFilePriorityFilter('all');
    setFileAction({ index: null, error: '' });
    setSelectedFiles(new Set());
    setEditingPath('');
    setRenameState({ busy: false, error: '' });
    setFiles([]);
    setFileState({ status: 'idle', error: '' });
    setCollapsedFolders(new Set());
    setFilePage(0);
    return () => gate.current.cancel();
  }, [torrent.hash]);
  useEffect(() => {
    if (tab === 'files' && fileState.status === 'idle') void loadFiles();
  }, [tab, fileState.status, torrent.hash]);
  return (
    <>
      {!inline && <div
        className="detail-backdrop"
        onMouseDown={onClose}
        aria-hidden="true"
      />}
      <aside
        ref={drawerRef}
        data-drawer-tab={tab}
        data-compact-transfer={compact}
        className={`detail-drawer ${inline ? 'dh-inline-details' : ''}`}
        aria-label="Torrent details"
        role={inline ? 'region' : 'dialog'}
        aria-modal={inline ? undefined : true}
      >
        <div className="drawer-head">
          <TorrentDetailHeading name={torrent.name} />
          <button
            className="icon-button"
            data-initial-focus
            onClick={onClose}
            aria-label="Close details"
          >
            <X size={18} />
          </button>
        </div>
        <div className="drawer-tabs" role="tablist" aria-label="Torrent details views">
          {tabs.map((name) => (
            <button
              key={name}
              id={`drawer-tab-${name}`}
              onClick={() => setTab(name)}
              onKeyDown={(event) => {
                if (!['ArrowRight', 'ArrowLeft', 'Home', 'End'].includes(event.key)) return;
                event.preventDefault();
                const next = event.key === 'Home' ? tabs[0] : event.key === 'End' ? tabs.at(-1)
                  : tabs[(tabs.indexOf(name) + (event.key === 'ArrowRight' ? 1 : tabs.length - 1)) % tabs.length];
                setTab(next);
                document.getElementById(`drawer-tab-${next}`)?.focus();
              }}
              role="tab"
              aria-selected={tab === name}
              tabIndex={tab === name ? 0 : -1}
              aria-controls={`drawer-panel-${name}`}
            >
              {name}
            </button>
          ))}
        </div>
        {tab === 'overview' ? (
          <div
            className="drawer-content"
            id="drawer-panel-overview"
            role="tabpanel"
            aria-labelledby="drawer-tab-overview"
          >
            <TorrentProgressSummary torrent={torrent} />
            <div className="detail-grid">
              <Detail
                label="Seeds"
                value={swarmCount(torrent.num_seeds, torrent.total_seeds)}
              />
              <Detail
                label="Peers"
                value={swarmCount(torrent.num_peers, torrent.total_peers)}
              />
              <Detail label="Pieces" value={pieceCount(torrent.num_pieces)} />
              <Detail
                label="Piece size"
                value={pieceSize(torrent.piece_length)}
              />
              <Detail
                label="Uploaded"
                value={formatBytes(torrent.total_uploaded)}
              />
              <Detail
                label="Active time"
                value={elapsedTime(torrent.active_time)}
              />
              <Detail
                label="Seeding time"
                value={elapsedTime(torrent.seeding_time)}
              />
              <Detail label="Added" value={torrentDate(torrent.time_added)} />
              <Detail
                label="Completed"
                value={torrentDate(torrent.completed_time, 'Not completed')}
              />
              <Detail
                label="Tracker"
                value={`${torrent.tracker_status || 'Unknown'} · ${torrent.tracker_host || '—'}`}
                wide
              />
              <Detail
                label="Download path"
                value={torrent.save_path || torrent.download_location || '—'}
                wide
                copyLabel={(torrent.save_path || torrent.download_location) && 'Copy download path'}
              />
              <Detail label="Info hash" value={torrent.hash} wide copyLabel="Copy info hash" />
            </div>
            <section
              className="torrent-options"
              aria-labelledby="torrent-options-title"
            >
              <div className="torrent-options-head">
                <div>
                  <span className="drawer-eyebrow">TORRENT OPTIONS</span>
                  <h3 id="torrent-options-title">Transfer behavior</h3>
                </div>
                <button
                  className="primary-button small"
                  onClick={saveOptions}
                  disabled={optionsState.busy || !Object.keys(optionEdits).length}
                >
                  {optionsState.busy ? 'Saving…' : 'Save options'}
                </button>
              </div>
              <div className="torrent-options-list">
                <label className="option-toggle">
                  <input
                    type="checkbox"
                    checked={options.auto_managed}
                    disabled={optionsState.busy}
                    onChange={event => editOption('auto_managed', event.target.checked)}
                  />
                  <span>
                    <strong>Auto-managed queue</strong>
                    <small>
                      Let Deluge place this torrent in the active queue.
                    </small>
                  </span>
                </label>
                <label className="option-toggle">
                  <input
                    type="checkbox"
                    checked={options.sequential_download}
                    disabled={optionsState.busy}
                    onChange={event => editOption('sequential_download', event.target.checked)}
                  />
                  <span>
                    <strong>Sequential download</strong>
                    <small>Request pieces in file order when possible.</small>
                  </span>
                </label>
                <label className="option-toggle">
                  <input
                    type="checkbox"
                    checked={options.prioritize_first_last_pieces}
                    disabled={optionsState.busy}
                    onChange={event => editOption('prioritize_first_last_pieces', event.target.checked)}
                  />
                  <span>
                    <strong>Prioritize first and last pieces</strong>
                    <small>Make media previews available sooner.</small>
                  </span>
                </label>
              </div>
              {optionsState.error && (
                <div className="file-action-error" role="alert">
                  {optionsState.error}
                </div>
              )}
              {optionsState.message && (
                <div
                  className="option-save-message"
                  role="status"
                  aria-live="polite"
                >
                  {optionsState.message}
                </div>
              )}
            </section>
          </div>
        ) : ['peers', 'trackers'].includes(tab) ? (
          <TorrentNetworkDetails key={tab} hash={torrent.hash} kind={tab} />
        ) : (
          <div
            className="drawer-content"
            id="drawer-panel-files"
            ref={filePanel}
            role="tabpanel"
            aria-labelledby="drawer-tab-files"
          >
            {(renameState.error || fileAction.error) && <div id="file-edit-error" className="file-action-error" role="alert">
              {renameState.error || fileAction.error}
              {(renameState.unconfirmed || renameState.refresh || fileAction.refresh) && <button type="button" className="secondary-button small" disabled={fileEditsBusy} onClick={() => {
                setFileAction({ index: null, error: '' });
                setRenameState({ busy: false, error: '' });
                setEditingPath('');
                void loadFiles();
              }}>Refresh files</button>}
            </div>}
            {fileState.status === 'ready' && <div className="files-browser">
              <div className="files-search-row">
                <label className="files-search">
                  <Search size={16} aria-hidden="true" />
                  <input ref={fileSearch} type="search" value={fileQuery} disabled={fileEditsBusy}
                    aria-label="Search torrent files" placeholder="Find files…"
                    data-local-escape={fileQuery ? '' : undefined}
                    onKeyDown={event => {
                      if (event.key !== 'Escape' || !fileQuery || event.nativeEvent.isComposing) return;
                      event.preventDefault();
                      event.stopPropagation();
                      editFileSearch('');
                    }} onChange={event => editFileSearch(event.target.value)} />
                </label>
                <select className="files-priority-filter" aria-label="Filter torrent files" value={filePriorityFilter}
                  disabled={fileEditsBusy} onChange={event => { setFilePriorityFilter(event.target.value); resetFileSelection(); }}>
                  <option value="all">All files</option>
                  <option value="wanted">Wanted</option>
                  <option value="skipped">Skipped</option>
                  <option value="incomplete">Incomplete</option>
                  <option value="complete">Complete</option>
                </select>
                <button type="button" className="icon-button files-refresh" data-file-control="refresh" aria-label="Refresh file progress and priorities"
                  title="Refresh file progress and priorities" disabled={fileEditsBusy || Boolean(editingPath)}
                  onClick={() => loadFiles({ preserveView: true })}>
                  <RefreshCw size={16} className={fileAction.index === 'refresh' ? 'spin' : undefined} aria-hidden="true" />
                </button>
              </div>
              <div className="files-selection-bar">
                <span role="status">
                  {filteringFiles ? `${fileView.indexes.length} of ${fileTree.fileCount} files` : `${fileTree.fileCount} ${fileTree.fileCount === 1 ? 'file' : 'files'}`}
                  {!compactFiles && selectedFiles.size > 0 && ` · ${selectedFileSummary}`}
                </span>
                <div className="folder-actions">
                  {fileView.indexes.length > 1 && <button type="button" className="secondary-button small"
                    disabled={fileEditsBusy}
                    onClick={() => setSelectedFiles(new Set(fileView.indexes))}>
                    {filteringFiles ? 'Select matches' : fileView.indexes.length === fileTree.fileCount ? 'Select all files' : 'Select expanded files'}
                  </button>}
                  {!compactFiles && bulkFileControls}
                </div>
              </div>
            </div>}
            <div className="file-feedback" role="status">{renameState.message || fileAction.message}</div>
            {fileState.status === 'ready' && filePageCount > 1 && <nav className="file-pagination" aria-label="File pages">
              <button className="secondary-button small" onClick={() => moveFilePage(visibleFilePage - 1)} disabled={visibleFilePage === 0}>Previous</button>
              <select aria-label="File page" value={visibleFilePage}
                onChange={event => moveFilePage(Number(event.target.value), true)}>
                {Array.from({ length:filePageCount }, (_, index) =>
                  <option key={index} value={index}>{index + 1} of {filePageCount}</option>)}
              </select>
              <span className="deck-visually-hidden" role="status">Page {visibleFilePage + 1} of {filePageCount}</span>
              <button className="secondary-button small" onClick={() => moveFilePage(visibleFilePage + 1)} disabled={visibleFilePage === filePageCount - 1}>Next</button>
            </nav>}
            {fileState.status === 'loading' && <p className="file-status" role="status">Loading files…</p>}
            {fileState.status === 'error' && <div className="file-action-error" role="alert">
              {fileState.error} <button className="secondary-button small" onClick={() => loadFiles()}>Retry files</button>
            </div>}
            {fileState.status === 'ready' && (
              <div className="file-list" ref={fileList} tabIndex={-1} role="region" aria-label="Torrent files"
                aria-busy={fileEditsBusy}>
                {continuedFolder && <div className="file-continuation">
                  <FolderOpen size={15} aria-hidden="true" /><bdi>{continuedFolder}</bdi>
                </div>}
                {!visibleFileRows.length && <p className="file-status" role="status">
                  {fileTree.fileCount ? (fileQuery.trim() ? 'No files match this search.' : `No ${filePriorityFilter} files.`) : 'Deluge has not reported any files for this torrent.'}
                </p>}
                {visibleFileRows.map(entry => {
                  const indent = { '--file-depth': Math.min(entry.depth, 4) };
                  if (entry.type === 'folder') {
                    const folderAction = entry.wantedCount > 0 ? 'Skip' : 'Download';
                    return (
                      <div className="file-folder-row" key={`folder-${entry.folder}`} style={indent}>
                        {editingPath === entry.folder ? <InlineRename
                          initialName={entry.name} onSave={name => renameEntry(entry, name)}
                          onCancel={cancelRename} busy={renameState.busy} error={renameState.error} />
                          : <>
                            <button className="file-folder-expand" type="button" disabled={filteringFiles}
                              aria-expanded={!entry.collapsed} aria-label={`${entry.collapsed ? 'Expand' : 'Collapse'} ${entry.folder}`}
                              onClick={() => toggleFolder(entry.folder)}>
                              <ChevronRight size={14} aria-hidden="true" />
                              <FolderOpen size={16} aria-hidden="true" />
                              <strong title={entry.folder}>{entry.name}</strong>
                              <span>{entry.indexes.length}</span>
                            </button>
                            <button className="folder-priority-button" data-file-control="folder"
                              onClick={() => setFolderPriority(entry)}
                              disabled={fileAction.index !== null || renameState.busy}
                              aria-label={`${folderAction} ${filteringFiles ? 'matches in' : 'folder'} ${entry.folder}`}>
                              {filteringFiles ? `${folderAction} matches` : folderAction}</button>
                            <button className="icon-button" data-rename-path={entry.folder} onClick={() => startRename(entry.folder)}
                              disabled={fileAction.index !== null || renameState.busy} aria-label={`Rename folder ${entry.folder}`}>
                              <Pencil size={14} />
                            </button>
                          </>}
                      </div>
                    );
                  }
                  const skipped = Number(entry.file.priority ?? 4) === 0;
                  return (
                    <div className={`file-row${selectedFiles.has(entry.index) ? ' file-row-selected' : ''}`}
                      key={`${entry.file.path}-${entry.index}`} style={indent}>
                      {editingPath === entry.file.path ? <InlineRename
                        initialName={entry.name} onSave={name => renameEntry(entry, name)}
                        onCancel={cancelRename} busy={renameState.busy} error={renameState.error} />
                        : <>
                          <label className="file-row-selection">
                            <input className="file-select" type="checkbox" checked={selectedFiles.has(entry.index)}
                              disabled={fileEditsBusy} onChange={() => toggleFileSelection(entry.index)} aria-label={`Select ${entry.file.path}`} />
                            <FileArchive size={16} aria-hidden="true" />
                            <span className="file-row-name" title={entry.file.path}>{entry.name}</span>
                          </label>
                          <button className="icon-button" data-rename-path={entry.file.path} onClick={() => startRename(entry.file.path)}
                            disabled={fileAction.index !== null || renameState.busy} aria-label={`Rename file ${entry.file.path}`}>
                            <Pencil size={14} />
                          </button>
                        </>}
                      <small>
                        {formatBytes(entry.file.size)} · {fileProgressLabel(entry.file.progress)}
                        {Number.isFinite(Number(entry.file.availability)) && entry.file.availability != null &&
                          ` · Availability ${Number(entry.file.availability).toFixed(2)}`}
                      </small>
                      <select className="file-priority" data-file-control="priority" value={displayFilePriority(entry.file.priority)}
                        onChange={event => setFilePriority(entry.index, event.target.value)}
                        disabled={fileAction.index !== null || renameState.busy}
                        aria-label={`Priority for ${entry.file.path}`}>
                        <option value="0">Skip</option>
                        <option value="1">Low</option>
                        <option value="4">Normal</option>
                        <option value="7">High</option>
                      </select>
                      <button className="file-wanted-toggle" data-file-control="wanted" onClick={() => setFileWanted(entry.index)}
                        disabled={fileAction.index !== null || renameState.busy}
                        aria-pressed={!skipped} aria-label={skipped ? 'Download file' : 'Skip file'} aria-description={entry.file.path}>
                        {fileAction.index === entry.index ? <RefreshCw className="spin" size={12} /> : skipped ? 'Skipped' : 'Wanted'}
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}
        {compactFiles ? selectedFiles.size > 0 && <div className="drawer-footer file-selection-dock" role="group" aria-label="Selected files">
          <span role="status">{selectedFileSummary}</span>
          {bulkFileControls}
        </div> : <div className="drawer-footer">
          <button
            className="secondary-button"
            onClick={() =>
              onAction(torrent.state === 'Paused' ? 'resume' : 'pause')
            }
          >
            {torrent.state === 'Paused' ? 'Resume' : 'Pause'}
          </button>
        </div>}
      </aside>
    </>
  );
}
function SelectionSummary({ torrents, selected, onClear, busy }) {
  const { bytes, down, up } = useMemo(() => selectedTransferTotals(torrents, selected), [torrents, selected]);
  return <div className="bulk-summary">
    <button type="button" className="bulk-count bulk-clear"
      aria-label={`Clear selection of ${selected.size} ${selected.size === 1 ? 'torrent' : 'torrents'}`}
      title="Clear selection" disabled={busy} onClick={onClear}>
      <span>{selected.size} selected</span><X size={15} aria-hidden="true" />
    </button>
    <span id="bulk-size" role="status">{bytes === null ? 'Size unavailable' : `${formatBytes(bytes)} total`}</span>
    <div className="bulk-rates" role="group" aria-label="Selected transfer speeds">
      <span title="Combined download speed">
        <ArrowDown size={14} aria-hidden="true" />
        <span className="deck-visually-hidden">Download {down === null && 'speed unavailable'}</span>
        {down === null ? '—' : `${formatBytes(down)}/s`}
      </span>
      <span title="Combined upload speed">
        <ArrowUp size={14} aria-hidden="true" />
        <span className="deck-visually-hidden">Upload {up === null && 'speed unavailable'}</span>
        {up === null ? '—' : `${formatBytes(up)}/s`}
      </span>
    </div>
  </div>;
}
function RemoveModal({ targets, names, onClose, onRemove, onModalState }) {
  const modalRef = useRef(null);
  useModalFocus(modalRef);
  const [busy, setBusy] = useState(false);
  const [remaining, setRemaining] = useState(targets);
  const [allowDataRemoval, setAllowDataRemoval] = useState(false);
  const batch = remaining.length > 1;
  // A partial failure can leave just one torrent. Keep the guard on retries.
  const requireDataConsent = targets.length > 1;
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(0);
  const matches = useMemo(() => {
    const term = query.trim().normalize('NFC').toLowerCase();
    return term ? remaining.filter(id => (names.get(id) || id).normalize('NFC').toLowerCase().includes(term)) : remaining;
  }, [remaining, names, query]);
  const pageSize = 8;
  const first = page * pageSize;
  useDialogDismiss(onClose, modalRef, Boolean(busy));
  const [error, setError] = useState('');
  useEffect(() => {
    const locked = busy || Boolean(error);
    deckModalState.locked = locked;
    onModalState?.(locked);
    return () => {
      deckModalState.locked = false;
      onModalState?.(false);
    };
  }, [busy, error, onModalState]);
  const remove = async (removeData) => {
    if (busy || (removeData && requireDataConsent && !allowDataRemoval)) return;
    deckModalState.locked = true;
    setBusy(true);
    setAllowDataRemoval(false);
    setError('');
    try {
      await onRemove(remaining, removeData);
    } catch (reason) {
      if (reason.remaining) {
        setRemaining(reason.remaining);
        setQuery('');
        setPage(0);
      }
      setError(reason.message || 'Deluge could not remove the selected torrent.');
    } finally {
      setBusy(false);
    }
  };
  const label = `${remaining.length} torrent${remaining.length === 1 ? '' : 's'}`;
  return (
    <TransferActionBackdrop
      onMouseDown={(event) =>
        event.target === event.currentTarget && !busy && onClose()
      }
    >
      <section
        ref={modalRef}
        className="remove-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="remove-title"
        aria-describedby="remove-warning"
      >
        <div className="modal-head">
          <div>
            <span className="drawer-eyebrow">REMOVE TRANSFER</span>
            <h2 id="remove-title">Remove {label}?</h2>
          </div>
          <button
            className="icon-button"
            onClick={onClose}
            disabled={busy}
            aria-label="Close remove options"
          >
            <X size={18} />
          </button>
        </div>
        <div className="remove-body">
          <AlertTriangle size={24} />
          <div>
            <p id="remove-warning">
              Choose exactly what Deluge should remove. This cannot be undone.
            </p>
            {remaining.length > pageSize && <input className="remove-target-search" type="search"
              aria-label="Find a torrent in this selection" placeholder="Find a selected torrent"
              disabled={busy} value={query} data-local-escape={query ? '' : undefined}
              onKeyDown={event => {
                if (event.key !== 'Escape' || !query || event.nativeEvent.isComposing) return;
                event.preventDefault();
                event.stopPropagation();
                setQuery('');
                setPage(0);
              }}
              onChange={event => { setQuery(event.target.value); setPage(0); }} />}
            {query.trim() && <p className="remove-scope" role="status">
              Search filters this preview only. Both actions affect all {remaining.length} selected torrents.
            </p>}
            {matches.length > 0 && <ul key={page} className="remove-targets" aria-label="Torrents to remove">
              {matches.slice(first, first + pageSize).map(id => <li key={id}>{names.get(id) || id}</li>)}
            </ul>}
            {remaining.length > pageSize && <nav className="remove-pages" aria-label="Selected torrent pages">
              {matches.length > pageSize && <button type="button" className="secondary-button small" disabled={!page} onClick={() => setPage(page - 1)}>Previous</button>}
              <span role="status">{matches.length ? `${first + 1}–${Math.min(first + pageSize, matches.length)} of ${matches.length}` : 'No matching torrents'}</span>
              {matches.length > pageSize && <button type="button" className="secondary-button small" disabled={first + pageSize >= matches.length} onClick={() => setPage(page + 1)}>Next</button>}
            </nav>}
            {error && (
              <div className="form-error" role="alert">
                <AlertTriangle size={15} />
                {error}
              </div>
            )}
          </div>
        </div>
        <div className="remove-choices">
          <button
            className="remove-choice"
            onClick={() => remove(false)}
            disabled={busy}
          >
            <div>
              <strong>Remove torrent only</strong>
              <span>{batch && `Remove all ${remaining.length} selected torrents. `}Keep downloaded data on disk.</span>
            </div>
            <Trash2 size={18} />
          </button>
          {requireDataConsent && <label className="remove-data-guard">
            <input type="checkbox" checked={allowDataRemoval} disabled={busy}
              onChange={event => setAllowDataRemoval(event.target.checked)} />
            Allow deleting downloaded data for {batch ? `all ${remaining.length} torrents` : 'the remaining torrent'}
          </label>}
          <button
            className="remove-choice destructive"
            onClick={() => remove(true)}
            disabled={busy || (requireDataConsent && !allowDataRemoval)}
          >
            <div>
              <strong>Remove torrent and data</strong>
              <span>{batch ? `Delete downloaded data for all ${remaining.length} selected torrents.` : 'Delete downloaded data from Deluge’s storage.'}</span>
            </div>
            <Trash2 size={18} />
          </button>
        </div>
        <div className="modal-foot">
          <span>Deluge performs the selected operation.</span>
          <button
            className="secondary-button"
            onClick={onClose}
            disabled={busy}
          >
            Cancel
          </button>
        </div>
      </section>
    </TransferActionBackdrop>
  );
}
function MoveStorageModal({ torrent, onClose, onMoved, onFeedback, onModalState }) {
  const modalRef = useRef(null);
  const pending = useRef(null);
  useModalFocus(modalRef);
  const [destination, setDestination] = useState(
    torrent.save_path || torrent.download_location || '',
  );
  const [busy, setBusy] = useState(false);
  useDialogDismiss(onClose, modalRef, Boolean(busy));
  const [error, setError] = useState('');
  const [canRecheck, setCanRecheck] = useState(false);
  useEffect(() => () => pending.current?.abort(), []);
  useEffect(() => {
    deckModalState.locked = busy;
    onModalState?.(busy);
    return () => {
      deckModalState.locked = false;
      onModalState?.(false);
    };
  }, [busy, onModalState]);
  const move = async (checkOnly = false) => {
    if (pending.current) return;
    const path = destination.trim();
    if (!path) {
      setError('Enter a destination folder on the Deluge host.');
      return;
    }
    setBusy(true);
    setError('');
    const controller = new AbortController();
    pending.current = controller;
    try {
      if (!checkOnly) {
        setCanRecheck(false);
        const result = await rpc('core.move_storage', [[torrent.hash], path]);
        if (controller.signal.aborted) return;
        if (result === false) throw new Error('Deluge declined the storage move. Check the destination and try again.');
        setCanRecheck(true);
      }
      // Native move_storage returns null for both accepted and rejected moves.
      let status;
      let confirmed = false;
      for (const delay of [0, 250, 650, 1000]) {
        if (delay) await new Promise(resolve => setTimeout(resolve, delay));
        if (controller.signal.aborted) return;
        status = await rpc('core.get_torrent_status', [torrent.hash, ['download_location', 'state', 'message']], { signal: controller.signal });
        if (controller.signal.aborted) return;
        if (sameStoragePath(path, status?.download_location)) { confirmed = true; break; }
        if (status?.state === 'Error') throw new Error(status.message || 'Deluge reported a storage error. Check the destination and host permissions.');
        if (status?.state === 'Moving' && torrent.state !== 'Moving') break;
      }
      if (!confirmed && (status?.state !== 'Moving' || torrent.state === 'Moving'))
        throw new Error(`Deluge has not confirmed the move.${status?.download_location ? ` Current folder: ${status.download_location}.` : ''} Check the destination and host permissions.`);
      await onMoved();
      if (controller.signal.aborted) return;
      onFeedback?.(confirmed ? 'Storage location updated.' : 'Deluge is moving the files.');
      onClose();
    } catch (reason) {
      if (!controller.signal.aborted) setError(reason.message || 'Deluge could not verify the storage location.');
    } finally {
      pending.current = null;
      if (!controller.signal.aborted) setBusy(false);
    }
  };
  return (
    <TransferActionBackdrop
      onMouseDown={(event) =>
        event.target === event.currentTarget && !busy && onClose()
      }
    >
      <section
        ref={modalRef}
        className="add-modal move-storage-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="move-storage-title"
      >
        <div className="modal-head">
          <div>
            <span className="drawer-eyebrow">TORRENT STORAGE</span>
            <h2 id="move-storage-title">Move downloaded files</h2>
          </div>
          <button
            className="icon-button"
            onClick={onClose}
            disabled={busy}
            aria-label="Close move storage"
          >
            <X size={18} />
          </button>
        </div>
        <form onSubmit={event => { event.preventDefault(); void move(); }}>
          <div className="move-storage-body">
            <div className="move-storage-icon">
              <HardDrive size={23} />
            </div>
            <div>
              <strong>{torrent.name}</strong>
              <span>Deluge will move the torrent data on its host.</span>
            </div>
            <label>
              <span>Destination folder</span>
              <div className="move-path-input">
                <FolderOpen size={16} />
                <input
                  disabled={busy}
                  value={destination}
                  onChange={(event) => { setDestination(event.target.value); setError(''); setCanRecheck(false); }}
                  onFocus={(event) => event.target.select()}
                  placeholder="/path/on/deluge/host"
                  data-initial-focus
                />
              </div>
            </label>
            {error && (
              <div className="form-error" role="alert">
                <AlertTriangle size={15} />
                <span>{error}</span>
                {canRecheck && <button type="button" className="secondary-button" onClick={() => move(true)}>Check status</button>}
              </div>
            )}
          </div>
          <div className="modal-foot">
            <button
              type="button"
              className="secondary-button"
              onClick={onClose}
              disabled={busy}
            >
              Cancel
            </button>
            <button type="submit" className="primary-button" disabled={busy}>
              {busy ? (
                <RefreshCw className="spin" size={16} />
              ) : (
                <HardDrive size={16} />
              )}
              {busy ? 'Checking move…' : canRecheck ? 'Retry move' : 'Move files'}
            </button>
          </div>
        </form>
      </section>
    </TransferActionBackdrop>
  );
}
function RenameTorrentModal({ torrent, onClose, onRenamed, onModalState }) {
  const modalRef = useRef(null);
  useModalFocus(modalRef);
  const [target, setTarget] = useState(null);
  const [name, setName] = useState('');
  const [draft, setDraft] = useState('');
  const [invalid, setInvalid] = useState(false);
  const [inspectAttempt, setInspectAttempt] = useState(0);
  const nameInput = useRef(null);
  const [busy, setBusy] = useState(false);
  useDialogDismiss(onClose, modalRef, Boolean(busy));
  const [error, setError] = useState('');
  const lifetime = useRef(null);
  const readFiles = async (signal) => filesFromSnapshot(await rpc('core.get_torrent_status', [
    torrent.hash, ['files', 'file_priorities', 'deck_padding_indices'],
  ], { signal }));
  useEffect(() => {
    const controller = new AbortController();
    lifetime.current = controller;
    setError('');
    readFiles(controller.signal).then(files => {
      if (controller.signal.aborted) return;
      const current = topLevelRenameTarget(files);
      setTarget(current);
      setName(current.path);
    }).catch(reason => {
      if (!controller.signal.aborted) setError(reason.message || 'Deluge could not inspect this torrent.');
    });
    return () => controller.abort();
  }, [torrent.hash, inspectAttempt]);
  useLayoutEffect(() => {
    if (target && document.activeElement === nameInput.current) nameInput.current.select();
  }, [target]);
  const editName = value => {
    setName(value);
    setInvalid(false);
    setError('');
    setDraft('');
  };
  useEffect(() => {
    deckModalState.locked = busy;
    onModalState?.(busy);
    return () => {
      deckModalState.locked = false;
      onModalState?.(false);
    };
  }, [busy, onModalState]);
  const submit = async (event) => {
    event.preventDefault();
    if (busy) return;
    const nextName = name.trim();
    if (!target) return;
    if (!isEntryName(nextName)) {
      setInvalid(true);
      setError(!nextName ? 'Enter a new file or folder name.'
        : /^\.+$/.test(nextName) ? 'Enter a name containing more than dots.'
        : 'Use a name without folder separators or control characters.');
      nameInput.current?.focus();
      return;
    }
    setBusy(true);
    setError('');
    try {
      const { signal } = lifetime.current;
      const files = await readFiles(signal);
      if (signal.aborted) return;
      const current = topLevelRenameTarget(files);
      if (current.kind !== target.kind || current.path !== target.path || current.index !== target.index) {
        // Surface Deluge's current target before offering to reapply the
        // draft. Restoring the text must never submit a rename on its own.
        setDraft(current.path === nextName ? '' : name);
        setTarget(current);
        setName(current.path);
        throw new Error('The name changed in Deluge. Review the current name before trying again.');
      }
      if (current.path === nextName) { onClose(); return; }
      const entry = current.kind === 'folder' ? { type: 'folder', folder: current.path }
        : { type: 'file', file: current, index: current.index };
      const { method, args, expectedPaths } = planFileRename(entry, nextName, files);
      const result = await rpc(method, [torrent.hash, ...args], { signal });
      if (result === false) throw new Error('Deluge declined the rename.');
      let confirmed = false;
      for (const delay of [0, 150, 350, 1150]) {
        if (delay) await new Promise(resolve => setTimeout(resolve, delay));
        if (signal.aborted) return;
        const updated = await readFiles(signal);
        if (updated.filter(file => expectedPaths.get(file.index) === file.path).length === expectedPaths.size) {
          confirmed = true;
          break;
        }
      }
      if (!confirmed) throw new Error('Deluge has not confirmed the new name. Check the file list before trying again.');
      await onRenamed();
      onClose();
    } catch (reason) {
      setError(reason.message || 'Deluge could not rename this torrent data.');
    } finally {
      setBusy(false);
    }
  };
  return (
    <TransferActionBackdrop
      onMouseDown={(event) =>
        event.target === event.currentTarget && !busy && onClose()
      }
    >
      <section
        ref={modalRef}
        className="add-modal move-storage-modal rename-torrent-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="rename-torrent-title"
      >
        <div className="modal-head">
          <div>
            <span className="drawer-eyebrow">TORRENT DATA</span>
            <h2 id="rename-torrent-title">
              Rename {target?.kind || 'torrent'}
            </h2>
          </div>
          <button
            className="icon-button"
            onClick={onClose}
            disabled={busy}
            aria-label="Close rename torrent"
          >
            <X size={18} />
          </button>
        </div>
        <form onSubmit={submit}>
          <div className="move-storage-body">
            <div className="move-storage-icon">
              <Pencil size={22} />
            </div>
            <div>
              <strong title={torrent.name} dir="auto">{torrent.name}</strong>
              <span>
                {target
                  ? `Renaming its top-level ${target.kind} on the Deluge host.`
                  : error ? 'File information unavailable.' : 'Inspecting torrent files…'}
              </span>
            </div>
            <label>
              <span>New {target?.kind || 'file or folder'} name</span>
              <div className="move-path-input">
                <Pencil size={15} />
                <input
                  value={name}
                  onChange={(event) => editName(event.target.value)}
                  aria-invalid={invalid || undefined}
                  aria-describedby={error ? 'rename-torrent-error' : undefined}
                  onFocus={(event) => event.target.select()}
                  placeholder="New name"
                  ref={nameInput}
                  readOnly={!target}
                  disabled={busy}
                  data-initial-focus
                />
              </div>
            </label>
            {error && (
              <div id="rename-torrent-error" className="form-error" role="alert">
                <AlertTriangle size={15} />
                <span>{error}</span>
              </div>
            )}
            {draft && <button type="button" className="secondary-button restore-rename-draft"
              disabled={busy} onClick={() => {
                editName(draft);
                nameInput.current?.focus();
              }}>Restore my draft</button>}
          </div>
          <div className="modal-foot">
            <button
              type="button"
              className="secondary-button"
              onClick={onClose}
              disabled={busy}
            >
              Cancel
            </button>
            {!target && error ? <button type="button" className="primary-button" onClick={() => {
              nameInput.current?.focus();
              setInspectAttempt(attempt => attempt + 1);
            }}><RefreshCw size={16} />Retry file information</button> : <button
              type="submit"
              className="primary-button"
              disabled={!target || busy}
            >
              {busy ? (
                <RefreshCw className="spin" size={16} />
              ) : (
                <Pencil size={16} />
              )}
              {busy ? 'Renaming…' : 'Rename'}
            </button>}
          </div>
        </form>
      </section>
    </TransferActionBackdrop>
  );
}
function modalTabStops(dialog) {
  return [...dialog.querySelectorAll('button, input, select, textarea, summary, a[href], [tabindex]')]
    .filter(element => element.tabIndex >= 0 && !element.matches(':disabled')
      && element.getClientRects().length && getComputedStyle(element).visibility === 'visible');
}

function focusModal(dialog) {
  const stops = modalTabStops(dialog);
  const initial = stops.find(element => element.hasAttribute('data-initial-focus')) || stops[0];
  if (!initial) dialog.tabIndex = -1;
  (initial || dialog).focus({ preventScroll: true });
}

function useModalFocus(ref, enabled = true) {
  useLayoutEffect(() => {
    if (!enabled) return;
    const opener = document.activeElement;
    const openerHash = opener?.closest('[data-virtual-hash]')?.dataset.virtualHash;
    const rowControl = opener?.matches('.row-menu') ? '.row-menu' : opener?.matches('input') ? 'input' : '.torrent-open, .mobile-transfer-open';
    modalStack.push(ref);
    const handleTab = (event) => {
      const dialog = ref.current;
      if (event.key !== 'Tab' || modalStack.at(-1) !== ref || !dialog) return;
      const stops = modalTabStops(dialog);
      const active = document.activeElement;
      const index = stops.indexOf(active);
      if (index === -1 && active !== dialog && dialog.contains(active)) {
        // A section jump focuses a heading or card outside the normal tab
        // sequence. Let Tab continue from its position in document order.
        const direction = event.shiftKey ? Node.DOCUMENT_POSITION_PRECEDING : Node.DOCUMENT_POSITION_FOLLOWING;
        if (stops.some(stop => active.compareDocumentPosition(stop) & direction)) return;
      }
      const edge = event.shiftKey ? index <= 0 : index === stops.length - 1 || index === -1;
      if (!edge) return;
      event.preventDefault();
      (event.shiftKey ? stops.at(-1) : stops[0])?.focus();
    };
    const keepFocusInside = (event) => {
      const dialog = ref.current;
      if (modalStack.at(-1) === ref && dialog && !dialog.contains(event.target)) focusModal(dialog);
    };
    document.addEventListener('keydown', handleTab, true);
    document.addEventListener('focusin', keepFocusInside, true);
    return () => {
      document.removeEventListener('keydown', handleTab, true);
      document.removeEventListener('focusin', keepFocusInside, true);
      const index = modalStack.lastIndexOf(ref);
      const wasTop = index === modalStack.length - 1;
      modalStack.splice(index, 1);
      if (wasTop) {
        const row = !opener?.isConnected && openerHash && document.querySelector(`[data-virtual-hash="${CSS.escape(openerHash)}"]`);
        const target = row ? row.querySelector(rowControl) : opener;
        if (target?.isConnected) target.focus({ preventScroll: true });
      }
    };
  }, [ref, enabled]);
  useLayoutEffect(() => {
    const dialog = ref.current;
    // The Add review can replace its contents with an error while staying open.
    if (enabled && modalStack.at(-1) === ref && dialog && !dialog.contains(document.activeElement)) focusModal(dialog);
  });
}
const preferenceSections = {
  refresh: 'Refresh interval', paths: 'Download locations', network: 'Network listening',
  proxy: 'Proxy', cache: 'Disk cache', plugins: 'Plugins', celebrations: 'Completion celebrations',
  shortcuts: 'Keyboard shortcuts', native: 'Native preferences',
};
const savedPreferenceMessages = {
  paths: 'Paths saved.', network: 'Network settings saved.',
  proxy: 'Proxy settings saved.', cache: 'Cache settings saved.',
};

function settingField(name, feedback) {
  const invalid = feedback?.field === name;
  return { name, 'aria-invalid': invalid || undefined, 'aria-describedby': invalid ? 'preference-feedback-' + sectionForField(name) : undefined };
}

function DiscardPreferences({ sections, onKeep, onDiscard }) {
  const ref = useRef(null);
  useModalFocus(ref);
  useDialogDismiss(onKeep, ref);
  return (
    <div className="preferences-discard-layer">
      <section ref={ref} className="preferences-discard" role="alertdialog" aria-modal="true"
        aria-labelledby="discard-preferences-title" aria-describedby="discard-preferences-detail">
        <h2 id="discard-preferences-title">Discard unsaved changes?</h2>
        <p id="discard-preferences-detail">Unsaved settings in {sections.map(key => preferenceSections[key]).join(', ')} will be lost.</p>
        <div>
          <button type="button" className="secondary-button" aria-label="Discard changes" onClick={onDiscard}>Discard changes</button>
          <button type="button" className="primary-button" aria-label="Keep editing" data-initial-focus onClick={onKeep}>Keep editing</button>
        </div>
      </section>
    </div>
  );
}

function PreferencesModal({
  refreshMs,
  setRefreshMs,
  downloadLocation,
  completedPath,
  moveCompleted,
  networkPort,
  randomPort,
  proxyEnabled,
  proxyHost,
  proxyPort,
  proxyType,
  proxyUsername,
  proxyPassword,
  hasProxyPassword,
  clearProxyPassword,
  cacheSize,
  cacheExpiry,
  plugins,
  pluginsError,
  onRetryPlugins,
  celebrateCompletions,
  onPathChange,
  onSavePaths,
  onDiscardSection,
  onSaveNetwork,
  onSaveProxy,
  onReloadProxy,
  onSaveCache,
  pathsBusy,
  pathsMessage,
  networkBusy,
  networkMessage,
  proxyBusy,
  proxyMessage,
  cacheBusy,
  cacheMessage,
  changedSections,
  savingAll,
  onSaveAll,
  settingsReady,
  settingsError,
  onRetry,
  onClose,
  onOpenNative,
}) {
  const dialogRef = useRef(null);
  const backdropRef = useRef(null);
  const [exitTarget, setExitTarget] = useState(null);
  const [query, setQuery] = useState('');
  const searchRef = useRef(null);
  const normalized = query.toLowerCase().trim();
  const words = normalized.split(/[\s_()+–—-]+/).filter(Boolean);
  const matchesTerms = terms => words.length ? words.every(word => terms.includes(word)) : terms.includes(normalized);
  const pluginMatches = (name, state) => matchesTerms(`plugins extensions ${state} ${name}`.toLowerCase());
  const enabledPlugins = plugins?.enabled.filter(name => pluginMatches(name, 'enabled')) || [];
  const availablePlugins = plugins?.available.filter(name => !plugins.enabled.includes(name) && pluginMatches(name, 'available')) || [];
  const pluginCount = enabledPlugins.length + availablePlugins.length;
  const pluginSummary = !plugins ? 'Loading plugins…' : normalized
    ? `${pluginCount} matching ${pluginCount === 1 ? 'plugin' : 'plugins'}`
    : `${plugins.enabled.length} enabled · ${plugins.available.length} available`;
  const matches = Object.keys(preferenceSections).filter(key => {
    if (key === 'plugins' && pluginCount) return true;
    const terms = preferenceSections[key].toLowerCase() + ' ' + preferenceTerms[key];
    return matchesTerms(terms);
  });
  useLayoutEffect(() => {
    const list = dialogRef.current?.querySelector('.preferences-content');
    if (list) list.scrollTop = 0;
  }, [query]);
  const [problemToFocus, focusProblem] = useState(null);
  useTransferViewport(backdropRef, true, true);
  useModalFocus(dialogRef);
  const saving = savingAll || pathsBusy || networkBusy || proxyBusy || cacheBusy;
  const finishLabel = savingAll ? 'Saving…' : changedSections.length ? 'Save and close' : 'Done';
  const leave = target => target === 'native' ? onOpenNative() : onClose();
  const requestExit = target => changedSections.length ? setExitTarget(target) : leave(target);
  useDialogDismiss(() => requestExit('close'), dialogRef, saving);
  const jumpToSection = section => {
    const card = dialogRef.current?.querySelector(`[data-preference="${section}"]`);
    card?.focus({ preventScroll: true });
    card?.scrollIntoView({ block: 'start', behavior: 'instant' });
  };
  const sectionFeedback = (section, message) => message && (
    <span className="path-message" id={`preference-feedback-${section}`}
      tabIndex={message.error ? -1 : undefined} role={message.error ? 'alert' : 'status'}>{message.text}</span>
  );
  const sectionActions = (section, label, busy, save, message) => (
    <div className="preference-actions">
      {changedSections.includes(section) && message?.code !== 'proxy-changed' &&
        <button type="button" className="secondary-button" disabled={saving}
          aria-label={`Discard unsaved edits to ${preferenceSections[section]}`}
          onClick={() => {
            onDiscardSection(section);
            jumpToSection(section);
          }}>Discard edits</button>}
      <button type="button" className="secondary-button" aria-label={busy ? 'Saving…' : label} disabled={!settingsReady || busy}
        onClick={async () => focusProblem(await save())}>{busy ? 'Saving…' : label}</button>
    </div>
  );
  const nativeAvailable =
    pluginMode() && typeof window.deluge?.preferences?.show === 'function';
  useLayoutEffect(() => {
    // A completed batch save enables its fields in React's next commit.
    // Focusing a disabled field earlier silently fails in WebKit.
    if (!problemToFocus || saving || exitTarget) return;
    const { section, field } = problemToFocus;
    // Save and close includes drafts outside the filtered results.
    if (!matches.includes(section)) {
      setQuery('');
      return;
    }
    const input = field && dialogRef.current?.querySelector(`[name="${field}"]:enabled`);
    const target = input || dialogRef.current?.querySelector(`#preference-feedback-${section}`);
    if (target) {
      target.focus({ preventScroll:true });
      target.scrollIntoView({ block:'center', behavior:'instant' });
    } else jumpToSection(section);
    focusProblem(null);
  }, [problemToFocus, saving, exitTarget, query]);
  return (
    <div className="modal-backdrop preferences-backdrop" ref={backdropRef}>
      <section
        ref={dialogRef}
        className="preferences-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="preferences-title"
        aria-hidden={exitTarget ? true : undefined}
        data-local-escape={query ? true : undefined}
        onKeyDown={event => {
          if (!event.nativeEvent.isComposing && !event.metaKey && !event.ctrlKey && !event.altKey && !event.shiftKey &&
              (event.key === 'ArrowDown' || event.key === 'ArrowUp') && matches.length) {
            // Preserve arrow keys inside editable fields, selects and checkboxes.
            const card = event.target.dataset.preference;
            const fromSearch = event.target === searchRef.current;
            if (fromSearch || card) {
              event.preventDefault();
              const down = event.key === 'ArrowDown';
              const next = fromSearch ? (down ? 0 : matches.length - 1) : matches.indexOf(card) + (down ? 1 : -1);
              if (matches[next]) jumpToSection(matches[next]);
              else searchRef.current?.focus();
              return;
            }
          }
          if (event.key !== 'Escape' || !query || event.nativeEvent.isComposing) return;
          event.preventDefault();
          event.stopPropagation();
          setQuery('');
          searchRef.current?.focus();
        }}
      >
        <div className="preferences-head">
          <div className="preferences-heading">
            <div className="preferences-logo" aria-hidden="true">
              <div className="brand-mark">
                <span />
                <span />
                <span />
              </div>
            </div>
            <h2 id="preferences-title">Deluge Preferences</h2>
            <Settings2 size={17} aria-hidden="true" />
          </div>
          <button
            className="icon-button"
            onClick={() => requestExit('close')}
            disabled={saving}
            aria-label="Close preferences"
          >
            <X size={24} />
          </button>
        </div>
        <div className="preferences-jump">
          <input ref={searchRef} type="search" aria-label="Find a setting" placeholder="Find a setting…"
            aria-keyshortcuts="ArrowDown ArrowUp Enter" title="Use ↑ or ↓ to browse matching sections, then Tab to edit"
            autoComplete="off" value={query} onChange={event => setQuery(event.target.value)}
            onKeyDown={event => {
              if (event.key === 'Enter' && !event.nativeEvent.isComposing && matches.length) {
                event.preventDefault();
                jumpToSection(matches[0]);
              }
            }} />
          <select aria-label="Jump to setting" value="" onChange={event => {
            const section = event.target.value;
            flushSync(() => setQuery(''));
            jumpToSection(section);
          }}>
            <option value="" disabled>Jump to…</option>
            {Object.entries(preferenceSections).map(([key, label]) =>
              <option key={key} value={key}>{label}{changedSections.includes(key) ? ' (unsaved)' : ''}</option>)}
          </select>
          <span className="deck-visually-hidden" role="status">
            {query && `${matches.length} matching ${matches.length === 1 ? 'section' : 'sections'}`}
          </span>
        </div>
        <div className="preferences-content" data-keyboard-scroll>
          {!matches.length && <div className="preferences-no-matches">
            <strong>No settings match your search.</strong>
            <button type="button" className="secondary-button" aria-label="Show all settings" onClick={() => {
              setQuery('');
              searchRef.current?.focus();
            }}>Show all settings</button>
          </div>}
          {settingsError && <div className="preferences-load-error" role="alert">
            <span>{settingsError}</span>
            <button className="secondary-button small" onClick={onRetry}>Retry settings</button>
          </div>}
          <section className="preferences-card refresh-preference" data-preference="refresh" hidden={!matches.includes('refresh')} tabIndex={-1} aria-label={preferenceSections.refresh}>
            <div className="preferences-card-icon">
              <RefreshCw size={22} />
            </div>
            <div className="preferences-card-copy">
              <strong>Auto-Refresh Interval</strong>
              <span>Adjust frequency of dashboard updates.</span>
            </div>
            <label className="preferences-select">
              <span>Interval</span>
              <select
                value={refreshMs}
                onChange={(event) => setRefreshMs(Number(event.target.value))}
                aria-label="Dashboard refresh interval"
              >
                {REFRESH_OPTIONS.map(([value, label]) => (
                  <option key={value} value={value}>
                    {label.replace(' seconds', 's').replace(' second', 's')}
                  </option>
                ))}
              </select>
            </label>
          </section>
          <section className="preferences-card path-preference" data-preference="paths" hidden={!matches.includes('paths')} tabIndex={-1} aria-label={preferenceSections.paths}>
            <div className="preferences-card-icon">
              <FolderOpen size={22} />
            </div>
            <div className="preferences-card-copy">
              <strong>Download locations</strong>
              <span>Choose where new and completed torrents are stored.</span>
              <label className="path-setting">
                <span>Download to</span>
                <input
                  disabled={!settingsReady || pathsBusy}
                  value={downloadLocation}
                  onChange={(event) =>
                    onPathChange('downloadLocation', event.target.value)
                  }
                  placeholder="D:\\Torrents"
                  aria-label="Download location"
                  {...settingField('downloadLocation', pathsMessage)}
                />
              </label>
              <label className="path-setting">
                <span>Move completed to</span>
                <input
                  disabled={!settingsReady || pathsBusy}
                  value={completedPath}
                  onChange={(event) =>
                    onPathChange('completedPath', event.target.value)
                  }
                  placeholder="D:\\Completed"
                  aria-label="Completed download location"
                  {...settingField('completedPath', pathsMessage)}
                />
              </label>
              <label className="path-check">
                <input
                  disabled={!settingsReady || pathsBusy}
                  type="checkbox"
                  checked={moveCompleted}
                  onChange={(event) =>
                    onPathChange('moveCompleted', event.target.checked)
                  }
                />{' '}
                Move completed torrents automatically
              </label>
              {sectionFeedback('paths', pathsMessage)}
            </div>
            {sectionActions('paths', 'Save paths', pathsBusy, onSavePaths, pathsMessage)}
          </section>
          <section className="preferences-card network-preference" data-preference="network" hidden={!matches.includes('network')} tabIndex={-1} aria-label={preferenceSections.network}>
            <div className="preferences-card-icon">
              <Network size={22} />
            </div>
            <div className="preferences-card-copy">
              <strong>Network listening</strong>
              <span>Set one incoming port or a range, such as 6881-6891.</span>
              <label className="path-setting">
                <span>Listen port</span>
                <input
                  disabled={!settingsReady || networkBusy}
                  type="text"
                  spellCheck={false}
                  value={networkPort}
                  onChange={(event) =>
                    onPathChange('networkPort', event.target.value)
                  }
                  aria-label="Listen port"
                  {...settingField('networkPort', networkMessage)}
                />
              </label>
              <label className="path-check">
                <input
                  disabled={!settingsReady || networkBusy}
                  type="checkbox"
                  checked={randomPort}
                  onChange={(event) =>
                    onPathChange('randomPort', event.target.checked)
                  }
                />{' '}
                Randomize port on startup
              </label>
              {sectionFeedback('network', networkMessage)}
            </div>
            {sectionActions('network', 'Save network', networkBusy, onSaveNetwork, networkMessage)}
          </section>
          <section className="preferences-card proxy-preference" data-preference="proxy" hidden={!matches.includes('proxy')} tabIndex={-1} aria-label={preferenceSections.proxy}>
            <div className="preferences-card-icon">
              <ShieldCheck size={22} />
            </div>
            <div className="preferences-card-copy">
              <strong>Proxy</strong>
              <span>Route tracker and peer connections through a proxy.</span>
              <label className="path-check">
                <input
                  disabled={!settingsReady || proxyBusy}
                  type="checkbox"
                  checked={proxyEnabled}
                  onChange={(event) =>
                    onPathChange('proxyEnabled', event.target.checked)
                  }
                />{' '}
                Enable proxy
              </label>
              <label className="path-setting">
                <span>Type</span>
                <select
                  disabled={!settingsReady || proxyBusy || !proxyEnabled}
                  value={proxyEnabled ? proxyType : ''}
                  onChange={(event) =>
                    onPathChange('proxyType', event.target.value)
                  }
                  aria-label="Proxy type"
                  {...settingField('proxyType', proxyMessage)}
                >
                  {!proxyEnabled && <option value="">Disabled</option>}
                  <option value="HTTP">HTTP</option>
                  <option value="SOCKS5">SOCKS5</option>
                  <option value="SOCKS4">SOCKS4</option>
                  <option value="SOCKS5_AUTH">SOCKS5 with authentication</option>
                  <option value="HTTP_AUTH">HTTP with authentication</option>
                  <option value="I2P">I2P</option>
                </select>
              </label>
              <label className="path-setting">
                <span>Host</span>
                <input
                  disabled={!settingsReady || proxyBusy}
                  value={proxyHost}
                  onChange={(event) =>
                    onPathChange('proxyHost', event.target.value)
                  }
                  placeholder="proxy.example.com"
                  aria-label="Proxy host"
                  {...settingField('proxyHost', proxyMessage)}
                />
              </label>
              <label className="path-setting">
                <span>Port</span>
                <input
                  disabled={!settingsReady || proxyBusy}
                  type="number"
                  min="1"
                  max="65535"
                  value={proxyPort}
                  onChange={(event) =>
                    onPathChange('proxyPort', event.target.value)
                  }
                  aria-label="Proxy port"
                  {...settingField('proxyPort', proxyMessage)}
                />
              </label>
              {proxyEnabled && proxyType.endsWith('_AUTH') && <>
                <label className="path-setting">
                  <span>Username</span>
                  <input aria-label="Proxy username" autoComplete="off" spellCheck={false}
                    disabled={!settingsReady || proxyBusy} value={proxyUsername}
                    onChange={event => onPathChange('proxyUsername', event.target.value)} />
                </label>
                <label className="path-setting">
                  <span>Password</span>
                  <input type="password" aria-label="Proxy password" autoComplete="new-password"
                    placeholder={hasProxyPassword ? 'Leave blank to keep saved password' : ''}
                    disabled={!settingsReady || proxyBusy || clearProxyPassword} value={proxyPassword}
                    onChange={event => onPathChange('proxyPassword', event.target.value)} />
                </label>
                {hasProxyPassword && <label className="path-check">
                  <input type="checkbox" checked={clearProxyPassword} disabled={!settingsReady || proxyBusy}
                    onChange={event => onPathChange('clearProxyPassword', event.target.checked)} />
                  {' '}Clear saved proxy password
                </label>}
              </>}
              {sectionFeedback('proxy', proxyMessage)}
              {proxyMessage?.code === 'proxy-changed' && <button className="secondary-button" disabled={saving}
                onClick={async () => {
                  if (await onReloadProxy()) requestAnimationFrame(() => dialogRef.current?.querySelector('[name="proxyHost"]')?.focus());
                }}>Reload proxy settings</button>}
            </div>
            {sectionActions('proxy', 'Save proxy', proxyBusy, onSaveProxy, proxyMessage)}
          </section>
          <section className="preferences-card cache-preference" data-preference="cache" hidden={!matches.includes('cache')} tabIndex={-1} aria-label={preferenceSections.cache}>
            <div className="preferences-card-icon">
              <HardDrive size={22} />
            </div>
            <div className="preferences-card-copy">
              <strong>Disk cache</strong>
              <span>Control the cache size and expiry used by Deluge.</span>
              <label className="path-setting">
                <span>Cache size (16 KiB blocks)</span>
                <input
                  disabled={!settingsReady || cacheBusy}
                  type="number"
                  min="-1"
                  step="1"
                  value={cacheSize}
                  onChange={(event) =>
                    onPathChange('cacheSize', event.target.value)
                  }
                  aria-label="Cache size in 16 KiB blocks"
                  {...settingField('cacheSize', cacheMessage)}
                />
              </label>
              <label className="path-setting">
                <span>Expiry (seconds)</span>
                <input
                  disabled={!settingsReady || cacheBusy}
                  type="number"
                  min="-1"
                  step="1"
                  value={cacheExpiry}
                  onChange={(event) =>
                    onPathChange('cacheExpiry', event.target.value)
                  }
                  aria-label="Cache expiry in seconds"
                  {...settingField('cacheExpiry', cacheMessage)}
                />
              </label>
              {sectionFeedback('cache', cacheMessage)}
            </div>
            {sectionActions('cache', 'Save cache', cacheBusy, onSaveCache, cacheMessage)}
          </section>
          <section className="preferences-card plugin-preference" data-preference="plugins" hidden={!matches.includes('plugins')} tabIndex={-1} aria-label={preferenceSections.plugins}>
            <div className="preferences-card-icon">
              <Zap size={22} />
            </div>
            <div className="preferences-card-copy">
              <strong>Plugins</strong>
              {pluginsError ? <span role="status">Couldn’t load the plugin list.</span>
                : <span>{pluginSummary}</span>}
              {plugins && <div className="plugin-list">
                {enabledPlugins.map((name) => (
                  <span key={name} className="plugin-chip enabled">
                    {name}
                    <b>Enabled</b>
                  </span>
                ))}
                {availablePlugins.map((name) => (
                  <span key={name} className="plugin-chip">
                    {name}
                    <b>Available</b>
                  </span>
                ))}
              </div>}
              {pluginsError && <button type="button" className="secondary-button small" onClick={onRetryPlugins}>Retry plugins</button>}
            </div>
          </section>
          <section className="preferences-card celebration-preference" data-preference="celebrations" hidden={!matches.includes('celebrations')} tabIndex={-1} aria-label={preferenceSections.celebrations}>
            <div className="preferences-card-icon">
              <Sparkles size={22} />
            </div>
            <div className="preferences-card-copy">
              <strong>Completion celebrations</strong>
              <span>Show a small celebration when a torrent finishes.</span>
              <label className="path-check">
                <input
                  type="checkbox"
                  checked={celebrateCompletions}
                  onChange={(event) =>
                    onPathChange('celebrateCompletions', event.target.checked)
                  }
                />{' '}
                Enable celebrations
              </label>
            </div>
          </section>
          <section className="preferences-card keyboard-help" data-preference="shortcuts" hidden={!matches.includes('shortcuts')} tabIndex={-1} aria-label={preferenceSections.shortcuts}>
            <div className="preferences-card-icon">
              <Keyboard size={22} />
            </div>
            <div className="preferences-card-copy">
              <strong>Keyboard Shortcuts</strong>
              <span>Paste a magnet link or torrent URL in the library to review it.</span>
            </div>
            <dl className="preference-shortcuts">
              {preferenceShortcuts.map(([label, keys]) => <div key={label}><dt>{label}</dt><dd><kbd>{keys}</kbd></dd></div>)}
            </dl>
          </section>
          <section className="preferences-card native-preferences" data-preference="native" hidden={!matches.includes('native')} tabIndex={-1} aria-label={preferenceSections.native}>
            <div className="preferences-card-icon">
              <Settings2 size={22} />
            </div>
            <div className="preferences-card-copy">
              <strong>Native Application Preferences</strong>
              <span>Open the core Deluge application settings panel.</span>
            </div>
            <button
              className="secondary-button"
              onClick={() => requestExit('native')}
              disabled={!nativeAvailable || saving}
              aria-label="Open native Deluge Preferences"
            >
              <Settings2 size={16} />
              {nativeAvailable
                ? 'Open Native Panel'
                : 'Native Panel Unavailable'}
            </button>
          </section>
        </div>
        <div className="preferences-footer">
          <span role="status">{changedSections.length ? <>
            <span className="preferences-unsaved-list">Unsaved changes in {changedSections.map(key => preferenceSections[key]).join(', ')}.</span>
            <span className="preferences-unsaved-count" aria-hidden="true">{changedSections.length} unsaved {changedSections.length === 1 ? 'section' : 'sections'}</span>
          </> : 'Refresh and celebrations are saved in this browser.'}</span>
          <button className="primary-button" aria-label={finishLabel} disabled={saving} onClick={async () => {
            if (!changedSections.length) return onClose();
            const problem = await onSaveAll();
            if (problem) focusProblem(problem);
            else onClose();
          }}>
            {finishLabel}
          </button>
        </div>
      </section>
      {exitTarget && <DiscardPreferences sections={changedSections} onKeep={() => setExitTarget(null)} onDiscard={() => {
        // Return focus to Preferences before it restores the dashboard opener.
        flushSync(() => setExitTarget(null));
        leave(exitTarget);
      }} />}
    </div>
  );
}

const preferenceShortcuts = [
  ['Command palette', 'Ctrl / ⌘ + K'], ['Focus search', '/'],
  ['Show all palette matches', 'Ctrl / ⌘ + Enter'],
  ['Add torrent', 'A'], ['Torrent actions', 'Shift + F10'],
  ['Sort ties on a heading', 'Shift + Enter'], ['Move a heading', 'Shift + ← / →'],
  ['Next theme', 'T'], ['Previous theme', 'Shift + T'],
  ['Darkhand theme', 'D'], ['Close panel', 'Esc'],
];
// Search labels and synonyms only. Never index form values or credentials.
const preferenceTerms = {
  refresh: 'auto refresh dashboard updates speed polling frequency seconds',
  paths: 'path downloads folder directory move completed to automatically storage torrents',
  network: 'listen port range incoming randomize startup',
  proxy: 'enable disabled host port type tracker peer connection socks4 socks5 http i2p with authentication username clear saved password',
  cache: 'size in blocks 16 kib expiry seconds',
  plugins: 'enabled available extensions',
  celebrations: 'enable finished torrent confetti animation',
  shortcuts: 'keys hotkeys paste magnet url theme search ' + preferenceShortcuts.flat().join(' ').toLowerCase(),
  native: 'open panel core application deluge advanced settings',
};

function DeckPreferences({ daemonGeneration, onClose }) {
  const generation = useRef(daemonGeneration.current);
  const lifetime = useRef(null);
  useLayoutEffect(() => {
    const controller = new AbortController();
    lifetime.current = controller;
    return () => controller.abort();
  }, []);
  const settingsRpc = async (method, params) => {
    const signal = lifetime.current.signal;
    const checkSession = () => {
      signal.throwIfAborted();
      if (generation.current !== daemonGeneration.current) throw new Error('The daemon connection changed.');
    };
    checkSession();
    const result = await rpc(method, params, { signal });
    checkSession();
    return result;
  };
  const [settingsReady, setSettingsReady] = useState(false);
  const [settingsError, setSettingsError] = useState('');
  const [refreshMs, setRefreshMs] = useState(
    () => {
      const saved = Number(localStorage.getItem('deck-refresh-ms'));
      return REFRESH_OPTIONS.some(([value]) => value === saved) ? saved : 1500;
    },
  );
  const [plugins, setPlugins] = useState(null);
  const [pluginsError, setPluginsError] = useState(false);
  const [pluginAttempt, setPluginAttempt] = useState(0);
  const baseline = useRef(null);
  const [loadAttempt, setLoadAttempt] = useState(0);
  const [celebrateCompletions, setCelebrateCompletions] = useState(
    () => localStorage.getItem('deck-celebrations') === 'true',
  );
  const [paths, setPaths] = useState(() => preferenceFormValues({}));
  const [busy, setBusy] = useState({});
  const [messages, setMessages] = useState({});
  const [savingAll, setSavingAll] = useState(false);
  const changedSections = changedPreferenceSections(baseline.current, paths);
  useEffect(() => {
    let active = true;
    setPluginsError(false);
    settingsRpc('web.get_plugins')
      .then((result) => {
        if (!Array.isArray(result?.enabled_plugins) || !Array.isArray(result?.available_plugins))
          throw new Error('Invalid plugin list.');
        if (active) setPlugins({ enabled: result.enabled_plugins, available: result.available_plugins });
      })
      .catch(() => { if (active) setPluginsError(true); });
    return () => {
      active = false;
    };
  }, [pluginAttempt]);
  useEffect(() => {
    let active = true;
    setSettingsError('');
    settingsRpc('core.get_config_values', [preferenceKeys])
      .then((config) => {
        if (!active) return;
        baseline.current = preferenceFormValues(config);
        setPaths(baseline.current);
        setSettingsReady(true);
      })
      .catch((reason) => {
        if (active) setSettingsError(reason.message || 'Unable to load settings from Deluge.');
      });
    return () => { active = false; };
  }, [loadAttempt]);
  const onPathChange = (key, value) => {
    if (key === 'celebrateCompletions') {
      setCelebrateCompletions(Boolean(value));
      localStorage.setItem('deck-celebrations', String(value));
      window.dispatchEvent(
        new CustomEvent('deck-settings', {
          detail: { celebrateCompletions: Boolean(value) },
        }),
      );
      return;
    }
    setPaths(current => {
      if (key === 'clearProxyPassword' && value) return { ...current, clearProxyPassword: true, proxyPassword: '' };
      if ((key === 'proxyEnabled' && !value) || (key === 'proxyType' && !value.endsWith('_AUTH')))
        return { ...current, [key]: value, proxyUsername: baseline.current.proxyUsername, proxyPassword: '', clearProxyPassword: false };
      return { ...current, [key]: value };
    });
    const section = sectionForField(key);
    setMessages(current => ({ ...current, [section]: '' }));
  };
  const saveSection = async section => {
    if (!settingsReady || busy[section]) return { section };
    setBusy(current => ({ ...current, [section]: true }));
    setMessages(current => ({ ...current, [section]: '' }));
    try {
      const saved = await savePreferenceSection(settingsRpc, section, baseline.current, paths);
      baseline.current = { ...baseline.current, ...saved };
      setPaths(current => ({ ...current, ...saved }));
      setMessages(current => ({ ...current, [section]: { text:savedPreferenceMessages[section] } }));
      return null;
    } catch (reason) {
      if (reason.reported) {
        baseline.current = { ...baseline.current, ...reason.reported };
        setPaths(current => ({ ...current, ...reason.reported, ...reason.remaining }));
      }
      const problem = { section, field:reason.field, code:reason.code, error:true, text:reason.message || 'Unable to save settings.' };
      setMessages(current => ({ ...current, [section]: problem }));
      return problem;
    } finally {
      setBusy(current => ({ ...current, [section]: false }));
    }
  };
  const reloadProxy = async () => {
    setBusy(current => ({ ...current, proxy:true }));
    try {
      const result = await settingsRpc('core.get_config_values', [['proxy']]);
      if (!result?.proxy || typeof result.proxy !== 'object' || Array.isArray(result.proxy))
        throw new Error('Deluge did not return its proxy settings.');
      const saved = proxyFormValues(result.proxy);
      baseline.current = { ...baseline.current, ...saved };
      setPaths(current => ({ ...current, ...saved }));
      setMessages(current => ({ ...current, proxy:{ text:'Current proxy settings loaded.' } }));
      return true;
    } catch (reason) {
      setMessages(current => ({ ...current, proxy:{ error:true, code:'proxy-changed', text:reason.message || 'Unable to reload proxy settings.' } }));
      return false;
    } finally { setBusy(current => ({ ...current, proxy:false })); }
  };
  const saveAll = async () => {
    setSavingAll(true);
    try {
      for (const section of changedSections) {
        const problem = await saveSection(section);
        if (problem) return problem;
      }
    } finally {
      setSavingAll(false);
    }
    return null;
  };
  useEffect(() => {
    localStorage.setItem('deck-refresh-ms', String(refreshMs));
    window.dispatchEvent(
      new CustomEvent('deck-settings', { detail: { refreshMs } }),
    );
  }, [refreshMs]);
  const openNative = () => {
    const preferences = window.deluge?.preferences;
    if (pluginMode() && typeof preferences?.show === 'function') {
      onClose();
      requestAnimationFrame(() => {
        if (
          typeof window.__DELUGE_DECK_SHOW_NATIVE_PREFERENCES__ === 'function'
        )
          window.__DELUGE_DECK_SHOW_NATIVE_PREFERENCES__();
        else preferences.show();
      });
    }
  };
  return (
    <PreferencesModal
      refreshMs={refreshMs}
      setRefreshMs={setRefreshMs}
      plugins={plugins}
      pluginsError={pluginsError}
      onRetryPlugins={() => setPluginAttempt(value => value + 1)}
      celebrateCompletions={celebrateCompletions}
      {...paths}
      onPathChange={onPathChange}
      onDiscardSection={section => {
        const saved = preferenceSectionValues(section, baseline.current);
        setPaths(current => ({ ...current, ...saved }));
        setMessages(current => ({ ...current, [section]: '' }));
      }}
      onSavePaths={() => saveSection('paths')}
      onSaveNetwork={() => saveSection('network')}
      pathsBusy={busy.paths}
      pathsMessage={messages.paths}
      networkBusy={busy.network}
      networkMessage={messages.network}
      onSaveProxy={() => saveSection('proxy')}
      onReloadProxy={reloadProxy}
      proxyBusy={busy.proxy}
      proxyMessage={messages.proxy}
      onSaveCache={() => saveSection('cache')}
      cacheBusy={busy.cache}
      cacheMessage={messages.cache}
      changedSections={changedSections}
      onSaveAll={saveAll}
      savingAll={savingAll}
      settingsReady={settingsReady && !savingAll}
      settingsError={settingsError}
      onRetry={() => setLoadAttempt(attempt => attempt + 1)}
      onClose={onClose}
      onOpenNative={openNative}
    />
  );
}
function AddModal({
  initialFiles = [],
  daemonGeneration,
  existingTorrents = [],
  onOpenExisting,
  onClose,
  onAdded,
  onFeedback,
  onRemoved,
  onModalState,
}) {
  const preferencesOverlayHost = useViewportOverlayHost();
  if (initialFiles?.kind === 'remove')
    return (
      <RemoveModal
        targets={initialFiles.targets}
        names={initialFiles.names}
        onClose={onClose}
        onModalState={onModalState}
        onRemove={async (targets, removeData) => {
          const result = await rpc('core.remove_torrents', [targets, removeData]);
          await onAdded();
          assertRemovalResult(result, targets);
          onClose();
          onRemoved();
        }}
      />
    );
  if (initialFiles?.kind === 'move')
    return (
      <MoveStorageModal
        torrent={initialFiles.torrent}
        onClose={onClose}
        onModalState={onModalState}
        onMoved={onAdded}
        onFeedback={onFeedback}
      />
    );
  if (initialFiles?.kind === 'rename')
    return (
      <RenameTorrentModal
        torrent={initialFiles.torrent}
        onClose={onClose}
        onModalState={onModalState}
        onRenamed={onAdded}
      />
    );
  if (initialFiles?.kind === 'preferences')
    return preferencesOverlayHost
      ? createPortal(<DeckPreferences daemonGeneration={daemonGeneration} onClose={onClose} />, preferencesOverlayHost)
      : null;
  return (
    <AddTorrentModal
      initialFiles={Array.isArray(initialFiles) ? initialFiles : initialFiles?.files || []}
      initialNotice={initialFiles?.notice || ''}
      initialLink={initialFiles?.kind === 'link' ? initialFiles.link : null}
      onFeedback={onFeedback}
      existingTorrents={existingTorrents}
      onOpenExisting={onOpenExisting}
      onClose={onClose}
      onAdded={onAdded}
      onModalState={onModalState}
    />
  );
}
function ReviewNavigation({ kind, query, setQuery, page, pageCount, goToPage, matchCount }) {
  const payload = kind === 'files';
  const search = value => { setQuery(value); goToPage(0); };
  return <div className="payload-browser-controls">
    <label className="payload-search">
      <Search size={15} aria-hidden="true" />
      <input type="search" aria-label={payload ? 'Search files to download' : 'Search queued torrents'}
        placeholder={payload ? 'Search file paths…' : 'Search torrent names…'} value={query}
        onChange={event => search(event.target.value)} data-local-escape={query ? true : undefined}
        onKeyDown={event => {
          if (event.key === 'Escape' && query) {
            event.preventDefault();
            event.stopPropagation();
            search('');
          }
        }} />
    </label>
    {(Boolean(query.trim()) || pageCount > 1) && <div className="payload-page" role="group" aria-label={payload ? 'File pages' : 'Queue pages'}>
      <span role="status">{pageCount > 1 ? `Page ${page + 1} of ${pageCount}` : `${matchCount} ${matchCount === 1 ? 'match' : 'matches'}`}</span>
      {pageCount > 1 && <div className="review-bulk-actions">
        <button type="button" onClick={() => goToPage(page - 1)} disabled={page === 0}>Previous {kind}</button>
        <button type="button" onClick={() => goToPage(page + 1)} disabled={page === pageCount - 1}>Next {kind}</button>
      </div>}
    </div>}
  </div>;
}
function selectedPayloadBytes(payload, selection) {
  if (!selection?.size || payload?.status !== 'ready') return 0;
  if (selection.size === payload.files.length) return payload.totalBytes;
  return payload.files.reduce((bytes, entry) =>
    bytes + (selection.has(entry.index) ? entry.size : 0), 0);
}
function PayloadReview({ name, payload, selection, setSelection, hidden, included, setIncluded }) {
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(0);
  const [collapsed, setCollapsed] = useState(() => new Set());
  const list = useRef(null);
  const pageSize = 80;
  const scoped = Boolean(query.trim());
  const tree = useMemo(() => buildFileTree(payload?.files || []), [payload]);
  const { rows, indexes } = useMemo(() => browseFiles(tree, query, collapsed), [tree, query, collapsed]);
  const selectedBytes = useMemo(() => selectedPayloadBytes(payload, selection), [payload, selection]);
  const pageCount = Math.max(1, Math.ceil(rows.length / pageSize));
  const visiblePage = Math.min(page, pageCount - 1);
  const first = visiblePage * pageSize;
  const applySelection = (targets, selected) => setSelection(current => {
    const next = new Set(current);
    for (const index of targets) {
      if (selected) next.add(index);
      else next.delete(index);
    }
    return next;
  });
  const selectMatches = selected => {
    if (!scoped) setSelection(() => new Set(selected ? payload.files.map(file => file.index) : []));
    else applySelection(indexes.map(position => payload.files[position].index), selected);
  };
  const toggleFolder = folder => setCollapsed(current => {
    const next = new Set(current);
    if (next.has(folder)) next.delete(folder);
    else next.add(folder);
    return next;
  });
  const goToPage = next => {
    setPage(next);
    if (list.current) list.current.scrollTop = 0;
  };

  return (
    <section id="add-payload-view" className="torrent-payload-review" aria-label="Files to download" hidden={hidden}>
      <div className="review-pane-heading payload-review-heading">
        <div>
          <span>FILES TO DOWNLOAD</span>
          <strong title={name}>{name}</strong>
          <small>{payload?.status === 'ready'
            ? `${selection.size} of ${payload.files.length} selected · ${formatBytes(selectedBytes)}`
            : payload?.status === 'error' ? 'Could not read contents' : 'Reviewing torrent metadata'}</small>
        </div>
        {payload?.status === 'ready' && <div className="review-bulk-actions">
          <button type="button" disabled={scoped ? !indexes.length : !payload.files.length} onClick={() => selectMatches(true)}>{scoped ? 'Select matches' : 'Select all'}</button>
          <button type="button" disabled={scoped ? !indexes.length : !payload.files.length} onClick={() => selectMatches(false)}>{scoped ? 'Clear matches' : 'Select none'}</button>
        </div>}
      </div>
      {(!included || payload?.status === 'error' || (payload?.status === 'ready' && !selection.size)) && (
        <div className="payload-inclusion">
          <span>{!included ? 'Skipped in this batch' : payload?.status === 'error' ? 'Cannot add this torrent' : 'No files selected'}</span>
          <button type="button" onClick={() => setIncluded(!included)}>
            {included ? 'Skip torrent' : 'Include torrent'}
          </button>
        </div>
      )}
      {payload?.status === 'ready' && (query || payload.files.length >= 10 || pageCount > 1) && (
        <ReviewNavigation kind="files" query={query} setQuery={setQuery} page={visiblePage}
          pageCount={pageCount} goToPage={goToPage} matchCount={indexes.length} />
      )}
      <div className="payload-file-list" ref={list}>
        {payload?.status === 'loading' && <div className="payload-state"><RefreshCw className="spin" size={18} /> Reading torrent contents…</div>}
        {payload?.status === 'error' && <div className="payload-state payload-error"><AlertTriangle size={18} /> {payload.error}</div>}
        {payload?.status === 'ready' && !rows.length && <div className="payload-state">
          {scoped ? 'No file paths match your search.' : 'This torrent has no downloadable files.'}
        </div>}
        {rows.slice(first, first + pageSize).map(entry => {
          const indent = { '--payload-depth': Math.min(entry.depth, 4) };
          if (entry.type === 'folder') {
            const targets = entry.indexes.map(position => payload.files[position].index);
            const selected = targets.reduce((count, index) => count + Number(selection.has(index)), 0);
            return <div className="payload-folder-row" key={`folder:${entry.folder}`} style={indent}>
              <label className="payload-folder-check">
                <input type="checkbox" aria-label={`${scoped ? 'Download matches in' : 'Download folder'} ${entry.folder}`}
                  checked={selected === targets.length} ref={input => { if (input) input.indeterminate = selected > 0 && selected < targets.length; }}
                  onChange={event => applySelection(targets, event.target.checked)} />
              </label>
              <button className="payload-folder-toggle" type="button" aria-expanded={!entry.collapsed} disabled={scoped}
                aria-label={`${entry.collapsed ? 'Expand' : 'Collapse'} ${entry.folder}`} onClick={() => toggleFolder(entry.folder)}>
                <ChevronRight size={14} aria-hidden="true" />
                <FolderOpen size={15} aria-hidden="true" />
                <span title={entry.folder}>{entry.name}</span>
                <small>{selected}/{targets.length}</small>
              </button>
            </div>;
          }
          const { file } = entry;
          return <label className="payload-file-row" key={`file:${file.index}`} style={indent}>
            <input type="checkbox" checked={selection.has(file.index)} aria-label={`Download ${file.path}`}
              onChange={event => applySelection([file.index], event.target.checked)} />
            <FileArchive size={14} aria-hidden="true" />
            <span title={file.path}>{entry.name}</span>
            <small>{formatBytes(file.size)}</small>
          </label>;
        })}
      </div>
    </section>
  );
}
// macOS filenames may use decomposed accents even when users type composed ones.
const reviewNameKey = name => name.normalize('NFC').toLowerCase();

function AddTorrentModal({
  initialFiles = [],
  initialNotice = '',
  initialLink,
  onFeedback,
  existingTorrents = [],
  onOpenExisting,
  onClose,
  onAdded,
  onModalState,
}) {
  const modalRef = useRef(null);
  const backdropRef = useRef(null);
  const bodyRef = useRef(null);
  const reviewScroll = useRef(0);
  const contentsButton = useRef(null);
  const compact = useViewportQuery(COMPACT_TRANSFER_QUERY);
  useTransferViewport(backdropRef, compact);
  useModalFocus(modalRef);
  const [tab, setTab] = useState(initialLink?.kind || 'files');
  const [reviewPane, setReviewPane] = useState('payload');
  const [optionsOpen, setOptionsOpen] = useState(false);
  const [files, setFiles] = useState(initialFiles);
  const [queueQuery, setQueueQuery] = useState('');
  const [queuePage, setQueuePage] = useState(0);
  const queueList = useRef(null);
  const queuePageSize = 40;
  const queueFilter = reviewNameKey(queueQuery.trim());
  const queuedMatches = useMemo(() => queueFilter ? files.filter(file => reviewNameKey(file.name).includes(queueFilter)) : files, [files, queueFilter]);
  const queuePageCount = Math.max(1, Math.ceil(queuedMatches.length / queuePageSize));
  const visibleQueuePage = Math.min(queuePage, queuePageCount - 1);
  const goToQueuePage = page => {
    setQueuePage(page);
    if (queueList.current) queueList.current.scrollTop = 0;
  };
  const [selectedAddFiles, setSelectedAddFiles] = useState(
    () => new Set(initialFiles.map((file) => file.name)),
  );
  const [addFilePriorities, setAddFilePriorities] = useState(() =>
    Object.fromEntries(initialFiles.map((file) => [file.name, 4])),
  );
  const [torrentPayloads, setTorrentPayloads] = useState(() =>
    Object.fromEntries(initialFiles.map((file) => [file.name, { status: 'loading', files: [] }])),
  );
  const [selectedPayloadFiles, setSelectedPayloadFiles] = useState(() =>
    Object.fromEntries(initialFiles.map((file) => [file.name, new Set()])),
  );
  const [activeTorrentName, setActiveTorrentName] = useState(
    () => initialFiles[0]?.name || '',
  );
  const [addDefaults, setAddDefaults] = useState(null);
  const [addOverrides, setAddOverrides] = useState({});
  const [freeSpace, setFreeSpace] = useState(null);
  const [uploadProgress, setUploadProgress] = useState('');
  const [magnet, setMagnet] = useState(initialLink?.kind === 'magnet' ? initialLink.text : '');
  const [url, setUrl] = useState(initialLink?.kind === 'url' ? initialLink.text : '');
  const [pasteNotice, setPasteNotice] = useState('');
  const [fileNotice, setFileNotice] = useState(initialNotice);
  const [duplicateFiles, setDuplicateFiles] = useState(0);
  const [path, setPath] = useState('');
  const paused = addOverrides.add_paused ?? addDefaults?.add_paused;
  const sequential = addOverrides.sequential_download ?? addDefaults?.sequential_download;
  const setAddOption = (key, value) => setAddOverrides(current => {
    const next = { ...current };
    if (value === undefined) delete next[key];
    else next[key] = value;
    return next;
  });
  useEffect(() => {
    const controller = new AbortController();
    const keys = ['add_paused', 'sequential_download', 'pre_allocate_storage'];
    rpc('core.get_config_values', [keys], { signal: controller.signal })
      .then(result => {
        if (!controller.signal.aborted) setAddDefaults(Object.fromEntries(
          keys.filter(key => typeof result?.[key] === 'boolean').map(key => [key, result[key]])));
      })
      .catch(() => { if (!controller.signal.aborted) setAddDefaults({}); });
    return () => controller.abort();
  }, []);
  const [busy, setBusy] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [error, setError] = useState('');
  useDialogDismiss(error ? () => setError('') : onClose, modalRef, busy);
  const input = useRef();
  const pickerButton = useRef(null);
  const pasteAttempt = useRef(0);
  const invalidatePaste = () => {
    pasteAttempt.current++;
    setPasteNotice('');
  };
  const submission = useRef(null);
  const inspections = useRef(new Map());
  const reviewedNames = useRef(new Map());
  const inspectionQueue = useRef(Promise.resolve());
  const showOptions = compact && optionsOpen;
  const toggleOptions = () => {
    invalidatePaste();
    if (!optionsOpen) reviewScroll.current = bodyRef.current?.scrollTop || 0;
    setOptionsOpen(current => !current);
  };
  useLayoutEffect(() => {
    if (compact && bodyRef.current) bodyRef.current.scrollTop = optionsOpen ? 0 : reviewScroll.current;
  }, [compact, optionsOpen]);
  const selectSource = next => {
    setTab(next);
    invalidatePaste();
  };
  const reviewLink = link => {
    if (link.kind === 'magnet') setMagnet(link.text);
    else setUrl(link.text);
    selectSource(link.kind);
    bodyRef.current?.querySelector(`[data-transfer-source="${link.kind}"]`)?.focus();
  };
  const pasteLink = async () => {
    // A clipboard permission prompt may finish after a newer edit or tab switch.
    const attempt = ++pasteAttempt.current;
    try {
      const link = readTransferLink(await navigator.clipboard.readText());
      if (attempt !== pasteAttempt.current) return;
      if (!link) throw new Error('Copy a magnet link or direct torrent URL first.');
      reviewLink(link);
    } catch (reason) {
      if (attempt !== pasteAttempt.current) return;
      setPasteNotice(reason.name === 'NotAllowedError'
        ? tab === 'files' ? 'Choose Magnet or URL, then paste into the field.' : 'Paste directly into the link field.'
        : reason.message);
    }
  };
  useEffect(() => {
    const locked = busy || Boolean(error);
    deckModalState.locked = locked;
    onModalState?.(locked);
    return () => {
      deckModalState.locked = false;
      onModalState?.(false);
    };
  }, [busy, error, onModalState]);
  const inspectTorrentFiles = (items) => {
    if (!items.length) return;
    // Each drop goes to one daemon. A batch of v2 torrents can share its version.
    let version;
    const getVersion = async signal => {
      if (version === undefined) version = await rpc('core.get_libtorrent_version', [], { signal });
      return version;
    };
    setTorrentPayloads(current => ({
      ...current,
      ...Object.fromEntries(items.map(file => [file.name, { status: 'loading', files: [] }])),
    }));
    for (const file of items) {
      const controller = new AbortController();
      inspections.current.set(file.name, { file, controller });
      // Read one metainfo file at a time even across consecutive drops.
      inspectionQueue.current = inspectionQueue.current.then(async () => {
        if (controller.signal.aborted) return;
        try {
          const source = file.source;
          const peers = reviewedNames.current.get(source.name);
          for (const peer of peers || []) {
            const identical = await sameTorrentFile(source, peer.source, controller.signal);
            if (controller.signal.aborted) return;
            if (identical && peers.has(peer)) {
              removeReviewTorrents([file.name]);
              setDuplicateFiles(count => count + 1);
              return;
            }
          }
          const metadata = await inspectTorrentFile(source, controller.signal, () => getVersion(controller.signal));
          if (controller.signal.aborted) return;
          if (!reviewedNames.current.has(source.name)) reviewedNames.current.set(source.name, new Set());
          reviewedNames.current.get(source.name).add(file);
          const files = metadata.filter(entry => !entry.padding);
          if (!files.length) throw new Error('This torrent contains only padding files. Choose a torrent with downloadable files.');
          setTorrentPayloads(current => ({
            ...current, [file.name]: {
              status: 'ready', files, fileCount: metadata.length,
              totalBytes: files.reduce((bytes, entry) => bytes + entry.size, 0),
            },
          }));
          setSelectedPayloadFiles(current => ({
            ...current, [file.name]: new Set(files.map(entry => entry.index)),
          }));
        } catch (error) {
          if (controller.signal.aborted) return;
          setTorrentPayloads(current => ({
            ...current,
            [file.name]: { status: 'error', files: [], error: error.message || 'Could not read torrent contents.' },
          }));
        }
      });
    }
  };
  useEffect(() => {
    inspectTorrentFiles(initialFiles);
    return () => {
      submission.current?.abort();
      for (const { controller } of inspections.current.values()) controller.abort();
      inspections.current.clear();
      reviewedNames.current.clear();
    };
  }, []);
  const addFiles = (items) => {
    invalidatePaste();
    const { files: next, notice } = reviewTorrentFiles(items || [], inspections.current.keys());
    setFileNotice(notice);
    setDragging(false);
    if (!next.length) return;
    setFiles((current) => [...current, ...next]);
    setSelectedAddFiles(
      (current) => new Set([...current, ...next.map((file) => file.name)]),
    );
    setAddFilePriorities((current) => ({
      ...current,
      ...Object.fromEntries(next.map((file) => [file.name, 4])),
    }));
    setActiveTorrentName((current) => current || next[0]?.name || '');
    if (!files.length && next.length) setReviewPane('payload');
    inspectTorrentFiles(next);
  };
  const activeTorrent =
    files.find((file) => file.name === activeTorrentName) || files[0] || null;
  const activePayload = activeTorrent
    ? torrentPayloads[activeTorrent.name]
    : null;
  const activePayloadSelection = activeTorrent
    ? selectedPayloadFiles[activeTorrent.name] || new Set()
    : new Set();
  const setTorrentIncluded = (name, included) => {
    setSelectedAddFiles(current => {
      const next = new Set(current);
      if (included) next.add(name);
      else next.delete(name);
      return next;
    });
  };
  const removeReviewTorrents = (names) => {
    const removed = new Set(names);
    for (const name of removed) {
      const entry = inspections.current.get(name);
      if (entry) {
        entry.controller.abort();
        const peers = reviewedNames.current.get(entry.file.source.name);
        peers?.delete(entry.file);
        if (!peers?.size) reviewedNames.current.delete(entry.file.source.name);
      }
      inspections.current.delete(name);
    }
    const remaining = files.filter(file => !removed.has(file.name));
    setFiles(current => current.filter(file => !removed.has(file.name)));
    if (!inspections.current.size) { setQueueQuery(''); setQueuePage(0); }
    setSelectedAddFiles(current => new Set([...current].filter(name => !removed.has(name))));
    for (const update of [setTorrentPayloads, setSelectedPayloadFiles, setAddFilePriorities]) {
      update(current => {
        const next = { ...current };
        for (const name of removed) delete next[name];
        return next;
      });
    }
    setActiveTorrentName(current => removed.has(current) ? '' : current);
    return remaining;
  };
  const selectedTorrents = useMemo(() => files.filter(file => selectedAddFiles.has(file.name)), [files, selectedAddFiles]);
  const selectedTorrentCount = selectedTorrents.length;
  const selectedPayloadCount = selectedTorrents.reduce((total, file) => total + (selectedPayloadFiles[file.name]?.size || 0), 0);
  const pendingMetadata = selectedTorrents.some(file => !torrentPayloads[file.name] || torrentPayloads[file.name].status === 'loading');
  const unreadableTorrent = selectedTorrents.find(file => torrentPayloads[file.name]?.status === 'error');
  const emptyPayload = selectedTorrents.find(file => torrentPayloads[file.name]?.status === 'ready' && !selectedPayloadFiles[file.name]?.size);
  const requiredBytes = useMemo(() => selectedTorrents.reduce(
    (bytes, file) => bytes + selectedPayloadBytes(torrentPayloads[file.name], selectedPayloadFiles[file.name]), 0,
  ), [selectedTorrents, torrentPayloads, selectedPayloadFiles]);
  const blockedTorrent = !pendingMetadata && (unreadableTorrent || emptyPayload);
  const showReviewTorrent = (file, queue = files) => {
    // A failed item can be on a different page or outside the current search.
    reviewScroll.current = 0;
    setOptionsOpen(false);
    setQueueQuery('');
    goToQueuePage(Math.floor(queue.indexOf(file) / queuePageSize));
    setActiveTorrentName(file.name);
    setReviewPane('payload');
  };
  const jumpToIssue = () => {
    flushSync(() => showReviewTorrent(blockedTorrent));
    queueList.current?.querySelector('.torrent-review-card.active')?.scrollIntoView({ block:'nearest' });
    const panel = bodyRef.current?.querySelector('#add-payload-view');
    const target = panel?.querySelector('.review-bulk-actions button:enabled, .payload-search input')
      || panel?.querySelector('.payload-inclusion button');
    target?.focus({ preventScroll:true });
    target?.scrollIntoView({ block:'center' });
  };
  const reviewIssue = pendingMetadata ? 'Reading torrent contents…'
    : unreadableTorrent ? `Remove or deselect ${unreadableTorrent.name} to continue.`
    : emptyPayload ? `Select at least one file in ${emptyPayload.name}.`
    : '';
  const existingNames = useMemo(() => new Set(existingTorrents.map(torrent => reviewNameKey(String(torrent.name)))), [existingTorrents]);
  const duplicateNames = useMemo(() => files.filter(file => existingNames.has(reviewNameKey(file.source.name.replace(/\.torrent$/i, '')))), [files, existingNames]);
  const selectQueued = include => setSelectedAddFiles(current => {
    if (!queueFilter) return new Set(include ? files.map(file => file.name) : []);
    const next = new Set(current);
    for (const file of queuedMatches) {
      if (include) next.add(file.name);
      else next.delete(file.name);
    }
    return next;
  });
  const magnetPreview = useMemo(() => readTransferLink(magnet), [magnet]);
  const existingMagnet = useMemo(() => magnetPreview?.daemonUri &&
    existingTorrents.find(torrent => torrent.hash.toLowerCase() === magnetPreview.hash), [magnetPreview, existingTorrents]);
  const validMagnet = Boolean(magnetPreview?.daemonUri && !existingMagnet);
  const urlPreview = useMemo(() => readTransferLink(url), [url]);
  const validUrl = urlPreview?.kind === 'url';
  useLayoutEffect(() => {
    if (!compact || tab === 'files' || error || showOptions) return;
    const body = bodyRef.current;
    const field = body.querySelector('.link-panel :is(input,textarea)');
    const hint = body.querySelector('.link-panel .link-hint');
    // A phone keyboard can leave less space than the source tabs and field
    // combined. Keep the correction and its hint together when they fit.
    const reveal = () => {
      if (document.activeElement !== field) return;
      const bounds = body.getBoundingClientRect();
      const top = field.getBoundingClientRect().top;
      const bottom = Math.min(hint.getBoundingClientRect().bottom, top + bounds.height - 6);
      if (top < bounds.top + 3) body.scrollTop += top - bounds.top - 3;
      else if (bottom > bounds.bottom - 3) body.scrollTop += bottom - bounds.bottom + 3;
    };
    const observer = new ResizeObserver(reveal);
    observer.observe(body);
    observer.observe(hint);
    field.addEventListener('focus', reveal);
    return () => {
      observer.disconnect();
      field.removeEventListener('focus', reveal);
    };
  }, [compact, tab, error, showOptions]);
  const canSubmit = tab === 'files' ? selectedTorrentCount > 0 && !reviewIssue
    : tab === 'magnet' ? validMagnet : validUrl;
  const submit = async () => {
    if (submission.current || !canSubmit) return;
    invalidatePaste();
    const controller = new AbortController();
    submission.current = controller;
    const { signal } = controller;
    deckModalState.locked = true;
    setBusy(true);
    setError('');
    try {
      const options = {
        download_location: path.trim(),
        // Deluge applies its current per-torrent defaults for omitted options.
        ...addOverrides,
      };
      if (tab === 'magnet')
        assertTorrentAdded(await rpc('core.add_torrent_magnet', [magnetPreview.daemonUri, options], { signal }));
      else if (tab === 'url')
        assertTorrentAdded(await rpc('core.add_torrent_url', [url.trim(), options], { signal }));
      else {
        const availableBytes = await rpc('core.get_free_space', [path.trim()], { signal });
        signal.throwIfAborted();
        setFreeSpace(availableBytes);
        if (!Number.isFinite(availableBytes) || availableBytes < 0)
          throw new Error('Deluge could not check free space for this folder. Check that the download folder exists and is accessible on the Deluge server.');
        if (availableBytes < requiredBytes)
          throw new Error(
            `Not enough free space. ${formatBytes(availableBytes)} available, ${formatBytes(requiredBytes)} required.`,
          );
        const uploaded = await api.upload(selectedTorrents.map(file => file.source), (first, last) => {
          if (first > 1 || last < selectedTorrentCount)
            setUploadProgress(`Uploading torrents ${first}–${last} of ${selectedTorrentCount}…`);
        }, { signal });
        signal.throwIfAborted();
        setUploadProgress('');
        let replyError;
        const result = await rpc('web.add_torrents', [
          uploaded.map((file, index) => ({
            path: file,
            options: {
              ...options,
              // Deluge expects one slot per original file, including padding.
              file_priorities: Array.from(
                { length: torrentPayloads[selectedTorrents[index].name].fileCount },
                (_, fileIndex) => selectedPayloadFiles[selectedTorrents[index].name].has(fileIndex)
                  ? Number(addFilePriorities[selectedTorrents[index].name] ?? 4)
                  : 0,
              ),
            },
          })),
        ], { signal }).catch(reason => {
          // Deluge Web can fail to serialize a mixed batch after the daemon
          // accepted some uploads. Never resend to discover what succeeded.
          replyError = reason.message;
          return null;
        });
        signal.throwIfAborted();
        const { added, failed, unconfirmed } = torrentBatchResult(result, selectedTorrents.map(file => file.name));
        if (failed.length) {
          const remaining = added.length ? removeReviewTorrents(added) : files;
          if (unconfirmed.length) setSelectedAddFiles(current => {
            const next = new Set(current);
            for (const name of unconfirmed) next.delete(name);
            return next;
          });
          showReviewTorrent(remaining.find(file => file.name === failed[0].name), remaining);
          if (added.length) await onAdded();
          if (signal.aborted) return;
          setError({
            title: added.length ? `${added.length} of ${selectedTorrentCount} torrents added`
              : unconfirmed.length ? 'Add status unknown'
              : selectedTorrentCount === 1 ? 'Deluge could not add this torrent' : 'Deluge could not add these torrents',
            warning: unconfirmed.length
              ? 'Check your library before retrying. Deluge may have added these torrents. Unconfirmed items are unchecked in review.'
              : null,
            message: replyError,
            failed,
          });
          return;
        }
      }
      if (signal.aborted) return;
      onAdded();
      onFeedback(tab === 'files' && selectedTorrentCount > 1
        ? `${selectedTorrentCount} torrents added.` : 'Torrent added.');
      onClose();
    } catch (reason) {
      if (signal.aborted) return;
      setError({
        title: 'Deluge could not add this torrent',
        message: reason.message || 'Check the connection to Deluge and try again.',
      });
    } finally {
      submission.current = null;
      if (!signal.aborted) {
        setUploadProgress('');
        setBusy(false);
      }
    }
  };
  if (error)
    return (
      <div className="modal-backdrop transfer-backdrop" ref={backdropRef}>
        <section
          ref={modalRef}
          className="add-modal modal-message"
          role="dialog"
          aria-modal="true"
          aria-labelledby="add-error-title"
          aria-describedby={error.warning ? 'add-review-warning' : undefined}
        >
          <div className="modal-head">
            <div>
              <span className="drawer-eyebrow">ADD TRANSFER</span>
              <h2 id="add-error-title">{error.title}</h2>
            </div>
            <button
              className="icon-button"
              onClick={onClose}
              aria-label="Close add error"
            >
              <X size={18} />
            </button>
          </div>
          <div className="modal-message-body">
            <AlertTriangle size={24} />
            <div className="add-failures">
              {error.warning && <strong id="add-review-warning">{error.warning}</strong>}
              {error.message && <p>{error.message}</p>}
              {error.failed && <ul className="add-failures" aria-label="Torrents to review">
                {error.failed.map(file => <li key={file.name}><strong>{file.name}</strong><span>{file.reason}</span></li>)}
              </ul>}
            </div>
          </div>
          <div className="modal-foot">
            <span>Your review details are still available.</span>
            <button className="primary-button" data-initial-focus onClick={() => setError('')}>
              Return to review
            </button>
          </div>
        </section>
      </div>
    );
  return (
    <div
      className="modal-backdrop transfer-backdrop"
      ref={backdropRef}
    >
      <section
        ref={modalRef}
        className={`add-modal transfer-review ${tab === 'files' && files.length ? 'has-files' : 'compact-review'}`}
        role="dialog"
        aria-busy={busy}
        aria-modal="true"
        aria-labelledby="add-title"
      >
        <div className="modal-head">
          <div>
            <h2 id="add-title">Review torrent</h2>
          </div>
          <button
            className="icon-button"
            onClick={onClose}
            aria-label="Close add torrent"
            disabled={busy}
          >
            <X size={18} />
          </button>
        </div>
        <div className="add-form-body" ref={bodyRef} data-options-view={showOptions}>
        <div className="add-tabs" role="group" aria-label="Torrent source" inert={busy}>
          {[
            ['files', FileArchive, 'Torrent files'],
            ['magnet', Magnet, 'Magnet link'],
            ['url', Download, 'Torrent URL'],
          ].map(([key, Icon, label]) => (
            <button
              key={key}
              className={tab === key ? 'active' : ''}
              data-transfer-source={key}
              aria-label={label}
              aria-pressed={tab === key}
              onClick={() => selectSource(key)}
            >
              <Icon size={16} />
              {compact ? { files: 'Files', magnet: 'Magnet', url: 'URL' }[key] : label}
            </button>
          ))}
        </div>
        {tab === 'files' && (
          <div
            className={`drop-zone add-files-panel ${dragging ? 'dragging' : ''}`}
            inert={busy}
            onDragOver={(event) => {
              event.preventDefault();
              setDragging(true);
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={(event) => {
              event.preventDefault();
              event.stopPropagation();
              setDragging(false);
              if (busy) return;
              if (event.dataTransfer.files.length) addFiles(event.dataTransfer.files);
              else {
                const link = readDroppedTransferLink(event.dataTransfer);
                if (link) reviewLink(link);
                else setFileNotice('Drop .torrent files, a single magnet link, or a direct torrent URL.');
              }
            }}
          >
            <input
              ref={input}
              type="file"
              accept=".torrent"
              multiple
              hidden
              onChange={(event) => {
                // The empty picker is replaced by Browse when the queue opens.
                flushSync(() => addFiles(event.target.files));
                event.target.value = '';
                pickerButton.current?.focus();
              }}
            />
            {files.length > 0 && <div className="add-review-toolbar">
              <div className="drop-icon">
                <UploadCloud size={20} />
              </div>
              <div className="add-review-intro">
                <strong>
                  Torrent files
                </strong>
                <span>Drop .torrent files anywhere in this panel</span>
              </div>
              {files.length > 0 && (
                <span className="add-review-summary">
                  {selectedTorrentCount} of {files.length} torrents · {selectedPayloadCount} files selected
                </span>
              )}
              {compact && <div className="add-review-views" role="group" aria-label="Torrent review view">
                <button type="button" ref={contentsButton} aria-pressed={reviewPane === 'payload'} aria-controls="add-payload-view"
                  onClick={() => setReviewPane('payload')}>Contents</button>
                <button type="button" aria-pressed={reviewPane === 'queue'} aria-controls="add-queue-view"
                  onClick={() => setReviewPane('queue')}>Queue <span>{files.length}</span></button>
              </div>}
              <button
                type="button"
                className="secondary-button choose-torrent-button"
                ref={pickerButton}
                aria-describedby={fileNotice || duplicateFiles ? 'add-file-notice' : undefined}
                onClick={() => input.current?.click()}
              >
                <Plus size={15} /> Browse
              </button>
            </div>}
            {(fileNotice || duplicateFiles > 0) && <p id="add-file-notice" className="file-review-notice" role="status">{[
              fileNotice, duplicateFiles ? `Skipped ${duplicateFiles} identical torrent ${duplicateFiles === 1 ? 'file' : 'files'}.` : '',
            ].filter(Boolean).join(' ')}</p>}

            {files.length === 0 ? (
              <div className="add-empty-source">
              <button
                type="button"
                className="empty-torrent-drop"
                ref={pickerButton}
                aria-describedby={fileNotice || duplicateFiles ? 'add-file-notice' : undefined}
                onClick={() => input.current?.click()}
              >
                <span className="file-picker-icon"><UploadCloud size={26} /></span>
                <strong>Choose torrent files</strong>
                <span>Browse your device or drop .torrent files here</span>
              </button>
              {compact && navigator.clipboard?.readText && <button type="button" className="secondary-button paste-transfer-link"
                onClick={pasteLink}>Paste torrent link</button>}
              {pasteNotice && <p className="file-review-notice" role="status">{pasteNotice}</p>}
              </div>
            ) : (
              <div className="add-review-grid">
                <aside id="add-queue-view" className="torrent-review-queue" aria-label="Torrents to add" hidden={compact && reviewPane !== 'queue'}>
                  <div className="review-pane-heading">
                    <div>
                      <span>TORRENTS</span>
                      <strong>{files.length} queued</strong>
                    </div>
                    <div className="review-bulk-actions">
                      <button type="button" onClick={() => selectQueued(true)} disabled={!queuedMatches.length}>
                        {queueFilter ? 'Select matches' : 'All'}
                      </button>
                      <button type="button" onClick={() => selectQueued(false)} disabled={!queuedMatches.length}>
                        {queueFilter ? 'Clear matches' : 'None'}
                      </button>
                    </div>
                  </div>
                  {(files.length >= 10 || queueQuery) && <ReviewNavigation kind="torrents" query={queueQuery}
                    setQuery={setQueueQuery} page={visibleQueuePage} pageCount={queuePageCount}
                    goToPage={goToQueuePage} matchCount={queuedMatches.length} />}
                  <div className="torrent-review-list" ref={queueList}>
                    {!queuedMatches.length && <div className="payload-state">No torrent names match your search.</div>}
                    {queuedMatches.slice(visibleQueuePage * queuePageSize, (visibleQueuePage + 1) * queuePageSize).map(file => {
                      const payload = torrentPayloads[file.name];
                      const selectedCount = selectedPayloadFiles[file.name]?.size || 0;
                      const isActive = activeTorrent?.name === file.name;
                      const included = selectedAddFiles.has(file.name);
                      return (
                        <div
                          key={file.name}
                          className={`torrent-review-card ${isActive ? 'active' : ''} ${included ? '' : 'excluded'}`}
                          onClick={() => setActiveTorrentName(file.name)}
                        >
                          <input
                            type="checkbox"
                            checked={included}
                            onClick={(event) => event.stopPropagation()}
                            onChange={event => setTorrentIncluded(file.name, event.target.checked)}
                            aria-label={`Select ${file.name} for adding`}
                          />
                          <button
                            type="button"
                            className="torrent-review-name"
                            title={file.name}
                            onClick={() => {
                              setActiveTorrentName(file.name);
                              setReviewPane('payload');
                              contentsButton.current?.focus();
                            }}
                          >
                            <FileArchive size={14} />
                            <span>
                              <strong>{file.name}</strong>
                              <small>
                                {payload?.status === 'loading'
                                  ? 'Reading contents…'
                                  : payload?.status === 'error'
                                    ? 'Could not read'
                                    : `${selectedCount} of ${payload?.files.length || 0} files`}
                              </small>
                            </span>
                          </button>
                          <select
                            className="add-file-priority"
                            value={included ? addFilePriorities[file.name] ?? 4 : 0}
                            onChange={event => {
                              const priority = Number(event.target.value);
                              setTorrentIncluded(file.name, priority > 0);
                              if (priority) setAddFilePriorities(current => ({ ...current, [file.name]: priority }));
                            }}
                            onClick={(event) => event.stopPropagation()}
                            aria-label={`Priority for ${file.name}`}
                          >
                            <option value="0">Skip</option>
                            <option value="1">Low</option>
                            <option value="4">Normal</option>
                            <option value="7">High</option>
                          </select>
                          <button
                            type="button"
                            className="remove-review-torrent"
                            onClick={(event) => {
                              event.stopPropagation();
                              const index = [...queueList.current.querySelectorAll('.remove-review-torrent')].indexOf(event.currentTarget);
                              flushSync(() => removeReviewTorrents([file.name]));
                              const rows = queueList.current?.querySelectorAll('.torrent-review-name');
                              (rows?.[index] || rows?.[rows.length - 1] || pickerButton.current)?.focus();
                            }}
                            aria-label={`Remove ${file.name}`}
                          >
                            <X size={14} />
                          </button>
                        </div>
                      );
                    })}
                  </div>
                  {duplicateNames.length > 0 && (
                    <div className="duplicate-warning" role="alert">
                      <AlertTriangle size={14} />
                      <span>Duplicate torrent name{duplicateNames.length === 1 ? '' : 's'}: {duplicateNames.length}</span>
                    </div>
                  )}
                </aside>

                {activeTorrent && <PayloadReview key={activeTorrent.name} name={activeTorrent.name}
                  hidden={compact && reviewPane !== 'payload'}
                  included={selectedAddFiles.has(activeTorrent.name)}
                  setIncluded={include => setTorrentIncluded(activeTorrent.name, include)}
                  payload={activePayload} selection={activePayloadSelection}
                  setSelection={change => setSelectedPayloadFiles(current => ({
                    ...current, [activeTorrent.name]: change(current[activeTorrent.name] || new Set()),
                  }))} />}
              </div>
            )}
          </div>
        )}
        {tab === 'magnet' && (
          <div className="link-panel" inert={busy}>
            <Magnet size={21} />
            <label>
              Magnet URI
              <textarea
                aria-label="Magnet URI"
                aria-describedby="magnet-hint"
                aria-invalid={Boolean(magnet.trim() && !magnetPreview?.daemonUri)}
                autoCapitalize="none"
                enterKeyHint="done"
                spellCheck={false}
                value={magnet}
                onChange={(event) => { invalidatePaste(); setMagnet(event.target.value); }}
                placeholder="magnet:?xt=urn:btih:…"
                autoFocus={!compact}
              />
            </label>
            <span id="magnet-hint" className="link-hint" role="status">{existingMagnet
              ? `Already in your library: ${existingMagnet.name}`
              : magnetPreview?.kind === 'url' ? 'This is a torrent URL. Use the URL tab.'
              : magnetPreview?.problem || (magnet.trim() && !validMagnet
                ? 'Enter a magnet link containing a BitTorrent info-hash.'
                : 'Deluge fetches the torrent metadata after you confirm.')}</span>
            {magnetPreview?.kind === 'url' && !url.trim() && <button type="button" className="secondary-button paste-transfer-link"
              onClick={() => reviewLink(magnetPreview)}>Use as torrent URL</button>}
            {navigator.clipboard?.readText && <button type="button" className="secondary-button paste-transfer-link" onClick={pasteLink}>Paste link</button>}
            {pasteNotice && <span role="status">{pasteNotice}</span>}
            {existingMagnet && <button type="button" className="secondary-button paste-transfer-link"
              onClick={() => onOpenExisting(existingMagnet)}>View existing torrent</button>}
            {magnetPreview?.kind === 'magnet' && !magnetPreview.problem && (
              <div
                className="magnet-preview"
                aria-label="Magnet metadata preview"
              >
                <strong>{magnetPreview.name || 'Name will be fetched from metadata'}</strong>
                <span>Info-hash: {magnetPreview.hash}</span>
              </div>
            )}
          </div>
        )}
        {tab === 'url' && (
          <div className="link-panel" inert={busy}>
            <Download size={21} />
            <label>
              Torrent URL
              <input
                type="url"
                inputMode="url"
                enterKeyHint="done"
                autoCapitalize="none"
                spellCheck={false}
                aria-describedby="torrent-url-hint"
                aria-invalid={Boolean(url.trim() && !validUrl)}
                value={url}
                onChange={(event) => { invalidatePaste(); setUrl(event.target.value); }}
                placeholder="https://example.com/file.torrent"
                autoFocus={!compact}
              />
            </label>
            <span id="torrent-url-hint" className="link-hint" role="status">{urlPreview?.kind === 'magnet'
              ? 'This is a magnet link. Use the Magnet tab.'
              : url.trim() && !validUrl ? 'Use a complete http:// or https:// torrent URL.'
              : 'Use a direct link to a .torrent file.'}</span>
            {urlPreview?.kind === 'magnet' && !magnet.trim() && <button type="button" className="secondary-button paste-transfer-link"
              onClick={() => reviewLink(urlPreview)}>Use as magnet link</button>}
            {navigator.clipboard?.readText && <button type="button" className="secondary-button paste-transfer-link" onClick={pasteLink}>Paste link</button>}
            {pasteNotice && <span role="status">{pasteNotice}</span>}
          </div>
        )}
        <div className="add-options" id="add-download-options" inert={busy} hidden={compact && !showOptions}>
          {showOptions && <h3>Download options</h3>}
          {addDefaults && !Object.keys(addDefaults).length && <small className="add-defaults-notice" role="status">
            Deluge settings are unavailable. Untouched options use the daemon’s defaults.
          </small>}
          <label className="path-label">
            <FolderOpen size={15} /> Download to
            <input
              value={path}
              onChange={(event) => { setPath(event.target.value); setFreeSpace(null); }}
              placeholder="Use Deluge default"
              enterKeyHint="done"
            />
          </label>
          <label className="toggle-row">
            <input
              type="checkbox"
              checked={Boolean(paused)}
              ref={input => { if (input) input.indeterminate = paused === undefined; }}
              onChange={event => setAddOption('add_paused', event.target.checked)}
            />
            <span className="toggle" />
            Add paused
          </label>
          <label className="toggle-row">
            <input
              type="checkbox"
              checked={Boolean(sequential)}
              ref={input => { if (input) input.indeterminate = sequential === undefined; }}
              onChange={event => setAddOption('sequential_download', event.target.checked)}
            />
            <span className="toggle" />
            Sequential download
          </label>
          {tab === 'files' && <div className="free-space-status" role="status">
            {freeSpace == null
              ? 'Free space is checked before adding'
              : !Number.isFinite(freeSpace) || freeSpace < 0
                ? 'Free space unavailable for this folder'
                : `Free space: ${formatBytes(freeSpace)}`}
          </div>}
          <label className="allocation-label">
            Storage allocation
            <select
              value={addOverrides.pre_allocate_storage === undefined ? 'default' : addOverrides.pre_allocate_storage ? 'full' : 'sparse'}
              onChange={event => setAddOption('pre_allocate_storage', event.target.value === 'default' ? undefined : event.target.value === 'full')}
              aria-label="Storage allocation mode"
            >
              <option value="default">Deluge default{typeof addDefaults?.pre_allocate_storage === 'boolean' ? (addDefaults.pre_allocate_storage ? ' (full)' : ' (sparse)') : ''}</option>
              <option value="full">Full allocation</option>
              <option value="sparse">Sparse allocation</option>
            </select>
          </label>
        </div>
        </div>
        <div className="modal-foot">
          <span id="add-review-status" className="add-footer-summary" role="status">
            {tab === 'files' && files.length > 0
              ? blockedTorrent ? <>
                  <span className="review-issue-text" title={reviewIssue}>{reviewIssue}</span>
                  <button type="button" className="review-issue-jump" onClick={jumpToIssue}>Show issue</button>
                </> : uploadProgress || reviewIssue || (!selectedTorrentCount ? 'No torrents selected'
                  : `${selectedTorrentCount} torrent${selectedTorrentCount === 1 ? '' : 's'} · ${selectedPayloadCount} file${selectedPayloadCount === 1 ? '' : 's'} · ${formatBytes(requiredBytes)}${paused ? ' · Paused' : ''}`)
              : paused ? 'Add paused' : null}
          </span>
          <div className="add-footer-actions">
          {compact && <button type="button" className="secondary-button add-options-button" onClick={toggleOptions}
            disabled={busy} aria-expanded={showOptions} aria-controls="add-download-options">
            {showOptions ? 'Back to review' : <><Settings2 size={16} /> Options</>}
          </button>}
          <button className="primary-button" onClick={submit} disabled={busy || !canSubmit}
            aria-label={busy ? 'Adding…' : 'Add to Deluge'} aria-describedby="add-review-status">
            {busy ? (
              <RefreshCw className="spin" size={16} />
            ) : (
              <Plus size={16} />
            )}
            {busy ? 'Adding…' : 'Add to Deluge'}
          </button>
          </div>
        </div>
      </section>
    </div>
  );
}
function App({ pendingStartupTheme }) {
  const libraryFocus = useRef(null);
  const firstResult = useRef(null);
  const mobileLayout = useMobileLayout(libraryFocus);
  const viewportOverlayHost = useViewportOverlayHost();
  const viewportOverlay = children => createPortal(children, viewportOverlayHost);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(
    () => localStorage.getItem('deck-sidebar-collapsed') === 'true',
  );
  useEffect(() => {
    if (!pluginMode()) return;
    document.documentElement.classList.add('deluge-deck-ready');
    document.documentElement.classList.remove('deluge-deck-loading');
  }, []);
  useEffect(() => {
    localStorage.setItem('deck-sidebar-collapsed', String(sidebarCollapsed));
  }, [sidebarCollapsed]);
  const [darkhandLayout, setDarkhandLayout] = useState(() => {
    try {
      const saved = JSON.parse(localStorage.getItem('deck-darkhand-layout') || '{}');
      return { stats: saved.stats === 'above' ? 'above' : 'below', details: saved.details === 'right' ? 'right' : 'bottom', collapsed: saved.collapsed === true, height: Number.isFinite(saved.height) ? Math.max(140, Math.min(600, saved.height)) : 0, width: Number.isFinite(saved.width) ? Math.max(320, Math.min(720, saved.width)) : 400 };
    } catch { return { stats: 'below', details: 'bottom', collapsed: false }; }
  });
  useEffect(() => { localStorage.setItem('deck-darkhand-layout', JSON.stringify(darkhandLayout)); }, [darkhandLayout]);
  const [compactDashboard, setCompactDashboard] = useState(() => localStorage.getItem('deck-compact-dashboard') === 'true');
  const changeDashboard = compact => {
    setCompactDashboard(compact);
    if (compact) localStorage.setItem('deck-compact-dashboard', 'true');
    else localStorage.removeItem('deck-compact-dashboard');
  };
  const restoreDashboard = compactDashboard ? () => changeDashboard(false) : undefined;
  const [commandPaletteOpen, setCommandPaletteOpen] = useState(false);
  const commandOrigin = useRef(null);
  const openCommands = () => {
    const control = document.activeElement;
    const row = control?.closest('[data-virtual-hash]');
    commandOrigin.current = row && {
      hash: row.dataset.virtualHash,
      index: Number(row.dataset.virtualIndex),
      selector: rowControlSelector(control),
    };
    signalPopover('command');
    setMenuTorrent(null);
    setCommandPaletteOpen(true);
  };
  const [connected, setConnected] = useState(false);
  const [sessionData, setSessionData] = useState(null);
  const [sessionReady, setSessionReady] = useState(false);
  const [restoreAttempt, setRestoreAttempt] = useState(0);
  const [restoreError, setRestoreError] = useState(false);
  const retrySession = () => {
    setSessionReady(false);
    setRestoreError(false);
    setRestoreAttempt(attempt => attempt + 1);
  };
  const [torrents, setTorrents] = useState([]);
  const [stats, setStats] = useState({});
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState(() => {
    const saved = localStorage.getItem('deck-filter');
    return ['active', 'downloading', 'seeding', 'paused'].includes(saved) ? saved : 'all';
  });
  const [sort, setSort] = useState(() => {
    try {
      return selectedSort(JSON.parse(localStorage.getItem('deck-torrent-sort')), Object.keys(SORT_LABELS));
    } catch { return initialSort('queue'); }
  });
  useEffect(() => {
    localStorage.setItem('deck-torrent-sort', JSON.stringify(sort));
  }, [sort]);
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState(new Set());
  const selectionHistory = useRef({ anchor: null, range: null });
  const [actionBusy, setActionBusy] = useState('');
  const [detail, setDetail] = useState(null);
  const [detailTab, setDetailTab] = useState('overview');
  const detailOpen = Boolean(detail);
  useEffect(() => { if (!detailOpen) setDetailTab('overview'); }, [detailOpen]);
  const [addFiles, setAddFiles] = useState(null);
  const [menuTorrent, setMenuTorrent] = useState(null);
  const [menuPoint, setMenuPoint] = useState(null);
  const menuRef = useRef(null);
  const menuTrigger = useRef(null);
  const menuRowIndex = useRef(0);
  const menuHash = menuTorrent?.hash;
  const menuRank = menuTorrent ? queueRank(menuTorrent) : Number.MAX_SAFE_INTEGER;
  const outsideQueue = menuTorrent?.queue === -1 || menuTorrent?.queue === '-1';
  const mobileMenuOpen = Boolean(mobileLayout && menuHash);
  useModalFocus(menuRef, mobileMenuOpen);
  useDialogDismiss(() => setMenuTorrent(null), menuRef, false, mobileMenuOpen);
  useLayoutEffect(() => {
    if (!menuHash) return;
    const previous = menuTrigger.current;
    const trigger = previous.isConnected ? previous : document.querySelector(`[data-virtual-hash="${CSS.escape(menuHash)}"]`)?.querySelector(rowControlSelector(previous));
    if (trigger) menuTrigger.current = trigger;
    const menu = menuRef.current;
    if (!mobileLayout) menu?.querySelector('button')?.focus({ preventScroll: true });
    return () => {
      const active = document.activeElement;
      if (active !== document.body && !menu?.contains(active)) return;
      if (trigger?.isConnected) trigger.focus({ preventScroll: true });
      else if (!libraryFocus.current) libraryFocus.current = { hash: menuHash, selector: rowControlSelector(previous) };
    };
  }, [menuHash, mobileLayout]);
  useLayoutEffect(() => {
    if (!menuHash || mobileLayout) return;
    const menu = menuRef.current;
    const trigger = menuTrigger.current;
    if (!trigger.isConnected) {
      setMenuTorrent(null);
      return;
    }
    menuRowIndex.current = Number(trigger.closest('[data-virtual-index]').dataset.virtualIndex);
    const place = () => {
      const rect = trigger.getBoundingClientRect();
      const left = menuPoint ? menuPoint.x : rect.right - menu.offsetWidth;
      const top = menuPoint ? menuPoint.y : rect.bottom + 8;
      menu.style.left = `${Math.max(12, Math.min(left, innerWidth - menu.offsetWidth - 12))}px`;
      menu.style.top = `${Math.max(12, Math.min(top, innerHeight - menu.offsetHeight - 12))}px`;
    };
    const outsideScroll = event => {
      if (!menu.contains(event.target)) setMenuTorrent(null);
    };
    place();
    const observer = new ResizeObserver(place);
    observer.observe(menu);
    window.addEventListener('resize', place);
    document.addEventListener('scroll', outsideScroll, true);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', place);
      document.removeEventListener('scroll', outsideScroll, true);
    };
  }, [menuHash, menuPoint, mobileLayout, torrents]);
  const [theme, setThemeState] = useState(() => document.documentElement.dataset.theme || 'forest');
  const [refreshMs, setRefreshMs] = useState(
    () => {
      const saved = Number(localStorage.getItem('deck-refresh-ms'));
      return REFRESH_OPTIONS.some(([value]) => value === saved) ? saved : 1500;
    },
  );
  const [notice, setNotice] = useState(window.__DELUGE_DECK_THEME_ERROR__ || '');
  const [pluginDisabled, setPluginDisabled] = useState(Boolean(window.__DELUGE_DECK_DISABLED__));
  useEffect(() => {
    if (!pluginMode()) return;
    const update = () => setPluginDisabled(Boolean(window.__DELUGE_DECK_DISABLED__));
    window.addEventListener('deluge-deck-plugin-state', update);
    update();
    return () => window.removeEventListener('deluge-deck-plugin-state', update);
  }, []);
  const requestedTheme = useRef(theme);
  const themeGeneration = useRef(0);
  useEffect(() => {
    if (!pendingStartupTheme) return;
    let active = true;
    pendingStartupTheme.then(({ key, snapshot, error }) => {
      if (!active || themeGeneration.current) return;
      if (error) return setNotice(error.message);
      activateTheme(key, snapshot);
      requestedTheme.current = key;
      setThemeState(key);
    });
    return () => { active = false; };
  }, [pendingStartupTheme]);
  const setTheme = value => {
    const next = typeof value === 'function' ? value(requestedTheme.current) : value;
    if (!THEMES.some(([key]) => key === next)) return;
    requestedTheme.current = next;
    const generation = ++themeGeneration.current;
    prepareTheme(next).then(snapshot => {
      if (generation !== themeGeneration.current) return;
      const control = document.activeElement;
      const row = control?.closest('[data-virtual-hash]');
      libraryFocus.current = row && next !== document.documentElement.dataset.theme
        ? { hash: row.dataset.virtualHash, selector: rowControlSelector(control) } : null;
      activateTheme(next, snapshot);
      localStorage.setItem('deck-theme', next);
      setThemeState(next);
    }).catch(error => {
      if (generation !== themeGeneration.current) return;
      requestedTheme.current = theme;
      setNotice(error.message);
    });
  };
  useEffect(() => {
    const show = event => setNotice(event.detail);
    window.addEventListener('deck-theme-load-error', show);
    return () => window.removeEventListener('deck-theme-load-error', show);
  }, []);
  const [refreshError, setRefreshError] = useState('');
  const [copied, setCopied] = useState('');
  const [manualMagnet, setManualMagnet] = useState(null);
  const [celebrateCompletions, setCelebrateCompletions] = useState(
    () => localStorage.getItem('deck-celebrations') === 'true',
  );
  const [celebration, setCelebration] = useState('');
  const [lastSync, setLastSync] = useState(null);
  const [telemetryHistory, setTelemetryHistory] = useState({
    download: [], upload: [], connections: [], library: [], browser: [],
  });
  const changingDaemon = useRef(false);
  const daemonGeneration = useRef(0);
  const pendingRefresh = useRef(null);
  const refreshFailures = useRef(0);
  const refreshGate = useRef(createRequestGate());
  const resetDaemonView = () => {
    daemonGeneration.current++;
    refreshGate.current.cancel();
    pendingRefresh.current?.abort();
    pendingRefresh.current = null;
    refreshFailures.current = 0;
    setTorrents([]);
    setLastSync(null);
    setActionBusy('');
    setStats({});
    setSelected(new Set());
    setDetail(null);
    setAddFiles(null);
    setMenuTorrent(null);
    setCommandPaletteOpen(false);
    setRefreshError('');
    setNotice('');
    setCopied('');
    setManualMagnet(null);
    setCelebration('');
    setTelemetryHistory({ download: [], upload: [], connections: [], library: [], browser: [] });
  };
  const closeSession = (sessionMessage = '') => {
    resetDaemonView();
    changingDaemon.current = false;
    setSessionData(current => ({ ...current, authenticated: false, connected: false, sessionMessage }));
    setConnected(false);
    setLoading(false);
  };
  useEffect(() => {
    const changed = () => {
      closeSession();
      setSessionReady(true);
      setRestoreError('connection-changed');
    };
    window.addEventListener('deck-connection-changed', changed);
    return () => window.removeEventListener('deck-connection-changed', changed);
  }, []);
  useEffect(() => {
    if (!menuHash || mobileMenuOpen) return undefined;
    const dismiss = (event) => {
      const target = event.target instanceof Element ? event.target : null;
      if (event.type === 'keydown' && event.key === 'Escape' && !modalStack.length) {
        event.preventDefault();
        event.stopPropagation();
        setMenuTorrent(null);
      }
      if (
        event.type === 'pointerdown' &&
        !target?.closest('.context-menu, .row-menu')
      )
        setMenuTorrent(null);
    };
    document.addEventListener('keydown', dismiss, true);
    document.addEventListener('pointerdown', dismiss, true);
    return () => {
      document.removeEventListener('keydown', dismiss, true);
      document.removeEventListener('pointerdown', dismiss, true);
    };
  }, [menuHash, mobileMenuOpen]);
  const refresh = async () => {
    if (changingDaemon.current) return;
    const token = refreshGate.current.begin();
    pendingRefresh.current?.abort();
    const controller = new AbortController();
    pendingRefresh.current = controller;
    try {
      const data = await api.torrents({ signal: controller.signal });
      if (!refreshGate.current.isCurrent(token)) return;
      const interrupted = refreshFailures.current > 0;
      refreshFailures.current = 0;
      const previous = pollState.current?.torrents;
      const next = mapTorrents(data, previous);
      const nextStats = data.stats || {};
      setRefreshError('');
      setLastSync(data.fetchedAt || Date.now());
      setSessionData(current => current && !current.connected ? { ...current, connected: true } : current);
      if (previous?.length && next !== previous && celebrateCompletions &&
          !window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches) {
        const oldStates = new Map(previous.map(torrent => [torrent.hash, torrent.state]));
        const completed = next.find(torrent =>
          torrent.state === 'Seeding' && oldStates.has(torrent.hash) && oldStates.get(torrent.hash) !== 'Seeding');
        if (completed) setCelebration(`${completed.name} completed! 🎉`);
      }
      setTorrents(next);
      setMenuTorrent(current => current && (next.find(torrent => torrent.hash === current.hash) || current));
      setStats(nextStats);
      if (Object.hasOwn(nextStats, 'download_rate') || Object.hasOwn(nextStats, 'upload_rate')) {
        const sampleTime = Date.now();
        const appendSample = (series, value) => Number.isFinite(value) && value >= 0
          ? [...series, value].slice(-14) : series;
        setTelemetryHistory(current => ({
          browser: appendSpeedSample(current.browser, sampleTime, nextStats.download_rate, nextStats.upload_rate, interrupted),
          download: appendSample(current.download, nextStats.download_rate),
          upload: appendSample(current.upload, nextStats.upload_rate),
          connections: appendSample(current.connections, nextStats.num_connections),
          library: appendSample(current.library, next.length),
        }));
      }
      setDetail(
        (current) =>
          current &&
          (next.find((torrent) => torrent.hash === current.hash) || null),
      );
      return next;
    } catch (reason) {
      if (!refreshGate.current.isCurrent(token)) return;
      refreshFailures.current = Math.min(refreshFailures.current + 1, 5);
      if (reason.daemonOffline) setSessionData(current => ({ ...current, connected: false, host: null }));
      setRefreshError(reason?.message || 'Unable to reach Deluge.');
      if (reason.sessionExpired) {
        closeSession('Your session expired. Sign in again to continue.');
      }
    } finally {
      if (refreshGate.current.isCurrent(token)) {
        pendingRefresh.current = null;
        setLoading(false);
      }
    }
  };
  useEffect(() => {
    let active = true;
    api
      .session()
      .then((result) => {
        if (!active) return;
        setSessionData(result);
        // A disconnected daemon does not invalidate the browser's login.
        // Keep the dashboard and Connection Manager available for recovery.
        setConnected(Boolean(result.authenticated));
        if (!result.authenticated) setLoading(false);
      })
      .catch(() => { if (active) setRestoreError(true); })
      .finally(() => { if (active) setSessionReady(true); });
    return () => { active = false; };
  }, [restoreAttempt]);
  useEffect(() => {
    if (!restoreError || restoreError === 'connection-changed') return undefined;
    window.addEventListener('online', retrySession);
    return () => window.removeEventListener('online', retrySession);
  }, [restoreError]);
  const pollState = useRef(null);
  pollState.current = { refresh, torrents, browserSamples: telemetryHistory.browser };
  useEffect(() => {
    if (!connected) return undefined;
    const poller = createPoller({
      refresh: () => pollState.current.refresh(),
      visible: () => !document.hidden,
      delay: () => {
        const base = pollState.current.torrents.some((torrent) =>
        ['Downloading', 'Seeding'].includes(torrent.state),
        ) ? refreshMs : Math.max(refreshMs * 2, 5000);
        return refreshFailures.current ? Math.min(base * 2 ** refreshFailures.current, 30000) : base;
      },
    });
    const wake = () => { void poller.wake(); };
    wake();
    document.addEventListener('visibilitychange', wake);
    window.addEventListener('online', wake);
    return () => {
      poller.stop();
      document.removeEventListener('visibilitychange', wake);
      window.removeEventListener('online', wake);
    };
  }, [connected, refreshMs]);
  useEffect(() => {
    const syncSettings = (event) => {
      if (event.detail?.theme) setTheme(event.detail.theme);
      if (event.detail?.refreshMs) setRefreshMs(event.detail.refreshMs);
      if (typeof event.detail?.celebrateCompletions === 'boolean')
        setCelebrateCompletions(event.detail.celebrateCompletions);
    };
    window.addEventListener('deck-settings', syncSettings);
    return () => window.removeEventListener('deck-settings', syncSettings);
  }, []);
  useEffect(() => {
    localStorage.setItem('deck-filter', filter);
  }, [filter]);
  useEffect(() => {
    if (!copied) return undefined;
    const timer = setTimeout(() => setCopied(''), 3500);
    return () => clearTimeout(timer);
  }, [copied]);
  const query = search.trim();
  const filtered = useMemo(() => filterTorrents(torrents, filter, query), [torrents, filter, query]);
  useLayoutEffect(() => {
    if (!menuHash || filtered.some(torrent => torrent.hash === menuHash)) return;
    const active = document.activeElement;
    if (active === document.body || menuRef.current?.contains(active)) {
      libraryFocus.current = { index: menuRowIndex.current, selector: rowControlSelector(menuTrigger.current) };
    }
    setMenuTorrent(null);
  }, [filtered, menuHash]);
  useLayoutEffect(() => {
    setSelected(current => {
      if (!current.size) return current;
      const visibleSelection = new Set();
      for (const torrent of filtered) {
        if (current.has(torrent.hash)) visibleSelection.add(torrent.hash);
      }
      return visibleSelection.size === current.size ? current : visibleSelection;
    });
  }, [filtered]);
  const torrentCounts = useMemo(() => countTorrentStates(torrents), [torrents]);
  useEffect(() => {
    if (!celebration) return;
    const timer = setTimeout(() => setCelebration(''), 4500);
    return () => clearTimeout(timer);
  }, [celebration]);
  useEffect(() => {
    const cycleTheme = event => {
      if (nativeDialogActive()) return;
      const key = event.key.toLowerCase();
      if (!['d', 't'].includes(key) || event.metaKey || event.ctrlKey ||
          event.altKey || event.repeat || event.isComposing) return;
      const target = event.target instanceof Element ? event.target : null;
      const isTyping = element => element?.isContentEditable || element?.closest?.(
        'textarea,[role="textbox"],input:not([type="button"]):not([type="submit"]):not([type="reset"]):not([type="checkbox"]):not([type="radio"]):not([type="range"]):not([type="color"]):not([type="file"]):not([type="hidden"])',
      );
      if (isTyping(target) || isTyping(document.activeElement)) return;
      event.preventDefault();
      if (key === 'd') {
        setTheme('darkhand');
        return;
      }
      setTheme(current => {
        const index = THEME_ORDER.indexOf(current);
        return THEME_ORDER[(index + (event.shiftKey ? -1 : 1) + THEME_ORDER.length) % THEME_ORDER.length];
      });
    };
    // Capture before menus and dialogs handle keys so cycling works on every page.
    window.addEventListener('keydown', cycleTheme, true);
    return () => window.removeEventListener('keydown', cycleTheme, true);
  }, [theme]);
  useEffect(() => {
    if (!connected) return;
    const keys = (event) => {
      if (nativeDialogActive()) return;
      const panelOpen = Boolean(addFiles || detail || menuTorrent);
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        if (modalStack.length || event.defaultPrevented) return;
        event.preventDefault();
        openCommands();
        return;
      }
      if (event.key === 'Escape') {
        if (!deckModalState.locked) {
          event.preventDefault();
          setAddFiles(null);
          setDetail(null);
          if (theme === 'darkhand' && !addFiles && !menuTorrent) {
            setDarkhandLayout(current => ({ ...current, collapsed: true }));
          }
          setMenuTorrent(null);
        }
        return;
      }
      if (event.defaultPrevented || event.isComposing || event.repeat ||
          event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return;
      const selector =
        'input,textarea,select,button,a,[contenteditable="true"],[role="button"],[role="menuitem"],[tabindex]:not([tabindex="-1"])';
      const active = document.activeElement;
      const target = event.target instanceof Element ? event.target : null;
      if (event.key === '/' && !modalStack.length && target?.closest('[data-virtual-hash]')) {
        event.preventDefault();
        document.querySelector('.search-wrap input')?.focus();
        return;
      }
      if (
        active?.matches?.(selector) ||
        target?.closest?.(selector) ||
        panelOpen
      )
        return;
      if (event.key === '/') {
        event.preventDefault();
        document.querySelector('.search-wrap input')?.focus();
      }
      if (event.key.toLowerCase() === 'a') {
        event.preventDefault();
        setAddFiles([]);
      }
    };
    window.addEventListener('keydown', keys);
    return () => window.removeEventListener('keydown', keys);
  }, [connected, addFiles, detail, menuTorrent, theme]);
  const openDetails = (torrent) => {
    setDetail(torrent);
    if (theme === 'darkhand') setDarkhandLayout(current => ({ ...current, collapsed: false }));
  };
  const copyMagnet = async (torrent) => {
    const generation = daemonGeneration.current;
    setMenuTorrent(null);
    try {
      const link = await rpc('core.get_magnet_uri', [torrent.hash]);
      if (generation !== daemonGeneration.current) return;
      if (typeof link !== 'string' || readTransferLink(link)?.kind !== 'magnet')
        throw new Error('Deluge did not return a magnet link for this torrent.');
      const copied = await copyText(link);
      if (generation !== daemonGeneration.current) return;
      if (copied) setCopied(`Magnet link copied for ${torrent.name}`);
      else setManualMagnet({ torrent, link });
    } catch (reason) {
      if (generation === daemonGeneration.current) setNotice(reason.message || 'Deluge could not provide a magnet link.');
    }
  };
  const act = async (action, target = [...selected]) => {
    if (!target.length || actionBusy || changingDaemon.current) return;
    if (action === 'remove') {
      setMenuTorrent(null);
      const names = new Map(torrents.map(torrent => [torrent.hash, torrent.name]));
      setAddFiles({ kind: 'remove', targets: target, names });
      return;
    }
    const methods = {
      pause: 'core.pause_torrents',
      resume: 'core.resume_torrents',
      recheck: 'core.force_recheck',
      reannounce: 'core.force_reannounce',
      queueTop: 'core.queue_top',
      queueUp: 'core.queue_up',
      queueDown: 'core.queue_down',
      queueBottom: 'core.queue_bottom',
    };
    const labels = {
      pause: 'Paused',
      resume: 'Resumed',
      recheck: 'Recheck started',
      reannounce: 'Reannounce sent',
    };
    const generation = daemonGeneration.current;
    setActionBusy(action);
    setNotice('');
    try {
      const result = await rpc(methods[action], [target]);
      if (generation !== daemonGeneration.current) return;
      if (result === false) throw new Error('Deluge did not accept this action.');
      setSelected(current => {
        const next = new Set(current);
        for (const hash of target) next.delete(hash);
        return next.size === current.size ? current : next;
      });
      setMenuTorrent(null);
      const updated = await refresh();
      if (generation !== daemonGeneration.current) return;
      if (action.startsWith('queue')) {
        // Deluge also returns null when a queue move has no effect.
        const current = updated?.find(torrent => torrent.hash === target[0]);
        const rank = current && queueRank(current);
        setCopied(rank == null || rank === Number.MAX_SAFE_INTEGER
          ? 'Queue request sent. Position unavailable.'
          : rank === menuRank
            ? `Queue request sent. Still at position ${rank + 1}.`
            : `Current queue position: ${rank + 1}.`);
        return;
      }
      setCopied(
        `${labels[action] || 'Action'} ${target.length === 1 ? 'torrent' : `${target.length} torrents`}.`,
      );
    } catch (reason) {
      if (generation === daemonGeneration.current) setNotice(reason.message || 'Deluge could not complete that action.');
    } finally {
      if (generation === daemonGeneration.current) setActionBusy('');
    }
  };
  useEffect(() => {
    if (!connected) return;
    const paste = event => {
      const target = event.target;
      if (event.defaultPrevented || modalStack.length || nativeDialogActive() || !(target instanceof Element) ||
          (target !== document.body && !target.closest('.app-shell')) ||
          target.closest('input, textarea, select, [contenteditable]:not([contenteditable="false"])')) return;
      const link = readTransferLink(event.clipboardData?.getData('text/plain') || '');
      if (!link) return;
      event.preventDefault();
      setMenuTorrent(null);
      setAddFiles({ kind: 'link', link });
    };
    document.addEventListener('paste', paste);
    return () => document.removeEventListener('paste', paste);
  }, [connected]);
  const openPreferences = () => setAddFiles({ kind: 'preferences' });
  const drop = (event) => {
    const data = event.dataTransfer;
    if (!data) return;
    if (!data.files.length && event.target.closest?.('input, textarea, [contenteditable="true"]')) return;
    const link = !data.files.length && readDroppedTransferLink(data);
    if (!data.files.length && !link && !Array.from(data.types).includes('text/uri-list')) return;
    event.preventDefault();
    if (!connected || modalStack.length || nativeDialogActive()) return;
    if (link) {
      setMenuTorrent(null);
      setAddFiles({ kind: 'link', link });
    } else if (data.files.length) {
      const review = reviewTorrentFiles(data.files);
      if (review.files.length) setAddFiles(review);
      else setNotice('Choose a .torrent file to start a transfer.');
    } else setNotice('Drop one magnet link or direct torrent URL at a time.');
  };
  const showRowMenu = (torrent, trigger, point) => {
    menuTrigger.current = trigger;
    menuRowIndex.current = Number(trigger.closest('[data-virtual-index]').dataset.virtualIndex);
    trigger.focus({ preventScroll: true });
    setMenuPoint(point);
    setMenuTorrent(torrent);
  };
  const openRowContext = event => {
    const row = event.target.closest?.('[data-virtual-hash]');
    const button = row?.querySelector('button.row-menu');
    if (!button || modalStack.length) return false;
    const torrent = torrents.find(item => item.hash === row.dataset.virtualHash);
    if (!torrent) return false;
    const pointer = event.type === 'contextmenu' && (event.clientX || event.clientY);
    const trigger = !pointer && row.contains(document.activeElement) ? document.activeElement : button;
    showRowMenu(torrent, trigger, pointer ? { x: event.clientX, y: event.clientY } : null);
    event.preventDefault();
    event.stopPropagation();
    return true;
  };
  const menuKeys = event => {
    if (!mobileLayout && event.key === 'Tab') {
      const buttons = menuRef.current.querySelectorAll('button:not(:disabled)');
      if (event.target === (event.shiftKey ? buttons[0] : buttons[buttons.length - 1])) {
        // Return to the row before resuming native Tab order outside the portal.
        event.preventDefault();
        menuTrigger.current?.focus({ preventScroll: true });
        setMenuTorrent(null);
      }
      return;
    }
    navigateActionButtons(event, 'button');
  };
  if (!sessionReady) return <div className="deck-boot-splash" role="status" aria-label="Checking your Deluge session">Deluge</div>;
  if (restoreError) return (
    <main className="login-shell">
      <section className="login-card">
        <Brand />
        <div className="login-intro" role="alert">
          <h1>{restoreError === 'connection-changed' ? 'Deluge connection changed' : 'Session check interrupted'}</h1>
          <p>{restoreError === 'connection-changed' ? 'Another tab or client changed the connection. Reopen the current library before continuing.' : 'Check your connection and retry to open your existing session.'}</p>
        </div>
        <div className="login-form">
          <button type="button" className="primary-button wide" onClick={retrySession} autoFocus>
            <RefreshCw size={17} /> {restoreError === 'connection-changed' ? 'Reopen current library' : 'Retry connection'}
          </button>
          <button type="button" className="secondary-button wide" onClick={() => setRestoreError(false)}>
            Go to sign-in
          </button>
        </div>
      </section>
    </main>
  );
  if (!connected)
    return (
      <Login
        mode={sessionData?.mode}
        delugeUrl={sessionData?.delugeUrl}
        sessionMessage={sessionData?.sessionMessage}
        onConnect={async (url, password) => {
          const result = await api.connect(url, password);
          setSessionData(result);
          setLoading(true);
          setConnected(result.authenticated);
        }}
      />
    );
  const PanelContainer = theme === 'darkhand' ? 'div' : React.Fragment;
  const DashboardHeader = { dark: MidnightObservationStrip, sunset: SunsetTicketStrip }[theme] || React.Fragment;
  const libraryHeading = {
    all: theme === 'sunset' ? 'Transfer manifest' : 'Torrents',
    active: 'Active now', downloading: 'Downloading', seeding: 'Seeding', paused: 'Paused',
  }[filter] || 'Torrents';
  return (
    <div
      className={`app-shell ${theme === 'darkhand' ? `dh-dashboard dh-stats-${compactDashboard ? 'below' : darkhandLayout.stats} dh-details-${darkhandLayout.details} ${darkhandLayout.collapsed ? 'dh-details-collapsed' : ''}` : ''} ${sidebarCollapsed ? 'sidebar-collapsed' : ''}`}
      data-compact-dashboard={compactDashboard || undefined}
      data-sport={SPORTS_CLUBS[theme]?.sport}
      style={theme === 'darkhand' ? { '--dh-details-width': `${darkhandLayout.width || 400}px`, '--dh-details-height': darkhandLayout.height ? `${darkhandLayout.height}px` : '30vh' } : undefined}
      onClickCapture={event => {
        // Safari leaves a pointer-activated button unfocused. Give a dialog
        // its real opener before mounting so dismissal can return focus.
        const opener = event.target.closest?.('button[aria-haspopup="dialog"]');
        if (opener && opener !== document.activeElement) opener.focus({ preventScroll: true });
      }}
      onContextMenuCapture={(event) => {
        if (openRowContext(event)) return;
        if (event.target.closest?.('input,textarea,[contenteditable="true"]')) return;
        event.preventDefault();
        event.stopPropagation();
      }}
      onKeyDownCapture={event => {
        if (event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10')) openRowContext(event);
      }}
      onDragOver={(event) => {
        const types = Array.from(event.dataTransfer?.types || []);
        if (types.includes('Files') || (types.some(type => type === 'text/uri-list' || type === 'text/plain') &&
            !event.target.closest?.('input, textarea, [contenteditable="true"]')))
          event.preventDefault();
      }}
      onDrop={drop}
    >
      <Sidebar
        theme={theme}
        filter={filter}
        setFilter={setFilter}
        torrents={torrents}
        stats={stats}
        counts={torrentCounts}
        onAdd={() => setAddFiles([])}
        onPreferences={openPreferences}
        collapsed={sidebarCollapsed}
        setCollapsed={setSidebarCollapsed}
      />
      <main className="main-content">
        <h1 className="deck-visually-hidden">Deluge Deck torrent library</h1>
        <Topbar
          restoreDashboard={theme === 'darkhand' ? undefined : restoreDashboard}
          daemonGeneration={daemonGeneration}
          layoutControls={theme === 'darkhand' ? <DarkhandSwitches layout={darkhandLayout} setLayout={setDarkhandLayout} restoreDashboard={restoreDashboard} /> : null}
          search={search}
          setSearch={setSearch}
          onOpenCommands={openCommands}
          firstResult={firstResult}
          stats={stats}
          torrents={torrents}
          selectedCount={selected.size}
          actionBusy={actionBusy}
          onTorrentAction={act}
          onFeedback={setCopied}
          onError={setNotice}
          theme={theme}
          setTheme={setTheme}
          session={sessionData}
          onPreferences={openPreferences}
          onRefresh={refresh}
          onConnectionChanging={previous => {
            const samples = pollState.current.browserSamples;
            changingDaemon.current = true;
            resetDaemonView();
            const generation = daemonGeneration.current;
            setLoading(true);
            setSessionData(current => ({ ...current, connected: false, host: null }));
            if (previous && samples.length && (!sessionData?.host || sessionData.host.id === previous.id)) {
              return restoredId => {
                if (restoredId !== previous.id || generation !== daemonGeneration.current) return;
                setTelemetryHistory(current => ({ ...current, browser: samples }));
                refreshFailures.current = 1;
              };
            }
          }}
          onConnectionChanged={host => {
            changingDaemon.current = false;
            if (host) {
              rememberHostedDaemon(host.id);
              setSessionData(current => ({ ...current, connected: true, host }));
            }
            void refresh();
          }}
          disconnect={async () => {
            await api.disconnect();
            closeSession();
          }}
        />
        <section className="workspace">
          {pluginDisabled && (
            <div className="connection-recovery" role="status">
              <div><strong>Deluge Deck was turned off</strong><span>You can finish working in this tab before switching back.</span></div>
              <button className="secondary-button" onClick={() => window.location.reload()}>Open standard WebUI</button>
            </div>
          )}
          {refreshError && (
            <div className="connection-recovery" role="status">
              <WifiOff size={18} aria-hidden="true" />
              <div><strong>Reconnecting to Deluge</strong><span>{lastSync ? 'Showing the last received data. ' : ''}{refreshError}</span></div>
              <button className="secondary-button" onClick={refresh}><RefreshCw size={14} />Retry now</button>
            </div>
          )}
          {notice && (
            <div className="form-error" role="status">
              <AlertTriangle size={15} />
              {notice}
              <button
                className="icon-button"
                onClick={() => setNotice('')}
                aria-label="Dismiss notice"
              >
                <X size={14} />
              </button>
            </div>
          )}
          {theme !== 'darkhand' && ((theme !== 'terminal' && theme !== 'matrix' && theme !== 'independence' && !CORE_THEMES[theme]) || mobileLayout) && <SearchField restoreDashboard={restoreDashboard} search={search} setSearch={setSearch} onOpenCommands={openCommands} firstResult={firstResult} />}
          {theme !== 'darkhand' && <div className="page-heading">
            <div>
              <h1>
                Your <em>torrent deck.</em>
              </h1>
              <p>Drop a .torrent anywhere to open a review dialog.</p>
            </div>
            <button className="primary-button" aria-haspopup="dialog" onClick={() => setAddFiles([])}>
              <Plus size={17} /> Add torrent
            </button>
          </div>}
          {!compactDashboard && <DashboardHeader>
            <SportsMasthead theme={theme} />
            <CoreMasthead
              onOpen={openDetails}
              loading={loading}
              refreshError={refreshError}
              theme={theme}
              filter={filter}
              onFilter={setFilter}
              stats={stats}
              torrents={torrents}
              telemetryHistory={telemetryHistory}
            />
            {theme === 'matrix' && <MatrixMasthead counts={torrentCounts}
              filter={filter} onFilter={setFilter} loading={loading} refreshError={refreshError} />}
            {theme === 'independence' && <USAMasthead />}
            {theme !== 'darkhand' && theme !== 'ocean' && <div className="stats-grid">
              <Stat
                theme={theme}
                icon={Download}
                label="Download"
                value={rate(stats.download_rate)}
                detail="Current payload"
                trend={telemetryHistory.download}
              />
              <Stat
                theme={theme}
                icon={UploadCloud}
                label="Upload"
                value={rate(stats.upload_rate)}
                detail="Current payload"
                tone="violet"
                trend={telemetryHistory.upload}
              />
              <Stat
                theme={theme}
                icon={Network}
                label="Connections"
                value={stats.num_connections || 0}
                detail={Number(stats.dht_nodes) > 0 ? `${stats.dht_nodes} DHT nodes` : ''}
                tone="amber"
                trend={telemetryHistory.connections}
              />
              <Stat
                theme={theme}
                icon={HardDriveDownload}
                label="Library"
                value={torrents.length}
                detail={`${torrentCounts.seeding} seeding`}
                tone="green"
                trend={telemetryHistory.library}
              />
            </div>}
          </DashboardHeader>}
          {theme === 'dark' && !mobileLayout && <div className="midnight-library-heading">
            <h2>{libraryHeading}</h2><span>{filtered.length}</span>
          </div>}
          <div className="library-mobile-controls">
            <div className="list-heading">
              <div>
                <h2>
                  {libraryHeading} <span>{filtered.length}</span>
                </h2>
                <p className="library-caption">{query ? 'Matching torrents in this view' : 'Your transfers, at a glance'}</p>
              </div>
              <button className="primary-button mobile-add-torrent" aria-label="Add torrent" aria-haspopup="dialog" onClick={() => setAddFiles([])}><Plus size={17} />Add torrent</button>
            </div>
            <nav className="mobile-library-filters" aria-label="Torrent filters">
              {[
                ['all', 'All'], ['active', 'Active'], ['downloading', 'Downloading'],
                ['seeding', 'Seeding'], ['paused', 'Paused'],
              ].map(([key, label]) => (
                <button key={key} aria-pressed={filter === key} onClick={() => setFilter(key)}>
                  <span>{label}</span>
                  <b>{torrentCounts[key]}</b>
                </button>
              ))}
              <span className="deck-filter-summary">
                <span className={refreshError ? 'status-dot' : 'status-dot live'} />
                {filtered.length} visible · {refreshError ? 'last received' : 'live data'}
              </span>
            </nav>
          </div>
          {query && (
            <div className="search-note" role="status">
              <Search size={14} aria-hidden="true" />
              <span>{filtered.length} {filtered.length === 1 ? 'match' : 'matches'} for</span>
              <strong title={query}>“{query}”</strong>
            </div>
          )}
          <PanelContainer {...(theme === 'darkhand' ? { className: 'dh-panels' } : {})}>
            <TorrentTable
              sort={sort} setSort={setSort}
              key={theme}
              mobile={mobileLayout}
              menuHash={menuHash}
              restoreFocus={libraryFocus}
              firstResult={firstResult}
              selectionHistory={selectionHistory.current}
              viewKey={`${filter}:${query}`}
              torrents={filtered}
              theme={theme}
              selected={selected}
              setSelected={setSelected}
              onOpen={openDetails}
              onMenu={(torrent, event) => {
                if (menuHash === torrent.hash) setMenuTorrent(null);
                else showRowMenu(torrent, event.currentTarget);
              }}
              loading={loading}
              emptyState={<LibraryEmptyState
                query={query} filter={filter} librarySize={torrents.length} refreshError={refreshError}
                onClearSearch={() => {
                  setSearch('');
                  document.querySelector('.search-wrap input')?.focus();
                }}
                onShowAll={() => {
                  setFilter('all');
                  requestAnimationFrame(() => firstResult.current?.());
                }}
                onAdd={() => setAddFiles([])} onRetry={refresh}
              />}
            />
            {theme === 'darkhand' && <>
              {!compactDashboard && <DarkhandOverview stats={stats} counts={torrentCounts} browserSamples={telemetryHistory.browser} onPreferences={openPreferences} fresh={Boolean(lastSync) && !refreshError} daemonConnected={sessionData?.connected === true} sourceKey={sessionData?.host?.id || sessionData?.delugeUrl || 'default'} />}
              {!mobileLayout && <DarkhandDetails layout={darkhandLayout} setLayout={setDarkhandLayout} torrentHash={detail?.hash}>
                {detail && <DetailDrawer key={detail.hash} torrent={detail} selectedTab={detailTab} onTabChange={setDetailTab}
                  inline onClose={() => setDetail(null)} onAction={action => act(action, [detail.hash])} />}
              </DarkhandDetails>}
            </>}
          </PanelContainer>
          <footer className="deck-status-rail" aria-label="Session status">
            <span
              className="status-free-space"
              title="Available free space on the Deluge server"
            >
              <HardDrive size={13} />
              <span>Free</span>
              <strong>
                {stats.free_space == null
                  ? refreshError ? 'Unavailable' : 'Checking…'
                  : stats.free_space < 0 ? 'Folder not found' : formatBytes(stats.free_space)}
              </strong>
            </span>
            <span title={lastSync ? `Last updated ${new Date(lastSync).toLocaleTimeString()}` : undefined}>
              <i className={lastSync && !refreshError ? 'status-dot live' : 'status-dot'} />
              {refreshError ? 'Connection interrupted' : lastSync ? 'Live sync' : 'Connecting…'}
            </span>
            {Number(stats.dht_nodes) > 0 && <span><Network size={13} />{stats.dht_nodes} DHT nodes</span>}
            <span className="status-rail-spacer" />
            <span><ArrowDown size={13} />{rate(stats.download_rate)}</span>
            <span><ArrowUp size={13} />{rate(stats.upload_rate)}</span>
            <span className="status-ip"><Wifi size={13} />{stats.external_ip || 'IP unavailable'}</span>
            {theme === 'independence' && <span className="usa-footer-eagle" aria-hidden="true" />}
          </footer>
        </section>
      </main>
      {selected.size > 0 && (
        <div className="bulk-bar" role="group" aria-label={`Actions for ${selected.size} selected ${selected.size === 1 ? 'torrent' : 'torrents'}`}
          aria-describedby="bulk-size" aria-busy={Boolean(actionBusy)}>
          <SelectionSummary torrents={filtered} selected={selected} busy={Boolean(actionBusy)}
            onClear={() => {
              setSelected(new Set());
              document.querySelector('.check-cell input, .mobile-select-all input')?.focus({ preventScroll: true });
            }}
          />
          <div className="bulk-actions">
            <button disabled={Boolean(actionBusy)} onClick={() => act('resume')}>
              <Play size={15} /> Resume
            </button>
            <button disabled={Boolean(actionBusy)} onClick={() => act('pause')}>
              <Pause size={15} /> Pause
            </button>
            <button disabled={Boolean(actionBusy)} onClick={() => act('recheck')}>
              <RotateCcw size={15} /> Recheck
            </button>
            <button className="danger" aria-haspopup="dialog" disabled={Boolean(actionBusy)} onClick={() => act('remove')}>
              <Trash2 size={15} /> Remove
            </button>
          </div>
        </div>
      )}
      {detail && (theme !== 'darkhand' || mobileLayout) && viewportOverlay(
        <DetailDrawer
          key={detail.hash}
          torrent={detail}
          selectedTab={detailTab}
          onTabChange={setDetailTab}
          onClose={() => setDetail(null)}
          onAction={(action) => act(action, [detail.hash])}
        />
      )}
      {menuTorrent && viewportOverlay(
        <>
        {mobileLayout && <div className="mobile-menu-backdrop" onClick={() => setMenuTorrent(null)} />}
        <div ref={menuRef} className="context-menu" role={mobileLayout ? 'dialog' : 'group'} aria-modal={mobileLayout || undefined} aria-label={`Actions for ${menuTorrent.name}`} onKeyDown={menuKeys}>
          {mobileLayout && <button className="mobile-menu-close" onClick={() => setMenuTorrent(null)} aria-label="Close torrent actions"><X size={18} />Close</button>}
          <strong>{menuTorrent.name}</strong>
          <button
            onClick={() => {
              openDetails(menuTorrent);
              setMenuTorrent(null);
            }}
          >
            <Info size={15} /> View details
          </button>
          <button
            onClick={() =>
              act(menuTorrent.state === 'Paused' ? 'resume' : 'pause', [
                menuTorrent.hash,
              ])
            }
          >
            {menuTorrent.state === 'Paused' ? (
              <Play size={15} />
            ) : (
              <Pause size={15} />
            )}
            {menuTorrent.state === 'Paused' ? 'Resume' : 'Pause'}
          </button>
          <button
            onClick={() => {
              setAddFiles({ kind: 'move', torrent: menuTorrent });
              setMenuTorrent(null);
            }}
          >
            <HardDrive size={15} /> Move storage…
          </button>
          <button
            onClick={() => {
              setAddFiles({ kind: 'rename', torrent: menuTorrent });
              setMenuTorrent(null);
            }}
          >
            <Pencil size={15} /> Rename…
          </button>
          <button onClick={() => copyMagnet(menuTorrent)}>
            <Magnet size={15} /> Copy magnet link
          </button>
          <button onClick={() => act('reannounce', [menuTorrent.hash])}>
            <Wifi size={15} /> Reannounce
          </button>
          <hr />
          <div className="queue-section">
            <span>{outsideQueue ? 'NOT IN QUEUE' : menuRank === Number.MAX_SAFE_INTEGER
              ? 'QUEUE POSITION' : `QUEUE POSITION · ${menuRank + 1}`}</span>
            <div
              className="queue-action-grid"
              role="group"
              aria-label="Move torrent in queue"
            >
              <button
                onClick={() => act('queueTop', [menuTorrent.hash])}
                disabled={outsideQueue || menuRank === 0}
                title="Move to top"
              >
                <ArrowUpFromLine size={14} /> Top
              </button>
              <button
                onClick={() => act('queueUp', [menuTorrent.hash])}
                disabled={outsideQueue || menuRank === 0}
                title="Move up"
              >
                <ArrowUp size={14} /> Up
              </button>
              <button
                onClick={() => act('queueDown', [menuTorrent.hash])}
                disabled={outsideQueue}
                title="Move down"
              >
                <ArrowDown size={14} /> Down
              </button>
              <button
                onClick={() => act('queueBottom', [menuTorrent.hash])}
                disabled={outsideQueue}
                title="Move to bottom"
              >
                <ArrowDownToLine size={14} /> Bottom
              </button>
            </div>
          </div>
          <hr />
          <button
            className="danger"
            onClick={() => act('remove', [menuTorrent.hash])}
          >
            <Trash2 size={15} /> Remove…
          </button>
        </div>
        </>
      )}
      {celebration && (
        <div className="celebration-toast" role="status" aria-live="polite">
          <Sparkles size={17} />
          {celebration}
        </div>
      )}
      {copied && (
        <div className="action-toast" role="status" aria-live="polite">
          <Check size={16} />
          {copied}
        </div>
      )}
      {commandPaletteOpen && viewportOverlay(
        <CommandPalette
          librarySearch={search}
          compactDashboard={compactDashboard} toggleDashboard={() => changeDashboard(!compactDashboard)}
          sort={sort} setSort={setSort}
          onClose={() => {
            // Sorting or a live update can move the opener out of the mounted rows.
            const source = commandOrigin.current;
            if (source) libraryFocus.current = filtered.some(item => item.hash === source.hash)
              ? source : { index: source.index, selector: source.selector };
            setCommandPaletteOpen(false);
          }}
          onRun={action => {
            setCommandPaletteOpen(false);
            action();
          }}
          onAdd={() => setAddFiles([])}
          onPreferences={openPreferences}
          onRefresh={refresh}
          selectedCount={actionBusy ? 0 : selected.size}
          onSelectionAction={act}
          torrents={torrents}
          onOpenTorrent={torrent => {
            openDetails(torrent);
            if (theme === 'darkhand' && !mobileLayout)
              requestAnimationFrame(() => document.querySelector('.dh-inline-details [role="tab"][aria-selected="true"]')?.focus());
          }}
          onShowMatches={text => {
            setFilter('all');
            setSearch(text);
            requestAnimationFrame(() => document.querySelector('.search-wrap input')?.focus());
          }}
          onSearch={() => requestAnimationFrame(() => document.querySelector('.search-wrap input')?.focus())}
        />
      )}
      {manualMagnet && viewportOverlay(<MagnetLinkDialog {...manualMagnet} onClose={() => setManualMagnet(null)} />)}
      {addFiles && viewportOverlay(
        <AddModal
          daemonGeneration={daemonGeneration}
          initialFiles={addFiles}
          existingTorrents={torrents}
          onOpenExisting={torrent => {
            setAddFiles(null);
            openDetails(torrent);
            if (theme === 'darkhand' && !mobileLayout)
              requestAnimationFrame(() => document.querySelector('.dh-inline-details [role="tab"][aria-selected="true"]')?.focus());
          }}
          onClose={() => setAddFiles(null)}
          onAdded={refresh}
          onFeedback={setCopied}
          onRemoved={() => requestAnimationFrame(() => {
            if (document.activeElement === document.body)
              document.querySelector('.torrent-open, .mobile-transfer-open, .empty-table button, .mobile-list-empty button')?.focus();
          })}
        />
      )}
    </div>
  );
}
function Stat({ theme, icon: Icon, label, value, detail, tone = '', trend = [] }) {
  const values = trend.length > 1 ? trend : [trend[0] || 0, trend[0] || 0];
  const low = Math.min(...values);
  const high = Math.max(...values);
  const range = Math.max(1, high - low);
  const points = values.map((sample, index) => {
    const x = (index / (values.length - 1)) * 100;
    const y = high === low ? 16 : 27 - ((sample - low) / range) * 21;
    return `${x},${y}`;
  }).join(' ');
  return (
    <div className={`stat-card ${tone}`}>
      <div className="stat-icon">
        {theme === 'forest' ? <ForestStatIcon label={label} /> : CORE_THEMES[theme] ? <CoreStatIcon theme={theme} label={label} /> : theme === 'matrix' ? <MatrixStatIcon label={label} /> : THEME_CATEGORIES.find(category => category.id === 'sports').themes.includes(theme) ? <SportsStatIcon theme={theme} label={label} /> : <Icon size={17} />}
      </div>
      <div>
        <span>{label}</span>
        <strong>{value}</strong>
        {(detail || theme === 'terminal') && <small>{theme === 'terminal' ? (label === 'Connections' ? 'Active' : label === 'Library' ? detail.replace(/(\d+) seeding/, 'Seeding:$1') : 'Payload') : detail}</small>}
      </div>
      <svg className="stat-spark" aria-hidden="true" viewBox="0 0 100 30" preserveAspectRatio="none">
        <polygon points={`0,30 ${points} 100,30`} />
        <polyline points={points} />
      </svg>
      <ThemeDetail theme={theme} />
      <ThemeDetail theme={theme} side="left" />
    </div>
  );
}
const resolveMountRoot = () => {
  const hostedRootId = window.__DELUGE_DECK_ROOT_ID__;
  if (hostedRootId) return document.getElementById(hostedRootId) || null;
  return document.getElementById('root');
};
const mount = async () => {
  const root = resolveMountRoot();
  if (!root) {
    // A concurrent hosted bundle waits for bootstrap to create its dedicated
    // root instead of accidentally mounting into (or creating) legacy DOM.
    window.addEventListener('deluge-deck-bootstrap-ready', mount, {
      once: true,
    });
    return;
  }
  // Deluge reloads the plugin scripts when a daemon reconnects. Claim the
  // element before loading themes so concurrent bundles share the same app.
  if (root.dataset.delugeDeckMounted) return;
  root.dataset.delugeDeckMounted = 'true';
  let theme = localStorage.getItem('deck-theme');
  if (!THEMES.some(([key]) => key === theme)) theme = 'forest';
  const requested = prepareTheme(theme).then(snapshot => ({ key: theme, snapshot }), error => ({ error }));
  let timer, baseStyles;
  const showBase = () => baseStyles ||= activateBaseStyles();
  // Keep fast starts to one theme pack. On slow connections mount the dashboard
  // as soon as either the saved theme or the local Forest stylesheet is ready.
  const fallback = new Promise(resolve => {
    timer = setTimeout(() => resolve(showBase().then(() => null)), 900);
  });
  const initial = await Promise.race([requested, fallback]);
  clearTimeout(timer);
  if (initial?.snapshot) {
    activateTheme(theme, initial.snapshot);
    localStorage.setItem('deck-theme', theme);
  } else if (initial?.error) {
    window.__DELUGE_DECK_THEME_ERROR__ = initial.error.message;
    await showBase();
  }
  createRoot(root).render(<App pendingStartupTheme={initial ? null : requested} />);
};
if (document.readyState === 'loading')
  document.addEventListener('DOMContentLoaded', mount, { once: true });
else mount();
