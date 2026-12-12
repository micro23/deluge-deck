// Deluge can acknowledge a request without applying read-only settings, and
// remove_torrents reports per-torrent failures in its result, not RPC errors.
export function torrentOptionConfig(status) {
  return {
    auto_managed: status.is_auto_managed !== false,
    sequential_download: Boolean(status.sequential_download),
    prioritize_first_last_pieces: Boolean(status.prioritize_first_last),
  };
}

const writableOptions = {
  auto_managed: ['is_auto_managed', 'Auto-managed queue'],
  sequential_download: ['sequential_download', 'Sequential download'],
  prioritize_first_last_pieces: ['prioritize_first_last', 'Prioritize first and last pieces'],
};

export async function saveTorrentOptions(rpc, hash, changes) {
  const result = await rpc('core.set_torrent_options', [[hash], changes]);
  if (result === false) throw new Error('Deluge declined the transfer options.');
  const keys = Object.keys(changes);
  const saved = await rpc('core.get_torrent_status', [hash, keys.map(key => writableOptions[key][0])]);
  const reported = {};
  const remaining = {};
  const missing = [];
  for (const key of keys) {
    const [statusKey, label] = writableOptions[key];
    const value = saved?.[statusKey];
    if (typeof value === 'boolean') reported[key] = value;
    if (value !== changes[key]) {
      remaining[key] = changes[key];
      missing.push(label);
    }
  }
  return { reported, remaining, error: missing.length ? `Deluge did not confirm ${missing.join(', ')}. The unsaved changes are ready to retry.` : '' };
}

export function sameStoragePath(requested, reported) {
  if (!requested || !reported || typeof reported !== 'string') return false;
  const windowsPath = /^(?:[A-Za-z]:[\\/]|\\\\)/;
  const windows = windowsPath.test(requested) || windowsPath.test(reported);
  const normalize = value => {
    const path = windows ? value.replaceAll('\\', '/').replace(/^[A-Z]:/, drive => drive.toLowerCase()) : value;
    // Deluge normalizes the path before reporting a completed move. Keep
    // roots distinct and leave '..' intact, since it can cross a symlink.
    const drive = windows && path.match(/^[a-z]:\//i)?.[0];
    const root = drive || path.match(/^\/\/(?!\/)|^\//)?.[0] || '';
    const parts = path.slice(root.length).split('/').filter(part => part && part !== '.');
    return root + parts.join('/');
  };
  return normalize(requested) === normalize(reported);
}

export async function saveDaemonConfig(rpc, changes, readKeys = Object.keys(changes)) {
  await rpc('core.set_config', [changes]);
  const saved = await rpc('core.get_config_values', [readKeys]);
  const matches = (expected, actual) => expected && typeof expected === 'object'
    ? actual && (!Array.isArray(expected) || Array.isArray(actual) && actual.length === expected.length)
      && Object.keys(expected).every(key => matches(expected[key], actual[key]))
    : expected === actual;
  const missing = Object.keys(changes).filter(key => !matches(changes[key], saved?.[key]));
  if (missing.length) throw Object.assign(new Error(`Deluge did not apply: ${missing.join(', ')}. Check the server's read-only settings.`), { readback: saved, missing });
  return saved;
}

export function assertRemovalResult(result, requested = []) {
  if (Array.isArray(result) && result.length) {
    const ids = new Set(requested);
    const knownFailures = result.every(item => Array.isArray(item) && ids.has(item[0]));
    const failed = new Set(result.map(item => Array.isArray(item) ? item[0] : null));
    const remaining = knownFailures ? requested.filter(id => failed.has(id)) : requested;
    const removed = requested.length - remaining.length;
    const messages = result.map(item => Array.isArray(item) ? item[1] : String(item));
    const summary = removed ? `${removed} of ${requested.length} torrents removed. ` : '';
    throw Object.assign(new Error(summary + messages.join('; ')), { remaining });
  }
  if (result === false) throw new Error('Deluge could not remove the selected torrents.');
}

export function assertTorrentAdded(result) {
  if (typeof result !== 'string' || !result.trim())
    throw new Error('Deluge did not add this torrent. It may already be in the session, or its metadata could not be read.');
}

// web.add_torrents returns one [success, torrent ID or error] pair per upload.
export function torrentBatchResult(result, names) {
  const added = [];
  const failed = [];
  const unconfirmed = [];
  // A short reply does not identify which upload was omitted. Only trust
  // positional acknowledgements when the entire batch is accounted for.
  const valid = Array.isArray(result) && result.length === names.length;
  names.forEach((name, index) => {
    const item = valid ? result[index] : null;
    if (Array.isArray(item) && item[0] === true && typeof item[1] === 'string' && item[1].trim()) {
      added.push(name);
    } else if (Array.isArray(item) && item[0] === false) {
      const detail = typeof item[1] === 'string' ? item[1].trim() : '';
      failed.push({ name, reason: detail || 'Deluge rejected this torrent.' });
    } else {
      unconfirmed.push(name);
      failed.push({ name, reason: 'Deluge did not confirm this add.' });
    }
  });
  return { added, failed, unconfirmed };
}
