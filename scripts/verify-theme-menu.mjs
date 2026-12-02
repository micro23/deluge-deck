import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { THEMES, THEME_CATEGORIES } from '../src/app/themes.js';
import { SPORTS_CLUBS, SPORTS_GROUPS } from '../src/app/sports-clubs.js';
const ordered = THEME_CATEGORIES.flatMap(category => category.themes);
const last = THEMES.find(([id]) => id === ordered.at(-1));
const requested = process.env.DECK_VERIFY_THEMES?.split(',');
if (requested) assert.ok(requested.every(id => THEMES.some(([theme]) => theme === id)), 'Unknown verification theme');

const origin = process.env.DECK_PREVIEW_URL || 'http://127.0.0.1:8118';
assert.equal((await fetch(`${origin}/api/health`).then(r => r.json())).mode, 'demo');
const browser = await chromium.launch({ channel:'chrome', headless:true });
try {
  for (const [width, height] of [[1600, 900], [1024, 600], [820, 580], [390, 844], [320, 568]]) {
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
