import { readTorrentBytes } from './torrent-reader.js';

export function reviewTorrentFiles(items, queuedNames = []) {
  const names = new Set(queuedNames);
  const nextNumber = new Map();
  const files = [];
  let unsupported = 0;
  for (const source of items) {
    if (!source.name?.toLowerCase().endsWith('.torrent')) { unsupported++; continue; }
    let name = source.name;
    let number = nextNumber.get(name) || 2;
    while (names.has(name)) name = `${source.name} (${number++})`;
    nextNumber.set(source.name, number);
    names.add(name);
    files.push({ name, source });
  }
  return { files, notice: unsupported ? `Skipped ${unsupported} ${unsupported === 1 ? 'file' : 'files'} without the .torrent extension.` : '' };
}

const chunk = 64 * 1024;
const prefixHashes = new WeakMap();
const fullHashes = new WeakMap();

// These fingerprints only rule out mismatches. Byte equality below remains
// authoritative, including in browsers on HTTP LAN hosts without Web Crypto.
async function fingerprint(file, length, cache, signal) {
  if (cache.has(file)) return cache.get(file);
  // FNV-1a is incremental. Continue from the prefix on a possible match.
  const prefix = cache === fullHashes ? prefixHashes.get(file) : undefined;
  let hash = prefix ?? 2166136261;
  for (let offset = prefix === undefined ? 0 : chunk; offset < length; offset += chunk) {
    signal.throwIfAborted();
    const bytes = new Uint8Array(await readTorrentBytes(file.slice(offset, Math.min(offset + chunk, length)), signal));
    signal.throwIfAborted();
    for (const byte of bytes) hash = Math.imul(hash ^ byte, 16777619);
  }
  cache.set(file, hash);
  return hash;
}

export async function sameTorrentFile(left, right, signal) {
  signal.throwIfAborted();
  if (left.name !== right.name || left.size !== right.size) return false;
  if (left === right) return true;
  const matches = async (length, cache) => {
    const [a, b] = await Promise.all([left, right].map(file => fingerprint(file, length, cache, signal)));
    return a === b;
  };
  if (!await matches(Math.min(chunk, left.size), prefixHashes)) return false;
  if (left.size > chunk && !await matches(left.size, fullHashes)) return false;
  for (let offset = 0; offset < left.size; offset += chunk) {
    signal.throwIfAborted();
    const [a, b] = await Promise.all([left, right].map(file => readTorrentBytes(file.slice(offset, offset + chunk), signal)));
    signal.throwIfAborted();
    const bytes = new Uint8Array(b);
    if (!new Uint8Array(a).every((value, index) => value === bytes[index])) return false;
  }
  return true;
}
