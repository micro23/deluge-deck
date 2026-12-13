import test from 'node:test';
import assert from 'node:assert/strict';
import { savedBandedWidths, savedColumnOrder, savedColumnVisibility, savedColumnWidths, updateBandedWidths } from '../src/app/column-preferences.js';
import { storage } from '../src/app/storage.js';

test('shared dividers are restored only for the matching band count and field order', () => {
  const columns = ['name','state','size','upload','download'];
  const key = '2|' + columns.join('|');
  const saved = savedBandedWidths({
    [key]:{name:200,state:'112',size:1e300,other:8},
    '2|name|size|state': {name:175},
    '2|name|state|state': {name:300},
    '2|name|other|size': {name:999},
    '1|name|state': {name:500},
  }, columns);
  assert.deepEqual(saved, { [key]:{ name:200,state:112 }, '2|name|size|state':{name:175} });
  assert.deepEqual(updateBandedWidths(saved,key,{}), { '2|name|size|state':{name:175} });
  assert.equal(saved[key].state,112);
  assert.deepEqual(savedBandedWidths(null,columns),{});
});

test('layout history is bounded and recent divider changes survive eviction', () => {
  let profiles = {};
  for (let i=0; i<24; i++) profiles = updateBandedWidths(profiles,'view'+i,{name:200+i});
  profiles = updateBandedWidths(profiles,'view0',{name:450});
  profiles = updateBandedWidths(profiles,'next',{name:330});
  assert.equal(Object.keys(profiles).length,24);
  assert.equal(profiles.view0.name,450);
  assert.ok(!profiles.view1);
});

test('saved column order pins the name and appends newly introduced columns', () => {
  const columns = ['name', 'size', 'state', 'tracker'];
  for (const stored of [['state', 'old', 'state'], ['state', 'name', 'old']])
    assert.deepEqual(savedColumnOrder(stored, columns), ['name', 'state', 'size', 'tracker']);
  assert.deepEqual(savedColumnOrder(null, columns), columns);
});

test('saved columns recover the valid parts of mixed or older settings', () => {
  const defaults = { state: true, size: false, ratio: true, tracker: false };
  assert.deepEqual(savedColumnVisibility({ state: 'false', size: 'true', ratio: 'yes', old: true }, defaults),
    { ...defaults, state: false, size: true });
  assert.deepEqual(savedColumnVisibility([], defaults), defaults);
  assert.deepEqual(savedColumnWidths({ name: null, size: true, ratio: '85.25', tracker: 1e308, state: 9000 }, Object.keys(defaults)),
    { state: 9000, ratio: 85.25 });
});

test('a successful preference write observes later edits and removal from another tab', () => {
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  const values = new Map();
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: {
    getItem: key => values.get(key) ?? null, setItem: (key, value) => values.set(key, value),
  } });
  try {
    storage.setItem('layout-test', 'first');
    values.set('layout-test', 'second');
    assert.equal(storage.getItem('layout-test'), 'second');
    values.delete('layout-test');
    assert.equal(storage.getItem('layout-test'), null);
  } finally {
    if (previous) Object.defineProperty(globalThis, 'localStorage', previous);
    else delete globalThis.localStorage;
  }
});
