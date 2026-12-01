// Browser regressions run only against this isolated Deluge fixture.
import assert from 'node:assert/strict';
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium, firefox, webkit } from 'playwright';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
let writes = [];
let heldUpload;
let releaseUpload;
let uploadPaths = ['/tmp/fixture.torrent'];
let addResult = [[true, 'fixture-hash']];
let freeBytes = 1024;
let linkResult = null;
let rejectLogout = false;
let daemon = 'host-id';
let holdFeed;
let releaseFeed;
let holdConnection;
let releaseConnection;
let holdHostStatus;
let releaseHostStatus;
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
    if (req.url === '/api/session') return json(res, { authenticated: true, connected: true, mode: 'live' });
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
      const { method, params } = JSON.parse(Buffer.concat(chunks));
      let result = true;
      if (method === 'auth.delete_session' && rejectLogout)
        return json(res, { error: { code: 4, message: 'Fixture session service unavailable.' } });
      if (method === 'web.update_ui') result = await readFeed();
      else if (method === 'web.get_hosts') result = [
        ['host-id', '127.0.0.1', 58846, 'username'], ['other-id', 'other.test', 58846, 'username'], ['failed-id', 'failed.test', 58846, 'username'], ['offline-id', 'offline.test', 58846, 'username'],
        ...(addedEntry ? [addedEntry] : []),
      ];
      else if (method === 'web.get_host_status') {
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
      else if (method === 'core.get_config_values') result = Object.fromEntries(params[0].map(key => [key, config[key]]));
      else if (method === 'core.get_libtorrent_version') {
        if (rejectedTransport) return json(res, { error: { code: 3, message: 'NotAuthorizedError: Auth level too low: 0 < 5' } });
        result = '2.0.13.0';
      }
      else if (method === 'web.get_plugins') result = { enabled_plugins: [], available_plugins: [] };
      else if (method === 'core.get_config') {
        if (failConfigRead) {
          failConfigRead = false;
          return json(res, { error: { code: 4, message: 'Fixture settings unavailable.' } });
        }
        if (holdSettings) {
          const started = holdSettings;
          holdSettings = null;
          await new Promise(resolve => { releaseSettings = resolve; started(); });
        }
        result = config;
      }
      else if (method === 'core.set_config') { config = { ...config, ...params[0] }; result = null; }
      else if (method === 'core.get_free_space') result = freeBytes;
      else if (method === 'web.add_torrents') result = addResult;
      else if (['core.add_torrent_magnet', 'core.add_torrent_url'].includes(method)) result = linkResult;
      if (['core.set_config', 'web.add_torrents', 'web.add_host'].includes(method)) writes.push({ method, params });
      return json(res, { result });
    }
    const themePath = req.url.replace(/^\/deluge\/deluge-deck-resources\//, '/').replace('/manifest.json', '/deck-themes.json');
    const assetPath = /^(?:\/assets\/|\/themes\/|\/deck-themes\.json$)/.test(themePath) ? themePath.slice(1) : 'index.html';
    let content = await readFile(path.join(root, 'dist', assetPath));
    if (req.url === '/deluge/') content = content.toString().replace('<head>', '<head><script>window.__DELUGE_DECK_PLUGIN__=true;</script>');
    res.setHeader('content-type', assetPath.endsWith('.js') ? 'text/javascript' : assetPath.endsWith('.css') ? 'text/css' : 'text/html');
    res.end(content);
  } catch { res.writeHead(500); res.end(); }
});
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
    page.setDefaultTimeout(8000);
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(`http://127.0.0.1:${server.address().port}${pathname}`);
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
    assert.ok(await isFocused(preferences), 'Closing Preferences restores the opener');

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
    await limitFields.first().fill('');
    await saveLimits.click();
    await page.getByText(/Use -1 for unlimited or enter a nonnegative value/).waitFor();
    assert.equal(config.max_download_speed, 250.25);
    await page.keyboard.press('Escape');
    assert.ok(await isFocused(globalControls));

    const account = page.getByRole('button', { name: 'Open account menu', exact: true });
    await account.press('Enter');
    assert.ok(await isFocused(page.getByRole('menuitem', { name: /Log out/ })));
    await page.keyboard.press('Escape');
    assert.ok(await isFocused(account));

    await page.keyboard.press('Control+k');
    const commandSearch = page.getByRole('textbox', { name: 'Command search', exact: true });
    assert.ok(await isFocused(commandSearch));
    await commandSearch.fill('no matching command');
    await page.getByText('No matching commands.', { exact: true }).waitFor();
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
      'd6:lengthi2e4:pathl1:beeeee';
    await page.locator('input[type="file"]').setInputFiles({ name: 'padded.torrent',
      mimeType: 'application/x-bittorrent', buffer: Buffer.from(padded) });
    await page.getByText('2 of 2 selected · 5 B', { exact: true }).waitFor();
    await page.getByRole('checkbox', { name: 'Download a', exact: true }).uncheck();
    await submitAdd();
    await page.getByRole('dialog', { name: 'Review torrent', exact: true }).waitFor({ state: 'hidden' });
    assert.deepEqual(writes.at(-1).params[0][0].options.file_priorities, [0, 0, 4]);

    await openAdd();
    await page.getByRole('button', { name: 'Magnet link', exact: true }).click();
    await page.getByLabel('Magnet URI', { exact: true }).fill('magnet:?xt=urn:btih:0123456789012345678901234567890123456789&dn=100%25%20complete');
    assert.equal(await page.locator('.magnet-preview strong').textContent(), '100% complete');
    await submitAdd();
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
    await addError.waitFor();
    assert.match(await addError.textContent(), /1 torrent\(s\) added/);
    assert.match(await addError.textContent(), /second.torrent/);
    await returnToReview();
    assert.equal(await page.getByLabel('Select first.torrent for adding', { exact: true }).isChecked(), false);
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
    const payload = `d4:infod5:filesl${fileNames.map(name => `d6:lengthi1e4:pathl${name.length}:${name}ee`).join('')}eee`;
    await page.locator('input[type="file"]').setInputFiles({ name: 'album.torrent',
      mimeType: 'application/x-bittorrent', buffer: Buffer.from(payload) });
    const review = page.getByRole('region', { name: 'Files to download' });
    const payloadSearch = review.getByRole('searchbox');
    await payloadSearch.waitFor();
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
      for (const name of ['drop.torrent', 'other.txt', 'drop.torrent'])
        transfer.items.add(new File(['d4:infod6:lengthi1e4:name1:aee'], name));
      shell.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: transfer }));
    });
    const mixedDrop = page.getByRole('dialog', { name: 'Review torrent', exact: true });
    await mixedDrop.getByText('Skipped 1 file without the .torrent extension. Skipped 1 duplicate filename.', { exact: true }).waitFor();
    await mixedDrop.getByRole('checkbox', { name: 'Download a', exact: true }).waitFor();
    assert.equal(await mixedDrop.getByRole('button', { name: 'Queue 1', exact: true }).count(), 1);
    await mixedDrop.getByRole('button', { name: 'Close add torrent', exact: true }).click();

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

    await page.setViewportSize({ width: 1440, height: 900 });
    const oldRow = page.getByRole('checkbox', { name: 'Select Fixture torrent', exact: true });
    const newRow = page.getByRole('checkbox', { name: 'Select Other daemon torrent', exact: true });
    await oldRow.check();
    const openConnections = async () => {
      await globalControls.click();
      await page.getByRole('button', { name: /Connection manager/ }).click();
      return page.getByRole('dialog', { name: 'Connection manager', exact: true });
    };
    const slowHostStarted = new Promise(resolve => { holdHostStatus = resolve; });
    let manager = await openConnections();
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
    await logout.click();
    await page.getByText(/Sign-out could not be confirmed.*Fixture session service unavailable/).waitFor();
    assert.equal(await account.isVisible(), true);
    rejectLogout = false;
    await account.click();
    await logout.click();
    await page.locator('input[type="password"]').waitFor();
    assert.deepEqual(errors, []);
    await page.close();
    console.log(`Verified ${pathname === '/' ? 'companion' : 'hosted'} reliability, including mobile payload review, priority vectors and stale daemon isolation.`);
  }
} finally {
  releaseAddedStatus?.();
  releaseHostStatus?.();
  releaseSettings?.();
  releaseUpload?.();
  releaseFeed?.();
  releaseConnection?.();
  await browser?.close();
  server.closeAllConnections();
  await new Promise(resolve => server.close(resolve));
}
