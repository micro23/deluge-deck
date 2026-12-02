import { copyFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { Script } from 'node:vm';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const { version } = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8'));
const installedPlugin = path.join(root, 'plugin');
const installedData = path.join(installedPlugin, 'deluge_deck', 'data');
const buildDir = path.join(installedPlugin, 'build');
mkdirSync(buildDir, { recursive: true });
const staging = mkdtempSync(path.join(buildDir, 'release-'));
process.on('exit', () => rmSync(staging, { recursive: true, force: true }));
const pluginRoot = path.join(staging, 'plugin');
const dataDir = path.join(pluginRoot, 'deluge_deck', 'data');
mkdirSync(dataDir, { recursive: true });
copyFileSync(path.join(root, 'package.json'), path.join(staging, 'package.json'));
copyFileSync(path.join(installedPlugin, 'setup.py'), path.join(pluginRoot, 'setup.py'));
cpSync(path.join(installedPlugin, 'deluge_deck'), path.dirname(dataDir), {
  recursive: true, filter: source => !['data', '__pycache__'].includes(path.basename(source)),
});
copyFileSync(path.join(installedData, 'deluge-deck-plugin.js'), path.join(dataDir, 'deluge-deck-plugin.js'));
for (const name of ['LICENSE-Inter.txt', 'LICENSE-JetBrainsMono.txt']) {
  copyFileSync(path.join(root, 'src/assets/fonts/darkhand', name), path.join(dataDir, name));
}
const builtAssets = path.join(root, 'dist', 'assets');
const builtAssetNames = readdirSync(builtAssets);
const findAsset = (suffix) => {
  const file = builtAssetNames.find((candidate) => candidate.startsWith('index-') && candidate.endsWith(suffix));
  if (!file) throw new Error(`Could not find the Vite ${suffix} asset. Run npm run build first.`);
  return path.join(builtAssets, file);
};
const cssAsset = findAsset('.css');
const jsAsset = findAsset('.js');
// Theme resources are registered as a static directory, not executable startup
// scripts. Keep artwork and fonts as individual cached files in the egg.
const resources = path.join(dataDir, 'resources');
mkdirSync(resources, { recursive: true });
copyFileSync(path.join(root, 'dist', 'deck-themes.json'), path.join(resources, 'manifest.json'));
copyFileSync(path.join(root, 'dist', 'deck-base.css'), path.join(resources, 'deck-base.css'));
cpSync(path.join(root, 'dist', 'themes'), path.join(resources, 'themes'), { recursive: true });
mkdirSync(path.join(resources, 'assets'), { recursive: true });
for (const name of builtAssetNames) {
  const source = path.join(builtAssets, name);
  if (source !== jsAsset && source !== cssAsset) copyFileSync(source, path.join(resources, 'assets', name));
}
// Deluge loads plugin resources as classic scripts. Keep Vite's minified
// bindings private so they cannot replace names provided by the native WebUI.
const hostedApp = `(() => {\n${readFileSync(jsAsset, 'utf8')}\n})();\n`;
new Script(hostedApp, { filename: 'Deluge Deck WebUI bundle' });
writeFileSync(path.join(dataDir, `deluge-deck-${version}.js`), hostedApp);
// Retain the optional CSS filename for older hosts without duplicating rules.
writeFileSync(path.join(dataDir, `deluge-deck-${version}.css`), '/* Shared styles and on-demand themes are supplied by the versioned style loader. */\n');
const css = readFileSync(cssAsset, 'utf8');
// Deluge can execute a registered resource again after Deck has mounted.
// Keep the assembled theme stylesheet; a second shared-only sheet would
// override its layout rules and visibly revert Terminal to the generic UI.
writeFileSync(
  path.join(dataDir, `deluge-deck-${version}-style.js`),
  `(() => { if (!document.documentElement.classList.contains('deluge-deck-ready')) document.documentElement.classList.add('deluge-deck-loading'); window.__DELUGE_DECK_THEME_MANIFEST_URL__ = new URL('deluge-deck-resources/manifest.json', document.baseURI).href; if (document.querySelector('style[data-deluge-deck="true"]')) return; const style = document.createElement('style'); style.dataset.delugeDeck = 'true'; style.textContent = ${JSON.stringify(css)}.replaceAll('/assets/', new URL('deluge-deck-resources/assets/', document.baseURI).href); document.head.appendChild(style); })();\n`,
);
copyFileSync(path.join(dataDir, 'deluge-deck-plugin.js'), path.join(dataDir, `deluge-deck-${version}-plugin.js`));
const python = process.env.PYTHON || (process.platform === 'win32' ? 'python' : 'python3');
const result = spawnSync(python, ['setup.py', 'bdist_egg'], { cwd: pluginRoot, stdio: 'inherit', env: { ...process.env, PYTHONDONTWRITEBYTECODE: '1' } });
if (result.error) throw result.error;
if (result.status !== 0) process.exit(result.status || 1);
const eggs = readdirSync(path.join(pluginRoot, 'dist')).filter((file) => /^DelugeDeck-.*\.egg$/.test(file));
if (eggs.length !== 1 || !eggs[0].startsWith(`DelugeDeck-${version}-`)) throw new Error(`Expected exactly one DelugeDeck-${version} egg; found: ${eggs.join(', ') || 'none'}`);
const egg = path.join(pluginRoot, 'dist', eggs[0]);
const inspect = spawnSync(python, [path.join(root, 'scripts', 'verify-plugin-archive.py'), egg, pluginRoot, version], { stdio: 'inherit' });
if (inspect.error) throw inspect.error;
if (inspect.status !== 0) process.exit(inspect.status || 1);
const checksum = createHash('sha256').update(readFileSync(egg)).digest('hex');
writeFileSync(`${egg}.sha256`, `${checksum}  ${eggs[0]}\n`);

// Promote the generated output only after Python and the archive checks succeed.
// Keep the maintained bootstrap in place, including any edits made during a build.
const changes = new Map();
for (const name of readdirSync(installedData)) {
  if (/^deluge-deck(?:-\d+\.\d+\.\d+(?:-(?:style|plugin))?|-style)?\.(?:js|css)$/.test(name))
    changes.set(path.join(installedData, name), null);
}
for (const name of readdirSync(dataDir)) {
  if (name !== 'deluge-deck-plugin.js') changes.set(path.join(installedData, name), path.join(dataDir, name));
}
changes.set(path.join(installedPlugin, 'dist'), path.join(pluginRoot, 'dist'));
const restored = [];
try {
  for (const [destination, next] of changes) {
    const backup = existsSync(destination) ? path.join(staging, 'previous-' + restored.length) : null;
    if (backup) renameSync(destination, backup);
    restored.push([destination, backup]);
    if (next) renameSync(next, destination);
  }
} catch (error) {
  for (const [destination, backup] of restored.reverse()) {
    rmSync(destination, { recursive: true, force: true });
    if (backup) renameSync(backup, destination);
  }
  throw error;
}
console.log(`\nPlugin ready: ${path.join(installedPlugin, 'dist', eggs[0])}`);
