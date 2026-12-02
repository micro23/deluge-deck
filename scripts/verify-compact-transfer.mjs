import assert from 'node:assert/strict';
import path from 'node:path';
import { chromium, firefox, webkit } from 'playwright';

const origin = process.env.DECK_PREVIEW_URL || 'http://127.0.0.1:8118';
assert.equal((await fetch(`${origin}/api/health`).then(response => response.json())).mode, 'demo');
const engine = { chromium, firefox, webkit }[process.env.DECK_BROWSER || 'chromium'];
assert.ok(engine, 'Choose chromium, firefox, or webkit');
const browser = await engine.launch(engine === chromium ? { channel: 'chrome' } : {});
const magnet = 'magnet:?xt=urn:btih:0123456789012345678901234567890123456789&dn=Compact+review';
const mimeType = 'application/x-bittorrent';
const album = {
  name: 'A long torrent title for the complete season.torrent', mimeType,
  buffer: Buffer.from(`d4:infod5:filesl${Array.from({ length: 100 }, (_, index) => {
    const name = `Scene-${String(index).padStart(3, '0')}.mkv`;
    return `d6:lengthi13000e4:pathl7:Season1${name.length}:${name}ee`;
  }).join('')}eee`),
};
const subtitle = { name: 'Subtitles.torrent', mimeType, buffer: Buffer.from('d4:infod6:lengthi12e4:name12:subtitle.txtee') };

async function assertVisibleButton(button, viewportBottom) {
  const position = await button.evaluate(element => {
    const bounds = element.getBoundingClientRect();
    const target = document.elementFromPoint(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2);
    const backdrop = element.closest('.transfer-backdrop');
    const modal = element.closest('.transfer-review');
    return { bottom: bounds.bottom, hit: element.contains(target), viewport: window.visualViewport.height,
      sheet: modal.getBoundingClientRect().toJSON(), maxHeight: getComputedStyle(modal).maxHeight,
      backdrop: backdrop.getBoundingClientRect().toJSON(), viewportStyle: backdrop.getAttribute('style'),
      top: getComputedStyle(backdrop).top, transition: getComputedStyle(backdrop).transition,
      variable: getComputedStyle(backdrop).getPropertyValue('--transfer-sheet-height') };
  });
  assert.ok(position.bottom <= viewportBottom + 1 && position.hit,
    `Confirmation stays reachable without scrolling the dialog: ${JSON.stringify({ ...position, viewportBottom })}`);
}

try {
  for (const [theme, width, height] of [['light', 320, 568], ['forest', 390, 740], ['ocean', 820, 420], ['darkhand', 1280, 480]]) {
    const page = await browser.newPage({ viewport: { width, height }, hasTouch: true, reducedMotion: 'reduce' });
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.addInitScript(({ theme, magnet }) => {
      localStorage.setItem('deck-theme', theme);
      Object.defineProperty(navigator, 'clipboard', { value: { readText: async () => magnet } });
      // Emulate the visual viewport change produced by an on-screen keyboard.
      const viewport = Object.assign(new EventTarget(), { height: innerHeight, offsetTop: 0 });
      Object.defineProperty(window, 'visualViewport', { value: viewport });
    }, { theme, magnet });
    try {
      await page.goto(origin);
      const openAdd = () => page.getByRole('button', { name: 'Add torrent', exact: true }).first().click();
      await openAdd();
      const dialog = page.getByRole('dialog', { name: 'Review torrent', exact: true });
      const footer = dialog.locator('.modal-foot');
      const confirm = footer.getByRole('button', { name: 'Add to Deluge', exact: true });
      await dialog.getByRole('button', { name: 'Paste torrent link', exact: true }).tap();
      assert.equal(await dialog.getByLabel('Magnet URI').inputValue(), magnet);
      assert.equal(await dialog.getByLabel('Magnet URI').evaluate(field => document.activeElement === field), false);
      await assertVisibleButton(confirm, height);
      await dialog.getByRole('button', { name: 'Torrent files', exact: true }).tap();
      await dialog.locator('input[type=file]').setInputFiles([album, subtitle]);

      const payload = dialog.getByRole('region', { name: 'Files to download', exact: true });
      const search = payload.getByRole('searchbox');
      await search.waitFor();
      // Inspection is serialized. The first payload may be searchable while
      // the second torrent is still being read.
      await confirm.click({ trial: true });
      assert.equal(await dialog.getByRole('complementary', { name: 'Torrents to add' }).count(), 0);
      if (width >= 620 && height <= 480) {
        const firstFile = await payload.getByRole('checkbox', { name: 'Download Season1/Scene-000.mkv' }).boundingBox();
        assert.ok(firstFile.y + firstFile.height < (await footer.boundingBox()).y,
          'A visible payload file fits above confirmation in short landscape windows');
      }
      if (process.env.DECK_FILE_SCREENSHOTS) await page.screenshot({
        path: path.join(process.env.DECK_FILE_SCREENSHOTS, `add-contents-${width}.jpg`), quality: 90,
      });
      await payload.getByRole('checkbox', { name: 'Download Season1/Scene-078.mkv', exact: true }).scrollIntoViewIfNeeded();
      assert.equal(await payload.getByRole('checkbox', { name: 'Download Season1/Scene-079.mkv', exact: true }).count(), 0);
      assert.ok(await dialog.locator('.add-form-body').evaluate(element => element.scrollTop > 0));
      assert.equal(await payload.locator('.payload-file-list').evaluate(element => element.scrollTop), 0);
      await assertVisibleButton(confirm, height);
      const season = payload.getByRole('checkbox', { name: 'Download folder Season1', exact: true });
      await season.uncheck();
      await payload.getByRole('button', { name: 'Collapse Season1', exact: true }).tap();
      assert.equal(await payload.getByRole('checkbox', { name: 'Download Season1/Scene-000.mkv' }).count(), 0);
      await search.fill('069');
      const scene = payload.getByRole('checkbox', { name: 'Download Season1/Scene-069.mkv', exact: true });
      assert.equal(await scene.isChecked(), false);
      await payload.getByRole('checkbox', { name: 'Download matches in Season1', exact: true }).check();
      assert.ok(await scene.isChecked());
      await search.clear();
      assert.ok(await season.evaluate(box => box.indeterminate));
      await payload.getByRole('button', { name: 'Expand Season1', exact: true }).tap();
      assert.equal(await payload.getByRole('checkbox', { name: 'Download Season1/Scene-000.mkv', exact: true }).isChecked(), false);
      await search.fill('069');
      await dialog.getByRole('button', { name: 'Queue 2', exact: true }).tap();
      assert.equal(await payload.count(), 0);
      await dialog.getByRole('button', { name: 'Contents', exact: true }).tap();
      assert.equal(await search.inputValue(), '069');

      await footer.getByRole('button', { name: 'Options', exact: true }).tap();
      await dialog.getByText('Add paused', { exact: true }).tap();
      const destination = dialog.getByRole('textbox', { name: 'Download to', exact: true });
      await destination.fill('/media/torrents');
      const keyboardBottom = height - 144;
      await page.evaluate(({ height }) => {
        window.visualViewport.height = height;
        window.visualViewport.offsetTop = 14;
        window.visualViewport.dispatchEvent(new Event('resize'));
      }, { height: keyboardBottom - 14 });
      await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
      await assertVisibleButton(confirm, keyboardBottom);
      await footer.getByRole('button', { name: 'Back to review', exact: true }).tap();
      assert.equal(await search.inputValue(), '069');
      assert.match(await footer.getByRole('status').textContent(), /Paused/);
      assert.ok(await dialog.evaluate(element => element.scrollWidth <= element.clientWidth + 1));
      await dialog.getByRole('button', { name: 'Close add torrent' }).click();
      const rowActions = page.getByRole('button', { name: /^Actions for / }).first();
      let rejectMove = true;
      let rejectInspection = true;
      let reportedFolder = '/original';
      let moveWrites = 0;
      await page.route('**/api/rpc', route => {
        const { method, params } = route.request().postDataJSON();
        if (method === 'core.move_storage') {
          moveWrites++;
          return route.fulfill({ json: { result: rejectMove ? false : null } });
        }
        if (method === 'core.get_torrent_status') {
          if (params[1].includes('download_location')) return route.fulfill({ json: { result: {
            download_location: reportedFolder, state: 'Paused', message: '',
          } } });
          if (rejectInspection) return route.fulfill({ json: { error: { message: 'File list temporarily unavailable.' } } });
          return route.fulfill({ json: { result: {
            files: [{ path: 'Originally named.mkv', index: 0 }], file_priorities: [4],
          } } });
        }
        return route.continue();
      });
      await rowActions.click();
      await page.getByRole('button', { name: 'Move storage…', exact: true }).click();
      const move = page.getByRole('dialog', { name: 'Move downloaded files' });
      const movePath = move.getByRole('textbox');
      const requestedFolder = '/./new-destination//';
      await movePath.fill(requestedFolder);
      const moveButton = move.getByRole('button', { name: 'Move files', exact: true });
      await page.waitForFunction(bottom => {
        const button = document.querySelector('[aria-labelledby="move-storage-title"] button[type="submit"]');
        const box = button?.getBoundingClientRect();
        return box && box.y >= 14 && box.bottom <= bottom + 1 &&
          button.contains(document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2));
      }, keyboardBottom, { timeout: 3000 });
      await moveButton.click();
      await move.getByRole('alert').getByText(/Deluge declined the storage move/).waitFor();
      assert.equal(await movePath.inputValue(), requestedFolder);
      rejectMove = false;
      await moveButton.click();
      await move.getByRole('alert').getByText(/Current folder: \/original/).waitFor();
      if (process.env.DECK_FILE_SCREENSHOTS) {
        const checkStatus = move.getByRole('button', { name: 'Check status' });
        await checkStatus.scrollIntoViewIfNeeded();
        await page.screenshot({ path: path.join(process.env.DECK_FILE_SCREENSHOTS, `move-recheck-${theme}-${width}.png`) });
      }
      reportedFolder = '/new-destination/';
      await move.getByRole('button', { name: 'Check status' }).click();
      await move.waitFor({ state: 'hidden' });
      assert.equal(moveWrites, 2, 'Checking the accepted move does not issue a duplicate move');

      await rowActions.click();
      await page.getByRole('button', { name: 'Rename…', exact: true }).click();
      const rename = page.getByRole('dialog', { name: /^Rename (torrent|file)/ });
      await rename.getByText('File information unavailable.').waitFor();
      rejectInspection = false;
      await rename.getByRole('button', { name: 'Retry file information' }).click();
      const newName = rename.getByRole('textbox');
      await page.waitForFunction(() => {
        const field = document.querySelector('[aria-labelledby="rename-torrent-title"] input');
        return field?.value === 'Originally named.mkv' && field === document.activeElement &&
          field.selectionStart === 0 && field.selectionEnd === field.value.length;
      });
      await newName.fill('invalid/name');
      await rename.getByRole('button', { name: 'Rename', exact: true }).click();
      await rename.getByRole('alert').getByText(/without folder separators/).waitFor();
      await rename.getByRole('button', { name: 'Cancel' }).click();
      if (theme === 'forest') {
        // Keep the upload response in flight while the dashboard loses the session.
        await page.evaluate(() => {
          const original = window.fetch;
          window.addAttempts = 0;
          window.fetch = (resource, options) => {
            if (String(resource).endsWith('/api/upload')) {
              window.uploadSignal = options.signal;
              return new Promise(resolve => {
                window.finishUpload = () => resolve(Response.json({ success: true, files: ['/fixture/subtitles.torrent'] }));
              });
            }
            if (String(resource).endsWith('/api/rpc') && JSON.parse(options.body).method === 'web.add_torrents') {
              window.addAttempts++;
              return Promise.resolve(Response.json({ result: [[true, 'fixture']] }));
            }
            return original(resource, options);
          };
        });
        await openAdd();
        await dialog.locator('input[type=file]').setInputFiles(subtitle);
        await confirm.click();
        await page.waitForFunction(() => window.finishUpload);
        await page.route('**/api/torrents', route => route.fulfill({ status: 401,
          json: { error: 'Fixture session expired.', sessionExpired: true } }));
        await page.getByText('Your session expired. Sign in again to continue.').waitFor();
        await page.evaluate(() => window.finishUpload());
        const uploadAfterExpiry = await page.evaluate(() => ({
          aborted: window.uploadSignal.aborted, submissions: window.addAttempts,
        }));
        assert.deepEqual(uploadAfterExpiry, { aborted: true, submissions: 0 },
          'The expired Add dialog cannot issue a stale add against a later session');
      }
      assert.deepEqual(errors, []);
      console.log(`Add, Move and Rename passed for ${theme} at ${width}×${height}, including the keyboard viewport.`);
    } finally {
      await page.close();
    }
  }
} finally {
  await browser.close();
}
