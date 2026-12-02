import assert from 'node:assert/strict';
import { chromium, firefox, webkit } from 'playwright';
import { createNativeLayoutFixture } from '../server/native-layout-fixture.mjs';
const webRoot = process.env.DELUGE_WEB_ROOT;
if (!webRoot) throw new Error('Set DELUGE_WEB_ROOT to an installed Deluge ui/web directory. Run npm run build first.');
const server = await createNativeLayoutFixture(webRoot, process.env.AUTOADD_JS_DIR);
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const engine = { chromium, firefox, webkit }[process.env.DECK_BROWSER || 'chromium'];
assert.ok(engine, 'Choose chromium, firefox or webkit');
const browser = await engine.launch(engine === chromium && process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {});
const page = await browser.newPage({ viewport:{width:390,height:730} });
const errors = [];
page.on('pageerror', error => { errors.push(error.message); console.error(error.message); });
page.setDefaultTimeout(8000);
try {
  await page.goto(`http://127.0.0.1:${server.address().port}`);
  await page.waitForFunction(() => window.deluge?.preferences?.rendered);
  await page.waitForFunction(() => {
    const r = document.querySelector('.deck-preferences-window')?.getBoundingClientRect();
    return document.activeElement.matches('.deck-native-category') && scrollX === 0 && scrollY === 0
      && r && r.top >= 0 && r.left >= 0 && r.right <= innerWidth && r.bottom <= innerHeight;
  }, null, { timeout:3000 });
  const pluginTitle = 'Réglages étendus';
  const initialCategory = await page.evaluate(() => deluge.preferences.currentPage);
  await page.evaluate(title => {
    const preferences = deluge.preferences;
    preferences.addPage(new Ext.Panel({ title:'Catégorie temporaire' }));
    preferences.addPage(new Ext.Panel({ title, html:'<button type="button">Plugin action</button>' }));
  }, pluginTitle);
  const mobileCategory = page.getByRole('combobox', { name:'Settings category' });
  await mobileCategory.selectOption(pluginTitle);
  assert.equal(await page.evaluate(() => deluge.preferences.currentPage), pluginTitle);
  await page.setViewportSize({ width:1280, height:900 });
  const desktopCategories = page.getByRole('listbox', { name:'Settings categories' });
  await desktopCategories.getByRole('option', { name:pluginTitle, selected:true }).waitFor();
  await page.evaluate(() => {
    const preferences = deluge.preferences;
    preferences.removePage(preferences.pages['Catégorie temporaire']);
  });
  await desktopCategories.press('Home');
  await desktopCategories.press('End');
  assert.ok(await page.evaluate(title => deluge.preferences.configPanel.getLayout().activeItem === deluge.preferences.pages[title], pluginTitle),
    'Keyboard navigation activates the plugin card after an earlier plugin is removed');
  await page.evaluate(() => { deluge.preferences.addPage(new Ext.Panel({ title:'Catégorie suivante' })); });
  await desktopCategories.getByRole('option', { name:'Catégorie suivante' }).waitFor();
  const categoryIds = await desktopCategories.getByRole('option').evaluateAll(options => options.map(option => option.id));
  assert.equal(new Set(categoryIds).size, categoryIds.length, 'New categories have distinct active-descendant IDs');
  await page.evaluate(() => deluge.preferences.removePage(deluge.preferences.pages['Catégorie suivante']));
  await page.getByRole('button', { name:'Plugin action', exact:true }).focus();
  await page.evaluate(title => deluge.preferences.removePage(deluge.preferences.pages[title]), pluginTitle);
  await desktopCategories.getByRole('option', { name:initialCategory, selected:true }).waitFor();
  assert.ok(await desktopCategories.evaluate(control => control === document.activeElement));
  await page.waitForFunction(title => !Array.from(document.querySelector('.deck-native-category').options)
    .some(option => option.value === title), pluginTitle);
  let count = 0;
  for (const [width, height] of [[1280,900],[768,700],[390,844],[320,568],[844,390]]) {
    await page.setViewportSize({ width, height });
    // Ext.Window schedules a second layout after showing/resizing.
    await page.waitForTimeout(180);
    for (const name of await page.evaluate(() => Object.keys(deluge.preferences.pages))) {
      if (width < 600) {
        await page.getByRole('combobox', { name:'Settings category' }).selectOption(name);
      } else {
        await page.getByRole('option', { name, exact:true }).click();
      }
      const result = await page.evaluate(() => {
        const pref = deluge.preferences;
        const win = pref.el.dom.getBoundingClientRect();
        const panel = pref.configPanel.el.dom.getBoundingClientRect();
        const active = pref.pages[pref.currentPage].el.dom.getBoundingClientRect();
        const footer = [...pref.footer.dom.querySelectorAll('button')].map(button => {
          const r = button.getBoundingClientRect();
          return r.width > 0 && r.left >= win.left && r.right <= win.right + 1 && r.bottom <= innerHeight;
        });
        const clipped = [...pref.pages[pref.currentPage].el.dom.querySelectorAll('.x-fieldset')].some(field => {
          const r = field.getBoundingClientRect();
          return field.scrollWidth > field.clientWidth + 2 || r.right > panel.right + 1;
        });
        const collapsed = [...pref.pages[pref.currentPage].el.dom.querySelectorAll('.x-toggle-field input[type="text"]')]
          .some(input => input.getBoundingClientRect().width < 100);
        // A fitting fieldset can still hide the last words or a spinner arrow
        // inside an Ext wrapper. Measure the actual text lines and controls.
        const clippedContent = [];
        if (innerWidth < 600) {
          const elements = pref.pages[pref.currentPage].el.dom.querySelectorAll('.x-form-cb-label,.x-form-spinner-trigger');
          for (const element of elements) {
            const body = element.closest('.x-fieldset-body');
            if (!body || !element.getClientRects().length) continue;
            const bounds = body.getBoundingClientRect();
            const range = document.createRange();
            range.selectNodeContents(element);
            const rects = element.matches('label') ? range.getClientRects() : element.getClientRects();
            if ([...rects].some(rect => rect.width && (rect.left < bounds.left - 1 || rect.right > bounds.right + 1)))
              clippedContent.push(element.textContent || element.previousElementSibling?.name || 'spinner');
          }
        }
        return { within:win.left >= 0 && win.top >= 0 && win.right <= innerWidth + 1 && win.bottom <= innerHeight + 1,
          panel:panel.width > Math.min(innerWidth - 60, 300) && panel.left >= win.left && panel.right <= win.right + 1,
          active:active.width > 0 && active.left < panel.right && active.right > panel.left,
          footer:footer.length === 3 && footer.every(Boolean), clipped, collapsed, clippedContent };
      });
      assert.ok(result.within && result.panel && result.active && result.footer, `${width} ${name}: ${JSON.stringify(result)}`);
      // Legacy plugins may intentionally scroll tables, but form cards must fit.
      assert.equal(result.clipped, false, `${width} ${name}: fieldset clips controls`);
      assert.equal(result.collapsed, false, `${width} ${name}: folder input collapsed during Ext layout`);
      assert.deepEqual(result.clippedContent, [], `${width} ${name}: text or a spinner falls outside its card`);
      if (process.env.SCREENSHOT_DIR) await page.screenshot({path:`${process.env.SCREENSHOT_DIR}/${width}-${name}.png`});
      if (width === 320 && name === 'Downloads') {
        const checkbox = page.locator('input[name="prioritize_first_last_pieces"]');
        const label = page.locator('.x-form-cb-label').filter({ hasText: 'Prioritize first and last pieces' });
        await label.scrollIntoViewIfNeeded();
        const point = await label.evaluate(element => {
          const range = document.createRange();
          range.selectNodeContents(element);
          const lines = [...range.getClientRects()];
          if (lines.length < 2) return null;
          const last = lines.at(-1);
          return { x:last.left + last.width / 2, y:last.top + last.height / 2 };
        });
        assert.ok(point, 'The full prioritization label wraps across lines');
        const checked = await checkbox.isChecked();
        await page.mouse.click(point.x, point.y);
        assert.equal(await checkbox.isChecked(), !checked, 'The last line toggles its associated checkbox');
        await page.mouse.click(point.x, point.y);
      }
      count++;
    }
  }
  await page.setViewportSize({ width:1280,height:900 });
  await page.waitForTimeout(180);
  const categories = page.getByRole('listbox', { name:'Settings categories' });
  await categories.focus();
  await page.keyboard.press('Home');
  await page.keyboard.press('ArrowDown');
  assert.equal(await page.evaluate(() => deluge.preferences.currentPage), 'Network');
  await page.evaluate(() => deluge.preferences.selectPage('Encryption'));
  const trigger = page.locator('[data-deluge-deck-native-window] .x-form-arrow-trigger').first();
  await trigger.click();
  if(process.env.SCREENSHOT_DIR) await page.screenshot({path:process.env.SCREENSHOT_DIR+'/dropdown.png'});
  const option = page.locator('.x-combo-list:visible .x-combo-list-item').last();
  await option.click();
  assert.equal(await page.evaluate(() => deluge.preferences.isVisible()), true, 'Selecting a body-level dropdown must not dismiss Preferences');
  await page.evaluate(() => deluge.preferences.selectPage('Plugins'));
  const plugin = page.getByRole('checkbox', { name:'AutoAdd', exact:true });
  await plugin.focus();
  await page.getByRole('region', { name:'Details', exact:true }).getByText('Fixture maintainer').waitFor();
  await page.setViewportSize({ width:320,height:568 });
  await page.getByRole('combobox', { name:'Settings category' }).waitFor();
  const pluginDetails = page.getByRole('region', { name:'Details', exact:true });
  assert.ok(await pluginDetails.evaluate(panel => panel.scrollWidth <= panel.clientWidth + 1), 'Long plugin metadata wraps on phones');
  await plugin.focus();
  await page.keyboard.press('Space');
  await page.waitForFunction(() => document.activeElement.getAttribute('aria-label') === 'AutoAdd'
    && document.activeElement.getAttribute('aria-checked') === 'true');
  await page.keyboard.press('Space');
  assert.equal(await plugin.getAttribute('aria-checked'), 'false');
  assert.deepEqual(await page.evaluate(() => window.fixtureWrites.filter(([method]) => method.endsWith('_plugin')).map(([method]) => method)), ['enable_plugin', 'disable_plugin']);
  await page.setViewportSize({ width:1280,height:900 });
  await page.getByRole('button', { name:'Install', exact:true }).click();
  await page.getByRole('button', { name:'Browse...', exact:true }).waitFor({state:'visible'});
  await page.locator('.x-window:visible').last().locator('.x-tool-close').click();
  await page.getByRole('button', { name:'Close', exact:true }).click();
  assert.equal(await page.evaluate(() => deluge.preferences.isVisible()), false);
  const returned = await page.evaluate(() => {
    const root = document.getElementById('deluge-deck-root');
    const button = document.createElement('button');
    root.appendChild(button);
    return !root.inert && button.dispatchEvent(new PointerEvent('pointerdown', { bubbles:true, cancelable:true }));
  });
  assert.ok(returned, 'Closing native Preferences restores the dashboard and releases its next click');
  await page.evaluate(() => window.__DELUGE_DECK_SHOW_NATIVE_PREFERENCES__());
  assert.equal(await page.evaluate(() => deluge.preferences.isVisible()), true);
  await page.evaluate(() => {
    window.__DELUGE_DECK_SHOW_NATIVE_PREFERENCES__();
    document.dispatchEvent(new KeyboardEvent('keydown', { key:'Escape', bubbles:true }));
  });
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  assert.equal(await page.locator('.deck-preferences-window').isVisible(), false, 'A queued layout must not reopen a dismissed window');
  assert.deepEqual(errors, []);
  console.log(`Verified ${count} real Deluge settings layouts, dropdown selection, plugin dialog, close and reopen.`);
} finally { await browser.close(); await new Promise(resolve => server.close(resolve)); }
