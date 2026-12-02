// Bound every read: an unterminated collection must never loop on EOF.
export async function decodeTorrentMetadata(buffer, getLibtorrentVersion) {
  const bytes = new Uint8Array(buffer);
  const text = new TextDecoder();
  // Bencoded dictionary keys can be binary hashes. A single-byte decoder
  // preserves their identity, while our metadata field names are all ASCII.
  const keys = new TextDecoder('latin1');
  const filenames = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
  let offset = 0;
  let unorderedInfo = false;
  const invalid = () => { throw new Error('This torrent contains invalid or truncated metadata.'); };
  // Length prefixes are present on every key, filename, and byte string.
  // Read their ASCII digits in place without making a string for each field.
  const decimal = terminator => {
    const start = offset;
    let value = 0;
    while (offset < bytes.length && bytes[offset] !== terminator) {
      const digit = bytes[offset] - 48;
      if (digit < 0 || digit > 9 || (offset > start && bytes[start] === 48)) return invalid();
      value = value * 10 + digit;
      if (!Number.isSafeInteger(value)) return invalid();
      offset++;
    }
    if (offset === start || offset >= bytes.length) return invalid();
    offset++;
    return value;
  };
  const follows = (previous, next) => {
    const common = Math.min(previous.length, next.length);
    for (let i = 0; i < common; i++) {
      if (next[i] !== previous[i]) return next[i] > previous[i];
    }
    return next.length > previous.length;
  };
  const read = (depth = 0, fileTree = false, inInfo = false) => {
    if (depth > 64 || offset >= bytes.length) return invalid();
    const marker = bytes[offset];
    if (marker === 105) {
      offset++;
      const negative = bytes[offset] === 45;
      if (negative) offset++;
      const value = decimal(101);
      if (negative && value === 0) return invalid();
      return negative ? -value : value;
    }
    if (marker === 108 || marker === 100) {
      offset += 1;
      const value = marker === 108 ? [] : fileTree ? new Map() : Object.create(null);
      let previousKey;
      while (bytes[offset] !== 101) {
        if (marker === 108) value.push(read(depth + 1, false, inInfo));
        else {
          // Dictionary keys are byte strings, never collections or numbers.
          if (bytes[offset] < 48 || bytes[offset] > 57) return invalid();
          const rawKey = read(depth + 1);
          if (inInfo && previousKey && !unorderedInfo && !follows(previousKey, rawKey)) unorderedInfo = true;
          previousKey = rawKey;
          if (fileTree) {
            // Maps retain wire order even for directory entries named "2" and "10".
            let name;
            try { name = filenames.decode(rawKey); } catch { return invalid(); }
            if (value.has(name)) return invalid();
            value.set(name, read(depth + 1, name !== '', inInfo));
          } else {
            const key = keys.decode(rawKey);
            if (Object.hasOwn(value, key)) return invalid();
            value[key] = read(depth + 1, depth === 1 && key === 'file tree', inInfo || (depth === 0 && key === 'info'));
          }
        }
      }
      offset += 1;
      return value;
    }
    if (marker < 48 || marker > 57) return invalid();
    const length = decimal(58);
    if (length > bytes.length - offset) return invalid();
    // Keep piece hashes as byte views. Only filenames need UTF-8 decoding.
    const value = bytes.subarray(offset, offset + length);
    offset += length;
    return value;
  };
  const metadata = read();
  if (offset !== bytes.length) return invalid();
  const info = metadata?.info;
  if (!info || typeof info !== 'object' || Object.getPrototypeOf(info) !== null)
    throw new Error('This torrent is missing its info metadata.');
  const size = (value) => {
    if (!Number.isSafeInteger(value) || value < 0) return invalid();
    return value;
  };
  // A BEP 47 symlink consumes a file index but has no payload bytes. Some
  // creators omit its length entirely; libtorrent treats it as zero.
  const fileSize = entry => entry?.attr instanceof Uint8Array && entry.attr.includes(0x6c) ? 0 : size(entry?.length);
  const rawName = info['name.utf-8'] || info.name;
  const rootName = rawName instanceof Uint8Array ? text.decode(rawName) : '';
  // v1 readers also mark legacy BitComet alignment by a marker anywhere in
  // its native path. Pure v2 files use their explicit alignment layout below.
  const legacyPadding = path => path.includes('_____padding_file_');
  if (Array.isArray(info.files)) {
    if (!info.files.length) return invalid();
    return info.files.map((entry, index) => {
      // BEP 47 padding consumes an index, but no disk space or display path.
      if (entry?.attr instanceof Uint8Array && entry.attr.includes(0x70))
        return { index, size: size(entry.length), padding: true };
      const parts = entry?.['path.utf-8'] || entry?.path;
      if (!Array.isArray(parts) || !parts.length || parts.some(part => !(part instanceof Uint8Array) || !part.length)) return invalid();
      const path = parts.map(part => text.decode(part)).join('/');
      if (legacyPadding(rootName) || legacyPadding(path)) return { index, size: size(entry.length), padding: true };
      return { index, path, size: fileSize(entry) };
    });
  }
  if (info['meta version'] === 2 && !(info.pieces instanceof Uint8Array && Object.hasOwn(info, 'length'))) {
    if (unorderedInfo) throw new Error('This BitTorrent v2 file has out-of-order metadata keys. Deluge cannot add it.');
    const pieceLength = info['piece length'];
    if (!Number.isSafeInteger(pieceLength) || pieceLength < 16384 || !Number.isInteger(Math.log2(pieceLength))) return invalid();
    const files = [];
    const walk = (tree, parent) => {
      if (!(tree instanceof Map) || !tree.size) return invalid();
      for (const [name, child] of tree) {
        if (!name || name === '.' || name === '..' || /[\\/\x00]/.test(name) || !(child instanceof Map)) return invalid();
        const path = parent ? parent + '/' + name : name;
        if (!child.has('')) { walk(child, path); continue; }
        const leaf = child.get('');
        if (child.size !== 1 || !leaf || Object.getPrototypeOf(leaf) !== null) return invalid();
        const attr = leaf.attr;
        if (attr instanceof Uint8Array && attr.includes(0x70)) return invalid();
        const length = fileSize(leaf);
        if (length && (!(leaf['pieces root'] instanceof Uint8Array) || leaf['pieces root'].length !== 32)) return invalid();
        files.push({ path, size: length });
      }
    };
    walk(info['file tree'], '');
    const version = await getLibtorrentVersion();
    const parts = /^(\d+)\.(\d+)\.(\d+)(?:\.|$)/.exec(String(version));
    if (!parts) throw new Error('Deluge could not identify its libtorrent version for v2 file selection.');
    const [, major, minor, patch] = parts.map(Number);
    if (major < 2) throw new Error('This BitTorrent v2 file needs libtorrent 2 or later on the Deluge daemon.');
    // libtorrent 2.0.0–2.0.3 inserted alignment before the next nonempty
    // file. Later versions align after each file, including the final one.
    const legacy = major === 2 && minor === 0 && patch < 4;
    const indexed = [];
    let padding = 0;
    const addPadding = () => indexed.push({ index: indexed.length, padding: true, size: padding });
    for (const file of files) {
      if (legacy && file.size && padding) addPadding();
      indexed.push({ ...file, index: indexed.length });
      if (!file.size) continue;
      padding = (pieceLength - file.size % pieceLength) % pieceLength;
      if (!legacy && padding) addPadding();
    }
    return indexed;
  }
  if (!rootName) return invalid();
  if (legacyPadding(rootName)) return [{ index: 0, size: size(info.length), padding: true }];
  return [{ index: 0, path: rootName, size: size(info.length) }];
}
