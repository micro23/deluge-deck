// The dashboard collects these samples from its existing feed in every theme.
// Keep one hour at the fastest supported refresh rate, including both ends.
export function appendSpeedSample(samples, time, download, upload, interrupted = false) {
  if (![time, download, upload].every(validNumber) || time > 8640000000000000) return samples;
  let end = samples.length;
  while (end && samples[end - 1][0] >= time) end--;
  let start = Math.max(0, end - 2400);
  while (start < end && samples[start][0] < time - 3600000) start++;
  const retained = samples.slice(start, end);
  // A short confirmed outage still breaks the line, even if the next sample
  // arrives sooner than the chart's usual time-gap threshold.
  retained.push(interrupted ? [time, download, upload, true] : [time, download, upload]);
  return retained;
}

const validNumber = value => Number.isFinite(value) && value >= 0 && value <= Number.MAX_SAFE_INTEGER;

// Scrubbing and drawing both require increasing timestamps. Keep the last
// reading when a recorder submits a corrected sample at the same time.
export function recordedSpeedSamples(samples, clock) {
  const readings = new Map();
  for (const row of samples.slice(-1200)) {
    if (Array.isArray(row) && row.length === 3 && row.every(validNumber) && row[0] <= clock) {
      readings.set(row[0], row);
    }
  }
  return [...readings.values()].sort((a, b) => a[0] - b[0]);
}

export function speedHistorySegments(samples, start, clock, interval) {
  const rows = samples.filter(row => row[0] >= start && row[0] <= clock);
  const segments = [];
  let peakDown = 0;
  let peakUp = 0;
  let previous;
  for (const row of rows) {
    const [time, down, up, interrupted] = row;
    if (previous === undefined || interrupted || time - previous > interval * 2.5) segments.push([]);
    segments.at(-1).push(row);
    peakDown = Math.max(peakDown, down);
    peakUp = Math.max(peakUp, up);
    previous = time;
  }
  return { rows, segments, peakDown, peakUp };
}

// First sample at or after a time, or rows.length beyond the right edge.
export function speedSampleIndex(rows, time) {
  let low = 0;
  let high = rows.length;
  while (low < high) {
    const mid = (low + high) >>> 1;
    if (rows[mid][0] < time) low = mid + 1;
    else high = mid;
  }
  return low;
}

export function speedSampleAt(rows, time, interval, hitRadius) {
  const index = speedSampleIndex(rows, time);
  const before = rows[index - 1];
  const after = rows[index];
  const closest = !before || (after && after[0] - time <= time - before[0]) ? after : before;
  if (!closest) return undefined;
  // Inside a connected line, snap to the nearest observation. Across a
  // break or beyond the first/last observation only hit actual markers.
  const connected = before && after && !after[3] && after[0] - before[0] <= interval * 2.5;
  return connected || Math.abs(closest[0] - time) <= hitRadius ? closest : undefined;
}
