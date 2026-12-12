import assert from 'node:assert/strict';
import { launchVerificationBrowser } from './verification-browser.mjs';

const origin = process.env.DECK_PREVIEW_URL || 'http://127.0.0.1:8118';
assert.equal((await fetch(origin + '/api/health').then(response => response.json())).mode, 'demo');
const browser = await launchVerificationBrowser();
const mimeType = 'application/x-bittorrent';
const file = (name, contents) => ({ name, mimeType, buffer: Buffer.from(contents) });
const valid = name => file(name, 'd4:infod6:lengthi12e4:name8:test.txtee');
const broken = file('broken-' + 'long'.repeat(40) + '.torrent', 'd');
const album = file('album.torrent', 'd4:infod5:filesld6:lengthi32e4:pathl1:aeed4:attr1:p6:lengthi4096e4:pathl3:padeed6:lengthi64e4:pathl1:beeeee');

try {
  for (const [theme, width, height] of [['forest', 1280, 850], ['light', 320, 568], ['darkhand', 820, 420]]) {
    const page = await browser.newPage({ viewport: { width, height }, reducedMotion: 'reduce' });
    page.setDefaultTimeout(8000);
    await page.addInitScript(theme => localStorage.setItem('deck-theme', theme), theme);
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    const compact = width <= 760 || height <= 540;
    let available = 75;
    const batches = [];
    let uploadPaths = ['/one', '/two'];
    await page.route('**/api/upload', route => route.fulfill({ json: { success: true, files: uploadPaths } }));
    await page.route('**/api/rpc', route => {
      const { method, params } = route.request().postDataJSON();
      if (method === 'core.get_free_space') return route.fulfill({ json: { result: available } });
      if (method === 'web.add_torrents') {
        batches.push(params[0]);
        if (batches.length === 2) return route.fulfill({ status: 502, json: { error: { message: 'Batch reply interrupted.' } } });
        if (batches.length === 3) return route.fulfill({ json: { result: [[true, 'retry-id']] } });
        return route.fulfill({ json: { result: [[true, 'added'], [false, 'Duplicate transfer']] } });
      }
      return route.continue();
    });
    await page.goto(origin);
    await page.getByRole('button', { name: 'Add torrent', exact: true }).first().click();
    const dialog = page.getByRole('dialog', { name: 'Review torrent' });
    const button = name => dialog.getByRole('button', { name, exact: true });
    const status = dialog.locator('#add-review-status');
    const choose = dialog.locator('input[type=file]');
    const confirm = button('Add to Deluge');
    const contents = dialog.getByRole('region', { name: 'Files to download' });
    const queue = dialog.getByRole('complementary', { name: 'Torrents to add' });
    const openQueue = async () => { if (compact) await button('Queue 43').click(); };

    // The selected error starts on a different page, then behind a filter.
    const others = Array.from({ length: 40 }, (_, index) => valid('extra-' + index + '.torrent'));
    others[0] = valid('extra-Cafe\u0301.torrent');
    await choose.setInputFiles([album, valid('second.torrent'), ...others, broken]);
    await button('Show issue').waitFor();
    assert.ok(await confirm.isDisabled());
    await openQueue();
    const search = queue.getByRole('searchbox');
    await search.fill('CAFÉ');
    assert.equal(await queue.getByRole('checkbox').count(), 1);
    await search.fill('extra-');
    await queue.getByRole('button', { name: 'Clear matches' }).click();
    assert.ok(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth + 1));
    if (compact) await button('Options').click();
    await button('Show issue').click();
    await contents.locator('.payload-error').waitFor();
    assert.ok(await button('Skip torrent').evaluate(el => el === document.activeElement));
    assert.ok(await button('Skip torrent').evaluate(el => {
      const box = el.getBoundingClientRect();
      return el.contains(document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2));
    }), 'The issue action must be reachable even in short landscape windows');
    await button('Skip torrent').click();
    await button('Include torrent').waitFor();
    assert.match(await status.textContent(), /2 torrents · 3 files · 108 B/);
    await button('Include torrent').click();
    assert.ok(await confirm.isDisabled());
    await button('Skip torrent').click();
    await openQueue();
    assert.equal(await search.inputValue(), '');
    assert.equal(await queue.getByRole('checkbox').count(), 3);
    await queue.getByRole('button', { name: 'Previous torrents' }).click();
    await queue.locator('.torrent-review-name').first().click();
    await button('Select none').click();
    await openQueue();
    await search.fill('second');
    await button('Show issue').click();
    assert.ok(await button('Select all').evaluate(el => el === document.activeElement));
    await contents.getByRole('checkbox', { name: 'Download b', exact: true }).check();
    assert.match(await status.textContent(), /2 torrents · 2 files · 76 B/);

    // Preflight must measure the same bytes as the preview, excluding padding.
    await confirm.click();
    await page.getByText(/75 B available, 76 B required/).waitFor();
    assert.equal(batches.length, 0);
    await page.getByRole('button', { name: 'Return to review' }).click();
    available = 76;
    if (compact) await button('Options').click();
    await confirm.click();
    await page.getByRole('dialog', { name: '1 of 2 torrents added' }).waitFor();
    assert.deepEqual(batches[0].map(item => item.options.file_priorities), [[0, 0, 4], [4]]);
    await page.getByRole('button', { name: 'Return to review' }).click();
    await contents.getByText('second.torrent', { exact: true }).waitFor();
    assert.match(await status.textContent(), /1 torrent · 1 file · 12 B/);

    // A dropped reply is ambiguous even when Deluge already accepted files.
    // Keep the drafts but require deliberate reselection before another add.
    uploadPaths = ['/two', '/three'];
    await choose.setInputFiles(valid('third.torrent'));
    await confirm.click();
    const unknown = page.getByRole('dialog', { name: 'Add status unknown' });
    await unknown.getByText(/Check your library before retrying/).waitFor();
    await unknown.getByText('Batch reply interrupted.').waitFor();
    assert.equal(await unknown.getByRole('listitem').count(), 2);
    await unknown.getByRole('button', { name: 'Return to review' }).click();
    await button('Include torrent').waitFor();
    assert.ok(await confirm.isDisabled());
    assert.equal(await status.textContent(), 'No torrents selected');
    assert.equal(batches.length, 2, 'No automatic retries after an ambiguous add');
    await button('Include torrent').click();
    assert.match(await status.textContent(), /1 torrent · 1 file · 12 B/);
    uploadPaths = ['/two'];
    await confirm.click();
    await dialog.waitFor({ state: 'hidden' });
    assert.equal(batches.length, 3);
    assert.deepEqual(batches[2].map(item => item.options.file_priorities), [[4]]);
    assert.deepEqual(errors, []);
    await page.close();
    console.log('PASS', theme, width, 'batch issue navigation, byte totals, partial and unconfirmed recovery');
  }
} finally { await browser.close(); }
