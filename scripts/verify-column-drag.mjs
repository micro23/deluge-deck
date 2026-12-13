import assert from 'node:assert/strict';
import { launchVerificationBrowser } from './verification-browser.mjs';
import { settleLibrary } from './settle-library.mjs';
import { tableStorageKey } from '../src/app/terminal-theme.js';

const origin = process.env.DECK_PREVIEW_URL || 'http://127.0.0.1:8118';
assert.equal((await fetch(origin + '/api/health').then(response => response.json())).mode, 'demo');
const browser = await launchVerificationBrowser();
try {
  for (const [theme, width] of [['forest', 1140], ['darkhand', 900], ['terminal', 1440], ['light', 761]]) {
    const context = await browser.newContext({ viewport: { width, height: 860 }, reducedMotion: 'reduce' });
    const page = await context.newPage();
    const other = await context.newPage();
    const keys = ['widths','banded-widths'].map(setting => tableStorageKey(theme, setting));
    const errors = [];
    const separator = tab => tab.getByRole('separator', { name: 'Resize State column' });
    const current = async tab => Number(await separator(tab).getAttribute('aria-valuenow'));
    const read = () => page.evaluate(keys => JSON.stringify(keys.map(key => localStorage.getItem(key))), keys);
    for (const tab of [other, page]) {
      tab.setDefaultTimeout(4000);
      tab.on('pageerror', e => errors.push(e.message));
      await tab.addInitScript(theme => localStorage.setItem('deck-theme', theme), theme);
      await tab.goto(origin);
      await tab.locator('tr[data-virtual-index]').first().waitFor();
      await settleLibrary(tab);
    }
    await page.bringToFront();
    const original = await read();
    const before = await current(page);
    const handle = separator(page);
    const dx = Number(await handle.getAttribute('aria-valuemax')) > before + 15 ? 18 : -18;
    const drag = async () => {
      await settleLibrary(page);
      await handle.hover();
      const rect = await handle.boundingBox();
      const point = [rect.x + rect.width / 2, rect.y + rect.height / 2];
      await page.mouse.move(...point);
      await page.mouse.down();
      await page.mouse.move(point[0] + dx, point[1] + 15, { steps: 5 });
      await page.waitForFunction(before => Math.abs(Number(document.querySelector('[aria-label="Resize State column"]').getAttribute('aria-valuenow')) - before) >= 5, before);
      assert.equal(await read(), original, 'A preview must not overwrite saved widths');
      assert.equal(await current(other), before);
    };
    await drag();
    await page.keyboard.press('Escape');
    await page.mouse.up();
    assert.equal(await current(page), before);
    assert.equal(await read(), original);
    if (theme === 'darkhand') {
      await drag();
      await page.setViewportSize({width:1750,height:860});
      await settleLibrary(page);
      await page.mouse.up();
      assert.equal(await read(), original, 'Changing divider groups must cancel a pending drag');
      await page.setViewportSize({width,height:860});
      await settleLibrary(page);
      assert.equal(await current(page), before);
    }
    await drag();
    await page.mouse.up();
    const after = await current(page);
    assert.ok(Math.abs(after - before) >= 5);
    await other.waitForFunction(after => Number(document.querySelector('[aria-label="Resize State column"]').getAttribute('aria-valuenow')) === after, after);
    assert.notEqual(await read(), original);
    await page.reload();
    await page.locator('tr[data-virtual-index]').first().waitFor();
    await page.waitForFunction(after => Number(document.querySelector('[aria-label="Resize State column"]').getAttribute('aria-valuenow')) === after, after);
    assert.deepEqual(errors, []);
    console.log(theme, width, 'preview, Escape, release, shared tab and reload passed');
    await context.close();
  }
} finally { await browser.close(); }
