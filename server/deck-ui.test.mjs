import { UI_KEYS } from './hosted-contracts.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { contrastRatio, themeAccentPairs, themePalettes } from './theme-contrast.mjs';
import { THEMES, THEME_CATEGORIES } from '../src/app/themes.js';
import { SPORTS_CLUBS, SPORTS_GROUPS } from '../src/app/sports-clubs.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const source = async () => {
  const [main, api, themes, sports] = await Promise.all([
    readFile(path.join(root, 'src/main.jsx'), 'utf8'),
    readFile(path.join(root, 'src/app/api.js'), 'utf8'),
    readFile(path.join(root, 'src/app/themes.js'), 'utf8'),
    readFile(path.join(root, 'src/app/sports-clubs.js'), 'utf8'),
  ]);
  return `${main}\n${api}\n${themes}\n${sports}`;
};
const themeStyles = async () => (await Promise.all([
  readFile(path.join(root, 'src/styles.css'), 'utf8'),
  readFile(path.join(root, 'src/themes/terminal.css'), 'utf8'),
  readFile(path.join(root, 'src/themes/sports.css'), 'utf8'),
  readFile(path.join(root, 'src/themes/sports-expansion.css'), 'utf8'),
  readFile(path.join(root, 'src/themes/mets.css'), 'utf8'),
  readFile(path.join(root, 'src/themes/sports-bespoke.css'), 'utf8'),
  readFile(path.join(root, 'src/themes/yankees.css'), 'utf8'),
  readFile(path.join(root, 'src/themes/sports-heritage.css'), 'utf8'),
  readFile(path.join(root, 'src/themes/darkhand.css'), 'utf8'),
  readFile(path.join(root, 'src/themes/matrix.css'), 'utf8'),
  readFile(path.join(root, 'src/themes/core-refined.css'), 'utf8'),
])).join('\n');

test('theme categories cover every persistent theme once with stable sports identities', async () => {
  assert.deepEqual(THEME_CATEGORIES.map(({ label }) => label), ['Regular themes', 'Holiday themes', 'Sports themes']);
  const grouped = THEME_CATEGORIES.flatMap(({ themes }) => themes);
  assert.equal(new Set(grouped).size, grouped.length);
  assert.deepEqual([...grouped].sort(), THEMES.map(([id]) => id).sort());
  assert.deepEqual(THEME_CATEGORIES.find(({ id }) => id === 'sports').themes, SPORTS_GROUPS.flatMap(group => group.themes));
  assert.deepEqual(SPORTS_GROUPS.map(group => [group.label, group.themes.length]), [['Baseball', 6], ['Basketball', 6], ['Football', 6], ['Hockey', 6]]);
  const required = { Baseball: ['yankees','mets','dodgers','red-sox','blue-jays','cubs'], Basketball: ['knicks','lakers','warriors','bulls','cavaliers','heat'], Football: ['giants','cowboys','eagles','patriots','chiefs','steelers'], Hockey: ['rangers','blackhawks','penguins','bruins','maple-leafs','canadiens'] };
  for (const [sport, teams] of Object.entries(required)) assert.deepEqual(SPORTS_GROUPS.find(group => group.label === sport).themes, teams);
  const ui = await source();
  assert.match(ui, /className="theme-category" aria-labelledby=\{`theme-category-\$\{category.id\}`\}/);
  assert.match(ui, /querySelectorAll\('.theme-gallery-option'\)/);
  const sports = (await Promise.all(['sports.css','sports-expansion.css','mets.css','sports-bespoke.css','yankees.css','sports-heritage.css'].map(file => readFile(path.join(root, 'src/themes', file), 'utf8')))).join('\n');
  assert.doesNotMatch(sports, /data-theme="(?:dark|light|ocean|forest|sunset|terminal|christmas|halloween|valentine|st-patricks|independence|new-year)"/);
  for (const team of THEME_CATEGORIES.find(({ id }) => id === 'sports').themes) {
    const logo = await readFile(path.join(root, `src/assets/sports/${team}-logo.svg`), 'utf8');
    assert.match(logo, /<svg/);
    assert.doesNotMatch(logo, /<script|<foreignObject|(?:href|src)="https?:/i);
    const backdrop = await readFile(path.join(root, `src/assets/sports/${team}-stadium-optimized.webp`));
    assert.equal(backdrop.subarray(8, 12).toString(), 'WEBP');
  }
});

test('sports card text meets AAA against the gradients and decorative stripes', async () => {
  const css = (await Promise.all(['sports.css','sports-expansion.css','mets.css','sports-bespoke.css','yankees.css','sports-heritage.css'].map(file => readFile(path.join(root, 'src/themes', file), 'utf8')))).join('\n');
  for (const team of Object.keys(SPORTS_CLUBS)) {
    const declarations = [...css.matchAll(new RegExp(`:root\\[data-theme="${team}"\\]\\s*\\{([^}]*)\\}`, 'g'))].map(match => match[1]).join('\n');
    const variable = name => [...declarations.matchAll(new RegExp(`--${name}:([^;]+);`, 'g'))].at(-1)[1];
    const backgrounds = [...variable('club-card').matchAll(/#[a-f\d]{6}/gi)].map(([color]) => color);
    const stripes = [...variable('club-pattern').matchAll(/#[a-f\d]{8}/gi)].map(([color]) => color);
    const composite = (overlay, base) => {
      const alpha = parseInt(overlay.slice(7, 9), 16) / 255;
      const channels = [1, 3, 5].map(index => Math.round(parseInt(overlay.slice(index, index + 2), 16) * alpha + parseInt(base.slice(index, index + 2), 16) * (1 - alpha)));
      return `#${channels.map(value => value.toString(16).padStart(2, '0')).join('')}`;
    };
    const surfaces = [...backgrounds, ...backgrounds.flatMap(base => stripes.map(stripe => composite(stripe, base)))];
    for (const role of ['club-card-ink', 'club-card-muted']) {
      const minimum = Math.min(...surfaces.map(background => contrastRatio(variable(role), background)));
      assert.ok(minimum >= 7, `${team} ${role} card contrast ${minimum.toFixed(2)}:1`);
    }
  }
});

test('remove choices are in-app and pass Deluge the selected remove_data boolean', async () => {
  const ui = await source();
  assert.match(ui, /function RemoveModal/);
  assert.match(ui, /Remove torrent only/);
  assert.match(ui, /Keep downloaded data on disk/);
  assert.match(ui, /Remove torrent and data/);
  assert.match(ui, /remove\(false\)/);
  assert.match(ui, /remove\(true\)/);
  assert.match(ui, /core\.remove_torrents', \[targets, removeData\]/);
  assert.match(ui, /setAddFiles\(\{ kind: 'remove', targets: target, names \}\)/);
  assert.match(ui, /setError\(reason\.message \|\| 'Deluge could not remove/);
  assert.doesNotMatch(ui, /window\.(alert|confirm)\s*\(/);
});

test('themes have persistent palette declarations and a desktop/mobile menu', async () => {
  const [ui, css] = await Promise.all([source(), themeStyles()]);
  for (const [name] of THEMES.filter(([name]) => name !== 'dark')) {
    assert.match(ui, new RegExp(`[\"']${name}[\"']`));
    assert.match(css, new RegExp(`data-theme=\\"${name}\\"`));
  }
  assert.match(ui, /localStorage\.setItem\('deck-theme', theme\)/);
  assert.match(ui, /function ThemeMenu/);
  assert.match(ui, /Choose color theme; current theme/);
  assert.doesNotMatch(ui, /className="theme-label"/);
  assert.doesNotMatch(ui, /<ChevronDown size=\{13\}/);
  assert.match(css, /@media \(max-width:760px\).*theme-popover/s);
  assert.match(css, /data-theme="light".*--text:#071f2d/s);
  assert.match(ui, /function Topbar\([^)]*onPreferences/);
  assert.match(ui, /mobile-preferences/);
  assert.match(ui, /aria-label="Open Deluge Preferences"/);
  assert.match(ui, /<Topbar[\s\S]*onPreferences=\{openPreferences\}/);
  assert.match(css, /\.mobile-preferences\{display:grid!important\}/);
  assert.match(css, /\.icon-button,.row-menu,.add-tabs button,.nav-item,.theme-popover button,.avatar,.context-menu button,.drawer-tabs button,.clear-search,.remove-choice,.hash-button,.file-chips button,.search-note button,.view-controls button\{min-height:44px;min-width:44px\}/);
});

test('themes use distinct seasonal artwork and menus keep one aligned action rail', async () => {
  const css = await readFile(path.join(root, 'src/styles.css'), 'utf8');
  for (const asset of [
    'christmas-night-observatory-optimized.webp',
    'halloween-midnight-conservatory-optimized.webp',
    'valentine-art-deco-salon-optimized.webp',
    'st-patricks-botanical-conservatory-optimized.webp',
    'independence-coastal-observatory-optimized.webp',
    'new-year-rooftop-observatory-optimized.webp',
  ]) assert.match(css, new RegExp(asset.replace('.', '\\.'), 's'));
  assert.match(css, /\.preferences-content\s*\{[\s\S]*grid-template-columns:1fr!important/);
  assert.doesNotMatch(css, /data-deluge-deck-native-window/); // native skin has one owner
});

test('Deluge Preferences is in-app first and browser popup APIs are absent from action paths', async () => {
  const [ui, css] = await Promise.all([source(), readFile(path.join(root, 'src/styles.css'), 'utf8')]);
  assert.match(ui, /function PreferencesModal/);
  assert.match(ui, /function DeckPreferences/);
  assert.match(ui, /const openPreferences = \(\) => setAddFiles\(\{ kind: 'preferences' \}\)/);
  assert.match(ui, /Open native Deluge Preferences/);
  assert.match(ui, /const openNative = \(\) =>/);
  assert.match(ui, /__DELUGE_DECK_SHOW_NATIVE_PREFERENCES__/);
  assert.match(ui, /else preferences\.show\(\)/);
  const preferencesBlock = ui.slice(ui.indexOf('function PreferencesModal'), ui.indexOf('function DeckPreferences'));
  assert.doesNotMatch(preferencesBlock, /theme-grid|THEMES\.map/);
  assert.match(preferencesBlock, /\['Next theme', 'T'\], \['Previous theme', 'Shift \+ T'\]/);
  assert.match(ui, /import '.\/native-deluge.css'/);
  assert.doesNotMatch(ui, /const openPreferences[^\n]*preferences\.show/);
  assert.doesNotMatch(ui, /window\.(alert|confirm|prompt)\s*\(/);
  const modalRouter = ui.slice(ui.indexOf('function AddModal'), ui.indexOf('function PayloadReview'));
  assert.match(modalRouter, /return\s*\(?\s*<AddTorrentModal/);
  assert.doesNotMatch(modalRouter, /use(State|Effect|Ref)\(/);
});

test('preferences expose modern Deluge download location controls', async () => {
  const [ui, css, server] = await Promise.all([source(), readFile(path.join(root, 'src/styles.css'), 'utf8'), readFile(path.join(root, 'server/index.mjs'), 'utf8')]);
  assert.match(ui, /core\.get_config/);
  assert.match(ui, /downloadLocation/);
  assert.match(ui, /completedPath/);
  assert.match(ui, /moveCompleted/);
  assert.match(ui, /Save paths/);
  assert.match(css, /\.path-preference/);
  assert.match(server, /download_location/);
});

test('preferences expose modern network listen controls', async () => {
  const [ui, css, server] = await Promise.all([source(), readFile(path.join(root, 'src/styles.css'), 'utf8'), readFile(path.join(root, 'server/index.mjs'), 'utf8')]);
  assert.match(ui, /networkPort/);
  assert.match(ui, /randomPort/);
  assert.match(ui, /Set one incoming port or a range/);
  assert.match(ui, /Save network/);
  assert.match(css, /\.network-preference/);
  assert.match(server, /listen_ports/);
});

test('preferences expose modern proxy controls', async () => {
  const [ui, css, server] = await Promise.all([source(), readFile(path.join(root, 'src/styles.css'), 'utf8'), readFile(path.join(root, 'server/index.mjs'), 'utf8')]);
  assert.match(ui, /proxyEnabled/);
  assert.match(ui, /proxyHost/);
  assert.match(ui, /proxyPort/);
  assert.match(ui, /proxyType/);
  assert.match(ui, /Save proxy/);
  assert.match(css, /\.proxy-preference/);
  assert.match(server, /proxy: \{/);
});

test('preferences expose modern disk cache controls', async () => {
  const [ui, css, server] = await Promise.all([source(), readFile(path.join(root, 'src/styles.css'), 'utf8'), readFile(path.join(root, 'server/index.mjs'), 'utf8')]);
  assert.match(ui, /cacheSize/);
  assert.match(ui, /cacheExpiry/);
  assert.match(ui, /Save cache/);
  assert.match(css, /\.cache-preference/);
  assert.match(server, /cache_size/);
  assert.match(server, /cache_expiry/);
});

test('preferences expose modern plugin status', async () => {
  const [ui, css] = await Promise.all([source(), readFile(path.join(root, 'src/styles.css'), 'utf8')]);
  assert.match(ui, /web\.get_plugins/);
  assert.match(ui, /plugins\.enabled\.length/);
  assert.match(ui, /plugin-chip/);
  assert.match(css, /\.plugin-preference/);
});

test('completion celebrations are optional and reduced-motion aware', async () => {
  const [ui, css] = await Promise.all([source(), readFile(path.join(root, 'src/styles.css'), 'utf8')]);
  assert.match(ui, /deck-celebrations/);
  assert.match(ui, /const \[celebrateCompletions, setCelebrateCompletions\] = useState/);
  assert.match(ui, /if \(key === 'celebrateCompletions'\) \{\s*setCelebrateCompletions\(Boolean\(value\)\);\s*localStorage\.setItem\('deck-celebrations', String\(value\)\)/);
  assert.match(ui, /prefers-reduced-motion: reduce/);
  assert.match(ui, /completed! 🎉/);
  assert.match(ui, /celebration-preference/);
  assert.match(css, /\.celebration-toast/);
});

test('torrent rows expose a real details button while retaining table semantics', async () => {
  const [ui, css] = await Promise.all([source(), readFile(path.join(root, 'src/styles.css'), 'utf8')]);
  assert.match(ui, /<button\s+className="torrent-open"\s+aria-label=\{`Open details for/);
  assert.match(ui, /aria-rowindex=\{index \+ 2\}/);
  assert.match(css, /\.torrent-open:focus-visible/);
});

test('torrent table announces sort changes accessibly', async () => {
  const [ui, css] = await Promise.all([source(), readFile(path.join(root, 'src/styles.css'), 'utf8')]);
  assert.match(ui, /sortLabel/);
  assert.match(ui, /aria-live="polite"/);
  assert.match(ui, /Sorted by \{sortLabel\}/);
  assert.match(css, /\.sort-announcement/);
});

test('torrent table exposes current sort direction to assistive technology', async () => {
  const ui = await source();
  assert.match(ui, /const sortValue = \(key\) =>\s+sort\.key === key/);
  assert.match(ui, /aria-sort=\{sortValue\(TABLE_SORT_KEYS\[key\]\)\}/);
  assert.match(ui, /name: 'name'/);
  assert.match(ui, /queue: 'queue'/);
  assert.match(ui, /sort\.direction === 1 \? 'ascending' : 'descending'/);
});

test('theme menu supports arrow, Home, and End keyboard navigation', async () => {
  const ui = await source();
  const theme = ui.slice(ui.indexOf('function ThemeGallery'), ui.indexOf('function SearchField'));
  assert.match(theme, /const navigateGallery = \(event\)/);
  assert.match(theme, /ArrowDown/);
  assert.match(theme, /ArrowUp/);
  assert.match(theme, /event\.key === 'Home'/);
  assert.match(theme, /event\.key === 'End'/);
  assert.match(theme, /aria-pressed=\{theme === key\}/);
});

test('preferences restore focus to the opener when dismissed', async () => {
  const ui = await source();
  assert.match(ui, /function useModalFocus/);
  assert.match(ui, /const opener = document\.activeElement/);
  assert.match(ui, /opener\.focus\(/);
});

test('detail drawer tabs support arrow navigation and tab panels', async () => {
  const ui = await source();
  assert.match(ui, /\['ArrowRight', 'ArrowLeft', 'Home', 'End'\]\.includes\(event\.key\)/);
  assert.match(ui, /aria-controls=\{`drawer-panel-\$\{name\}`\}/);
  assert.match(ui, /role="tabpanel"\s+aria-labelledby="drawer-tab-overview"/);
  assert.match(ui, /role="tabpanel"\s+aria-labelledby="drawer-tab-files"/);
});

test('refresh adapts to activity and pauses while the tab is hidden', async () => {
  const ui = await source();
  assert.match(ui, /document\.hidden/);
  assert.match(ui, /visibilitychange/);
  assert.match(ui, /\? refreshMs : Math\.max\(refreshMs \* 2, 5000\)/);
  assert.match(ui, /const poller = createPoller/);
  assert.match(ui, /poller\.stop\(\)/);
  assert.doesNotMatch(ui, /\[connected, refreshMs, torrents\]/);
});

test('expired sessions return to login with a reauthentication message', async () => {
  const ui = await source();
  assert.match(ui, /if \(reason.sessionExpired\)/);
  assert.match(ui, /setConnected\(false\)/);
  assert.match(ui, /sessionMessage=\{sessionData\?\.sessionMessage\}/);
  assert.match(ui, /Your session expired\. Sign in again to continue\./);
});

test('command palette provides keyboard-first quick actions', async () => {
  const [ui, css] = await Promise.all([source(), readFile(path.join(root, 'src/styles.css'), 'utf8')]);
  assert.match(ui, /function CommandPalette/);
  assert.match(ui, /metaKey \|\| event\.ctrlKey.*'k'/);
  assert.match(ui, /Add torrent/);
  assert.match(ui, /Open Preferences/);
  assert.match(ui, /aria-label="Command palette"/);
  assert.match(css, /\.command-palette/);
});

test('torrent actions announce successful completion', async () => {
  const ui = await source();
  assert.match(ui, /const labels = \{\s+pause/);
  assert.match(ui, /setCopied\(\s*`\$\{labels\[action\]/);
  assert.match(ui, /className="action-toast"\s+role="status"\s+aria-live="polite"/);
});

test('preferences trap keyboard focus inside the dialog', async () => {
  const [ui, css] = await Promise.all([source(), readFile(path.join(root, 'src/styles.css'), 'utf8')]);
  assert.match(ui, /function useModalFocus/);
  assert.match(ui, /event\.key !== 'Tab'/);
  assert.match(ui, /event\.shiftKey \? index <= 0/);
  assert.match(ui, /className="preferences-modal"/);
  assert.match(css, /\.preferences-backdrop \{[\s\S]*display:grid!important;[\s\S]*place-items:center;[\s\S]*overflow:hidden!important/);
  assert.match(css, /\.preferences-modal \{[\s\S]*display:flex!important;[\s\S]*height:min\(800px,calc\(100dvh - 32px\)\)!important;[\s\S]*overflow:hidden!important/);
  assert.match(css, /\.preferences-content \{[\s\S]*overflow-y:auto!important;[\s\S]*scrollbar-gutter:stable/);
  assert.match(ui, /createPortal\(<DeckPreferences daemonGeneration=\{daemonGeneration\} onClose=\{onClose\} \/>, preferencesOverlayHost\)/);
  assert.match(css, /#deluge-deck-viewport-overlay \.preferences-backdrop/);
});

test('preferences checkboxes have a consistent field and an explicit checked mark', async () => {
  const css = await readFile(path.join(root, 'src/styles.css'), 'utf8');
  assert.match(css, /\.preferences-modal \.path-check input\[type="checkbox"\] \{[\s\S]*width:18px!important[\s\S]*height:18px!important[\s\S]*background-color:var\(--surface-3\)!important/);
  assert.match(css, /\.preferences-modal \.path-check input\[type="checkbox"\]:checked \{[\s\S]*background-color:var\(--cyan\)!important/);

});

test('detail drawer is a focus-trapped dialog with focus restoration and outside dismissal', async () => {
  const [ui, css] = await Promise.all([source(), readFile(path.join(root, 'src/styles.css'), 'utf8')]);
  assert.match(ui, /function DetailDrawer/);
  assert.match(ui, /useModalFocus\(drawerRef, !inline\)/);
  assert.match(ui, /className=\{`detail-drawer[\s\S]*role=\{inline \? 'region' : 'dialog'\}[\s\S]*aria-modal=\{inline \? undefined : true\}/);
  assert.match(ui, /className="detail-backdrop"\s+onMouseDown=\{onClose\}/);
  assert.match(css, /\.detail-backdrop\{position:fixed/);
});

test('remove dialog traps focus and restores it after dismissal', async () => {
  const ui = await source();
  const removeBlock = ui.slice(ui.indexOf('function RemoveModal'), ui.indexOf('function MoveStorageModal'));
  assert.match(removeBlock, /useModalFocus\(modalRef\)/);
  assert.match(removeBlock, /ref=\{modalRef\}/);
  assert.match(removeBlock, /role="dialog"\s+aria-modal="true"/);
});

test('successful removal restores focus to a remaining torrent or the Add action', async () => {
  const ui = await source();
  assert.match(ui, /await onAdded\(\);\s+assertRemovalResult\(result, targets\);\s+onClose\(\);\s+onRemoved\(\);/);
  assert.match(ui, /document\.querySelector\('\.torrent-open, \.mobile-transfer-open, \.empty-table button, \.mobile-list-empty button'\)\?\.focus\(\)/);
});

test('add torrent review traps focus and restores it after dismissal', async () => {
  const ui = await source();
  const addBlock = ui.slice(ui.indexOf('function AddTorrentModal'), ui.indexOf('function App'));
  assert.match(addBlock, /useModalFocus\(modalRef\)/);
  assert.match(addBlock, /ref=\{modalRef\}/);
  assert.match(addBlock, /role="dialog"\s+aria-modal="true"/);
});

test('command palette traps focus and restores it after dismissal', async () => {
  const ui = await source();
  const palette = ui.slice(ui.indexOf('function CommandPalette'), ui.indexOf('function swarmCount'));
  assert.match(palette, /useModalFocus\(paletteRef\)/);
  assert.match(palette, /ref=\{paletteRef\}/);
  assert.match(palette, /role="dialog"\s+aria-modal="true"\s+aria-label="Command palette"/);
});

test('connection manager traps focus and restores it after dismissal', async () => {
  const ui = await source();
  const manager = ui.slice(ui.indexOf('function ConnectionManagerModal'), ui.indexOf('function AccountMenu'));
  assert.match(manager, /useModalFocus\(modalRef\)/);
  assert.match(manager, /ref=\{modalRef\}/);
  assert.match(manager, /role="dialog"\s+aria-modal="true"\s+aria-labelledby="connections-title"/);
});

test('connection manager provides an in-app add host form', async () => {
  const [ui, css, server] = await Promise.all([source(), readFile(path.join(root, 'src/styles.css'), 'utf8'), readFile(path.join(root, 'server/index.mjs'), 'utf8')]);
  assert.match(ui, /web\.add_host/);
  assert.match(ui, /Add host/);
  assert.match(ui, /Host\s*<input/);
  assert.match(ui, /Password\s*<input\s+type="password"/);
  assert.match(css, /\.host-add-form/);
  assert.match(server, /'web\.add_host'/);
});

test('connection manager provides confirmed host removal', async () => {
  const [ui, css, server] = await Promise.all([source(), readFile(path.join(root, 'src/styles.css'), 'utf8'), readFile(path.join(root, 'server/index.mjs'), 'utf8')]);
  assert.match(ui, /web\.remove_host/);
  assert.match(ui, /Remove \{hostAddress\(host\)\}\?/);
  assert.match(ui, /Remove host \$\{hostAddress\(host\)\}/);
  assert.match(ui, /className="host-remove-confirm"/);
  assert.match(css, /\.host-remove-confirm/);
  assert.match(server, /'web\.remove_host'/);
});

test('move storage dialog traps focus and restores it after dismissal', async () => {
  const ui = await source();
  const move = ui.slice(ui.indexOf('function MoveStorageModal'), ui.indexOf('function RenameTorrentModal'));
  assert.match(move, /useModalFocus\(modalRef\)/);
  assert.match(move, /ref=\{modalRef\}/);
  assert.match(move, /role="dialog"\s+aria-modal="true"\s+aria-labelledby="move-storage-title"/);
});

test('rename dialog traps focus and restores it after dismissal', async () => {
  const ui = await source();
  const rename = ui.slice(ui.indexOf('function RenameTorrentModal'), ui.indexOf('function modalTabStops'));
  assert.match(rename, /useModalFocus\(modalRef\)/);
  assert.match(rename, /ref=\{modalRef\}/);
  assert.match(rename, /role="dialog"\s+aria-modal="true"\s+aria-labelledby="rename-torrent-title"/);
});

test('native skin preserves Ext geometry and plugin toolbars', async () => {
  const css = await readFile(path.join(root, 'src/native-deluge.css'), 'utf8');
  assert.match(css, /box-sizing:content-box/);
  const grids = [...css.matchAll(/([^{}]+)\{[^{}]*grid-template-columns:/g)].map(match => match[1]);
  for (const selector of grids) assert.match(selector, /\.deck-preferences-compact \.x-form-item\b/, 'Only compact form rows can override the Ext layout with a grid');
  const hidden = [...css.matchAll(/([^{}]+)\{[^{}]*display:\s*none\b[^{}]*\}/g)].map(match => match[1].trim());
  assert.deepEqual(hidden, [
    '.deck-native-category',
    'html.deluge-deck-hosted .deck-preferences-compact .deck-preferences-nav:has(.deck-native-category) .x-list-wrap',
  ], 'Only duplicate category navigation can be hidden');
  assert.doesNotMatch(css, /width:100%!important/);
  assert.match(css, /\.x-combo-list,\.x-menu/);
});

test('action shortcuts are modal-aware, busy-aware, and ignore interactive controls', async () => {
  const ui = await source();
  assert.match(ui, /const deckModalState = \{ locked: false \}/);
  assert.match(ui, /input,textarea,select,button,a,\[contenteditable="true"\]/);
  assert.match(ui, /const panelOpen = Boolean\(addFiles \|\| detail \|\| menuTorrent\)/);
  assert.match(ui, /if \(event\.key === 'Escape'\) \{[\s\S]*setAddFiles\(null\);[\s\S]*setDetail\(null\);[\s\S]*setMenuTorrent\(null\)/);
  assert.match(ui, /function ThemeGallery[\s\S]*useDialogDismiss\(onClose, dialogRef\)/);
  assert.match(ui, /onClick=\{\(\) => \{\s*openDetails\(menuTorrent\);\s*setMenuTorrent\(null\);\s*\}\}/);
  assert.match(ui, /useEffect\(\(\) => \{\s*const locked = busy \|\| Boolean\(error\);\s*deckModalState\.locked = locked/);
  const shortcutBlock = ui.slice(ui.indexOf('const keys ='), ui.indexOf('const act ='));
  assert.match(shortcutBlock, /event\.key === 'Escape'[\s\S]*active\?\.matches[\s\S]*panelOpen\s*\)\s*return;[\s\S]*event\.key === '\/'/);
});

test('mobile torrent checkboxes stay compact', async () => {
  const css = await readFile(path.join(root, 'src/styles.css'), 'utf8');
  assert.match(css, /@media \(max-width:760px\)[^\n]*\.table-shell input\[type=checkbox\]\{width:18px;height:18px/);
  assert.doesNotMatch(css, /\.table-shell input\[type=checkbox\]\{width:44px;height:44px/);
});

test('portrait layout uses compact controls and a horizontally scrollable torrent table', async () => {
  const css = await readFile(path.join(root, 'src/styles.css'), 'utf8');
  assert.match(css, /\.topbar-heading,\.mobile-stats\{display:none!important\}/);
  assert.match(css, /\.global-controls \.session-quick-actions\{display:none\}/);
  assert.match(css, /:where\(#root,#deluge-deck-root,#deluge-deck-viewport-overlay\) :is\(input:not\(\[type="checkbox"\]\):not\(\[type="radio"\]\),select,textarea\)\{font-size:16px!important\}/);
  assert.match(css, /\.table-shell\{overflow-x:auto!important;overflow-y:hidden!important/);
  assert.match(css, /min-width:780px!important;table-layout:auto!important/);
  assert.match(css, /th:nth-child\(2\),\.table-shell td:nth-child\(2\)\{position:sticky/);
  assert.match(css, /\.table-shell th:last-child,\.table-shell td:last-child\{position:sticky;right:0/);
});

test('every theme meets AAA text contrast and accessible component contrast', async () => {
  const css = await themeStyles();
  assert.match(css, /\.add-button \{[^}]*color:var\(--accent-fg\)/);
  assert.match(css, /\.primary-button \{[^}]*color:var\(--accent-fg\)/);
  assert.match(css, /\.avatar \{[^}]*color:var\(--accent-fg\)[^}]*background:var\(--cyan\)/);
  const pairs = themeAccentPairs(css);
  assert.equal(pairs.length, THEMES.length);
  for (const { theme, cyan, foreground } of pairs) {
    assert.ok(cyan && foreground, `${theme} declares cyan and accent foreground`);
    if (theme === 'darkhand') {
      assert.ok(contrastRatio(cyan, foreground) >= 3, 'Darkhand reference accent meets component contrast');
      continue;
    }
    assert.ok(contrastRatio(cyan, foreground) >= 7, `${theme} primary control contrast is at least 7:1`);
  }

  const palettes = themePalettes(css);
  for (const palette of palettes) {
    if (palette.theme === 'darkhand') {
      // Reference palette preserves Darkhand's low-glare colors, not Deck's AAA variants.
      assert.ok(contrastRatio(palette.text, palette.surface) >= 7);
      assert.ok(contrastRatio(palette.muted, palette.surface) >= 4.5);
      continue;
    }
    const surfaces = [palette.bg, palette.surface, palette.surface2, palette.surface3];
    for (const [role, color] of Object.entries({ text: palette.text, muted: palette.muted, muted2: palette.muted2, cyan: palette.cyan, violet: palette.violet, amber: palette.amber, green: palette.green, danger: palette.danger })) {
      assert.ok(color, `${palette.theme} declares ${role}`);
      const minimum = Math.min(...surfaces.map((surface) => contrastRatio(color, surface)));
      assert.ok(minimum >= 7, `${palette.theme} ${role} remains at least 7:1 on every theme surface (received ${minimum.toFixed(2)}:1)`);
    }
    assert.ok(contrastRatio(palette.lineStrong, palette.surface3) >= 3, `${palette.theme} strong control boundaries remain at least 3:1`);
  }
});

test('Darkhand bulk controls sit above the fixed session status rail', async () => {
  const css = await readFile(path.join(root, 'src/themes/darkhand.css'), 'utf8');
  assert.match(css, /\.bulk-bar\s*\{\s*bottom:48px!important;\s*\}/);
});

test('Terminal theme positions stats at the bottom of the workspace below the table', async () => {
  const css = await readFile(path.join(root, 'src/themes/terminal.css'), 'utf8');
  assert.match(css, /:root\[data-theme="terminal"\]\s+\.workspace\s*\{\s*display:flex!important;\s*flex-direction:column!important;\s*\}/);
  assert.match(css, /:root\[data-theme="terminal"\]\s+\.workspace>\.table-shell\s*\{\s*order:1!important;\s*flex:1 1 auto!important;/);
  assert.match(css, /:root\[data-theme="terminal"\]\s+\.workspace>\.stats-grid\s*\{\s*order:2!important;/);
  assert.match(css, /:root\[data-theme="terminal"\]\s+\.stat-card\s+span\s*\{\s*position:absolute;\s*top:-10px;\s*left:14px;/);
});

test('Halloween is a strict black, neutral, and orange palette without purple', async () => {
  const css = await readFile(path.join(root, 'src/styles.css'), 'utf8');
  const block = css.match(/:root\[data-theme="halloween"\]\s*\{([^}]*)\}/)?.[1] || '';
  assert.match(block, /--bg:#000000/);
  for (const [color] of block.matchAll(/#[a-f\d]{6}/gi)) {
    const [red, green, blue] = color.match(/[a-f\d]{2}/gi).map((part) => Number.parseInt(part, 16));
    assert.ok(red >= blue && green >= blue, `Halloween color ${color} stays neutral or in the orange family`);
  }
  assert.match(css, /\.theme-swatch\.halloween \{ background:linear-gradient\(135deg,#ff9d2e,#000000\); \}/);
});

test('theme stage and floating background emoji decorations stay removed', async () => {
  const [ui, css] = await Promise.all([source(), readFile(path.join(root, 'src/styles.css'), 'utf8')]);
  assert.doesNotMatch(ui, /function ThemeAtmosphere/);
  assert.doesNotMatch(ui, /className="theme-atmosphere"/);
  assert.doesNotMatch(ui, /function ThemeStage/);
  assert.doesNotMatch(ui, /className="theme-stage"/);
  assert.doesNotMatch(ui, /className="signal-graphic"/);
  assert.match(ui, /className="stat-spark" aria-hidden="true"/);
  assert.doesNotMatch(css, /\.theme-atmosphere/);
  assert.doesNotMatch(css, /\.theme-stage/);
  assert.doesNotMatch(css, /\.signal-graphic/);
  assert.match(css, /@media \(prefers-reduced-motion:reduce\)[\s\S]*\.stat-spark i/);
});

test('top bar exposes complete global daemon operations and account controls', async () => {
  const [ui, css, server] = await Promise.all([
    source(),
    readFile(path.join(root, 'src/styles.css'), 'utf8'),
    readFile(path.join(root, 'server/index.mjs'), 'utf8'),
  ]);
  assert.match(ui, /function GlobalControls/);
  assert.match(ui, /core\.pause_session/);
  assert.match(ui, /core\.resume_session/);
  assert.match(ui, /const resumeAll = \(\) =>/);
  assert.match(ui, /torrents\.map\(\(torrent\) => torrent\.hash\)/);
  assert.match(ui, /\['core\.resume_torrents', \[hashes\]\]/);
  assert.match(ui, /className="session-quick-actions"/);
  assert.match(ui, /Pause all/);
  assert.match(ui, /Resume all/);
  assert.match(ui, /max_download_speed/);
  assert.match(ui, /max_upload_speed/);
  assert.match(ui, /max_connections_global/);
  assert.match(ui, /stats\.free_space/);
  assert.match(ui, /stats\.max_num_connections/);
  assert.match(ui, /function ConnectionManagerModal/);
  assert.match(ui, /web\.get_hosts/);
  assert.match(ui, /web\.get_host_status/);
  assert.match(ui, /web\.disconnect/);
  assert.match(ui, /connectDaemonHost\(managerRpc, target\.id\)/);
  assert.doesNotMatch(ui, /function PluginStatusModal/);
  assert.doesNotMatch(ui, /Plugin status/);
  assert.match(ui, /function AccountMenu/);
  assert.match(ui, /Open account menu/);
  assert.match(ui, /End Web session/);
  assert.match(server, /'web\.get_plugins'/);
  assert.match(server, /'web\.disconnect'/);
  assert.match(css, /\.global-popover/);
  assert.match(css, /\.session-quick-actions/);
  assert.match(css, /\.bulk-bar \{[^}]*left:calc\(50vw \+ 125px\)/);
  assert.match(css, /\.sidebar-collapsed \.bulk-bar \{ left:calc\(50vw \+ 60px\)/);
  assert.match(css, /\.manager-modal/);
  assert.match(css, /\.account-popover/);
});

test('floating pill shows the external IP reported by Deluge', async () => {
  const [ui, css] = await Promise.all([source(), readFile(path.join(root, 'src/styles.css'), 'utf8')]);
  assert.match(ui, /className="external-ip"/);
  assert.match(ui, /stats\?\.external_ip/);
  assert.match(ui, /torrents=\{torrents\}\s+stats=\{stats\}/);
  assert.match(css, /\.external-ip\{position:fixed/);
  assert.match(css, /right:20px;bottom:20px/);
});

test('torrent details show connected and total seed and peer counts', async () => {
  const ui = await source();
  assert.match(ui, /Detail\s+label="Seeds"\s+value=\{swarmCount\(torrent\.num_seeds, torrent\.total_seeds\)\}/);
  assert.match(ui, /Detail\s+label="Peers"\s+value=\{swarmCount\(torrent\.num_peers, torrent\.total_peers\)\}/);
  assert.match(ui, /connected · \$\{reported \?\? 'unknown'\} total/);
});

test('torrent details show total uploaded data', async () => {
  const ui = await source();
  assert.match(ui, /label="Uploaded"\s+value=\{formatBytes\(torrent\.total_uploaded\)\}/);
});

test('torrent details request and show piece count and piece size', async () => {
  const ui = await source();
  assert.ok(UI_KEYS.includes('num_pieces'));
  assert.ok(UI_KEYS.includes('piece_length'));
  assert.match(ui, /Detail\s+label="Pieces"\s+value=\{pieceCount\(torrent\.num_pieces\)\}/);
  assert.match(ui, /Detail\s+label="Piece size"\s+value=\{pieceSize\(torrent\.piece_length\)\}/);
});

test('torrent details show active and seeding time as readable durations', async () => {
  const ui = await source();
  assert.match(ui, /Detail\s+label="Active time"\s+value=\{elapsedTime\(torrent\.active_time\)\}/);
  assert.match(ui, /Detail\s+label="Seeding time"\s+value=\{elapsedTime\(torrent\.seeding_time\)\}/);
  assert.match(ui, /if \(days\) return `\$\{days\}d \$\{hours\}h`/);
  assert.match(ui, /if \(hours\) return `\$\{hours\}h \$\{minutes\}m`/);
});

test('torrent details show localized added and completed dates', async () => {
  const ui = await source();
  assert.match(ui, /Detail label="Added" value=\{torrentDate\(torrent\.time_added\)\}/);
  assert.match(ui, /Detail\s+label="Completed"\s+value=\{torrentDate\(torrent\.completed_time, 'Not completed'\)\}/);
  assert.match(ui, /new Intl\.DateTimeFormat\(undefined, \{\s*dateStyle: 'medium',\s*timeStyle: 'short',?\s*\}\)/);
});

test('torrent details show tracker health and download path', async () => {
  const ui = await source();
  assert.match(ui, /<Detail\s+label="Tracker"\s+value=\{`\$\{torrent\.tracker_status/);
  assert.match(ui, /<Detail\s+label="Download path"\s+value=\{torrent\.save_path/);
});

test('torrent details expose editable transfer behavior options', async () => {
  const [ui, css, server] = await Promise.all([source(), readFile(path.join(root, 'src/styles.css'), 'utf8'), readFile(path.join(root, 'server/index.mjs'), 'utf8')]);
  assert.match(ui, /core\.set_torrent_options/);
  assert.match(ui, /Auto-managed queue/);
  assert.match(ui, /Sequential download/);
  assert.match(ui, /Prioritize first and last pieces/);
  assert.match(ui, /Save options/);
  assert.match(css, /\.torrent-options/);
  assert.match(server, /core\.set_torrent_options/);
  assert.ok(UI_KEYS.includes('sequential_download'));
});

test('torrent row menu exposes all four queue movement controls', async () => {
  const [ui, css] = await Promise.all([source(), readFile(path.join(root, 'src/styles.css'), 'utf8')]);
  for (const [action, method] of [['queueTop', 'core.queue_top'], ['queueUp', 'core.queue_up'], ['queueDown', 'core.queue_down'], ['queueBottom', 'core.queue_bottom']]) {
    assert.match(ui, new RegExp(`${action}: '${method.replace('.', '\\.')}'`));
    assert.match(ui, new RegExp(`act\\('${action}', \\[menuTorrent\\.hash\\]\\)`));
  }
  assert.match(ui, /aria-label="Move torrent in queue"/);
  assert.match(ui, />\s*Top\s*<\/button>.*>\s*Up\s*<\/button>.*>\s*Down\s*<\/button>.*>\s*Bottom\s*<\/button>/s);
  assert.match(css, /\.queue-action-grid/);
});

test('torrent row menu opens an in-app move storage dialog', async () => {
  const [ui, css] = await Promise.all([source(), readFile(path.join(root, 'src/styles.css'), 'utf8')]);
  assert.match(ui, /function MoveStorageModal/);
  assert.match(ui, /setAddFiles\(\{ kind: 'move', torrent: menuTorrent \}\)/);
  assert.match(ui, /initialFiles\?\.kind === 'move'/);
  assert.match(ui, /rpc\('core\.move_storage', \[\[torrent\.hash\], path\]\)/);
  assert.match(ui, /Destination folder/);
  assert.match(ui, /Move storage…/);
  assert.match(ui, /aria-label="Close move storage"/);
  assert.match(css, /\.move-storage-body/);
  assert.doesNotMatch(ui.slice(ui.indexOf('function MoveStorageModal'), ui.indexOf('function PreferencesModal')), /window\.(prompt|confirm|alert)/);
});

test('torrent row menu renames native top-level files or folders', async () => {
  const [ui, server] = await Promise.all([source(), readFile(path.join(root, 'server/index.mjs'), 'utf8')]);
  assert.match(ui, /function RenameTorrentModal/);
  assert.match(ui, /setAddFiles\(\{ kind: 'rename', torrent: menuTorrent \}\)/);
  assert.match(ui, /initialFiles\?\.kind === 'rename'/);
  const modal = ui.slice(ui.indexOf('function RenameTorrentModal'), ui.indexOf('function focusModal'));
  assert.match(modal, /const current = topLevelRenameTarget\(files\)/);
  assert.match(modal, /const \{ method, args, expectedPaths \} = planFileRename/);
  assert.match(modal, /expectedPaths\.get\(file\.index\) === file\.path/);
  assert.match(ui, /Use a name without folder separators or control characters/);
  assert.match(ui, /aria-label="Close rename torrent"/);
  assert.match(server, /'core\.rename_files', 'core\.rename_folder'/);
});

test('torrent row menu copies a magnet link with insecure-http fallback', async () => {
  const [ui, css] = await Promise.all([source(), readFile(path.join(root, 'src/styles.css'), 'utf8')]);
  assert.match(ui, /Copy magnet link/);
  assert.match(ui, /rpc\('core\.get_magnet_uri', \[torrent\.hash\]\)/);
  assert.match(ui, /navigator\.clipboard\?\.writeText/);
  assert.match(ui, /document\.execCommand\?\.\('copy'\)/);
  assert.match(ui, /className="action-toast"\s+role="status"\s+aria-live="polite"/);
  assert.match(css, /\.action-toast/);
});

test('torrent detail files expose skip and download priority toggles', async () => {
  const [ui, css] = await Promise.all([source(), readFile(path.join(root, 'src/styles.css'), 'utf8')]);
  assert.match(ui, /const setFileWanted =/);
  assert.match(ui, /rpc\('core\.get_torrent_status', \[torrent\.hash, \['files', 'file_priorities'\]\]\)/);
  assert.match(ui, /rpc\('core\.set_torrent_options', \[\[torrent\.hash\], \{ file_priorities: priorities \}\]\)/);
  assert.match(ui, /aria-pressed=\{!skipped\}/);
  assert.match(ui, /skipped \? 'Download file' : 'Skip file'/);
  assert.match(ui, /Skipped/);
  assert.match(ui, /file-action-error/);
  assert.match(css, /\.file-wanted-toggle/);
});

test('torrent detail files expose low normal and high priority choices', async () => {
  const [ui, css] = await Promise.all([source(), readFile(path.join(root, 'src/styles.css'), 'utf8')]);
  assert.match(ui, /const setFilePriority =/);
  assert.match(ui, /value="1">Low/);
  assert.match(ui, /value="4">Normal/);
  assert.match(ui, /value="7">High/);
  assert.match(ui, /className="file-priority"/);
  assert.match(css, /\.file-priority/);
});

test('torrent detail files support multi-select with clear selection', async () => {
  const [ui, css] = await Promise.all([source(), readFile(path.join(root, 'src/styles.css'), 'utf8')]);
  assert.match(ui, /const \[selectedFiles, setSelectedFiles\] = useState\(new Set\(\)\)/);
  assert.match(ui, /const toggleFileSelection = \(position\)/);
  assert.match(ui, /const setSelectedPriority =/);
  assert.match(ui, /Priority for selected files/);
  assert.match(ui, /changeFilePriorities\(current, indexes, priority\)/);
  assert.match(ui, /selectedFiles\.has\(entry\.index\)/);
  assert.match(ui, /Clear selection/);
  assert.match(css, /\.files-selection-bar/);
  assert.match(css, /\.file-select/);
});

test('torrent detail files expose a folder skip and download action', async () => {
  const [ui, css] = await Promise.all([source(), readFile(path.join(root, 'src/styles.css'), 'utf8')]);
  assert.match(ui, /const setFolderPriority =/);
  assert.match(ui, /setFolderPriority = entry => saveFilePriorities/);
  assert.match(ui, /folder-priority-button/);
  assert.doesNotMatch(ui, /'Sample folder'/);
  assert.match(css, /\.folder-actions/);
});

test('torrent detail files expose an action for each discovered folder', async () => {
  const [ui, css] = await Promise.all([source(), readFile(path.join(root, 'src/styles.css'), 'utf8')]);
  assert.match(ui, /useMemo\(\(\) => buildFileTree\(files\)/);
  assert.match(ui, /browseFiles\(fileTree, fileQuery, collapsedFolders, filePriorityFilter\)/);
  assert.match(ui, /--file-depth/);
  assert.match(ui, /setFolderPriority\(entry\)/);
  assert.match(ui, /folder-priority-button/);
  assert.match(ui, /new Set\(entry\.indexes\)/);
  assert.match(css, /\.folder-priority-button/);
});

test('torrent detail files and folders support inline rename controls', async () => {
  const [ui, css, server] = await Promise.all([source(), readFile(path.join(root, 'src/styles.css'), 'utf8'), readFile(path.join(root, 'server/index.mjs'), 'utf8')]);
  assert.match(ui, /function InlineRename/);
  assert.match(ui, /Rename file \$\{entry\.file\.path\}/);
  assert.match(ui, /Rename folder \$\{entry\.folder\}/);
  assert.match(ui, /planFileRename\(entry, trimmed, current\)/);
  assert.match(ui, /rpc\(method, \[torrent\.hash, \.\.\.args\]\)/);
  assert.match(css, /\.inline-rename/);
  assert.match(server, /'core\.rename_files', 'core\.rename_folder'/);
});

test('torrent detail files show completion and availability', async () => {
  const ui = await source();
  assert.match(ui, /fileProgressLabel\(entry\.file\.progress\)/);
  assert.match(ui, /Availability/);
  assert.match(ui, /entry\.file\.availability/);
});

test('add torrent review supports selecting individual torrent files', async () => {
  const [ui, css] = await Promise.all([source(), readFile(path.join(root, 'src/styles.css'), 'utf8')]);
  assert.match(ui, /selectedAddFiles/);
  assert.match(ui, /Select at least one file in \$\{emptyPayload\.name\}/);
  assert.match(ui, /files\.filter\(file => selectedAddFiles\.has\(file\.name\)\)/);
  assert.match(ui, /Select .* for adding/);
  assert.match(css, /\.add-file-chip/);
});

test('add torrent review supports per-file priorities', async () => {
  const [ui, css] = await Promise.all([source(), readFile(path.join(root, 'src/styles.css'), 'utf8')]);
  assert.match(ui, /addFilePriorities/);
  assert.match(ui, /file_priorities/);
  assert.match(ui, /uploaded\.map\(\(file, index\)/);
  assert.match(ui, /className="add-file-priority"/);
  assert.match(ui, /value="1">Low/);
  assert.match(ui, /value="7">High/);
  assert.match(css, /\.add-file-priority/);
});

test('add torrent review splits wide panes and uses one scroll surface in compact windows', async () => {
  const [ui, css] = await Promise.all([source(), readFile(path.join(root, 'src/dashboard-polish.css'), 'utf8')]);
  const transferCss = await readFile(path.join(root, 'src/transfer-forms.css'), 'utf8');
  assert.match(ui, /className="add-review-grid"/);
  assert.match(ui, /className="torrent-review-list"/);
  assert.match(ui, /className="payload-file-list"/);
  assert.match(ui, /Select all/);
  assert.match(ui, /Select none/);
  assert.match(css, /\.add-files-panel\s*\{[\s\S]*min-height:0/);
  assert.match(css, /\.torrent-review-list,[\s\S]*\.payload-file-list\s*\{[\s\S]*overflow:auto/);
  assert.match(css, /\.add-modal\s*\{[\s\S]*max-height:min\(900px,calc\(100dvh - 32px\)\)/);
  assert.match(transferCss, /\.transfer-review \.add-form-body \{ display: block; overflow: auto/);
});

test('add torrent review allows native, full and sparse storage allocation', async () => {
  const [ui, css] = await Promise.all([source(), readFile(path.join(root, 'src/styles.css'), 'utf8')]);
  assert.match(ui, /<option value="default">Deluge default/);
  assert.match(ui, /Full allocation/);
  assert.match(ui, /Sparse allocation/);
  assert.match(css, /\.allocation-label/);
});

test('add torrent review warns about duplicate torrent names', async () => {
  const [ui, css] = await Promise.all([source(), readFile(path.join(root, 'src/styles.css'), 'utf8')]);
  assert.match(ui, /existingNames/);
  assert.match(ui, /duplicateNames/);
  assert.match(ui, /Duplicate torrent name/);
  assert.match(ui, /className="duplicate-warning"/);
  assert.match(css, /\.duplicate-warning/);
});

test('add torrent review validates free space before upload', async () => {
  const [ui, css, server] = await Promise.all([source(), readFile(path.join(root, 'src/styles.css'), 'utf8'), readFile(path.join(root, 'server/index.mjs'), 'utf8')]);
  assert.match(ui, /core\.get_free_space/);
  assert.match(ui, /requiredBytes/);
  assert.match(ui, /Not enough free space/);
  assert.match(ui, /free-space-status/);
  assert.match(css, /\.free-space-status/);
  assert.match(server, /'core\.get_free_space'/);
});

test('add torrent review previews magnet metadata', async () => {
  const [ui, css] = await Promise.all([source(), readFile(path.join(root, 'src/styles.css'), 'utf8')]);
  assert.match(ui, /magnetPreview/);
  assert.match(ui, /Info-hash:/);
  assert.match(ui, /Name will be fetched from metadata/);
  assert.match(ui, /className="magnet-preview"/);
  assert.match(css, /\.magnet-preview/);
});

test('torrent table supports sortable columns', async () => {
  const [ui, css] = await Promise.all([source(), readFile(path.join(root, 'src/styles.css'), 'utf8')]);
  assert.match(ui, /const \[sort, setSort\] = useState/);
  assert.match(ui, /const toggleSort = \(key\)/);
  assert.match(ui, /const sortedTorrents = useMemo/);
  assert.match(ui, /toggleSort\(TABLE_SORT_KEYS\[key\]\)/);
  assert.match(css, /\.sort-button/);
});

test('torrent table headers support horizontal resizing', async () => {
  const [ui, css] = await Promise.all([source(), readFile(path.join(root, 'src/dashboard-polish.css'), 'utf8')]);
  assert.match(ui, /className="column-resize-handle"/);
  assert.match(ui, /name: 360/);
  assert.match(ui, /name: 'Torrent'/);
  assert.doesNotMatch(ui, /key !== 'name' && \(/);
  assert.match(ui, /role="separator"/);
  assert.match(ui, /aria-valuemax=\{Math\.round\(floors\[index\] \+ resizeRoom\)\}/);
  assert.match(ui, /\['ArrowLeft', 'ArrowRight', 'Home'\]/);
  assert.match(css, /\.column-resize-handle \{/);
  assert.match(css, /cursor:col-resize/);
});

test('torrent table persists resized column widths', async () => {
  const ui = await source();
  assert.match(ui, /localStorage\.getItem\(('deck-column-widths'|tableStorageKey\(theme, 'widths'\))/);
  assert.match(ui, /localStorage\.setItem\(('deck-column-widths'|tableStorageKey\(theme, 'widths'\)), JSON\.stringify\(columnWidths\)\)/);
  assert.match(ui, /return savedColumnWidths\(JSON\.parse\(localStorage\.getItem/);
  assert.match(ui, /useColumnResize\(activeWidths, setColumnWidths, layoutKey\)/);
  assert.match(ui, /tableStorageKey\(theme, 'banded-widths'\)/);
  const resize = await readFile(path.join(root, 'src/app/useColumnResize.js'), 'utf8');
  assert.match(resize, /window\.addEventListener\('pointermove', move\)/);
  assert.match(resize, /window\.addEventListener\('pointerup', finish\)/);
  assert.match(resize, /window\.addEventListener\('pointercancel', cancel\)/);
  assert.match(ui, /width: `\$\{resolvedColumnWidths\[key\]\}px`/);
  assert.match(ui.slice(ui.indexOf('function TorrentTable')), /new ResizeObserver/);
});

test('torrent table supports column visibility toggles', async () => {
  const [ui, css] = await Promise.all([source(), readFile(path.join(root, 'src/styles.css'), 'utf8')]);
  assert.match(ui, /columnVisibility/);
  assert.match(ui, /toggleColumn/);
  assert.match(ui, /aria-label="Column visibility"/);
  assert.match(ui, /aria-label="Choose visible columns"/);
  assert.match(ui, /className="auto-sized-table"/);
  assert.match(ui, /function ColumnChooser/);
  assert.match(ui, /aria-labelledby="column-chooser-title"/);
  assert.match(css, /\.column-chooser-backdrop/);
  assert.match(css, /\.column-chooser-backdrop[^\{]*\{[^}]*pointer-events:auto!important/);
  assert.match(css, /\.column-chooser-modal/);
  assert.match(css, /\.column-menu-trigger/);
  assert.match(css, /hide-state/);
});

test('torrent table persists column visibility preferences', async () => {
  const ui = await source();
  assert.match(ui, /localStorage\.getItem\(visibilityKey\)/);
  assert.match(ui, /localStorage\.setItem\(visibilityKey, JSON\.stringify\(columnVisibility\)\)/);
});

test('torrent table keeps every content-sized column resizable and aligned', async () => {
  const [ui, css] = await Promise.all([source(), readFile(path.join(root, 'src/dashboard-polish.css'), 'utf8')]);
  assert.match(ui, /const COLUMN_DEFAULTS_VERSION = '2026-10-requested-default-columns'/);
  assert.match(ui, /const TABLE_LAYOUT_VERSION = '2026-09-content-aware-columns'/);
  assert.match(ui, /const DEFAULT_COLUMN_VISIBILITY = \{[\s\S]*added: false,[\s\S]*tracker: false,[\s\S]*queue: false/);
  assert.match(ui, /const AUTO_COLUMN_FALLBACKS = \{[\s\S]*progress: 154/);
  assert.match(ui, /classList\.add\('column-measure-table'\)/);
  assert.match(ui, /style=\{\{ width: `\$\{resolvedColumnWidths\[key\]\}px` \}\}/);
  assert.match(ui, /data-column=\{key\}/);
  assert.match(ui, /localStorage\.getItem\((?:\['terminal', 'darkhand'\]\.includes\(theme\) \? `deck-\$\{theme\}-table-layout-version` : )?'deck-table-layout-version'\)/);
  assert.match(ui, /localStorage\.setItem\((?:\['terminal', 'darkhand'\]\.includes\(theme\) \? `deck-\$\{theme\}-table-layout-version` : )?'deck-table-layout-version', TABLE_LAYOUT_VERSION\)/);
  assert.match(ui, /'name',[\s\S]*'state',[\s\S]*'size',[\s\S]*'progress',[\s\S]*'download',[\s\S]*'upload',[\s\S]*'eta',[\s\S]*'ratio',[\s\S]*'seeds',[\s\S]*'peers',[\s\S]*'seedingTime'/);
  assert.match(ui, /seedingTime: true/);
  assert.match(ui, /hasCurrentColumnDefaults/);
  assert.match(css, /table\.auto-sized-table \{[\s\S]*width:100%;[\s\S]*table-layout:fixed/);
  assert.match(css, /table\.column-measure-table \{[\s\S]*width:max-content!important/);
  assert.match(css, /td\[data-column\][\s\S]*text-align:center/);
});

test('desktop torrent area fills the viewport and scrolls inside the table', async () => {
  const [ui, css] = await Promise.all([source(), readFile(path.join(root, 'src/styles.css'), 'utf8')]);
  assert.match(ui, /className="sidebar-command-row"[\s\S]*className="add-button"/);
  assert.match(ui, /className="sidebar-bottom"[\s\S]*aria-label="Preferences"[\s\S]*className="icon-button sidebar-toggle"/);
  assert.match(css, /\.main-content \{ height:100%; min-height:0; display:flex; flex-direction:column; overflow:hidden; \}/);
  assert.match(css, /\.table-shell \{[\s\S]*flex:1;[\s\S]*overflow:auto!important/);
  assert.match(css, /\.table-shell \.table-tools \{[\s\S]*position:absolute;[\s\S]*height:44px/);
  assert.match(css, /\.table-shell thead th \{[\s\S]*position:sticky;[\s\S]*top:0/);
  assert.match(css, /\.sidebar \{[\s\S]*position:sticky;[\s\S]*height:100dvh;[\s\S]*overflow:hidden/);
  assert.match(css, /\.sidebar-bottom \{[\s\S]*position:sticky;[\s\S]*bottom:0;[\s\S]*flex:none/);
  assert.match(css, /\.sidebar > nav \.nav-item \{[\s\S]*grid-template-columns:20px minmax\(0,1fr\) 20px;[\s\S]*text-align:center/);
  assert.match(css, /\.sidebar>nav \{[\s\S]*overflow-y:auto/);
});

test('desktop dashboard relies on sidebar filters instead of duplicate library controls', async () => {
  const [ui, css] = await Promise.all([source(), readFile(path.join(root, 'src/styles.css'), 'utf8')]);
  assert.match(ui, /className="library-mobile-controls"/);
  assert.match(css, /\.library-mobile-controls \{ display:none; \}/);
  assert.match(css, /@media \(min-width:761px\) \{[\s\S]*\.stats-grid \{ margin-bottom:24px; \}/);
});

test('dashboard uses concise command bar copy and zero-valued idle rates', async () => {
  const [ui, css] = await Promise.all([source(), readFile(path.join(root, 'src/styles.css'), 'utf8')]);
  assert.match(ui, /const rate = \(value = 0\) => \(value \? `\$\{formatBytes\(value\)\}\/s` : '0'\)/);
  assert.doesNotMatch(ui, /placeholder="Search your library…"/);
  assert.doesNotMatch(ui, /FAST · PRIVATE · IN YOUR CONTROL/);
  assert.match(css, /@media \(min-width:761px\) \{[\s\S]*\.topbar \{ height:64px;[\s\S]*\.workspace > \.search-wrap \{ height:42px; margin-bottom:18px; \}/);
});

test('torrent table exposes seed peer added and tracker columns', async () => {
  const ui = await source();
  assert.match(ui, /seeds: 'Seeds'/);
  assert.match(ui, /peers: 'Peers'/);
  assert.match(ui, /added: 'Added'/);
  assert.match(ui, /tracker: 'Tracker'/);
  assert.match(ui, /torrent\.tracker_host/);
});

test('torrent table defaults to local tracker badges and supports compact swarm counts and seeding time', async () => {
  const ui = await source();
  const icons = await readFile(path.join(root, 'src/app/tracker-icons.js'), 'utf8');
  assert.doesNotMatch(ui + icons, /google\.com\/s2\/favicons|icons\.duckduckgo\.com|TRACKER_FAVICON_CATALOG/);
  assert.match(ui, /aria-label="Fetch tracker icons"/);
  assert.match(ui, /localStorage\.getItem\(trackerIconPreference\) === 'true'/);
  assert.match(ui, /if \(!fetchIcons \|\| !badge\.icon/);
  assert.match(ui, /className="tracker-favicon-small tracker-favicon-controlled"/);
  assert.match(ui, /className="tracker-favicon-small tracker-favicon-fallback"/);
  assert.match(ui, /seedingTime: 'Seeding time'/);
  assert.match(ui, /seedingTime: 'seeding_time'/);
  assert.match(ui, /swarmCount\(torrent\.num_seeds, torrent\.total_seeds, true\)/);
  assert.match(ui, /swarmCount\(torrent\.num_peers, torrent\.total_peers, true\)/);
});

test('torrent table shows sortable queue positions beside queue actions', async () => {
  const ui = await source();
  assert.match(ui, /queue: 'queue'/);
  assert.match(ui, /queueRank\(torrent\) === Number\.MAX_SAFE_INTEGER/);
  assert.match(ui, /queueRank\(torrent\) \+ 1/);
});

test('queue position participates in column visibility controls', async () => {
  const [ui, css] = await Promise.all([source(), readFile(path.join(root, 'src/styles.css'), 'utf8')]);
  assert.match(ui, /queue: false/);
  assert.match(ui, /queue: 'Queue'/);
  assert.match(css, /hide-queue th:nth-child\(15\)/);
});

test('torrent table shows tracker status with host details', async () => {
  const [ui, css, server] = await Promise.all([source(), readFile(path.join(root, 'src/styles.css'), 'utf8'), readFile(path.join(root, 'server/index.mjs'), 'utf8')]);
  assert.match(ui, /tracker_status/);
  assert.match(ui, /className=\{`tracker-status/);
  assert.match(ui, /className="tracker-host"/);
  assert.match(css, /\.tracker-status/);
  assert.match(server, /tracker_status/);
});

test('torrent table keeps filtering controls out of the main view', async () => {
  const [ui, css] = await Promise.all([source(), readFile(path.join(root, 'src/styles.css'), 'utf8')]);
  assert.doesNotMatch(ui, /smartFilter/);
  assert.doesNotMatch(ui, /Smart torrent filter/);
  assert.doesNotMatch(css, /\.smart-filter/);
});

test('mobile torrent actions use a bottom-sheet layout', async () => {
  const css = await readFile(path.join(root, 'src/styles.css'), 'utf8');
  assert.match(css, /@media \(max-width:760px\)\{\.context-menu\{top:auto!important/);
  assert.match(css, /bottom:calc\(12px \+ env\(safe-area-inset-bottom\)\)/);
  assert.match(css, /mobile-sheet-in/);
  assert.match(css, /\.context-menu button\{padding:10px 11px/);
});

test('torrent actions expose tracker reannounce', async () => {
  const [ui, server] = await Promise.all([source(), readFile(path.join(root, 'server/index.mjs'), 'utf8')]);
  assert.match(ui, /reannounce: 'core\.force_reannounce'/);
  assert.match(ui, />\s*Reannounce\s*<\/button>/);
  assert.match(server, /core\.force_reannounce/);
});

test('dashboard exposes the dream-loop telemetry hierarchy', async () => {
  const [ui, polish] = await Promise.all([
    source(),
    readFile(path.join(root, 'src/dashboard-polish.css'), 'utf8'),
  ]);
  assert.match(ui, /className="topbar-heading">\s*<h1>/);
  assert.match(ui, /aria-label="Torrent filters"/);
  assert.match(ui, /className="deck-filter-summary"/);
  assert.match(ui, /aria-label="Session status"/);
  assert.match(ui, /className="status-free-space"/);
  assert.match(ui, /Available free space on the Deluge server/);
  assert.match(ui, /formatBytes\(stats\.free_space\)/);
  assert.match(ui, /className="status-free-space"[\s\S]*Live sync/);
  assert.match(ui, /Current payload/);
  assert.match(ui, /telemetryHistory/);
  assert.match(ui, /setTelemetryHistory\(current => \(\{[\s\S]*library: appendSample\(current\.library, next\.length\)/);
  assert.match(ui, /countTorrentStates/);
  assert.match(ui, /counts=\{torrentCounts\}/);
  assert.match(ui, /<polyline points=\{points\}/);
  assert.match(polish, /\.stats-grid \.stat-card>\.stat-spark \{ display:block!important/);
  assert.match(polish, /\.deck-status-rail/);
  assert.match(polish, /\.deck-status-rail \.status-free-space/);
  assert.match(polish, /\.external-ip \{ display:none; \}/);
});

test('top bar overlays stay dismissible and inside the viewport', async () => {
  const [ui, css] = await Promise.all([source(), readFile(path.join(root, 'src/styles.css'), 'utf8')]);
  assert.match(ui, /document\.addEventListener\('keydown', dismiss, true\)/);
  assert.match(ui, /open \? 'Close global session controls' : 'Open global session controls'/);
  assert.match(ui, /function useDialogDismiss/);
  assert.match(ui, /useDialogDismiss\(onClose, modalRef(?:, Boolean\(busy\))?\)/);
  assert.match(ui, /function ensureViewportOverlayHost/);
  assert.match(ui, /function useViewportOverlayHost\(\)/);
  assert.match(ui, /document\.getElementById\('deluge-deck-viewport-overlay'\)/);
  assert.match(ui, /document\.body\.appendChild\(overlay\)/);
  assert.match(ui, /createPortal\([\s\S]*ConnectionManagerModal/);
  assert.match(css, /\.global-popover\{position:fixed!important;top:84px!important;right:24px!important;[^}]*transform:none!important;[^}]*max-height:calc\(100dvh - 96px\)[^}]*overflow:auto!important/);
  assert.match(css, /\.global-popover\.portal-popover \{[\s\S]*position:fixed!important;[\s\S]*top:84px!important;[\s\S]*right:24px!important/);
  assert.match(css, /#deluge-deck-viewport-overlay \{[\s\S]*position:fixed!important;[\s\S]*inset:0!important/);
  assert.match(css, /\.global-trigger\[aria-expanded="true"\]:before\{content:"×"/);
});

test('every Deck overlay supports Escape and outside-pointer dismissal', async () => {
  const [ui, bridge] = await Promise.all([source(), readFile(path.join(root, 'plugin/deluge_deck/data/deluge-deck-plugin.js'), 'utf8')]);
  assert.match(ui, /function useDialogDismiss[\s\S]*event\.type === 'pointerdown'[\s\S]*event\.key === 'Escape'/);
  for (const name of ['ConnectionManagerModal', 'DetailDrawer', 'RemoveModal', 'MoveStorageModal', 'RenameTorrentModal']) {
    const start = ui.indexOf(`function ${name}`);
    const end = ui.indexOf('\nfunction ', start + 1);
    assert.match(ui.slice(start, end < 0 ? undefined : end), /useDialogDismiss\(onClose, (modalRef|drawerRef|dialogRef)(?:, Boolean\(busy\)|, saving|, false, !inline)?\)/, `${name} should use shared dismissal`);
  }
  assert.match(ui, /function PreferencesModal[\s\S]*useDialogDismiss\(\(\) => requestExit\('close'\), dialogRef, saving\)/);
  assert.match(ui, /function DiscardPreferences[\s\S]*useDialogDismiss\(onKeep, ref\)/);
  assert.match(ui, /function AddTorrentModal[\s\S]*useDialogDismiss\(error \? \(\) => setError\(''\) : onClose, modalRef, busy\)/);
  assert.match(ui, /function ThemeGallery[\s\S]*useDialogDismiss\(onClose, dialogRef\)/);
  assert.match(ui, /function ColumnChooser[\s\S]*useDialogDismiss\(onClose, dialogRef\)/);
  assert.match(ui, /closest\('\.context-menu, \.row-menu'\)/);
  const sidebar = ui.slice(ui.indexOf('function Sidebar'), ui.indexOf('const signalPopover'));
  const topbar = ui.slice(ui.indexOf('function Topbar'), ui.indexOf('function Progress'));
  assert.doesNotMatch(sidebar, /document\.addEventListener\('pointerdown'/);
  assert.doesNotMatch(sidebar, /sidebar-top/);
  assert.doesNotMatch(topbar, /navigation-toggle/);
  assert.match(ui, /className="icon-button sidebar-toggle"[\s\S]*onClick=\{\(\) => setCollapsed\(\(value\) => !value\)\}/);
  assert.match(bridge, /document\.addEventListener\('pointerdown', closeNativePreferences, true\)/);
});

test('hosted bridge leaves Deck viewport overlays out of legacy window detection', async () => {
  const bridge = await readFile(path.join(root, 'plugin/deluge_deck/data/deluge-deck-plugin.js'), 'utf8');
  assert.match(bridge, /if \(node\.closest\?\.\(`#\$\{window\.__DELUGE_DECK_ROOT_ID__\},#\$\{window\.__DELUGE_DECK_OVERLAY_ROOT_ID__\}`\)\) return;/);
  assert.match(bridge, /!candidate\.closest\?\.\(`#\$\{window\.__DELUGE_DECK_OVERLAY_ROOT_ID__\}`\)/);
});
