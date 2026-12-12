// Check the actual pixels beneath transfer text, including gradients, artwork,
// selected rows and progress meters. Only inspect the isolated demo library.
import assert from 'node:assert/strict';
import { launchVerificationBrowser } from './verification-browser.mjs';
import { settleLibrary } from './settle-library.mjs';
import { THEMES } from '../src/app/themes.js';
import { contrastRatio } from '../server/theme-contrast.mjs';

const origin = process.env.DECK_PREVIEW_URL || 'http://127.0.0.1:8118';
assert.equal((await fetch(origin + '/api/health').then(r => r.json())).mode, 'demo');
const requested = process.env.DECK_VERIFY_THEMES?.split(',');
const browser = await launchVerificationBrowser();
const failed = [];
const hex = channels => channels.map(x => Math.round(x).toString(16).padStart(2, '0')).join('');

async function samples(page) {
  const regions = await page.evaluate(() => {
    const areas = [];
    for (const el of document.querySelectorAll([
      '.table-shell .sort-button', '.table-state-label', '.torrent-name strong',
      'td.rate-cell', '.progress-wrap > span', '.mobile-transfer-rates > span',
      '.mobile-transfer-meta > span', '.mobile-transfer-name',
      '.bulk-rates > span', '.bulk-clear > span', '#bulk-size', '.bulk-actions button',
    ].join(','))) {
      const style = getComputedStyle(el);
      let opacity = 1;
      for (let node = el; node; node = node.parentElement) opacity *= Number(getComputedStyle(node).opacity);
      if (style.visibility !== 'visible' || opacity === 0) continue;
      const range = document.createRange();
      for (const child of el.childNodes) {
        if (child.nodeType !== Node.TEXT_NODE || !child.textContent.trim()) continue;
        range.selectNodeContents(child);
        for (const rect of range.getClientRects()) {
          const { x, y, width, height } = rect;
          if (width < 2 || height < 2 || x < 0 || y < 0 || rect.right > innerWidth || rect.bottom > innerHeight) continue;
          // Floating selection tools and sticky headings may cover part of
          // the final row. Their pixels belong to a different control.
          const front = document.elementFromPoint(x + width / 2, y + height / 2);
          if (!el.contains(front) && !front?.contains(el)) continue;
          areas.push({ text: child.textContent, x, y, width, height, color: style.color, opacity });
        }
      }
    }
    return areas;
  });
  assert.ok(regions.length > 5, 'Expected visible transfer labels');
  const hidden = await page.addStyleTag({ content: '* { -webkit-text-fill-color:transparent!important; text-shadow:none!important; }' });
  const image = await page.screenshot({animations:'disabled'});
  await hidden.evaluate(style => style.remove());
  return page.evaluate(async ({ regions, url }) => {
    const image = new Image();
    image.src = url;
    await image.decode();
    const canvas = document.createElement('canvas');
    canvas.width = image.width;
    canvas.height = image.height;
    const ctx = canvas.getContext('2d', { willReadFrequently:true });
    ctx.drawImage(image, 0, 0);
    return regions.map(({ x, y, width, height, color, opacity, text }) => {
      const backgrounds = [.15, .5, .85].map(f => [...ctx.getImageData(x + width * f, y + height * .5, 1, 1).data].slice(0, 3));
      ctx.fillStyle = color;
      ctx.globalAlpha = opacity;
      ctx.clearRect(0, 0, 1, 1);
      ctx.fillRect(0, 0, 1, 1);
      const ink = [...ctx.getImageData(0, 0, 1, 1).data];
      return { text, ink, backgrounds };
    });
  }, { regions, url:'data:image/png;base64,' + image.toString('base64') });
}

try {
  for (const [theme] of THEMES) {
    if (requested && !requested.includes(theme)) continue;
    const page = await browser.newPage({ reducedMotion:'reduce', viewport:{width:1280,height:860} });
    await page.addInitScript(theme => localStorage.setItem('deck-theme', theme), theme);
    await page.goto(origin);
    for (const width of [1280, 390]) {
      await page.setViewportSize({width, height:width === 1280 ? 860 : 980});
      const rows = page.locator(width === 1280 ? 'tr[data-virtual-index]' : 'li[data-virtual-index]');
      await rows.nth(1).locator('input[type=checkbox]').check();
      await settleLibrary(page);
      let minimum = Infinity;
      for (const { text, ink, backgrounds } of await samples(page)) {
        for (const background of backgrounds) {
          const color = hex(background.map((c,i) => c + (ink[i] - c) * ink[3] / 255));
          const ratio = contrastRatio(color, hex(background));
          minimum = Math.min(minimum, ratio);
          if (ratio < 4.5) {
            failed.push([theme, width, text, color, hex(background), ratio.toFixed(2)]);
            break;
          }
        }
      }
      console.log(theme, width, minimum.toFixed(2));
    }
    await page.close();
  }
  for (const item of failed) console.log('Low contrast', ...item);
  assert.equal(failed.length, 0, 'Transfer text below 4.5:1');
} finally { await browser.close(); }
