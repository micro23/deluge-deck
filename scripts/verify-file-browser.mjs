import assert from 'node:assert/strict';
import { launchVerificationBrowser } from './verification-browser.mjs';

const origin = process.env.DECK_PREVIEW_URL || 'http://127.0.0.1:8118';
assert.equal((await fetch(origin + '/api/health').then(r => r.json())).mode, 'demo');
const browser = await launchVerificationBrowser();
const pathRows = [
  { path: 'Files/Season One/Clip 01.mkv', priority: 4 },
  { path: 'Files/Season One/Clip 02.mkv', priority: 7 },
  { path: 'Files2/Leave intact.txt', priority: 1 },
  { path: 'Root.txt', priority: 4 },
  ...Array.from({ length: 300 }, (_, index) => ({ path: `Archive/Field sessions/Recording ${index}.mkv`, priority: 4 })),
];
const fixture = pathRows.map((file, index) => ({ ...file, index, size: 45000000, progress: 0.43, availability: 0.87 }));
for (const [theme, width, height = 750] of [['forest', 1440], ['light', 320], ['darkhand', 1024], ['ocean', 820, 420]]) {
  let reads = 0;
  let failRead = true;
  let files = fixture.map(file => ({ ...file }));
  let ignoredIndex = null;
  let holdPriority;
  const writes = [];
  let autoManaged = true;
  let acceptOptions = false;
  let sequential = false;
  let firstLast = false;
  let ignoreFirstLast = true;
  let networkReads = 0;
  const page = await browser.newPage({ viewport: { width, height }, reducedMotion: 'reduce' });
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.addInitScript(theme => localStorage.setItem('deck-theme', theme), theme);
  await page.route('**/api/torrents', async route => {
    const response = await route.fetch();
    const feed = await response.json();
    for (const torrent of Object.values(feed.torrents)) {
      torrent.is_auto_managed = autoManaged;
      torrent.sequential_download = sequential;
      torrent.prioritize_first_last = firstLast;
    }
    return route.fulfill({ response, json: feed });
  });
  await page.route('**/api/rpc', async route => {
    const { method, params } = route.request().postDataJSON();
    if (method === 'web.get_torrent_status') {
      const kind = params[1][0];
      if (kind === 'peers') {
        if (++networkReads === 1) return route.fulfill({ json: { error: { message: 'Peer list unavailable' } } });
        const peers = Array.from({ length: 507 }, (_, index) => ({ ip: `[2001:db8::1]:${5000 + index}`,
          client: index === 506 ? 'Needle Client' : 'Deluge', country: 'GB', up_speed: index === 4 ? 1024 : 0, down_speed: index === 506 ? 100000 : 0, progress: 1 }));
        return route.fulfill({ json: { result: { peers } } });
      }
      if (kind === 'trackers') return route.fulfill({ json: { result: { trackers: [
        { url: 'https://tracker.example.test/private-fixture/announce', tier: '0' },
        ...Array.from({ length:100 }, (_, i) => ({ url:`udp://mirror${i + 1}.example.test:6969/announce`, tier:i + 1 })),
      ] } } });
    }
    if (method === 'core.get_torrent_status') {
      if (!params[1].includes('files')) return route.fulfill({ json: { result: {
        sequential_download: sequential, prioritize_first_last: firstLast, is_auto_managed: autoManaged,
      } } });
      if (params[1].includes('file_progress')) {
        reads++;
        if (failRead) return route.fulfill({ json: { error: { message: 'Fixture file service unavailable' } } });
      }
      return route.fulfill({ json: { result: {
        files: files.map(({ progress, ...file }) => file),
        file_priorities: files.map(file => file.priority),
        ...(params[1].includes('file_progress') && { file_progress: files.map(file => file.progress) }),
      } } });
    }
    if (method === 'core.set_torrent_options' && Array.isArray(params[1].file_priorities)) {
      if (holdPriority) await holdPriority;
      writes.push([method, params]);
      files = files.map(file => file.index === ignoredIndex ? file : { ...file, priority: params[1].file_priorities[file.index] });
      return route.fulfill({ json: { result: null } });
    }
    if (method === 'core.set_torrent_options') {
      writes.push([method, params]);
      if (acceptOptions && 'sequential_download' in params[1]) sequential = params[1].sequential_download;
      if (acceptOptions && !ignoreFirstLast && 'prioritize_first_last_pieces' in params[1]) firstLast = params[1].prioritize_first_last_pieces;
      return route.fulfill({ json: { result: acceptOptions ? null : false } });
    }
    if (method === 'core.rename_folder') {
      writes.push([method, params]);
      files = files.map(file => file.path.startsWith(params[1])
        ? { ...file, path: params[2] + file.path.slice(params[1].length) } : file);
      return route.fulfill({ json: { result: null } });
    }
    if (method === 'core.rename_files') {
      writes.push([method, params]);
      const paths = new Map(params[1]);
      files = files.map(file => paths.has(file.index) ? { ...file, path: paths.get(file.index) } : file);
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
    await overview.getByRole('checkbox', { name: /Prioritize first and last pieces/ }).check();
    autoManaged = false;
    await page.waitForFunction(() => !document.querySelector('.torrent-options input').checked);
    assert.ok(await sequentialInput.isChecked(), 'Polling preserves the edited option');
    await saveOptions.click();
    await overview.getByRole('alert').getByText('Deluge declined the transfer options.').waitFor();
    acceptOptions = true;
    await saveOptions.click();
    await overview.getByRole('alert').getByText(/Deluge did not confirm Prioritize first and last pieces/).waitFor();
    if (process.env.DECK_FILE_SCREENSHOTS) {
      await overview.getByRole('alert').scrollIntoViewIfNeeded();
      await page.screenshot({ path: `${process.env.DECK_FILE_SCREENSHOTS}/partial-options-${theme}-${width}.png` });
    }
    assert.deepEqual(writes.at(-1)[1][1], { sequential_download: true, prioritize_first_last_pieces: true });
    ignoreFirstLast = false;
    await saveOptions.click();
    await overview.getByText('Options saved.').waitFor();
    assert.deepEqual(writes.at(-1)[1][1], { prioritize_first_last_pieces: true }, 'Retry sends only the unconfirmed change');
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
    const completion = panel.getByRole('combobox', { name: 'Filter torrent files' });
    files[0] = { ...files[0], progress: 0.9999 };
    files[1] = { ...files[1], progress: 1 };
    const updateFiles = panel.getByRole('button', { name: 'Refresh file progress and priorities' });
    const focused = control => control.evaluate(element => document.activeElement === element);
    await updateFiles.press('Enter');
    await panel.getByText(/>99% complete/).waitFor();
    assert.ok(await focused(updateFiles), 'Refreshing files preserves keyboard focus');
    await completion.selectOption('complete');
    assert.equal(await panel.locator('.file-row').count(), 1);
    await panel.getByText('Clip 02.mkv', { exact: true }).click();
    await page.getByText(/1 selected · 42.9 MB/).waitFor();
    files[1] = { ...files[1], progress: 0.43 };
    await updateFiles.click();
    await panel.getByText('No complete files.').waitFor();
    assert.equal(await page.getByLabel('Priority for selected files', { exact: true }).count(), 0);
    await completion.selectOption('incomplete');
    await panel.getByText('Clip 01.mkv', { exact: true }).waitFor();
    files[0] = { ...files[0], progress: 0.43 };
    await updateFiles.click();
    await panel.getByText(/43% complete/).first().waitFor();
    await search.fill('clip season one');
    await panel.getByRole('button', { name: 'Select matches', exact: true }).click();
    files[0] = { ...files[0], progress: 1 };
    const edit = page.waitForResponse(response =>
      response.request().postDataJSON()?.method === 'core.set_torrent_options');
    await page.getByLabel('Priority for selected files', { exact: true }).selectOption('1');
    await edit;
    assert.deepEqual(writes.at(-1)[1][1].file_priorities.slice(0, 3), [4, 1, 1],
      'An incomplete-only edit leaves a newly finished file and unrelated files untouched');
    await panel.getByText('Updated 1 file. 1 file no longer matches.').waitFor();
    await panel.getByText('Clip 01.mkv', { exact: true }).waitFor({ state: 'hidden' });
    await page.getByText(/1 selected · 42.9 MB/).waitFor();
    const beforeEmpty = writes.length;
    files[1] = { ...files[1], progress: 1 };
    await panel.getByRole('button', { name: 'Skip matches in Files', exact: true }).click();
    await panel.getByText('No files match this search.').waitFor();
    await panel.getByText('No files still match. No priorities changed.').waitFor();
    assert.equal(writes.length, beforeEmpty, 'A folder with no remaining matches sends no priority update');
    assert.equal(await page.getByLabel('Priority for selected files', { exact: true }).count(), 0);
    files[0] = { ...files[0], progress: 0.43 };
    files[1] = { ...files[1], progress: 0.43, priority: 7 };
    await updateFiles.click();
    await panel.getByText('Clip 01.mkv', { exact: true }).waitFor();
    await panel.getByRole('button', { name: 'Select matches', exact: true }).click();
    const writing = page.waitForRequest(request => request.postDataJSON()?.method === 'core.set_torrent_options');
    let finishWrite;
    holdPriority = new Promise(resolve => { finishWrite = resolve; });
    try {
      await page.getByLabel('Priority for selected files', { exact: true }).selectOption('4');
      await writing;
      files[0] = { ...files[0], progress: 1 };
    } finally {
      holdPriority = null;
      finishWrite();
    }
    await panel.getByText('Updated 2 files.', { exact: true }).waitFor();
    await panel.getByText('Clip 01.mkv', { exact: true }).waitFor({ state: 'hidden' });
    await page.getByText(/1 selected · 42.9 MB/).waitFor();
    files[0] = { ...files[0], progress: 0.43 };
    files[1] = { ...files[1], priority: 7 };
    await updateFiles.click();
    await panel.getByText('Clip 01.mkv', { exact: true }).waitFor();
    await search.clear();
    await completion.selectOption('all');
    const pagePicker = panel.getByRole('combobox', { name:'File page', exact:true });
    const clip = panel.getByRole('checkbox', { name:'Select Files/Season One/Clip 01.mkv' });
    await clip.check();
    await pagePicker.focus();
    await pagePicker.selectOption('3');
    assert.ok(await focused(pagePicker), 'The picker keeps focus when jumping directly between file pages');
    await panel.getByText('Recording 299.mkv', { exact:true }).waitFor();
    await panel.getByText('Archive/Field sessions', { exact:true }).waitFor();
    assert.equal(await panel.locator('.file-row').count(), 69);
    assert.ok(await panel.evaluate(async el => {
      await new Promise(resolve => requestAnimationFrame(resolve));
      const edge = el.getBoundingClientRect().bottom;
      const row = el.querySelector('.file-row').getBoundingClientRect();
      const pager = el.querySelector('.file-pagination');
      return row.top < edge && pager.scrollWidth <= pager.clientWidth + 1;
    }), 'The current folder and first file are exposed after paging');
    if (process.env.DECK_FILE_SCREENSHOTS) await page.screenshot({
      path: `${process.env.DECK_FILE_SCREENSHOTS}/file-page-${theme}-${width}.png`,
    });
    if (width <= 760 || height < 500) {
      assert.ok(await pagePicker.evaluate(el => el.getBoundingClientRect().height >= 44), 'The file page picker is touch sized');
      assert.ok(await panel.locator('.file-row .file-priority').first().evaluate(el => el.getBoundingClientRect().height >= 40),
        'Individual file priorities remain touch sized');
      assert.ok(await page.getByLabel('Priority for selected files', { exact:true }).evaluate(el => el.getBoundingClientRect().height >= 40),
        'The selected-file priority stays touch sized');
    }
    await pagePicker.selectOption('0');
    assert.ok(await clip.isChecked(), 'File selections survive page jumps');
    await clip.uncheck();
    assert.equal(await panel.locator('.file-continuation').count(), 0);
    await panel.getByRole('button', { name: /^Next$/ }).click();
    await panel.getByText('Page 2 of 4', { exact: true }).waitFor();
    assert.equal(await panel.locator('.file-row').count(), 80);
    await panel.getByRole('button', { name: /^Previous$/ }).click();
    await panel.getByText('Page 1 of 4', { exact: true }).waitFor();
    const folder = panel.getByRole('button', { name: 'Collapse Files', exact: true });
    await folder.press('Enter');
    assert.ok(await focused(panel.getByRole('button', { name: 'Expand Files', exact: true })), 'Collapse keeps focus on the directory');
    assert.equal(await panel.getByText('Clip 01.mkv', { exact: true }).count(), 0);
    await search.fill('clip season one');
    assert.equal(await panel.locator('.file-row').count(), 2);
    assert.equal(await panel.getByText(/43% complete/).count(), 2);
    await panel.getByRole('button', { name: 'Select matches', exact: true }).click();
    const refreshFiles = panel.getByRole('button', { name: 'Refresh file progress and priorities' });
    files[0] = { ...files[0], progress: 0.92 };
    failRead = true;
    await refreshFiles.click();
    await panel.getByRole('alert').getByText(/Showing the previous file details/).waitFor();
    assert.equal(await panel.getByText(/43% complete/).count(), 2);
    failRead = false;
    await refreshFiles.click();
    await panel.getByText(/92% complete/).waitFor();
    assert.equal(await search.inputValue(), 'clip season one');
    assert.ok(await panel.getByRole('checkbox', { name: 'Select Files/Season One/Clip 01.mkv' }).isChecked());
    const priorityResponse = () => page.waitForResponse(response => {
      const payload = response.request().postDataJSON();
      return payload?.method === 'core.set_torrent_options' && Array.isArray(payload.params[1].file_priorities);
    });
    files[2] = { ...files[2], priority: 5 };
    ignoredIndex = 0;
    await page.getByLabel('Priority for selected files', { exact: true }).selectOption('1');
    await panel.getByRole('alert').getByText(/did not apply the requested priority to 1 file/).waitFor();
    if (process.env.DECK_FILE_SCREENSHOTS) await page.screenshot({ path: `${process.env.DECK_FILE_SCREENSHOTS}/partial-priority-${theme}-${width}.png` });
    assert.equal(await panel.getByLabel('Priority for Files/Season One/Clip 01.mkv', { exact: true }).inputValue(), '4');
    assert.equal(await panel.getByLabel('Priority for Files/Season One/Clip 02.mkv', { exact: true }).inputValue(), '1');
    ignoredIndex = null;
    const selectedPriority = priorityResponse();
    await page.getByLabel('Priority for selected files', { exact: true }).selectOption('7');
    await selectedPriority;
    await panel.getByText('Updated 2 files.', { exact: true }).waitFor();
    assert.deepEqual(writes.at(-1)[1][1].file_priorities.slice(0, 4), [7, 7, 5, 4]);
    await search.fill('clip 01');
    const scopedPriority = priorityResponse();
    await panel.getByRole('button', { name: 'Skip matches in Files', exact: true }).press('Enter');
    await scopedPriority;
    await panel.getByText('Skipped 1 file.', { exact: true }).waitFor();
    assert.ok(await focused(panel.getByRole('button', { name: 'Download matches in Files', exact: true })),
      'The same folder action remains focused after saving');
    assert.deepEqual(writes.at(-1)[1][1].file_priorities.slice(0, 4), [0, 7, 5, 4]);
    const restoreMatch = priorityResponse();
    await panel.getByRole('button', { name: 'Download matches in Files', exact: true }).click();
    await restoreMatch;
    assert.deepEqual(writes.at(-1)[1][1].file_priorities.slice(0, 4), [4, 7, 5, 4]);
    await search.clear();
    const folderPriority = priorityResponse();
    let releasePriority;
    holdPriority = new Promise(resolve => { releasePriority = resolve; });
    try {
      await panel.getByRole('button', { name: 'Skip folder Files', exact: true }).press('Enter');
      await panel.getByRole('button', { name: 'Expand Files', exact: true }).press('Enter');
    } finally {
      holdPriority = null;
      releasePriority();
    }
    await folderPriority;
    assert.deepEqual(writes.at(-1)[1][1].file_priorities.slice(0, 4), [0, 0, 5, 4]);
    await page.waitForFunction(() => document.querySelector('[aria-label="Priority for Files2/Leave intact.txt"]')?.value === '7');
    await panel.getByText('Skipped 2 files.', { exact: true }).waitFor();
    assert.ok(await focused(folder), 'Saving must not steal focus after the user has moved to a folder');
    await folder.press('Enter');
    const filter = panel.getByRole('combobox', { name: 'Filter torrent files' });
    await filter.selectOption('skipped');
    assert.equal(await panel.locator('.file-row').count(), 2);
    assert.equal(await panel.getByText('Leave intact.txt').count(), 0);
    await panel.getByRole('button', { name: 'Select matches', exact: true }).click();
    ignoredIndex = 0;
    const bulkPriority = page.getByLabel('Priority for selected files', { exact: true });
    await bulkPriority.focus();
    await bulkPriority.selectOption('4');
    await panel.getByRole('alert').getByText(/did not apply.*1 file/).waitFor();
    assert.ok(await focused(bulkPriority), 'Failed updates return to the bulk control for retry');
    assert.equal(await panel.locator('.file-row').count(), 1);
    await page.getByText('1 selected', { exact: false }).waitFor();
    ignoredIndex = null;
    await page.getByLabel('Priority for selected files', { exact: true }).selectOption('7');
    await panel.getByText('Updated 1 file.', { exact: true }).waitFor();
    assert.ok(await focused(filter), 'The filter receives focus when no selected rows remain');
    assert.deepEqual(writes.at(-1)[1][1].file_priorities.slice(0, 2), [7, 4], 'Retry affects only the skipped file still visible');
    await filter.selectOption('all');
    await panel.getByRole('button', { name: 'Skip folder Files', exact: true }).click();
    await panel.getByText('Skipped 2 files.', { exact: true }).waitFor();
    await filter.selectOption('skipped');
    const wanted = panel.getByRole('button', { name: 'Download file', exact: true });
    await wanted.first().press('Enter');
    await panel.getByText('Updated 1 file.', { exact: true }).waitFor();
    assert.equal(await wanted.count(), 1);
    assert.ok(await focused(wanted), 'When a file leaves the filter, focus follows the next visible file action');
    const lastPriority = panel.getByLabel('Priority for Files/Season One/Clip 02.mkv', { exact: true });
    await lastPriority.focus();
    await lastPriority.selectOption('4');
    await panel.getByText('No skipped files.', { exact: true }).waitFor();
    assert.ok(await focused(filter), 'Empty results retain keyboard access to the filter');
    await filter.selectOption('all');
    await panel.getByRole('button', { name: 'Skip folder Files', exact: true }).click();
    await panel.getByText('Skipped 2 files.', { exact: true }).waitFor();
    await filter.selectOption('skipped');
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
    await page.waitForFunction(() => document.activeElement?.getAttribute('aria-invalid') === 'true' &&
      document.getElementById(document.activeElement.getAttribute('aria-describedby'))?.textContent.includes('already uses that name'));
    await filter.selectOption('all');
    await panel.getByRole('button', { name: 'Rename folder Files', exact: true }).click();
    await panel.getByRole('textbox', { name: 'New name for Files', exact: true }).press('Escape');
    assert.ok(await panel.getByRole('button', { name: 'Rename folder Files', exact: true }).evaluate(button =>
      document.activeElement === button), 'Escape returns keyboard focus to the same folder');
    await panel.getByRole('button', { name: 'Rename folder Files', exact: true }).click();
    await panel.getByRole('textbox', { name: 'New name for Files', exact: true }).fill('Media');
    await panel.getByRole('button', { name: 'Save name for Files', exact: true }).click();
    await panel.getByRole('button', { name: 'Collapse Media', exact: true }).waitFor();
    await page.waitForFunction(() => document.activeElement?.getAttribute('aria-label') === 'Rename folder Media');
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
    await search.fill('externally');
    await panel.getByRole('button', { name: 'Rename file Media/Season One/Externally renamed.mkv' }).click();
    const editor = panel.getByRole('textbox', { name: 'New name for Externally renamed.mkv' });
    await editor.fill('Night [mix] #2.mkv');
    await editor.press('Enter');
    await panel.getByText('Renamed to Night [mix] #2.mkv.').waitFor();
    assert.deepEqual(writes.at(-1)[1][1], [[0, 'Media/Season One/Night [mix] #2.mkv']]);
    assert.ok(await search.evaluate(input => document.activeElement === input), 'A rename outside the search returns focus to the search');
    assert.equal(networkReads, 0, 'Network panels load on demand');
    await page.getByRole('tab', { name: 'peers', exact: true }).click();
    const peers = page.getByRole('tabpanel', { name: 'peers', exact: true });
    await peers.getByRole('button', { name: 'Retry peers' }).press('Enter');
    await peers.getByText('507 peers', { exact: true }).waitFor();
    const peerSearch = peers.getByRole('searchbox', { name: 'Search peers' });
    await peers.locator('.network-search input:focus').waitFor();
    assert.equal(await peers.locator('tbody tr').count(), 50);
    await peers.getByRole('button', { name: 'Next' }).click();
    await peers.getByText('Page 2 of 11', { exact: true }).waitFor();
    const peerPage = peers.getByRole('combobox', { name: 'Peer page', exact: true });
    if (width <= 760 || height < 500) {
      assert.ok(await peers.locator('select').evaluateAll(nodes => nodes.every(el => el.getBoundingClientRect().height >= 40)),
        'Native sort and page selectors must remain large enough for touch');
    }
    assert.equal(await peerPage.inputValue(), '1');
    await peerPage.selectOption('9');
    await peers.getByRole('button', { name: 'Next' }).press('Enter');
    assert.equal(await peerPage.inputValue(), '10');
    assert.ok(await peerPage.evaluate(el => el === document.activeElement), 'Keyboard stays in the pager when Next becomes disabled');
    assert.equal(await peers.locator('tbody tr').count(), 7);
    assert.match(await peers.locator('tbody tr').last().textContent(), /Needle Client/);
    await peerPage.selectOption('1');
    await peers.getByRole('button', { name: 'Previous' }).press('Enter');
    assert.ok(await peerPage.evaluate(el => el === document.activeElement), 'Keyboard stays in the pager when Previous becomes disabled');
    await peerPage.selectOption('10');
    assert.ok(await peers.evaluate(el => el.scrollWidth <= el.clientWidth + 1), 'Peer data fits the drawer');
    const peerSort = peers.getByRole('combobox', { name: 'Sort peers by' });
    await peerSort.selectOption({ label: 'Download' });
    await peers.getByText('Page 1 of 11', { exact: true }).waitFor();
    const topPeer = peers.locator('tbody tr').first();
    assert.ok((await topPeer.textContent()).includes('Needle Client'), 'Sort applies across all pages');
    assert.equal(await peers.locator('[aria-sort="descending"]').textContent(), 'Download');
    const active = peers.getByRole('checkbox', { name: 'Active only' });
    await active.check();
    await peers.getByText('2 of 507 peers').waitFor();
    await peers.getByRole('button', { name: 'Sort peers ascending' }).click();
    assert.ok((await topPeer.textContent()).includes(':5004'));
    await active.uncheck();
    await peerSort.selectOption('-1');
    assert.ok((await topPeer.textContent()).includes(':5000'));
    if (process.env.DECK_FILE_SCREENSHOTS) await page.screenshot({ path: `${process.env.DECK_FILE_SCREENSHOTS}/peers-${theme}-${width}.png` });
    await peerSearch.fill('Needle GB');
    await peers.getByRole('cell', { name: '[2001:db8::1]:5506', exact: true }).waitFor();
    assert.equal(await peers.locator('tbody tr').count(), 1, 'Matches beyond the first 500 are accessible');
    await peerSearch.press('Escape');
    await peers.getByText('Page 1 of 11', { exact: true }).waitFor();
    await page.getByRole('tab', { name: 'trackers', exact: true }).click();
    const trackers = page.getByRole('tabpanel', { name: 'trackers', exact: true });
    await trackers.getByRole('cell', { name: 'tracker.example.test', exact: true }).waitFor();
    await trackers.getByRole('cell', { name: '0', exact: true }).waitFor();
    await trackers.getByRole('combobox', { name: 'Tracker page', exact:true }).selectOption('2');
    await trackers.getByRole('cell', { name: 'mirror100.example.test', exact:true }).waitFor();
    assert.equal(await trackers.locator('tbody tr').count(), 1);
    await trackers.getByRole('searchbox').fill('private-fixture');
    await trackers.getByText('No matching trackers.').waitFor();
    await page.getByRole('tab', { name: 'files', exact: true }).click();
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
    await page.unrouteAll({ behavior: 'wait' });
    await page.close();
  }
}
await browser.close();
