import test from 'node:test';
import assert from 'node:assert/strict';
import { fileProgressLabel, refreshedSelection, buildFileTree, browseFiles, changeFilePriorities, displayFilePriority, folderRenamePaths, isEntryName, planFileRename, reconcileFilePriorities, filesFromSnapshot, topLevelRenameTarget } from '../src/app/file-tree.js';

const files = [
  { path: 'Files/Season 1/Clip 01.mkv', index: 2, priority: 4 },
  { path: 'Other/Clip 02.mkv', index: 0, priority: 7 },
  { path: 'Files/readme.txt', index: 1, priority: 0 },
  { path: 'readme.txt', index: 3, priority: 4 },
];

test('file searches match equivalent Unicode spellings and keep each original native name', () => {
  const paths = ['Café/épisode.txt', 'Cafe\u0301/e\u0301pisode.txt'];
  const tree = buildFileTree(paths.map((path, index) => ({ path, index, priority: 4 })));
  for (const query of ['CAFÉ ÉPISODE', 'Cafe\u0301 e\u0301pisode']) {
    const { rows, indexes } = browseFiles(tree, query, new Set());
    assert.deepEqual(indexes, [0, 1]);
    assert.deepEqual(rows.filter(row => row.type === 'file').map(row => row.file.path), paths);
  }
});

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
  assert.deepEqual(view.rows[0].indexes, [0]);
  assert.equal(view.rows[0].wantedCount, 1);
  assert.deepEqual(browseFiles(buildFileTree(files), 'missing', new Set()).rows, []);
  const skipped = browseFiles(buildFileTree(files), 'readme', new Set(['Files']), 'skipped');
  assert.deepEqual(skipped.indexes, [2]);
  assert.deepEqual(skipped.rows.map(row => row.name), ['Files', 'readme.txt']);
  assert.deepEqual(skipped.rows[0].indexes, [2]);
  assert.equal(skipped.rows[0].wantedCount, 0);
  assert.deepEqual(planFileRename(skipped.rows[0], 'New', files).expectedPaths,
    new Map([[2, 'New/Season 1/Clip 01.mkv'], [1, 'New/readme.txt']]));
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

test('file edits use live native priorities and stop when file paths or indexes are stale', () => {
  const fresh = { files: [files[1], files[2], files[0], files[3]], file_priorities: [6, 2, 5, 4] };
  const current = reconcileFilePriorities(files, fresh);
  assert.deepEqual(changeFilePriorities(current, new Set([0]), 0).priorities, [6, 2, 0, 4]);
  assert.deepEqual(current.map(file => displayFilePriority(file.priority)), [7, 7, 1, 4]);
  assert.equal(current[3], files[3]);
  assert.throws(() => reconcileFilePriorities(files, {
    ...fresh, files: [{ ...files[1], path: 'Changed/Clip 02.mkv' }, ...fresh.files.slice(1)],
  }), { code: 'FILE_LIST_CHANGED' });
  assert.throws(() => reconcileFilePriorities(files, {
    ...fresh, files: [files[2], ...fresh.files.slice(1)],
  }), { code: 'FILE_LIST_CHANGED' });
});

test('priority checks refresh completion by native slot without shifting targets in a reordered file list', () => {
  const displayed = files.map(file => ({ ...file, progress: 0.3 }));
  const snapshot = {
    files: [files[1], files[2], files[3], files[0]],
    file_priorities: [7, 0, 4, 4],
    file_progress: [0, 0.9, 1, 0.3],
  };
  const updated = reconcileFilePriorities(displayed, snapshot, true);
  assert.deepEqual(updated.map(file => file.progress), [1, 0, 0.9, 0.3]);
  assert.equal(updated[3], displayed[3], 'unchanged rows retain their snapshots');
  assert.deepEqual(browseFiles(buildFileTree(updated), '', new Set(), 'complete').indexes, [0]);
  assert.deepEqual(refreshedSelection(displayed, updated, new Set([0, 1]), 'incomplete'), new Set([1]));
  assert.deepEqual(refreshedSelection(displayed, updated, new Set([0, 1]), 'all'), new Set([0, 1]));
  assert.equal(displayed[0].progress, 0.3, 'the previous view is unchanged');
});

test('missing progress never revives a filtered match but priority-only reads keep displayed progress', () => {
  const displayed = files.map(file => ({ ...file, progress: 1 }));
  const snapshot = { files, file_priorities: [7, 0, 4, 4] };
  assert.deepEqual(reconcileFilePriorities(displayed, snapshot), displayed);
  const unknown = reconcileFilePriorities(displayed, snapshot, true);
  for (const filter of ['complete', 'incomplete'])
    assert.deepEqual(browseFiles(buildFileTree(unknown), '', new Set(), filter).indexes, []);
});

test('rename paths use the directory boundary required by Deluge', () => {
  assert.deepEqual(folderRenamePaths('Pack/Bonus', 'Extras'), ['Pack/Bonus/', 'Pack/Extras/']);
  assert.deepEqual(folderRenamePaths('Files/', 'Data'), ['Files/', 'Data/']);
  for (const name of ['.', '..', 'a/b', 'a\\b', 'a\0b', 'a\tb', 'a\u007fb', '']) assert.equal(isEntryName(name), false);
  assert.equal(isEntryName('My videos 🎬'), true);
});

test('renaming checks the existing namespace and still allows a case-only change', () => {
  const [folder, , rootFile] = buildFileTree(files).children;
  assert.throws(() => planFileRename(folder, 'other', files), /already uses that name/);
  assert.throws(() => planFileRename(folder, 'README.txt', files), /already uses that name/);
  assert.throws(() => planFileRename(rootFile, 'OTHER', files), /already uses that name/);
  assert.deepEqual(planFileRename(folder, 'files', files), {
    method: 'core.rename_folder',
    args: ['Files/', 'files/'],
    expectedPaths: new Map([[2, 'files/Season 1/Clip 01.mkv'], [1, 'files/readme.txt']]),
  });
});

test('repeated native padding slots survive priority edits and a real .pad payload stays visible', () => {
  const paths = ['release/.pad/data', 'release/.pad/16383', 'release/b', 'release/.pad/16383'];
  const snapshot = { files: paths.map((path, index) => ({ path, index })), file_priorities: [4, 0, 0, 0],
    file_progress: [1, 0, 0.5, 0], deck_padding_indices: [1, 3] };
  const files = filesFromSnapshot(snapshot);
  assert.equal(files[2].progress, 0.5);
  const visible = browseFiles(buildFileTree(files), '', new Set()).indexes;
  assert.deepEqual(visible, [0, 2]);
  assert.deepEqual(changeFilePriorities(files, new Set([2]), 7).priorities, [4, 0, 7, 0]);
  assert.deepEqual(topLevelRenameTarget(files), { kind: 'folder', path: 'release' });
  assert.deepEqual(topLevelRenameTarget([files[2]]), { kind: 'folder', path: 'release' });
  assert.deepEqual(topLevelRenameTarget([{ path: 'video', index: 0 }, { path: 'video/.pad/16383', index: 1, padding: true }]),
    { kind: 'file', path: 'video', index: 0 });
  delete snapshot.deck_padding_indices;
  assert.equal(buildFileTree(filesFromSnapshot(snapshot)).fileCount, 4, 'Companion-only daemons keep every native slot');
});

test('completion filters and labels distinguish unknown, partial and complete files', () => {
  const progress = [null, 0, '0.004', 0.9999, 1, -1, 12, '', undefined];
  const files = progress.map((value, index) => ({ index, path: `Pack/Part ${index}`, progress: value }));
  const tree = buildFileTree(files);
  assert.deepEqual(browseFiles(tree, '', new Set(), 'complete').indexes, [4]);
  const incomplete = browseFiles(tree, 'part', new Set(['Pack']), 'incomplete');
  assert.deepEqual(incomplete.indexes, [1, 2, 3]);
  assert.deepEqual(incomplete.rows[0].indexes, [1, 2, 3]);
  assert.deepEqual(progress.map(fileProgressLabel), [
    'Progress unknown', '0% complete', '<1% complete', '>99% complete', '100% complete',
    'Progress unknown', 'Progress unknown', 'Progress unknown', 'Progress unknown',
  ]);
});

test('refresh follows the same file by index and path without retaining hidden selections', () => {
  const previous = files.map(file => ({ ...file, progress: 0.1 }));
  const now = [previous[3], { ...previous[1], path: 'Changed' }, { ...previous[0], progress: 1 }, { ...previous[2], padding: true }];
  const selected = new Set([0, 1, 2, 3]);
  assert.deepEqual(refreshedSelection(previous, now, selected, 'all'), new Set([0, 2]));
  assert.deepEqual(refreshedSelection(previous, now, selected, 'incomplete'), new Set([0]));
  assert.deepEqual(refreshedSelection(previous, now, new Set([0]), 'all'), new Set([2]));
});
