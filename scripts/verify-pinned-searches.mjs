import assert from 'node:assert/strict';
import { launchVerificationBrowser } from './verification-browser.mjs';
import { THEMES } from '../src/app/themes.js';

const origin = process.env.DECK_PREVIEW_URL || 'http://127.0.0.1:8118';
assert.equal((await fetch(origin + '/api/health').then(r => r.json())).mode, 'demo');
const browser = await launchVerificationBrowser();
try {
  for (const [theme,width,height] of [['forest',1240,740],['terminal',320,568],['light',390,844],['darkhand',820,380]]) {
    const context = await browser.newContext({viewport:{width,height},reducedMotion:'reduce'});
    context.setDefaultTimeout(5500);
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror',e => errors.push(e.message));
    await page.addInitScript(theme => localStorage.setItem('deck-theme',theme),theme);
    const search = page.getByRole('textbox',{name:'Search torrents',exact:true});
    const command = page.getByRole('textbox',{name:'Command search'});
    const open = async () => {
      await page.keyboard.press('Control+k');
      await command.fill('pin');
    };
    const key = 'deck-pinned-searches';
    const saved = () => page.evaluate(key => localStorage.getItem(key),key);
    const pin = page.getByRole('button',{name:/^Pin current search in this browser/});
    const apply = page.getByRole('button',{name:/^Apply pinned search/});
    const remove = page.getByRole('button',{name:/^Unpin /});
    await page.goto(origin);
    await search.fill('is:transferring');
    await open();
    await command.press('Enter');
    assert.ok(await pin.evaluate(el => el === document.activeElement));
    assert.equal(await saved(),null, 'A typed query is never auto-saved');
    await pin.press('Enter');
    await apply.waitFor();
    assert.equal(await apply.getAttribute('aria-label'),'Apply pinned search is:transferring, 2 matches');
    assert.deepEqual(JSON.parse(await saved()),['is:transferring']);
    if (theme === 'forest') {
      // A pin stores the expression, never a snapshot of matching hashes.
      await page.route('**/api/torrents',route => route.fulfill({ json:{
        connected:true, stats:{}, torrents:{ lone:{
          name:'Live session', state:'Seeding', queue:0, upload_payload_rate:1024,
        } },
      } }));
      await page.getByRole('button',{name:'Apply pinned search is:transferring, 1 match',exact:true}).waitFor();
      await page.unroute('**/api/torrents');
    }
    await page.reload();
    await search.waitFor();
    assert.equal(await search.inputValue(),'');
    await open();
    await apply.click();
    assert.equal(await search.inputValue(),'is:transferring');
    assert.equal(await page.locator('[data-virtual-index]').count(),2);
    const long = 'path:"Recordings/' + '東京'.repeat(50) + '" -demo';
    await search.fill(long);
    await open();
    await pin.click();
    await page.getByRole('button',{name:/^Apply pinned search path:.*0 matches/}).waitFor();
    assert.equal(await apply.count(),2);
    assert.equal(await pin.count(),0);
    assert.ok(await page.locator('.command-list').evaluate(el=>el.scrollWidth<=el.clientWidth+1));
    if (process.env.SCREENSHOT_DIR) await page.screenshot({path:process.env.SCREENSHOT_DIR+'/'+theme+'-pins.png'});
    await remove.first().click();
    await remove.click();
    assert.equal(await saved(),null);
    assert.equal(await search.inputValue(),long);
    if (theme === 'forest') {
      const other = await context.newPage();
      await other.goto(origin);
      await other.getByRole('textbox',{name:'Search torrents',exact:true}).waitFor();
      await pin.click();
      await other.keyboard.press('Control+k');
      await other.getByRole('button',{name:/^Unpin /}).click();
      await apply.waitFor({state:'detached'});
      await other.close();
      await page.evaluate(() => {
        const write = Storage.prototype.setItem;
        Storage.prototype.setItem = function(k,v) {
          if (k === 'deck-pinned-searches') throw new DOMException('Full','QuotaExceededError');
          write.call(this,k,v);
        };
      });
      await pin.click();
      await page.getByText(/lasts only in this tab/).waitFor();
      assert.equal(await saved(),null);
      await page.keyboard.press('Escape');
      await open();
      await remove.click();
    }
    assert.deepEqual(errors,[]);
    await context.close();
    console.log('PASS',theme,width,'explicit save, recall, live counts, long queries and removal');
  }
  if (!process.argv.includes('--smoke')) {
    const samples = ['is:transferring', 'state:"Downloading" eta:<15m', 'queue:<=3', 'connected-seeds:0', 'up:>0'];
    for (const [theme] of THEMES) {
      const page = await browser.newPage({ viewport:{width:320,height:568}, reducedMotion:'reduce' });
      page.setDefaultTimeout(6500);
      await page.addInitScript(({theme,samples}) => {
        localStorage.setItem('deck-theme',theme);
        localStorage.setItem('deck-pinned-searches',JSON.stringify(samples));
      }, {theme,samples});
      await page.goto(origin);
      await page.getByRole('button',{name:'Find torrents and commands'}).click();
      const query = page.getByRole('textbox',{name:'Command search'});
      await query.fill('pin');
      const group = page.getByRole('region',{name:'Pinned searches'});
      await group.getByRole('button',{name:'Apply pinned search queue:<=3, 3 matches', exact:true}).waitFor();
      await group.getByRole('button',{name:'Apply pinned search up:>0, 2 matches', exact:true}).waitFor();
      await page.evaluate(() => document.fonts.ready);
      const combined = group.getByRole('button',{name:/^Apply pinned search state:/}).locator('span');
      assert.ok(await combined.evaluate(el => el.scrollHeight <= el.clientHeight + 1),
        theme + ' must show both parts of the download and ETA filter');
      if (process.env.SCREENSHOT_DIR && ['darkhand','forest','terminal','light'].includes(theme)) {
        await query.blur();
        await page.screenshot({path:process.env.SCREENSHOT_DIR+'/Saved-searches-'+theme+'.png'});
      }
      const last = group.getByRole('button',{name:'Unpin up:>0'});
      for (const height of [568,280]) {
        await page.setViewportSize({width:320,height});
        await last.click({trial:true});
        assert.ok(await group.evaluate(el => {
          const list = el.closest('.command-list');
          return list.scrollWidth <= list.clientWidth + 1 &&
            [...el.querySelectorAll('button')].every(button => {
              const r = button.getBoundingClientRect();
              return r.width >= 44 && r.height >= 44 && r.left >= 0 && r.right <= innerWidth;
            });
        }),theme + ' pins must fit on a narrow display');
      }
      await page.close();
      console.log('PASS',theme,'pinned search controls at 320×568 and 320×280');
    }
  }
} finally { await browser.close(); }
