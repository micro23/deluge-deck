// Generate a portable review from the current production build. No credentials,
// real torrent names or outside assets are used for screenshots.
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdir, readFile, writeFile, rename } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { chromiumOptions } from './chromium-options.mjs';
import { THEMES } from '../src/app/themes.js';
import { settleLibrary } from './settle-library.mjs';

const { version } = JSON.parse(await readFile(new URL('../package.json', import.meta.url)));
const output = new URL('../.dream-loop/' + version + '-review/', import.meta.url);
const destination = new URL('Deluge-Deck-' + version + '-themes.html', output);
const pending = new URL('review-' + process.pid + '.html', output);
const sizes = [[1280, 800], [900, 720], [390, 844]];
const screenshots = {};
process.env.DELUGE_DEMO = '1';
const { server } = await import('../server/index.mjs');
const browser = await chromium.launch(chromiumOptions);
try {
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const origin = 'http://127.0.0.1:' + server.address().port;
  assert.equal((await fetch(origin + '/api/health').then(r => r.json())).mode, 'demo');
  for (const [theme] of THEMES) {
    const page = await browser.newPage({ reducedMotion:'reduce' });
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.addInitScript(theme => localStorage.setItem('deck-theme', theme), theme);
    await page.route('**/*', route => new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
    await page.goto(origin);
    await page.locator('tr[data-virtual-index]').first().waitFor();
    assert.equal(await page.locator('html').getAttribute('data-theme'), theme);
    for (const [width, height] of sizes) {
      await page.setViewportSize({width, height});
      if (width === 900) {
        await page.getByRole('button', {name:'Choose visible columns'}).click();
        await page.getByRole('button', {name:'All columns', exact:true}).click();
        await page.getByRole('button', {name:'Done', exact:true}).click();
      }
      await page.locator(width === 390 ? 'li[data-virtual-index]' : 'tr[data-virtual-index]').first().waitFor();
      await settleLibrary(page);
      await page.evaluate(() => Promise.all([...document.images].filter(img => img.getBoundingClientRect().width).map(img => img.decode())));
      const jpeg = await page.screenshot({type:'jpeg', quality:91, animations:'disabled'});
      screenshots[theme + '-' + width] = 'data:image/jpeg;base64,' + jpeg.toString('base64');
    }
    assert.deepEqual(errors, []);
    await page.close();
    console.log(theme);
  }
  const template = await readFile(new URL('./theme-review.html', import.meta.url), 'utf8');
  const themes = THEMES.map(([id, name]) => [id, name]);
  const payload = JSON.stringify({ version, themes, sizes, screenshots }).replaceAll('<', '\\u003c');
  await mkdir(output, { recursive:true });
  await writeFile(pending, template.replace('/* REVIEW_DATA */', () => payload));
  const page = await browser.newPage({offline:true});
  await page.goto(pending.href);
  const count = await page.evaluate(async () => {
    for (const src of Object.values(screenshots)) {
      const img = new Image();
      img.src = src;
      await img.decode();
    }
    return Object.keys(screenshots).length;
  });
  assert.equal(count, themes.length * sizes.length);
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('3');
  await page.locator('#compare').selectOption('light');
  await page.locator('#second img').evaluate(img => img.decode());
  assert.equal(await page.locator('#first img').evaluate(img => img.naturalWidth), 390);
  assert.equal(await page.locator('#second img').evaluate(img => img.naturalWidth), 390);
  for (const width of [1440, 768, 320]) {
    await page.setViewportSize({width, height:820});
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
  }
  await page.close();
  await rename(pending, destination);
  console.log('Verified ' + count + ' offline screenshots in ' + fileURLToPath(destination));
} finally {
  server.close();
  server.closeAllConnections();
  await browser.close();
}
