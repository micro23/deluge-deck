// A narrow table uses grid rows. A fixed-height theme rule on a virtual
// spacer can make a list look correct at both ends but blank in between.
import assert from 'node:assert/strict';
import { launchVerificationBrowser } from './verification-browser.mjs';
import { settleLibrary } from './settle-library.mjs';
import { THEMES } from '../src/app/themes.js';

const origin = process.env.DECK_PREVIEW_URL || 'http://127.0.0.1:8118';
assert.equal((await fetch(origin + '/api/health').then(r => r.json())).mode, 'demo');
const selected = process.env.DECK_VERIFY_THEMES?.split(',');
if (selected) assert.ok(selected.every(id => THEMES.some(([theme]) => theme === id)), 'Unknown theme');
const count = 5000;
const torrents = Object.fromEntries(Array.from({length:count}, (_, i) => ['h' + i, {
  name:'Recording ' + (i + 1), queue:i, progress:12.3, download_payload_rate:8238904,
  upload_payload_rate:48915, total_size:345300000, state:'Downloading',
}]));
const body = JSON.stringify({connected:true, stats:{}, torrents});
const browser = await launchVerificationBrowser();
const failures = [];
try {
  for (const [theme] of THEMES) {
    if (selected && !selected.includes(theme)) continue;
    const page = await browser.newPage({viewport:{width:820,height:620}, reducedMotion:'reduce'});
    page.setDefaultTimeout(6000);
    page.on('pageerror', e => failures.push([theme,e.message]));
    await page.addInitScript(theme => localStorage.setItem('deck-theme', theme), theme);
    await page.route('**/api/torrents', route => route.fulfill({body, contentType:'application/json'}));
    await page.goto(origin);
    await page.locator('tr[data-virtual-index="0"] .torrent-open').press('End');
    await page.locator('tr[data-virtual-index="4999"]').waitFor();
    await settleLibrary(page);
    const gaps = await page.locator('.virtual-spacer').evaluateAll(rows => rows.map(row => [
      row.getBoundingClientRect().height, parseFloat(row.cells[0].style.getPropertyValue('--virtual-gap')),
    ]));
    if (!gaps.some(([,expected]) => expected > 100000) || gaps.some(([height,expected]) => Math.abs(height - expected) > 1))
      failures.push([theme, 'spacer heights', gaps]);
    for (const width of [820, 390]) {
      await page.setViewportSize({width, height:width === 820 ? 620 : 820});
      await page.locator(width === 820 ? '.table-shell' : '.mobile-transfer-list').waitFor();
      await settleLibrary(page);
      await page.evaluate(() => {
        const scroller = document.querySelector('.table-shell') || document.scrollingElement;
        scroller.dispatchEvent(new WheelEvent('wheel', {bubbles:true, deltaY:-100}));
        scroller.scrollTop = scroller.scrollHeight / 2;
      });
      await settleLibrary(page);
      const visible = await page.evaluate(() => {
        const top = (document.querySelector('.auto-sized-table thead') || document.querySelector('.topbar'))?.getBoundingClientRect().bottom ?? 0;
        const panel = document.querySelector('.table-shell')?.getBoundingClientRect();
        const rows = [...document.querySelectorAll('[data-virtual-index]')];
        const indexes = rows.filter(row => {
          const rect = row.getBoundingClientRect();
          return rect.bottom > Math.max(top, panel?.top ?? 0) && rect.top < Math.min(innerHeight, panel?.bottom ?? innerHeight);
        }).map(row => Number(row.dataset.virtualIndex));
        return { indexes, mounted:rows.length };
      });
      if (visible.mounted > 80 || !visible.indexes.some(index => index > count * .4 && index < count * .6))
        failures.push([theme, width, 'invalid midpoint', visible]);
    }
    await page.close();
  }
  for (const failure of failures) console.log(JSON.stringify(failure));
  assert.equal(failures.length, 0, 'Broken virtual scroll positions');
  console.log('Verified the middle of 5,000 transfers on tablet and phone.');
} finally { await browser.close(); }
