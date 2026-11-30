import {
  authenticateAndConnectHosted,
  connectHostedDaemon,
  endWebSession,
  serializeRpcRequest,
  readRpcResponse,
  UI_KEYS,
} from '../../server/hosted-contracts.mjs';

// Bootstrap and the compiled app are injected as separate Deluge Web scripts.
// Keep this dynamic so an early app evaluation adopts hosted mode once
// bootstrap has installed its globals rather than becoming permanently
// standalone.
export const pluginMode = () => Boolean(window.__DELUGE_DECK_PLUGIN__);
export const hostedUrl = (resource) =>
  new URL(resource, new URL('.', document.baseURI)).toString();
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

export const api = {
  session: async () => {
    if (!pluginMode())
      return request('/api/session').then((response) => {
        if (!response.ok) throw new Error('Unable to check your Deluge session.');
        return response.json();
      });
    const authenticated = await rpc('auth.check_session').catch(() => false);
    // Restoring a valid Web session must also restore its daemon connection.
    // A disconnected daemon does not invalidate the Web authentication cookie.
    const connected = authenticated
      ? await connectHostedDaemon(rpc).catch(() => false)
      : false;
    return {
      mode: 'plugin',
      authenticated,
      connected,
      delugeUrl: window.location.origin,
    };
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
            const error = new Error(payload?.error?.message || payload?.error || (response.status === 401 ? 'Session expired' : 'Unable to reach Deluge.'));
            error.status = response.status;
            throw error;
          }
          return payload;
        }));
    if (!data || typeof data.torrents !== 'object' || !data.torrents || Array.isArray(data.torrents))
      throw new Error(data?.connected === false ? 'Deluge daemon is disconnected. Open the connection manager to reconnect.' : 'Deluge returned an invalid torrent feed.');
    return data;
  },
  connect: async (url, password) => {
    if (pluginMode()) {
      const connected = await authenticateAndConnectHosted(rpc, password);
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
    if (pluginMode()) return endWebSession(rpc);
    const response = await request('/api/session/disconnect', { method: 'POST' });
    const result = await response.json().catch(() => null);
    if (!response.ok || result?.ok !== true)
      throw new Error(result?.error || 'The companion did not confirm sign-out.');
  },
  upload: async (files) => {
    const form = new FormData();
    files.forEach((file) => form.append('file', file));
    const response = await request(
      endpoint(pluginMode() ? 'upload' : '/api/upload'),
      { method: 'POST', credentials: 'same-origin', body: form },
    );
    const result = await response.json().catch(() => ({}));
    if (!response.ok || !result.success || !Array.isArray(result.files) ||
        result.files.length !== files.length ||
        result.files.some(file => typeof file !== 'string' || !file.trim()))
      throw new Error(
        result.error || 'Deluge did not accept those torrent files.',
      );
    return result.files;
  },
};
