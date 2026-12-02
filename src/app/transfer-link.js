function hexInfoHash(hash) {
  if (hash.length === 40) return hash.toLowerCase();
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  let bits = 0;
  let count = 0;
  let hex = '';
  for (const letter of hash.toUpperCase()) {
    bits = (bits << 5) | alphabet.indexOf(letter);
    count += 5;
    if (count >= 8) {
      count -= 8;
      hex += ((bits >> count) & 255).toString(16).padStart(2, '0');
    }
  }
  return hex;
}

export function readTransferLink(value) {
  const text = value.trim();
  if (!text || /\s/.test(text)) return null;
  let link;
  try {
    link = new URL(text);
  } catch {
    return null;
  }
  if (/^https?:\/\//i.test(text) && link.hostname)
    return { kind: 'url', text };
  if (!/^magnet:\?/i.test(text)) return null;
  const v1 = new Set();
  const v2 = new Set();
  const extra = new URLSearchParams();
  for (const [key, value] of link.searchParams) {
    if (key.toLowerCase() === 'xt') {
      const btih = /^urn:btih:([0-9a-f]{40}|[a-z2-7]{32})$/i.exec(value);
      const btmh = /^urn:btmh:(1220[0-9a-f]{64})$/i.exec(value);
      if (btih) v1.add(hexInfoHash(btih[1]));
      else if (btmh) v2.add(btmh[1].toLowerCase());
      else extra.append(key, value);
    } else extra.append(/^(dn|tr)$/i.test(key) ? key.toLowerCase() : key, value);
  }
  if (!v1.size && !v2.size) return null;
  const [hash] = v1.size ? v1 : v2;
  const result = { kind: 'magnet', text, hash, name: extra.get('dn') };
  if (v1.size > 1 || v2.size > 1)
    return { ...result, problem: 'This link identifies multiple torrents. Paste a magnet link for one torrent.' };
  if (!v1.size)
    return { ...result, problem: 'Deluge 2.1 and 2.2 need a v1 info-hash in magnet links. Use the .torrent file for this v2 transfer.' };
  // Both supported Deluge versions look for a literal, lowercase xt=urn:btih:
  // before decoding the other fields. URLSearchParams would escape its colons.
  const params = [`xt=urn:btih:${hash}`, ...Array.from(v2, hash => `xt=urn:btmh:${hash}`)];
  const suffix = extra.toString();
  if (suffix) params.push(suffix);
  return { ...result, daemonUri: `magnet:?${params.join('&')}` };
}

export function readDroppedTransferLink(data) {
  const text = data.getData('text/uri-list') || data.getData('text/plain');
  const links = text.split(/[\r\n]+/).map(line => line.trim()).filter(line => line && !line.startsWith('#'));
  return links.length === 1 ? readTransferLink(links[0]) : null;
}
