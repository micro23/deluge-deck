import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { chromium } from 'playwright';
import { THEMES } from '../src/app/themes.js';
import { SPORTS_CLUBS } from '../src/app/sports-clubs.js';
import { contrastRatio } from '../server/theme-contrast.mjs';

const origin = process.env.DECK_PREVIEW_URL || 'http://127.0.0.1:8118';
assert.equal((await fetch(`${origin}/api/health`).then(r => r.json())).mode, 'demo', 'Use the fictional demo library');
const output = process.env.SCREENSHOT_DIR || '/tmp/deck-theme-review';
await mkdir(output, { recursive: true });
const browser = await chromium.launch({ channel:'chrome', headless:true });
const results = [];
const redesignedThemes = {
  light: '.notebook-brand:visible',
  ocean: '.ocean-bandwidth-module',
  sunset: '.sunset-ticket-strip',
  dark: '.midnight-observations',
};
const primaryMetric = { darkhand: '.dh-stat strong', ocean: '.ocean-rates strong' };
const requested = process.env.DECK_VERIFY_THEMES?.split(',');
if (requested) assert.ok(requested.every(id => THEMES.some(([theme]) => theme === id)), 'Unknown verification theme');
try {
  for (const [theme] of THEMES) {
    if (requested && !requested.includes(theme)) continue;
    const page = await browser.newPage({ reducedMotion:'reduce' });
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.addInitScript(t => localStorage.setItem('deck-theme', t), theme);
    for (const [width,height] of [[1456,900],[1200,900],[820,1000],[390,844],[320,740]]) {
      await page.setViewportSize({width,height});
      await page.goto(origin);
      const metric = primaryMetric[theme] || '.stat-card strong';
      await page.locator(metric).first().waitFor();
      await page.waitForFunction(selector => /\d/.test(document.querySelector(selector)?.textContent || '') && document.querySelector(selector).textContent !== '0', metric);
      await page.evaluate(() => document.fonts.ready);
      // Auto sizing runs after font loading and ResizeObserver delivery.
      await page.waitForTimeout(250);
      if (redesignedThemes[theme]) {
        await page.locator(redesignedThemes[theme]).waitFor({ state: 'attached' });
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), `${theme} ${width}: layout fits the viewport`);
        if (theme === 'light' && width > 760) {
          const ruling = await page.locator('.table-shell').evaluate(el => el.style.getPropertyValue('--paper-column-lines'));
          assert.match(ruling, /^linear-gradient\(90deg,/, 'Paper extends the live table columns into the notebook ruling');
        }
        if (theme === 'ocean' && width >= 1200) {
          const [table, sonar] = await Promise.all([
            page.locator('.table-shell').boundingBox(),
            page.locator('.ocean-sonar-module').boundingBox(),
          ]);
          assert.ok(table && sonar && sonar.x >= table.x + table.width - 1, 'Ocean sonar shares the screen alongside the transfer list');
          const legend = page.getByRole('button', { name: 'Filter paused torrents' });
          await legend.click();
          await page.waitForFunction(() => document.querySelectorAll('.table-shell tr[data-virtual-index]').length === 1);
          await legend.click();
          await page.waitForFunction(() => document.querySelectorAll('.table-shell tr[data-virtual-index]').length === 4);
        }
        if (theme === 'sunset' && width >= 1200)
          assert.ok((await page.locator('.sidebar').boundingBox()).width > width * .9, 'Sunset library navigation spans the dashboard like a railway counter');
        if (theme === 'dark' && width >= 1200) {
          const [table, instruments] = await Promise.all([
            page.locator('.table-shell').boundingBox(),
            page.locator('.midnight-observations').boundingBox(),
          ]);
          assert.ok(table && instruments && instruments.y >= table.y + table.height - 1, 'Midnight telemetry sits beneath the transfer log');
        }
        const colors = await page.locator('html').evaluate(root => {
          const style = getComputedStyle(root);
          const tokens = ['bg','surface','surface-2','surface-3','text','muted','muted-2','cyan','green','amber','danger','violet','accent-fg'];
          return Object.fromEntries(tokens.map(key => [key,style.getPropertyValue('--' + key).trim()]));
        });
        for (const role of ['text','muted','muted-2','cyan','green','amber','danger','violet']) {
          for (const surface of ['bg','surface','surface-2','surface-3']) {
            assert.ok(contrastRatio(colors[role], colors[surface]) >= 7, `${theme}: ${role} on ${surface} falls below 7:1`);
          }
        }
        assert.ok(contrastRatio(colors['accent-fg'], colors.cyan) >= 7, `${theme}: primary button text falls below 7:1`);
      }
      if (SPORTS_CLUBS[theme]) {
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), `${theme} layout fits the viewport`);
        const masthead = page.locator(theme === 'mets' ? '.mets-masthead' : theme === 'yankees' ? '.yankees-masthead' : '.sports-masthead');
        assert.equal(await masthead.isVisible(), true);
        const venueArt = await masthead.locator('.sports-venue-art img').evaluate(async image => {
          await image.decode();
          return { source: new URL(image.currentSrc).pathname, width: image.getBoundingClientRect().width };
        });
        assert.match(venueArt.source, new RegExp(`/${theme}-stadium-optimized-`));
        assert.ok(venueArt.width >= (await masthead.boundingBox()).width / 2, `${theme}: venue art anchors the masthead`);
        const heritage = await page.locator('.sports-facts').evaluate(el => {
          const hex = color => '#' + color.match(/\d+/g).slice(0,3).map(v => Number(v).toString(16).padStart(2,'0')).join('');
          return { background:hex(getComputedStyle(el).backgroundColor), text:[...el.querySelectorAll('strong,small,span')].filter(node => node.getBoundingClientRect().width).map(node => ({text:node.textContent,color:hex(getComputedStyle(node).color),fits:node.scrollWidth <= node.clientWidth + 1})) };
        });
        assert.ok(heritage.text.every(sample => sample.fits && contrastRatio(sample.color,heritage.background) >= 7), `${theme} ${width}: heritage text meets 7:1 and fits`);
        assert.match(await masthead.textContent(), new RegExp(String(SPORTS_CLUBS[theme].opened)));
        if (width > 760) {
          const icons = await page.locator('.sports-stat-icon').evaluateAll(nodes => nodes.map(node => {
            const box = node.getBoundingClientRect(),badge=node.parentElement.getBoundingClientRect();
            return {width:box.width,height:box.height,fits:box.left>=badge.left && box.right<=badge.right && box.top>=badge.top && box.bottom<=badge.bottom,color:getComputedStyle(node).color,background:getComputedStyle(node.parentElement).backgroundColor};
          }));
          assert.equal(icons.length,4);
          const iconSize = width <= 900 ? 16 : width <= 1280 ? 21 : 28;
          assert.ok(icons.every(icon => icon.width >= iconSize && icon.height >= iconSize && icon.fits), `${theme} icons are visible and contained`);
          const hex = color => '#' + color.match(/\d+/g).slice(0,3).map(v => Number(v).toString(16).padStart(2,'0')).join('');
          assert.ok(icons.every(icon => contrastRatio(hex(icon.color),hex(icon.background)) >= 3), `${theme} icon contrast meets 3:1`);
        }
        if (width > 760) assert.ok(await masthead.evaluate(el => {
          const box = el.getBoundingClientRect();
          return [...el.children].filter(child => child.tagName !== 'svg').every(child => {
            const rect = child.getBoundingClientRect();
            return rect.left >= box.left && rect.right <= box.right && rect.top >= box.top && rect.bottom <= box.bottom;
          });
        }), `${theme} masthead text fits without clipping`);
      }
      const cards = await page.locator('.stat-card').evaluateAll((nodes, isNewSports) => nodes.map(card => {
        const box = card.getBoundingClientRect();
        const text = card.children[1];
        const logos = [...card.querySelectorAll('.theme-detail')].map(n => n.getBoundingClientRect());
        return {width:box.width, textFits:[...text.children].every(el => {
          const r=el.getBoundingClientRect();
          return !r.width || (r.left >= box.left && r.right <= box.right && el.scrollWidth <= el.clientWidth+1 && (!isNewSports || (r.top >= box.top + 3 && r.bottom <= box.bottom - 3)));
        }),
          seals:logos.length === 2 && logos.every(r => innerWidth > 760 && innerWidth <= 1280
            ? r.width === 0 && r.height === 0
            : r.left >= box.left && r.right <= box.right && r.bottom <= box.bottom),
          matched:logos.length === 2 && Math.abs(logos[0].width-logos[1].width)<1,
          font:parseFloat(getComputedStyle(text.querySelector('span')).fontSize)};
      }), Boolean(SPORTS_CLUBS[theme]?.material));
      if (theme === 'darkhand') {
        assert.equal(await page.locator('.dh-stat').count(), 6);
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
      }
      // Matrix and USA keep artwork in the masthead and telemetry cards free of seals.
      assert.ok(cards.every(c => c.textFits && (['matrix', 'independence', 'dark', 'light', 'ocean', 'forest', 'sunset'].includes(theme) || (c.seals && c.matched))), `${theme} ${width}: ${JSON.stringify(cards)}`);
      if (width > 760) {
        for (const handle of await page.locator('.column-resize-handle').all()) {
          await handle.scrollIntoViewIfNeeded();
          await handle.evaluate(el => {
            const shell=el.closest('.table-shell'),r=el.getBoundingClientRect(),s=shell.getBoundingClientRect();
            shell.scrollLeft += (r.left+r.right-s.left-s.right)/2;
          });
          const styles = await handle.evaluate(el => ({opacity:getComputedStyle(el).opacity, color:getComputedStyle(el,'::after').backgroundColor, width:el.getBoundingClientRect().width}));
          assert.equal(styles.opacity,'1');
          assert.notEqual(styles.color,'rgba(0, 0, 0, 0)');
          assert.ok(styles.width >= 12);
          const before = Number(await handle.getAttribute('aria-valuenow'));
          const min=Number(await handle.getAttribute('aria-valuemin')),max=Number(await handle.getAttribute('aria-valuemax'));
          const direction=before < (min+max)/2 ? 1 : -1;
          const box = await handle.boundingBox();
          await page.mouse.move(box.x+box.width/2,box.y+box.height/2);
          await page.mouse.down(); await page.mouse.move(box.x+box.width/2+35*direction,box.y+box.height/2,{steps:5}); await page.mouse.up();
          await page.waitForFunction(({before,label,direction}) => (Number(document.querySelector(`[aria-label="${label}"]`).getAttribute('aria-valuenow'))-before)*direction > 10, {before,direction,label:await handle.getAttribute('aria-label')});
          await handle.focus(); const resized = Number(await handle.getAttribute('aria-valuenow'));
          await page.keyboard.press(resized > min ? 'ArrowLeft' : 'ArrowRight');
          await page.waitForFunction(({resized,label}) => Number(document.querySelector(`[aria-label="${label}"]`).getAttribute('aria-valuenow')) !== resized, {resized,label:await handle.getAttribute('aria-label')});
          await page.keyboard.press('Home');
        }
        await page.locator('.table-shell').evaluate(el => el.scrollLeft=0);
      }
      const stress = await page.locator('.stat-card').evaluateAll(cards => cards.slice(0,2).map(card => {
        const el=card.querySelector('strong'),original=el.textContent; el.textContent='999.9 MB/s';
        const r=el.getBoundingClientRect(),box=card.getBoundingClientRect();
        const fits=r.left>=box.left && r.right<=box.right && el.scrollWidth<=el.clientWidth+1;
        el.textContent=original; return fits;
      }));
      assert.ok(stress.every(Boolean), `${theme} ${width}: long speed values overflow`);
      await page.screenshot({path:`${output}/${theme}-${width}.png`});
      // Save foreground samples and a matching background render for contrast QA.
      const samples = await page.evaluate(() => [...document.querySelectorAll('.stat-card span,.stat-card small,.table-shell th,.state-badge,.torrent-name strong,.mobile-transfer-name')].filter(el => {
        const r=el.getBoundingClientRect();return r.width && r.height && r.x>=0 && r.right<=innerWidth && r.bottom<=innerHeight;
      }).map(el => {const r=el.getBoundingClientRect();return {text:el.textContent,color:getComputedStyle(el).color,x:r.x,y:r.y,w:r.width,h:r.height};}));
      await page.addStyleTag({content:'.stat-card span,.stat-card small,.table-shell th,.state-badge,.torrent-name strong,.mobile-transfer-name { color:transparent!important; text-shadow:none!important; }'});
      await page.screenshot({path:`${output}/${theme}-${width}-background.png`});
      results.push({theme,width,cards,samples});
    }
    assert.deepEqual(errors,[]); await page.close();
    console.log(`Verified ${theme}: five sizes, every column resized by pointer and keyboard`);
  }
  await writeFile(`${output}/audit.json`,JSON.stringify(results));
} finally {await browser.close();}
