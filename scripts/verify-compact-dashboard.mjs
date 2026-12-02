import assert from 'node:assert/strict';
import { chromium, firefox, webkit } from 'playwright';
import { THEMES } from '../src/app/themes.js';

const origin = process.env.DECK_PREVIEW_URL || 'http://127.0.0.1:8118';
assert.equal((await fetch(origin + '/api/health').then(r => r.json())).mode, 'demo');
const engine = { chromium, firefox, webkit }[process.env.DECK_BROWSER || 'chromium'];
assert.ok(engine, 'Use chromium, firefox, or webkit');
const themes = process.env.DECK_VERIFY_THEMES?.split(',') || THEMES.map(([id]) => id);
assert.ok(themes.every(id => THEMES.some(([theme]) => theme === id)));
const browser = await engine.launch(engine === chromium ? { channel: 'chrome' } : {});
const sizes = [[1280, 620], [1024, 575], [820, 580], [1600, 900]];

try {
  for (const id of themes) {
    const page = await browser.newPage({ reducedMotion: 'reduce' });
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.addInitScript(theme => localStorage.setItem('deck-theme', theme), id);
    for (const [width, height] of sizes) {
      const size = `${id} ${width}×${height}`;
      await page.setViewportSize({ width, height });
      await page.goto(origin);
      await page.locator('tr[data-virtual-index]').first().waitFor();
      await page.evaluate(() => document.fonts.ready);
      await page.waitForFunction(() => {
        const shell = document.querySelector('.table-shell');
        const row = shell?.querySelector('tr[data-virtual-index]')?.getBoundingClientRect();
        return row && row.y >= 0 && row.bottom <= innerHeight && shell.scrollWidth <= shell.clientWidth + 1;
      }, null, { timeout: 5000 }).catch(() => assert.fail(`${size} clips the first transfer or enabled columns`));
      const visible = selector => page.locator(selector).filter({ visible:true }).first();
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), `${size} viewport fits`);
      assert.ok(await page.locator('.table-shell').evaluate(el => el.scrollWidth <= el.clientWidth + 1), `${size} all enabled columns fit`);
      const search = await visible('.search-wrap input').boundingBox();
      assert.ok(search && search.width > 80, `${size} usable search field`);
      await page.getByRole('button', { name: 'Find torrents and commands' }).click({ trial: true, timeout: 3000 });
      const fits = await page.locator('.workspace .stat-card').evaluateAll(cards => cards.filter(card =>
        card.getBoundingClientRect().height).every(card => {
        const value = card.querySelector('strong');
        const before = value.textContent;
        if (['Download', 'Upload'].includes(card.querySelector('span').textContent)) value.textContent = '999.9 MB/s';
        const rect = card.getBoundingClientRect(), text = value.getBoundingClientRect();
        const fits = text.left >= rect.left - 1 && text.right <= rect.right + 1
          && text.top >= rect.top - 1 && text.bottom <= rect.bottom + 1;
        value.textContent = before;
        return fits;
      }));
      assert.ok(fits, `${size} telemetry values fit`);
      if (id === 'matrix') {
        const filters = page.getByRole('group', { name: 'Filter the Matrix feed' });
        const downloading = filters.getByRole('button', { name: '1 Downloading' });
        await downloading.click();
        await page.waitForFunction(() => document.querySelectorAll('tr[data-virtual-index]').length === 1);
        assert.equal(await downloading.getAttribute('aria-pressed'), 'true');
        await downloading.click();
        await page.waitForFunction(() => document.querySelectorAll('tr[data-virtual-index]').length === 4);
      }
    }
    assert.deepEqual(errors, []);
    console.log(`Verified ${id} at three short desktop sizes and full size.`);
    await page.close();
  }
} finally {
  await browser.close();
}
