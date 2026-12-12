import assert from 'node:assert/strict';
import { launchVerificationBrowser } from './verification-browser.mjs';
import { settleLibrary } from './settle-library.mjs';
import { THEMES } from '../src/app/themes.js';

const origin = process.env.DECK_PREVIEW_URL || 'http://127.0.0.1:8118';
assert.equal((await fetch(origin + '/api/health').then(r => r.json())).mode, 'demo');
const smoke = process.argv.includes('--smoke');
const themes = process.env.DECK_VERIFY_THEMES?.split(',') ||
  (smoke ? ['darkhand','light','forest','terminal','halloween','matrix','independence'] : THEMES.map(([id]) => id));
const feed = {connected:true, stats:{}, torrents:{}};
for (const [queue, [name, state, down, up, eta]] of [
  ['Coastal wildlife · Camera originals', 'Downloading', 1073600000, 1073600000, 28998000],
  ['Live sessions · Volume 2', 'Seeding', 0, 217, 0],
  ['City archives · Restoration', 'Downloading', 720000, 8793456, 132],
  ['Field recordings · North coast', 'Paused', null, null, -1],
].entries()) {
  feed.torrents['file'+queue] = {name, state, queue, progress:[68.4,100,17.2,0][queue],
    download_payload_rate:down, upload_payload_rate:up, eta, total_size:4850000000, ratio:queue * .42};
}
const browser = await launchVerificationBrowser();
const failures = [];
try {
  for (const theme of themes) {
    const page = await browser.newPage({ viewport:{width:320,height:740}, reducedMotion:'reduce' });
    page.setDefaultTimeout(6000);
    await page.addInitScript(t => localStorage.setItem('deck-theme',t),theme);
    await page.route('**/api/torrents',r => r.fulfill({json:feed}));
    await page.goto(origin);
    await page.locator('.mobile-transfer-rates').nth(3).waitFor();
    await page.waitForFunction(t => document.querySelector('style[data-deluge-deck="true"]')?.dataset.theme === t, theme);
    for (const [width,height] of [[320,740],[390,844],[600,360],[667,375],[844,390]]) {
      await page.setViewportSize({width,height});
      await settleLibrary(page);
      const errors = await page.locator('.mobile-transfer-rates').evaluateAll(rows => {
        const errors = new Set();
        const boxes = rows.map(row => [...row.children].map(el => el.getBoundingClientRect()));
        for (const [i, [down, up, eta]] of boxes.entries()) {
          if (Math.abs(up.x - boxes[0][1].x) > 1) errors.add('upload column moved');
          if (Math.abs(down.y - eta.y) > 1 || Math.abs(down.y - up.y) > 1) errors.add('rates wrapped');
          if (down.right > up.left || up.right > eta.left || rows[i].scrollWidth > rows[i].clientWidth + 1)
            errors.add('rates overflow');
        }
        return [...errors];
      });
      if (errors.length) failures.push([theme,width,...errors]);
      if (process.env.SCREENSHOT_DIR && ['darkhand','forest','light','terminal'].includes(theme)
          && [320,667].includes(width)) {
        await page.locator('.mobile-transfers').screenshot({path:process.env.SCREENSHOT_DIR+'/mobile-rates-'+theme+'-'+width+'.png'});
      }
    }
    await page.close();
    const issues = failures.filter(([id]) => id === theme);
    console.log(issues.length ? JSON.stringify(issues) : 'PASS ' + theme + ' mobile rate columns at five sizes');
  }
} finally { await browser.close(); }
assert.deepEqual(failures,[]);
