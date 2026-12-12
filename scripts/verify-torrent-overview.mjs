// Fictional library only. Intercept daemon traffic and clipboard writes, so
// verifying renames never touches files or the system clipboard.
import assert from 'node:assert/strict';
import { launchVerificationBrowser } from './verification-browser.mjs';

const origin = new URL(process.env.DECK_PREVIEW_URL || 'http://127.0.0.1:8118').origin;
assert.ok(['127.0.0.1', 'localhost', '[::1]'].includes(new URL(origin).hostname));
const browser = await launchVerificationBrowser();
const hash = 'abcde00000'.repeat(4);
const name = 'PublicLecture'.repeat(14) + ' — 2026';
const path = '/srv/public/' + 'Archive'.repeat(22) + '/Clips & notes';
const tracker = 'Tracker timed out while contacting ' + 'Endpoint'.repeat(24);
const torrent = { name, state: 'Downloading', progress: 62.38, total_size: 134217728, queue: 1,
  tracker_status: tracker, tracker_host: 'tracker.example.test', save_path: path };
try {
  for (const [theme, width, height] of [['forest', 1440, 820], ['light', 320, 690], ['darkhand', 1024, 780], ['ocean', 820, 420]]) {
    const page = await browser.newPage({ viewport: { width, height }, reducedMotion: 'reduce' });
    page.setDefaultTimeout(6000);
    const errors = [], writes = [];
    let folder = 'Original folder';
    page.on('pageerror', e => errors.push(e.message));
    await page.addInitScript(theme => {
      localStorage.setItem('deck-theme', theme);
      Object.defineProperty(navigator, 'clipboard', { value: { writeText: async value => { window.copied = value; } } });
    }, theme);
    await page.route('**/*', route => {
      const url = new URL(route.request().url());
      if (url.origin !== origin) return route.abort();
      const json = json => route.fulfill({ json });
      if (url.pathname === '/api/session') return json({ mode: 'demo', authenticated: true, connected: true });
      if (url.pathname === '/api/torrents') return json({ torrents: { [hash]: torrent }, connected: true, stats: {} });
      if (url.pathname === '/api/rpc') {
        const { method, params } = route.request().postDataJSON();
        if (method === 'core.get_torrent_status') return json({ result: {
          files: [{ index: 0, path: folder + '/Talk.mkv', size: 100 }], file_priorities: [4],
        } });
        if (method === 'core.rename_folder') {
          writes.push(params);
          folder = params[2].slice(0, -1);
          return json({ result: null });
        }
        return json({ result: null });
      }
      return route.continue();
    });
    await page.goto(origin);
    await page.getByRole('button', { name: /^Open details for/ }).first().click();
    const overview = page.getByRole('tabpanel', { name: 'overview', exact: true });
    await overview.waitFor();
    await page.evaluate(() => document.fonts.ready);
    const metrics = await page.locator('.detail-drawer').evaluate(async drawer => {
      // Even a reduced-motion slide can still be on its first frame when
      // the panel is visible. Measure the close button at its final position.
      await Promise.all(drawer.getAnimations().filter(a => a.animationName === 'slide').map(a => a.finished));
      const panel = drawer.querySelector('#drawer-panel-overview');
      const heading = drawer.querySelector('.drawer-head h2');
      const close = drawer.querySelector('.drawer-head button').getBoundingClientRect();
      return { drawer: drawer.scrollWidth - drawer.clientWidth, panel: panel.scrollWidth - panel.clientWidth,
        heading: heading.scrollWidth - heading.clientWidth, close: Math.max(0, close.right - innerWidth),
        clippedFields: [...panel.querySelectorAll('.detail-item')].filter(el => el.scrollWidth > el.clientWidth + 1).length };
    });
    console.log(theme, width, metrics);
    if (process.env.SCREENSHOT_DIR) await page.screenshot({ path: process.env.SCREENSHOT_DIR + '/details-' + theme + '.png' });
    assert.ok(Object.values(metrics).every(amount => amount < 1), 'All overview fields and close button fit horizontally');
    assert.equal(await overview.getByText(tracker, { exact: false }).count(), 1);
    const heading = page.locator('.drawer-head h2');
    if (await heading.evaluate(el => el.scrollHeight > el.clientHeight + 1)) {
      assert.equal(await heading.getAttribute('tabindex'), '0');
      await heading.press('End');
      await page.waitForFunction(() => document.querySelector('.drawer-head h2').scrollTop > 0);
    }
    for (const [label, value] of [['Copy download path', path], ['Copy info hash', hash]]) {
      await overview.getByRole('button', { name: label, exact: true }).click();
      assert.equal(await page.evaluate(() => window.copied), value);
    }
    await page.evaluate(() => {
      navigator.clipboard.writeText = async () => { throw new Error('Clipboard unavailable'); };
      document.execCommand = () => false;
    });
    await overview.getByRole('button', { name: 'Copy download path', exact: true }).click();
    await overview.getByText('Select the text to copy it manually.').waitFor();
    await page.getByRole('button', { name: 'Close details', exact: true }).click();
    await page.getByRole('button', { name: /^Actions for / }).first().click();
    await page.getByRole('button', { name: 'Rename…', exact: true }).click();
    const modal = page.getByRole('dialog', { name: 'Rename folder', exact: true });
    const input = modal.getByRole('textbox');
    const submit = modal.getByRole('button', { name: 'Rename', exact: true });
    await input.fill('bad/name');
    await submit.click();
    await modal.getByRole('alert').getByText(/without folder separators/).waitFor();
    assert.equal(await input.getAttribute('aria-invalid'), 'true');
    const draft = 'Edited by this browser — 2026';
    await input.fill(draft);
    assert.equal(await modal.getByRole('alert').count(), 0);
    folder = 'Renamed by another browser';
    await submit.click();
    await modal.getByRole('alert').getByText(/name changed in Deluge/).waitFor();
    assert.equal(await input.inputValue(), folder);
    assert.deepEqual(writes, []);
    if (process.env.SCREENSHOT_DIR) await page.screenshot({ path: process.env.SCREENSHOT_DIR + '/rename-' + theme + '.png' });
    await modal.getByRole('button', { name: 'Restore my draft' }).click();
    assert.equal(await input.inputValue(), draft);
    assert.equal(await input.evaluate(el => document.activeElement === el), true);
    assert.deepEqual(writes, [], 'Restoring a draft does not send it');
    await submit.click();
    await modal.waitFor({ state: 'hidden' });
    assert.deepEqual(writes, [[hash, 'Renamed by another browser/', draft + '/']]);
    assert.deepEqual(errors, []);
    await page.close();
  }
} finally { await browser.close(); }
