/* Data folder: keep everything in a folder the user picks (Chrome / Edge, File System Access API).
   Layout inside the folder:
     P-FR data.json            projects, cards and links (written automatically)
     Files/<project>/...       every uploaded file as a normal file (Folder tiles keep their subfolders)
     P-FR history/<date>.json  one copy of the data file per day, last 14 days
   The browser's IndexedDB stays as a fast local copy, so the app also works when the folder is unreachable. */
'use strict';

const Disk = (() => {
  const DATA = 'P-FR data.json';
  const HISTORY = 'P-FR history';
  let handle = null;          // FileSystemDirectoryHandle
  let state = 'none';         // none | connected | permission | missing
  let saveTimer = null, saving = null, dirty = false, lastWritten = 0, historyDone = false;
  const listeners = [];

  const supported = () => Companion.on || typeof window.showDirectoryPicker === 'function';
  const isOn = () => state === 'connected';
  const onChange = (fn) => listeners.push(fn);
  const emit = () => listeners.forEach((f) => { try { f(state); } catch (e) { console.error(e); } });
  const setState = (s) => { state = s; dirCache.clear(); emit(); };
  const clean = (s) => Zip.clean(String(s || '').trim()) || '_';

  /* ---------- startup ---------- */
  async function init() {
    if (Companion.on) {
      // Started by pfr.py: the companion knows the data folder; no browser permission needed
      const { handle: h, cfg } = await Companion.rootHandle().catch(() => ({ handle: null, cfg: {} }));
      if (cfg.user) localStorage.setItem('pfr-user-default', cfg.user);   // Windows user name, until a name is set
      if (!h) return setState(cfg.root ? 'missing' : 'none');
      handle = h;
      if (!cfg.reachable) return setState('missing');
      return connected();
    }
    const rec = await DB.get('meta', 'disk');
    if (!rec || !rec.handle) return setState('none');
    handle = rec.handle;
    let perm = 'prompt';
    try { perm = await handle.queryPermission({ mode: 'readwrite' }); } catch (e) { /* handle invalid */ }
    if (perm === 'granted') await connected();
    else setState('permission');
  }

  /* Called from a click (browsers only show the permission prompt after a user action) */
  async function reconnect() {
    if (Companion.on) return handle ? init() : choose();
    if (!handle) return choose();
    try {
      const perm = await handle.requestPermission({ mode: 'readwrite' });
      if (perm !== 'granted') return toast(L('Without permission the app keeps saving in this browser only.'), { tone: 'bad' });
      await connected();
    } catch (e) { setState('missing'); toast(L('The data folder could not be opened. Choose it again.'), { tone: 'bad' }); }
  }

  async function connected() {
    try { await handle.getFileHandle(DATA, { create: false }).catch(() => null); } catch (e) { setState('missing'); return; }
    setState('connected');
    await sync();
  }

  /* ---------- choosing a folder ---------- */
  async function choose() {
    if (!supported()) return toast(L('This browser cannot save to a folder. Use Chrome or Edge.'), { tone: 'bad' });
    let dir;
    if (Companion.on) {
      const r = await Companion.chooseRoot();
      if (!r) return;
      dir = new Companion.RDir('', r.name || r.root);
    } else {
      try { dir = await window.showDirectoryPicker({ id: 'pfr-data', mode: 'readwrite' }); } catch (e) { return; }
    }
    const existing = await readData(dir);
    if (existing) {
      const n = (existing.boards || []).length;
      const local = Store.data.boards.size;
      const use = await App.askYesNo(
        L('This folder already has P-FR data'),
        L('It holds {n} projects (saved {t}). Load them? The {m} projects in this browser will be replaced by the folder’s data.', { n, t: new Date(existing.savedAt).toLocaleString(LOCALE), m: local }),
        L('Load from folder'));
      if (!use) return;
      handle = dir; if (!Companion.on) await DB.put('meta', { id: 'disk', handle: dir, name: dir.name });
      setState('connected');
      return loadFromDisk(existing);
    }
    handle = dir; if (!Companion.on) await DB.put('meta', { id: 'disk', handle: dir, name: dir.name });
    setState('connected');
    const close = toast(L('Copying your projects and files into “{name}”…', { name: dir.name }), { timeout: 0 });
    try {
      await writeAllFiles();
      await adoptFolders();
      await Sync.connect(null);   // starts the change logs and writes the full copy
      toast(L('Everything is now saved in the folder “{name}”.', { name: dir.name }), { timeout: 6000 });
    } catch (e) { fail(e); } finally { close(); }
  }

  async function disconnect() {
    if (Companion.on) await Companion.api('clear-root').catch(() => {});
    Sync.forget();
    await DB.del('meta', 'disk');
    handle = null; setState('none');
    toast(L('Data folder disconnected. The app saves in this browser only.'));
  }

  /* ---------- reading / writing the data file ---------- */
  async function readData(dir = handle) {
    try {
      const fh = await dir.getFileHandle(DATA);
      const f = await fh.getFile();
      const d = JSON.parse(await f.text());
      return d && d.app === 'pfr' ? { ...d, _modified: f.lastModified } : null;
    } catch (e) { return null; }
  }

  async function snapshot() {
    const files = [];
    for (const rec of await DB.all('files')) { const { blob, ...m } = rec; files.push(m); }
    return {
      app: 'pfr', kind: 'data-folder', version: 3, savedAt: Date.now(), savedBy: deviceId(),
      boards: [...Store.data.boards.values()], items: [...Store.data.items.values()], edges: [...Store.data.edges.values()], files,
      ...Sync.snapshotState(),
    };
  }

  function deviceId() {
    let id = localStorage.getItem('pfr-device');
    if (!id) { id = U.uid(); try { localStorage.setItem('pfr-device', id); } catch (e) { /* ignore */ } }
    return id;
  }

  /* Debounced save after every change */
  function changed() {
    // Remember local edits even while the folder is not connected, so they are written on reconnect
    localStorage.setItem('pfr-local-changed', String(Date.now()));
    // Each change goes into this computer's change log (js/sync.js); the full copy is written now and then
    if (isOn()) Sync.changed();
  }

  /* The full copy (P-FR data.json): written now and then and when the app closes */
  async function save(force) {
    if (!isOn()) return;
    await Sync.flush();
    if (!force && !Sync.pending && !dirty) return;
    if (saving) { await saving; if (!dirty && !force) return; }
    saving = (async () => {
      dirty = false;
      try {
        if (!historyDone) await keepHistory();
        const snap = await snapshot();
        const fh = await handle.getFileHandle(DATA, { create: true });
        const w = await fh.createWritable();
        await w.write(JSON.stringify(snap));
        await w.close();
        lastWritten = (await fh.getFile()).lastModified;
        localStorage.setItem('pfr-disk-synced', String(snap.savedAt));
      } catch (e) { dirty = true; fail(e); }
    })();
    await saving; saving = null;
  }
  const flush = () => { Sync.flush(); };

  /* One copy of the data file per day, keep 14 */
  async function keepHistory() {
    historyDone = true;
    try {
      const cur = await handle.getFileHandle(DATA).catch(() => null);
      if (!cur) return;
      const dir = await handle.getDirectoryHandle(HISTORY, { create: true });
      const name = U.todayStr() + '.json';
      const exists = await dir.getFileHandle(name).then(() => true, () => false);
      if (!exists) {
        const w = await (await dir.getFileHandle(name, { create: true })).createWritable();
        await w.write(await cur.getFile()); await w.close();
      }
      const names = [];
      for await (const h of dir.values()) if (h.kind === 'file' && /^\d{4}-\d\d-\d\d\.json$/.test(h.name)) names.push(h.name);
      names.sort();
      for (const old of names.slice(0, Math.max(0, names.length - 14))) await dir.removeEntry(old).catch(() => {});
    } catch (e) { console.warn('history copy failed', e); }
  }

  /* ---------- start-up ---------- */
  async function sync() {
    if (!isOn()) return;
    const d = await readData();
    await writeAllFiles();   // files added while the folder was not connected
    if (d && !d.folderId) {
      // Made by an earlier P-FR on one computer: if the folder has newer data, take it first
      const synced = Number(localStorage.getItem('pfr-disk-synced') || 0);
      if (d.savedAt > synced && d.savedBy !== deviceId()) return loadFromDisk(d);
    }
    if (d) lastWritten = d._modified;
    await adoptFolders();
    return Sync.connect(d);
  }

  /* Replace the browser copy with the folder's data, then restart the app */
  async function loadFromDisk(d) {
    for (const k of ['boards', 'items', 'edges']) {
      for (const id of await DB.keys(k)) await DB.del(k, id);
      for (const r of d[k] || []) await DB.put(k, r);
    }
    const have = new Set(await DB.keys('files'));
    for (const m of d.files || []) if (!have.has(m.id)) await DB.put('files', { ...m, blob: null });
    localStorage.setItem('pfr-disk-synced', String(d.savedAt));
    localStorage.setItem('pfr-local-changed', String(d.savedAt));
    if (d.folderId) await Sync.adopt(d);   // then the changes made after this copy are read from the logs
    location.reload();
  }

  /* ---------- files and folders ---------- */
  const TRASH = 'P-FR deleted';
  const HIDDEN = /^(~\$|\.~lock|Thumbs\.db$|desktop\.ini$|\.DS_Store$)|\.crswap$/i;
  const trim = (p) => String(p || '').replace(/^\/+|\/+$/g, '');
  const join = (...p) => p.map(trim).filter(Boolean).join('/');
  const dirCache = new Map();   // relative folder path -> Promise<FileSystemDirectoryHandle>

  /* Folder handle for a path inside the data folder (cached; create makes missing folders) */
  async function dirHandle(path, create = false) {
    path = trim(path);
    if (!handle) throw Object.assign(new Error(L('No data folder')), { name: 'NotFoundError' });
    if (!path) return handle;
    if (dirCache.has(path)) { try { return await dirCache.get(path); } catch (e) { dirCache.delete(path); } }
    const i = path.lastIndexOf('/');
    const p = dirHandle(i < 0 ? '' : path.slice(0, i), create).then((d) => d.getDirectoryHandle(path.slice(i + 1), { create }));
    dirCache.set(path, p);
    try { return await p; } catch (e) { dirCache.delete(path); throw e; }
  }
  const forget = (prefix) => { for (const k of [...dirCache.keys()]) if (k === prefix || k.startsWith(prefix + '/')) dirCache.delete(k); };

  async function dirFor(path, create = true) {
    path = trim(path);
    const i = path.lastIndexOf('/');
    return { dir: await dirHandle(i < 0 ? '' : path.slice(0, i), create), name: path.slice(i + 1) };
  }

  /* 'file' | 'dir' | null */
  async function kindOf(path) {
    if (Companion.on) { try { const { kind } = await Companion.api('stat', { path: trim(path) }); return kind; } catch (e) { return null; } }
    let dir, name;
    try { ({ dir, name } = await dirFor(path, false)); } catch (e) { return null; }
    try { await dir.getFileHandle(name); return 'file'; } catch (e) { /* not a file */ }
    try { await dir.getDirectoryHandle(name); return 'dir'; } catch (e) { /* not a folder */ }
    return null;
  }

  /* A free name like Windows does: "name (2).pdf". Names in use by queued copies count as taken. */
  const reserved = new Set();
  async function freePath(base, isDir) {
    base = trim(base);
    const slash = base.lastIndexOf('/');
    const dot = !isDir && base.lastIndexOf('.') > slash + 1 ? base.lastIndexOf('.') : base.length;
    // Claim the name before looking at the disk, so copies running side by side never pick the same one
    for (let k = 1; ; k++) {
      const p = k === 1 ? base : base.slice(0, dot) + ` (${k})` + base.slice(dot);
      if (reserved.has(p.toLowerCase())) continue;
      reserved.add(p.toLowerCase());
      if (!(await kindOf(p))) return p;
      reserved.delete(p.toLowerCase());
    }
  }
  const release = (p) => reserved.delete(String(p).toLowerCase());

  async function writeBlob(path, blob) {
    if (Companion.on) return Companion.write(trim(path), blob);
    const { dir, name } = await dirFor(path);
    const w = await (await dir.getFileHandle(name, { create: true })).createWritable();
    await w.write(blob); await w.close();
  }

  /* Shared change logs (js/sync.js): add text to the end of a file; read the bytes after a position */
  async function appendText(path, text) {
    if (Companion.on) return Companion.append(trim(path), text);
    const { dir, name } = await dirFor(path);
    const fh = await dir.getFileHandle(name, { create: true });
    const size = (await fh.getFile()).size;
    const w = await fh.createWritable({ keepExistingData: true });
    await w.seek(size); await w.write(text); await w.close();
    return size + new TextEncoder().encode(text).length;
  }
  async function readFrom(path, from) {
    if (Companion.on) return Companion.readFrom(trim(path), from);
    const { dir, name } = await dirFor(path, false);
    const f = await (await dir.getFileHandle(name)).getFile();
    return new Uint8Array(await f.slice(from).arrayBuffer());
  }
  async function readText(path) {
    const f = await readFile(path);
    return f ? f.text() : null;
  }
  const writeText = (path, text) => writeBlob(path, new Blob([text], { type: 'application/json' }));

  /* Path of a folder inside the data folder ('' for the data folder itself), or null when it is elsewhere */
  async function relativeOf(h) {
    if (!handle || !h || h.kind !== 'directory' || typeof handle.resolve !== 'function') return null;
    try { const parts = await handle.resolve(h); return parts ? parts.join('/') : null; } catch (e) { return null; }
  }

  /* Folder for a project's files */
  function projectDir(boardId) {
    const board = Store.board(boardId || Canvas.boardId);
    return 'Files/' + clean(board ? board.name : L('Files'));
  }
  const cleanPath = (rel) => trim(rel).split('/').map(clean).join('/');

  /* Create a new, unused folder (for a new Folder tile) and return its path */
  async function newDir(base) {
    const p = await freePath(cleanPath(base), true);
    try { await dirHandle(p, true); } finally { release(p); }
    return p;
  }

  /* ---------- background copy queue: the card shows at once, files follow (4 at a time) ---------- */
  const queue = [];
  const PARALLEL = 8;   // Chrome checks each written file one by one; doing several at once hides most of that wait
  let active = 0, failNotified = false;
  const busy = { done: 0, total: 0, failed: [], start: 0 };
  const busyListeners = [];
  const emitBusy = () => busyListeners.forEach((f) => { try { f(busy); } catch (e) { console.error(e); } });
  /* Copy a blob to path. unique: pick a free name when taken. Resolves to the path used, or null. */
  function copy(path, blob, unique = true) {
    return new Promise((res) => {
      queue.push({ path: cleanPath(path), blob, unique, res });
      if (!busy.total) busy.start = Date.now();
      busy.total++; emitBusy(); pump();
    });
  }
  function pump() {
    while (active < PARALLEL && queue.length) {
      const j = queue.shift();
      active++;
      (async () => {
        let used = null;
        try {
          if (!isOn()) throw Object.assign(new Error(L('The data folder is not connected')), { name: 'NotAllowedError' });
          used = j.unique ? await freePath(j.path, false) : j.path;
          await writeBlob(used, j.blob);
          return used;
        } catch (e) {
          console.warn('copy failed', j.path, e);
          busy.failed.push(U.baseName(j.path));
          if (!failNotified && e && /NotAllowed|NotFound|Security|QuotaExceeded/.test(e.name)) { failNotified = true; fail(e); }
          return null;
        } finally { if (used) release(used); }
      })().then((used) => {
        active--; busy.done++;
        j.res(used);
        if (!active && !queue.length) {
          const failed = busy.failed;
          busy.done = busy.total = 0; busy.failed = []; failNotified = false;
          if (failed.length) toast(L('{n} files could not be copied to the data folder: {names}', { n: failed.length, names: failed.slice(0, 5).join(', ') + (failed.length > 5 ? ', …' : '') }), { tone: 'bad', timeout: 12000 });
        }
        emitBusy(); pump();
      });
    }
  }

  /* After Files.add: put a copy in the project's folder in the background. Resolves to the path used. */
  function storeFile(rec, rel, boardId) {
    if (!isOn()) return Promise.resolve(null);
    return copy(projectDir(boardId) + '/' + cleanPath(rel || rec.name), rec.blob, true);
  }

  async function readFile(path) {
    if (!isOn() || !path) return null;
    if (Companion.on) { try { return await Companion.read(trim(path)); } catch (e) { return null; } }
    try { const { dir, name } = await dirFor(path, false); return await (await dir.getFileHandle(name)).getFile(); } catch (e) { return null; }
  }

  async function removeFile(path) {
    if (!isOn() || !path) return;
    try { const { dir, name } = await dirFor(path, false); await dir.removeEntry(name); } catch (e) { /* already gone */ }
  }

  /* Contents of a folder: [{ name, dir, size, modified, type }] (lock files and swap files hidden) */
  async function list(path) {
    if (Companion.on) {
      const { entries } = await Companion.api('list', { path: trim(path) });
      return entries.filter((e) => !HIDDEN.test(e.name)).map((e) => ({ ...e, type: '' }));
    }
    const d = await dirHandle(path, false);
    const out = [];
    for await (const h of d.values()) {
      if (HIDDEN.test(h.name)) continue;
      if (h.kind === 'directory') { out.push({ name: h.name, dir: true }); continue; }
      let f = null;
      try { f = await h.getFile(); } catch (e) { /* locked or vanished */ }
      out.push({ name: h.name, dir: false, size: f ? f.size : 0, modified: f ? f.lastModified : 0, type: f ? f.type : '' });
    }
    return out;
  }

  /* Every file under path: [{ rel, file }] with rel relative to path */
  async function walk(path, prefix = '', out = []) {
    if (Companion.on && !prefix) {
      const { files } = await Companion.api('walk', { path: trim(path) });
      for (const f of files) if (!HIDDEN.test(U.baseName(f.rel))) out.push({ rel: f.rel, file: await Companion.read(join(trim(path), f.rel)) });
      return out;
    }
    const d = await dirHandle(path, false);
    for await (const h of d.values()) {
      if (HIDDEN.test(h.name)) continue;
      if (h.kind === 'directory') await walk(join(path, h.name), prefix + h.name + '/', out);
      else { try { out.push({ rel: prefix + h.name, file: await h.getFile() }); } catch (e) { /* skip locked */ } }
    }
    return out;
  }

  /* Move or rename (same folder or another). Uses handle.move when the browser has it, else copy + delete. */
  async function move(src, dest) {
    src = trim(src); dest = trim(dest);
    if (Companion.on) { await Companion.api('move', { src, dest }); forget(src); forget(dest); return; }
    const kind = await kindOf(src);
    if (!kind) throw new Error(L('Not found: {name}', { name: src }));
    const from = await dirFor(src, false);
    const to = await dirFor(dest, true);
    const h = kind === 'file' ? await from.dir.getFileHandle(from.name) : await from.dir.getDirectoryHandle(from.name);
    let moved = false;
    if (typeof h.move === 'function') {
      try { await h.move(to.dir, to.name); moved = true; } catch (e) { console.warn('move() not possible, copying instead', e); }
    }
    if (!moved) {
      if (kind === 'file') await writeBlob(dest, await h.getFile());
      else {
        await dirHandle(dest, true);
        for (const f of await walk(src)) await writeBlob(join(dest, f.rel), f.file);
      }
      await from.dir.removeEntry(from.name, { recursive: true });
    }
    forget(src); forget(dest);
  }

  async function rename(path, newName) {
    path = trim(path);
    const i = path.lastIndexOf('/');
    const dest = join(i < 0 ? '' : path.slice(0, i), clean(newName));
    if (dest.toLowerCase() === path.toLowerCase() && dest !== path) {
      // Only the letter case changes: go through a temporary name
      const tmp = path + '.renaming';
      await move(path, tmp); await move(tmp, dest); return dest;
    }
    if (await kindOf(dest)) throw new Error(L('“{name}” already exists here', { name: clean(newName) }));
    await move(path, dest);
    return dest;
  }

  /* Deleting never destroys: it moves into "P-FR deleted/<date>/" inside the data folder */
  async function trash(path) {
    path = trim(path);
    const kind = await kindOf(path);
    if (!kind) return null;
    const dest = await freePath(join(TRASH, U.todayStr(), path.replace(/^Files\//, '')), kind === 'dir');
    try { await move(path, dest); } finally { release(dest); }
    return dest;
  }

  /* Copy files that are only in the browser into the folder (first connect, or after an import) */
  async function writeAllFiles() {
    const owner = new Map();
    for (const it of Store.allItems()) for (const id of Rules.fileRefs(it)) owner.set(id, it);
    const jobs = [];
    for (const rec of await DB.all('files')) {
      if (rec.disk || !rec.blob) continue;
      const it = owner.get(rec.id);
      const entry = it && it.type === 'folder' ? (it.files || []).find((f) => f.id === rec.id) : null;
      const rel = entry ? `${it.title || L('Files')}/${entry.path}` : rec.name;
      jobs.push(copy(projectDir(it && it.boardId) + '/' + cleanPath(rel), rec.blob, true).then(async (p) => {
        if (p) { const cur = { ...(await DB.get('files', rec.id)), disk: p }; await DB.put('files', cur); Sync.fileMeta(cur); }
      }));
    }
    await Promise.all(jobs);
    if (jobs.length && isOn()) { dirty = true; clearTimeout(saveTimer); saveTimer = setTimeout(() => save(), 1500); }
  }

  /* Folder tiles made before they were kept as real folders: point them at their folder on disk */
  async function adoptFolders() {
    for (const it of Store.allItems()) {
      if (it.type !== 'folder' || it.dir || !(it.files || []).length) continue;
      const base = projectDir(it.boardId) + '/' + clean(it.title || L('Files'));
      let ok = true;
      for (const f of it.files) {
        const rec = await DB.get('files', f.id);
        if (!rec || rec.disk !== base + '/' + cleanPath(f.path)) { ok = false; break; }
      }
      if (!ok || !(await kindOf(base))) continue;
      for (const f of it.files) await DB.del('files', f.id);   // the browser copy only; the files stay in the folder
      Store.update('items', it.id, { dir: base, files: [] }, { history: false });
    }
  }

  function fail(e) {
    console.error(e);
    if (e && (e.name === 'NotFoundError' || e.name === 'NotAllowedError' || e.name === 'SecurityError')) setState(e.name === 'NotFoundError' ? 'missing' : 'permission');
    toast(L('Could not save to the data folder: {err}. Your changes are kept in this browser.', { err: (e && e.message) || e }), { tone: 'bad', timeout: 8000 });
  }

  return {
    init, choose, reconnect, disconnect, changed, save, flush, sync, deviceId,
    storeFile, readFile, removeFile, supported, isOn, onChange, appendText, readFrom, readText, writeText,
    dirHandle, kindOf, freePath, relativeOf, get root() { return handle; }, release, newDir, projectDir, copy, list, walk, move, rename, trash, join, HIDDEN, TRASH,
    onBusy: (fn) => busyListeners.push(fn),
    get busy() { return busy; },
    get state() { return state; }, get name() { return handle ? handle.name : ''; },
  };
})();
