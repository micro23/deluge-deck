export function columnWidthFloors(minimums, space) {
  const minimumTotal = minimums.reduce((sum, width) => sum + width, 0);
  // Keep a resize budget even when the pane is exactly wide enough for the
  // comfortable floors. Scaling continuously also avoids a jump at that width.
  const floorScale = minimumTotal > 0 ? Math.min(1, space * .92 / minimumTotal) : 1;
  return minimums.map(width => width * floorScale);
}

export function fitColumnWidths(preferred, available, minimums = []) {
  const space = Math.max(0, available);
  const floors = columnWidthFloors(preferred.map((_, index) => minimums[index] || 0), space);
  return distributeWidths(preferred, space, floors);
}

function distributeWidths(preferred, space, floors) {
  const weights = preferred.map(width => Number.isFinite(width) && width > 0 ? width : 80);
  let remaining = space;
  let totalWeight = weights.reduce((sum, width) => sum + width, 0);
  const widths = Array(weights.length).fill(null);
  // Fix the tightest columns at their floors first. Healthy proportions are
  // preserved when they already fit, including when a user resizes a column.
  const order = weights.map((_, index) => index).sort((a, b) => floors[b] / weights[b] - floors[a] / weights[a]);
  for (const index of order) {
    if (remaining * weights[index] / totalWeight >= floors[index]) break;
    widths[index] = floors[index];
    remaining -= floors[index];
    totalWeight -= weights[index];
  }
  return widths.map((width, index) => width ?? remaining * weights[index] / totalWeight);
}

export function resizeColumnWidths(widths, floors, index, requested) {
  if (widths.length <= 1 || !Number.isFinite(requested) || !(index in widths)) return widths;
  const next = widths.slice();
  const delta = Math.max(floors[index], requested) - widths[index];
  // Borrow from the nearest neighbor first, keeping preceding dividers still
  // until every field on the right is at its minimum.
  const step = index === widths.length - 1 ? -1 : 1;
  if (delta <= 0) {
    next[index] += delta;
    next[index + step] -= delta;
    return next;
  }
  let needed = delta;
  for (const direction of [1, -1]) {
    for (let i = index + direction; i >= 0 && i < widths.length && needed > 0; i += direction) {
      const take = Math.min(needed, Math.max(0, widths[i] - floors[i]));
      next[i] -= take;
      next[index] += take;
      needed -= take;
    }
  }
  if (needed === 0) next[index] = requested;
  return next;
}

// Keep the user's reading order. On narrow panes the name spans the row and
// the remaining fields flow left to right in bands beneath matching headers.
// Fields sharing a divider resize together, including keyboard resizes.
const readableWidths = {
  name: 214, state: 98, size: 70, progress: 84, download: 82, upload: 82,
  eta: 44, ratio: 60, seeds: 56, peers: 56, added: 86, seedingTime: 68,
  uploaded: 74, tracker: 110, queue: 42,
  downloadLimit: 82, uploadLimit: 82, ratioLimit: 70, finished: 86,
};

export function transferBands(columns, space) {
  const count = columns.length - 1;
  const single = columns.reduce((sum, key) => sum + readableWidths[key], 0);
  const stacked = count > 2 && space < single;
  // Balance partial bands. For example, 14 fields across three lines use
  // 5 + 5 + 4, leaving room for headings instead of squeezing in 6 + 6 + 2.
  const capacity = Math.max(2, Math.floor((space - 100) / 66));
  return stacked ? Math.max(2, Math.ceil(count / capacity)) : 1;
}

export function transferLayout(columns, space, preferred, saved) {
  const count = columns.length - 1;
  const bands = transferBands(columns, space);
  const stacked = bands > 1;
  const across = Math.ceil(count / bands);
  const groups = Array.from({ length: across + 1 }, () => []);
  const positions = columns.map((key, index) => {
    const position = index ? 1 + (index - 1) % across : 0;
    groups[position].push(key);
    return position;
  });
  const minimums = groups.map((keys, index) => {
    if (index === 0) return stacked ? 128 : 164;
    const width = Math.max(...keys.map(key => readableWidths[key]));
    if (!stacked) return width;
    if (keys.includes('state')) return readableWidths.state;
    return Math.min(width, 86);
  });
  const weights = groups.map((keys, index) => {
    const custom = keys.find(key => saved[key]);
    if (custom) return saved[custom];
    // Limit the influence of decorative meters and long names on live data.
    if (index === 0) return Math.max(340, Math.min(preferred.name, stacked ? 360 : 490));
    return Math.max(...keys.map(key => Math.min(preferred[key], readableWidths[key] * 1.4)));
  });
  const limits = columnWidthFloors(minimums, space);
  // Every band can put a differently sized field under the State divider.
  // When scaling those floors would split "Downloading", use some of the
  // resize allowance to keep the word intact. Leave 3% for the dividers.
  const state = groups.findIndex(keys => keys.includes('state'));
  if (state >= 0 && limits[state] < 86) {
    limits[state] = Math.min(86, limits[state] + space * .05);
  }
  const resizeRoom = space - limits.reduce((sum, width) => sum + width, 0);
  // Share some initial slack so a long name cannot pin every other field
  // to its minimum. A user's actual proportions always take precedence.
  const allowance = stacked && !columns.some(key => saved[key]) ? resizeRoom / (2 * groups.length) : 0;
  const widths = distributeWidths(weights, space, limits.map(limit => limit + allowance));
  const byKey = values => Object.fromEntries(columns.map((key, i) => [key, values[positions[i]]]));
  return {
    bands, widths,
    resolvedColumnWidths: byKey(widths),
    floors: positions.map(i => limits[i]),
    resizeRoom,
    resizeColumn: (index, width) => byKey(resizeColumnWidths(widths, limits, positions[index], width)),
    resetColumn: (index, current) => {
      const next = { ...current };
      for (const key of groups[positions[index]]) delete next[key];
      return next;
    },
  };
}
