import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import { chromium } from 'playwright';

// Fictional, stationary library: measure redundant work separately from live
// rate changes. An optional prior bundle makes before/after comparisons repeatable.
process.env.DELUGE_DEMO = '1';
const { server } = await import('../server/index.mjs');
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const origin = `http://127.0.0.1:${server.address().port}`;
const torrents = Object.fromEntries(Array.from({ length: 300 }, (_, index) => [
  `torrent-${index}`, { queue: index, name: `Performance fixture ${index}`, state: 'Paused', progress: 42,
    total_size: 1000000, download_payload_rate: 0, upload_payload_rate: 0, ratio: 0, tracker_host: '', time_added: 1700000000 },
]));
const browser = await chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: 'chrome' });
const results = [];
try {
  const modes = process.env.DECK_BASELINE_JS ? ['before', 'after'] : ['after'];
  for (const mode of modes) {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' });
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.addInitScript(() => {
      if (!localStorage.getItem('deck-theme')) localStorage.setItem('deck-theme', 'dark');
      window.rowSubscriptions = 0;
      const observe = ResizeObserver.prototype.observe;
      ResizeObserver.prototype.observe = function(element, options) {
        if (element.matches('[data-virtual-index]')) window.rowSubscriptions++;
        return observe.call(this, element, options);
      };
      window.tableMeasurements = 0;
      window.maxMeasuredRows = 0;
      const append = Element.prototype.appendChild;
      Element.prototype.appendChild = function(child) {
        if (child.classList?.contains('column-measure-table'))
          window.maxMeasuredRows = Math.max(window.maxMeasuredRows, child.tBodies[0].rows.length);
        return append.call(this, child);
      };
      const clone = HTMLTableElement.prototype.cloneNode;
      HTMLTableElement.prototype.cloneNode = function(...args) {
        if (this.classList.contains('auto-sized-table')) window.tableMeasurements++;
        return clone.apply(this, args);
      };
    });
    if (mode === 'before') {
      const body = await readFile(process.env.DECK_BASELINE_JS, 'utf8');
      await page.route('**/assets/*.js', route => route.fulfill({ contentType: 'text/javascript', body }));
    }
    let jitter = 0, shiftedRate;
    await page.route('**/api/torrents', route => {
      const fixture = jitter ? {
        ...torrents,
        'torrent-0': { ...torrents['torrent-0'], download_payload_rate: 170000 + jitter * 600, active_time: jitter },
      } : torrents;
      if (shiftedRate) fixture[shiftedRate] = { ...fixture[shiftedRate], download_payload_rate: 104857600 };
      return route.fulfill({ json: { torrents: fixture, connected: true, stats: { download_rate: 0, upload_rate: 0 } } });
    });
    const started = Date.now();
    await page.goto(origin);
    await page.waitForFunction(() => document.querySelectorAll('tbody tr[data-virtual-index], tbody tr[role=button]').length > 0);
    const readyMs = Date.now() - started;
    await page.evaluate(() => document.fonts.ready);
    await page.waitForTimeout(300);
    const initial = await page.evaluate(() => ({ nodes: document.querySelectorAll('.auto-sized-table *').length, ornaments: document.querySelectorAll('.progress-wrap :is(.potion-vial, .candy-cane, .independence-flag)').length, measurements: window.tableMeasurements }));
    await page.getByRole('checkbox', { name: 'Select Performance fixture 0', exact: true }).check();
    await page.waitForTimeout(200);
    const selectionMeasurements = await page.evaluate(() => window.tableMeasurements);
    // Force two refreshes without waiting for the adaptive idle interval.
    const refresh = page.getByRole('button', { name: 'Refresh torrents', exact: true });
    for (let i = 0; i < 2; i++) {
      await page.keyboard.press('Control+k');
      await Promise.all([page.waitForResponse(response => response.url().endsWith('/api/torrents')), refresh.click()]);
      await page.waitForTimeout(200);
    }
    const idleMeasurements = await page.evaluate(() => window.tableMeasurements);
    const refreshLive = async () => {
      await page.keyboard.press('Control+k');
      await Promise.all([page.waitForResponse(response => response.url().endsWith('/api/torrents')), refresh.click()]);
      await page.waitForTimeout(200);
    };
    jitter = 1;
    await refreshLive(); // First transition from zero to a displayed rate.
    const initialSubscriptions = await page.evaluate(() => window.rowSubscriptions);
    const liveStart = await page.evaluate(() => window.tableMeasurements);
    for (jitter = 2; jitter <= 5; jitter++) await refreshLive();
    const liveMeasurements = await page.evaluate(() => window.tableMeasurements) - liveStart;
    const measuredRows = await page.evaluate(() => window.maxMeasuredRows);
    const repeatSubscriptions = await page.evaluate(() => window.rowSubscriptions) - initialSubscriptions;
    const result = { mode, repeatSubscriptions, torrents: 300, readyMs, tableNodes: initial.nodes, hiddenHolidaySvgs: initial.ornaments, selectionMeasurements: selectionMeasurements - initial.measurements, unchangedFeedMeasurements: idleMeasurements - selectionMeasurements, liveMeasurements, measuredRows };
    if (mode === 'after') {
      assert.ok(initialSubscriptions > 0);
      assert.equal(repeatSubscriptions, 0, 'Live rate updates should keep the same observed rows');
      assert.equal(result.hiddenHolidaySvgs, 0);
      assert.equal(result.selectionMeasurements, 0);
      assert.equal(result.unchangedFeedMeasurements, 0);
      assert.equal(result.liveMeasurements, 0);
      assert.ok(result.measuredRows > 0 && result.measuredRows <= 16);
      // Once scrolled, a rate change in the mounted rows must update the
      // probe even though the first page of the library has not changed.
      await page.locator('.table-shell').evaluate(el => { el.scrollTop = el.scrollHeight / 2; });
      await page.waitForFunction(() => Number(document.querySelector('tbody tr[data-virtual-index]').dataset.virtualIndex) > 40);
      await page.waitForTimeout(300);
      const scrolled = await page.evaluate(() => ({
        key: document.querySelectorAll('tbody tr[data-virtual-index]')[9].dataset.virtualHash,
        probes: window.tableMeasurements,
      }));
      shiftedRate = scrolled.key;
      await refreshLive();
      await page.waitForFunction(n => window.tableMeasurements > n, scrolled.probes, { timeout: 3000 });
      assert.equal(await page.locator(`tr[data-virtual-hash="${shiftedRate}"] td[data-column="download"]`).textContent(), '100.0 MB/s');
      assert.ok(await page.evaluate(() => window.maxMeasuredRows <= 16));
      for (const [theme, selector] of [['independence', '.independence-flag'], ['halloween', '.potion-vial'], ['christmas', '.candy-cane']]) {
        await page.evaluate(theme => { localStorage.setItem('deck-theme', theme); }, theme);
        await page.reload();
        await page.waitForFunction(() => document.querySelectorAll('tbody tr[data-virtual-index]').length > 0);
        // Measurement can change the mounted window between browser calls.
        // Check every row and its ornament in one rendering frame.
        const snapshot = await page.evaluate(selector => {
          const rows = [...document.querySelectorAll('tbody tr[data-virtual-index]')];
          return {
            mounted: rows.length,
            invalid: rows.filter(row => row.querySelectorAll('.progress-wrap svg').length !== 1 ||
              !row.querySelector('.progress-wrap ' + selector)).map(row => row.dataset.virtualIndex),
          };
        }, selector);
        assert.ok(snapshot.mounted > 0 && snapshot.mounted < 100);
        assert.deepEqual(snapshot.invalid, [], theme + ' should render one matching meter per row');
      }
    }
    assert.deepEqual(errors, []);
    results.push(result);
    await page.close();
  }
  console.log(JSON.stringify(results, null, 2));
  if (process.env.DECK_PERFORMANCE_OUTPUT) await writeFile(process.env.DECK_PERFORMANCE_OUTPUT, JSON.stringify(results, null, 2) + '\n');
} finally {
  await browser.close();
  await new Promise(resolve => server.close(resolve));
}
