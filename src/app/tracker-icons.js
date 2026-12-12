export const trackerIconPreference = 'deck-fetch-tracker-icons';

// Deluge normally returns a bare hostname, but some clients supply an
// announce URL. Never use its path, credentials, query or non-web port.
export function trackerBadge(value) {
  let host = '';
  try {
    const authority = String(value || '').trim().replace(/^(?:udp|https?):\/\//i, '').split(/[/?#]/, 1)[0];
    if (authority && !/[@\\%\s]/.test(authority))
      host = new URL(`https://${authority}`).hostname.replace(/\.$/, '');
  } catch { /* An unparseable name still gets a local placeholder. */ }
  const label = host.replace(/^(?:(?:www|tracker\d*|announce|open|udp)\.)+/i, '').split('.')[0];
  const letters = label.replace(/^xn--/, '').replace(/[^a-z0-9]/gi, '').slice(0, 2).toUpperCase() || '?';
  let hash = 0;
  for (const character of host) hash = (hash * 31 + character.charCodeAt(0)) >>> 0;
  // Keep single-label names, local services and IP literals local even
  // when the user has opted in to direct requests.
  const publicName = host.length <= 253 && /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]+$/.test(host)
    && !/\.(?:local|lan|home|localhost|internal|onion|i2p|arpa|invalid|test)$/.test(host);
  return { host, letters, hue: hash % 360, icon: publicName ? `https://${host}/favicon.ico` : null };
}

// Share one request among simultaneous rows, including failures. Drop
// references and cancel outstanding requests when the last row goes away.
const icons = new Map();
async function fetchIcon(url, signal) {
  const response = await fetch(url, {
    mode: 'cors', credentials: 'omit', referrerPolicy: 'no-referrer', redirect: 'error', signal,
  });
  const limit = 256 * 1024;
  const type = response.headers.get('content-type')?.split(';')[0].trim().toLowerCase();
  if (!response.ok || !response.body || !type?.startsWith('image/') ||
      Number(response.headers.get('content-length')) > limit) {
    await response.body?.cancel();
    return null;
  }
  // Content-Length may be absent, compressed, or inaccurate. Bound the
  // decoded bytes as we read rather than buffering an arbitrary response.
  const reader = response.body.getReader();
  const chunks = [];
  let bytes = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    bytes += value.byteLength;
    if (bytes > limit) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
  return bytes && !signal.aborted ? URL.createObjectURL(new Blob(chunks, { type })) : null;
}

export function subscribeTrackerIcon(url, show) {
  let entry = icons.get(url);
  if (!entry) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    entry = { controller, users: 0, result: fetchIcon(url, controller.signal).catch(() => null)
      .finally(() => clearTimeout(timer)) };
    icons.set(url, entry);
  }
  entry.users++;
  let subscribed = true;
  entry.result.then(src => { if (subscribed && src) show(src); });
  return () => {
    subscribed = false;
    if (--entry.users) return;
    icons.delete(url);
    entry.controller.abort();
    entry.result.then(src => { if (src) URL.revokeObjectURL(src); });
  };
}
