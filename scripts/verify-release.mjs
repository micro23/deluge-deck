import { readFile, readdir } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const packageJson = JSON.parse(await readFile(path.join(root, 'package.json'), 'utf8'));
const setup = await readFile(path.join(root, 'plugin/setup.py'), 'utf8');
const init = await readFile(path.join(root, 'plugin/deluge_deck/__init__.py'), 'utf8');
const version = packageJson.version;
const lock = JSON.parse(await readFile(path.join(root, 'package-lock.json'), 'utf8'));
if (lock.version !== version || lock.packages?.['']?.version !== version)
  throw new Error('package-lock.json does not match the release version.');

if (!/^\d+\.\d+\.\d+$/.test(version)) throw new Error(`Invalid release version: ${version}`);
if (!setup.includes("json.loads((ROOT.parent / 'package.json').read_text())['version']"))
  throw new Error('plugin/setup.py is not using package.json as its version source.');
if (/__version__\s*=\s*['"]\d+\.\d+\.\d+['"]/.test(init))
  throw new Error('plugin runtime contains a hard-coded release version.');

const output = path.join(root, 'plugin', 'dist');
const eggs = (await readdir(output)).filter(name => name.endsWith('.egg'));
if (eggs.length !== 1 || !eggs[0].startsWith(`DelugeDeck-${version}-py`))
  throw new Error(`Expected one installable Deluge Deck ${version} egg.`);
const egg = eggs[0];
const [bytes, checksum] = await Promise.all([readFile(path.join(output, egg)), readFile(path.join(output, egg + '.sha256'), 'utf8')]);
const digest = createHash('sha256').update(bytes).digest('hex');
if (checksum.trimEnd() !== `${digest}  ${egg}`) throw new Error('The egg does not match its SHA-256 file.');
const python = process.env.PYTHON || (process.platform === 'win32' ? 'python' : 'python3');
execFileSync(python, [path.join(root, 'scripts/verify-plugin-archive.py'), path.join(output, egg),
  path.join(root, 'plugin'), version], { stdio: 'inherit' });
console.log(`Release ${version} verified: ${egg} (${digest}).`);
