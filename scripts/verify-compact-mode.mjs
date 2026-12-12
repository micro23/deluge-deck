import assert from 'node:assert/strict';
import { launchVerificationBrowser } from './verification-browser.mjs';
import { settleLibrary } from './settle-library.mjs';
import { selectionFits } from './selection-fits.mjs';
import { THEMES } from '../src/app/themes.js';

const origin = process.env.DECK_PREVIEW_URL || 'http://127.0.0.1:8118';
assert.equal((await fetch(origin + '/api/health').then(r => r.json())).mode, 'demo');
const selected = process.env.DECK_VERIFY_THEMES?.split(',');
if (selected) assert.ok(selected.every(id => THEMES.some(([theme]) => id === theme)));
const browser = await launchVerificationBrowser();
const problems = [];
const torrents = Object.fromEntries(Array.from({length:32}, (_,i) => ['h'+i, {
  name:'Field recording ' + (i + 1), state:'Downloading', total_size:4600000000,
  queue:i, progress:68.4, download_payload_rate:18350080, upload_payload_rate:1430000, eta:790,
}]));
const body = JSON.stringify({connected:true, torrents, stats:{download_rate:18350080,upload_rate:1430000}});
async function measure(page) {
  await settleLibrary(page);
  return page.evaluate(() => {
    const panel = document.querySelector('.table-shell')?.getBoundingClientRect();
    const first = document.querySelector('[data-virtual-index="0"]').getBoundingClientRect();
    const search = document.querySelector('.search-wrap');
    const bounds = search.getBoundingClientRect();
    // Halloween decorates the outside of the field with a cat. Measure the actual controls.
    const controls = [...search.querySelectorAll('input,button')].map(el => el.getBoundingClientRect()).filter(rect => rect.width);
    const input = search.querySelector('input').getBoundingClientRect();
    const restore = document.querySelector('.restore-dashboard, .dh-switches button[title="Restore dashboard"]');
    const icon = restore?.getBoundingClientRect();
    return {
      available:Math.round(Math.min(innerHeight,panel?.bottom ?? innerHeight) - first.top),
      overflow:Math.max(document.documentElement.scrollWidth - innerWidth,
        ...controls.flatMap(rect => [bounds.left - rect.left, rect.right - bounds.right])),
      reachable:Boolean(restore && icon.width >= 20 && (icon.right <= input.left + 1 || icon.bottom <= input.top || !search.contains(restore)) &&
        restore.contains(document.elementFromPoint(icon.x + icon.width/2, icon.y + icon.height/2))),
      input:Math.round(input.width),
    };
  });
}
try {
  for (const [theme] of THEMES) {
    if (selected && !selected.includes(theme)) continue;
    const page = await browser.newPage({viewport:{width:1280,height:800}, reducedMotion:'reduce'});
    page.setDefaultTimeout(6000);
    page.on('pageerror',e => problems.push([theme,e.message]));
    await page.addInitScript(theme => localStorage.setItem('deck-theme',theme),theme);
    await page.route('**/api/torrents',route => route.fulfill({body,contentType:'application/json'}));
    await page.goto(origin);
    await page.locator('tr[data-virtual-index="0"]').waitFor();
    const before = await measure(page);
    const search = page.getByRole('textbox',{name:'Search torrents',exact:true});
    await search.fill('Field');
    await page.locator('tr[data-virtual-index="0"] input').check();
    await page.keyboard.press('Control+k');
    await page.getByRole('button',{name:'Compact dashboard',exact:true}).click();
    await page.locator('[data-compact-dashboard]').waitFor();
    assert.ok(await page.locator('tr[data-virtual-index="0"] input').isChecked());
    assert.equal(await search.inputValue(),'Field');
    await page.locator('tr[data-virtual-index="0"] input').uncheck();
    await search.fill('');
    const after = await measure(page);
    console.log(theme, before.available, after.available);
    if (after.available < before.available + 20) problems.push([theme,'no extra space', before, after]);
    await page.reload();
    await page.locator('[data-compact-dashboard]').waitFor();
    await page.locator('.torrent-open').first().press('Control+a');
    await page.getByRole('button',{name:'Clear selection of 32 torrents'}).waitFor();
    for (const [width,height] of [[1280,800],[820,620],[390,844],[320,568],[820,380]]) {
      await page.setViewportSize({width,height});
      await page.locator(width < 760 || height < 510 ? '.mobile-transfer-open' : '.torrent-open').first().waitFor();
      await search.fill('Field');
      const box = await measure(page);
      if (!await selectionFits(page)) problems.push([theme,width,height,'selected transfer toolbar']);
      if (box.overflow > 1 || !box.reachable || box.input < 48) problems.push([theme,width,height,box]);
      await search.fill('');
      if (process.env.SCREENSHOT_DIR) await page.screenshot({path:process.env.SCREENSHOT_DIR+'/'+theme+'-compact-'+width+'-'+height+'.png'});
    }
    const restore = page.getByRole('button',{name:/restore dashboard/i});
    await restore.press('Enter');
    assert.equal(await page.locator('[data-compact-dashboard]').count(),0);
    assert.ok(await search.evaluate(el=>el===document.activeElement));
    assert.equal(await page.evaluate(()=>localStorage.getItem('deck-compact-dashboard')),null);
    await page.keyboard.press('Control+k');
    await page.getByRole('button',{name:'Compact dashboard',exact:true}).click();
    await restore.click();
    assert.equal(await page.locator('[data-compact-dashboard]').count(),0);
    assert.ok(await search.evaluate(el=>el!==document.activeElement),'Pointer restore should not open the phone keyboard');
    await page.close();
  }
  for (const problem of problems) console.log(JSON.stringify(problem));
  assert.equal(problems.length,0,'Compact dashboard regressions');
} finally { await browser.close(); }
