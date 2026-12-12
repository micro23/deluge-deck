// Exercise breakpoints on both sides of the compact toolbar and tablet layout.
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { chromiumOptions } from './chromium-options.mjs';
import { THEMES } from '../src/app/themes.js';

const origin = process.env.DECK_PREVIEW_URL || 'http://127.0.0.1:8118';
assert.equal((await fetch(origin + '/api/health').then(r => r.json())).mode, 'demo');
const browser = await chromium.launch(chromiumOptions);
const issues = [];
try {
  for (const [theme] of THEMES) {
    if (process.env.DECK_VERIFY_THEMES && !process.env.DECK_VERIFY_THEMES.split(',').includes(theme)) continue;
    const page = await browser.newPage({ reducedMotion: 'reduce' });
    await page.addInitScript(theme => localStorage.setItem('deck-theme', theme), theme);
    await page.goto(origin);
    await page.locator('tr[data-virtual-index]').first().waitFor();
    await page.evaluate(() => document.fonts.ready);
    const errors = [];
    for (const [width, height] of [[761,740],[900,580],[1024,720],[1100,700],[1140,740],[1280,800],[1366,768],[1440,900],[1680,900],[1190,500],[820,420],[390,844],[320,568]]) {
      await page.setViewportSize({ width, height });
      await page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(() => done()))));
      const failures = await page.evaluate(() => {
        const issues = [];
        const rect = el => el.getBoundingClientRect();
        const controls = [...document.querySelectorAll('.topbar :is(.search-wrap, .topbar-heading, .mobile-brand, .session-quick-actions, .global-trigger, .theme-trigger, .mobile-preferences, .avatar)')]
          .filter(el => rect(el).width && rect(el).height && getComputedStyle(el).visibility === 'visible');
        for (const [index, el] of controls.entries()) {
          const a = rect(el);
          if (a.left < -1 || a.right > innerWidth + 1) issues.push(el.classList[0] + ' outside');
          for (const other of controls.slice(index + 1)) {
            const b = rect(other);
            if (Math.min(a.right,b.right) - Math.max(a.left,b.left) > 1 && Math.min(a.bottom,b.bottom) - Math.max(a.top,b.top) > 1)
              issues.push(el.classList[0] + '/' + other.classList[0]);
          }
        }
        return issues;
      });
      if (failures.length) errors.push(width + ' ' + failures.join(' '));
    }
    await page.close();
    if (errors.length) {
      console.log(theme, errors.join(', '));
      issues.push(theme);
    }
  }
  assert.deepEqual(issues, []);
  console.log('Toolbar controls fit across desktop, landscape and mobile breakpoints.');
} finally { await browser.close(); }
