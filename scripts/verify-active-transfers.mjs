// Stress the complete table with real-world values that are wider than the demo.
import assert from 'node:assert/strict';
import { launchVerificationBrowser } from './verification-browser.mjs';
import { settleLibrary } from './settle-library.mjs';
import { THEMES } from '../src/app/themes.js';

const origin = process.env.DECK_PREVIEW_URL || 'http://127.0.0.1:8118';
assert.equal((await fetch(origin + '/api/health').then(response => response.json())).mode, 'demo');
const browser = await launchVerificationBrowser();
const torrent = {
  name: 'Café・東京・موسيقى — A very long concert recording from the archive (2025) '.repeat(4),
  progress: 99.99, state: 'Downloading', download_payload_rate: 1048500000,
  upload_payload_rate: 902310000, total_size: 4e12, ratio: 123.45,
  total_uploaded: 1e12, eta: 28998000, time_added: 1718112000,
  max_download_speed: 965000, max_upload_speed: 98000, stop_at_ratio: true, stop_ratio: 123.45,
  completed_time: 1728112000,
  tracker_status: 'A long tracker message '.repeat(20), tracker_host: 'announce.archive.example.org',
  num_peers: 256, total_peers: 10101, num_seeds: 230, total_seeds: 45020, queue: 0,
};
const feed = { connected: true, stats: { download_rate: torrent.download_payload_rate, upload_rate: torrent.upload_payload_rate }, torrents: {
  a: torrent, b: { ...torrent, name: 'Starting', queue: 1, progress: .001, download_payload_rate: null },
  c: { ...torrent, name: 'Idle', queue: 2, progress: 0, download_payload_rate: 0 },
}};
const failures = [];
const selected = process.env.DECK_VERIFY_THEMES?.split(',');
try {
  for (const [theme] of THEMES) {
    if (selected && !selected.includes(theme)) continue;
    const page = await browser.newPage({ viewport: { width: 1440, height: 920 }, reducedMotion: 'reduce' });
    page.setDefaultTimeout(6000);
    page.on('pageerror', e => failures.push([theme, e.message]));
    await page.addInitScript(theme => localStorage.setItem('deck-theme', theme), theme);
    await page.route('**/api/torrents', route => route.fulfill({ json: feed }));
    await page.goto(origin);
    await page.locator('tr[data-virtual-index]').first().waitFor();
    await page.getByRole('button', { name: 'Choose visible columns' }).click();
    await page.getByRole('button', { name: 'All columns', exact: true }).click();
    await page.getByRole('button', { name: 'Done', exact: true }).click();
    for (const width of [1440, 1024, 900, 820, 761, 320]) {
      await page.setViewportSize({ width, height: width === 320 ? 640 : 920 });
      await page.locator(width === 320 ? 'li[data-virtual-hash="a"]' : 'tr[data-virtual-hash="a"]').waitFor();
      await settleLibrary(page);
      const problems = await page.evaluate(() => {
        const errors = [];
        const row = document.querySelector('[data-virtual-hash="a"]');
        const label = row.querySelector('.progress-wrap > span');
        if (label.textContent !== '>99.9%' || row.querySelector('.progress-bar.complete')) errors.push('premature completion');
        if (row.querySelector('[role="progressbar"]')?.getAttribute('aria-valuenow') !== '99.99') errors.push('inaccurate progress');
        if (document.documentElement.scrollWidth > innerWidth + 1) errors.push('page overflow');
        for (const el of document.querySelectorAll('.table-shell,.progress-wrap > span,.mobile-transfer-rates,.mobile-transfer-meta,.mobile-transfer,.rate-cell, .table-state-label'))
          if (el.scrollWidth > el.clientWidth + 1) errors.push(el.classList[0] + ' overflows by ' + (el.scrollWidth-el.clientWidth));
        for (const heading of document.querySelectorAll('th[data-column] .sort-button')) {
          const range = document.createRange();
          range.selectNodeContents(heading);
          if (range.getClientRects().length > 1) errors.push(heading.textContent + ' wraps');
        }
        if (row.tagName === 'TR') {
          for (const key of ['downloadLimit','uploadLimit','ratioLimit','finished']) {
            const field = row.querySelector('td[data-column="' + key + '"]');
            if (!field || field.textContent === '—' || field.scrollWidth > field.clientWidth + 1)
              errors.push(key + ' missing or clipped');
          }
          const state = row.querySelector('.table-state-label');
          const text = document.createRange();
          text.selectNodeContents(state);
          const lines = text.getClientRects();
          if (lines.length !== 1 || state.scrollWidth > state.clientWidth + 1) {
            const style = getComputedStyle(state);
            const widths = [...lines].map(line => line.width.toFixed(1)).join(' + ');
            errors.push(state.textContent + ' split or clipped in ' + state.clientWidth + 'px' +
              ' (text widths ' + widths + ', ' + style.fontSize + ' ' + style.fontFamily + ')');
          }
          const missing = document.querySelector('tr[data-virtual-hash="b"] td[data-column="download"]');
          if (missing?.textContent !== '—') errors.push('missing rate');
          if (row.getBoundingClientRect().height > 180) errors.push('oversized row');
        }
        return [...new Set(errors)];
      });
      if (problems.length) {
        failures.push([theme, width, ...problems]);
        if (process.env.SCREENSHOT_DIR) await page.screenshot({ path: process.env.SCREENSHOT_DIR + '/' + theme + '-stress-' + width + '.png' });
      }
    }
    await page.close();
  }
  for (const failure of failures) console.log(...failure);
  assert.equal(failures.length, 0, 'Active transfer layout failures');
  console.log('High rates, progress, long names and all optional columns fit.');
} finally { await browser.close(); }
