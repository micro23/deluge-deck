import assert from 'node:assert/strict';
import { launchVerificationBrowser } from './verification-browser.mjs';
import { settleLibrary } from './settle-library.mjs';
import { THEMES } from '../src/app/themes.js';
import { tableStorageKey } from '../src/app/terminal-theme.js';

const preview = process.env.DECK_PREVIEW_URL || 'http://127.0.0.1:8118';
const requested = process.env.DECK_VERIFY_THEMES?.split(',');
const browser = await launchVerificationBrowser();
try {
  for (const [theme] of THEMES) {
    if (requested && !requested.includes(theme)) continue;
    const page = await browser.newPage();
    await page.addInitScript(theme => localStorage.setItem('deck-theme', theme), theme);
    for (const width of [1600, 1200, 761, 900]) {
      await page.setViewportSize({width, height:1000});
      if (page.url() === 'about:blank') await page.goto(preview);
      await page.locator('.auto-sized-table tr[data-virtual-index]').first().waitFor();
      await settleLibrary(page);
      const bounds = await page.locator('.table-shell').evaluate(shell => ({
        available:shell.clientWidth, scroll:shell.scrollWidth,
        table:shell.querySelector('table').getBoundingClientRect().width,
        hidden:[...shell.querySelectorAll('thead th[data-column]')].filter(th => !th.getBoundingClientRect().width).length,
      }));
      assert.ok(bounds.scroll <= bounds.available + 1, `${theme} ${width}: horizontal overflow ${JSON.stringify(bounds)}`);
      assert.equal(bounds.hidden,0,`${theme}: no enabled columns hidden`);
      const issues = await page.locator('.table-shell').evaluate(shell => {
        const problems = [];
        const table = shell.querySelector('table:not(.column-measure-table)');
        const row = table.querySelector('tr[data-virtual-index]');
        for (const header of table.querySelectorAll('th[data-column]')) {
          const key = header.dataset.column;
          const rect = header.getBoundingClientRect();
          const cell = row.querySelector(`td[data-column="${key}"]`).getBoundingClientRect();
          if (Math.abs(rect.left - cell.left) > 1 || Math.abs(rect.right - cell.right) > 1)
            problems.push(`${key} header out of alignment`);
          const range = document.createRange();
          range.selectNodeContents(header.querySelector('.sort-button'));
          if (range.getClientRects().length > 1) problems.push(`${key} header wraps`);
        }
        for (const label of table.querySelectorAll('.table-state-label,.progress-wrap > span')) {
          const range = document.createRange();
          range.selectNodeContents(label);
          if (label.scrollWidth > label.clientWidth + 1 || new Set([...range.getClientRects()].map(r => Math.round(r.top))).size > 1)
            problems.push(`${label.textContent} clipped or split`);
        }
        const title = row.querySelector('.torrent-name strong');
        const original = title.textContent;
        title.textContent = 'Long.Unbroken.Release.Name.'.repeat(12);
        const titleBox = title.getBoundingClientRect();
        const nameCell = title.closest('td').getBoundingClientRect();
        if (titleBox.height > 3 * parseFloat(getComputedStyle(title).lineHeight) + 1 ||
            titleBox.right > nameCell.right + 1 || title.scrollWidth > title.clientWidth + 1)
          problems.push('long name escapes its three-line slot');
        title.textContent = original;
        return problems;
      });
      assert.deepEqual(issues, [], `${theme} ${width}: ${issues.join(', ')}`);
    }
    const nameLayout = await page.locator('.torrent-name').first().evaluate(name => {
      const box = name.getBoundingClientRect();
      const range = document.createRange();
      range.selectNodeContents(name.querySelector('strong'));
      return {
        rightGap:name.parentElement.getBoundingClientRect().right-box.right,
        indents:[...range.getClientRects()].map(line=>Math.abs(line.left-box.left)),
      };
    });
    assert.ok(nameLayout.rightGap<=2 && nameLayout.indents.every(indent=>indent<=1), `${theme}: names use all remaining width and align left`);
    await page.close();
    console.log(`PASS ${theme}: columns fit wide and narrow panes`);
  }
  for (const theme of ['forest', 'terminal', 'darkhand']) {
    if (requested && !requested.includes(theme)) continue;
    const page = await browser.newPage({ viewport: { width: 900, height: 1000 } });
    await page.addInitScript(({ theme, widthsKey }) => {
      localStorage.setItem('deck-theme', theme);
      const prefix = widthsKey.replace('-column-widths', '');
      localStorage.setItem(`${prefix}-table-layout-version`, '2026-09-content-aware-columns');
      localStorage.setItem(widthsKey, JSON.stringify({ name: 9000, state: 24, progress: 24 }));
    }, { theme, widthsKey: tableStorageKey(theme, 'widths') });
    await page.goto(preview);
    const state = page.locator('td[data-column="state"] .table-state-label').first();
    await state.waitFor();
    await page.evaluate(() => document.fonts.ready);
    assert.ok(await state.evaluate(label => label.scrollWidth <= label.clientWidth + 1), `${theme}: narrow saved State still fits the word Downloading`);
    const progress = page.locator('td[data-column="progress"] .progress-wrap').first();
    assert.ok(await progress.evaluate(wrap => {
      const track = wrap.querySelector('.progress-track').getBoundingClientRect();
      const label = wrap.querySelector(':scope > span');
      const bounds = label.getBoundingClientRect();
      const readable = track.width > 12 && bounds.height < 25 && label.scrollWidth <= label.clientWidth + 1;
      const beside = bounds.left >= track.right && Math.abs((bounds.top + bounds.bottom - track.top - track.bottom) / 2) < 1;
      const centered = wrap.closest('[data-theme="darkhand"]') &&
        bounds.top >= track.top - 1 && bounds.bottom <= track.bottom + 1;
      return readable && (bounds.top >= track.bottom || beside || centered);
    }), `${theme}: progress bar and percentage fit, including Darkhand’s centered label`);

    const sizeHeading = page.locator('thead th[data-column="size"] .sort-button');
    await sizeHeading.focus();
    await page.keyboard.press('Shift+ArrowRight');
    const order = () => page.locator('thead th[data-column]').evaluateAll(headings => headings.map(heading => heading.dataset.column));
    assert.deepEqual((await order()).slice(0, 4), ['name', 'state', 'progress', 'size']);
    assert.ok(await sizeHeading.evaluate(button => button === document.activeElement));
    await page.reload();
    await sizeHeading.waitFor();
    assert.deepEqual((await order()).slice(0, 4), ['name', 'state', 'progress', 'size']);
    if (theme === 'forest') {
      await page.setViewportSize({ width: 939, height: 1000 });
      const divider = page.getByRole('separator', { name: 'Resize State column' });
      await divider.focus();
      const before = Number(await divider.getAttribute('aria-valuenow'));
      await page.keyboard.press('Shift+ArrowRight');
      await page.waitForFunction(width => {
        const divider = document.querySelector('[aria-label="Resize State column"]');
        return Number(divider?.getAttribute('aria-valuenow')) >= width + 10;
      }, before, { timeout: 3000 });
    }
    await page.locator('.column-menu-trigger').click();
    const options = page.getByRole('group', { name: 'Column visibility' }).getByRole('checkbox');
    const optionCount = await options.count();
    for (const checkbox of await options.all()) await checkbox.check();
    await page.getByRole('button', { name: 'Done', exact: true }).click();
    await page.setViewportSize({ width: 761, height: 1000 });
    await page.waitForFunction(() => {
      const shell = document.querySelector('.table-shell');
      return shell && shell.scrollWidth <= shell.clientWidth + 1;
    });
    assert.equal((await order()).length, optionCount + 1, `${theme}: all optional columns remain visible in a 761px desktop viewport`);
    await page.close();
    console.log(`PASS ${theme}: saved width extremes and keyboard column order`);
  }
  if (!requested || requested.includes('forest')) {
    const context = await browser.newContext({ viewport: { width: 1280, height: 850 } });
    const page = await context.newPage();
    await page.addInitScript(() => {
      if (localStorage.getItem('fixture-column-settings')) return;
      localStorage.setItem('fixture-column-settings', 'yes');
      localStorage.setItem('deck-theme', 'forest');
      localStorage.setItem('deck-table-layout-version', '2026-09-content-aware-columns');
      localStorage.setItem('deck-column-defaults-version', '2026-10-requested-default-columns');
      localStorage.setItem('deck-column-order', '["size","old","state","size"]');
      localStorage.setItem('deck-column-visibility', '{"progress":false,"ratio":"false","tracker":"true","old":true}');
      localStorage.setItem('deck-column-widths', '{"name":1e308,"ratio":null,"progress":false,"size":"85.5"}');
    });
    const setting = (target, key) => target.evaluate(key => JSON.parse(localStorage.getItem('deck-column-' + key)), key);
    const chooser = target => target.getByRole('dialog', { name: 'Choose columns' });
    await page.goto(preview);
    await page.locator('tbody [data-virtual-index]').first().waitFor();
    const headings = await page.locator('thead th[data-column]').evaluateAll(cells => cells.map(cell => cell.dataset.column));
    assert.deepEqual(headings.slice(0, 3), ['name', 'size', 'state']);
    assert.ok(headings.includes('tracker') && !headings.includes('ratio') && !headings.includes('progress'));
    assert.deepEqual(await setting(page, 'widths'), { size: 85.5 });
    const saved = await Promise.all(['order', 'widths', 'visibility'].map(key => setting(page, key)));
    await page.getByRole('button', { name: 'Choose visible columns' }).click();
    await chooser(page).getByRole('button', { name: 'Reset layout' }).click();
    assert.equal(await chooser(page).getByRole('checkbox', { name: 'Tracker', exact: true }).isChecked(), false);
    assert.deepEqual(await setting(page, 'widths'), {});
    await chooser(page).getByRole('button', { name: 'Undo reset' }).click();
    assert.deepEqual(await Promise.all(['order', 'widths', 'visibility'].map(key => setting(page, key))), saved);
    await chooser(page).getByRole('button', { name: 'Done' }).click();
    const sibling = await context.newPage();
    await sibling.goto(preview);
    await sibling.getByRole('button', { name: 'Choose visible columns' }).click();
    await chooser(sibling).getByRole('checkbox', { name: 'Added', exact: true }).check();
    await page.locator('thead th[data-column=added]').waitFor();
    await chooser(sibling).getByRole('button', { name: 'Done' }).click();
    await page.reload();
    await page.locator('thead th[data-column=added]').waitFor();
    await page.getByRole('button', { name: 'Choose visible columns' }).click();
    await chooser(page).getByRole('button', { name: 'Reset layout' }).click();
    await chooser(page).getByRole('button', { name: 'Done' }).click();
    await page.reload();
    await page.locator('tbody [data-virtual-index]').first().waitFor();
    assert.deepEqual(await setting(page, 'widths'), {});
    assert.deepEqual((await setting(page, 'order')).slice(0, 3), ['name', 'state', 'size']);
    assert.equal((await setting(page, 'visibility')).added, false);
    await context.close();
    console.log('PASS saved layout repair, reset, undo, reload and shared-tab changes');
  }
} finally { await browser.close(); }
