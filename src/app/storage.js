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
      return true;
    } catch {
      unsaved.add(key);
      return false;
    }
  },
  removeItem(key) {
    // Deletion still works when a larger replacement would exceed quota.
    // A failed deletion must not resurrect a cached opt-in in this tab.
    fallback.delete(key);
    try {
      globalThis.localStorage.removeItem(key);
      unsaved.delete(key);
      return true;
    } catch {
      fallback.set(key, null);
      unsaved.add(key);
      return false;
    }
  },
};
