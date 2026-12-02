import { saveDaemonConfig } from './action-results.js';

const PROXY_TYPES = ['NONE', 'SOCKS4', 'SOCKS5', 'SOCKS5_AUTH', 'HTTP', 'HTTP_AUTH', 'I2P'];
const sectionFields = {
  paths: ['downloadLocation', 'completedPath', 'moveCompleted'],
  network: ['networkPort', 'randomPort'],
  proxy: ['proxyEnabled', 'proxyHost', 'proxyPort', 'proxyType', 'proxyUsername', 'proxyPassword', 'hasProxyPassword', 'clearProxyPassword'],
  cache: ['cacheSize', 'cacheExpiry'],
};
const daemonKeys = {
  downloadLocation: 'download_location', completedPath: 'move_completed_path', moveCompleted: 'move_completed',
  networkPort: 'listen_ports', randomPort: 'random_port', cacheSize: 'cache_size', cacheExpiry: 'cache_expiry',
};
export const preferenceKeys = [...Object.values(daemonKeys), 'proxy'];
const labels = {
  downloadLocation: 'the download location', completedPath: 'the completed download location', moveCompleted: 'automatic moves',
  networkPort: 'the listen port', randomPort: 'random port selection', cacheSize: 'the cache size', cacheExpiry: 'the cache expiry',
};

export function changedPreferenceSections(baseline, form) {
  if (!baseline) return [];
  return Object.keys(sectionFields).filter(section =>
    sectionFields[section].some(field => baseline[field] !== form[field]));
}

export const sectionForField = field =>
  Object.keys(sectionFields).find(section => sectionFields[section].includes(field));
export const preferenceSectionValues = (section, form) =>
  Object.fromEntries(sectionFields[section].map(field => [field, form[field]]));
const invalidField = (field, message) => Object.assign(new Error(message), { field });

export function proxyFormValues(proxy = {}) {
  const type = Number(proxy?.type) || 0;
  return {
    proxyEnabled: type !== 0,
    proxyHost: proxy?.hostname || '',
    proxyPort: String(proxy?.port ?? 8080),
    proxyType: PROXY_TYPES[type] && type ? PROXY_TYPES[type] : 'HTTP',
    proxyUsername: proxy?.username || '',
    proxyPassword: '',
    hasProxyPassword: Boolean(proxy?.password),
    clearProxyPassword: false,
  };
}

export function proxyConfig(previous, edits) {
  if (!previous || typeof previous !== 'object' || Array.isArray(previous))
    throw new Error('Wait for Deluge proxy settings to load before saving.');
  // Deluge replaces this whole dictionary. Start from its current value so a
  // hostname edit preserves credentials and routing flags changed elsewhere.
  const next = { ...previous };
  if ('proxyHost' in edits) next.hostname = edits.proxyHost.trim();
  if ('proxyPort' in edits) {
    next.port = Number(edits.proxyPort);
    if (!Number.isInteger(next.port) || next.port < 1 || next.port > 65535)
      throw invalidField('proxyPort', 'Enter a proxy port from 1 to 65535.');
  }
  if (edits.proxyEnabled === false) next.type = 0;
  else if (edits.proxyEnabled || ('proxyType' in edits && previous.type)) {
    next.type = PROXY_TYPES.indexOf(edits.proxyType ?? proxyFormValues(previous).proxyType);
    if (next.type < 1) throw invalidField('proxyType', 'Choose a supported proxy type.');
  }
  if (next.type === 3 || next.type === 5) {
    if ('proxyUsername' in edits) next.username = edits.proxyUsername;
    if (edits.clearProxyPassword) next.password = '';
    else if (edits.proxyPassword) next.password = edits.proxyPassword;
  }
  if (next.type && !next.hostname?.trim()) throw invalidField('proxyHost', 'Enter a proxy host.');
  if (next.type && (!Number.isInteger(next.port) || next.port < 1 || next.port > 65535))
    throw invalidField('proxyPort', 'Enter a proxy port from 1 to 65535.');
  return next;
}

export function preferenceFormValues(config) {
  if (!config || typeof config !== 'object' || Array.isArray(config))
    throw new Error('Deluge did not return its settings.');
  const [first = 6881, last = first] = Array.isArray(config.listen_ports) ? config.listen_ports : [];
  return {
    downloadLocation: config.download_location || '',
    completedPath: config.move_completed_path || '',
    moveCompleted: Boolean(config.move_completed),
    networkPort: first === last ? String(first) : `${first}-${last}`,
    randomPort: Boolean(config.random_port),
    ...proxyFormValues(config.proxy),
    cacheSize: String(config.cache_size ?? 512),
    cacheExpiry: String(config.cache_expiry ?? 60),
  };
}

function listenPorts(input) {
  const match = /^(\d{1,5})(?:\s*[-–]\s*(\d{1,5}))?$/.exec(input.trim());
  const first = Number(match?.[1]);
  const last = Number(match?.[2] ?? first);
  if (!match || first < 1 || first > last || last > 65535)
    throw invalidField('networkPort', 'Enter a port from 1 to 65535, or a range such as 6881-6891.');
  return [first, last];
}

// Only fields changed since the dialog loaded represent the user's intent.
// Re-read compound values immediately before writing, and use the readback to
// refresh this section without disturbing drafts in the other sections.
export async function savePreferenceSection(rpc, section, baseline, form) {
  const fields = sectionFields[section];
  const edits = Object.fromEntries(fields.filter(key => form[key] !== baseline[key]).map(key => [key, form[key]]));
  const keys = section === 'proxy' ? ['proxy'] : fields.map(field => daemonKeys[field]);
  const config = await rpc('core.get_config_values', [keys]);
  const current = preferenceFormValues(config);
  const draft = { ...current, ...edits };
  const changes = {};
  if (section === 'paths') {
    if (!draft.downloadLocation.trim()) throw invalidField('downloadLocation', 'Enter a download folder on the Deluge server.');
    if (draft.moveCompleted && !draft.completedPath.trim())
      throw invalidField('completedPath', 'Enter a completed download folder on the Deluge server.');
    if ('downloadLocation' in edits) changes.download_location = draft.downloadLocation.trim();
    if ('completedPath' in edits) changes.move_completed_path = draft.completedPath.trim();
    if ('moveCompleted' in edits) changes.move_completed = draft.moveCompleted;
  } else if (section === 'network') {
    if ('networkPort' in edits) changes.listen_ports = listenPorts(draft.networkPort);
    if ('randomPort' in edits) changes.random_port = draft.randomPort;
  } else if (section === 'proxy' && Object.keys(edits).length) {
    if (form.proxyEnabled && form.proxyType.endsWith('_AUTH') &&
        ('proxyUsername' in edits || edits.proxyPassword || edits.clearProxyPassword)) {
      const identity = ['proxyEnabled', 'proxyType', 'proxyHost', 'proxyPort', 'proxyUsername'];
      if (identity.some(key => !(key in edits) && baseline[key] !== current[key]))
        throw Object.assign(new Error('The proxy connection changed in Deluge. Reload its settings before changing credentials.'), { code: 'proxy-changed' });
    }
    if (edits.proxyEnabled === true) edits.proxyType = draft.proxyType;
    changes.proxy = proxyConfig(config.proxy, edits);
  } else if (section === 'cache') {
    for (const [field, key] of [['cacheSize', 'cache_size'], ['cacheExpiry', 'cache_expiry']]) {
      if (!(field in edits)) continue;
      const number = Number(edits[field]);
      if (!edits[field].trim() || !Number.isSafeInteger(number) || number < -1)
        throw invalidField(field, 'Enter whole numbers of -1 or greater for the disk cache.');
      changes[key] = number;
    }
  }
  if (!Object.keys(changes).length) return preferenceSectionValues(section, current);
  try {
    const saved = await saveDaemonConfig(rpc, changes, keys);
    return preferenceSectionValues(section, preferenceFormValues(saved));
  } catch (error) {
    // Deluge silently skips read-only keys, even when it saves their siblings.
    // Refresh the accepted fields so a retry cannot overwrite a newer client edit.
    if (section !== 'proxy' && error.readback && typeof error.readback === 'object' &&
        !Array.isArray(error.readback) && error.missing) {
      const values = preferenceFormValues(error.readback);
      const reported = Object.fromEntries(fields.filter(field => error.readback[daemonKeys[field]] != null)
        .map(field => [field, values[field]]));
      const remaining = Object.fromEntries(Object.entries(edits).filter(([field]) => error.missing.includes(daemonKeys[field])));
      const fieldsToRetry = Object.keys(remaining);
      Object.assign(error, { reported, remaining, field: fieldsToRetry[0] });
      error.message = `Deluge did not confirm ${fieldsToRetry.map(field => labels[field]).join(', ')}. Check the server’s read-only settings.`;
      if (fieldsToRetry.length < Object.keys(edits).length) error.message += ' Other changes in this section were saved.';
    }
    throw error;
  }
}
