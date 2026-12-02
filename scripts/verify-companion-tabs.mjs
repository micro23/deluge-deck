// Two real browser tabs and the production companion, backed by disposable WebUI endpoints.
import assert from 'node:assert/strict';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium, firefox, webkit } from 'playwright';
import { server as companion } from '../server/index.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dist = process.env.DECK_TEST_DIST || path.join(root, 'dist');
const writes = [];
const config = Object.fromEntries(['first', 'replacement'].map(name => [name, {
  download_location: '/' + name, move_completed: false, move_completed_path: '/done',
  listen_ports: [51000, 51001], random_port: false, cache_size: 512, cache_expiry: 60, proxy: { type: 0 },
}]));
const upstream = http.createServer(async (req, res) => {
  const id = req.url.split('/')[1];
  const buffers = [];
  for await (const chunk of req) buffers.push(chunk);
  const { method, params } = JSON.parse(Buffer.concat(buffers));
  const settings = config[id];
  let result = true;
  if (method === 'auth.login') res.setHeader('set-cookie', 'session=fixture; Path=/');
  if (method === 'system.listMethods') result = [];
  if (method === 'core.get_libtorrent_version') result = '2.0.13';
  if (method === 'web.get_plugins') result = { enabled_plugins: [], available_plugins: [] };
  if (method === 'web.update_ui') result = { connected: true, stats: {}, torrents: {
    [id]: { name: id + ' library', state: 'Paused', progress: 0, total_size: 1024 },
  } };
  if (method === 'core.get_config') result = settings;
  if (method === 'core.get_config_values') result = Object.fromEntries(params[0].map(key => [key, settings[key]]));
  if (method === 'core.set_config') { writes.push({ id, changes: params[0] }); Object.assign(settings, params[0]); result = null; }
  res.setHeader('content-type', 'application/json');
  res.end(JSON.stringify({ result }));
});
const listen = async server => {
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  return `http://127.0.0.1:${server.address().port}`;
};
let browser;
try {
  process.env.DELUGE_URL = 'http//deluge.local:8112';
  const origin = await listen(companion);
  const deluge = await listen(upstream);
  const engine = { chromium, firefox, webkit }[process.env.DECK_BROWSER || 'chromium'];
  browser = await engine.launch(engine === chromium && process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {});
  const context = await browser.newContext();
  // Allow a private Vite build while all API requests still reach the companion.
  await context.route(origin + '/**', route => {
    const { pathname } = new URL(route.request().url());
    if (pathname.startsWith('/api/')) return route.continue();
    return route.fulfill({ path: path.join(dist, pathname === '/' ? 'index.html' : pathname) });
  });
  const firstTab = await context.newPage();
  const secondTab = await context.newPage();
  const login = async (page, endpoint) => {
    await page.getByLabel('Deluge Web address').fill(deluge + '/' + endpoint);
    await page.getByLabel('Web password', { exact: true }).fill('fixture');
    await page.getByRole('button', { name: 'Connect to Deluge', exact: true }).click();
    await page.getByRole('checkbox', { name: 'Select ' + endpoint + ' library' }).waitFor();
  };
  await firstTab.goto(origin);
  await firstTab.getByRole('alert').getByText(/configured Deluge Web address is invalid/).waitFor();
  assert.equal(await firstTab.getByLabel('Deluge Web address').inputValue(), '');
  await login(firstTab, 'first');
  await context.setOffline(true);
  await firstTab.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  const interruption = firstTab.getByText('Reconnecting to Deluge', { exact:true });
  await interruption.waitFor();
  const reconnectedAt = Date.now();
  await context.setOffline(false);
  await interruption.waitFor({ state:'hidden', timeout:3000 });
  console.log(`The visible library recovered ${Date.now() - reconnectedAt} ms after returning online.`);
  assert.ok(await firstTab.getByRole('checkbox', { name:'Select first library' }).isVisible());
  await secondTab.goto(origin);
  await secondTab.getByRole('checkbox', { name: 'Select first library' }).waitFor();
  await firstTab.getByRole('button', { name: 'Open Deluge Preferences' }).click();
  await firstTab.getByLabel('Download location', { exact: true }).fill('/old-tab-draft');
  // The first tab is backgrounded while the second tab signs into another endpoint.
  await firstTab.evaluate(() => {
    Object.defineProperty(document, 'hidden', { value: true, configurable: true });
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await secondTab.getByRole('button', { name: 'Open account menu' }).click();
  await secondTab.getByRole('menuitem', { name: /Log out/ }).click();
  await login(secondTab, 'replacement');
  await firstTab.getByRole('button', { name: 'Save paths', exact: true }).click();
  await firstTab.getByRole('heading', { name: 'Deluge connection changed' }).waitFor();
  assert.deepEqual(writes, []);
  await firstTab.evaluate(async () => {
    delete document.hidden;
    window.dispatchEvent(new Event('online'));
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  });
  assert.ok(await firstTab.getByRole('heading', { name:'Deluge connection changed' }).isVisible(),
    'Returning online leaves the decision to reopen a replacement library with the user');
  await firstTab.getByRole('button', { name: /Retry connection|Reopen current library/ }).click();
  await firstTab.getByRole('checkbox', { name: 'Select replacement library' }).waitFor();
  await firstTab.getByRole('button', { name: 'Open Deluge Preferences' }).click();
  await firstTab.getByLabel('Download location', { exact: true }).fill('/reviewed-replacement');
  await firstTab.getByRole('button', { name: 'Save paths', exact: true }).click();
  await firstTab.getByText('Paths saved.', { exact: true }).waitFor();
  assert.deepEqual(writes, [{ id: 'replacement', changes: { download_location: '/reviewed-replacement' } }]);
  console.log('The old tab could not submit its draft to the replacement endpoint, then reopened and saved its reviewed settings.');
} finally {
  await browser?.close();
  for (const server of [companion, upstream]) if (server.listening) {
    server.closeAllConnections();
    await new Promise(resolve => server.close(resolve));
  }
}
