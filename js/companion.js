/* Companion mode: the app was started by pfr.py (window.PFR_COMPANION is set by it).
   Files are then read and written by the companion with real Windows paths, so there are no
   browser permission prompts, copying runs at Windows speed and files open in their own programs.
   The folder "handles" below behave like Chrome's FileSystemDirectoryHandle, so disk.js works unchanged. */
'use strict';

const Companion = (() => {
  const C = window.PFR_COMPANION || null;
  const on = !!C;
  const H = () => ({ 'X-PFR-Token': C.token });
  const join = (...p) => p.filter(Boolean).join('/');
  const err = (name, msg) => Object.assign(new Error(msg || name), { name });

  async function api(op, body) {
    const r = await fetch('/api/' + op, { method: 'POST', headers: { ...H(), 'Content-Type': 'application/json' }, body: JSON.stringify(body || {}) });
    let j = {};
    try { j = await r.json(); } catch (e) { /* empty */ }
    if (!r.ok) throw err(j.name || 'Error', j.error || r.statusText);
    return j;
  }

  async function read(path, name) {
    const r = await fetch('/api/file?path=' + encodeURIComponent(path), { headers: H() });
    if (!r.ok) throw err(r.status === 404 ? 'NotFoundError' : 'Error', 'Cannot read ' + path);
    const b = await r.blob();
    return new File([b], name || path.split('/').pop(), { type: b.type, lastModified: Number(r.headers.get('X-Modified')) || Date.now() });
  }
  async function write(path, blob) {
    const r = await fetch('/api/file?path=' + encodeURIComponent(path), { method: 'PUT', headers: H(), body: blob });
    if (!r.ok) { let j = {}; try { j = await r.json(); } catch (e) { /* empty */ } throw err(j.name || 'Error', j.error || 'Cannot write ' + path); }
  }

  class RFile {
    constructor(path, name) { this.kind = 'file'; this.path = path; this.name = name; }
    getFile() { return read(this.path, this.name); }
    async createWritable() {
      const parts = []; const path = this.path;
      return { write: async (d) => { parts.push(d); }, close: async () => write(path, new Blob(parts)) };
    }
    async move(dir, name) { const dest = join(dir.path, name); await api('move', { src: this.path, dest }); this.path = dest; this.name = name; }
    async queryPermission() { return 'granted'; }
    async requestPermission() { return 'granted'; }
  }

  class RDir {
    constructor(path, name) { this.kind = 'directory'; this.path = path; this.name = name; }
    async getDirectoryHandle(name, o = {}) {
      const p = join(this.path, name);
      const { kind } = await api('stat', { path: p });
      if (kind === 'dir') return new RDir(p, name);
      if (kind) throw err('TypeMismatchError');
      if (!o.create) throw err('NotFoundError', 'Not found: ' + p);
      await api('mkdir', { path: p });
      return new RDir(p, name);
    }
    async getFileHandle(name, o = {}) {
      const p = join(this.path, name);
      const { kind } = await api('stat', { path: p });
      if (kind === 'file') return new RFile(p, name);
      if (kind) throw err('TypeMismatchError');
      if (!o.create) throw err('NotFoundError', 'Not found: ' + p);
      return new RFile(p, name);
    }
    async removeEntry(name, o = {}) { await api('remove', { path: join(this.path, name), recursive: !!o.recursive }); }
    async *values() {
      const { entries } = await api('list', { path: this.path });
      for (const e of entries) yield e.dir ? new RDir(join(this.path, e.name), e.name) : new RFile(join(this.path, e.name), e.name);
    }
    async resolve(h) {
      if (!h || !(h instanceof RDir || h instanceof RFile)) return null;
      if (!this.path) return h.path ? h.path.split('/') : [];
      return h.path === this.path ? [] : h.path.startsWith(this.path + '/') ? h.path.slice(this.path.length + 1).split('/') : null;
    }
    async move(dir, name) { const dest = join(dir.path, name); await api('move', { src: this.path, dest }); this.path = dest; this.name = name; }
    async queryPermission() { return 'granted'; }
    async requestPermission() { return 'granted'; }
  }

  /* The data folder as a handle (null when none is set) */
  async function rootHandle() {
    const c = await api('config');
    if (!c.root) return { handle: null, cfg: c };
    return { handle: new RDir('', c.name || c.root), cfg: c };
  }

  /* Windows folder dialog in the companion; falls back to typing the path when no dialog is available */
  async function chooseRoot() {
    let r = await api('choose-root');
    if (r.error === 'nodialog') {
      const path = await App.askText(L('Data folder'), '', L('OK'));
      if (!path) return null;
      try { r = await api('set-root', { path }); } catch (e) { toast(String(e.message || e), { tone: 'bad' }); return null; }
    }
    return r.cancel ? null : r;
  }

  async function pickFolder(title) {
    const r = await api('pick-folder', { title });
    if (r.error === 'nodialog') {
      const path = await App.askText(L('Folder to add (full path, e.g. D:\\Projects\\X12)'), '', L('Add'));
      if (!path) return null;
      try { return await api('pick-folder', { path }); } catch (e) { toast(String(e.message || e), { tone: 'bad' }); return null; }
    }
    return r.cancel ? null : r;
  }

  const open = (path, action = 'open') => api('open', { path, action }).catch((e) => toast(L('Could not open: {err}', { err: e.message || e }), { tone: 'bad' }));

  if (on) setInterval(() => { api('ping').catch(() => {}); }, 30000);   // keeps the companion running while the window is open

  return { on, api, read, write, rootHandle, chooseRoot, pickFolder, open, RDir, RFile };
})();
