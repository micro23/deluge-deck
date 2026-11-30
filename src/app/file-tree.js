const wanted = file => Number(file.priority ?? 4) !== 0;
const nativeIndex = (file, position) => file.index == null || file.index === '' ? position : Number(file.index);
const delugePriorityLevels = [0, 1, 1, 1, 4, 7, 7, 7];

export function displayFilePriority(priority) {
  return delugePriorityLevels[Number(priority ?? 4)] ?? 4;
}

export function buildFileTree(files) {
  const root = { children: [] };
  const folders = new Map();
  files.forEach((file, index) => {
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
    parent.children.push({ type: 'file', name, file, index, searchText: String(file.path).toLowerCase() });
  });
  return root;
}

export function browseFiles(tree, query, collapsed, priorityFilter = 'all') {
  const terms = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const filtering = terms.length || priorityFilter !== 'all';
  const rows = [];
  const indexes = [];
  function visit(parent, depth) {
    for (const entry of parent.children) {
      if (entry.type === 'file') {
        const matchesPriority = priorityFilter === 'all' || wanted(entry.file) === (priorityFilter === 'wanted');
        if (matchesPriority && terms.every(term => entry.searchText.includes(term))) {
          rows.push({ ...entry, depth });
          indexes.push(entry.index);
        }
      } else if (!filtering && collapsed.has(entry.folder)) {
        rows.push({ ...entry, depth, collapsed: true });
      } else {
        const start = rows.length;
        rows.push({ ...entry, depth, collapsed: false });
        visit(entry, depth + 1);
        if (filtering && rows.length === start + 1) rows.pop();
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

export function reconcileFilePriorities(files, snapshot) {
  const current = snapshot?.files;
  const priorities = snapshot?.file_priorities;
  const changed = () => Object.assign(new Error('Deluge’s file list changed. Refresh the files before editing again.'), { code: 'FILE_LIST_CHANGED' });
  if (!Array.isArray(current) || !Array.isArray(priorities) || current.length !== files.length || priorities.length !== files.length)
    throw changed();

  const paths = new Map(current.map((file, position) => [nativeIndex(file, position), file.path]));
  const indexes = new Set();
  return files.map((file, position) => {
    const index = nativeIndex(file, position);
    const priority = priorities[index];
    if (!Number.isInteger(index) || index < 0 || index >= priorities.length || indexes.has(index) ||
        paths.get(index) !== file.path || !Number.isInteger(priority) || priority < 0 || priority > 7)
      throw changed();
    indexes.add(index);
    return file.priority === priority ? file : { ...file, priority };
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

export function planFileRename(entry, name, files) {
  const expectedPaths = new Map();
  let destination;
  let method;
  let args;
  if (entry.type === 'folder') {
    const [source, target] = folderRenamePaths(entry.folder, name);
    destination = target.slice(0, -1);
    for (const position of entry.indexes) {
      const file = files[position];
      expectedPaths.set(nativeIndex(file, position), target + file.path.slice(source.length));
    }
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
