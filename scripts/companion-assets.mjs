import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import { brotliCompress, constants, gzip } from 'node:zlib';

const br = promisify(brotliCompress);
const gz = promisify(gzip);

// Separate from assets/ and themes/ so only the standalone HTTP server ships
// these transfer encodings. Deluge serves its own resources from the egg.
export function compressCompanionAssets() {
  return {
    name: 'deck-companion-compression',
    apply: 'build',
    async writeBundle({ dir }, bundle) {
      await Promise.all(Object.keys(bundle).filter(name => /\.(?:css|html|js|json|svg)$/.test(name)).map(async name => {
        const input = await readFile(path.join(dir, name));
        if (input.length < 1024) return;
        const target = path.join(dir, '.encoded', name);
        await mkdir(path.dirname(target), { recursive: true });
        const [brotli, zipped] = await Promise.all([
          br(input, { params: { [constants.BROTLI_PARAM_QUALITY]: 6 } }),
          gz(input),
        ]);
        if (brotli.length < input.length) await writeFile(target + '.br', brotli);
        if (zipped.length < input.length) await writeFile(target + '.gz', zipped);
      }));
    },
  };
}
