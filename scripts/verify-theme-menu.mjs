import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { chromiumOptions } from './chromium-options.mjs';
import { THEMES, THEME_CATEGORIES } from '../src/app/themes.js';
import { SPORTS_CLUBS, SPORTS_GROUPS } from '../src/app/sports-clubs.js';
const ordered = THEME_CATEGORIES.flatMap(category => category.themes);
const last = THEMES.find(([id]) => id === ordered.at(-1));
const requested = process.env.DECK_VERIFY_THEMES?.split(',');
if (requested) assert.ok(requested.every(id => THEMES.some(([theme]) => theme === id)), 'Unknown verification theme');

const origin = process.env.DECK_PREVIEW_URL || 'http://127.0.0.1:8118';
assert.equal((await fetch(`${origin}/api/health`).then(r => r.json())).mode, 'demo');
const browser = await chromium.launch(chromiumOptions);
try {
  // Include a 1280x720 desktop at an effective 200% zoom, plus the visible
  // portion of a small phone while its keyboard is up.
  for (const [width, height, scale, available] of [[1024,480,1,480], [600,320,1,320], [640,360,2,360], [320,568,1,283]]) {
    const page = await browser.newPage({ viewport:{width,height}, deviceScaleFactor:scale, reducedMotion:'reduce' });
    page.setDefaultTimeout(6500);
    await page.addInitScript(({ height, available }) => {
      localStorage.setItem('deck-theme', 'canadiens');
      if (height !== available) Object.defineProperty(window, 'visualViewport', {
        value:Object.assign(new EventTarget(), { height, offsetTop:0 }),
      });
    }, { height, available });
    await page.goto(origin);
    await page.getByRole('button', { name:/Choose color theme/ }).click();
    const gallery = page.getByRole('dialog', { name:'Dashboard themes' });
    const search = gallery.getByRole('searchbox');
    const cards = gallery.locator('.theme-gallery-option');
    await search.waitFor();
    if (available < height) await page.evaluate(height => {
      window.visualViewport.height = height;
      window.visualViewport.dispatchEvent(new Event('resize'));
    }, available);
    // Container queries can reflow the heading a frame after the keyboard opens.
    await page.waitForFunction(limit => {
      const el = document.querySelector('.theme-gallery-dialog');
      const list = el.querySelector('.theme-gallery-scroll');
      const label = list.querySelector('.theme-gallery-caption strong').getBoundingClientRect();
      return el.getBoundingClientRect().bottom <= limit + 1 && label.bottom <= list.getBoundingClientRect().bottom
        && list.scrollWidth <= list.clientWidth + 1
        && el.scrollWidth <= el.clientWidth + 1;
    }, available);
    for (const [term, expected] of [['New York Yankees','NY Yankees'], ["St. Patrick's",'St. Patrick’s'], ['Montréal Canadiens','Montreal Canadiens']]) {
      await search.fill(term);
      assert.deepEqual(await cards.evaluateAll(items => items.map(item => item.getAttribute('aria-label'))), [expected]);
    }
    await search.press('Enter');
    assert.equal(await page.locator(':focus').getAttribute('aria-label'), 'Montreal Canadiens');
    await page.keyboard.press('Escape');
    assert.equal(await search.inputValue(), '');
    assert.ok(await search.evaluate(el => document.activeElement === el));
    await search.press('ArrowUp');
    assert.equal(await page.locator(':focus').getAttribute('aria-label'), last[1]);
    await search.fill('New York Yankees');
    await search.press('ArrowDown');
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => document.documentElement.dataset.theme === 'yankees');
    await gallery.waitFor({ state:'hidden' });
    await page.close();
  }
  console.log('Verified full team names, punctuation, keyboard selection and short gallery viewports.');
  const sizes = process.argv.includes('--smoke') ? [] : [[1600, 900], [1024, 600], [820, 580], [390, 844], [320, 568]];
  for (const [width, height] of sizes) {
    const page = await browser.newPage({ viewport:{width,height}, reducedMotion:'reduce' });
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    page.on('response', response => { if (response.url().startsWith(origin) && response.status() >= 400) errors.push(`${response.status()} ${response.url()}`); });
    await page.goto(origin, {waitUntil:'networkidle'});
    const trigger = page.getByRole('button', {name:/Choose color theme/});
    const gallery = page.getByRole('dialog', {name:'Dashboard themes'});
    const search = gallery.getByRole('searchbox', {name:'Search themes'});
    const cards = gallery.locator('.theme-gallery-option');
    const open = async () => {
      await trigger.click();
      await gallery.waitFor();
    };
    await open();
    assert.equal(await cards.count(), THEMES.length);
    await page.waitForFunction(() => getComputedStyle(document.querySelector('.theme-preview')).backgroundImage.includes('url('));
    const loadedBeforeScroll = await gallery.locator('.theme-preview').evaluateAll(previews =>
      previews.filter(preview => getComputedStyle(preview).backgroundImage.includes('url(')).length);
    assert.ok(loadedBeforeScroll > 0 && loadedBeforeScroll < THEMES.length / 2,
      `${width}px initially loads ${loadedBeforeScroll} preview images`);
    for (const category of THEME_CATEGORIES) {
      assert.equal(await gallery.getByRole('region', {name:category.label}).locator('.theme-gallery-option').count(), category.themes.length);
    }
    for (const group of SPORTS_GROUPS) assert.equal(await gallery.getByRole('group', {name:group.label, exact:true}).locator('.theme-gallery-option').count(), group.themes.length);
    assert.equal(await search.evaluate(el => el === document.activeElement), true);
    await gallery.getByRole('button', {name:'Sports', exact:true}).click();
    await search.fill('Hockey');
    assert.equal(await cards.count(), SPORTS_GROUPS.find(group => group.label === 'Hockey').themes.length);
    await search.fill('xyz misses everything');
    await gallery.getByText('No matching themes').waitFor();
    await gallery.getByRole('button', {name:'Clear filters'}).click();
    assert.equal(await cards.count(), THEMES.length);
    await search.fill('no results');
    await gallery.getByRole('button', {name:/Show current theme/}).click();
    assert.equal(await cards.count(), THEMES.length);
    assert.ok(await gallery.locator('.theme-gallery-option[aria-pressed="true"]').evaluate(el => {
      const rect = el.getBoundingClientRect();
      return document.activeElement === el && el.contains(document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2));
    }), 'Show current theme resets filters and brings the active card into view');
    await cards.first().focus();
    const galleryPosition = () => page.locator(':focus').evaluate(button => {
      const rect = button.getBoundingClientRect();
      return { x: rect.x, y: rect.y + button.closest('.theme-gallery-scroll').scrollTop };
    });
    const firstPosition = await galleryPosition();
    await page.keyboard.press('ArrowDown');
    const nextRow = await galleryPosition();
    assert.ok(nextRow.y > firstPosition.y && Math.abs(nextRow.x - firstPosition.x) < 2,
      `${width}px ArrowDown stays in the same gallery column`);
    await page.keyboard.press('ArrowUp');
    assert.equal(await cards.first().evaluate(card => document.activeElement === card), true);
    await page.keyboard.press('End');
    assert.equal(await page.locator(':focus').getAttribute('aria-label'), last[1]);
    await page.waitForFunction(() => getComputedStyle(document.activeElement.querySelector('.theme-preview')).backgroundImage.includes('url('));
    await page.keyboard.press('ArrowRight');
    assert.equal(await page.locator(':focus').getAttribute('aria-label'), 'Darkhand');
    await page.keyboard.press('ArrowLeft');
    assert.equal(await page.locator(':focus').getAttribute('aria-label'), last[1]);
    await page.keyboard.press('Escape');
    assert.equal(await trigger.getAttribute('aria-expanded'), 'false');
    assert.equal(await trigger.evaluate(el => el === document.activeElement), true);
    for (const id of requested || Object.keys(SPORTS_CLUBS)) {
      if (requested && !requested.includes(id)) continue;
      await open();
      const [ , label ] = THEMES.find(([key]) => key === id);
      const item = gallery.getByRole('button', {name:label, exact:true});
      await item.scrollIntoViewIfNeeded();
      const popover = await gallery.boundingBox();
      assert.ok(popover.x >= 0 && popover.x + popover.width <= width + 1);
      assert.ok(popover.y >= 0 && popover.y + popover.height <= height + 1);
      await page.waitForFunction(label => [...document.querySelectorAll('.theme-gallery-option')]
        .some(option => option.getAttribute('aria-label') === label &&
          getComputedStyle(option.querySelector('.theme-preview')).backgroundImage.includes('url(')), label);
      await item.click();
      await page.waitForFunction(theme => document.documentElement.dataset.theme === theme, id);
      assert.equal(await page.locator('html').getAttribute('data-theme'), id);
      assert.equal(await page.evaluate(() => localStorage.getItem('deck-theme')), id);
      await page.reload({waitUntil:'networkidle'});
      assert.equal(await page.locator('html').getAttribute('data-theme'), id);
      if (SPORTS_CLUBS[id] && width > 760) {
        assert.equal(await page.locator('.sports-identity img').evaluate(el => el.complete && el.naturalWidth > 0), true);
      } else if (SPORTS_CLUBS[id]) {
        assert.equal(await page.locator('.sports-mobile-brand img').evaluate(el => el.complete && el.naturalWidth > 0), true);
      }
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
      await open();
      assert.equal(await gallery.getByRole('button', { name: label, exact: true }).getAttribute('aria-pressed'), 'true');
      await page.keyboard.press('Escape');
    }
    assert.deepEqual(errors, []);
    await page.close();
    console.log(`Verified grouped picker, keyboard navigation, sports selection, assets, and persistence at ${width}px`);
  }
} finally { await browser.close(); }
