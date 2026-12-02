import { open, stat } from 'node:fs/promises';
import path from 'node:path';
import { pipeline } from 'node:stream/promises';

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
  const headers = {
    'content-type': types[ext] || 'application/octet-stream',
    'cache-control': /^(?:assets|themes)\//.test(name) ? 'public, max-age=31536000, immutable' : 'no-cache',
    'last-modified': source.mtime.toUTCString(),
  };
  if (compressible) headers.vary = 'Accept-Encoding';
  let size;
  let chosen;
  for (const encoding of acceptedEncodings(req.headers['accept-encoding'])) {
    if (encoding === 'identity') {
      chosen = file;
      size = source.size;
      break;
    }
    if (!compressible) continue;
    const encoded = path.join(directory, '.encoded', name + (encoding === 'br' ? '.br' : '.gz'));
    const variant = await fileStat(encoded);
    if (variant?.isFile() && variant.mtimeNs >= source.mtimeNs) {
      chosen = encoded;
      size = variant.size;
      headers['content-encoding'] = encoding;
      break;
    }
  }
  if (!chosen) {
    res.setHeader('vary', 'Accept-Encoding');
    return error(res, 406, 'No acceptable content encoding.');
  }
  const etag = `W/"${source.mtimeNs.toString(16)}-${source.size.toString(16)}-${headers['content-encoding'] || 'identity'}"`;
  headers.etag = etag;
  if (fresh(req.headers, etag, source.mtimeMs)) {
    res.writeHead(304, headers);
    return res.end();
  }
  headers['content-length'] = String(size);
  if (req.method === 'HEAD') {
    res.writeHead(200, headers);
    return res.end();
  }
  const handle = await open(chosen);
  try {
    res.writeHead(200, headers);
    await pipeline(handle.createReadStream(), res);
  } finally {
    await handle.close();
  }
}
