import assert from 'node:assert/strict';
import { chromium, firefox, webkit } from 'playwright';

const origin = process.env.DECK_PREVIEW_URL || 'http://127.0.0.1:8118';
assert.equal((await fetch(origin + '/api/health').then(r => r.json())).mode, 'demo');
const engine = { chromium, firefox, webkit }[process.env.DECK_BROWSER || 'chromium'];
assert.ok(engine, 'Choose chromium, firefox, or webkit');
const browser = await engine.launch(engine === chromium ? { channel: 'chrome' } : {});
const pathRows = [
  { path: 'Files/Season One/Clip 01.mkv', priority: 4 },
  { path: 'Files/Season One/Clip 02.mkv', priority: 7 },
  { path: 'Files2/Leave intact.txt', priority: 1 },
  { path: 'Root.txt', priority: 4 },
  ...Array.from({ length: 150 }, (_, index) => ({ path: `Archive/Recording ${index}.mkv`, priority: 4 })),
];
const fixture = pathRows.map((file, index) => ({ ...file, index, size: 45000000, progress: 0.43, availability: 0.87 }));
for (const [theme, width, height = 750] of [['forest', 1440], ['light', 320], ['darkhand', 1024], ['ocean', 820, 420]]) {
  let reads = 0;
  let failRead = true;
  let files = fixture.map(file => ({ ...file }));
  const writes = [];
  let autoManaged = true;
  let acceptOptions = false;
  const page = await browser.newPage({ viewport: { width, height }, reducedMotion: 'reduce' });
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.addInitScript(theme => localStorage.setItem('deck-theme', theme), theme);
  await page.route('**/api/torrents', async route => {
    const response = await route.fetch();
    const feed = await response.json();
    for (const torrent of Object.values(feed.torrents)) {
      torrent.is_auto_managed = autoManaged;
      torrent.sequential_download = false;
    }
    return route.fulfill({ response, json: feed });
  });
  await page.route('**/api/rpc', async route => {
    const { method, params } = route.request().postDataJSON();
    if (method === 'core.get_torrent_status') {
      if (params[1].includes('file_progress')) {
        reads++;
        if (failRead) return route.fulfill({ json: { error: { message: 'Fixture file service unavailable' } } });
      }
      return route.fulfill({ json: { result: { files, file_priorities: files.map(file => file.priority),
        file_progress: files.map(file => file.progress) } } });
    }
    if (method === 'core.set_torrent_options' && Array.isArray(params[1].file_priorities)) {
      writes.push([method, params]);
      files = files.map(file => ({ ...file, priority: params[1].file_priorities[file.index] }));
      return route.fulfill({ json: { result: null } });
    }
    if (method === 'core.set_torrent_options') {
      writes.push([method, params]);
      return route.fulfill({ json: { result: acceptOptions ? null : false } });
    }
    if (method === 'core.rename_folder') {
      writes.push([method, params]);
      files = files.map(file => file.path.startsWith(params[1])
        ? { ...file, path: params[2] + file.path.slice(params[1].length) } : file);
      return route.fulfill({ json: { result: null } });
    }
    return route.continue();
  });
  try {
    await page.goto(origin);
    await page.getByRole('button', { name: /^Open details for/ }).first().click();
    assert.equal(reads, 0, 'Overview opens without fetching the file listing');
    const overview = page.getByRole('tabpanel', { name: 'overview', exact: true });
    assert.equal(await overview.getByRole('progressbar', { name: 'Torrent progress' }).getAttribute('value'), '68.4');
    assert.ok(await overview.evaluate(el => el.scrollWidth <= el.clientWidth + 1), 'Overview fits without horizontal scroll');
    if (process.env.DECK_FILE_SCREENSHOTS) await page.screenshot({ path: `${process.env.DECK_FILE_SCREENSHOTS}/overview-${theme}-${width}.jpg`, quality: 89 });
    const autoManagedInput = overview.getByRole('checkbox', { name: /Auto-managed queue/ });
    const sequentialInput = overview.getByRole('checkbox', { name: /Sequential download/ });
    const saveOptions = overview.getByRole('button', { name: 'Save options' });
    assert.ok(await saveOptions.isDisabled());
    await sequentialInput.check();
    autoManaged = false;
    await page.waitForFunction(() => !document.querySelector('.torrent-options input').checked);
    assert.ok(await sequentialInput.isChecked(), 'Polling preserves the edited option');
    await saveOptions.click();
    await overview.getByRole('alert').getByText('Deluge declined the transfer options.').waitFor();
    acceptOptions = true;
    await saveOptions.click();
    await overview.getByText('Options saved.').waitFor();
    assert.deepEqual(writes.at(-1)[1][1], { sequential_download: true });
    assert.equal(await autoManagedInput.isChecked(), false, 'Saving preserves another client’s change');
    assert.ok(await saveOptions.isDisabled());
    await page.getByRole('tab', { name: 'overview', exact: true }).press('ArrowRight');
    const panel = page.getByRole('tabpanel', { name: 'files', exact: true });
    await panel.getByRole('alert').getByText('Fixture file service unavailable', { exact: false }).waitFor();
    assert.equal(reads, 2, 'One bounded retry');
    failRead = false;
    await panel.getByRole('button', { name: 'Retry files' }).click();
    const search = panel.getByRole('searchbox', { name: 'Search torrent files' });
    await search.waitFor();
    assert.equal(await panel.locator('.file-row,.file-folder-row').count(), 80);
    await panel.getByRole('button', { name: /^Next$/ }).click();
    await panel.getByText('Page 2 of 2', { exact: true }).waitFor();
    assert.ok(await panel.locator('.file-row').count() < 80);
    await panel.getByRole('button', { name: /^Previous$/ }).click();
    await panel.getByText('Page 1 of 2', { exact: true }).waitFor();
    const folder = panel.getByRole('button', { name: 'Collapse Files', exact: true });
    await folder.click();
    assert.equal(await panel.getByText('Clip 01.mkv', { exact: true }).count(), 0);
    await search.fill('clip season one');
    assert.equal(await panel.locator('.file-row').count(), 2);
    assert.equal(await panel.getByText(/43% complete/).count(), 2);
    await panel.getByRole('button', { name: 'Select matches', exact: true }).click();
    const priorityResponse = () => page.waitForResponse(response => {
      const payload = response.request().postDataJSON();
      return payload?.method === 'core.set_torrent_options' && Array.isArray(payload.params[1].file_priorities);
    });
    files[2] = { ...files[2], priority: 5 };
    const selectedPriority = priorityResponse();
    await page.getByLabel('Priority for selected files', { exact: true }).selectOption('7');
    await selectedPriority;
    assert.deepEqual(writes.at(-1)[1][1].file_priorities.slice(0, 4), [7, 7, 5, 4]);
    await search.fill('clip 01');
    const scopedPriority = priorityResponse();
    await panel.getByRole('button', { name: 'Skip matches in Files', exact: true }).click();
    await scopedPriority;
    assert.deepEqual(writes.at(-1)[1][1].file_priorities.slice(0, 4), [0, 7, 5, 4]);
    const restoreMatch = priorityResponse();
    await panel.getByRole('button', { name: 'Download matches in Files', exact: true }).click();
    await restoreMatch;
    assert.deepEqual(writes.at(-1)[1][1].file_priorities.slice(0, 4), [4, 7, 5, 4]);
    await search.clear();
    const folderPriority = priorityResponse();
    await panel.getByRole('button', { name: 'Skip folder Files', exact: true }).click();
    await folderPriority;
    assert.deepEqual(writes.at(-1)[1][1].file_priorities.slice(0, 4), [0, 0, 5, 4]);
    await page.waitForFunction(() => document.querySelector('[aria-label="Priority for Files2/Leave intact.txt"]')?.value === '7');
    const filter = panel.getByRole('combobox', { name: 'Filter torrent files' });
    await filter.selectOption('skipped');
    assert.equal(await panel.locator('.file-row').count(), 2);
    assert.equal(await panel.getByText('Leave intact.txt').count(), 0);
    await panel.getByText('Clip 01.mkv', { exact: true }).click();
    const selectedFile = panel.getByRole('checkbox', { name: 'Select Files/Season One/Clip 01.mkv', exact: true });
    assert.ok(await selectedFile.isChecked());
    await page.waitForFunction(() => {
      const input = document.querySelector('.file-row-selected .file-select:checked');
      return input && getComputedStyle(input).backgroundColor !== 'rgba(0, 0, 0, 0)';
    });
    if (width <= 760 || height <= 540) {
      const dock = page.getByRole('group', { name: 'Selected files', exact: true });
      assert.ok(await dock.getByText('1 selected').isVisible());
      const bounds = await dock.boundingBox();
      assert.ok(bounds.y + bounds.height <= height + 1, 'File actions stay visible during scrolling');
    }
    await page.getByRole('button', { name: 'Clear selection', exact: true }).click();
    const renameClip = panel.getByRole('button', { name: 'Rename file Files/Season One/Clip 01.mkv', exact: true });
    await renameClip.click();
    await panel.getByRole('textbox', { name: 'New name for Clip 01.mkv', exact: true }).fill('clip 02.mkv');
    const beforeCollision = writes.length;
    await panel.getByRole('button', { name: 'Save name for Clip 01.mkv', exact: true }).click();
    await panel.getByText(/already uses that name/).waitFor();
    assert.equal(writes.length, beforeCollision, 'A duplicate name must not send a rename RPC');
    await filter.selectOption('all');
    await panel.getByRole('button', { name: 'Rename folder Files', exact: true }).click();
    await panel.getByRole('textbox', { name: 'New name for Files', exact: true }).press('Escape');
    assert.ok(await panel.getByRole('button', { name: 'Rename folder Files', exact: true }).isVisible());
    await panel.getByRole('button', { name: 'Rename folder Files', exact: true }).click();
    await panel.getByRole('textbox', { name: 'New name for Files', exact: true }).fill('Media');
    await panel.getByRole('button', { name: 'Save name for Files', exact: true }).click();
    await panel.getByRole('button', { name: 'Collapse Media', exact: true }).waitFor();
    assert.deepEqual(writes.at(-1)[1].slice(1), ['Files/', 'Media/']);
    assert.ok(await panel.getByText('Files2', { exact: true }).isVisible());
    await search.fill('no such item');
    await panel.getByText('No files match this search.').waitFor();
    await search.fill('clip season one');
    assert.ok(await panel.evaluate(el => el.scrollWidth <= el.clientWidth + 1), 'File controls fit');
    if (process.env.DECK_FILE_SCREENSHOTS) await page.screenshot({ path: `${process.env.DECK_FILE_SCREENSHOTS}/file-browser-${theme}-${width}.jpg`, quality: 89 });
    files[0] = { ...files[0], path: 'Media/Season One/Externally renamed.mkv' };
    const beforeStaleEdit = writes.length;
    await panel.getByLabel('Priority for Media/Season One/Clip 01.mkv', { exact: true }).selectOption('4');
    await panel.getByRole('alert').getByText(/file list changed/).waitFor();
    assert.equal(writes.length, beforeStaleEdit, 'A stale path must not send a file edit');
    await panel.getByRole('button', { name: 'Refresh files', exact: true }).click();
    await search.clear();
    await panel.getByText('Externally renamed.mkv', { exact: true }).waitFor();
    if (theme === 'darkhand') {
      const secondTorrent = page.getByRole('button', { name: /^Open details for/ }).nth(1);
      const drawerTitle = page.locator('.drawer-head h2');
      const firstTitle = await drawerTitle.textContent();
      await secondTorrent.click();
      await page.waitForFunction(title => document.querySelector('.drawer-head h2')?.textContent !== title, firstTitle);
      await panel.getByRole('searchbox').waitFor();
      assert.equal(await page.getByRole('tab', { name: 'files', exact: true }).getAttribute('aria-selected'), 'true');
      await page.getByRole('button', { name: 'Close details', exact: true }).click();
      await secondTorrent.click();
      assert.equal(await page.getByRole('tab', { name: 'overview', exact: true }).getAttribute('aria-selected'), 'true');
    }
    assert.deepEqual(errors, []);
    console.log(`File browser passed on ${theme} at ${width}×${height}.`);
  } finally {
    await page.close();
  }
}
await browser.close();
