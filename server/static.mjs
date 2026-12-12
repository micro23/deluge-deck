import { createHash } from 'node:crypto';
import { open, readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { pipeline } from 'node:stream/promises';
import { promisify } from 'node:util';
import { brotliDecompress, gunzip } from 'node:zlib';

const types = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg',
  '.webp': 'image/webp', '.ttf': 'font/ttf', '.woff2': 'font/woff2', '.ico': 'image/x-icon',
};

export function acceptedEncodings(header) {
  const weights = new Map();
  for (const token of (header || '').toLowerCase().split(',')) {
    const match = /^\s*(br|gzip|identity|\*)\s*(?:;\s*q\s*=\s*(0(?:\.\d{0,3})?|1(?:\.0{0,3})?))?\s*$/.exec(token);
    if (match) weights.set(match[1], Number(match[2] ?? 1));
  }
  const wildcard = weights.get('*');
  // Identity is always a fallback unless the client excludes it.
  const weight = name => weights.get(name) ?? (name === 'identity' ? (wildcard === 0 ? 0 : -1) : wildcard ?? 0);
  return ['br', 'gzip', 'identity'].filter(name => weight(name) !== 0)
    .sort((left, right) => weight(right) - weight(left));
}

async function fileStat(file) {
  try { return await stat(file, { bigint: true }); }
  catch (error) {
    if (error.code === 'ENOENT' || error.code === 'ENOTDIR') return null;
    throw error;
  }
}

// A copied or rolled-back release can preserve both file size and mtime.
// Include file identity and metadata changes in the weak validator.
function revision(info) {
  return [info.dev, info.ino, info.ctimeNs, info.mtimeNs, info.size].map(n => n.toString(16)).join('-');
}

const decompress = { br: promisify(brotliDecompress), gzip: promisify(gunzip) };
const verified = new Map();

function verifyVariant(file, source, encoded, variant, encoding) {
  // A stable URL can acquire new bytes while an old compressed file still
  // looks newer. Check the pair once per revision. Concurrent requests share
  // the check and small compressed responses (at most 16 x 256 KiB retained).
  const key = [encoded, revision(source), revision(variant)].join(':');
  if (verified.has(key)) return verified.get(key);
  const check = Promise.all([readFile(file), readFile(encoded)]).then(async ([raw, compressed]) => {
    try {
      const bytes = await decompress[encoding](compressed, { maxOutputLength: raw.length });
      if (!bytes.equals(raw)) return null;
      return { body: compressed.length <= 256 * 1024 ? compressed : null };
    } catch {
      return null; // Truncated stream or decoded size exceeds the source.
    }
  }, () => {
    // A transient read failure should not disable this encoding indefinitely.
    if (verified.get(key) === check) verified.delete(key);
    return null;
  });
  if (verified.size >= 16) verified.delete(verified.keys().next().value);
  verified.set(key, check);
  return check;
}

function fresh(headers, etag, mtime) {
  const matches = headers['if-none-match'];
  if (matches !== undefined) {
    return matches.split(',').some(tag => tag.trim() === '*' || tag.trim().replace(/^W\//, '') === etag.slice(2));
  }
  return Math.floor(Number(mtime) / 1000) * 1000 <= Date.parse(headers['if-modified-since']);
}

export async function serveStatic(directory, pathname, req, res, error) {
  let name = pathname === '/' ? 'index.html' : pathname.slice(1);
  let file = path.resolve(directory, name);
  if (!file.startsWith(directory + path.sep)) return error(res, 403, 'Invalid path.');
  if (file.startsWith(path.join(directory, '.encoded') + path.sep) || name === '.encoded')
    return error(res, 404, 'File not found.');

  let source = await fileStat(file);
  if (!source?.isFile() && !path.extname(name) && !/^(assets|themes)(\/|$)/.test(name)) {
    name = 'index.html';
    file = path.join(directory, name);
    source = await fileStat(file);
  }
  if (!source?.isFile()) return error(res, 404, name === 'index.html' ? 'Build the frontend first with npm run build.' : 'File not found.');

  const ext = path.extname(name);
  const compressible = /\.(?:html|js|css|json|svg)$/.test(name) && source.size >= 1024n;
  const immutable = /^(?:assets\/[^/]+-[\w-]{8}\.\w+|themes\/[^/]+-[a-f0-9]{12}\.json)$/.test(name);
  const modified = source.ctimeMs > source.mtimeMs ? source.ctime : source.mtime;
  const headers = {
    'content-type': types[ext] || 'application/octet-stream',
    'cache-control': immutable ? 'public, max-age=31536000, immutable' : 'no-cache',
    'last-modified': modified.toUTCString(),
    vary: 'Accept-Encoding',
  };
  let size;
  let chosen;
  let body;
  for (const encoding of acceptedEncodings(req.headers['accept-encoding'])) {
    if (encoding === 'identity') {
      chosen = file;
      size = source.size;
      break;
    }
    if (!compressible) continue;
    const encoded = path.join(directory, '.encoded', name + (encoding === 'br' ? '.br' : '.gz'));
    const variant = await fileStat(encoded);
    if (!variant?.isFile() || variant.mtimeNs < source.mtimeNs) continue;
    if (!immutable) {
      const verifiedVariant = await verifyVariant(file, source, encoded, variant, encoding);
      if (!verifiedVariant) continue;
      body = verifiedVariant.body;
    }
    chosen = encoded;
    size = body ? body.length : variant.size;
    headers['content-encoding'] = encoding;
    break;
  }
  if (!chosen) {
    res.setHeader('vary', 'Accept-Encoding');
    return error(res, 406, 'No acceptable content encoding.');
  }
  const tag = createHash('sha256').update(revision(source)).digest('base64url');
  const etag = `W/"${tag}-${headers['content-encoding'] || 'identity'}"`;
  headers.etag = etag;
  if (fresh(req.headers, etag, modified.getTime())) {
    res.writeHead(304, headers);
    return res.end();
  }
  headers['content-length'] = String(size);
  if (req.method === 'HEAD' || body) {
    res.writeHead(200, headers);
    return res.end(req.method === 'HEAD' ? undefined : body);
  }
  const handle = await open(chosen);
  try {
    res.writeHead(200, headers);
    await pipeline(handle.createReadStream(), res);
  } finally {
    await handle.close();
  }
}
