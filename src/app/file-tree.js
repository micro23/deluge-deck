const wanted = file => Number(file.priority ?? 4) !== 0;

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
    const index = file.index == null || file.index === '' ? position : Number(file.index);
    if (!Number.isInteger(index) || index < 0 || index >= priorities.length || priorities[index] !== undefined)
      throw new Error('Deluge returned incomplete file indexes. Refresh the file list before changing priorities.');
    priorities[index] = Number(file.priority ?? 4);
  });
  return { next, priorities };
}

export function isEntryName(name) {
  return Boolean(name && !/^\.+$/.test(name) && !/[\/\\\0]/.test(name));
}

export function folderRenamePaths(folder, name) {
  const current = folder.replace(/\/+$/, '');
  const parent = current.slice(0, current.lastIndexOf('/') + 1);
  // Deluge matches a raw prefix, so the slash protects folders like Bonus2
  // when renaming Bonus and also keeps the rest of the path separated.
  return [`${current}/`, `${parent}${name}/`];
}
