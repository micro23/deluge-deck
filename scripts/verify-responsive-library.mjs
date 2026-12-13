import assert from 'node:assert/strict';
import { launchVerificationBrowser } from './verification-browser.mjs';
import { settleLibrary } from './settle-library.mjs';
import { tableStorageKey } from '../src/app/terminal-theme.js';

const origin = process.env.DECK_PREVIEW_URL || 'http://127.0.0.1:8118';
assert.equal((await fetch(origin + '/api/health').then(r => r.json())).mode, 'demo');
const browser = await launchVerificationBrowser();
const torrents = Object.fromEntries(Array.from({length:500}, (_,i) => ['h' + i,{
  name:['Coastal archive · Camera originals', 'City sounds · Live recording', 'Restoration project'][i] || 'Recording ' + i,
  queue:i, state:i === 1 ? 'Seeding' : 'Downloading', progress:i === 1 ? 100 : 35,
  download_payload_rate:1800000, upload_payload_rate:256000, total_size:4300000000, ratio:1.5,
  max_download_speed:[1024,-1,null][i % 3], max_upload_speed:256,
  stop_at_ratio:i % 2 === 0, stop_ratio:2.5, completed_time:i === 1 ? 1718112000 : 0,
}]));
const body = JSON.stringify({connected:true, stats:{}, torrents});
try {
  for (const theme of ['forest','darkhand','terminal','light']) {
    const page = await browser.newPage({viewport:{width:1750,height:880},reducedMotion:'reduce'});
    page.setDefaultTimeout(6000);
    await page.addInitScript(t => localStorage.setItem('deck-theme',t),theme);
    await page.route('**/api/torrents',r => r.fulfill({body,contentType:'application/json'}));
    const shell = page.locator('.table-shell');
    const button = name => page.getByRole('button',{name,exact:true});
    const handle = key => shell.locator('th[data-column="' + key + '"] [role="separator"]');
    const width = async key => Number(await handle(key).getAttribute('aria-valuenow'));
    const saved = () => page.evaluate(key => localStorage.getItem(key), tableStorageKey(theme,'banded-widths'));
    // WebKit can reclaim scrollbar space after a reload. Compare the share
    // of the available data area, and check the exact stored values as well.
    const dataWidth = () => shell.evaluate(el => {
      const table = el.querySelector('table');
      const style = getComputedStyle(table);
      return table.getBoundingClientRect().width - parseFloat(style.getPropertyValue('--check-width'))
        - parseFloat(style.getPropertyValue('--actions-width'));
    });
    const size = async width => {
      await page.setViewportSize({width,height:880});
      await settleLibrary(page);
    };
    const load = async () => {
      await page.goto(origin);
      await page.locator('tr[data-virtual-index="0"]').waitFor();
      await settleLibrary(page);
    };
    await load();
    assert.equal(await shell.locator('th[data-column="downloadLimit"]').count(),0);
    assert.equal(await shell.evaluate(el => el.classList.contains('banded-columns')),false);
    await handle('name').press('ArrowLeft');
    const wide = await width('name');
    await size(820);
    const paired = await handle('state').evaluate(el => {
      const rect = el.closest('th').getBoundingClientRect();
      return [...el.closest('thead').querySelectorAll('th[data-column]')].find(th => {
        const other = th.getBoundingClientRect();
        return other.top >= rect.bottom - 1 && Math.abs(rect.left - other.left) < 1;
      })?.dataset.column;
    });
    assert.ok(paired,theme + ' must have a shared divider');
    const before = await width('state');
    await handle(paired).press('ArrowRight');
    await settleLibrary(page);
    const narrow = await width('state');
    const savedWidths = await saved();
    const available = await dataWidth();
    const [profile] = Object.values(JSON.parse(savedWidths));
    assert.ok(profile.state > before && profile.state === profile[paired]);
    assert.ok(narrow > before + 4);
    assert.equal(await width(paired),narrow);
    await size(1750);
    assert.equal(await width('name'),wide,theme + ' must keep the wide name column');
    await size(820);
    assert.equal(await width('state'),narrow);
    await load();
    assert.equal(await saved(),savedWidths);
    const afterReload = await dataWidth();
    assert.ok(Math.abs(await width('state') - narrow * afterReload / available) <= 1);
    await button('Choose visible columns').click();
    await button('All columns').click();
    await button('Done').click();
    await settleLibrary(page);
    const cell = (row,key) => page.locator('tr[data-virtual-index="' + row + '"] td[data-column="' + key + '"]');
    assert.equal(await cell(0,'downloadLimit').textContent(),'1.0 MB/s');
    assert.equal(await cell(1,'downloadLimit').textContent(),'∞');
    assert.equal(await cell(2,'downloadLimit').textContent(),'—');
    assert.equal(await cell(0,'uploadLimit').textContent(),'256.0 KB/s');
    assert.equal(await cell(0,'ratioLimit').textContent(),'2.50');
    assert.equal(await cell(1,'ratioLimit').textContent(),'Off');
    assert.equal(await cell(0,'finished').textContent(),'—');
    assert.notEqual(await cell(1,'finished').textContent(),'—');
    if (process.env.SCREENSHOT_DIR)
      await shell.screenshot({path:process.env.SCREENSHOT_DIR + '/limits-' + theme + '.png'});
    const sortBy = key => shell.locator('th[data-column="' + key + '"] .sort-button').click();
    const firstHash = () => shell.locator('tr[data-virtual-index="0"]').getAttribute('data-virtual-hash');
    await sortBy('finished');
    assert.equal(await firstHash(),'h1','The only completed transfer should come first');
    await sortBy('finished');
    assert.equal(await firstHash(),'h1','Missing completion dates must stay last in both directions');
    await sortBy('downloadLimit');
    const firstLimit = await cell(0,'downloadLimit').textContent();
    await sortBy('downloadLimit');
    assert.deepEqual(new Set([firstLimit,await cell(0,'downloadLimit').textContent()]),new Set(['∞','1.0 MB/s']));
    await sortBy('queue');
    assert.equal(await firstHash(),'h0');
    await button('Choose visible columns').click();
    await button('Reset layout').click();
    await settleLibrary(page);
    assert.equal(await saved(),'{}');
    assert.ok(await width('state') < narrow);
    await button('Undo reset').click();
    await button('Done').click();
    await settleLibrary(page);
    assert.equal(await saved(),savedWidths);
    await size(1750);
    await shell.evaluate(el => { el.scrollTop = el.scrollHeight * .45; });
    await settleLibrary(page);
    const first = () => shell.evaluate(el => {
      const top = el.querySelector('th').getBoundingClientRect().bottom;
      return [...el.querySelectorAll('tr[data-virtual-index]')].find(row =>
        row.getBoundingClientRect().bottom > top + 1)?.dataset.virtualHash;
    });
    const anchor = await first();
    assert.ok(anchor && Number(anchor.slice(1)) > 100);
    await size(820);
    assert.equal(await first(),anchor,theme + ' must keep the same transfer below the new heading');
    await shell.evaluate(el => {
      el.style.setProperty('min-height','0','important');
      el.style.setProperty('max-height','100px','important');
      el.style.setProperty('height','100px','important');
    });
    await page.locator('.table-shell[data-crowded-header]').waitFor();
    await settleLibrary(page);
    assert.ok(await shell.evaluate(el => el.querySelector('thead').getBoundingClientRect().bottom <= el.getBoundingClientRect().top));
    await page.close();
    console.log('PASS',theme,'shared dividers, wide and narrow storage, limits, reset and scroll anchoring');
  }
} finally { await browser.close(); }
