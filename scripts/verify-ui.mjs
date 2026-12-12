// Start a private demo on an ephemeral port. Each browser check gets fresh
// browser storage and no access to a configured Deluge daemon.
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { fileURLToPath } from 'node:url';

process.env.DELUGE_DEMO = '1';
const { server } = await import('../server/index.mjs');
const checks = process.argv.includes('--layouts') ? [
  'fit-columns', 'active-transfers', 'toolbar-fit', 'transfer-contrast',
] : [
  'library-tools', 'library-sort', 'column-drag', 'tracker-icons', 'batch-review', 'torrent-overview',
  'preference-search', 'file-browser', 'speed-history', 'torrent-controls', 'selection-clearance',
  'add-layout', 'theme-menu',
];
try {
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const origin = 'http://127.0.0.1:' + server.address().port;
  for (const name of checks) {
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
