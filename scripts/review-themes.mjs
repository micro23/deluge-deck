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

// Fill both views with the same stationary transfers. A four-item demo
// cannot show how many extra rows fit when the header is collapsed.
function reviewLibrary(feed) {
  const [download, seed] = Object.values(feed.torrents);
  const names = [
    'Wild Coast · Northern Islands — 4K restoration', 'Night Bus Radio 042 · FLAC',
    'Studio Sessions · Vol. 8', 'City Atlas — Spring map tiles',
    'Film grain scans · 35 mm', 'Deep Sky Survey · Part 4 of 12',
    'River Archive · Field notes', 'The Night Shift · S02E04',
    'Mountain trails · Offline maps', 'Orbit · Live at the Hall',
    'Indigo · Original soundtrack', 'São Paulo · A walking tour',
    'Dawn chorus · 96 kHz', 'The Observatory · S01E03',
    'Coastal weather · 2025', 'Lanterns · Festival edition',
    'Ceramics · Studio recordings', 'Desert roads · 2160p',
    'Lake House · Director’s cut', 'Highland paths · Vol. 2',
  ];
  names.forEach((name, i) => {
    const sending = i % 3 === 1;
    const queue = Object.keys(feed.torrents).length;
    const progress = sending ? 100 : (23.2 + i * 17.3) % 100;
    const total_size = 485000000 + i * 271000000;
    const download_payload_rate = sending ? 0 : 312000 + (i * 1135000) % 9300000;
    const upload_payload_rate = 86000 + (i * 153000) % 1700000;
    const total_done = Math.round(total_size * progress / 100);
    const ratio = Math.round((i + 1) * 13) / 100;
    feed.torrents[queue.toString(16).padStart(40, '0')] = {
      ...(sending ? seed : download), name, queue, progress, total_size, total_done, ratio,
      total_uploaded:Math.round(total_done * ratio), download_payload_rate, upload_payload_rate,
      eta:sending ? 0 : Math.ceil((total_size - total_done) / download_payload_rate),
      num_seeds:3 + i, num_peers:1 + i % 6, tracker_host:'archive.example.test',
    };
    feed.stats.download_rate += download_payload_rate;
    feed.stats.upload_rate += upload_payload_rate;
  });
  return feed;
}

async function capture(page, key) {
  await settleLibrary(page);
  await page.evaluate(() => Promise.all([...document.images].filter(img => img.getBoundingClientRect().width).map(img => img.decode())));
  const jpeg = await page.screenshot({type:'jpeg', quality:91, animations:'disabled'});
  screenshots[key] = 'data:image/jpeg;base64,' + jpeg.toString('base64');
}
process.env.DELUGE_DEMO = '1';
const { server } = await import('../server/index.mjs');
const browser = await chromium.launch(chromiumOptions);
try {
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const origin = 'http://127.0.0.1:' + server.address().port;
  assert.equal((await fetch(origin + '/api/health').then(r => r.json())).mode, 'demo');
  const library = reviewLibrary(await fetch(origin + '/api/torrents').then(r => r.json()));
  for (const [theme] of THEMES) {
    const page = await browser.newPage({ reducedMotion:'reduce' });
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.addInitScript(theme => localStorage.setItem('deck-theme', theme), theme);
    await page.route('**/*', route => new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
    await page.route(origin + '/api/torrents', route => route.fulfill({json:library}));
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
      const key = theme + '-' + width;
      await capture(page, key);
      await page.keyboard.press('Control+k');
      await page.getByRole('button', {name:'Compact dashboard', exact:true}).click();
      await page.locator('[data-compact-dashboard]').waitFor();
      await capture(page, key + '-compact');
      await page.getByRole('button', {name:/restore dashboard/i}).click();
      await page.locator('[data-compact-dashboard]').waitFor({state:'detached'});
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
  assert.equal(count, themes.length * sizes.length * 2);
  await page.locator('#compare').selectOption('compact');
  await page.keyboard.press('ArrowRight');
  await page.locator('#theme').selectOption('ocean');
  assert.equal(await page.locator('#second img').getAttribute('data-key'), 'ocean-1280-compact');
  await page.locator('#next').focus();
  await page.keyboard.press('3');
  assert.equal(await page.locator('#second img').getAttribute('data-key'), 'ocean-390-compact');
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
