import { test } from 'node:test';
import assert from 'node:assert/strict';
import { columnWidthFloors, fitColumnWidths, resizeColumnWidths, transferLayout } from '../src/app/fit-column-widths.js';
test('column preferences fit any pane, including stale oversized saved widths', () => {
  for (const space of [0, 280, 640, 1024, 2560]) {
    const fitted = fitColumnWidths([9000, 70, 180, 300], space);
    assert.ok(Math.abs(fitted.reduce((a,b) => a+b,0)-space)<1e-6);
    assert.ok(fitted.every(width => width >= 0));
  }
  assert.deepEqual(fitColumnWidths([NaN,-10], 100), [50,50]);
});

test('resizing a fitted column moves its divider while preserving other minimums', () => {
  const floors = [100, 60, 40];
  const widths = [180, 60, 60];
  assert.deepEqual(resizeColumnWidths(widths, floors, 1, 75), [180, 75, 45]);
  assert.deepEqual(resizeColumnWidths(widths, floors, 1, 95), [165, 95, 40]);
  assert.deepEqual(resizeColumnWidths(widths, floors, 1, 250), [100, 160, 40]);
  assert.deepEqual(resizeColumnWidths([300], [100], 0, 250), [300]);
});

test('a shared divider borrows adjacent space before moving earlier columns', () => {
  const widths = [140, 108, 80, 110], floors = [110, 108, 58, 70];
  assert.deepEqual(resizeColumnWidths(widths, floors, 0, 180), [180, 108, 58, 92]);
  assert.deepEqual(resizeColumnWidths(widths, floors, 1, 148), [140, 148, 58, 92]);
  assert.deepEqual(resizeColumnWidths(widths, floors, 3, 80), [140, 108, 110, 80]);
  assert.deepEqual(resizeColumnWidths(widths, floors, 1, NaN), widths);
});

test('fitted columns still resize when the pane equals the sum of their ideal minimums', () => {
  const minimums = [110, 100, 90];
  const fitted = fitColumnWidths(minimums, 300, minimums);
  const floors = columnWidthFloors(minimums, 300);
  assert.ok(300 - floors.reduce((sum, width) => sum + width, 0) >= 24);
  const wider = resizeColumnWidths(fitted, floors, 1, fitted[1] + 12);
  assert.equal(wider[1], fitted[1] + 12);
  assert.ok(wider.every((width, index) => width >= floors[index] - .0001));
  assert.deepEqual(fitColumnWidths(wider, 300, minimums).map(Math.round), wider.map(Math.round));
  const narrowerFloors = columnWidthFloors(minimums, 299);
  assert.ok(floors.every((width, index) => width - narrowerFloors[index] < 1));
});

test('narrow saved columns yield to readable widths before distributing remaining space', () => {
  assert.deepEqual(fitColumnWidths([800, 24, 24], 400, [120, 90, 60]), [250, 90, 60]);
  assert.deepEqual(fitColumnWidths([240, 100, 60], 400, [120, 90, 60]), [240, 100, 60]);
  const empty = fitColumnWidths([800, 24, 24], 0, [120, 90, 60]);
  assert.deepEqual(empty, [0, 0, 0]);
  const tight = fitColumnWidths([800, 24, 24], 240, [120, 90, 60]);
  assert.equal(Math.round(tight.reduce((sum, width) => sum + width, 0)), 240);
  assert.ok(tight[1] >= 73 && tight[2] >= 49, 'a cramped pane still reserves room for both undersized columns');
});

const defaults = ['name', 'state', 'size', 'progress', 'download', 'upload', 'eta', 'ratio', 'seeds', 'peers', 'seedingTime'];
const legacy = [...defaults, 'tracker', 'queue', 'added', 'uploaded'];
const all = [...defaults, 'uploaded', 'added', 'tracker', 'queue', 'downloadLimit', 'uploadLimit', 'ratioLimit', 'finished'];
const preferred = Object.fromEntries(all.map(key => [key, key === 'name' ? 450 : 105]));

test('narrow panes preserve reading order and align fields under a shared divider', () => {
  const layout = transferLayout(defaults, 530, preferred, {});
  assert.equal(layout.bands, 2);
  assert.equal(layout.widths.length, 6);
  assert.equal(layout.resolvedColumnWidths.state, layout.resolvedColumnWidths.eta);
  const larger = layout.resizeColumn(6, layout.resolvedColumnWidths.eta + 16);
  assert.equal(larger.state, larger.eta);
  assert.equal(larger.state, layout.resolvedColumnWidths.state + 16);
  const restored = transferLayout(defaults, 530, preferred, larger);
  assert.deepEqual(restored.widths.map(Math.round), [larger.name, larger.state, larger.size, larger.progress, larger.download, larger.upload].map(Math.round));
  const reset = restored.resetColumn(1, larger);
  assert.ok(!('eta' in reset) && !('state' in reset));
  assert.equal(reset.name, larger.name);
  assert.equal(transferLayout(defaults, 1100, preferred, larger).bands, 1);
});

test('every enabled field fits after resizing, reordering, or hiding columns', () => {
  for (const keys of [all, defaults, ['name'], ['name', 'tracker', 'state'], ['name', 'queue', 'state', 'size', 'progress']]) {
    for (const space of [0, 410, 440, 500, 700, 880, 910, 1100, 1800]) {
      const layout = transferLayout(keys, space, preferred, {name:9000, progress:12});
      assert.deepEqual(Object.keys(layout.resolvedColumnWidths), keys);
      assert.ok(Math.abs(layout.widths.reduce((a,b) => a+b, 0) - space) < 1e-6);
      assert.ok(layout.widths.every(width => Number.isFinite(width) && width >= 0));
      assert.ok((layout.widths.length - 1) * layout.bands >= keys.length - 1);
      if (space >= 440 && keys === defaults) assert.ok(layout.resolvedColumnWidths.state >= 80);
    }
  }
});

test('fourteen metrics balance narrow bands without stranding two fields on a third line', () => {
  const layout = transferLayout(legacy, 510, preferred, {});
  assert.equal(layout.bands, 3);
  assert.equal(layout.widths.length, 6);
  assert.equal(layout.resolvedColumnWidths.state, layout.resolvedColumnWidths.eta);
  assert.equal(layout.resolvedColumnWidths.state, layout.resolvedColumnWidths.tracker);
  assert.ok(transferLayout(legacy, 570, preferred, {}).resolvedColumnWidths.ratio > 42);
});

test('limits and completion share the same dividers as the rates above them', () => {
  const layout = transferLayout(all, 510, preferred, {});
  assert.equal(layout.bands, 3);
  assert.equal(layout.widths.length, 7);
  const saved = layout.resizeColumn(all.indexOf('uploadLimit'), layout.resolvedColumnWidths.download + 10);
  assert.equal(saved.uploadLimit, saved.download);
  assert.equal(saved.ratioLimit, saved.upload);
  assert.equal(saved.finished, saved.eta);
  assert.deepEqual(transferLayout(all, 510, preferred, saved).widths.map(Math.round),
    all.slice(0, 7).map(key => Math.round(saved[key])));
});

test('the State divider protects Downloading between band transitions, even after a resize', () => {
  for (const fields of [defaults, all, [...all.slice(0, 1), ...all.slice(2), 'state']]) {
    for (let space = 390; space <= 990; space++) {
      const layout = transferLayout(fields, space, preferred, {name:9000, state:20});
      assert.ok(layout.resolvedColumnWidths.state >= 86, `State at ${space}px`);
      assert.ok(layout.resizeColumn(fields.indexOf('state'), 0).state >= 86);
      assert.ok(layout.resizeRoom >= space * .03 - .001);
    }
  }
});
