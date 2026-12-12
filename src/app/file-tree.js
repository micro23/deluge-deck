const wanted = file => Number(file.priority ?? 4) !== 0;
const nativeIndex = (file, position) => file.index == null || file.index === '' ? position : Number(file.index);
const delugePriorityLevels = [0, 1, 1, 1, 4, 7, 7, 7];
const searchKey = text => text.normalize('NFC').toLowerCase();

function fileProgress(value) {
  if (typeof value !== 'number' && !(typeof value === 'string' && value.trim())) return null;
  const fraction = Number(value);
  return Number.isFinite(fraction) && fraction >= 0 && fraction <= 1 ? fraction : null;
}

export function fileProgressLabel(value) {
  const fraction = fileProgress(value);
  if (fraction === null) return 'Progress unknown';
  if (fraction > 0 && fraction < 0.01) return '<1% complete';
  if (fraction > 0.99 && fraction < 1) return '>99% complete';
  return `${Math.round(fraction * 100)}% complete`;
}

export function matchesFileFilter(file, filter) {
  if (filter === 'wanted') return wanted(file);
  if (filter === 'skipped') return !wanted(file);
  if (filter === 'complete') return fileProgress(file.progress) === 1;
  if (filter === 'incomplete') {
    const fraction = fileProgress(file.progress);
    return fraction !== null && fraction < 1;
  }
  return true;
}

// The display order of a refreshed snapshot can change. Match by native slot
// and path so a selection never moves to an unrelated or newly hidden file.
export function refreshedSelection(previous, files, selected, filter) {
  const paths = new Map();
  for (const position of selected) {
    const file = previous[position];
    if (file) paths.set(file.index, file.path);
  }
  const next = new Set();
  if (!paths.size) return next;
  files.forEach((file, position) => {
    if (!file.padding && paths.get(file.index) === file.path && matchesFileFilter(file, filter))
      next.add(position);
  });
  return next;
}

export function displayFilePriority(priority) {
  return delugePriorityLevels[Number(priority ?? 4)] ?? 4;
}

export function buildFileTree(files) {
  const root = { children: [], fileCount: 0 };
  const folders = new Map();
  files.forEach((file, index) => {
    if (file.padding) return;
    root.fileCount++;
    const parts = String(file.path).split('/').filter(Boolean);
    const name = parts.pop() || file.path;
    let parent = root;
    let path = '';
    for (const part of parts) {
      path = path ? `${path}/${part}` : part;
      let folder = folders.get(path);
      if (!folder) {
        folder = { type: 'folder', name: part, folder: path, children: [], indexes: [], wantedCount: 0 };
        folders.set(path, folder);
        parent.children.push(folder);
      }
      folder.indexes.push(index);
      if (wanted(file)) folder.wantedCount += 1;
      parent = folder;
    }
    parent.children.push({ type: 'file', name, file, index, searchText: searchKey(String(file.path)) });
  });
  return root;
}

export function browseFiles(tree, query, collapsed, priorityFilter = 'all') {
  const terms = searchKey(query.trim()).split(/\s+/).filter(Boolean);
  const filtering = terms.length || priorityFilter !== 'all';
  const rows = [];
  const indexes = [];
  let wantedMatches = 0;
  function visit(parent, depth) {
    for (const entry of parent.children) {
      if (entry.type === 'file') {
        if (matchesFileFilter(entry.file, priorityFilter) && terms.every(term => entry.searchText.includes(term))) {
          rows.push({ ...entry, depth });
          indexes.push(entry.index);
          if (wanted(entry.file)) wantedMatches += 1;
        }
      } else if (!filtering && collapsed.has(entry.folder)) {
        rows.push({ ...entry, depth, collapsed: true });
      } else {
        const start = rows.length;
        const firstIndex = indexes.length;
        const wantedBefore = wantedMatches;
        rows.push({ ...entry, depth, collapsed: false });
        visit(entry, depth + 1);
        if (filtering && rows.length === start + 1) rows.pop();
        else if (filtering) {
          rows[start].indexes = indexes.slice(firstIndex);
          rows[start].wantedCount = wantedMatches - wantedBefore;
        }
      }
    }
  }
  visit(tree, 0);
  return { rows, indexes };
}

export function changeFilePriorities(files, indexes, priority) {
  const next = files.map((file, position) =>
    indexes.has(position) ? { ...file, priority: Number(priority) } : file);
  const priorities = new Array(next.length);
  next.forEach((file, position) => {
    const index = nativeIndex(file, position);
    if (!Number.isInteger(index) || index < 0 || index >= priorities.length || priorities[index] !== undefined)
      throw new Error('Deluge returned incomplete file indexes. Refresh the file list before changing priorities.');
    priorities[index] = Number(file.priority ?? 4);
  });
  return { next, priorities };
}

export function reconcileFilePriorities(files, snapshot, refreshProgress = Array.isArray(snapshot?.file_progress)) {
  const current = snapshot?.files;
  const priorities = snapshot?.file_priorities;
  const changed = () => Object.assign(new Error('Deluge’s file list changed. Refresh the files before editing again.'), { code: 'FILE_LIST_CHANGED' });
  if (!Array.isArray(current) || !Array.isArray(priorities) || current.length !== files.length || priorities.length !== files.length)
    throw changed();

  const reported = new Map(current.map((file, position) => [nativeIndex(file, position), file]));
  const indexes = new Set();
  return files.map((file, position) => {
    const index = nativeIndex(file, position);
    const priority = priorities[index];
    const latest = reported.get(index);
    if (!Number.isInteger(index) || index < 0 || index >= priorities.length || indexes.has(index) ||
        !latest || latest.path !== file.path || !Number.isInteger(priority) || priority < 0 || priority > 7)
      throw changed();
    indexes.add(index);
    // Progress, like priorities, is keyed by native slot. When requested,
    // an unavailable reading must not keep an older completion match alive.
    const progress = refreshProgress ? snapshot.file_progress?.[index] ?? latest.progress : file.progress;
    return file.priority === priority && file.progress === progress ? file : { ...file, priority, progress };
  });
}

// Deluge Web's display tree is keyed by path, so repeated alignment files
// collapse into a single entry. The core arrays retain every native slot.
export function filesFromSnapshot(snapshot) {
  if (!Array.isArray(snapshot?.files) || snapshot.files.some(file => !file || typeof file.path !== 'string' || !file.path))
    throw new Error('Deluge did not return a complete file list.');
  const files = reconcileFilePriorities(snapshot.files, snapshot, true);
  const padding = new Set(snapshot.deck_padding_indices || []);
  return files.map((file, position) => {
    const index = nativeIndex(file, position);
    return { ...file, index, padding: padding.has(index) };
  });
}

export function isEntryName(name) {
  return Boolean(name && !/^\.+$/.test(name) && !/[\/\\\u0000-\u001f\u007f]/.test(name));
}

export function folderRenamePaths(folder, name) {
  const current = folder.replace(/\/+$/, '');
  const parent = current.slice(0, current.lastIndexOf('/') + 1);
  // Deluge matches a raw prefix, so the slash protects folders like Bonus2
  // when renaming Bonus and also keeps the rest of the path separated.
  return [`${current}/`, `${parent}${name}/`];
}

export function topLevelRenameTarget(files) {
  const payload = files.filter(file => !file.padding);
  if (!payload.length) throw new Error('Deluge did not return any files to rename.');
  if (payload.length === 1 && !payload[0].path.includes('/')) {
    return { kind: 'file', path: payload[0].path, index: payload[0].index };
  }
  // A single file inside a directory is still a multi-file torrent layout.
  // Renaming that file would leave the top-level directory unchanged.
  const folder = payload[0].path.split('/')[0];
  if (!payload.every(file => file.path.startsWith(folder + '/')))
    throw new Error('This torrent has no single top-level folder to rename.');
  return { kind: 'folder', path: folder };
}

export function planFileRename(entry, name, files) {
  const expectedPaths = new Map();
  let destination;
  let method;
  let args;
  if (entry.type === 'folder') {
    const [source, target] = folderRenamePaths(entry.folder, name);
    destination = target.slice(0, -1);
    // Deluge renames the whole directory, including files outside a search.
    files.forEach((file, position) => {
      if (file.path.startsWith(source))
        expectedPaths.set(nativeIndex(file, position), target + file.path.slice(source.length));
    });
    method = 'core.rename_folder';
    args = [source, target];
  } else {
    const index = nativeIndex(entry.file, entry.index);
    const { path } = entry.file;
    destination = path.slice(0, path.lastIndexOf('/') + 1) + name;
    expectedPaths.set(index, destination);
    method = 'core.rename_files';
    args = [[[index, destination]]];
  }
  const key = destination.toLowerCase();
  if (files.some((file, position) => {
    if (expectedPaths.has(nativeIndex(file, position))) return false;
    const path = file.path.toLowerCase();
    return path === key || path.startsWith(`${key}/`);
  })) throw new Error('A file or folder in this torrent already uses that name.');
  return { method, args, expectedPaths };
}
