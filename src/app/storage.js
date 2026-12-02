// Storage can be unavailable in privacy mode or full. Preferences must not
// prevent login or crash the dashboard; keep a session-only fallback.
const fallback = new Map();
const unsaved = new Set();
export const storage = {
  getItem(key) {
    if (unsaved.has(key)) return fallback.get(key);
    try {
      const value = globalThis.localStorage.getItem(key);
      if (value === null) fallback.delete(key);
      else fallback.set(key, value);
      return value;
    }
    catch { return fallback.get(key) ?? null; }
  },
  setItem(key, value) {
    fallback.set(key, String(value));
    try {
      globalThis.localStorage.setItem(key, String(value));
      unsaved.delete(key);
    } catch { unsaved.add(key); }
  },
};
