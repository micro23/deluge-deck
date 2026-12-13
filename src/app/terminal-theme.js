// Terminal's compact console geometry and persisted layout belong to this theme.
// Shared table settings and the other palettes never read or write these keys.
export const terminalColumnWidths = {
  uploaded: 100,
  name: 300, state: 78, progress: 120, size: 62, ratio: 48,
  download: 68, upload: 68, eta: 36, seeds: 58, peers: 58,
  added: 100, seedingTime: 104, tracker: 128, queue: 50,
  downloadLimit: 82, uploadLimit: 82, ratioLimit: 72, finished: 100,
};
export const terminalColumnLabels = { name: 'Name', download: 'DL', upload: 'UL' };
export const tableStorageKey = (theme, setting) =>
  ['terminal', 'darkhand'].includes(theme) ? `deck-${theme}-column-${setting}` : `deck-column-${setting}`;
