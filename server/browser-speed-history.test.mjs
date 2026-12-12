import assert from 'node:assert/strict';
import test from 'node:test';
import { appendSpeedSample, recordedSpeedSamples, speedHistorySegments, speedSampleAt, speedSampleIndex } from '../src/app/browser-speed-history.js';

test('the browser chart retains the latest hour, rejects invalid rates and follows clock corrections', () => {
  const first = [[1000, 10, 2], [2500, 24, 1], [4000, 20, 0]];
  assert.equal(appendSpeedSample(first, 5500, -1, 100), first);
  assert.deepEqual(appendSpeedSample(first, 2500, 9, 3), [[1000, 10, 2], [2500, 9, 3]]);
  assert.deepEqual(appendSpeedSample(first, 3602700, 15, 7), [[4000, 20, 0], [3602700, 15, 7]]);
  assert.equal(first.length, 3);
  const frequent = Array.from({ length: 2401 }, (_, i) => [i, 1, 1]);
  const kept = appendSpeedSample(frequent, 2401, 1, 1);
  assert.equal(kept.length, 2401);
  assert.deepEqual(kept[0], [1, 1, 1]);
});

test('recorder data remains ordered, bounded and safe to use for keyboard inspection', () => {
  const rows = [[10, 2, 1], [5, 5, 1], [10, 7, 1], [11, 7, 1], [3, -1, 1], null, [1, NaN, 1], [2, 0, Infinity]];
  assert.deepEqual(recordedSpeedSamples(rows, 10), [[5, 5, 1], [10, 7, 1]]);
  const retained = recordedSpeedSamples(Array.from({ length: 1400 }, (_, i) => [i, i, 0]), 1400);
  assert.equal(retained.length, 1200);
  assert.equal(retained[0][0], 200);
  assert.equal(appendSpeedSample(rows, Number.MAX_SAFE_INTEGER, 5, 8), rows);
  assert.equal(appendSpeedSample(rows, 120, Number.MAX_VALUE, 8), rows);
});

test('visible peaks include isolated spikes and exclude readings outside the requested window', () => {
  const samples = [[0, 1e9, 1e9], [1000, 1, 0], [2000, 1, 8], [5000, 1e6, 0], [6000, 0, 12, true], [7000, 2, 64]];
  const history = speedHistorySegments(samples, 1000, 6000, 1000);
  assert.equal(history.peakDown, 1e6);
  assert.equal(history.peakUp, 12);
  assert.deepEqual(history.segments, [samples.slice(1, 3), [samples[3]], [samples[4]]]);
  assert.deepEqual(speedHistorySegments(samples, 1, 500, 1000), { rows: [], segments: [], peakDown: 0, peakUp: 0 });
});

test('scrubbing picks real readings, never interpolates a gap and allows a small pointer target for isolated points', () => {
  const rows = [[100, 10, 1], [200, 30, 5], [300, 20, 0, true], [1000, 100, 0]];
  const at = time => speedSampleAt(rows, time, 100, 5);
  assert.equal(at(0), undefined);
  assert.equal(at(95), rows[0]);
  assert.equal(at(147), rows[0]);
  assert.equal(at(150), rows[1]);
  assert.equal(at(250), undefined);
  assert.equal(at(300), rows[2]);
  assert.equal(at(990), undefined);
  assert.equal(at(1004), rows[3]);
  assert.equal(at(1006), undefined);
  assert.equal(speedSampleAt([], 0, 100, 5), undefined);
  assert.equal(speedSampleIndex(rows, 250), 2);
  assert.equal(speedSampleIndex(rows, 1001), 4);
  assert.equal(speedSampleIndex(rows.slice(1), 300), 1);
});
