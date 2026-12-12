// Run after npm run build. Uses an isolated daemon fixture and never changes
// the user's torrents. CHROME_PATH may point to an installed Chrome binary.
import assert from 'node:assert/strict';
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { launchVerificationBrowser } from './verification-browser.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const { version } = JSON.parse(await readFile(path.join(root, 'package.json'), 'utf8'));
const pluginData = process.env.DECK_PLUGIN_DATA;
const names = ['Selected download', 'Unselected seed', 'Selected paused'];
const fixtureMagnet = `magnet:?xt=urn:btih:${'1'.repeat(40)}&xt=urn:btmh:1220${'2'.repeat(64)}&dn=Fixture&tr=https%3A%2F%2Fexample.test%2Fannounce`;
let torrents;
let calls;
let failNext;
let refuseRemoval;
let releaseAction;
let heldAction;
const reset = () => {
  torrents = Object.fromEntries(names.map((name, index) => [String(index), {
    name, state: ['Downloading', 'Seeding', 'Paused'][index],
    progress: index === 1 ? 100 : 25, total_size: 1000, queue: index,
    ratio: [-1, 4.1, null][index], eta: [150 * 86400, 7200, 0][index],
  }]));
  calls = [];
  failNext = false;
  refuseRemoval = null;
  heldAction = false;
};
const json = (res, value) => {
  res.writeHead(200, { 'content-type': 'application/json' });
  res.end(JSON.stringify(value));
};
const feed = () => ({ torrents, stats: {}, connected: true });
const server = http.createServer(async (req, res) => {
  if (pluginData && req.url.startsWith('/deluge/deluge-deck-resources/')) {
    const content = await readFile(path.join(pluginData, 'resources', req.url.slice('/deluge/deluge-deck-resources/'.length)));
    res.end(content); return;
  }
  if (pluginData && req.url.startsWith('/deluge/plugin/')) {
    const filename = path.basename(req.url);
    res.writeHead(200, { 'content-type': 'text/javascript' });
    res.end(await readFile(path.join(pluginData, filename)));
    return;
  }
  if (pluginData && req.url === '/deluge/') {
    const scripts = ['-style', '-plugin', ''].map(suffix =>
      `<script defer src="/deluge/plugin/deluge-deck-${version}${suffix}.js"></script>`).join('');
    res.writeHead(200, { 'content-type': 'text/html' });
    res.end(`<!doctype html><html><head><meta charset="UTF-8">${scripts}</head><body><div id="mainPanel">Legacy Deluge shell</div></body></html>`);
    return;
  }
  if (req.url === '/api/session') return json(res, { mode: 'demo', authenticated: true, connected: true });
  if (req.url === '/api/torrents') return json(res, feed());
  if (req.method === 'POST') {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const { method, params } = JSON.parse(Buffer.concat(chunks).toString());
    if (method === 'auth.check_session' || method === 'web.connected') return json(res, { result: true });
    if (method === 'core.get_libtorrent_version') return json(res, { result: '2.0.13.0' });
    if (method === 'web.update_ui') return json(res, { result: feed() });
    if (method === 'core.get_magnet_uri') return json(res, { result: fixtureMagnet });
    calls.push({ method, params });
    if (heldAction) await new Promise(resolve => { releaseAction = resolve; });
    if (failNext) {
      failNext = false;
      return json(res, { error: { message: 'Daemon refused the action.' } });
    }
    // The real daemon can return null without changing the position.
    if (method === 'core.queue_down') return json(res, { result: null });
    if (method === 'core.remove_torrents') {
      const failures = [];
      for (const id of params[0]) {
        if (id === refuseRemoval) failures.push([id, 'Fixture torrent is busy.']);
        else delete torrents[id];
      }
      return json(res, { result: failures });
    }
    const state = method.includes('pause') ? 'Paused' : 'Downloading';
    const ids = method.endsWith('_session') ? Object.keys(torrents) : params[0];
    for (const id of ids) torrents[id].state = state;
    // Deluge's pause/resume methods return null on success.
    return json(res, { result: null });
  }
  const themePath = req.url.replace(/^\/deluge\/deluge-deck-resources\//, '/').replace('/manifest.json', '/deck-themes.json');
  const assetPath = /^(?:\/assets\/|\/themes\/|\/deck-themes\.json$)/.test(themePath) ? themePath.slice(1) : 'index.html';
  let content = await readFile(path.join(root, 'dist', assetPath));
  if (req.url.startsWith('/deluge/') && assetPath === 'index.html') {
    content = content.toString().replace('<head>', '<head><script>window.__DELUGE_DECK_PLUGIN__=true;</script>');
  }
  res.writeHead(200, { 'content-type': assetPath.endsWith('.js') ? 'text/javascript' : assetPath.endsWith('.css') ? 'text/css' : 'text/html' });
  res.end(content);
});

await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
let browser;
try {
  const engineName = process.env.DECK_BROWSER || 'chromium';
  browser = await launchVerificationBrowser(engineName);
  for (const [mode, pathname] of [['companion', '/'], ['hosted', '/deluge/']]) {
    reset();
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(`http://127.0.0.1:${server.address().port}${pathname}`);
    await page.getByRole('checkbox', { name: `Select ${names[0]}`, exact: true }).waitFor();
    assert.equal(await page.getByRole('cell', { name: 'Infinite share ratio', exact: true }).innerText(), '∞');
    assert.equal(await page.getByRole('cell', { name: 'Share ratio unavailable', exact: true }).innerText(), '—');
    const contextMenusBlocked = await page.evaluate(() =>
      ['.app-shell', '.sidebar', '.workspace', '.search-wrap input', 'tbody tr'].map(selector => {
        const target = document.querySelector(selector);
        const event = new MouseEvent('contextmenu', { bubbles: true, cancelable: true, button: 2 });
        target.dispatchEvent(event);
        return event.defaultPrevented;
      }));
    assert.deepEqual(contextMenusBlocked, [true, true, true, false, true], `${mode}: editing fields retain native copy and paste`);
    const menu = page.locator('.context-menu');
    await menu.getByRole('button', { name: 'Pause', exact: true }).waitFor();
    await page.keyboard.press('Escape');
    const firstOpen = page.getByRole('button', { name: `Open details for ${names[0]}`, exact: true });
    await firstOpen.click({ button: 'right' });
    await menu.getByRole('button', { name: 'Pause', exact: true }).waitFor();
    await page.keyboard.press('End');
    assert.ok(await menu.getByRole('button', { name: 'Remove…', exact: true }).evaluate(button => button === document.activeElement));
    await page.keyboard.press('Home');
    assert.ok(await menu.getByRole('button', { name: 'View details', exact: true }).evaluate(button => button === document.activeElement));
    await page.setViewportSize({ width: 1000, height: 480 });
    await page.waitForFunction(() => {
      const rect = document.querySelector('.context-menu')?.getBoundingClientRect();
      return rect && rect.left >= 0 && rect.right <= innerWidth && rect.top >= 0 && rect.bottom <= innerHeight;
    });
    await page.setViewportSize({ width: 1440, height: 900 });
    torrents[0].state = 'Paused';
    await menu.getByRole('button', { name: 'Resume', exact: true }).waitFor();
    await page.keyboard.press('Escape');
    await firstOpen.focus();
    await page.keyboard.press('Shift+F10');
    await menu.getByRole('button', { name: 'Resume', exact: true }).waitFor();
    await page.keyboard.press('Escape');
    assert.ok(await firstOpen.evaluate(button => button === document.activeElement));
    await page.keyboard.press('Shift+F10');
    await page.keyboard.press('End');
    await page.keyboard.press('Tab');
    await menu.waitFor({ state: 'hidden' });
    assert.ok(await firstOpen.evaluate(button => button === document.activeElement));
    torrents[0].state = 'Downloading';
    await page.evaluate(() => {
      Object.defineProperty(navigator, 'clipboard', { configurable: true, value: {
        writeText: async value => { window.copiedMagnet = value; },
      } });
    });
    const firstActions = page.getByRole('button', { name: `Actions for ${names[0]}`, exact: true });
    await firstActions.click();
    const queue = menu.getByRole('group', { name: 'Move torrent in queue' });
    const move = name => queue.getByRole('button', { name, exact: true });
    assert.ok(await move('Top').isDisabled());
    assert.ok(await move('Up').isDisabled());
    await move('Down').click();
    await page.getByText('Queue request sent. Still at position 1.', { exact:true }).waitFor();
    assert.deepEqual(calls.shift(), { method:'core.queue_down', params:[['0']] });
    await firstActions.click();
    // A live queue reorder should move a button-opened menu with its transfer.
    const expectMenuAtRow = index => page.waitForFunction(index => {
      const trigger = document.querySelector('[data-virtual-hash="0"] .row-menu');
      const menu = document.querySelector('.context-menu');
      if (!trigger || !menu || Number(trigger.closest('[data-virtual-index]').dataset.virtualIndex) !== index) return false;
      const top = Math.max(12, Math.min(trigger.getBoundingClientRect().bottom + 8, innerHeight - menu.offsetHeight - 12));
      return Math.abs(menu.getBoundingClientRect().top - top) < 1;
    }, index);
    torrents[0].queue = 2;
    torrents[2].queue = 0;
    await expectMenuAtRow(2);
    assert.ok(await move('Top').isEnabled());
    assert.ok(await move('Up').isEnabled());
    torrents[0].queue = -1;
    await menu.getByText('NOT IN QUEUE', { exact:true }).waitFor();
    assert.equal(await queue.locator('button:disabled').count(), 4);
    torrents[0].queue = 0;
    torrents[2].queue = 2;
    await expectMenuAtRow(0);
    await menu.getByRole('button', { name: 'Copy magnet link', exact: true }).click();
    await page.waitForFunction(value => window.copiedMagnet === value, fixtureMagnet);
    await page.evaluate(() => {
      navigator.clipboard.writeText = async () => { throw new Error('Access denied'); };
      document.execCommand = () => false;
    });
    await firstActions.click();
    await menu.getByRole('button', { name: 'Copy magnet link', exact: true }).click();
    const fallback = page.getByRole('dialog', { name: 'Copy magnet link', exact: true });
    const field = fallback.getByRole('textbox', { name: 'Magnet link', exact: true });
    await field.waitFor();
    assert.equal(await field.inputValue(), fixtureMagnet);
    assert.ok(await field.evaluate(input => input === document.activeElement && input.selectionStart === 0 && input.selectionEnd === input.value.length));
    await page.setViewportSize({ width: 320, height: 568 });
    await page.locator('.mobile-transfers').waitFor();
    const phoneMetrics = page.locator('.mobile-transfer-open').first();
    assert.match(await phoneMetrics.getAttribute('aria-description'), /Size .+\. Infinite share ratio\. ETA 150d 0h\./);
    const bounds = await fallback.boundingBox();
    assert.ok(bounds.x >= 0 && bounds.x + bounds.width <= 321 && bounds.y >= 0 && bounds.y + bounds.height <= 569);
    await page.keyboard.press('Escape');
    assert.ok(await firstActions.evaluate(button => button === document.activeElement));
    const mobileFinderButton = page.getByRole('button', { name: 'Find torrents and commands' });
    await mobileFinderButton.click();
    const mobileFinder = page.getByRole('dialog', { name: 'Command palette' });
    await mobileFinder.getByRole('button', { name: 'Filter by state' }).click();
    const stateChoices = mobileFinder.getByRole('group', { name: 'Torrent states' });
    await stateChoices.getByRole('button', { name: 'Seeding · 1 torrent', exact: true }).click();
    await page.waitForFunction(name => document.querySelectorAll('.mobile-transfer').length === 1 &&
      document.querySelector('.mobile-transfer').textContent.includes(name), names[1]);
    const mobileSearch = page.getByRole('textbox', { name: 'Search torrents', exact: true });
    assert.equal(await mobileSearch.inputValue(), 'state:"Seeding"');
    await mobileSearch.fill('');
    await mobileFinderButton.click();
    await mobileFinder.getByRole('textbox', { name: 'Command search' }).fill('state:seeding');
    const mobileResult = mobileFinder.getByRole('group', { name: 'Matching torrents' }).getByRole('button');
    assert.equal(await mobileResult.count(), 1);
    const resultBox = await mobileResult.boundingBox();
    assert.ok(resultBox.x >= 0 && resultBox.x + resultBox.width <= 321 && resultBox.y >= 0 && resultBox.y + resultBox.height <= 569);
    await mobileResult.click();
    await page.getByRole('dialog', { name: 'Torrent details' }).getByRole('heading', { name: names[1] }).waitFor();
    await page.getByText('2h 0m until share ratio target', { exact: true }).waitFor();
    await page.getByRole('button', { name: 'Close details' }).click();
    assert.ok(await mobileFinderButton.evaluate(button => button === document.activeElement));
    await page.setViewportSize({ width: 1440, height: 900 });
    await firstOpen.waitFor();
    const select = index => page.getByRole('checkbox', { name: `Select ${names[index]}`, exact: true }).check();
    const waitForState = (index, state) => page.waitForFunction(({ name, state }) =>
      [...document.querySelectorAll('tbody tr')].find(row => row.textContent.includes(name))?.querySelector('.state-badge')?.textContent.trim() === state,
    { name: names[index], state });

    const rowButtons = page.locator('.torrent-open');
    await rowButtons.first().focus();
    await page.keyboard.press('End');
    assert.equal(await rowButtons.last().evaluate(button => button === document.activeElement), true);
    await page.keyboard.press('ArrowUp');
    assert.equal(await rowButtons.nth(1).evaluate(button => button === document.activeElement), true);
    await page.keyboard.press('Home');
    await page.keyboard.press('Shift+End');
    assert.equal(await page.locator('.bulk-count').innerText(), '3 selected');
    assert.equal(await page.locator('#bulk-size').innerText(), '2.9 KB total');
    const rates = page.getByRole('group', {name:'Selected transfer speeds'});
    assert.match(await rates.getByTitle('Combined download speed').textContent(), /speed unavailable/);
    for (const [index, torrent] of Object.entries(torrents)) {
      torrent.download_payload_rate = (Number(index) + 1) * 1024;
      torrent.upload_payload_rate = 0;
    }
    await page.waitForFunction(() =>
      document.querySelector('.bulk-rates > span')?.textContent === 'Download 6.0 KB/s');
    assert.equal(await rates.getByTitle('Combined upload speed').textContent(), 'Upload 0 B/s');
    await page.keyboard.press('Shift+ArrowUp');
    assert.equal(await page.locator('.bulk-count').innerText(), '2 selected');
    assert.equal(await page.locator('#bulk-size').innerText(), '2.0 KB total');
    assert.equal(await rates.getByTitle('Combined download speed').textContent(), 'Download 3.0 KB/s');
    assert.ok(await rowButtons.nth(1).evaluate(button => button === document.activeElement));
    await page.keyboard.press('Control+k');
    const palette = page.getByRole('dialog', { name: 'Command palette', exact: true });
    await palette.getByRole('textbox', { name: 'Command search', exact: true }).fill('selected remove');
    await page.keyboard.press('ArrowDown');
    const removeTwo = palette.getByRole('button', { name: 'Remove 2 selected torrents…', exact: true });
    assert.ok(await removeTwo.evaluate(button => button === document.activeElement));
    await page.keyboard.press('Enter');
    await page.getByRole('dialog', { name: 'Remove 2 torrents?', exact: true }).waitFor();
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: 'Clear selection of 2 torrents', exact: true }).click();
    await select(0);
    await page.getByRole('checkbox', { name: `Select ${names[2]}`, exact: true }).click({ modifiers: ['Shift'] });
    await page.getByRole('button', { name: 'Clear selection of 3 torrents', exact: true }).click();
    assert.equal(await page.locator('.bulk-bar').count(), 0);

    await rowButtons.first().focus();
    await page.keyboard.press('Shift+ArrowDown');
    await page.locator('th[data-column="name"] .sort-button').click();
    await page.getByRole('button', { name: `Open details for ${names[1]}`, exact: true }).focus();
    await page.keyboard.press('Shift+ArrowUp');
    assert.equal(await page.locator('.bulk-count').innerText(), '3 selected', 'A new sort extends from the focused transfer and retains existing selections');
    await page.getByRole('button', { name: 'Clear selection of 3 torrents', exact: true }).click();
    await page.locator('th[data-column="size"] .sort-button').click();

    await select(0);
    const selectAll = page.getByRole('checkbox', { name: 'Select all filtered torrents', exact: true });
    assert.equal(await selectAll.evaluate(input => input.indeterminate), true, `${mode}: partial selection`);
    await select(2);
    heldAction = true;
    await page.getByRole('button', { name: 'Pause selected torrents', exact: true }).click();
    await page.waitForFunction(() => document.querySelector('.bulk-bar')?.getAttribute('aria-busy') === 'true');
    assert.equal(await page.getByRole('button', { name: 'Resume selected torrents', exact: true }).isDisabled(), true);
    assert.equal(await page.locator('.bulk-bar button').evaluateAll(buttons => buttons.every(button => button.disabled)), true);
    await select(1);
    while (!releaseAction) await new Promise(resolve => setTimeout(resolve, 10));
    heldAction = false;
    releaseAction();
    releaseAction = null;
    await waitForState(0, 'Paused');
    assert.deepEqual(calls, [{ method: 'core.pause_torrents', params: [['0', '2']] }]);
    assert.equal(torrents['1'].state, 'Seeding');
    const unrelated = page.getByRole('checkbox', { name: `Select ${names[1]}`, exact: true });
    assert.equal(await unrelated.isChecked(), true, `${mode}: selection made during a request survives completion`);
    await unrelated.uncheck();

    await select(0);
    await select(2);
    await page.getByRole('button', { name: 'Resume selected torrents', exact: true }).click();
    await waitForState(0, 'Downloading');
    await waitForState(2, 'Downloading');
    assert.deepEqual(calls.at(-1), { method: 'core.resume_torrents', params: [['0', '2']] });
    assert.equal(torrents['1'].state, 'Seeding');

    await select(0);
    await page.locator('.bulk-bar').getByRole('button', { name: 'Pause', exact: true }).click();
    await waitForState(0, 'Paused');
    await select(0);
    await page.locator('.bulk-bar').getByRole('button', { name: 'Resume', exact: true }).click();
    await waitForState(0, 'Downloading');

    await select(0);
    failNext = true;
    await page.getByRole('button', { name: 'Pause selected torrents', exact: true }).click();
    await page.getByText('Daemon refused the action.', { exact: false }).waitFor();
    assert.equal(torrents['0'].state, 'Downloading');
    assert.equal(await page.getByRole('checkbox', { name: `Select ${names[0]}`, exact: true }).isChecked(), true);
    await page.getByRole('checkbox', { name: `Select ${names[0]}`, exact: true }).uncheck();
    await page.getByRole('button', { name: 'Dismiss notice', exact: true }).click();

    failNext = true;
    await page.getByRole('button', { name: 'Pause entire session', exact: true }).click();
    await page.getByText('Daemon refused the action.', { exact: false }).waitFor();
    await page.waitForFunction(() => document.querySelector('.session-quick-actions button')?.disabled === false);
    assert.equal(await page.locator('.form-error').isVisible(), true);
    assert.equal(await page.locator('.global-popover').count(), 0);
    assert.deepEqual(calls.at(-1), { method: 'core.pause_session', params: [] });

    await page.getByRole('button', { name: 'Pause entire session', exact: true }).click();
    await waitForState(0, 'Paused');
    await page.getByRole('button', { name: 'Resume entire session', exact: true }).click();
    await waitForState(0, 'Downloading');
    assert.deepEqual(calls.slice(-2).map(call => call.method), ['core.resume_session', 'core.resume_torrents']);

    await page.evaluate(() => document.activeElement.blur());
    for (const selectText of ['Control+a', 'Meta+a']) {
      await page.keyboard.press(selectText);
      assert.equal(await page.getByRole('dialog').count(), 0, `${mode}: ${selectText} preserves native text selection`);
    }
    await page.keyboard.press('/');
    const search = page.getByRole('textbox', { name: 'Search torrents', exact: true });
    assert.equal(await search.evaluate(input => input === document.activeElement), true);
    await search.fill('  DOWNLOAD  selected ');
    assert.equal(await rowButtons.count(), 1);
    await search.press('Control+a');
    assert.equal(await page.locator('.bulk-bar').count(), 0, 'Text fields retain native select-all');
    await search.press('ArrowDown');
    assert.ok(await rowButtons.first().evaluate(button => button === document.activeElement));
    await page.keyboard.press('Control+a');
    assert.equal(await page.locator('.bulk-count').innerText(), '1 selected');
    await page.keyboard.press('Escape');
    assert.equal(await page.locator('.bulk-bar').count(), 0);
    await search.focus();
    await page.keyboard.press('Escape');
    assert.equal(await search.inputValue(), '');
    assert.equal(await search.evaluate(input => input === document.activeElement), true);
    // The finder covers the complete library while preserving the active view.
    await search.fill(names[0]);
    const finder = page.getByRole('button', { name: 'Find torrents and commands', exact: true });
    await finder.click();
    const findInput = palette.getByRole('textbox', { name: 'Command search' });
    await findInput.fill(names[1]);
    await findInput.press('Enter');
    await page.locator('.detail-drawer h2').filter({ hasText: names[1] }).waitFor();
    await page.getByRole('button', { name: 'Close details', exact: true }).click();
    assert.equal(await search.inputValue(), names[0]);
    await search.fill('');
    await select(0);
    await select(2);
    await search.fill(names[0]);
    await page.locator('.bulk-bar').getByText('1000 B total').waitFor();
    assert.equal(await page.locator('.bulk-count').innerText(), '1 selected');
    await search.fill('');
    assert.equal(await page.getByRole('checkbox', { name: `Select ${names[2]}`, exact: true }).isChecked(), false);

    await page.getByRole('button', { name: /^Downloading, \d+ torrents$/ }).click();
    assert.ok(await page.getByRole('checkbox', { name: `Select ${names[0]}`, exact: true }).isChecked(), 'A matching selection survives the status filter');
    await select(2);
    // A daemon update can remove a selected row while its actions are open.
    await page.getByRole('button', { name: `Actions for ${names[2]}`, exact: true }).click();
    await page.locator('.context-menu').waitFor();
    torrents['2'].state = 'Paused';
    await page.getByRole('checkbox', { name: `Select ${names[2]}`, exact: true }).waitFor({ state: 'hidden' });
    await page.locator('.context-menu').waitFor({ state: 'hidden' });
    assert.ok(await page.getByRole('button', { name: `Actions for ${names[1]}`, exact: true }).evaluate(button => button === document.activeElement));
    assert.equal(await page.locator('.bulk-count').innerText(), '1 selected');
    await page.getByRole('button', { name: /^All torrents, \d+ torrents$/ }).click();
    assert.ok(await page.getByRole('checkbox', { name: `Select ${names[0]}`, exact: true }).isChecked());
    assert.equal(await page.getByRole('checkbox', { name: `Select ${names[2]}`, exact: true }).isChecked(), false, 'A previously hidden transfer stays unselected');
    await page.setViewportSize({ width: 390, height: 844 });
    await page.locator('.mobile-transfers').waitFor();
    const phoneActions = page.getByRole('button', { name: `Actions for ${names[0]}`, exact: true });
    await phoneActions.click();
    const sheet = page.getByRole('dialog', { name: `Actions for ${names[0]}`, exact: true });
    await sheet.waitFor();
    assert.equal(await phoneActions.getAttribute('aria-expanded'), 'true');
    await sheet.getByRole('button', { name: 'Close torrent actions', exact: true }).focus();
    await page.keyboard.press('Shift+Tab');
    assert.ok(await sheet.getByRole('button', { name: 'Remove…', exact: true }).evaluate(button => button === document.activeElement));
    await page.keyboard.press('Tab');
    assert.ok(await sheet.getByRole('button', { name: 'Close torrent actions', exact: true }).evaluate(button => button === document.activeElement));
    await page.keyboard.press('Escape');
    assert.ok(await phoneActions.evaluate(button => button === document.activeElement && button.getAttribute('aria-expanded') === 'false'));
    assert.equal(await selectAll.evaluate(input => input.indeterminate), true);
    await select(2);
    await search.fill(names[0]);
    await page.locator('.bulk-bar').getByRole('button', { name: 'Remove', exact: true }).click();
    const remove = page.getByRole('dialog', { name: 'Remove 1 torrent?', exact: true });
    await remove.getByRole('button', { name: /Remove torrent only/ }).click();
    await remove.waitFor({ state: 'hidden' });
    assert.deepEqual(calls.at(-1), { method: 'core.remove_torrents', params: [['0'], false] });
    assert.deepEqual(Object.keys(torrents), ['1', '2']);
    assert.equal(await selectAll.isDisabled(), true, `${mode}: selection is disabled for zero results`);
    assert.equal(await page.locator('.bulk-bar').count(), 0);
    const emptyList = page.locator('.mobile-list-empty');
    await emptyList.getByRole('heading', { name: 'No matching torrents' }).waitFor();
    await emptyList.getByRole('button', { name: 'Clear search' }).click();
    assert.equal(await page.locator('.mobile-transfer-open').count(), 2);
    await page.getByRole('navigation', { name: 'Torrent filters' }).filter({ visible: true })
      .getByRole('button', { name: /Seeding/ }).click();
    await emptyList.getByRole('button', { name: 'Show all torrents' }).click();
    await page.locator('.mobile-transfer-open').first().waitFor();
    await page.getByRole('combobox', { name: 'Sort torrents' }).selectOption('time_added');
    await page.getByRole('button', { name: 'Sort descending' }).click();
    await page.reload();
    await page.locator('.mobile-transfer-open').first().waitFor();
    assert.equal(await page.getByRole('combobox', { name: 'Sort torrents' }).inputValue(), 'time_added');
    await page.getByRole('button', { name: 'Sort ascending' }).waitFor();
    await select(1);
    await select(2);
    refuseRemoval = '2';
    await page.setViewportSize({ width: 320, height: 680 });
    const bar = page.locator('.bulk-bar');
    assert.ok(await bar.evaluate(el => {
      const rect = el.getBoundingClientRect();
      return rect.left >= 0 && rect.right <= innerWidth && rect.bottom <= innerHeight &&
        el.scrollWidth <= el.clientWidth + 1 && [...el.querySelectorAll('button')].every(button =>
          button.offsetWidth >= 44 && button.offsetHeight >= 44 && button.scrollWidth <= button.clientWidth + 1);
    }), 'The toolbar and labels fit a narrow phone');
    if (process.env.DECK_FILE_SCREENSHOTS) await page.screenshot({ animations: 'disabled',
      path: path.join(process.env.DECK_FILE_SCREENSHOTS, `bulk-phone-${mode}.png`) });
    await page.locator('.bulk-bar').getByRole('button', { name: 'Remove', exact: true }).click();
    const batch = page.getByRole('dialog', { name: 'Remove 2 torrents?', exact: true });
    assert.deepEqual((await batch.getByRole('listitem').allTextContents()).sort(), names.slice(1).sort());
    const deleteData = page.getByRole('button', { name: /Remove torrent and data/ });
    assert.ok(await deleteData.isDisabled());
    if (process.env.DECK_FILE_SCREENSHOTS) await page.screenshot({ animations: 'disabled',
      path: path.join(process.env.DECK_FILE_SCREENSHOTS, `remove-phone-${mode}.png`) });
    await batch.getByRole('checkbox', { name: /Allow deleting downloaded data/ }).check();
    assert.ok(await deleteData.isEnabled());
    await batch.getByRole('button', { name: /Remove torrent only/ }).click();
    const retry = page.getByRole('dialog', { name: 'Remove 1 torrent?', exact: true });
    await retry.getByRole('alert').getByText(/1 of 2 torrents removed/).waitFor();
    assert.ok(await deleteData.isDisabled(), 'A partial retry requires fresh data deletion consent');
    assert.equal(calls.at(-1).params[1], false, 'Keep data always takes precedence over consent');
    assert.deepEqual(await retry.getByRole('listitem').allTextContents(), [names[2]]);
    refuseRemoval = null;
    await retry.getByRole('button', { name: /Remove torrent only/ }).click();
    await retry.waitFor({ state: 'hidden' });
    assert.deepEqual(calls.at(-1), { method: 'core.remove_torrents', params: [['2'], false] });
    const bulkTargets = Array.from({ length: 21 }, (_, i) => [
      `bulk-${i}`, { name: i === 20 ? '最後 — Fixture [archive] 🗂.iso' : `Review target ${String(i).padStart(2, '0')}`,
        state: 'Paused', queue: i, progress: 0, total_size: 10 },
    ]);
    torrents = Object.fromEntries(bulkTargets);
    await page.setViewportSize({ width: 1440, height: 900 });
    const firstTarget = page.getByRole('button', { name: 'Open details for Review target 00', exact: true });
    await firstTarget.focus();
    await firstTarget.press('Control+a');
    await page.locator('.bulk-bar').getByRole('button', { name: 'Remove', exact: true }).click();
    const largeBatch = page.getByRole('dialog', { name: 'Remove 21 torrents?' });
    assert.equal(await largeBatch.getByRole('listitem').count(), 8);
    await largeBatch.getByRole('button', { name: 'Next' }).press('Enter');
    await largeBatch.getByRole('button', { name: 'Next' }).press('Enter');
    assert.equal(await largeBatch.getByRole('listitem').count(), 5);
    if (process.env.DECK_FILE_SCREENSHOTS) await page.screenshot({ animations: 'disabled',
      path: path.join(process.env.DECK_FILE_SCREENSHOTS, `remove-targets-${mode}.png`) });
    await largeBatch.getByRole('searchbox').fill('最後');
    await largeBatch.getByText(/Both actions affect all 21 selected torrents/).waitFor();
    await largeBatch.getByRole('searchbox').press('Escape');
    assert.equal(await largeBatch.getByRole('searchbox').inputValue(), '');
    await largeBatch.getByRole('searchbox').fill('最後');
    assert.deepEqual(await largeBatch.getByRole('listitem').allTextContents(), [bulkTargets[20][1].name]);
    await largeBatch.getByText('Delete downloaded data for all 21 selected torrents.').waitFor();
    refuseRemoval = 'bulk-20';
    await largeBatch.getByRole('button', { name: /Remove torrent only/ }).click();
    const lastTarget = page.getByRole('dialog', { name: 'Remove 1 torrent?' });
    await lastTarget.getByRole('alert').getByText(/20 of 21 torrents removed/).waitFor();
    assert.deepEqual(await lastTarget.getByRole('listitem').allTextContents(), [bulkTargets[20][1].name]);
    assert.deepEqual(new Set(calls.at(-1).params[0]), new Set(bulkTargets.map(([id]) => id)), 'Review filtering preserves the complete action scope');
    await lastTarget.getByRole('button', { name: 'Cancel', exact: true }).click();
    assert.deepEqual(errors, []);
    await page.close();
    console.log(`Verified ${engineName} ${mode}: range selection, bulk actions, keyboard navigation, search recovery, mobile sorting and session controls.`);
  }
} finally {
  releaseAction?.();
  await browser?.close();
  await new Promise(resolve => server.close(resolve));
}
