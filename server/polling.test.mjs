import test from 'node:test';
import assert from 'node:assert/strict';
import { createPoller } from './polling.mjs';

test('polling waits for completion and respects the latest interval without overlapping requests', async () => {
  let finish;
  let requests = 0;
  let interval = 1500;
  const scheduled = [];
  const poller = createPoller({
    refresh: () => { requests++; return new Promise(resolve => { finish = resolve; }); },
    visible: () => true,
    delay: () => interval,
    schedule: (callback, ms) => { scheduled.push({ callback, ms }); },
    cancel: () => {},
  });
  const pending = poller.wake();
  await poller.wake();
  assert.equal(requests, 1);
  assert.equal(scheduled.length, 0);
  interval = 5000;
  finish();
  await pending;
  assert.equal(scheduled[0].ms, 5000);
  poller.stop();
  await scheduled[0].callback();
  assert.equal(requests, 1);
});

test('hidden pages pause and stopping an in-flight poll prevents rescheduling', async () => {
  let visible = false;
  let finish;
  let requests = 0;
  let schedules = 0;
  const poller = createPoller({
    refresh: () => { requests++; return new Promise(resolve => { finish = resolve; }); },
    visible: () => visible,
    delay: () => 1500,
    schedule: () => { schedules++; },
    cancel: () => {},
  });
  await poller.wake();
  assert.equal(requests, 0);
  visible = true;
  const pending = poller.wake();
  poller.stop();
  finish();
  await pending;
  assert.equal(schedules, 0);
});

test('returning online in a reopened tab does not wait out a stale request’s full backoff', async () => {
  let visible = true;
  let requests = 0;
  let finishOldRequest;
  let failed = false;
  const timers = [];
  const poller = createPoller({
    refresh: async () => {
      requests++;
      if (requests === 1) {
        await new Promise(resolve => { finishOldRequest = resolve; });
        // The dashboard reports the stale failure, then computes its retry delay.
        failed = true;
      } else failed = false;
    },
    visible: () => visible,
    delay: () => failed ? 30000 : 1500,
    schedule: (callback, ms) => { timers.push({ callback, ms }); },
    cancel: () => {},
  });
  const pending = poller.wake();
  visible = false;
  await poller.wake();
  visible = true;
  await poller.wake(); // visibilitychange
  await poller.wake(); // online
  assert.equal(requests, 1, 'never overlap a slow upstream request');
  assert.equal(timers.length, 0);
  finishOldRequest();
  await pending;
  assert.deepEqual(timers.map(timer => timer.ms), [0], 'coalesce wake events into one immediate retry');
  await timers.shift().callback();
  assert.equal(requests, 2);
  assert.deepEqual(timers.map(timer => timer.ms), [1500], 'resume normal polling after recovery');
  poller.stop();
});

test('a completed background request stays paused until the tab is visible again', async () => {
  let visible = true;
  let finish;
  let requests = 0;
  const timers = [];
  const poller = createPoller({
    refresh: () => ++requests === 1 ? new Promise(resolve => { finish = resolve; }) : undefined,
    visible: () => visible,
    delay: () => 5000,
    schedule: (_, ms) => { timers.push(ms); },
    cancel: () => {},
  });
  const pending = poller.wake();
  visible = false;
  await poller.wake();
  finish();
  await pending;
  assert.deepEqual(timers, []);
  visible = true;
  await poller.wake();
  assert.equal(requests, 2);
  assert.deepEqual(timers, [5000], 'the first foreground request already consumed the wake');
  poller.stop();
});
