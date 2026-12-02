import {
  authenticateAndConnectHosted,
  connectHostedDaemon,
  daemonUnavailable,
  endWebSession,
  serializeRpcRequest,
  readRpcResponse,
  MAX_TORRENT_FILE_BYTES,
  UI_KEYS,
} from '../../server/hosted-contracts.mjs';

// Bootstrap and the compiled app are injected as separate Deluge Web scripts.
// Keep this dynamic so an early app evaluation adopts hosted mode once
// bootstrap has installed its globals rather than becoming permanently
// standalone.
export const pluginMode = () => Boolean(window.__DELUGE_DECK_PLUGIN__);
export const hostedUrl = (resource) =>
  new URL(resource, new URL('.', document.baseURI)).toString();
const daemonPreferenceKey = () => `deck-daemon:${hostedUrl('json')}`;
const preferredDaemon = () => {
  try { return window.sessionStorage.getItem(daemonPreferenceKey()); }
  catch { return null; }
};
export function rememberHostedDaemon(id) {
  if (!pluginMode()) return;
  try {
    if (id) window.sessionStorage.setItem(daemonPreferenceKey(), id);
    else window.sessionStorage.removeItem(daemonPreferenceKey());
  } catch { /* The current connection remains usable when tab storage is blocked. */ }
}
export const endpoint = (resource) => (pluginMode() ? hostedUrl(resource) : resource);
export const assetUrl = (resource) => {
  if (!resource || typeof resource !== 'string') return resource;
  if (resource.startsWith('data:') || resource.startsWith('http://') || resource.startsWith('https://')) return resource;
  if (pluginMode()) {
    const filename = resource.split('/').pop();
    return hostedUrl(`deluge-deck-resources/assets/${filename}`);
  }
  return resource;
};
const request = (url, { signal, ...options } = {}) => {
  const deadline = AbortSignal.timeout(60000);
  return fetch(url, { ...options, signal: signal ? AbortSignal.any([signal, deadline]) : deadline });
};

export async function rpc(method, params = [], { signal } = {}) {
  const response = await request(endpoint(pluginMode() ? 'json' : '/api/rpc'), {
    method: 'POST',
    credentials: 'same-origin',
    signal,
    headers: { 'content-type': 'application/json' },
    body: serializeRpcRequest({ method, params, id: Date.now() }),
  });
  return readRpcResponse(response);
}

function* uploadGroups(files) {
  let group = [];
  let bytes = 0;
  for (const file of files) {
    if (file.size > MAX_TORRENT_FILE_BYTES) throw new Error('This torrent metadata file is too large.');
    if (group.length && (group.length >= 32 || bytes + file.size > MAX_TORRENT_FILE_BYTES)) {
      yield group;
      group = [];
      bytes = 0;
    }
    group.push(file);
    bytes += file.size;
  }
  if (group.length) yield group;
}

export const api = {
  session: async () => {
    if (!pluginMode()) {
      const response = await request('/api/session');
      const result = await response.json().catch(() => null);
      if (!response.ok || typeof result?.authenticated !== 'boolean')
        throw new Error('The companion could not check your Deluge session.');
      return result;
    }
    const session = { mode: 'plugin', authenticated: false, connected: false, delugeUrl: window.location.origin };
    try {
      const authenticated = await rpc('auth.check_session');
      if (typeof authenticated !== 'boolean') throw new Error('Deluge Web returned an invalid session check.');
      if (!authenticated) return session;
      const connected = await connectHostedDaemon(rpc, preferredDaemon()).catch(daemonUnavailable);
      return { ...session, authenticated: true, connected };
    } catch (error) {
      if (error.sessionExpired) return session;
      throw error;
    }
  },
  torrents: async ({ signal } = {}) => {
    const data = await (pluginMode()
      ? rpc('web.update_ui', [UI_KEYS, {}], { signal }).then((result) => ({
          ...result,
          fetchedAt: Date.now(),
        }))
      : request('/api/torrents', { signal }).then(async (response) => {
          const payload = await response.json().catch(() => null);
          if (!response.ok) {
            const error = new Error(payload?.error?.message || payload?.error || `Unable to reach Deluge (HTTP ${response.status}).`);
            error.status = response.status;
            error.sessionExpired = payload?.sessionExpired === true;
            throw error;
          }
          return payload;
        }));
    if (data?.connected === false) throw Object.assign(
      new Error('Deluge daemon is disconnected. Open the connection manager to reconnect.'), { daemonOffline: true });
    if (!data || typeof data.torrents !== 'object' || !data.torrents || Array.isArray(data.torrents))
      throw new Error('Deluge returned an invalid torrent feed.');
    return data;
  },
  connect: async (url, password) => {
    if (pluginMode()) {
      const connected = await authenticateAndConnectHosted(rpc, password, preferredDaemon());
      return { mode: 'plugin', authenticated: true, connected, delugeUrl: window.location.origin };
    }
    const response = await request('/api/session/connect', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ url, password }),
    });
    const result = await response.json();
    if (!response.ok || !result.authenticated)
      throw new Error(result.error || 'Unable to connect to Deluge.');
    return result;
  },
  disconnect: async () => {
    if (pluginMode()) {
      await endWebSession(rpc);
      rememberHostedDaemon(null);
      return;
    }
    const response = await request('/api/session/disconnect', { method: 'POST' });
    const result = await response.json().catch(() => null);
    if (!response.ok || result?.ok !== true)
      throw new Error(result?.error || 'The companion did not confirm sign-out.');
  },
  upload: async (files, onProgress, { signal } = {}) => {
    const paths = [];
    for (const group of uploadGroups(files)) {
      signal?.throwIfAborted();
      onProgress?.(paths.length + 1, paths.length + group.length);
      const form = new FormData();
      group.forEach(file => form.append('file', file));
      const response = await request(endpoint(pluginMode() ? 'upload' : '/api/upload'), {
        method: 'POST', credentials: 'same-origin', body: form, signal,
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok || !result.success || !Array.isArray(result.files) || result.files.length !== group.length ||
          result.files.some(path => typeof path !== 'string' || !path.trim()))
        throw new Error(result.error?.message || result.error || 'Deluge did not accept those torrent files.');
      paths.push(...result.files);
    }
    return paths;
  },
};
