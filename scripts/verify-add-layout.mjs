import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { chromiumOptions } from './chromium-options.mjs';
import { THEMES } from '../src/app/themes.js';

const base = process.env.DECK_PREVIEW_URL || 'http://127.0.0.1:8118';
assert.equal((await fetch(`${base}/api/health`).then(response => response.json())).mode, 'demo');
const browser = await chromium.launch(chromiumOptions);
async function verifyCorrections() {
  const page = await browser.newPage({ viewport: { width:320, height:568 }, reducedMotion:'reduce' });
  page.setDefaultTimeout(6000);
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.addInitScript(() => {
    localStorage.setItem('deck-theme', 'light');
    Object.defineProperty(window, 'visualViewport', { value:Object.assign(new EventTarget(), { height:568, offsetTop:0 }) });
    Object.defineProperty(navigator, 'clipboard', { value:{
      readText: () => new Promise(resolve => { window.finishPaste = resolve; }),
    } });
  });
  await page.goto(base);
  await page.getByRole('button', { name:'Add torrent', exact:true }).first().click();
  const dialog = page.getByRole('dialog', { name:'Review torrent' });
  const button = name => dialog.getByRole('button', { name, exact:true });
  const focused = locator => locator.evaluate(element => element === document.activeElement);
  const choose = dialog.getByRole('button', { name:/Choose torrent files/ });
  const fileChooser = page.waitForEvent('filechooser');
  await choose.press('Enter');
  await (await fileChooser).setFiles(['one.torrent','two.torrent'].map(name => ({
    name, mimeType:'application/x-bittorrent', buffer:Buffer.from('d'),
  })));
  await button('Show issue').waitFor();
  assert.ok(await focused(button('Browse')), 'Replacing the picker keeps focus on Browse');
  await button('Queue 2').click();
  await button('Remove one.torrent').press('Enter');
  assert.ok(await focused(dialog.locator('.torrent-review-name')), 'Focus follows the next queued torrent');
  await button('Remove two.torrent').press('Enter');
  assert.ok(await focused(choose), 'Removing the last file returns focus to the empty picker');

  const magnet = dialog.getByLabel('Magnet URI');
  const url = dialog.getByRole('textbox', { name:'Torrent URL' });
  const add = button('Add to Deluge');
  const direct = 'https://example.test/demo.torrent';
  const typed = 'magnet:?xt=urn:btih:' + 'a'.repeat(40);
  await button('Magnet link').click();
  await magnet.fill('magnet:?xt=urn:btih:bad');
  await page.evaluate(() => {
    visualViewport.height = 280;
    visualViewport.dispatchEvent(new Event('resize'));
  });
  await page.waitForFunction(() => {
    const field = document.activeElement;
    if (field.getAttribute('aria-invalid') !== 'true') return false;
    const hint = document.getElementById(field.getAttribute('aria-describedby'));
    const body = field.closest('.add-form-body').getBoundingClientRect();
    return field.getBoundingClientRect().top >= body.top && hint.getBoundingClientRect().bottom <= Math.min(body.bottom, 280);
  });
  assert.ok(await add.isDisabled());
  await magnet.fill(direct);
  await button('Use as torrent URL').press('Enter');
  assert.equal(await url.inputValue(), direct);
  assert.ok(await add.isEnabled());
  await url.fill('relative.torrent');
  assert.equal(await url.getAttribute('aria-invalid'), 'true');
  assert.ok(await add.isDisabled());
  await url.fill(typed);
  assert.equal(await button('Use as magnet link').count(), 0, 'An existing Magnet draft is left intact');
  await button('Magnet link').click();
  assert.equal(await magnet.inputValue(), direct);
  await button('Paste link').click();
  await page.evaluate(() => window.finishPaste('not a link'));
  const notice = dialog.getByText('Copy a magnet link or direct torrent URL first.');
  await notice.waitFor();
  await magnet.fill(typed);
  assert.ok(await notice.isHidden());
  await button('Paste link').click();
  await magnet.fill(typed + '&dn=Newer');
  await page.evaluate(link => window.finishPaste(link), direct);
  await page.evaluate(() => new Promise(requestAnimationFrame));
  assert.equal(await magnet.inputValue(), typed + '&dn=Newer', 'Delayed clipboard completion cannot replace an edit or change tabs');
  assert.ok(await focused(magnet));
  assert.ok(await add.isEnabled());
  assert.deepEqual(errors, []);
  await page.close();
  console.log('Verified file-picker focus, invalid links, manual corrections and delayed clipboard reads at 320px.');
}
async function verifyAllThemes() {
  let count = 0;
  const page = await browser.newPage({ reducedMotion: 'reduce' });
  page.setDefaultTimeout(8000);
  await page.goto(base);
  await page.locator('.app-shell').waitFor();
  for (const width of [1280, 390, 320]) {
    await page.setViewportSize({ width, height: 900 });
    for (const [theme] of THEMES) {
      console.log(`Checking ${theme} ${width}`);
      await page.evaluate(value => localStorage.setItem('deck-theme', value), theme);
      await page.reload({ waitUntil: 'domcontentloaded' });
      await page.locator('.app-shell').waitFor();
      await page.waitForFunction(value => document.documentElement.dataset.theme === value, theme);
      await page.keyboard.press('a');
      await page.getByRole('button', { name: 'Magnet link', exact: true }).click();
      await page.getByLabel('Magnet URI', { exact: true }).fill(`magnet:?xt=urn:btih:0123456789012345678901234567890123456789&dn=${encodeURIComponent('100% complete — ' + 'LongName'.repeat(20))}`);
      const preview = page.locator('.magnet-preview');
      const bounds = await preview.evaluate(element => {
        const rect = element.getBoundingClientRect();
        const panel = element.closest('.link-panel').getBoundingClientRect();
        return { width: rect.width, left: rect.left, right: rect.right, panelLeft: panel.left, panelRight: panel.right };
      });
      assert.ok(bounds.width > 100, `${theme} ${width}: collapsed preview`);
      assert.ok(bounds.left >= bounds.panelLeft && bounds.right <= bounds.panelRight + 1, `${theme} ${width}: preview outside panel`);
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, `${theme} ${width}: page overflow`);
      const add = page.locator('.add-modal .modal-foot .primary-button');
      await add.scrollIntoViewIfNeeded();
      assert.equal(await add.evaluate(element => {
        const rect = element.getBoundingClientRect();
        const target = document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2);
        return element === target || element.contains(target);
      }), true, `${theme} ${width}: Add button covered`);
      if (theme === 'forest') await page.screenshot({ path: `/tmp/deck-97-add-${width}.png` });
      count++;
    }
    console.log(`Add dialog fits ${THEMES.length} themes at ${width}px.`);
  }
  console.log(`Verified ${count} magnet preview layouts and reachable Add buttons.`);
}
try {
  await verifyCorrections();
  if (!process.argv.includes('--smoke')) await verifyAllThemes();
} finally {
  await browser.close();
}
