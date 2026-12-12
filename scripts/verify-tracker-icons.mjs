// No daemon or external requests. Serve the app locally and intercept all
// API calls and tracker responses, including any unexpected image requests.
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { chromiumOptions } from './chromium-options.mjs';

const origin = new URL(process.env.DECK_PREVIEW_URL || 'http://127.0.0.1:8118').origin;
assert.ok(['127.0.0.1', 'localhost', '[::1]'].includes(new URL(origin).hostname));
const browser = await chromium.launch(chromiumOptions);
try {
  const page = await browser.newPage({ viewport: { width: 2100, height: 880 }, reducedMotion: 'reduce' });
  page.setDefaultTimeout(7500);
  const errors = [], outbound = [];
  page.on('pageerror', error => errors.push(error.message));
  const hosts = ['tracker.cedar.example.org', 'tracker.cedar.example.org', 'announce.birch.example.org', 'fixture.local', 'oversize.example.org'];
  const torrents = Object.fromEntries(hosts.map((tracker_host, index) => [String(index), {
    name: `Fixture ${index}`, state: 'Seeding', progress: 100, total_size: 1048576, queue: index, tracker_host,
  }]));
  const direct = 'https://tracker.cedar.example.org/favicon.ico';
  const failed = 'https://announce.birch.example.org/favicon.ico';
  const large = 'https://oversize.example.org/favicon.ico';
  // Chromium automation intercepts /favicon.ico specially. Stub fetch at the
  // browser boundary and separately block *every* off-origin resource load.
  await page.addInitScript(({ direct, large }) => {
    localStorage.setItem('deck-theme', 'forest');
    const original = window.fetch;
    window.iconRequests = [];
    window.fetch = async (input, options) => {
      const url = new URL(input.url || input, location.href);
      if (url.origin === location.origin) return original(input, options);
      window.iconRequests.push(url.href);
      if (url.href === direct) return new Response(
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16"><circle cx="8" cy="8" r="7" fill="blue"/></svg>',
        { headers: { 'content-type': 'image/svg+xml' } });
      if (url.href === large) {
        let sent = 0;
        return new Response(new ReadableStream({
          pull(controller) {
            if (++sent > 12) controller.close();
            else controller.enqueue(new Uint8Array(65536));
          },
          cancel() { window.iconCancelled = true; },
        }), { headers: { 'content-type': 'image/x-icon', 'content-length': '16' } });
      }
      return new Response('Missing', { status: 404 });
    };
  }, { direct, large });
  const requests = () => page.evaluate(() => window.iconRequests);
  await page.route('**/*', async route => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.origin !== origin) {
      outbound.push(url.href);
      return route.abort();
    }
    if (url.pathname === '/api/torrents') return route.fulfill({ json: { torrents, stats: {}, connected: true } });
    if (url.pathname === '/api/session') return route.fulfill({ json: { mode: 'demo', authenticated: true, connected: true } });
    if (url.pathname.startsWith('/api/')) return route.fulfill({ json: { result: null } });
    return route.continue();
  });
  await page.goto(origin);
  const local = page.locator('.tracker-favicon-fallback');
  const remote = page.locator('.tracker-favicon-controlled');
  const toggle = page.getByRole('checkbox', { name: 'Fetch tracker icons', exact: true });
  const chooser = page.getByRole('button', { name: 'Choose visible columns' });
  await local.first().waitFor();
  assert.deepEqual(await local.allTextContents(), ['CE', 'CE', 'BI', 'FI', 'OV']);
  assert.equal(await remote.count(), 0);
  if (process.env.SCREENSHOT_DIR) await page.locator('.table-shell').screenshot({
    path: process.env.SCREENSHOT_DIR + '/tracker-badges.png',
  });
  await chooser.click();
  assert.equal(await toggle.isChecked(), false);
  assert.deepEqual(outbound, [], 'The default badges do not contact any tracker or icon service');
  assert.deepEqual(await requests(), []);
  await toggle.check();
  await remote.nth(1).waitFor();
  await page.waitForFunction(() => document.querySelectorAll('.tracker-favicon-controlled').length === 2 &&
    [...document.querySelectorAll('.tracker-favicon-controlled')].every(image => image.naturalWidth > 0));
  await page.waitForFunction(() => window.iconCancelled === true);
  assert.deepEqual(await local.allTextContents(), ['BI', 'FI', 'OV'], 'Missing, local and oversized icons keep their monograms');
  assert.deepEqual((await requests()).sort(), [direct, failed, large].sort(), 'Each visible host is requested once, with no guessed domains');
  if (process.env.SCREENSHOT_DIR) await page.screenshot({ path: process.env.SCREENSHOT_DIR + '/tracker-icons.png' });
  await page.reload();
  await remote.nth(1).waitFor();
  await chooser.click();
  assert.equal(await toggle.isChecked(), true);
  await page.evaluate(() => {
    const write = Storage.prototype.setItem;
    Storage.prototype.setItem = function(key, value) {
      if (key === 'deck-fetch-tracker-icons') throw new DOMException('Storage full', 'QuotaExceededError');
      write.call(this, key, value);
    };
  });
  await toggle.uncheck();
  assert.equal(await page.evaluate(() => localStorage.getItem('deck-fetch-tracker-icons')), null);
  assert.equal(await remote.count(), 0);
  assert.equal(await local.count(), 5);
  await page.reload();
  await local.first().waitFor();
  await chooser.click();
  assert.equal(await toggle.isChecked(), false);
  assert.deepEqual(await requests(), [], 'Turning icons off persists across reload');
  await page.setViewportSize({ width: 1024, height: 575 });
  await toggle.scrollIntoViewIfNeeded();
  assert.ok(await page.getByRole('dialog', { name: 'Choose columns' }).evaluate(dialog => {
    const content = dialog.querySelector('.column-chooser-content');
    const footer = dialog.querySelector('.column-chooser-foot').getBoundingClientRect();
    return content.scrollWidth <= content.clientWidth + 1 && footer.bottom <= innerHeight && footer.left >= 0;
  }), 'The disclosure fits on a short display without moving the footer off screen');
  if (process.env.SCREENSHOT_DIR) await page.screenshot({ path: process.env.SCREENSHOT_DIR + '/tracker-icons-compact.png' });
  await toggle.check();
  await page.evaluate(() => {
    Storage.prototype.removeItem = () => { throw new DOMException('Blocked', 'SecurityError'); };
  });
  await toggle.uncheck();
  await page.getByRole('alert').filter({ hasText: 'old setting may return' }).waitFor();
  assert.equal(await remote.count(), 0);
  assert.deepEqual(outbound, [], 'No direct image loads or side channels');
  assert.deepEqual(errors, []);
  console.log('Verified local badges, explicit opt-in, direct HTTPS requests, failure fallback and persistent opt-out.');
} finally {
  await browser.close();
}
