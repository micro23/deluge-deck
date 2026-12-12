import assert from 'node:assert/strict';
import { launchVerificationBrowser } from './verification-browser.mjs';

const origin = process.env.DECK_PREVIEW_URL || 'http://127.0.0.1:8118';
assert.equal((await fetch(origin + '/api/health').then(response => response.json())).mode, 'demo');
const browser = await launchVerificationBrowser();
const focused = locator => locator.evaluate(element => document.activeElement === element);
try {
  for (const [theme, width, height] of [['forest',1280,850], ['light',320,568], ['terminal',320,260], ['light',560,330], ['ocean',820,420]]) {
    const page = await browser.newPage({ viewport:{ width, height }, reducedMotion:'reduce' });
    page.setDefaultTimeout(6000);
    await page.addInitScript(theme => localStorage.setItem('deck-theme', theme), theme);
    const errors = [];
    const writes = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.route('**/api/rpc', route => {
      const { method } = route.request().postDataJSON();
      if (method !== 'core.set_config') return route.continue();
      writes.push(method);
      return route.abort();
    });
    await page.goto(origin);
    const opener = page.locator('button[aria-label="Open Deluge Preferences"]:visible,button[aria-label="Preferences"]:visible').first();
    await opener.click();
    const dialog = page.getByRole('dialog', { name:'Deluge Preferences' });
    const field = name => dialog.getByLabel(name, { exact:true });
    const button = name => dialog.getByRole('button', { name, exact:true });
    const search = field('Find a setting');
    const jump = field('Jump to setting');
    const download = field('Download location');
    const port = field('Listen port');
    const cache = field('Cache size in 16 KiB blocks');
    const visibleSections = () => dialog.locator('[data-preference]:visible').evaluateAll(cards => cards.map(card => card.dataset.preference));

    for (const [term, section] of [
      ['Auto-Refresh Interval','refresh'], ['Move completed to','paths'],
      ['Cache size (16 KiB blocks)','cache'], ['Cache size in 16 KiB blocks','cache'], ['SOCKS5 with authentication','proxy'],
      ['Command palette','shortcuts'], ['Shift+F10','shortcuts'], ['Ctrl+Enter','shortcuts'],
    ]) {
      await search.fill(term);
      assert.deepEqual(await visibleSections(), [section], term + ' must find its visible setting');
    }
    assert.ok(await dialog.locator('.preference-shortcuts').evaluate(list => list.scrollWidth <= list.clientWidth + 1),
      'The keyboard guide must fit without scrolling sideways');
    await search.fill('Scheduler');
    const chips = dialog.locator('.plugin-chip');
    await chips.first().waitFor();
    assert.equal(await chips.count(), 1);
    assert.match(await chips.first().textContent(), /SchedulerEnabled/);
    await dialog.getByText('1 matching plugin', { exact:true }).waitFor();
    await search.fill('enabled plugins');
    assert.equal(await chips.count(), 3);
    await dialog.getByText('3 matching plugins', { exact:true }).waitFor();
    await search.fill('available blocklist');
    assert.deepEqual(await visibleSections(), ['plugins']);
    assert.equal(await chips.count(), 1);
    assert.match(await chips.first().textContent(), /BlocklistAvailable/);
    await search.fill('PORT');
    assert.deepEqual(await visibleSections(), ['network','proxy']);
    const networkCard = dialog.getByRole('region', { name:'Network listening' });
    const proxyCard = dialog.getByRole('region', { name:'Proxy', exact:true });
    await search.press('ArrowDown');
    assert.ok(await focused(networkCard));
    await page.keyboard.press('ArrowDown');
    assert.ok(await focused(proxyCard));
    await page.keyboard.press('ArrowDown');
    assert.ok(await focused(search));
    await page.keyboard.press('ArrowUp');
    assert.ok(await focused(proxyCard));
    await page.keyboard.press('ArrowUp');
    assert.ok(await focused(networkCard));
    await page.keyboard.press('ArrowUp');
    assert.ok(await focused(search));
    await search.fill('Port  Incoming');
    await search.press('Enter');
    assert.ok(await focused(dialog.getByRole('region', { name:'Network listening' })));
    await page.keyboard.press('Tab');
    assert.ok(await focused(port));
    await port.fill('58000-57000');
    await port.press('ArrowDown');
    assert.ok(await focused(port), 'Arrow navigation must leave a focused field alone');
    await port.press('Escape');
    assert.ok(await focused(search));
    assert.equal(await search.inputValue(), '');
    assert.equal(await port.inputValue(), '58000-57000');

    await download.fill('/fictional-pref-draft');
    await field('Proxy host').fill('proxy.example.invalid');
    await cache.fill('12345');
    await search.fill('fictional-pref-draft');
    assert.deepEqual(await visibleSections(), [], 'Search never matches private draft values');
    await button('Show all settings').click();
    assert.ok(await focused(search));
    const save = button('Save and close');
    assert.ok(await dialog.evaluate(modal => {
      const [title, find, select, close, footer] = ['h2', 'input[type=search]', '.preferences-jump select',
        '.preferences-head button', '.preferences-footer button'].map(q => modal.querySelector(q).getBoundingClientRect());
      return (title.bottom <= find.top || title.right + 4 <= find.left)
        && find.right <= select.left && (select.bottom <= close.top || close.bottom <= select.top || select.right <= close.left)
        && footer.right <= innerWidth && footer.bottom <= innerHeight && modal.scrollWidth <= modal.clientWidth + 1;
    }), 'No overlaps between the heading, search field, jump list and actions');
    assert.ok(await save.evaluate(element => {
      const range = document.createRange();
      range.selectNodeContents(element);
      return range.getClientRects().length === 1 && element.scrollWidth <= element.clientWidth + 1;
    }), 'Save and close must stay on one line with all four settings edited');

    await search.fill('expiry');
    await jump.selectOption('paths');
    assert.equal(await search.inputValue(), '');
    await button('Discard unsaved edits to Download locations').click();
    assert.notEqual(await download.inputValue(), '/fictional-pref-draft');
    assert.equal(await cache.inputValue(), '12345');
    await search.fill('expiry');
    assert.deepEqual(await visibleSections(), ['cache']);
    await save.click();
    await page.waitForFunction(() => document.activeElement.name === 'networkPort'
      && document.activeElement.getAttribute('aria-invalid') === 'true');
    assert.equal(await search.inputValue(), '');
    assert.ok(await port.evaluate(input => {
      const r = input.getBoundingClientRect();
      return document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2) === input;
    }), 'The first invalid field must be reachable even when it started outside the filtered results');
    await page.keyboard.press('Escape');
    const keep = page.getByRole('button', { name:'Keep editing', exact:true });
    await keep.waitFor();
    assert.ok(await focused(keep), 'Keep editing is the safe default');
    await keep.click();
    assert.equal(await cache.inputValue(), '12345');
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name:'Discard changes', exact:true }).click();
    await dialog.waitFor({ state:'hidden' });
    assert.ok(await focused(opener));
    assert.deepEqual(writes, []);
    assert.deepEqual(errors, []);
    await page.close();
    console.log('PASS', theme, width, height, 'settings search, keyboard, discard and validation');
  }
} finally { await browser.close(); }
