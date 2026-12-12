// Use the fictional demo server so these checks never change a real queue.
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { chromiumOptions } from './chromium-options.mjs';

const origin = process.env.DECK_PREVIEW_URL || 'http://127.0.0.1:8118';
assert.equal((await fetch(origin + '/api/health').then(r => r.json())).mode, 'demo');
const browser = await chromium.launch(chromiumOptions);
try {
  for (const theme of ['forest', 'darkhand', 'terminal', 'light', 'yankees']) {
    const page = await browser.newPage({ viewport: { width: 1024, height: 575 }, reducedMotion: 'reduce' });
    page.setDefaultTimeout(5000);
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.addInitScript(theme => localStorage.setItem('deck-theme', theme), theme);
    const button = name => page.getByRole('button', { name, exact: true });
    const search = page.getByRole('textbox', { name: 'Search torrents', exact: true });
    const columns = () => page.locator('thead th[data-column]').evaluateAll(els => els.map(el => el.dataset.column));
    const rows = page.locator('tr[data-virtual-index]');
    const fits = async selector => assert.ok(await page.locator(selector).evaluate(el => {
      const box = el.getBoundingClientRect();
      return box.x >= -1 && box.right <= innerWidth + 1 && box.y >= -1 && box.bottom <= innerHeight + 1 &&
        el.scrollWidth <= el.clientWidth + 1;
    }), theme + ' ' + selector + ' fits');
    await page.goto(origin);
    await rows.first().waitFor();
    const original = await columns();
    const download = page.locator('thead th[data-column="download"]');
    await download.locator('.sort-button').click();
    assert.equal(await download.getAttribute('aria-sort'), 'descending');
    assert.match(await rows.first().textContent(), /Last Signal/);
    await download.locator('.sort-button').click();
    assert.equal(await download.getAttribute('aria-sort'), 'ascending');
    await search.fill('state:downloading eta:<15m');
    assert.equal(await rows.count(), 1);
    await search.press('Escape');
    await button('Choose visible columns').click();
    await button('Essentials').click();
    assert.deepEqual(await columns(), ['name', 'state', 'progress', 'download', 'upload', 'eta']);
    await button('Seeding').click();
    assert.ok((await columns()).includes('uploaded'));
    await fits('.column-chooser-modal');
    await fits('.column-chooser-foot');
    if (process.env.SCREENSHOT_DIR) await page.screenshot({ path: process.env.SCREENSHOT_DIR + '/' + theme + '-columns.png' });
    await button('Undo preset').click();
    assert.deepEqual(await columns(), original);
    await button('Downloading').click();
    await button('Done').click();
    await page.reload();
    await rows.first().waitFor();
    assert.ok((await columns()).includes('queue'));
    await fits('.table-shell');
    await button('Choose visible columns').click();
    await button('Reset layout').click();
    await button('Done').click();
    assert.deepEqual(await columns(), original);
    await search.fill('name:"Last Signal" down:>1MB/s -state:paused');
    await page.waitForFunction(() => document.querySelectorAll('tr[data-virtual-index]').length === 1);
    await search.press('Escape');
    await page.keyboard.press('Control+k');
    await fits('.command-palette');
    await page.getByRole('button', { name: /^Transferring now/ }).click();
    assert.equal(await search.inputValue(), 'is:transferring');
    assert.equal(await rows.count(), 2);
    await page.setViewportSize({ width: 320, height: 568 });
    await page.locator('.mobile-transfer').first().waitFor();
    await button('Find torrents and commands').click();
    await page.getByText('Search tips', { exact: true }).click();
    await fits('.command-palette');
    await fits('.command-list');
    if (process.env.SCREENSHOT_DIR) await page.screenshot({ path: process.env.SCREENSHOT_DIR + '/' + theme + '-finder.png' });
    await page.keyboard.press('Escape');
    await search.fill('state:paused');
    assert.equal(await page.locator('.mobile-transfer').count(), 1);
    assert.deepEqual(errors, []);
    await page.close();
    console.log('Verified library filters and column presets in ' + theme);
  }
} finally {
  await browser.close();
}
