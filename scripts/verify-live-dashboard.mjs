// Runs against a new loopback-only Deluge profile and installs the release egg.
import assert from 'node:assert/strict';
import { execFile, spawn } from 'node:child_process';
import { promisify } from 'node:util';
import { createHash, randomBytes } from 'node:crypto';
import { copyFile, mkdir, mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { createInterface } from 'node:readline';
import { setTimeout } from 'node:timers/promises';
import { chromium } from 'playwright';

const children = [];
const run = promisify(execFile);
const docker = process.argv.includes('--docker');
let containerId;
const root = await mkdtemp(path.join(os.tmpdir(), 'deck-live-dashboard-'));
const python = process.env.PYTHON || 'python';
const loopback = '127.0.0.1';
const [egg, ...extraEggs] = (await readdir('plugin/dist')).filter(name => name.endsWith('.egg'));
assert.ok(egg && !extraEggs.length, 'Build or download exactly one release egg first.');
const version = egg.match(/DelugeDeck-(\d+\.\d+\.\d+)-/)?.[1];
assert.ok(version, 'Expected versioned Deluge Deck egg');

function start(program, args, label, env = process.env) {
  const child = spawn(program, args, { env, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
  const output = [];
  child.on('error', error => output.push(error.message));
  for (const stream of [child.stdout, child.stderr]) {
    createInterface({ input: stream }).on('line', line => {
      output.push(line);
      if (output.length > 25) output.shift();
    });
  }
  children.push({ child, label, output });
}
async function getPort() {
  const socket = net.createServer();
  await new Promise((resolve, reject) => socket.listen(0, loopback, resolve).once('error', reject));
  const { port } = socket.address();
  await new Promise(resolve => socket.close(resolve));
  return port;
}
async function until(check, label, timeout = 18000) {
  const deadline = Date.now() + timeout;
  let error;
  do {
    for (const { child, label, output } of children) {
      if (child.exitCode !== null || child.signalCode) throw new Error(`${label} exited with ${child.signalCode || child.exitCode}: ${output.join('\n').replaceAll(profilePassword, '[fixture password]')}`);
    }
    try {
      const value = await check();
      if (value) return value;
    } catch (reason) {
      error = reason;
    }
    await setTimeout(125);
  } while (Date.now() < deadline);
  throw new Error(`Timed out waiting for ${label}: ${error?.message || 'condition unmet'}`);
}
const config = (file, data, fileVersion = 1) => writeFile(path.join(root, file), JSON.stringify({ file: fileVersion, format: 1 }) + '\n' + JSON.stringify(data));
const profilePassword = randomBytes(16).toString('hex');
// Deluge always keeps its Windows entry points in the foreground and does
// not register the Unix-only --do-not-daemonize flag there.
const executable = entry => ['-c', entry, ...(process.platform === 'win32' ? [] : ['-d']), '-c', root, '-L', 'info'];

let browser;
try {
  const daemonPort = await getPort();
  const webPort = await getPort();
  const companionPort = await getPort();
  const transferPort = await getPort();
  const downloadDir = path.join(root, 'downloads');
  await mkdir(downloadDir);
  await mkdir(path.join(root, 'plugins'));
  await copyFile(path.join('plugin', 'dist', egg), path.join(root, 'plugins', egg));
  await writeFile(path.join(root, 'auth'), `localclient:${profilePassword}:10\n`);
  await config('core.conf', {
    daemon_port: daemonPort, allow_remote: false, enabled_plugins: ['DelugeDeck'],
    dht: false, lsd: false, upnp: false, natpmp: false, utpex: false, download_location: docker ? '/fixture/downloads' : downloadDir,
    random_port: false, listen_ports: [transferPort, transferPort],
  });
  await config('hostlist.conf', { hosts: [['deck-test', loopback, daemonPort, 'localclient', profilePassword]] }, 3);

  if (docker) {
    // Only the generated fixture profile enters the container. All writes go
    // to tmpfs; only the WebUI port is published on the host's loopback.
    const { stdout } = await run('docker', ['run', '--rm', '-d', '--init',
      '--tmpfs', '/fixture:rw,size=64m', '--publish', `${loopback}:${webPort}:8112`,
      '--mount', `type=bind,src=${root},dst=/input,readonly`,
      '--entrypoint', '/bin/sh', 'linuxserver/deluge:2.2.0', '-ec',
      'cp -R /input/. /fixture/; deluged -d -c /fixture -p "$1" -u 127.0.0.1 -i 127.0.0.1 -o 127.0.0.1 & ' +
      'exec deluge-web -d -c /fixture -p 8112 -i 0.0.0.0 --no-ssl', 'deck', String(daemonPort)]);
    containerId = stdout.trim();
  } else {
    start(python, [...executable('from deluge.core.daemon_entry import start_daemon; start_daemon()'),
      '-p', String(daemonPort), '-u', loopback, '-i', loopback, '-o', loopback], 'Deluge daemon');
    start(python, [...executable('from deluge.ui.web import start; start()'),
      '-p', String(webPort), '-i', loopback, '--no-ssl'], 'Deluge WebUI');
  }
  const hosted = `http://${loopback}:${webPort}`;
  const companion = `http://${loopback}:${companionPort}`;
  start(process.execPath, ['server/index.mjs'], 'Node companion', {
    ...process.env, HOST: loopback, PORT: String(companionPort), DELUGE_DEMO: '0', DELUGE_URL: hosted,
  });
  await until(async () => (await fetch(companion + '/api/health')).ok, 'companion');
  await until(async () => (await fetch(hosted)).ok, 'Deluge WebUI');

  browser = await chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {});
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' });
  const rpc = async (method, params = []) => {
    const response = await context.request.post(hosted + '/json', { data: { method, params, id: Date.now() } });
    const body = await response.json();
    assert.ok(response.ok() && !body.error, `${method}: ${body.error?.message || response.status()}`);
    return body.result;
  };
  assert.equal(await rpc('auth.login', ['deluge']), true);
  const hosts = await rpc('web.get_hosts');
  assert.equal(hosts[0][1], loopback);
  await until(async () => (await rpc('web.get_host_status', [hosts[0][0]]))[1] !== 'Offline', 'daemon host');
  await rpc('web.connect', [hosts[0][0]]);
  await until(() => rpc('web.connected'), 'Deluge daemon connection');
  assert.ok((await rpc('core.get_enabled_plugins')).includes('DelugeDeck'));
  await rpc('core.set_config', [{ add_paused: true, sequential_download: true, pre_allocate_storage: false }]);

  const addFixture = async (page, filename, metainfo, firstPath, ...excludedPaths) => {
    await page.getByRole('button', { name: 'Add torrent', exact: true }).first().click();
    const dialog = page.getByRole('dialog', { name: 'Review torrent', exact: true });
    await dialog.locator('input[type=file]').setInputFiles({
      name: filename, mimeType: 'application/x-bittorrent', buffer: metainfo,
    });
    await dialog.getByRole('checkbox', { name: `Download ${firstPath}`, exact: true }).waitFor();
    for (const path of excludedPaths) await dialog.getByRole('checkbox', { name: `Download ${path}`, exact: true }).uncheck();
    const options = dialog.getByRole('button', { name: 'Options', exact: true });
    const submit = dialog.getByRole('button', { name: 'Add to Deluge' });
    assert.ok(await submit.evaluate(button => {
      const bounds = button.getBoundingClientRect();
      const hit = document.elementFromPoint(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2);
      return button.contains(hit);
    }), 'Add stays in reach during review');
    if (await options.isVisible()) await options.click();
    await until(() => dialog.getByRole('checkbox', { name: 'Add paused', exact: true }).isChecked(), 'configured Add paused default');
    assert.ok(await dialog.getByRole('checkbox', { name: 'Sequential download', exact: true }).isChecked());
    assert.equal(await dialog.locator('.allocation-label option:checked').textContent(), 'Deluge default (sparse)');
    if (await dialog.getByRole('button', { name: 'Back to review', exact: true }).isVisible())
      await dialog.getByRole('button', { name: 'Back to review', exact: true }).click();
    await submit.click();
    await dialog.waitFor({ state: 'hidden' });
  };
  const pages = [];
  for (const [url, native] of [[hosted, true], [companion, false]]) {
    const page = await context.newPage();
    const workers = [];
    page.on('worker', worker => workers.push(new URL(worker.url()).pathname));
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(url);
    if (native) {
      const prompt = page.locator('.x-window').filter({ hasText: 'Change Default Password' });
      await prompt.waitFor({ timeout: 1800 }).catch(() => {});
      if (await prompt.isVisible()) await prompt.getByRole('button', { name: 'No', exact: true }).click();
    } else {
      await page.getByLabel('Web password', { exact: true }).fill('deluge');
      await page.getByRole('button', { name: 'Connect to Deluge' }).click();
    }
    await page.locator('.app-shell').waitFor();
    if (native) {
      const manifest = await page.request.get(hosted + '/deluge-deck-resources/manifest.json');
      assert.equal(manifest.ok(), true);
      assert.equal(Object.keys((await manifest.json()).themes).length, 38);

      // Deluge may leave a connected TCP socket after rejecting this login.
      // Verify that Deck recovers the original authenticated daemon.
      const [hostId, hostname, hostPort] = hosts[0];
      const [added, badHostId] = await rpc('web.add_host', [hostname, hostPort, 'deck-invalid-account', profilePassword]);
      assert.equal(added, true);
      await page.getByRole('button', { name: 'Open global session controls', exact: true }).click();
      await page.getByRole('button', { name: /Connection manager/ }).click();
      const manager = page.getByRole('dialog', { name: 'Connection manager', exact: true });
      await manager.locator('.host-card.connected').waitFor();
      // Deluge 2.1 can inject the main bundle again on a daemon connection.
      // An open dialog, its focus and its owning React tree must survive it.
      const managerElement = await manager.elementHandle();
      const bundle = await page.evaluate(version => performance.getEntriesByType('resource')
        .find(entry => new URL(entry.name).pathname.endsWith(`/deluge-deck-${version}.js`))?.name, version);
      assert.ok(bundle, 'Hosted dashboard bundle was loaded');
      await page.addScriptTag({ url: bundle });
      await manager.locator('.host-card').filter({ hasText: 'deck-invalid-account@' }).click();
      await manager.getByRole('alert').getByText(/could not connect.*Connected to /).waitFor();
      assert.ok(await managerElement.evaluate(element => element.isConnected), 'The existing connection dialog survives bundle re-injection');
      assert.equal((await rpc('web.get_host_status', [hostId]))[1], 'Connected');
      assert.ok(await rpc('core.get_libtorrent_version'));
      await manager.getByRole('button', { name: 'Close connection manager', exact: true }).click();
      assert.equal(await rpc('web.remove_host', [badHostId]), true);

      const data = Buffer.from('Local Deluge Deck release smoke test');
      const metainfo = Buffer.concat([
        Buffer.from(`d4:infod6:lengthi${data.length}e4:name16:deck-fixture.txt12:piece lengthi16384e6:pieces20:`),
        createHash('sha1').update(data).digest(), Buffer.from('ee'),
      ]);
      await page.setViewportSize({ width: 390, height: 690 });
      await addFixture(page, 'deck-fixture.torrent', metainfo, 'deck-fixture.txt');
    }
    const row = page.getByRole('button', { name: 'Open details for deck-fixture.txt', exact: true });
    await row.waitFor();
    const trigger = page.getByRole('button', { name: /Choose color theme/ });
    for (const [label, id, width, height] of [
      ['The Matrix', 'matrix', 1440, 900],
      ['NY Yankees', 'yankees', 1440, 900],
      ['Forest', 'forest', 820, 580],
      ['Paper', 'light', 390, 690],
    ]) {
      await page.setViewportSize({ width, height });
      await trigger.click();
      const gallery = page.getByRole('dialog', { name: 'Dashboard themes' });
      await gallery.getByRole('searchbox').fill(label);
      await gallery.getByRole('button', { name: label, exact: true }).click();
      await page.waitForFunction(theme => document.documentElement.dataset.theme === theme, id);
      await page.evaluate(() => document.fonts.ready);
      if (id === 'yankees') {
        const path = await page.locator('.sports-venue-art img').evaluate(async image => {
          await image.decode();
          return new URL(image.currentSrc).pathname;
        });
        const assetRoot = native ? '/deluge-deck-resources/assets/' : '/assets/';
        assert.ok(path.startsWith(`${assetRoot}yankees-stadium-optimized-`), `Unexpected Yankees venue image: ${path}`);
      }
      try {
        await until(async () => {
          const bounds = await row.boundingBox();
          return bounds && bounds.y >= 0 && bounds.y + bounds.height <= height + 1;
        }, `${label} transfer fits at ${width}×${height}`, 3500);
      } catch (error) {
        const bounds = await row.boundingBox();
        const layout = await page.evaluate(() => {
          const r = selector => document.querySelector(selector)?.getBoundingClientRect().toJSON();
          return { theme: document.documentElement.dataset.theme, viewport: [innerWidth, innerHeight],
            table: r('.table-shell, .mobile-transfers'), stats: r('.stats-grid'), mast: r('.forest-masthead, .sports-masthead') };
        });
        console.error('Dashboard geometry', JSON.stringify({ native, bounds, layout }));
        throw error;
      }
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
    }
    await row.click();
    await page.getByRole('tab', { name: 'files', exact: true }).click();
    await page.getByLabel('Priority for deck-fixture.txt', { exact: true }).waitFor();
    {
      await page.getByRole('button', { name: 'Close details', exact: true }).click();
      await page.setViewportSize({ width: 820, height: 420 });
      const v2Name = native ? 'deck-hosted-v2' : 'deck-companion-v2';
      const fileNode = name => Buffer.concat([
        Buffer.from(`${name.length}:${name}d0:d6:lengthi1e11:pieces root32:`),
        createHash('sha256').update(name[0]).digest(), Buffer.from('ee'),
      ]);
      // A legal metainfo comment makes the fixture large enough to use the packaged worker.
      const comment = Buffer.alloc(140 * 1024, 'v');
      const v2Info = Buffer.concat([Buffer.from('d9:file treed'), fileNode('a.txt'), fileNode('b.txt'),
        Buffer.from(`e12:meta versioni2e4:name${v2Name.length}:${v2Name}12:piece lengthi16384ee`)]);
      const v2 = Buffer.concat([Buffer.from(`d7:comment${comment.length}:`), comment,
        Buffer.from('4:info'), v2Info, Buffer.from('e')]);
      await addFixture(page, v2Name + '.torrent', v2, 'a.txt', 'a.txt');
      const workerRoot = native ? '/deluge-deck-resources/assets/' : '/assets/';
      assert.ok(workers.some(url => url.startsWith(workerRoot + 'torrent-inspection-worker-')), 'loaded the local metadata worker');
      const v2Hash = await until(async () => {
        const { torrents } = await rpc('web.update_ui', [['name'], {}]);
        return Object.keys(torrents).find(hash => torrents[hash].name === v2Name);
      }, 'v2 torrent added');
      await until(async () => {
        const { files, file_priorities, state, sequential_download } = await rpc('core.get_torrent_status',
          [v2Hash, ['files', 'file_priorities', 'state', 'sequential_download']]);
        return state === 'Paused' && sequential_download === true &&
          files.filter(file => !file.path.includes('/.pad/')).map(file => file_priorities[file.index]).join(',') === '0,4';
      }, 'v2 payload priorities match the selected files');
      // Capture the browser write locally so this check cannot change the system clipboard.
      await page.evaluate(() => Object.defineProperty(navigator, 'clipboard', { configurable: true, value: {
        writeText: async link => { window.copiedFixtureMagnet = link; },
      } }));
      await page.getByRole('button', { name: `Actions for ${v2Name}`, exact: true }).click();
      await page.getByRole('button', { name: 'Copy magnet link', exact: true }).click();
      const daemonMagnet = await rpc('core.get_magnet_uri', [v2Hash]);
      await page.waitForFunction(link => window.copiedFixtureMagnet === link, daemonMagnet);
      const infoHashV2 = createHash('sha256').update(v2Info).digest('hex');
      assert.ok(new URL(daemonMagnet).searchParams.getAll('xt').includes('urn:btmh:1220' + infoHashV2));
      await page.getByRole('button', { name: `Open details for ${v2Name}`, exact: true }).click();
      await page.getByRole('tab', { name: 'files', exact: true }).click();
      const priority = page.getByLabel(`Priority for ${v2Name}/b.txt`, { exact: true });
      await priority.waitFor();
      assert.equal(await page.getByRole('button', { name: `Collapse ${v2Name}/.pad`, exact: true }).count(), 0);
      await priority.selectOption('7');
      await until(async () => {
        const { files, file_priorities } = await rpc('core.get_torrent_status', [v2Hash, ['files', 'file_priorities']]);
        return files.filter(file => !file.path.includes('/.pad/')).map(file => file_priorities[file.index]).join(',') === '0,7';
      }, 'priority edit with repeated v2 padding paths', 5000);
      await page.getByRole('button', { name: 'Close details', exact: true }).click();
      assert.deepEqual(await rpc('core.remove_torrents', [[v2Hash], false]), []);
      const folder = native ? 'deck-hosted-files' : 'deck-companion-files';
      const nested = Buffer.concat([
        Buffer.from(`d4:infod5:filesld6:lengthi1e4:pathl5:Files5:a.txteed6:lengthi1e4:pathl5:Files5:c.txteed6:lengthi1e4:pathl6:Files25:b.txteed6:lengthi1e4:pathl8:root.txteee4:name${folder.length}:${folder}12:piece lengthi16384e6:pieces20:`),
        createHash('sha1').update('acbr').digest(), Buffer.from('ee'),
      ]);
      const nestedHash = createHash('sha1').update(nested.subarray(7, -1)).digest('hex');
      await addFixture(page, 'deck-files.torrent', nested, 'Files/a.txt', 'folder Files', 'root.txt');
      const filesStatus = () => rpc('core.get_torrent_status', [nestedHash, ['files', 'file_priorities']]);
      await until(async () => (await filesStatus()).file_priorities?.join(',') === '0,0,4,0', 'compact Add folder and file selection');
      await page.getByRole('button', { name: `Open details for ${folder}`, exact: true }).click();
      await page.getByRole('tab', { name: 'files', exact: true }).click();
      await page.getByRole('checkbox', { name: `Select ${folder}/Files/a.txt`, exact: true }).check();
      await rpc('core.set_torrent_options', [[nestedHash], { file_priorities: [0, 0, 7, 0] }]);
      await until(async () => (await filesStatus()).file_priorities?.join(',') === '0,0,7,0', 'priority from another client');
      const selection = page.getByRole('group', { name: 'Selected files', exact: true });
      await selection.getByRole('combobox', { name: 'Priority for selected files', exact: true }).selectOption('4');
      await until(async () => (await filesStatus()).file_priorities?.join(',') === '4,0,7,0', 'scoped priorities preserve changes from another client');
      const filter = page.getByRole('combobox', { name: 'Filter torrent files', exact: true });
      await filter.selectOption('skipped');
      assert.equal(await page.getByLabel(`Priority for ${folder}/Files2/b.txt`, { exact: true }).count(), 0);
      await filter.selectOption('all');
      await page.getByRole('button', { name: `Rename folder ${folder}/Files`, exact: true }).click();
      const folderName = page.getByRole('textbox', { name: 'New name for Files', exact: true });
      await folderName.fill('FILES2');
      await page.getByRole('button', { name: 'Save name for Files', exact: true }).click();
      await page.getByRole('alert').getByText(/already uses that name/).waitFor();
      await folderName.fill('Docs');
      await page.getByRole('button', { name: 'Save name for Files', exact: true }).click();
      await page.getByLabel(`Priority for ${folder}/Docs/a.txt`, { exact: true }).waitFor();
      assert.deepEqual((await filesStatus()).files.map(file => file.path),
        ['Docs/a.txt', 'Docs/c.txt', 'Files2/b.txt', 'root.txt'].map(file => `${folder}/${file}`));
      await page.getByRole('button', { name: `Rename file ${folder}/Files2/b.txt`, exact: true }).click();
      await page.getByRole('textbox', { name: 'New name for b.txt', exact: true }).fill('bonus.txt');
      await page.getByRole('button', { name: 'Save name for b.txt', exact: true }).click();
      await page.getByLabel(`Priority for ${folder}/Files2/bonus.txt`, { exact: true }).waitFor();
      assert.deepEqual((await filesStatus()).files.map(file => file.path),
        ['Docs/a.txt', 'Docs/c.txt', 'Files2/bonus.txt', 'root.txt'].map(file => `${folder}/${file}`));
      await page.getByRole('button', { name: 'Close details', exact: true }).click();
      await page.getByRole('button', { name: `Actions for ${folder}`, exact: true }).click();
      await page.getByRole('button', { name: 'Rename…', exact: true }).click();
      const rename = page.getByRole('dialog', { name: 'Rename folder', exact: true });
      const field = rename.getByRole('textbox');
      const desired = folder + '-renamed';
      await field.fill(desired);
      const external = folder + '-other-client';
      await rpc('core.rename_folder', [nestedHash, folder + '/', external + '/']);
      await rename.getByRole('button', { name: 'Rename', exact: true }).click();
      await rename.getByRole('alert').getByText(/name changed in Deluge/).waitFor();
      assert.equal(await field.inputValue(), external);
      await field.fill(desired);
      await rename.getByRole('button', { name: 'Rename', exact: true }).click();
      try {
        await rename.waitFor({ state: 'hidden', timeout: 7000 });
      } catch (error) {
        console.error('Rename outcome', await rename.getByRole('alert').allTextContents(), (await filesStatus()).files.map(file => file.path));
        throw error;
      }
      assert.ok((await filesStatus()).files.every(file => file.path.startsWith(desired + '/')));
      assert.deepEqual(await rpc('core.remove_torrents', [[nestedHash], false]), []);
    }
    assert.deepEqual(errors, []);
    pages.push(page);
  }
  for (const page of pages) await page.close();
  const { torrents } = await rpc('web.update_ui', [['name', 'state'], {}]);
  const entries = Object.entries(torrents);
  assert.equal(entries.length, 1);
  assert.deepEqual(entries[0][1], { name: 'deck-fixture.txt', state: 'Paused' });
  assert.deepEqual(await rpc('core.remove_torrents', [[entries[0][0]], false]), []);
  console.log(`Deluge Deck ${version} passed real Deluge dashboard, add, file priority, file and folder rename, and remove checks on ${docker ? 'Linux Docker' : process.platform}.`);
} catch (error) {
  if (containerId) {
    const logs = await run('docker', ['logs', '--tail', '20', containerId]).catch(() => ({}));
    console.error('Linux Deluge', (String(logs.stdout || '') + String(logs.stderr || '')).replaceAll(profilePassword, '[fixture password]'));
  }
  for (const { label, output } of children) console.error(label, output.join('\n').replaceAll(profilePassword, '[fixture password]'));
  throw error;
} finally {
  await browser?.close();
  await Promise.all(children.map(({ child }) => {
    if (!child.pid || child.exitCode !== null || child.signalCode) return;
    return new Promise(resolve => { child.once('exit', resolve); child.kill(); });
  }));
  if (containerId) await run('docker', ['rm', '-f', containerId]);
  await rm(root, { recursive: true, force: true, maxRetries: 4, retryDelay: 150 });
}
