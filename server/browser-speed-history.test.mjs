import assert from 'node:assert/strict';
import test from 'node:test';
import { appendSpeedSample } from '../src/app/browser-speed-history.js';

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
