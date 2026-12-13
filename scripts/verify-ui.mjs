// Start a private demo on an ephemeral port. Each browser check gets fresh
// browser storage and no access to a configured Deluge daemon.
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { fileURLToPath } from 'node:url';
import { THEMES } from '../src/app/themes.js';

const requested = process.env.DECK_VERIFY_THEMES?.split(',');
if (requested?.some(id => !THEMES.some(([theme]) => theme === id))) throw new Error('Unknown or empty DECK_VERIFY_THEMES entry');
process.env.DELUGE_DEMO = '1';
const { server } = await import('../server/index.mjs');
const checks = process.argv.includes('--layouts') ? [
  'fit-columns', 'active-transfers', 'mobile-rates', 'toolbar-fit', 'transfer-contrast', 'virtual-scroll', 'compact-mode',
] : [
  'library-tools', 'library-sort', 'pinned-searches', 'column-drag', 'responsive-library', 'tracker-icons', 'batch-review', 'torrent-overview',
  'preference-search', 'file-browser', 'speed-history', 'torrent-controls', 'selection-clearance',
  'add-layout', 'theme-menu',
];
try {
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const origin = 'http://127.0.0.1:' + server.address().port;
  for (const name of checks) {
    console.log('Checking ' + name + ' in ' + (process.env.DECK_BROWSER || 'chromium'));
    const file = fileURLToPath(new URL('./verify-' + name + '.mjs', import.meta.url));
    const child = spawn(process.execPath, [file, '--smoke'], {
      stdio: 'inherit',
      env: { ...process.env, DECK_PREVIEW_URL: origin },
    });
    const [code, signal] = await once(child, 'exit');
    if (code !== 0) throw new Error(name + ' exited with ' + (signal || code));
  }
} finally {
  server.close();
  server.closeAllConnections();
}
