// A bulk action toolbar should never be the last thing a keyboard user sees
// when jumping to the final transfer. Cover both sides of virtualization.
import assert from 'node:assert/strict';
import { launchVerificationBrowser } from './verification-browser.mjs';
import { settleLibrary } from './settle-library.mjs';
import { selectionFits } from './selection-fits.mjs';
import { formatBytes } from '../server/hosted-contracts.mjs';

const origin = process.env.DECK_PREVIEW_URL || 'http://127.0.0.1:8118';
assert.equal((await fetch(origin + '/api/health').then(r => r.json())).mode, 'demo');
const browser = await launchVerificationBrowser();
try {
  for (const [theme, count] of [['forest',135], ['darkhand',135], ['darkhand',5000], ['ocean',500], ['yankees',240]]) {
    const page = await browser.newPage({viewport:{width:1280,height:800}, reducedMotion:'reduce'});
    const errors = [];
    page.setDefaultTimeout(8000);
    page.on('pageerror', e => errors.push(e.message));
    await page.addInitScript(theme => localStorage.setItem('deck-theme', theme), theme);
    const torrents = Object.fromEntries(Array.from({length:count}, (_, i) => ['h' + i, {
      name:'Recording ' + (i+1), queue:i, progress:12.3, download_payload_rate:8238904,
      upload_payload_rate:48915, total_size:345300000, state:'Downloading',
    }]));
    const body = JSON.stringify({connected:true, stats:{}, torrents});
    await page.route('**/api/torrents', route => route.fulfill({body, contentType:'application/json'}));
    await page.goto(origin);
    await page.locator('tr[data-virtual-index="0"] input').check();
    const rates = page.getByRole('group', {name:'Selected transfer speeds'});
    assert.equal(await rates.getByTitle('Combined download speed').textContent(), 'Download 7.9 MB/s');
    assert.equal(await rates.getByTitle('Combined upload speed').textContent(), 'Upload 47.8 KB/s');
    await page.locator('.torrent-open').first().press('Control+a');
    await page.getByRole('button', { name:'Clear selection of ' + count + ' torrents' }).waitFor();
    assert.equal(await rates.getByTitle('Combined download speed').textContent(),
      'Download ' + formatBytes(8238904 * count) + '/s');
    assert.equal(await rates.getByTitle('Combined upload speed').textContent(),
      'Upload ' + formatBytes(48915 * count) + '/s');
    for (const [width,height] of [[1280,800],[820,620],[761,610],[541,670],[390,840],[320,568],[820,380]]) {
      await page.setViewportSize({width,height});
      const open = width < 760 || height < 510 ? '.mobile-transfer-open' : '.torrent-open';
      await page.locator(open).first().waitFor();
      await settleLibrary(page);
      assert.ok(await selectionFits(page), theme + ' selection toolbar at ' + width + '×' + height);
      if (process.env.SCREENSHOT_DIR && count === 135) await page.locator('.bulk-bar').screenshot({
        path:process.env.SCREENSHOT_DIR + '/' + theme + '-selection-' + width + '.png',
      });
      // A selection must survive moving between the desktop and phone lists.
      await page.locator(open).first().press('Home');
      await page.locator('[data-virtual-index="0"] ' + open).press('End');
      const last = page.locator('[data-virtual-index="' + (count-1) + '"]');
      await last.waitFor();
      await settleLibrary(page);
      const { visible, focused, mounted } = await last.evaluate(row => {
        const rect = row.getBoundingClientRect();
        const bar = document.querySelector('.bulk-bar').getBoundingClientRect();
        return {
          visible: rect.top >= -1 && rect.bottom <= Math.min(innerHeight, bar.top) + 1,
          focused: row.contains(document.activeElement),
          mounted: document.querySelectorAll('[data-virtual-index]').length,
        };
      });
      assert.ok(visible && focused, theme + ' at ' + width + '×' + height + ' with ' + count + ' rows');
      if (count > 200) assert.ok(mounted < 80, theme + ' keeps the visible window small');
    }
    assert.deepEqual(errors, []);
    await page.close();
    console.log(theme, count, 'final row clears selection controls on desktop, tablet and phone');
  }
} finally { await browser.close(); }
