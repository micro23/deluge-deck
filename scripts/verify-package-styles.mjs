// Run against the isolated hosted layout fixture after building the plugin.
// Compare CSS registration with the self-contained script used by Deluge 2.2.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { chromium } from 'playwright';
import { THEMES } from '../src/app/themes.js';
import { SPORTS_CLUBS } from '../src/app/sports-clubs.js';

const { version } = JSON.parse(await readFile(new URL('../package.json', import.meta.url)));
const css = await readFile(new URL(`../plugin/deluge_deck/data/deluge-deck-${version}.css`, import.meta.url), 'utf8');
const bootstrap = await readFile(new URL(`../plugin/deluge_deck/data/deluge-deck-${version}-style.js`, import.meta.url), 'utf8');
assert.ok(css.length < 1_000_000, 'Optional CSS must not duplicate the multi-megabyte artwork payload');
const origin = process.env.DECK_HOSTED_FIXTURE_URL || 'http://127.0.0.1:8130';
await fetch(`${origin}/json`, { method:'POST', body:JSON.stringify({method:'auth.login'}) });
const browser = await chromium.launch({ channel:'chrome', headless:true });
const primaryMetric = { darkhand: '.dh-stat', ocean: '.ocean-bandwidth-module' };
const requested = process.env.DECK_VERIFY_THEMES?.split(',');
if (requested) assert.ok(requested.every(id => THEMES.some(([theme]) => theme === id)), 'Unknown verification theme');
try {
  for (const [theme] of THEMES) {
    if (requested && !requested.includes(theme)) continue;
    for (const width of [1456,390]) {
      const page = await browser.newPage({ viewport:{width,height:900}, reducedMotion:'reduce' });
      const errors = [];
      page.on('pageerror', error => errors.push(error.message));
      // Playwright aborts /favicon.ico before page routes run. Serve the
      // fixture's fallback locally too, including when testing offline.
      const trackerIcons = ['https://fixture.local/favicon.ico', 'https://icons.duckduckgo.com/ip3/fixture.local.ico'];
      await page.route(url => trackerIcons.includes(url.href), route => route.fulfill({
        contentType:'image/svg+xml',
        body:'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16"><circle cx="8" cy="8" r="7" fill="#4589ad"/><path d="M4 8h8M8 4v8" stroke="white"/></svg>',
      }));
      await page.addInitScript(value => localStorage.setItem('deck-theme', value), theme);
      await page.goto(origin);
      await page.waitForFunction(key => document.documentElement.dataset.theme === key, theme);
      await page.locator(primaryMetric[theme] || '.stat-card').first().waitFor();
      await page.locator('.torrent-open:visible,.mobile-transfer-open:visible').first().waitFor();
      const favicons = page.locator('.tracker-favicon-controlled:visible');
      if (await favicons.count()) {
        // The first candidate can fail between mounting the row and decode().
        // Wait for actual pixels from the replacement before comparing images.
        await page.waitForFunction(() => {
          const icons = [...document.querySelectorAll('.tracker-favicon-controlled')].filter(image => image.getClientRects().length);
          return icons.length > 0 && icons.every(image => image.complete && image.naturalWidth > 0);
        });
        await favicons.evaluateAll(images => Promise.all(images.map(image => image.decode())));
      }
      await page.evaluate(() => document.fonts.ready);
      if (theme === 'darkhand') assert.ok(await page.evaluate(async () => (await document.fonts.load('12px "Deck Inter"')).some(font => font.status === 'loaded')), 'Hosted Darkhand font must load from the egg');
      if (SPORTS_CLUBS[theme]) {
        const logo = page.locator(width > 760 ? '.sports-identity img' : '.sports-mobile-brand img');
        await logo.evaluate(image => image.decode());
        assert.ok(await logo.evaluate(image => image.naturalWidth > 0), `${theme} logo loads inside the hosted plugin`);
        const logoUrl = new URL(await logo.getAttribute('src'), origin);
        assert.equal(logoUrl.origin, new URL(origin).origin);
        assert.ok(logoUrl.pathname.startsWith(new URL('deluge-deck-resources/assets/', page.url()).pathname));
        assert.ok(logoUrl.pathname.split('/').pop().startsWith(`${theme}-logo-`), 'Active team logo comes from the packaged resources');
      }
      await page.evaluate(() => {
        Object.defineProperty(document,'hidden',{value:true,configurable:true});
        document.dispatchEvent(new Event('visibilitychange'));
      });
      await page.addStyleTag({content:'*,*::before,*::after { animation:none!important; transition:none!important; caret-color:transparent!important; }'});
      await page.waitForTimeout(500);
      await page.evaluate(() => document.getAnimations().forEach(animation => { animation.pause(); animation.currentTime=0; }));
      const snapshot = () => page.evaluate(() => [...document.querySelectorAll('.app-shell,.app-shell *')].map(el => {
        const r=el.getBoundingClientRect(), s=getComputedStyle(el);
        return {tag:el.tagName, box:[r.x,r.y,r.width,r.height].map(v=>v.toFixed(3)),
          style:['color','background-color','background-image','font-family','font-size','font-weight',
            'border-color','border-width','box-shadow','opacity','transform'].map(key=>s.getPropertyValue(key))};
      }));
      const originalState = await snapshot();
      const original = await page.screenshot();
      const injected = await page.locator('style[data-deluge-deck="true"]').textContent();
      assert.equal(await page.locator('style[data-deluge-deck="true"]').getAttribute('data-theme'), theme, 'Selected theme is assembled before rendering');
      assert.ok(css.length < 500 && !css.includes('@font-face') && !css.includes('data:image/'), 'Optional CSS must not duplicate resources');
      // Deluge may register the style resource again after the theme is active.
      // Replaying it must preserve the complete stylesheet and rendered layout.
      for (let replay = 0; replay < 2; replay++) {
        await page.addScriptTag({content:bootstrap});
        assert.equal(await page.locator('style[data-deluge-deck="true"]').count(), 1, 'Style bootstrap must be idempotent');
        assert.equal(await page.locator('style[data-deluge-deck="true"]').textContent(), injected, 'Late bootstrap preserves the selected theme');
        assert.deepEqual(await snapshot(), originalState, `${theme} ${width}: late bootstrap changed layout`);
      }
      if (theme === 'terminal' && width > 760) {
        assert.equal(await page.locator('.stat-icon').first().isVisible(), false, 'Terminal keeps its text-only stat cards');
        assert.ok(await page.locator('.topbar').evaluate(el => el.getBoundingClientRect().height >= 59), 'Terminal keeps the full CLI header');
      }
      // Both orders are used by Deluge variants. Neither may change rendering.
      for (const placement of ['before','after']) {
        await page.evaluate(({css,placement}) => {
          const canonical = document.querySelector('style[data-deluge-deck="true"]');
          const extra = document.createElement('style');
          extra.id='package-css-check'; extra.textContent=css;
          canonical[placement](extra);
        }, {css,placement});
        await page.evaluate(() => document.fonts.ready);
        await page.waitForTimeout(250);
        await page.evaluate(() => document.getAnimations().forEach(animation => { animation.pause(); animation.currentTime=0; }));
        assert.deepEqual(await snapshot(),originalState, `${theme} ${width}: CSS ${placement} changed computed styles or geometry`);
        const shot = await page.screenshot();
        const difference = await page.evaluate(async ({before,after}) => {
          const pixels = async base64 => {
            const image = new Image(); image.src=`data:image/png;base64,${base64}`;
            await image.decode();
            const canvas=document.createElement('canvas');
            canvas.width=image.width; canvas.height=image.height;
            const context=canvas.getContext('2d'); context.drawImage(image,0,0);
            return context.getImageData(0,0,image.width,image.height).data;
          };
          const a=await pixels(before), b=await pixels(after);
          if (a.length!==b.length) return {max:Infinity,changedPixels:Infinity,mean:Infinity};
          let max=0, sum=0, changedPixels=0;
          for (let i=0;i<a.length;i+=4) {
            let pixelDifference=0;
            for (let channel=0;channel<4;channel++) {
              const delta=Math.abs(a[i+channel]-b[i+channel]);
              pixelDifference=Math.max(pixelDifference,delta); sum+=delta;
            }
            max=Math.max(max,pixelDifference);
            if (pixelDifference>2) changedPixels++;
          }
          return {max,changedPixels,mean:sum/a.length};
        }, {before:original.toString('base64'),after:shot.toString('base64')});
        if (difference.changedPixels > 100 || difference.mean > .002) {
          const {writeFile}=await import('node:fs/promises');
          await writeFile(`/tmp/package-${theme}-before.png`,original);
          await writeFile(`/tmp/package-${theme}-after.png`,shot);
        }
        // Chromium blur/glow compositing occasionally rounds isolated pixels.
        // Computed styles and geometry must match exactly; permit only tiny
        // antialiasing differences at rounded edges in the pixel comparison.
        assert.ok(difference.changedPixels <= 100 && difference.mean <= .002,
          `${theme} ${width}: CSS ${placement} changed rendering (${JSON.stringify(difference)})`);
        await page.locator('#package-css-check').evaluate(el => el.remove());
      }
      assert.deepEqual(errors, []);
      await page.close();
    }
    console.log(`Matching rendering: ${theme}, desktop and phone, with CSS before/after the style script`);
  }
} finally { await browser.close(); }
