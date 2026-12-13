export function savedColumnOrder(saved, defaults) {
  if (!Array.isArray(saved)) return defaults;
  // The name opens the transfer and cannot be moved in the column editor.
  return [...new Set(['name', ...saved.filter(key => defaults.includes(key)), ...defaults])];
}

export function savedColumnVisibility(saved, defaults) {
  const result = { ...defaults };
  if (!saved || typeof saved !== 'object' || Array.isArray(saved)) return result;
  for (const key of Object.keys(defaults)) {
    const value = saved[key];
    if (value === true || value === 'true' || value === 1) result[key] = true;
    if (value === false || value === 'false' || value === 0) result[key] = false;
  }
  return result;
}

export function savedColumnWidths(saved, columns) {
  const result = {};
  if (!saved || typeof saved !== 'object' || Array.isArray(saved)) return result;
  for (const key of columns) {
    const value = saved[key];
    if (typeof value !== 'number' && typeof value !== 'string') continue;
    const width = Number(value);
    if (width >= 1 && Number.isSafeInteger(Math.round(width))) result[key] = width;
  }
  return result;
}

// Shared dividers describe a particular arrangement of visible fields. Bound
// the history so trying many column orders cannot fill browser storage.
const profileLimit = 24;

export function savedBandedWidths(saved, columns) {
  const profiles = {};
  if (!saved || typeof saved !== 'object' || Array.isArray(saved)) return profiles;
  for (const [key, value] of Object.entries(saved).slice(-profileLimit)) {
    const [bands, ...fields] = key.split('|');
    if (!/^[1-9]\d*$/.test(bands) || +bands < 2 || +bands >= fields.length ||
        fields[0] !== 'name' || fields.length > columns.length ||
        new Set(fields).size !== fields.length || fields.some(field => !columns.includes(field))) continue;
    const widths = savedColumnWidths(value, fields);
    if (Object.keys(widths).length) profiles[key] = widths;
  }
  return profiles;
}

export function updateBandedWidths(profiles, key, widths) {
  const next = { ...profiles };
  delete next[key];
  if (Object.keys(widths).length) next[key] = widths;
  return Object.fromEntries(Object.entries(next).slice(-profileLimit));
}
