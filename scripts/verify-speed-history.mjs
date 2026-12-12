// Exercise the production chart with only synthetic transfers and recorder replies.
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium, firefox, webkit } from 'playwright';
import { chromiumOptions } from './chromium-options.mjs';

const dist = process.env.DECK_TEST_DIST || fileURLToPath(new URL('../dist', import.meta.url));
process.env.DELUGE_DEMO = '1';
const { server } = await import('../server/index.mjs');
const now = Date.UTC(2026, 11, 12, 17);
const samples = [[now - 300000, 8192, 1024], [now - 298000, 0, 5], [now - 60000, 2048, 0], [now, 128, 9]];
let browser;
try {
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const origin = 'http://127.0.0.1:' + server.address().port;
  const engine = { chromium, firefox, webkit }[process.env.DECK_BROWSER || 'chromium'];
  browser = await engine.launch(engine === chromium ? chromiumOptions : {});
  for (const width of [1440, 390, 320]) {
    const page = await browser.newPage({ viewport: { width, height: 960 }, hasTouch: width < 500, reducedMotion: 'reduce' });
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.addInitScript(() => localStorage.setItem('deck-theme', 'darkhand'));
    let recording = { now, interval: 2000, samples };
    await page.route(origin + '/**', route => {
      const { pathname } = new URL(route.request().url());
      if (pathname === '/api/rpc' && route.request().postDataJSON().method === 'delugedeck.get_speed_history')
        return route.fulfill({ json: { result: recording } });
      if (pathname.startsWith('/api/')) return route.continue();
      return route.fulfill({ path: path.join(dist, pathname === '/' ? 'index.html' : pathname) });
    });
    await page.goto(origin);
    const chart = page.getByRole('region', { name: 'Transfer speed history' });
    const inspector = chart.getByRole('slider');
    const range = chart.getByRole('combobox');
    await chart.getByText(/Daemon history/).waitFor();
    await inspector.scrollIntoViewIfNeeded();
    await inspector.focus();
    await inspector.press('Home');
    assert.match(await inspector.getAttribute('aria-valuetext'), /Download 8.0 KB\/s, upload 1.0 KB\/s/);
    await inspector.press('ArrowRight');
    assert.equal(await inspector.getAttribute('aria-valuenow'), String(now - 298000));
    await inspector.press('End');
    assert.equal(await inspector.getAttribute('aria-valuenow'), String(now));
    await inspector.press('ArrowLeft');
    assert.equal(await inspector.getAttribute('aria-valuenow'), String(now - 60000));
    assert.deepEqual(await chart.locator('.dh-chart-legend b').allTextContents(), ['2.0 KB/s', '0 B/s']);
    await inspector.press('Escape');
    assert.equal(await chart.locator('.dh-cursor').count(), 0);
    const point = async fraction => {
      const { x, y, width: w, height: h } = await inspector.boundingBox();
      const args = [x + w * fraction, y + h / 2];
      if (width < 500) await page.touchscreen.tap(...args);
      else await page.mouse.move(...args);
    };
    await point(.5);
    await chart.getByText('No sample', { exact: true }).waitFor();
    await point(.8);
    await chart.locator('.dh-cursor i').first().waitFor();
    assert.equal(await inspector.getAttribute('aria-valuenow'), String(now - 60000));
    assert.ok(await chart.evaluate(el => [el, ...el.querySelectorAll('.dh-scale,.dh-axis,.dh-chart-legend,header')].every(n =>
      n.scrollWidth <= n.clientWidth + 1)), 'chart text and controls fit at ' + width);
    if (process.env.DECK_CHART_SHOTS) await chart.screenshot({ path: path.join(process.env.DECK_CHART_SHOTS, width + '.png') });
    if (width < 500) {
      await point(.8);
      assert.equal(await chart.locator('.dh-cursor').count(), 0, 'tap the same point to return to live values');
    } else {
      recording = { now: now + 3000, interval: 2000, samples: samples.slice(2) };
      await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
      await chart.getByRole('img', { name: /Highest plotted download 2.0 KB/ }).waitFor();
      assert.equal(await inspector.getAttribute('aria-valuenow'), String(now - 60000), 'live refresh preserves the selected time');
      await page.mouse.move(0, 0);
      assert.equal(await chart.locator('.dh-cursor').count(), 0);
    }
    recording = { now, interval: 2000, samples: [] };
    await range.selectOption('1440');
    await chart.getByText('No speed samples in this range').waitFor();
    assert.equal(await inspector.count(), 0);
    await chart.locator('summary').click();
    assert.equal(await chart.getByRole('spinbutton').inputValue(), '1440');
    await chart.getByRole('spinbutton').press('Escape');
    assert.equal(await chart.locator('details').evaluate(el => el.open), false);
    recording = null;
    await range.selectOption('129600');
    await chart.getByText(/showing latest hour only/).waitFor();
    await chart.getByRole('img', { name: /^60 minutes/ }).waitFor();
    assert.deepEqual(errors, []);
    await page.close();
    console.log('Speed inspection, gaps, custom range and browser fallback passed at ' + width + 'px');
  }
} finally {
  await browser?.close();
  server.closeAllConnections();
  server.close();
}
