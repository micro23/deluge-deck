import assert from 'node:assert/strict';
import { launchVerificationBrowser } from './verification-browser.mjs';
import { settleLibrary } from './settle-library.mjs';

const origin = process.env.DECK_PREVIEW_URL || 'http://127.0.0.1:8118';
assert.equal((await fetch(origin + '/api/health').then(response => response.json())).mode, 'demo');
const browser = await launchVerificationBrowser();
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
    const palette = page.getByRole('dialog', { name:'Command palette' });
    const focused = selector => palette.locator(selector).evaluate(el => el === document.activeElement);
    await query.press('ArrowUp');
    assert.ok(await focused('.command-help summary'), 'Arrow navigation must include search tips');
    await query.fill('sort');
    await query.press('ArrowDown');
    assert.ok(await focused('.library-sort summary'), 'Do not skip Sort library for a similarly named torrent');
    await query.press('Enter');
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
    const search = page.getByRole('textbox', { name:'Search torrents', exact:true });
    await page.keyboard.press('Control+k');
    await query.fill('state:downloading');
    await query.press('Control+Enter');
    await palette.waitFor({state:'hidden'});
    await page.waitForFunction(() => document.activeElement?.getAttribute('aria-label') === 'Search torrents');
    assert.equal(await search.inputValue(), 'state:downloading');
    assert.equal(await order(), 'ABC');
    await search.press('ArrowDown');
    await page.waitForFunction(() => document.activeElement?.closest('[data-virtual-hash]')?.dataset.virtualHash === 'A');
    await page.keyboard.press('Control+k');
    await query.fill('sort');
    await query.press('Enter');
    await select('Sort by').selectOption('name');
    await select('Primary sort direction').selectOption('-1');
    await page.keyboard.press('Escape');
    await palette.waitFor({state:'hidden'});
    assert.equal(await search.inputValue(), 'state:downloading');
    assert.equal(await order(), 'CBA');
    await page.keyboard.press('Control+k');
    await query.fill('name:"Transfer B"');
    await query.press('Meta+Enter');
    await palette.waitFor({state:'hidden'});
    assert.equal(await search.inputValue(), 'name:"Transfer B"');
    assert.equal(await order(), 'B');
    assert.deepEqual(errors, []);
    await page.close();
    console.log('Verified ' + theme + ' live tie sorting, keyboard, selection, reload and 320px controls.');
  }
  // Reversing the order unmounts the opener in a windowed library. The
  // palette must restore the original control, not the row at its old index.
  const page = await browser.newPage({ viewport:{width:1200,height:800}, reducedMotion:'reduce' });
  page.setDefaultTimeout(6000);
  await page.addInitScript(() => localStorage.setItem('deck-theme','forest'));
  const torrents = Object.fromEntries(Array.from({length:500}, (_,i) => ['entry-' + i, {
    name:'Field recording ' + i, queue:i, state:'Downloading', download_payload_rate:i * 1000, total_size:1e6,
  }]));
  await page.route('**/api/torrents', route => route.fulfill({ json:{ torrents, stats:{}, connected:true } }));
  await page.goto(origin);
  const first = page.locator('[data-virtual-hash="entry-0"] .torrent-open');
  await first.focus();
  await page.keyboard.press('Control+k');
  const query = page.getByRole('textbox',{ name:'Command search' });
  await query.fill('sort');
  await query.press('Enter');
  await page.getByRole('combobox',{ name:'Sort by', exact:true }).selectOption('download_payload_rate');
  await first.waitFor({state:'detached'});
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => document.activeElement?.matches('[data-virtual-hash="entry-0"] .torrent-open'));
  await settleLibrary(page);
  assert.ok(await first.evaluate(el => {
    const rect = el.getBoundingClientRect();
    return rect.top >= 0 && rect.bottom <= Math.min(innerHeight, el.closest('.table-shell').getBoundingClientRect().bottom);
  }), 'Restored row must be visible after sorting');
  await page.keyboard.press('Control+k');
  await query.fill('recording');
  await query.press('Control+Enter');
  await page.waitForFunction(() => document.activeElement?.getAttribute('aria-label') === 'Search torrents');
  await page.keyboard.press('ArrowDown');
  await page.waitForFunction(() => document.activeElement?.matches('[data-virtual-hash="entry-499"] .torrent-open'));
  await page.close();
  console.log('Verified keyboard return across 500 re-sorted transfers and full-library search beyond the preview.');
} finally { await browser.close(); }
