// Browser regressions run only against this isolated Deluge fixture.
import assert from 'node:assert/strict';
import http from 'node:http';
import { mkdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium, firefox, webkit } from 'playwright';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dist = process.env.DECK_TEST_DIST || path.join(root, 'dist');
const captures = process.env.DECK_TEST_SCREENSHOTS;
if (captures) await mkdir(captures, { recursive: true });
let writes = [];
let heldUpload;
let releaseUpload;
let uploadPaths = ['/tmp/fixture.torrent'];
let addResult = [[true, 'fixture-hash']];
let freeBytes = 1024;
let linkResult = null;
let rejectLogout = false;
let interruptSessionCheck = false;
let refuseSessionAction = false;
let failHostList = false;
let daemon = 'host-id';
let holdFeed;
let releaseFeed;
let holdConnection;
let releaseConnection;
let holdHostStatus;
let releaseHostStatus;
let holdSwitchPreflight;
let releaseSwitchPreflight;
let holdAddedStatus;
let releaseAddedStatus;
let addedEntry;
let blockPreviousHost = false;
let rejectedTransport = false;
const hostActions = [];
const json = (res, value) => { res.setHeader('content-type', 'application/json'); res.end(JSON.stringify(value)); };
const proxy = { type: 3, hostname: 'proxy.test', port: 1080, username: 'fixture', password: 'fixture', force_proxy: true, proxy_tracker_connections: true };
const initialConfig = { add_paused: false, sequential_download: false, pre_allocate_storage: false, proxy, download_location: '/tmp', move_completed_path: '/old-completed', move_completed: false,
  listen_ports: [58000, 58010], random_port: false, cache_size: 512, cache_expiry: 60,
  max_download_speed: 100, max_upload_speed: 30, max_connections_global: 400 };
let config = initialConfig;
let failConfigRead = false;
let readOnlyConfigKey;
let holdSettings;
let releaseSettings;
const feed = { connected: true, torrents: { fixture: { name: 'Fixture torrent', state: 'Paused', queue: 0, total_size: 12, progress: 0 } }, stats: {} };
const otherFeed = { ...feed, torrents: { other: { ...feed.torrents.fixture, name: 'Other daemon torrent' } } };
const readFeed = async () => {
  const snapshot = daemon === 'other-id' ? otherFeed : daemon ? feed : { connected: false, torrents: {}, stats: {} };
  if (holdFeed) {
    const started = holdFeed;
    holdFeed = null;
    await new Promise(resolve => { releaseFeed = resolve; started(); });
  }
  return { ...snapshot, stats: { ...snapshot.stats, max_download: config.max_download_speed,
    max_upload: config.max_upload_speed, max_num_connections: config.max_connections_global } };
};
const server = http.createServer(async (req, res) => {
  try {
    if (req.url === '/api/session') {
      if (interruptSessionCheck) {
        res.statusCode = 503;
        return json(res, { error: 'Temporary fixture outage' });
      }
      return json(res, { authenticated: true, connected: true, mode: 'live' });
    }
    if (req.url === '/api/session/disconnect') {
      if (rejectLogout) res.statusCode = 503;
      return json(res, rejectLogout ? { error: 'Fixture session service unavailable.' } : { ok: true });
    }
    if (req.url === '/api/torrents') return json(res, await readFeed());
    if (req.url.endsWith('/upload')) {
      if (heldUpload) await new Promise(resolve => { releaseUpload = resolve; });
      return json(res, { success: true, files: uploadPaths });
    }
    if (req.method === 'POST') {
      const chunks = [];
      for await (const chunk of req) chunks.push(chunk);
      const { method, params, password } = JSON.parse(Buffer.concat(chunks));
      if (req.url === '/api/session/connect') {
        if (password === 'review-fixture') return json(res, { authenticated: true, connected: true, mode: 'live' });
        res.statusCode = 401;
        return json(res, { error: 'Deluge rejected that password.' });
      }
      if (method === 'auth.login') return json(res, { result: params[0] === 'review-fixture' });
      if (method === 'web.get_hosts' && failHostList) return json(res, { error: { code: 4, message: 'Fixture hosts unavailable.' } });
      if (method === 'core.pause_session' && refuseSessionAction) return json(res, { result: false });
      if (method === 'auth.check_session' && interruptSessionCheck) {
        res.statusCode = 503;
        return json(res, { error: 'Temporary fixture outage' });
      }
      let result = true;
      if (method === 'auth.delete_session' && rejectLogout)
        return json(res, { error: { code: 4, message: 'Fixture session service unavailable.' } });
      if (method === 'web.update_ui') result = await readFeed();
      else if (method === 'web.get_hosts') result = [
        ['host-id', '127.0.0.1', 58846, 'username'], ['other-id', 'other.test', 58846, 'username'], ['failed-id', 'failed.test', 58846, 'username'], ['offline-id', 'offline.test', 58846, 'username'],
        ...(addedEntry ? [addedEntry] : []),
      ];
      else if (method === 'web.get_host_status') {
        if (params[0] === 'host-id' && holdSwitchPreflight) {
          const started = holdSwitchPreflight;
          holdSwitchPreflight = null;
          await new Promise(resolve => { releaseSwitchPreflight = resolve; started(); });
        }
        if (params[0] === 'added-id' && holdAddedStatus) {
          const started = holdAddedStatus;
          holdAddedStatus = null;
          await new Promise(resolve => { releaseAddedStatus = resolve; started(); });
        }
        if (params[0] === 'offline-id' && holdHostStatus) {
          const started = holdHostStatus;
          holdHostStatus = null;
          await new Promise(resolve => { releaseHostStatus = resolve; started(); });
        }
        result = [params[0], daemon === params[0] ? 'Connected' : params[0] === 'offline-id' ? 'Offline' : 'Online', '2.1'];
      }
      else if (method === 'web.connected') result = Boolean(daemon) || rejectedTransport;
      else if (method === 'web.disconnect') { hostActions.push(['disconnect', daemon]); daemon = null; rejectedTransport = false; }
      else if (method === 'web.connect') {
        if (holdConnection) {
          const started = holdConnection;
          holdConnection = null;
          await new Promise(resolve => { releaseConnection = resolve; started(); });
        }
        hostActions.push(['connect', params[0]]);
        result = params[0] !== 'failed-id' && !(blockPreviousHost && params[0] === 'other-id');
        if (result) daemon = params[0];
        else { rejectedTransport = true; result = null; }
      }
      else if (method === 'web.add_host') {
        addedEntry = ['added-id', ...params.slice(0,3)];
        result = [true, 'added-id'];
      } else if (method === 'web.remove_host') {
        result = addedEntry?.[0] === params[0];
        if (result) addedEntry = undefined;
      }
      else if (method === 'core.get_libtorrent_version') {
        if (rejectedTransport) return json(res, { error: { code: 3, message: 'NotAuthorizedError: Auth level too low: 0 < 5' } });
        result = '2.0.13.0';
      }
      else if (method === 'web.get_plugins') result = { enabled_plugins: [], available_plugins: [] };
      else if (method === 'core.get_config_values') {
        if (failConfigRead) {
          failConfigRead = false;
          return json(res, { error: { code: 4, message: 'Fixture settings unavailable.' } });
        }
        if (holdSettings) {
          const started = holdSettings;
          holdSettings = null;
          await new Promise(resolve => { releaseSettings = resolve; started(); });
        }
        result = Object.fromEntries(params[0].map(key => [key, config[key]]));
      }
      else if (method === 'core.set_config') {
        config = { ...config, ...Object.fromEntries(Object.entries(params[0]).filter(([key]) => key !== readOnlyConfigKey)) };
        result = null;
      }
      else if (method === 'core.get_free_space') result = freeBytes;
      else if (method === 'web.add_torrents') result = addResult;
      else if (['core.add_torrent_magnet', 'core.add_torrent_url'].includes(method)) result = linkResult;
      if (['core.set_config', 'web.add_torrents', 'web.add_host'].includes(method)) writes.push({ method, params });
      return json(res, { result });
    }
    const themePath = req.url.replace(/^\/deluge\/deluge-deck-resources\//, '/').replace('/manifest.json', '/deck-themes.json');
    const assetPath = /^(?:\/assets\/|\/themes\/|\/deck-themes\.json$)/.test(themePath) ? themePath.slice(1) : 'index.html';
    let content = await readFile(path.join(dist, assetPath));
    if (req.url === '/deluge/') content = content.toString().replace('<head>', '<head><script>window.__DELUGE_DECK_PLUGIN__=true;</script>');
    res.setHeader('content-type', assetPath.endsWith('.js') ? 'text/javascript' : assetPath.endsWith('.css') ? 'text/css' : 'text/html');
    res.end(content);
  } catch { res.writeHead(500); res.end(); }
});
async function verifyOptionalHistoryPolling(browser, url, hosted) {
  const page = await browser.newPage();
  try {
    await page.clock.install();
    await page.addInitScript(() => localStorage.setItem('deck-theme', 'forest'));
    const measuredFeed = { ...feed, stats: { download_rate: 4096, upload_rate: 128 } };
    let interrupted = false;
    const sendFeed = route => interrupted
      ? route.fulfill({ status:503, json:{ error:'Chart fixture temporarily offline' } })
      : route.fulfill({ json: hosted ? { result: measuredFeed } : measuredFeed });
    if (!hosted) await page.route('**/api/torrents', sendFeed);
    let historyCalls = 0;
    let installed = false;
    await page.route(hosted ? '**/deluge/json' : '**/api/rpc', async route => {
      const method = route.request().postDataJSON().method;
      if (hosted && method === 'web.update_ui') return sendFeed(route);
      if (method !== 'delugedeck.get_speed_history') return route.continue();
      historyCalls++;
      if (installed) return route.fulfill({ json: { result: { now: Date.now(), interval: 2000, samples: [] } } });
      return route.fulfill(hosted ? { json: { error: { code: 2, message: 'Unknown method' } } }
        : { status: 500, json: { error: 'Unknown method' } });
    });
    const missing = page.waitForResponse(response => response.request().method() === 'POST' &&
      response.request().postDataJSON()?.method === 'delugedeck.get_speed_history');
    await page.goto(url);
    await page.locator('tr[data-virtual-index]').first().waitFor();
    for (let i = 0; i < 3; i++) {
      const update = page.waitForResponse(response => hosted
        ? response.request().method() === 'POST' && response.request().postDataJSON()?.method === 'web.update_ui'
        : response.url().endsWith('/api/torrents'));
      await page.clock.fastForward(6000);
      await (await update).finished();
      await page.evaluate(() => new Promise(requestAnimationFrame));
    }
    await page.keyboard.press('d');
    await (await missing).finished();
    await page.getByText(/Browser history · recorded in this tab/).waitFor();
    const line = page.locator('.dh-plot path[stroke="#3ecf8e"]');
    assert.ok(((await line.getAttribute('d')).match(/[ML]/g) || []).length >= 3,
      'the chart includes samples collected in another theme');
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(resolve)));
    await page.clock.fastForward(65000);
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(resolve)));
    assert.equal(historyCalls, 1, 'an unavailable optional recorder is not requested every five seconds');
    installed = true;
    await page.clock.fastForward(300000);
    await page.getByText(/Daemon history · recorded while your browser is closed/).waitFor();
    assert.equal(historyCalls, 2, 'the recorder is discovered automatically after enabling the plugin');
    installed = false;
    await page.clock.fastForward(6000);
    await page.getByText(/Browser history · recorded in this tab/).waitFor();
    assert.ok((await line.getAttribute('d')).length > 0, 'disabling the recorder returns to live browser samples');
    const beforeGap = ((await line.getAttribute('d')).match(/M/g) || []).length;
    const wake = () => page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
    interrupted = true;
    await wake();
    await page.getByText(/Reconnecting to Deluge/).waitFor();
    interrupted = false;
    await page.clock.fastForward(2000);
    await wake();
    await page.waitForFunction(previous => {
      const path = document.querySelector('.dh-plot path[stroke="#3ecf8e"]').getAttribute('d');
      return (path.match(/M/g) || []).length > previous;
    }, beforeGap);
    await page.locator('.dh-chart summary').click();
    await page.getByRole('spinbutton', { name:'Minutes (up to 90 days)' }).fill('1');
    await page.locator('.dh-chart').getByRole('button', { name:'Apply' }).click();
    assert.equal(new Set(await page.locator('.dh-axis span').allTextContents()).size, 3, 'one-minute ticks include seconds');
  } finally { await page.close(); }
}
async function verifyRollbackHistory(browser, url) {
  const page = await browser.newPage({ viewport:{ width:1440, height:900 } });
  const originalStats = [feed.stats, otherFeed.stats];
  try {
    daemon = 'host-id';
    blockPreviousHost = false;
    rejectedTransport = false;
    feed.stats = { download_rate:8192, upload_rate:0 };
    otherFeed.stats = { download_rate:4096, upload_rate:0 };
    await page.addInitScript(() => localStorage.setItem('deck-theme', 'darkhand'));
    await page.goto(url);
    const chart = peak => page.getByRole('img', { name:new RegExp('Highest plotted download ' + peak) });
    const manager = page.getByRole('dialog', { name:'Connection manager' });
    const open = async () => {
      await page.getByRole('button', { name:'Open global session controls' }).click();
      await page.getByRole('button', { name:/Connection manager/ }).click();
    };
    await chart('8.0 KB/s').waitFor();
    await open();
    await manager.getByRole('button', { name:/^other\.test.*Online/ }).click();
    await chart('4.0 KB/s').waitFor();
    assert.equal(await chart('8.0 KB/s').count(), 0, 'A successful switch clears the previous daemon’s peak');
    await open();
    await manager.getByRole('button', { name:/^other\.test.*Connected/ }).waitFor();
    otherFeed.stats = { download_rate:512, upload_rate:0 };
    await manager.getByRole('button', { name:/^failed\.test.*Online/ }).click();
    await manager.getByText(/could not connect.*Connected to username@other\.test/).waitFor();
    await manager.getByRole('button', { name:'Close connection manager' }).click();
    await page.locator('.dh-chart-legend').getByText('512 B/s', { exact:true }).waitFor();
    await chart('4.0 KB/s').waitFor();
    const line = await page.locator('.dh-plot path[stroke="#3ecf8e"]').getAttribute('d');
    assert.ok((line.match(/M/g) || []).length >= 2, 'The restored history marks the switch interruption');
  } finally {
    [feed.stats, otherFeed.stats] = originalStats;
    await page.close();
  }
}
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
let browser;
try {
  const engineName = process.env.DECK_BROWSER || 'chromium';
  const engine = { chromium, firefox, webkit }[engineName];
  assert.ok(engine, `Unknown browser: ${engineName}`);
  browser = await engine.launch(engine === chromium && process.env.CHROME_PATH
    ? { executablePath: process.env.CHROME_PATH } : {});
  for (const pathname of ['/', '/deluge/']) {
    writes = [];
    daemon = 'host-id';
    blockPreviousHost = false;
    rejectedTransport = false;
    uploadPaths = ['/tmp/fixture.torrent'];
    addResult = [[true, 'fixture-hash']];
    freeBytes = 1024;
    config = initialConfig;
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    const capture = async label => {
      if (captures) await page.screenshot({ animations: 'disabled', path: path.join(captures, (pathname === '/' ? 'companion-' : 'hosted-') + label + '.png') });
    };
    const keyboardViewport = async (panel, visibleHeight) => {
      await page.evaluate(height => {
        const viewport = window.visualViewport;
        if (height) {
          Object.defineProperty(viewport, 'height', { configurable: true, value: height });
          Object.defineProperty(viewport, 'offsetTop', { configurable: true, value: 12 });
        } else {
          delete viewport.height;
          delete viewport.offsetTop;
        }
        viewport.dispatchEvent(new Event('resize'));
      }, visibleHeight);
      if (visibleHeight) assert.ok(await panel.evaluate((node, height) => {
        const rect = node.getBoundingClientRect();
        return rect.height > 0 && rect.top >= 12 && rect.bottom <= height + 13;
      }, visibleHeight), 'The complete panel fits above the keyboard');
    };
    page.setDefaultTimeout(8000);
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    interruptSessionCheck = true;
    await page.goto(`http://127.0.0.1:${server.address().port}${pathname}`);
    await page.getByRole('heading', { name: 'Session check interrupted' }).waitFor();
    await capture('session-recovery-desktop');
    assert.equal(await page.getByLabel('Web password', { exact: true }).count(), 0);
    interruptSessionCheck = false;
    await page.getByRole('button', { name: 'Retry connection', exact: true }).click();
    await page.getByRole('checkbox', { name: 'Select Fixture torrent', exact: true }).waitFor();

    const preferences = page.getByRole('button', { name: 'Open Deluge Preferences', exact: true });
    const closePreferences = page.getByRole('button', { name: 'Close preferences', exact: true });
    const isFocused = locator => locator.evaluate(element => document.activeElement === element);
    failConfigRead = true;
    await preferences.click();
    assert.ok(await isFocused(closePreferences), 'Preferences receives focus on open');
    await page.keyboard.press('Shift+Tab');
    assert.ok(await isFocused(page.getByRole('dialog', { name: 'Deluge Preferences', exact: true }).getByRole('button', { name: 'Done', exact: true })));
    await page.keyboard.press('Tab');
    assert.ok(await isFocused(closePreferences), 'Tab wraps to the first control');
    await page.getByText('Fixture settings unavailable.', { exact: true }).waitFor();
    assert.ok(await page.getByRole('button', { name: 'Save paths', exact: true }).isDisabled());
    await page.getByRole('button', { name: 'Retry settings', exact: true }).click();
    await page.waitForFunction(() => document.querySelector('[aria-label="Proxy host"]')?.value === 'proxy.test');
    const currentProxy = { ...proxy, port: 9090, password: 'rotated-fixture', force_proxy: false };
    config = { ...config, proxy: currentProxy, move_completed_path: '/other-client', cache_expiry: 180 };
    await page.getByLabel('Download location', { exact: true }).fill('/new-downloads');
    await page.getByLabel('Proxy host', { exact: true }).fill('changed.test');
    assert.equal(await page.getByLabel('Proxy type', { exact: true }).inputValue(), 'SOCKS5_AUTH');
    const settingsStarted = new Promise(resolve => { holdSettings = resolve; });
    await page.getByRole('button', { name: 'Save proxy', exact: true }).click();
    await settingsStarted;
    assert.ok(await closePreferences.isDisabled());
    await page.keyboard.press('Escape');
    assert.ok(await closePreferences.isVisible());
    releaseSettings();
    await page.getByText('Proxy settings saved.', { exact: true }).waitFor();
    assert.deepEqual(writes.at(-1).params[0].proxy, { ...currentProxy, hostname: 'changed.test' });
    assert.equal(await page.getByLabel('Proxy port', { exact: true }).inputValue(), '9090');
    assert.equal(await page.getByLabel('Download location', { exact: true }).inputValue(), '/new-downloads');
    await page.getByRole('button', { name: 'Save paths', exact: true }).click();
    await page.getByText('Paths saved.', { exact: true }).waitFor();
    assert.deepEqual(writes.at(-1).params[0], { download_location: '/new-downloads' });
    assert.equal(await page.getByLabel('Completed download location', { exact: true }).inputValue(), '/other-client');
    await page.setViewportSize({ width: 320, height: 568 });
    const proxyPassword = page.getByLabel('Proxy password', { exact: true });
    const proxyUsername = page.getByLabel('Proxy username', { exact: true });
    const saveProxy = page.getByRole('button', { name: 'Save proxy', exact: true });
    assert.equal(await proxyPassword.inputValue(), '', 'existing credentials stay out of the password input');
    await proxyPassword.focus();
    await keyboardViewport(page.getByRole('dialog', { name:'Deluge Preferences' }), 290);
    await page.waitForFunction(() => {
      const field = document.activeElement;
      if (field?.getAttribute('aria-label') !== 'Proxy password') return false;
      const rect = field.getBoundingClientRect();
      const bounds = field.closest('.preferences-content').getBoundingClientRect();
      return rect.top >= Math.max(bounds.top, visualViewport.offsetTop) - 1
        && rect.bottom <= Math.min(bounds.bottom, visualViewport.offsetTop + visualViewport.height) + 1
        && field === document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2);
    });
    const saveFooter = page.locator('.preferences-footer button').last();
    assert.ok(await saveFooter.evaluate(button => {
      const rect = button.getBoundingClientRect();
      return button.contains(document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2));
    }), 'Preferences actions remain reachable with the on-screen keyboard open');
    await capture('preferences-keyboard');
    await keyboardViewport(page.getByRole('dialog', { name:'Deluge Preferences' }), 0);
    assert.ok(await proxyPassword.evaluate(input => {
      const { left, right } = input.getBoundingClientRect();
      return left >= 0 && right <= innerWidth + 1;
    }), 'authenticated proxy controls fit on a small phone');
    await proxyUsername.fill('new-user');
    await proxyPassword.fill('new-fixture-password');
    await saveProxy.click();
    await page.getByText('Proxy settings saved.', { exact: true }).waitFor();
    assert.equal(config.proxy.username, 'new-user');
    assert.equal(config.proxy.password, 'new-fixture-password');
    assert.equal(await proxyPassword.inputValue(), '');
    await page.getByLabel('Clear saved proxy password').check();
    await saveProxy.click();
    await page.getByText('Proxy settings saved.', { exact: true }).waitFor();
    assert.equal(config.proxy.password, '');
    assert.equal(await page.getByLabel('Clear saved proxy password').count(), 0);
    config = { ...config, proxy: { ...config.proxy, hostname: 'other-client.test' } };
    await proxyPassword.fill('for-original-host');
    const beforeCredentials = writes.length;
    await saveProxy.click();
    await page.getByText(/The proxy connection changed in Deluge/).waitFor();
    assert.equal(writes.length, beforeCredentials, 'credentials for the original endpoint stay local');
    const downloadDraft = page.getByLabel('Download location', { exact:true });
    await downloadDraft.fill('/unrelated-pending-path');
    await page.getByRole('button', { name:'Reload proxy settings' }).click();
    await page.getByText('Current proxy settings loaded.').waitFor();
    assert.equal(await page.getByLabel('Proxy host', { exact:true }).inputValue(), 'other-client.test');
    assert.equal(await proxyPassword.inputValue(), '');
    assert.equal(await downloadDraft.inputValue(), '/unrelated-pending-path');
    assert.equal(writes.length, beforeCredentials);
    await downloadDraft.fill('/new-downloads');
    await proxyPassword.fill('new-unsaved-credential');
    await page.setViewportSize({ width: 1440, height: 900 });
    const listen = page.getByLabel('Listen port', { exact: true });
    assert.equal(await listen.inputValue(), '58000-58010');
    await page.getByLabel('Randomize port on startup', { exact: true }).check();
    await page.getByRole('button', { name: 'Save network', exact: true }).click();
    await page.getByText('Network settings saved.', { exact: true }).waitFor();
    assert.deepEqual(writes.at(-1).params[0], { random_port: true });
    await listen.fill('59000-58000');
    const beforeInvalid = writes.length;
    await page.getByRole('button', { name: 'Save network', exact: true }).click();
    await page.getByText(/Enter a port from 1 to 65535, or a range/).waitFor();
    assert.equal(writes.length, beforeInvalid);
    await listen.fill('59000-59005');
    await page.getByRole('button', { name: 'Save network', exact: true }).click();
    await page.getByText('Network settings saved.', { exact: true }).waitFor();
    assert.deepEqual(writes.at(-1).params[0], { listen_ports: [59000, 59005] });
    const cacheSize = page.getByLabel('Cache size in 16 KiB blocks', { exact: true });
    await cacheSize.fill('');
    await page.getByRole('button', { name: 'Save cache', exact: true }).click();
    await page.getByText('Enter whole numbers of -1 or greater for the disk cache.', { exact: true }).waitFor();
    await cacheSize.fill('1024');
    await page.getByRole('button', { name: 'Save cache', exact: true }).click();
    await page.getByText('Cache settings saved.', { exact: true }).waitFor();
    assert.deepEqual(writes.at(-1).params[0], { cache_size: 1024 });
    assert.equal(await page.getByLabel('Cache expiry in seconds', { exact: true }).inputValue(), '180');
    await closePreferences.click();
    const discard = page.getByRole('alertdialog', { name:'Discard unsaved changes?' });
    assert.ok(await isFocused(discard.getByRole('button', { name:'Keep editing' })));
    await page.keyboard.press('Escape');
    assert.equal(await proxyPassword.inputValue(), 'new-unsaved-credential');
    await closePreferences.click();
    await discard.getByRole('button', { name:'Discard changes' }).click();
    assert.ok(await isFocused(preferences), 'Closing Preferences restores the opener');

    await preferences.click();
    const jump = page.getByLabel('Jump to setting');
    await page.waitForFunction(() => !document.querySelector('[aria-label="Download location"]')?.disabled
      && document.querySelector('[aria-label="Download location"]')?.value === '/new-downloads');
    await jump.selectOption('paths');
    assert.ok(await isFocused(page.getByRole('region', { name: 'Download locations', exact: true })));
    await page.keyboard.press('Tab');
    assert.ok(await isFocused(page.getByLabel('Download location', { exact: true })));
    await page.getByLabel('Download location', { exact: true }).fill('/batch-downloads');
    await jump.selectOption('cache');
    await cacheSize.fill('');
    const saveAndClose = page.getByRole('button', { name: 'Save and close' });
    await saveAndClose.click();
    await page.getByText('Enter whole numbers of -1 or greater for the disk cache.', { exact: true }).waitFor();
    assert.equal(config.download_location, '/batch-downloads');
    await page.waitForFunction(() => document.activeElement.name === 'cacheSize'
      && document.activeElement.getAttribute('aria-invalid') === 'true');
    assert.equal(await cacheSize.getAttribute('aria-describedby'), 'preference-feedback-cache');
    await page.getByText('Unsaved changes in Disk cache.', { exact: true }).waitFor();
    const writesBeforeRetry = writes.length;
    await cacheSize.fill('2048');
    await saveAndClose.click();
    await closePreferences.waitFor({ state: 'hidden' });
    assert.deepEqual(writes.slice(writesBeforeRetry).map(call => call.params[0]), [{ cache_size: 2048 }]);
    assert.ok(await isFocused(preferences));

    await preferences.click();
    await page.getByLabel('Download location', { exact: true }).fill('/partial-downloads');
    const completedFolder = page.getByLabel('Completed download location', { exact: true });
    await completedFolder.fill('/partial-complete');
    readOnlyConfigKey = 'move_completed_path';
    await page.getByRole('button', { name: 'Save paths', exact: true }).click();
    await page.getByText(/Deluge did not confirm the completed download location/).waitFor();
    assert.equal(config.download_location, '/partial-downloads');
    assert.equal(await completedFolder.inputValue(), '/partial-complete');
    await page.waitForFunction(() => document.activeElement.name === 'completedPath');
    config = { ...config, download_location: '/changed-by-another-client' };
    readOnlyConfigKey = null;
    await page.getByRole('button', { name: 'Save paths', exact: true }).click();
    await page.getByText('Paths saved.', { exact: true }).waitFor();
    assert.deepEqual(writes.at(-1).params[0], { move_completed_path:'/partial-complete' });
    assert.equal(await page.getByLabel('Download location', { exact: true }).inputValue(), '/changed-by-another-client');
    await cacheSize.fill('3072');
    await completedFolder.fill('/read-only-complete');
    readOnlyConfigKey = 'move_completed_path';
    await saveAndClose.click();
    await page.getByRole('button', { name:'Discard unsaved edits to Download locations' }).click();
    assert.ok(await isFocused(page.getByRole('region', { name:'Download locations', exact:true })));
    assert.equal(await completedFolder.inputValue(), '/partial-complete');
    assert.equal(await cacheSize.inputValue(), '3072');
    const writesBeforeDiscardedRetry = writes.length;
    await saveAndClose.click();
    await closePreferences.waitFor({ state:'hidden' });
    assert.deepEqual(writes.slice(writesBeforeDiscardedRetry).map(call => call.params[0]), [{ cache_size:3072 }]);
    readOnlyConfigKey = null;

    const details = page.getByRole('table', { name: 'Torrents' }).getByRole('row')
      .getByRole('button', { name: 'Open details for Fixture torrent', exact: true });
    await details.press('Enter');
    assert.ok(await isFocused(page.getByRole('button', { name: 'Close details', exact: true })));
    await page.keyboard.press('Escape');
    assert.ok(await isFocused(details));

    const actions = page.getByRole('button', { name: 'Actions for Fixture torrent', exact: true });
    await actions.press('Enter');
    assert.ok(await isFocused(page.getByRole('button', { name: 'View details', exact: true })));
    await page.keyboard.press('Escape');
    assert.ok(await isFocused(actions));

    const globalControls = page.getByRole('button', { name: 'Open global session controls', exact: true });
    await globalControls.press('Enter');
    assert.ok(await isFocused(page.getByRole('dialog', { name: 'Global session controls', exact: true })));
    await page.keyboard.press('Tab');
    const limitFields = page.getByRole('dialog', { name: 'Global session controls', exact: true }).getByRole('spinbutton');
    assert.ok(await isFocused(limitFields.first()));
    const saveLimits = page.getByRole('button', { name: 'Save limits', exact: true });
    await limitFields.first().fill('250.25');
    config = { ...config, max_upload_speed: 80, max_connections_global: 500 };
    await page.waitForFunction(() => document.querySelectorAll('.limit-form input')[1].value === '80');
    assert.equal(await limitFields.first().inputValue(), '250.25');
    await saveLimits.click();
    await page.getByText('Global limits saved.', { exact: true }).waitFor();
    assert.deepEqual(writes.at(-1).params[0], { max_download_speed: 250.25 });
    await limitFields.nth(0).fill('375');
    await limitFields.nth(1).fill('150');
    readOnlyConfigKey = 'max_upload_speed';
    await saveLimits.click();
    await page.getByRole('dialog', { name:'Global session controls' }).getByRole('alert').waitFor();
    assert.equal(config.max_download_speed, 375);
    assert.equal(config.max_upload_speed, 80);
    config = { ...config, max_download_speed: 410 };
    readOnlyConfigKey = null;
    await saveLimits.click();
    await page.getByText('Global limits saved.', { exact: true }).waitFor();
    assert.deepEqual(writes.at(-1).params[0], { max_upload_speed:150 });
    assert.equal(config.max_download_speed, 410);
    await limitFields.first().fill('');
    await saveLimits.click();
    await page.getByText(/Use -1 for unlimited or enter a nonnegative value/).waitFor();
    assert.equal(config.max_download_speed, 410);
    await capture('limit-validation-desktop');
    await page.keyboard.press('Escape');
    assert.ok(await isFocused(globalControls));
    await page.setViewportSize({ width: 390, height: 448 });
    await globalControls.click();
    const sessionPanel = page.getByRole('dialog', { name: 'Global session controls', exact: true });
    await keyboardViewport(sessionPanel, 250);
    await sessionPanel.getByRole('button', { name: 'Close session panel' }).focus();
    await capture('global-controls-keyboard');
    await keyboardViewport(sessionPanel, 0);
    refuseSessionAction = true;
    await sessionPanel.getByRole('button', { name: 'Pause all' }).click();
    await sessionPanel.getByRole('alert').getByText('Deluge declined the session action.').waitFor();
    refuseSessionAction = false;
    await sessionPanel.getByRole('button', { name: 'Resume all' }).click();
    await sessionPanel.getByRole('status').getByText('Entire session resumed.').waitFor();
    await sessionPanel.locator('.manager-links button').focus();
    await page.keyboard.press('Tab');
    await sessionPanel.waitFor({ state: 'hidden' });
    await page.setViewportSize({ width: 1440, height: 900 });

    const account = page.getByRole('button', { name: 'Open account menu', exact: true });
    await account.press('Enter');
    assert.ok(await isFocused(page.getByRole('menuitem', { name: /Log out/ })));
    await page.keyboard.press('Escape');
    assert.ok(await isFocused(account));

    await page.keyboard.press('Control+k');
    const commandSearch = page.getByRole('textbox', { name: 'Command search', exact: true });
    assert.ok(await isFocused(commandSearch));
    await commandSearch.fill('no matching command');
    await page.getByText('No matching torrents or commands.', { exact: true }).waitFor();
    await commandSearch.fill('focus search');
    await commandSearch.press('Enter');
    await page.waitForFunction(() => document.activeElement?.getAttribute('aria-label') === 'Search torrents');

    const pasteLink = (target, text) => target.evaluate((element, value) => {
      const event = new Event('paste', { bubbles: true, cancelable: true });
      Object.defineProperty(event, 'clipboardData', { value: { getData: () => value } });
      return element.dispatchEvent(event);
    }, text);
    const magnetLink = 'magnet:?xt=urn:btih:0123456789012345678901234567890123456789&dn=Review%20only';
    assert.equal(await pasteLink(page.getByRole('textbox', { name: 'Search torrents' }), magnetLink), true);
    assert.equal(await page.locator('.transfer-review').count(), 0);
    await page.locator('body').click({ position: { x: 1, y: 1 } });
    assert.equal(await pasteLink(page.locator('body'), magnetLink), false);
    await page.getByRole('dialog', { name: 'Review torrent' }).waitFor();
    assert.equal(await page.getByLabel('Magnet URI').inputValue(), magnetLink);
    assert.equal(await page.locator('.magnet-preview strong').textContent(), 'Review only');
    await page.getByLabel('Magnet URI').fill('https://example.test/wrong-field');
    assert.equal(await page.getByRole('button', { name: 'Add to Deluge' }).isDisabled(), true);
    await page.getByRole('button', { name: 'Torrent URL', exact: true }).click();
    await page.getByPlaceholder('https://example.com/file.torrent', { exact: true }).fill('relative.torrent');
    assert.equal(await page.getByRole('button', { name: 'Add to Deluge' }).isDisabled(), true);
    const paused = page.getByLabel('Add paused');
    await paused.focus();
    await page.keyboard.press('Space');
    assert.equal(await paused.isChecked(), true);
    await page.keyboard.press('Escape');
    assert.equal(await page.locator('.transfer-review').count(), 0);
    await page.getByRole('button', { name: 'Add torrent', exact: true }).first().click();
    await page.locator('input[type="file"]').setInputFiles({ name: 'broken.torrent', mimeType: 'application/x-bittorrent', buffer: Buffer.from('d') });
    await page.locator('.payload-error').waitFor();
    assert.match(await page.locator('.payload-error').textContent(), /invalid or truncated/);
    await page.getByRole('button', { name: 'Close add torrent', exact: true }).click();
    const v2Leaf = 'd0:d6:lengthi1e11:pieces root32:' + 'x'.repeat(32) + 'ee';
    for (const [filename, bytes, error] of [
      ['unordered.torrent', 'd4:infod9:file treed1:z' + v2Leaf + '1:a' + v2Leaf + 'e12:meta versioni2e4:name4:root12:piece lengthi16384eee', /out-of-order metadata keys/],
      ['padding.torrent', 'd4:infod6:lengthi1e4:name19:_____padding_file_0ee', /only padding files/],
      ['missing-piece.torrent', 'd4:infod6:lengthi5e4:name3:set12:piece lengthi4e6:pieces20:' + 'x'.repeat(20) + 'ee', /piece hashes do not match/],
    ]) {
      await page.getByRole('button', { name: 'Add torrent', exact: true }).first().click();
      await page.locator('input[type="file"]').setInputFiles({ name: filename, mimeType: 'application/x-bittorrent', buffer: Buffer.from(bytes) });
      await page.locator('.payload-error').getByText(error).waitFor();
      assert.ok(await page.getByRole('button', { name: 'Add to Deluge' }).isDisabled());
      await page.getByRole('button', { name: 'Close add torrent', exact: true }).click();
    }
    assert.equal(writes.some(call => call.method === 'web.add_torrents'), false);

    config = { ...config, add_paused: true, sequential_download: true, pre_allocate_storage: true };
    await page.getByRole('button', { name: 'Add torrent', exact: true }).first().click();
    await page.locator('input[type="file"]').setInputFiles({ name: 'valid.torrent', mimeType: 'application/x-bittorrent', buffer: Buffer.from('d4:infod6:lengthi12e4:name8:test.txtee') });
    await page.getByText('test.txt', { exact: true }).waitFor();
    await page.waitForFunction(() => document.querySelector('option[value="default"]')?.textContent.includes('(full)'));
    const addPaused = page.getByRole('checkbox', { name: 'Add paused', exact: true });
    assert.equal(await addPaused.isChecked(), true);
    assert.equal(await page.getByRole('checkbox', { name: 'Sequential download', exact: true }).isChecked(), true);
    await page.getByText('Add paused', { exact: true }).click();
    assert.equal(await addPaused.isChecked(), false);
    const allocation = page.getByRole('combobox', { name: 'Storage allocation mode' });
    await allocation.selectOption('sparse');
    await allocation.selectOption('default');
    heldUpload = true;
    await page.getByRole('button', { name: 'Add to Deluge', exact: true }).click();
    await page.waitForFunction(() => document.querySelector('[aria-label="Close add torrent"]')?.disabled);
    await page.keyboard.press('Escape');
    assert.equal(await page.getByRole('dialog', { name: 'Review torrent', exact: true }).isVisible(), true);
    await page.mouse.click(5, 5);
    assert.equal(await page.getByRole('dialog', { name: 'Review torrent', exact: true }).isVisible(), true);
    await page.waitForFunction(() => document.querySelector('.add-modal')?.textContent.includes('Adding…'));
    while (!releaseUpload) await new Promise(resolve => setTimeout(resolve, 10));
    heldUpload = false;
    releaseUpload();
    releaseUpload = null;
    await page.getByRole('dialog', { name: 'Review torrent', exact: true }).waitFor({ state: 'hidden' });
    assert.equal(writes.filter(call => call.method === 'web.add_torrents').length, 1);
    assert.deepEqual(writes.at(-1).params[0][0].options, { add_paused: false, file_priorities: [4] });

    const openAdd = () => page.getByRole('button', { name: 'Add torrent', exact: true }).first().click();
    const submitAdd = () => page.getByRole('button', { name: 'Add to Deluge', exact: true }).click();
    const returnToReview = async () => {
      await page.getByRole('button', { name: 'Return to review', exact: true }).click();
      await page.getByRole('dialog', { name: 'Review torrent', exact: true }).waitFor();
    };
    const addError = page.getByRole('dialog', { name: 'Deluge could not add this torrent', exact: true });
    // The daemon has room for the two payloads, but not their alignment padding.
    await openAdd();
    const padded = 'd4:infod5:filesld6:lengthi3e4:pathl1:aee' +
      'd4:attr1:p6:lengthi16381e4:pathl4:.pad5:16381ee' +
      'd6:lengthi8192e4:pathl19:_____padding_file_0ee' +
      'd6:lengthi2e4:pathl1:beeeee';
    await page.locator('input[type="file"]').setInputFiles({ name: 'padded.torrent',
      mimeType: 'application/x-bittorrent', buffer: Buffer.from(padded) });
    await page.getByText('2 of 2 selected · 5 B', { exact: true }).waitFor();
    await page.getByRole('checkbox', { name: 'Download a', exact: true }).uncheck();
    await submitAdd();
    await page.getByRole('dialog', { name: 'Review torrent', exact: true }).waitFor({ state: 'hidden' });
    assert.deepEqual(writes.at(-1).params[0][0].options.file_priorities, [0, 0, 0, 4]);

    const dropLink = (target, type, value) => target.evaluate((node, [type, value]) => {
      const transfer = new DataTransfer();
      transfer.setData(type, value);
      return node.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: transfer }));
    }, [type, value]);
    const hash = '953bad769164e8482c7785a21d12166f94b9e14d';
    const v2Topic = '1220' + 'f'.repeat(64);
    const mixedMagnet = `MAGNET:?xt=urn:btmh:${v2Topic}&XT=URN%3ABTIH%3ASU5225URMTUEQLDXQWRB2EQWN6KLTYKN&dn=100%25%20complete`;
    assert.equal(await dropLink(page.locator('th.resizable-th').first(), 'text/uri-list', '# dragged link\r\n' + mixedMagnet), false);
    const magnetField = page.getByLabel('Magnet URI', { exact: true });
    assert.equal(await magnetField.inputValue(), mixedMagnet);
    await magnetField.fill(`magnet:?xt=urn:btmh:${v2Topic}`);
    await page.getByText(/Use the \.torrent file for this v2 transfer/).waitFor();
    assert.ok(await page.getByRole('button', { name: 'Add to Deluge' }).isDisabled());
    await magnetField.fill(mixedMagnet);
    assert.equal(await page.locator('.magnet-preview strong').textContent(), '100% complete');
    const sent = page.waitForRequest(request => request.method() === 'POST' && request.postDataJSON()?.method === 'core.add_torrent_magnet');
    await submitAdd();
    assert.ok((await sent).postDataJSON().params[0].startsWith(`magnet:?xt=urn:btih:${hash}&xt=urn:btmh:${v2Topic}`));
    await addError.waitFor();
    assert.match(await addError.textContent(), /did not add this torrent/);
    assert.ok(await isFocused(page.getByRole('button', { name: 'Return to review', exact: true })));
    await returnToReview();
    assert.match(await page.getByLabel('Magnet URI', { exact: true }).inputValue(), /100%25/);
    await page.getByRole('button', { name: 'Torrent URL', exact: true }).click();
    await page.getByPlaceholder('https://example.com/file.torrent', { exact: true }).fill('https://example.test/duplicate.torrent');
    await submitAdd();
    await addError.waitFor();
    assert.match(await addError.textContent(), /did not add this torrent/);
    await page.getByRole('button', { name: 'Close add error', exact: true }).click();

    feed.torrents[hash] = { ...feed.torrents.fixture, name: 'Existing transfer' };
    await page.getByRole('button', { name: 'Open details for Existing transfer', exact: true }).waitFor();
    await openAdd();
    assert.equal(await dropLink(page.locator('.add-files-panel'), 'text/plain', mixedMagnet), false);
    await page.getByText('Already in your library: Existing transfer', { exact: true }).waitFor();
    assert.ok(await page.getByRole('button', { name: 'Add to Deluge' }).isDisabled());
    await page.getByRole('button', { name: 'View existing torrent' }).click();
    const existing = page.getByRole('dialog', { name: 'Torrent details' });
    await existing.getByRole('heading', { name: 'Existing transfer' }).waitFor();
    await existing.getByRole('button', { name: 'Close details' }).click();
    delete feed.torrents[hash];

    await openAdd();
    const metadata = name => ({ name, mimeType: 'application/x-bittorrent', buffer: Buffer.from('d4:infod6:lengthi12e4:name8:test.txtee') });
    await page.locator('input[type="file"]').setInputFiles([metadata('first.torrent'), metadata('second.torrent')]);
    await page.getByText('test.txt', { exact: true }).waitFor();
    await page.getByRole('button', { name: 'Select none', exact: true }).click();
    await page.getByText('Select at least one file in first.torrent.', { exact: true }).waitFor();
    assert.equal(await page.getByRole('button', { name: 'Add to Deluge' }).isDisabled(), true);
    await page.getByRole('button', { name: 'Select all', exact: true }).click();
    freeBytes = -1;
    await submitAdd();
    await addError.waitFor();
    assert.match(await addError.textContent(), /folder exists and is accessible/);
    await page.keyboard.press('Escape');
    await page.getByRole('dialog', { name: 'Review torrent', exact: true }).waitFor();
    assert.ok(await page.getByLabel('Select first.torrent for adding', { exact: true }).isChecked());
    freeBytes = 1024;
    const writesBeforeMismatch = writes.filter(call => call.method === 'web.add_torrents').length;
    await submitAdd();
    await addError.waitFor();
    assert.match(await addError.textContent(), /did not accept those torrent files/);
    assert.equal(writes.filter(call => call.method === 'web.add_torrents').length, writesBeforeMismatch);
    await returnToReview();
    uploadPaths = ['/tmp/first.torrent', '/tmp/second.torrent'];
    addResult = [[true, 'first-id'], [true, null]];
    await submitAdd();
    const partial = page.getByRole('dialog', { name: '1 of 2 torrents added', exact: true });
    await partial.waitFor();
    assert.match(await partial.getByRole('listitem').textContent(), /second.torrent/);
    assert.match(await partial.textContent(), /Check your library before retrying/);
    await returnToReview();
    assert.equal(await page.getByLabel('Select first.torrent for adding', { exact: true }).count(), 0);
    assert.equal(await page.getByLabel('Select second.torrent for adding', { exact: true }).isChecked(), false);
    assert.ok(await page.getByRole('button', { name: 'Add to Deluge', exact: true }).isDisabled());
    await page.getByRole('button', { name: 'All', exact: true }).click();
    assert.equal(await page.getByLabel('Select second.torrent for adding', { exact: true }).isChecked(), true);
    uploadPaths = ['/tmp/second.torrent'];
    addResult = [[true, 'second-id']];
    await submitAdd();
    await page.getByRole('dialog', { name: 'Review torrent', exact: true }).waitFor({ state: 'hidden' });
    assert.equal(writes.at(-1).params[0].length, 1);
    assert.equal(writes.at(-1).params[0][0].path, '/tmp/second.torrent');

    await page.setViewportSize({ width: 390, height: 844 });
    await page.getByRole('checkbox', { name: 'Select Fixture torrent', exact: true }).waitFor();
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);

    // Review a large payload in the small layout and submit only a searched match.
    await openAdd();
    const fileNames = Array.from({ length: 154 }, (_, index) => `track-${String(index).padStart(3, '0')}.flac`);
    fileNames[7] = 'Café.flac';
    fileNames[8] = 'Cafe\u0301.flac';
    const payload = `d4:infod5:filesl${fileNames.map(name => `d6:lengthi1e4:pathl${Buffer.byteLength(name)}:${name}ee`).join('')}eee`;
    await page.locator('input[type="file"]').setInputFiles({ name: 'album.torrent',
      mimeType: 'application/x-bittorrent', buffer: Buffer.from(payload) });
    const review = page.getByRole('region', { name: 'Files to download' });
    const payloadSearch = review.getByRole('searchbox');
    await payloadSearch.waitFor();
    await payloadSearch.fill('CAFÉ');
    assert.equal(await review.getByRole('checkbox').count(), 2, 'Composed and decomposed native filenames can both be found');
    await payloadSearch.clear();
    assert.equal(await review.getByRole('checkbox').count(), 80);
    await review.getByRole('button', { name: 'Next files', exact: true }).click();
    assert.equal(await review.getByRole('checkbox').count(), 74);
    await review.getByRole('button', { name: 'Select none', exact: true }).click();
    await payloadSearch.fill('151 flac');
    await review.getByRole('button', { name: 'Select matches', exact: true }).click();
    assert.equal(await review.getByRole('checkbox', { name: 'Download track-151.flac' }).isChecked(), true);
    assert.ok(await review.evaluate(el => el.scrollWidth <= el.clientWidth + 1));
    await page.getByRole('button', { name: 'Queue 1', exact: true }).click();
    const priority = page.getByRole('combobox', { name: 'Priority for album.torrent', exact: true });
    await priority.selectOption('0');
    assert.equal(await page.getByRole('button', { name: 'Add to Deluge' }).isDisabled(), true);
    assert.equal(await page.getByRole('checkbox', { name: 'Select album.torrent for adding' }).isChecked(), false);
    await priority.selectOption('1');
    await submitAdd();
    await page.getByRole('dialog', { name: 'Review torrent', exact: true }).waitFor({ state: 'hidden' });
    assert.deepEqual(writes.at(-1).params[0][0].options.file_priorities, fileNames.map((_, index) => index === 151 ? 1 : 0));

    await page.locator('.app-shell').evaluate(shell => {
      const transfer = new DataTransfer();
      for (const [name, payload] of [['drop.torrent', 'a'], ['other.txt', 'x'], ['drop.torrent', 'b'], ['drop.torrent', 'a']])
        transfer.items.add(new File([`d4:infod6:lengthi1e4:name1:${payload}ee`], name, { lastModified: 42 }));
      shell.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: transfer }));
    });
    const mixedDrop = page.getByRole('dialog', { name: 'Review torrent', exact: true });
    await mixedDrop.getByText('Skipped 1 file without the .torrent extension. Skipped 1 identical torrent file.', { exact: true }).waitFor();
    await mixedDrop.getByRole('checkbox', { name: 'Download a', exact: true }).waitFor();
    await mixedDrop.getByRole('button', { name: 'Queue 2', exact: true }).click();
    await mixedDrop.getByRole('combobox', { name: 'Priority for drop.torrent (2)', exact: true }).selectOption('7');
    uploadPaths = ['/tmp/a.torrent', '/tmp/b.torrent'];
    addResult = [[true, 'one-id'], [false, 'Unconfirmed fixture']];
    await submitAdd();
    const sameNameError = page.getByRole('dialog', { name: '1 of 2 torrents added' });
    await sameNameError.getByText('drop.torrent (2)', { exact: true }).waitFor();
    assert.deepEqual(writes.at(-1).params[0].map(entry => entry.options.file_priorities), [[4], [7]]);
    await returnToReview();
    await mixedDrop.getByRole('checkbox', { name: 'Download b', exact: true }).waitFor();
    uploadPaths = ['/tmp/b.torrent'];
    addResult = [[true, 'two-id']];
    await submitAdd();
    await mixedDrop.waitFor({ state: 'hidden' });
    assert.deepEqual(writes.at(-1).params[0].map(entry => entry.options.file_priorities), [[7]]);

    await page.setViewportSize({ width: 320, height: 568 });
    await openAdd();
    const queued = Array.from({ length: 45 }, (_, index) => metadata(`item-${String(index).padStart(3, '0')}.torrent`));
    await page.locator('input[type="file"]').setInputFiles(queued);
    await page.getByRole('button', { name: 'Queue 45', exact: true }).click();
    const queue = page.getByRole('complementary', { name: 'Torrents to add' });
    assert.equal(await queue.getByRole('checkbox').count(), 40);
    await queue.getByRole('button', { name: 'Next torrents' }).click();
    assert.equal(await queue.getByRole('checkbox').count(), 5);
    await queue.getByRole('button', { name: 'None', exact: true }).click();
    const queueSearch = queue.getByRole('searchbox');
    await queueSearch.fill('043');
    assert.ok(await queue.evaluate(element => element.scrollWidth <= element.clientWidth + 1));
    await queue.getByRole('button', { name: 'Select matches' }).click();
    assert.ok(await queue.getByRole('checkbox', { name: 'Select item-043.torrent for adding' }).isChecked());
    await queueSearch.press('Escape');
    assert.equal(await queueSearch.inputValue(), '');
    assert.equal(await queue.getByRole('checkbox').count(), 40);
    await queueSearch.fill('no-such-torrent');
    await queue.getByText('No torrent names match your search.').waitFor();
    await submitAdd();
    await page.getByRole('dialog', { name: 'Review torrent', exact: true }).waitFor({ state: 'hidden' });
    assert.equal(writes.at(-1).params[0].length, 1);

    await page.setViewportSize({ width: 390, height: 844 });
    // A short v2 piece per payload creates an implicit alignment slot after
    // every file. Review the last payload from an off-thread, 4,000-file scan.
    const tracks = Array.from({ length: 4000 }, (_, i) => `part-${String(i).padStart(4, '0')}.bin`);
    const v2 = Buffer.from('d4:infod9:file treed' + tracks.map(name =>
      `${name.length}:${name}d0:d6:lengthi1e11:pieces root32:${'r'.repeat(32)}ee`).join('') +
      'e12:meta versioni2e4:name7:archive12:piece lengthi16384eee');
    const large = name => ({ name, mimeType: 'application/x-bittorrent', buffer: v2 });
    await page.evaluate(() => {
      const realWorker = window.Worker;
      const probe = window.inspectionProbe = { urls: [], active: 0, peak: 0, reads: 0, held: '', deny: false };
      window.Worker = class extends realWorker {
        constructor(url, options) {
          if (probe.deny) throw new DOMException('Worker blocked by browser policy', 'SecurityError');
          super(url, options);
          probe.urls.push(String(url));
          probe.peak = Math.max(probe.peak, ++probe.active);
        }
        postMessage(data, ...rest) {
          if (data instanceof File && data.name === probe.held) return;
          return super.postMessage(data, ...rest);
        }
        terminate() { probe.active--; super.terminate(); }
      };
      const read = File.prototype.arrayBuffer;
      File.prototype.arrayBuffer = function (...args) {
        if (this.name === 'archive.torrent') probe.reads++;
        return read.apply(this, args);
      };
      const Reader = window.FileReader;
      probe.localReads = [];
      probe.localAborts = 0;
      window.FileReader = class extends Reader {
        readAsArrayBuffer(file) {
          if (file.name === 'archive.torrent') probe.reads++;
          if (file.name) probe.localReads.push(file.name);
          if (file.name === 'slow-local.torrent') return;
          return super.readAsArrayBuffer(file);
        }
        abort() { probe.localAborts++; super.abort(); }
      };
    });
    await openAdd();
    await page.evaluate(() => { window.inspectionProbe.held = 'held.torrent'; });
    const input = page.locator('input[type="file"]');
    await input.setInputFiles([large('held.torrent'), large('archive.torrent')]);
    await page.getByRole('button', { name: 'Queue 2', exact: true }).click();
    await page.waitForFunction(() => window.inspectionProbe.active === 1);
    await page.getByRole('button', { name: 'Remove held.torrent', exact: true }).click();
    await page.getByRole('button', { name: 'Contents', exact: true }).click();
    await payloadSearch.waitFor();
    assert.equal(await review.getByRole('checkbox').count(), 80);
    const probe = await page.evaluate(() => window.inspectionProbe);
    assert.equal(probe.active, 0);
    assert.equal(probe.peak, 1);
    assert.equal(probe.reads, 0, 'Large metainfo is read and decoded off the main thread');
    const resourceRoot = pathname === '/' ? '/assets/' : '/deluge/deluge-deck-resources/assets/';
    assert.deepEqual(probe.urls.map(url => new URL(url, page.url()).pathname.startsWith(resourceRoot)), [true, true]);
    await review.getByRole('button', { name: 'Select none', exact: true }).click();
    await payloadSearch.fill(tracks.at(-1));
    await review.getByRole('button', { name: 'Select matches', exact: true }).click();
    await submitAdd();
    await page.getByRole('dialog', { name: 'Review torrent', exact: true }).waitFor({ state: 'hidden' });
    const v2Priorities = writes.at(-1).params[0][0].options.file_priorities;
    assert.equal(v2Priorities.length, 8000);
    assert.deepEqual(v2Priorities.flatMap((priority, index) => priority ? [index] : []), [7998]);

    // Closing a review cancels its active worker and never starts queued files.
    await openAdd();
    await input.setInputFiles([large('held.torrent'), large('never-start.torrent')]);
    await page.waitForFunction(() => window.inspectionProbe.active === 1);
    await page.getByRole('button', { name: 'Close add torrent', exact: true }).click();
    await page.waitForFunction(() => window.inspectionProbe.active === 0);
    assert.equal(await page.evaluate(() => window.inspectionProbe.urls.length), 3);

    // Browsers that restrict worker startup retain the same Add behavior.
    await page.evaluate(() => { window.inspectionProbe.deny = true; });
    await openAdd();
    await input.setInputFiles(large('archive.torrent'));
    await review.getByRole('checkbox', { name: 'Download part-0000.bin', exact: true }).waitFor();
    assert.equal(await page.evaluate(() => window.inspectionProbe.reads), 1);
    await page.getByRole('button', { name: 'Close add torrent', exact: true }).click();

    // A stalled non-worker read must not block the next item after removal.
    await openAdd();
    await input.setInputFiles([metadata('slow-local.torrent'), metadata('next-local.torrent')]);
    await page.waitForFunction(() => window.inspectionProbe.localReads.includes('slow-local.torrent'));
    await page.getByRole('button', { name: 'Queue 2', exact: true }).click();
    await page.getByRole('button', { name: 'Remove slow-local.torrent', exact: true }).click();
    await page.getByRole('button', { name: 'Contents', exact: true }).click();
    await review.getByRole('checkbox', { name: 'Download test.txt', exact: true }).waitFor();
    assert.equal(await page.evaluate(() => window.inspectionProbe.localAborts), 1);
    await input.setInputFiles([metadata('slow-local.torrent'), metadata('never-read.torrent')]);
    await page.waitForFunction(() => window.inspectionProbe.localReads.filter(name => name === 'slow-local.torrent').length === 2);
    await page.getByRole('button', { name: 'Close add torrent', exact: true }).click();
    await page.waitForFunction(() => window.inspectionProbe.localAborts === 2);
    assert.equal(await page.evaluate(() => window.inspectionProbe.localReads.includes('never-read.torrent')), false);

    await page.setViewportSize({ width: 1440, height: 900 });
    const oldRow = page.getByRole('checkbox', { name: 'Select Fixture torrent', exact: true });
    const newRow = page.getByRole('checkbox', { name: 'Select Other daemon torrent', exact: true });
    await oldRow.check();
    const openConnections = async () => {
      await globalControls.click();
      await page.getByRole('button', { name: /Connection manager/ }).click();
      return page.getByRole('dialog', { name: 'Connection manager', exact: true });
    };
    failHostList = true;
    let manager = await openConnections();
    await manager.getByRole('alert').getByText('Fixture hosts unavailable.').waitFor();
    assert.equal(await manager.getByText('No daemon hosts are configured in Deluge Web.').count(), 0);
    failHostList = false;
    await manager.getByRole('button', { name: 'Refresh hosts' }).click();
    await manager.getByRole('button', { name: /^other\.test.*Online/ }).waitFor();
    await manager.getByRole('button', { name: 'Close connection manager' }).click();
    assert.ok(await isFocused(globalControls));
    const slowHostStarted = new Promise(resolve => { holdHostStatus = resolve; });
    manager = await openConnections();
    await slowHostStarted;
    await manager.getByRole('button', { name: /^other\.test.*Online/ }).waitFor();
    assert.ok(await manager.getByRole('button', { name: 'Close connection manager' }).isEnabled());
    await page.keyboard.press('Escape');
    await manager.waitFor({ state: 'hidden' });
    releaseHostStatus();
    manager = await openConnections();
    const addHost = manager.getByRole('button', { name: 'Add host', exact: true });
    await addHost.click();
    const form = manager.locator('.host-add-form');
    await page.setViewportSize({ width: 390, height: 680 });
    await form.getByLabel('Host', { exact: true }).focus();
    await keyboardViewport(manager, 285);
    await page.waitForFunction(() => {
      const field = document.activeElement;
      const rect = field?.getBoundingClientRect();
      return field?.matches('.host-add-form input') && rect.top >= 12 && rect.bottom <= 297;
    });
    await capture('add-host-keyboard');
    await keyboardViewport(manager, 0);
    await form.getByLabel('Host', { exact: true }).fill('before-cancel.test');
    await form.getByLabel('Password', { exact: true }).fill('discarded-fixture');
    await form.getByRole('button', { name: 'Cancel', exact: true }).click();
    await addHost.click();
    assert.equal(await form.getByLabel('Host', { exact: true }).inputValue(), '');
    assert.equal(await form.getByLabel('Password', { exact: true }).inputValue(), '');
    await form.getByLabel('Host', { exact: true }).fill('::1');
    await form.getByLabel('Username', { exact: true }).fill('second-account');
    const addedStatusStarted = new Promise(resolve => { holdAddedStatus = resolve; });
    await form.getByRole('button', { name: 'Add host', exact: true }).click();
    await addedStatusStarted;
    assert.ok(await manager.getByRole('button', { name: 'Close connection manager' }).isEnabled());
    await page.setViewportSize({ width: 320, height: 568 });
    const addedCard = manager.locator('button.host-card').filter({ hasText: 'second-account@[::1]:58846' });
    assert.ok(await addedCard.isVisible());
    assert.ok(await addedCard.evaluate(card => card.getBoundingClientRect().right <= innerWidth + 1));
    releaseAddedStatus();
    const removeAdded = manager.getByRole('button', { name: 'Remove host second-account@[::1]:58846', exact: true });
    await removeAdded.click();
    assert.ok(await isFocused(manager.getByRole('button', { name: 'Cancel', exact: true })));
    await capture('host-removal-phone');
    await manager.getByRole('button', { name: 'Cancel', exact: true }).press('Enter');
    await page.waitForFunction(() => document.activeElement?.matches('.host-remove-button'));
    await removeAdded.press('Enter');
    daemon = 'added-id';
    await manager.getByRole('button', { name: 'Remove', exact: true }).click();
    await manager.getByText('Switch to another daemon before removing the connected host.', { exact: true }).waitFor();
    assert.ok(addedEntry);
    daemon = 'host-id';
    await manager.getByRole('button', { name: 'Refresh hosts', exact: true }).click();
    await removeAdded.click();
    await manager.getByRole('button', { name: 'Remove', exact: true }).click();
    await addedCard.waitFor({ state: 'hidden' });
    assert.equal(addedEntry, undefined);
    await page.setViewportSize({ width: 1440, height: 900 });
    const beforeSwitches = hostActions.length;
    await manager.getByRole('button', { name: /^offline\.test/ }).click();
    await manager.getByText('username@offline.test:58846 is offline.', { exact: true }).waitFor();
    assert.ok(await oldRow.isChecked());
    await manager.getByRole('button', { name: /^127\.0\.0\.1/ }).click();
    await manager.waitFor({ state: 'hidden' });
    assert.equal(hostActions.length, beforeSwitches, 'offline and active hosts preserve the live connection');
    assert.ok(await oldRow.isChecked());
    const oldFeedStarted = new Promise(resolve => { holdFeed = resolve; });
    await page.keyboard.press('Control+k');
    await page.getByRole('textbox', { name: 'Command search', exact: true }).fill('refresh torrents');
    await page.getByRole('textbox', { name: 'Command search', exact: true }).press('Enter');
    await oldFeedStarted;
    manager = await openConnections();
    const otherConnectionStarted = new Promise(resolve => { holdConnection = resolve; });
    await manager.getByRole('button', { name: /^other\.test/ }).click();
    await otherConnectionStarted;
    await oldRow.waitFor({ state: 'hidden' });
    assert.equal(await page.locator('.bulk-bar').count(), 0);
    releaseFeed();
    releaseFeed = null;
    releaseConnection();
    releaseConnection = null;
    await newRow.waitFor();
    assert.equal(await oldRow.count(), 0);
    manager = await openConnections();
    await manager.getByRole('button', { name: /^failed\.test/ }).click();
    await manager.getByText('Deluge could not connect to username@failed.test:58846. Connected to username@other.test:58846.', { exact: true }).waitFor();
    await newRow.waitFor();
    assert.deepEqual(hostActions.slice(-4), [['disconnect', 'other-id'], ['connect', 'failed-id'], ['disconnect', null], ['connect', 'other-id']]);
    blockPreviousHost = true;
    await manager.getByRole('button', { name: /^failed\.test/ }).click();
    await manager.getByText('Deluge could not connect to username@failed.test:58846.', { exact: true }).waitFor();
    assert.equal(await newRow.count(), 0);
    await manager.getByRole('button', { name: 'Close connection manager' }).click();
    await page.getByText('Connection interrupted', { exact: true }).waitFor();

    const logout = page.getByRole('menuitem', { name: /Log out/ });
    rejectLogout = true;
    await account.click();
    await page.getByRole('menu', { name: 'Account' }).getByText('Disconnected', { exact: true }).waitFor();
    await capture('disconnected-account-desktop');
    await logout.click();
    await page.getByText(/Sign-out could not be confirmed.*Fixture session service unavailable/).waitFor();
    assert.equal(await account.isVisible(), true);
    rejectLogout = false;
    await account.click();
    await logout.click();
    await page.locator('input[type="password"]').waitFor();
    await page.setViewportSize({ width: 568, height: 320 });
    const password = page.getByLabel('Web password', { exact: true });
    const login = page.getByRole('button', { name: 'Connect to Deluge', exact: true });
    await login.click();
    assert.ok(await password.evaluate(input => input.validity.valueMissing));
    await password.fill('incorrect-fixture');
    await page.getByRole('button', { name: 'Show password' }).click();
    assert.equal(await password.getAttribute('type'), 'text');
    await page.getByRole('button', { name: 'Hide password' }).click();
    await login.click();
    await page.getByRole('alert').getByText('Deluge rejected that password.').waitFor();
    assert.equal(await password.getAttribute('aria-describedby'), 'login-message');
    await capture('login-validation-landscape');
    daemon = 'host-id';
    await password.fill('review-fixture');
    await password.press('Enter');
    await page.getByRole('button', { name: 'Open account menu' }).waitFor();

    // A proxy challenge and a failed chart read do not revoke the Web
    // session. Only Deluge's confirmed expiry should take the user to login.
    let outage = '';
    let holdResume;
    const resumeStarted = new Promise(resolve => { holdResume = resolve; });
    let resumedTorrents = 0;
    let savedSettings = 0;
    const hosted = pathname === '/deluge/';
    const interceptFeed = async route => {
      if (outage === 'proxy') return route.fulfill({ status: 401, json: { error: 'Proxy authentication required.' } });
      if (outage === 'expired') return route.fulfill(hosted
        ? { json: { error: { code: 1, message: 'Not authenticated' } } }
        : { status: 401, json: { error: 'Not authenticated', sessionExpired: true } });
      return route.continue();
    };
    if (!hosted) await page.route('**/api/torrents', interceptFeed);
    await page.route(hosted ? '**/deluge/json' : '**/api/rpc', async route => {
      const { method } = route.request().postDataJSON();
      if (method === 'web.update_ui') return interceptFeed(route);
      if (method === 'core.resume_session') return holdResume(route);
      if (method === 'core.resume_torrents') resumedTorrents++;
      if (method === 'core.set_config') savedSettings++;
      if (method !== 'delugedeck.get_speed_history') return route.continue();
      if (outage) return route.fulfill({ status: 503, json: { error: 'History temporarily unavailable.' } });
      const now = Date.now();
      return route.fulfill({ json: { result: { now, interval: 2000, samples: [[now - 14000, 8000, 4000], [now - 12000, 6000, 2000], [now, 4000, 1000]] } } });
    });
    await page.getByRole('button', { name: /Choose color theme/ }).click();
    await page.getByRole('button', { name: 'Darkhand', exact: true }).click();
    const recorded = page.getByText('Daemon history · recorded while your browser is closed', { exact: true });
    await recorded.waitFor();
    await page.getByLabel('Speed chart range', { exact: true }).selectOption('1440');
    await recorded.waitFor();
    await page.locator('.dh-plot svg circle[fill="#3ecf8e"]').waitFor();
    assert.equal(await page.locator('.dh-plot svg circle[fill="#5b9dff"]').count(), 1, 'an isolated upload sample remains visible after daemon downtime');
    assert.equal(new Set(await page.locator('.dh-axis span').allTextContents()).size, 3, 'a 24-hour chart distinguishes all three axis times');
    const chartLine = page.locator('.dh-plot path[stroke="#3ecf8e"]');
    const lastLine = await chartLine.getAttribute('d');
    const wake = () => page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
    outage = 'proxy';
    await wake();
    await page.getByText('Proxy authentication required.', { exact: false }).first().waitFor();
    await page.getByText(/Daemon history · update interrupted, retrying/).waitFor();
    assert.equal(await chartLine.getAttribute('d'), lastLine, 'a temporary outage keeps the recorded samples');
    assert.equal(await page.locator('#web-password').count(), 0);
    outage = '';
    await wake();
    await recorded.waitFor();
    await page.setViewportSize({ width: 820, height: 620 });
    await page.getByRole('button', { name: 'Open global session controls', exact: true }).click();
    await page.getByRole('dialog', { name: 'Global session controls' }).getByRole('button', { name: 'Resume all' }).click();
    const delayedResume = await resumeStarted;
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: 'Open Deluge Preferences', exact: true }).click();
    const originalDownloadPath = page.getByLabel('Download location', { exact: true });
    await originalDownloadPath.fill('/only-for-original-daemon');
    const settingsReadStarted = new Promise(resolve => { holdSettings = resolve; });
    const configRequest = page.waitForRequest(req => req.method() === 'POST' && req.postDataJSON()?.method === 'core.get_config_values'
      && req.postDataJSON().params[0].includes('move_completed_path'));
    await page.getByRole('button', { name: 'Save paths', exact: true }).click();
    await settingsReadStarted;
    const originalRead = await configRequest;
    const readFinished = Promise.race(['requestfailed', 'requestfinished'].map(event =>
      page.waitForEvent(event, request => request === originalRead)));
    outage = 'expired';
    await wake();
    await page.getByText('Your session expired. Sign in again to continue.', { exact: true }).waitFor();
    await page.locator('#web-password').waitFor();
    outage = '';
    daemon = 'other-id';
    config = { ...initialConfig, download_location: '/replacement-daemon' };
    await page.locator('#web-password').fill('review-fixture');
    await page.locator('#web-password').press('Enter');
    await page.getByRole('checkbox', { name: 'Select Other daemon torrent', exact: true }).waitFor();
    const resumeResponse = page.waitForResponse(response => response.request() === delayedResume.request());
    releaseSettings();
    await delayedResume.fulfill({ json: { result: true } });
    await readFinished;
    await (await resumeResponse).finished();
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    assert.equal(resumedTorrents, 0, 'a delayed Resume all must never send old hashes to a new session');
    assert.equal(savedSettings, 0, 'a delayed Preferences read must never submit an old draft to a new session');
    assert.equal(config.download_location, '/replacement-daemon');
    await page.getByRole('button', { name: 'Open global session controls' }).click();
    await page.getByRole('button', { name: /Connection manager/ }).click();
    const targetHost = page.getByRole('dialog', { name: 'Connection manager' }).getByRole('button', { name: /^127\.0\.0\.1/ });
    await targetHost.getByText('Online', { exact: true }).waitFor();
    const switchStarted = new Promise(resolve => { holdSwitchPreflight = resolve; });
    const statusRequest = page.waitForRequest(req => req.method() === 'POST' &&
      req.postDataJSON()?.method === 'web.get_host_status' && req.postDataJSON().params[0] === 'host-id');
    await targetHost.click();
    await switchStarted;
    const preflight = await statusRequest;
    const preflightFinished = Promise.race(['requestfailed', 'requestfinished'].map(event =>
      page.waitForEvent(event, req => req === preflight)));
    outage = 'expired';
    await wake();
    await page.locator('#web-password').waitFor();
    outage = '';
    await page.locator('#web-password').fill('review-fixture');
    await page.locator('#web-password').press('Enter');
    await page.getByRole('checkbox', { name: 'Select Other daemon torrent', exact: true }).waitFor();
    const followups = [];
    const record = req => {
      const method = req.method() === 'POST' && req.postDataJSON()?.method;
      if (['web.connected', 'web.disconnect', 'web.connect'].includes(method)) followups.push(method);
    };
    page.on('request', record);
    releaseSwitchPreflight();
    await preflightFinished;
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    page.off('request', record);
    assert.deepEqual(followups, [], 'a delayed host preflight must not disconnect the new session');
    assert.equal(daemon, 'other-id');
    assert.deepEqual(errors, []);
    await page.close();
    await verifyOptionalHistoryPolling(browser, `http://127.0.0.1:${server.address().port}${pathname}`, hosted);
    await verifyRollbackHistory(browser, `http://127.0.0.1:${server.address().port}${pathname}`);
    console.log(`Verified ${pathname === '/' ? 'companion' : 'hosted'} reliability, including mobile payload review, priority vectors and stale daemon isolation.`);
  }
} finally {
  releaseAddedStatus?.();
  releaseHostStatus?.();
  releaseSwitchPreflight?.();
  releaseSettings?.();
  releaseUpload?.();
  releaseFeed?.();
  releaseConnection?.();
  await browser?.close();
  server.closeAllConnections();
  await new Promise(resolve => server.close(resolve));
}
