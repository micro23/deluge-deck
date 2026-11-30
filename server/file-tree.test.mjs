import test from 'node:test';
import assert from 'node:assert/strict';
import { buildFileTree, browseFiles, changeFilePriorities, folderRenamePaths, isEntryName } from '../src/app/file-tree.js';

const files = [
  { path: 'Files/Season 1/Clip 01.mkv', index: 2, priority: 4 },
  { path: 'Other/Clip 02.mkv', index: 0, priority: 7 },
  { path: 'Files/readme.txt', index: 1, priority: 0 },
  { path: 'readme.txt', index: 3, priority: 4 },
];

test('real folder paths group their files without capturing root files or sibling folders', () => {
  const tree = buildFileTree(files);
  const [folder, other, rootFile] = tree.children;
  assert.deepEqual(folder.indexes, [0, 2]);
  assert.equal(folder.wantedCount, 1);
  assert.deepEqual(other.indexes, [1]);
  assert.equal(rootFile.type, 'file');
  assert.deepEqual(browseFiles(tree, '', new Set(['Files'])).indexes, [1, 3]);
});

test('search can find a collapsed descendant and ignores unrelated branches', () => {
  const view = browseFiles(buildFileTree(files), 'clip 01 season', new Set(['Files']));
  assert.deepEqual(view.indexes, [0]);
  assert.deepEqual(view.rows.map(row => [row.name, row.depth]), [
    ['Files', 0], ['Season 1', 1], ['Clip 01.mkv', 2],
  ]);
  assert.equal(view.rows[0].collapsed, false);
  assert.deepEqual(browseFiles(buildFileTree(files), 'missing', new Set()).rows, []);
  const skipped = browseFiles(buildFileTree(files), 'readme', new Set(['Files']), 'skipped');
  assert.deepEqual(skipped.indexes, [2]);
  assert.deepEqual(skipped.rows.map(row => row.name), ['Files', 'readme.txt']);
  assert.deepEqual(browseFiles(buildFileTree(files), '', new Set(), 'wanted').indexes, [0, 1, 3]);
});

test('priority vectors use native indexes and preserve every other file', () => {
  const { next, priorities } = changeFilePriorities(files, new Set([0, 2]), 0);
  assert.deepEqual(priorities, [7, 0, 0, 4]);
  assert.equal(next[1], files[1]);
  assert.equal(files[0].priority, 4);
  assert.throws(() => changeFilePriorities([{ ...files[0], index: 3 }], new Set([0]), 0), /incomplete file indexes/);
  assert.throws(() => changeFilePriorities([{ index: 1 }, { index: 1 }], new Set([0]), 0), /incomplete file indexes/);
});

test('rename paths use the directory boundary required by Deluge', () => {
  assert.deepEqual(folderRenamePaths('Pack/Bonus', 'Extras'), ['Pack/Bonus/', 'Pack/Extras/']);
  assert.deepEqual(folderRenamePaths('Files/', 'Data'), ['Files/', 'Data/']);
  for (const name of ['.', '..', 'a/b', 'a\\b', 'a\0b', '']) assert.equal(isEntryName(name), false);
  assert.equal(isEntryName('My videos 🎬'), true);
});
