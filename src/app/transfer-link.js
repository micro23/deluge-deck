// Magnet URIs may carry both a v1 and a v2 topic. Trackers and display names
// are optional, so only the exact topic is needed to open a review.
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
  if (link.protocol !== 'magnet:') return null;
  const topic = link.searchParams.getAll('xt').find(value =>
    /^urn:btih:(?:[0-9a-f]{40}|[a-z2-7]{32})$/i.test(value) ||
    /^urn:btmh:1220[0-9a-f]{64}$/i.test(value));
  if (!topic) return null;
  return { kind: 'magnet', text, hash: topic.split(':').at(-1), name: link.searchParams.get('dn') };
}
