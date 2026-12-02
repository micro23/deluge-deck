// The dashboard collects these samples from its existing feed in every theme.
// Keep one hour at the fastest supported refresh rate, including both ends.
export function appendSpeedSample(samples, time, download, upload, interrupted = false) {
  if (![time, download, upload].every(value => Number.isFinite(value) && value >= 0)) return samples;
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
