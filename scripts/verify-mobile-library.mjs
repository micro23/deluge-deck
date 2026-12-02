import assert from 'node:assert/strict';
import { chromium, firefox, webkit } from 'playwright';

const origin = process.env.DECK_PREVIEW_URL || 'http://127.0.0.1:8118';
const health = await fetch(`${origin}/api/health`).then(response => response.json());
assert.equal(health.mode, 'demo', 'Use the fictional demo library');
const engine = process.env.DECK_BROWSER || 'chromium';
const browserType = { chromium, firefox, webkit }[engine];
assert.ok(browserType, 'Choose chromium, firefox, or webkit');
const browser = await browserType.launch(engine === 'chromium' ? { channel: 'chrome' } : {});
try {
  for (const theme of ['darkhand', 'terminal', 'matrix', 'dark', 'light', 'ocean', 'forest', 'sunset', 'independence']) {
    const page = await browser.newPage({ hasTouch: true, isMobile: engine !== 'firefox', reducedMotion: 'reduce' });
    await page.addInitScript(theme => localStorage.setItem('deck-theme', theme), theme);
    for (const [width, height] of [[320, 568], [390, 844], [844, 390]]) {
      const size = `${theme} ${width}×${height}`;
      await page.setViewportSize({ width, height });
      await page.goto(origin);
      const first = page.locator('.mobile-transfer').first();
      await first.waitFor();
      await page.waitForFunction(theme => document.querySelector('style[data-deluge-deck="true"]')?.dataset.theme === theme, theme);
      await page.evaluate(() => document.fonts.ready);
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), `${size}: page fits`);
      const row = await first.boundingBox();
      const add = await page.locator('.mobile-add-torrent').boundingBox();
      assert.ok(add.y + add.height <= row.y && add.y + add.height <= height, `${size}: Add is reachable ahead of the list`);
      if (width > height) assert.ok(row.y + row.height <= height, `${size}: first transfer fits above the fold`);
      const targets = await first.locator('.mobile-row-select,.mobile-row-menu').evaluateAll(nodes => nodes.map(node => {
        const { width, height } = node.getBoundingClientRect();
        return Math.min(width, height);
      }));
      assert.ok(targets.every(size => size >= 44), `${size}: row actions support touch`);

      if (width > height) {
        await first.getByRole('button', { name: /^Actions for / }).tap();
        const menu = page.getByRole('dialog', { name: /^Actions for / });
        assert.ok(await menu.evaluate(el => el.scrollHeight <= el.clientHeight + 1),
          `${size}: every torrent action fits in the landscape menu`);
        await menu.getByRole('button', { name: 'Close torrent actions' }).tap();
        await page.getByRole('textbox', { name: 'Search torrents' }).fill('no fixture torrent matches');
        const clear = page.locator('.library-empty').getByRole('button', { name: 'Clear search' });
        const box = await clear.boundingBox();
        assert.ok(box.y >= 0 && box.y + box.height <= height, `${size}: empty-state recovery stays visible`);
        await clear.tap();
      }
      if (theme === 'independence' && width < height) {
        const labelsFit = await page.locator('.stat-card:nth-child(n+3)').evaluateAll(cards =>
          cards.every(card => {
            const box = card.getBoundingClientRect();
            const text = card.querySelector('strong').parentElement.getBoundingClientRect();
            return text.top >= box.top + 2 && text.bottom <= box.bottom - 2;
          }));
        assert.ok(labelsFit, `${size}: connection and library labels fit inside their frames`);
      }

      if (theme === 'forest' && width < height) {
        const cards = await page.locator('.stat-card').evaluateAll(cards => cards.map(card => {
          const box = card.getBoundingClientRect();
          const value = card.querySelector('strong');
          const before = value.textContent;
          value.textContent = '999.9 MB/s';
          const icon = card.querySelector('.stat-icon').getBoundingClientRect();
          const text = value.getBoundingClientRect();
          const fits = icon.top >= box.top && icon.bottom <= box.bottom && icon.right <= text.left
            && text.right <= box.right && !card.querySelector('.stat-spark').getBoundingClientRect().height;
          value.textContent = before;
          return { fits, height: box.height };
        }));
        assert.ok(cards.length === 4 && cards.every(card => card.fits && card.height === cards[0].height),
          `${size}: Forest icons and long metrics fit in equal cards`);
      }

      if (width === 320) {
        await first.getByRole('checkbox').check();
        const actions = await page.locator('.bulk-actions button').evaluateAll(nodes => nodes.map(node => {
          const rect = node.getBoundingClientRect();
          return rect.left >= 0 && rect.right <= innerWidth && rect.width >= 44 && rect.height >= 44
            && parseFloat(getComputedStyle(node).fontSize) >= 11;
        }));
        assert.equal(actions.length, 4);
        assert.ok(actions.every(Boolean), `${size}: the four bulk actions have visible labels and fit the viewport`);
      }
    }
    await page.setViewportSize({ width: 820, height: 1180 });
    await page.locator('.table-shell tr[data-virtual-index]').first().waitFor();
    // Rotation mounts the desktop table. Its fonts and ResizeObserver update
    // the column widths asynchronously, so check all final geometry together.
    await page.waitForFunction(() => {
      const shell = document.querySelector('.table-shell');
      const headers = shell.querySelectorAll('th:is([data-column="ratio"],[data-column="seeds"],[data-column="peers"]) .sort-button');
      return document.fonts.status === 'loaded' && shell.scrollWidth <= shell.clientWidth + 1
        && headers.length === 3 && [...headers].every(button => {
          const range = document.createRange();
          range.selectNodeContents(button);
          return range.getClientRects().length === 1;
        });
    }, null, { timeout: 5000 });
    await page.close();
    console.log(`PASS ${theme}: small phones, short landscape, and tablet columns`);
  }
} finally {
  await browser.close();
}
