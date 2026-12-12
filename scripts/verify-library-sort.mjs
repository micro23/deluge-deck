import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { chromiumOptions } from './chromium-options.mjs';
import { settleLibrary } from './settle-library.mjs';

const origin = process.env.DECK_PREVIEW_URL || 'http://127.0.0.1:8118';
assert.equal((await fetch(origin + '/api/health').then(response => response.json())).mode, 'demo');
const browser = await chromium.launch(chromiumOptions);
try {
  for (const theme of ['forest', 'light', 'terminal', 'darkhand']) {
    const page = await browser.newPage({ viewport: { width: 1040, height: 670 }, reducedMotion: 'reduce' });
    const errors = [];
    page.setDefaultTimeout(5000);
    page.on('pageerror', e => errors.push(e.message));
    await page.addInitScript(theme => localStorage.setItem('deck-theme', theme), theme);
    const torrents = Object.fromEntries(['A','B','C','D','E'].map((hash, i) => [hash, {
      name: 'Transfer ' + hash + (i === 1 ? ' sort' : ''), queue: i, progress: 50, total_size: 4000,
      state: i > 2 ? 'Seeding' : 'Downloading',
      download_payload_rate: [10, 25, null, 35, 75][i],
    }]));
    await page.route('**/api/torrents', route => route.fulfill({ json: { torrents, stats: {}, connected: true } }));
    const order = () => page.locator('[data-virtual-hash]').evaluateAll(rows => rows.map(row => row.dataset.virtualHash).join(''));
    const heading = key => page.locator('th[data-column="' + key + '"] .sort-button');
    const check = page.getByRole('checkbox', { name:'Select Transfer A', exact:true });
    await page.goto(origin);
    await check.check();
    await heading('state').click();
    await heading('download').click({ modifiers:['Shift'] });
    assert.equal(await order(), 'BACED');
    await heading('download').press('Shift+Enter');
    assert.equal(await order(), 'ABCDE');
    assert.equal(await check.isChecked(), true);
    await heading('state').press('Shift+Enter');
    assert.match(await heading('state').getAttribute('title'), /another heading/);
    await heading('download').press('Shift+Enter');
    assert.equal(await order(), 'BACED');
    torrents.A.download_payload_rate = 50;
    await page.keyboard.press('Control+k');
    await page.getByRole('button', { name:'Refresh torrents', exact:true }).click();
    await page.waitForFunction(() => document.querySelector('[data-virtual-hash]')?.dataset.virtualHash === 'A');
    assert.equal(await order(), 'ABCED');
    assert.equal(await check.isChecked(), true);
    await page.reload();
    await check.waitFor();
    assert.equal(await order(), 'ABCED');
    await page.setViewportSize({width:320, height:568});
    await page.locator('.mobile-transfer').first().waitFor();
    await settleLibrary(page);
    await page.getByRole('button', { name:'Find torrents and commands' }).click();
    const query = page.getByRole('textbox', { name:'Command search' });
    await query.fill('sort');
    await query.press('Enter');
    const palette = page.getByRole('dialog', { name:'Command palette' });
    const select = label => palette.getByRole('combobox', { name:label, exact:true });
    assert.equal(await select('Sort by').inputValue(), 'state');
    assert.equal(await select('Then by').inputValue(), 'download_payload_rate');
    assert.ok(await select('Sort by').evaluate(el => el === document.activeElement));
    assert.ok(await page.locator('.library-sort').evaluate(el => el.scrollWidth <= el.clientWidth + 1));
    if (process.env.SCREENSHOT_DIR) await page.screenshot({path:process.env.SCREENSHOT_DIR+'/'+theme+'-sort.png'});
    await select('Then by').selectOption('name');
    await select('Second sort direction').selectOption('-1');
    assert.equal(await order(), 'CBAED');
    await select('Then by').selectOption('');
    assert.equal(await order(), 'ABCDE');
    assert.equal(await select('Second sort direction').isDisabled(), true);
    await page.keyboard.press('Escape');
    await page.getByRole('combobox',{name:'Sort torrents'}).selectOption('download_payload_rate');
    assert.equal(await order(), 'EADBC');
    assert.deepEqual(errors, []);
    await page.close();
    console.log('Verified ' + theme + ' live tie sorting, keyboard, selection, reload and 320px controls.');
  }
} finally { await browser.close(); }
