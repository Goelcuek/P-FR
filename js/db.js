/* IndexedDB wrapper. Everything (boards, cards, links, uploaded files) lives in the browser. */
'use strict';

const DB = (() => {
  const NAME = 'pfr-workspace';
  const VERSION = 1;
  const STORES = ['boards', 'items', 'edges', 'files', 'meta'];
  let db = null;

  function open() {
    return new Promise((resolve, reject) => {
      const req = indexedDB.open(NAME, VERSION);
      req.onupgradeneeded = () => {
        const d = req.result;
        for (const s of STORES) if (!d.objectStoreNames.contains(s)) d.createObjectStore(s, { keyPath: 'id' });
      };
      req.onsuccess = () => { db = req.result; resolve(db); };
      req.onerror = () => reject(req.error);
      req.onblocked = () => reject(new Error('Database blocked by another tab'));
    });
  }

  function run(store, mode, fn) {
    return new Promise((resolve, reject) => {
      const tx = db.transaction(store, mode);
      const req = fn(tx.objectStore(store));
      tx.oncomplete = () => resolve(req ? req.result : undefined);
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error || new Error('Transaction aborted'));
    });
  }

  const onErr = (e) => {
    console.error(e);
    if (typeof toast === 'function') toast(L('Could not save: {err}. Storage may be full.', { err: (e && e.message) || e }), { tone: 'bad', timeout: 8000 });
  };

  return {
    open,
    all: (s) => run(s, 'readonly', (os) => os.getAll()),
    keys: (s) => run(s, 'readonly', (os) => os.getAllKeys()),
    get: (s, id) => run(s, 'readonly', (os) => os.get(id)),
    put: (s, rec) => run(s, 'readwrite', (os) => os.put(rec)).catch(onErr),
    del: (s, id) => run(s, 'readwrite', (os) => os.delete(id)).catch(onErr),
  };
})();

/* Uploaded files: blobs stored in IndexedDB, object URLs cached for display. */
const Files = (() => {
  const urls = new Map();
  const metaCache = new Map();

  /* rel: where the file goes inside the project's folder on disk (e.g. 'Attachments/x.pdf').
     The browser copy is stored at once; the copy in the data folder follows in the background. */
  async function add(file, rel) {
    const rec = { id: U.uid(), name: file.name || 'file', type: file.type || '', size: file.size, blob: file, added: Date.now() };
    await DB.put('files', rec);
    metaCache.set(rec.id, { name: rec.name, type: rec.type, size: rec.size });
    Disk.storeFile(rec, rel, Canvas.boardId).then(async (path) => {
      if (!path) return;
      const cur = await DB.get('files', rec.id);
      if (cur) { await DB.put('files', { ...cur, disk: path }); Sync.fileMeta({ ...cur, disk: path }); Disk.changed(); }
    });
    return rec;
  }
  /* The data folder's copy wins (it may have been edited in Word or Excel); else the browser copy */
  async function get(id) {
    if (!id) return null;
    const rec = await DB.get('files', id);
    if (!rec) return null;
    if (rec.disk && Disk.isOn()) { const f = await Disk.readFile(rec.disk); if (f) return { ...rec, blob: f, size: f.size }; }
    return rec.blob ? rec : null;
  }
  async function url(id) {
    if (!id) return null;
    if (urls.has(id)) return urls.get(id);
    const rec = await get(id);
    if (!rec) return null;
    const u = URL.createObjectURL(rec.blob);
    urls.set(id, u);
    metaCache.set(id, { name: rec.name, type: rec.type, size: rec.size });
    return u;
  }
  async function meta(id) {
    if (metaCache.has(id)) return metaCache.get(id);
    const rec = await DB.get('files', id);
    if (!rec) return null;
    const m = { name: rec.name, type: rec.type, size: rec.size };
    metaCache.set(id, m);
    return m;
  }
  async function open(id) {
    const u = await url(id); const m = await meta(id);
    if (!u) return toast(L('File not found'), { tone: 'bad' });
    if (m && U.safePreview(m.type)) window.open(u, '_blank');
    else U.download(m ? m.name : 'file', (await get(id)).blob);
  }
  async function download(id) { const r = await get(id); if (r) U.download(r.name, r.blob); }

  /* Fill <img data-file> / [data-filemeta] placeholders inside a node. */
  function hydrate(root) {
    for (const img of root.querySelectorAll('img[data-file]')) {
      const id = img.dataset.file;
      if (urls.has(id)) img.src = urls.get(id);
      else url(id).then((u) => { if (u) img.src = u; });
    }
    for (const n of root.querySelectorAll('[data-filemeta]')) {
      meta(n.dataset.filemeta).then((m) => {
        if (!m) { n.textContent = 'missing file'; return; }
        n.innerHTML = `<b>${U.esc(m.name)}</b><span class="muted"> · ${U.fmtBytes(m.size)}</span>`;
      });
    }
    for (const n of root.querySelectorAll('[data-fileicon]')) {
      meta(n.dataset.fileicon).then((m) => { if (m) { n.textContent = iconFor(m.name, m.type); n.dataset.kind = U.fileKind(m.name, m.type); } });
    }
  }

  /* Files no card uses any more (runs at startup). With a data folder the file stays where it is
     (a colleague may still undo the delete); only this browser's own copy is dropped. Without a data
     folder the browser copy is removed. */
  async function gc(referenced) {
    const keys = await DB.keys('files');
    for (const k of keys) {
      if (referenced.has(k)) continue;
      const rec = await DB.get('files', k);
      if (rec && rec.disk) { if (rec.blob) await DB.put('files', { ...rec, blob: null }); continue; }
      await DB.del('files', k);
    }
  }

  function isImage(file) { return /^image\//.test(file.type || ''); }
  const iconFor = (name, type) => U.extLabel(name, type);

  return { add, get, url, meta, open, download, hydrate, gc, isImage, iconFor };
})();
