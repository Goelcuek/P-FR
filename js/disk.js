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

  const supported = () => typeof window.showDirectoryPicker === 'function';
  const isOn = () => state === 'connected';
  const onChange = (fn) => listeners.push(fn);
  const emit = () => listeners.forEach((f) => { try { f(state); } catch (e) { console.error(e); } });
  const setState = (s) => { state = s; emit(); };
  const clean = (s) => Zip.clean(String(s || '').trim()) || '_';

  /* ---------- startup ---------- */
  async function init() {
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
    try { dir = await window.showDirectoryPicker({ id: 'pfr-data', mode: 'readwrite' }); } catch (e) { return; }
    const existing = await readData(dir);
    if (existing) {
      const n = (existing.boards || []).length;
      const local = Store.data.boards.size;
      const use = await App.askYesNo(
        L('This folder already has P-FR data'),
        L('It holds {n} projects (saved {t}). Load them? The {m} projects in this browser will be replaced by the folder’s data.', { n, t: new Date(existing.savedAt).toLocaleString(LOCALE), m: local }),
        L('Load from folder'));
      if (!use) return;
      handle = dir; await DB.put('meta', { id: 'disk', handle: dir, name: dir.name });
      setState('connected');
      return loadFromDisk(existing);
    }
    handle = dir; await DB.put('meta', { id: 'disk', handle: dir, name: dir.name });
    setState('connected');
    const close = toast(L('Copying your projects and files into “{name}”…', { name: dir.name }), { timeout: 0 });
    try {
      await writeAllFiles();
      await save(true);
      toast(L('Everything is now saved in the folder “{name}”.', { name: dir.name }), { timeout: 6000 });
    } catch (e) { fail(e); } finally { close(); }
  }

  async function disconnect() {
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
      app: 'pfr', kind: 'data-folder', version: 2, savedAt: Date.now(), savedBy: deviceId(),
      boards: [...Store.data.boards.values()], items: [...Store.data.items.values()], edges: [...Store.data.edges.values()], files,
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
    if (!isOn()) return;
    dirty = true;
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => save(), 1500);
  }

  async function save(force) {
    if (!isOn() || (!dirty && !force)) return;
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
  const flush = () => { if (dirty) { clearTimeout(saveTimer); save(); } };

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

  /* ---------- start-up / focus sync ---------- */
  async function sync() {
    if (!isOn()) return;
    const d = await readData();
    const synced = Number(localStorage.getItem('pfr-disk-synced') || 0);
    const localChanged = Number(localStorage.getItem('pfr-local-changed') || 0);
    await writeAllFiles();   // files added while the folder was not connected
    if (!d) return save(true);
    lastWritten = d._modified;
    if (d.savedAt <= synced) { if (localChanged > synced) return save(true); return; }  // nothing new in the folder
    // The folder has newer data (another computer, or this browser was reset)
    if (localChanged > synced && synced) {
      const useFolder = await App.askYesNo(
        L('The data folder was changed on another computer'),
        L('Both this computer and the folder have changes since the last sync. Use the folder’s version (recommended), or keep this computer’s version and overwrite the folder?'),
        L('Use the folder’s version'));
      if (!useFolder) return save(true);
    }
    return loadFromDisk(d);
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
    location.reload();
  }

  /* Check now and then whether another computer saved to the folder */
  async function checkForOutsideChanges() {
    if (!isOn() || saving || dirty) return;
    try {
      const f = await (await handle.getFileHandle(DATA)).getFile();
      if (f.lastModified <= lastWritten) return;
      const d = JSON.parse(await f.text());
      if (d.savedBy === deviceId() || d.savedAt <= Number(localStorage.getItem('pfr-disk-synced') || 0)) { lastWritten = f.lastModified; return; }
      lastWritten = f.lastModified;
      toast(L('The data folder was updated from another computer.'), { timeout: 0, actions: [{ label: L('Load changes'), primary: true, fn: () => loadFromDisk(d) }, { label: L('Later'), fn: () => {} }] });
    } catch (e) { /* folder unreachable for now */ }
  }

  /* ---------- files ---------- */
  async function dirFor(path, create = true) {
    const parts = path.split('/');
    let d = handle;
    for (const p of parts.slice(0, -1)) d = await d.getDirectoryHandle(p, { create });
    return { dir: d, name: parts[parts.length - 1] };
  }

  /* Choose a free path under Files/<project>/ for a new file */
  async function pathFor(rel) {
    const board = Store.board(Canvas.boardId);
    const base = 'Files/' + clean(board ? board.name : L('Files')) + '/' + rel.split('/').map(clean).join('/');
    let p = base, k = 2;
    const dot = base.lastIndexOf('.') > base.lastIndexOf('/') ? base.lastIndexOf('.') : base.length;
    for (;;) {
      const { dir, name } = await dirFor(p);
      const taken = await dir.getFileHandle(name).then(() => true, () => false);
      if (!taken) return p;
      p = base.slice(0, dot) + ` (${k++})` + base.slice(dot);
    }
  }

  async function writeBlob(path, blob) {
    const { dir, name } = await dirFor(path);
    const w = await (await dir.getFileHandle(name, { create: true })).createWritable();
    await w.write(blob); await w.close();
  }

  /* After Files.add: put a copy in the folder; returns the path used (stored on the file record) */
  async function storeFile(rec, rel) {
    if (!isOn()) return null;
    try {
      const path = await pathFor(rel || rec.name);
      await writeBlob(path, rec.blob);
      return path;
    } catch (e) { fail(e); return null; }
  }

  async function readFile(path) {
    if (!isOn() || !path) return null;
    try { const { dir, name } = await dirFor(path, false); return await (await dir.getFileHandle(name)).getFile(); } catch (e) { return null; }
  }

  async function removeFile(path) {
    if (!isOn() || !path) return;
    try { const { dir, name } = await dirFor(path, false); await dir.removeEntry(name); } catch (e) { /* already gone */ }
  }

  /* Copy files that are only in the browser into the folder (first connect, or after an import) */
  async function writeAllFiles() {
    const owner = new Map();
    for (const it of Store.allItems()) for (const id of Rules.fileRefs(it)) owner.set(id, it);
    for (const rec of await DB.all('files')) {
      if (rec.disk || !rec.blob) continue;
      const it = owner.get(rec.id);
      const board = it && Store.board(it.boardId);
      const entry = it && it.type === 'folder' ? (it.files || []).find((f) => f.id === rec.id) : null;
      const rel = entry ? `${it.title || L('Files')}/${entry.path}` : rec.name;
      const base = 'Files/' + clean(board ? board.name : L('Files')) + '/' + rel.split('/').map(clean).join('/');
      let p = base, k = 2;
      const dot = base.lastIndexOf('.') > base.lastIndexOf('/') ? base.lastIndexOf('.') : base.length;
      while (await readFile(p)) p = base.slice(0, dot) + ` (${k++})` + base.slice(dot);
      await writeBlob(p, rec.blob);
      await DB.put('files', { ...rec, disk: p });
    }
  }

  function fail(e) {
    console.error(e);
    if (e && (e.name === 'NotFoundError' || e.name === 'NotAllowedError' || e.name === 'SecurityError')) setState(e.name === 'NotFoundError' ? 'missing' : 'permission');
    toast(L('Could not save to the data folder: {err}. Your changes are kept in this browser.', { err: (e && e.message) || e }), { tone: 'bad', timeout: 8000 });
  }

  return {
    init, choose, reconnect, disconnect, changed, save, flush, sync, checkForOutsideChanges,
    storeFile, readFile, removeFile, supported, isOn, onChange,
    get state() { return state; }, get name() { return handle ? handle.name : ''; },
  };
})();
