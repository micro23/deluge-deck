import { pluginMode, hostedUrl } from './api.js';

let manifestPromise;
let currentManifest;
let activeSheet;
const manifestUrl = () => window.__DELUGE_DECK_THEME_MANIFEST_URL__ || (pluginMode() ? hostedUrl('deluge-deck-resources/manifest.json') : new URL('/deck-themes.json', location.href).href);
const read = async (url, cache = 'default') => {
  const response = await fetch(url, { credentials: 'same-origin', cache, signal: AbortSignal.timeout(15000) });
  if (!response.ok) throw Object.assign(new Error('Theme resources could not be loaded. Please try again.'), { status: response.status });
  return response.json();
};
function validateRows(rows) {
  if (!Array.isArray(rows) || rows.some(row => !Array.isArray(row) || !Number.isInteger(row[0]) || typeof row[1] !== 'string')) throw new Error('Theme resources are invalid.');
  return rows;
}
function manifest() {
  return manifestPromise ||= read(manifestUrl(), 'no-cache').then(data => {
    if (data?.version !== 1 || !data.themes) throw new Error('Theme resources are incompatible. Reload the page.');
    currentManifest = {
      shared: validateRows(data.shared), paths: { ...data.themes, gallery: data.gallery },
      rows: new Map(), pending: new Map(),
    };
    return currentManifest;
  }).catch(error => { manifestPromise = undefined; throw error; });
}

async function loadPack(snapshot, key) {
  if (!Object.hasOwn(snapshot.paths, key) || typeof snapshot.paths[key] !== 'string') throw new Error('This theme is unavailable.');
  if (snapshot.rows.has(key)) return snapshot;
  if (!snapshot.pending.has(key)) {
    const url = new URL(snapshot.paths[key], manifestUrl()).href;
    const request = read(url).then(rows => {
      snapshot.rows.set(key, validateRows(rows));
      return snapshot;
    }).finally(() => snapshot.pending.delete(key));
    snapshot.pending.set(key, request);
  }
  return snapshot.pending.get(key);
}

export async function prepareTheme(key) {
  const snapshot = await manifest();
  try {
    return await loadPack(snapshot, key);
  } catch (error) {
    if (error.status !== 404 && error.status !== 410) throw error;
    // An upgrade can remove a hashed pack while this tab holds its manifest.
    // Revalidate once and share the replacement across overlapping requests.
    if (currentManifest === snapshot) {
      currentManifest = undefined;
      manifestPromise = undefined;
    }
    return loadPack(await manifest(), key);
  }
}

export function activateTheme(theme, snapshot) {
  const gallery = snapshot.rows.get('gallery');
  if (activeSheet?.theme === theme && activeSheet.snapshot === snapshot && activeSheet.gallery === gallery) return;
  // Every row in the sheet uses the cascade positions from one manifest.
  const rows = [...snapshot.shared, ...snapshot.rows.get(theme), ...(gallery || [])].sort((a, b) => a[0] - b[0]);
  applyRules(rows, theme);
  activeSheet = { theme, snapshot, gallery };
  document.querySelector('link[data-deck-fallback]')?.remove();
  document.documentElement.dataset.theme = theme;
}

function applyRules(rows, theme) {
  const assets = new URL('assets/', manifestUrl()).href;
  const css = rows.map(row => row[1]).join('').replaceAll('__DECK_ASSET__/', assets);
  let style = document.querySelector('style[data-deluge-deck="true"]');
  if (!style) { style = document.createElement('style'); style.dataset.delugeDeck = 'true'; document.head.appendChild(style); }
  style.textContent = css;
  style.dataset.theme = theme;
}

export async function activateBaseStyles() {
  document.documentElement.dataset.theme = 'forest';
  // Vite serves every source stylesheet in development. In production keep
  // the splash until the self-contained Forest sheet is ready. On a slow
  // network it can finish loading after we release the splash.
  if (import.meta.env.DEV) return;
  if (currentManifest) applyRules(currentManifest.shared, 'base');
  const fallback = document.createElement('link');
  fallback.rel = 'stylesheet';
  fallback.dataset.deckFallback = 'true';
  fallback.href = new URL('deck-base.css', manifestUrl()).href;
  await new Promise(resolve => {
    const finish = () => {
      clearTimeout(timer);
      fallback.onload = fallback.onerror = null;
      resolve();
    };
    const timer = setTimeout(finish, 3000);
    fallback.onload = fallback.onerror = finish;
    document.head.appendChild(fallback);
  });
}

export async function loadThemeGallery() {
  const gallery = await prepareTheme('gallery');
  const previous = activeSheet;
  const theme = previous?.theme || document.documentElement.dataset.theme;
  if (!theme) return;
  // The displayed theme may predate a recovered gallery manifest. Refresh
  // its pack before painting previews, unless the user switched meanwhile.
  const snapshot = previous?.snapshot === gallery ? gallery : await prepareTheme(theme);
  if (activeSheet === previous && snapshot === gallery) activateTheme(theme, snapshot);
}
