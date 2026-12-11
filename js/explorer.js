/* The Folder tile is a small file explorer on the canvas.
   Two kinds of tile:
   - it.dir set: a real folder inside the data folder (Files/<project>/<folder>). It is listed live from
     disk, so files edited in Word or added in Windows Explorer show up.
   - it.files: files kept in the browser (no data folder chosen yet).
   Opener starts Word, Excel etc. on a file in the data folder through the small "pfr:" helper
   (tools/Install file opener.cmd), because a web page cannot start programs by itself. */
'use strict';

const Opener = (() => {
  const KEY = 'pfr-opener';
  const ready = () => Companion.on || localStorage.getItem(KEY) === '1';
  const APPS = [
    [/\.(docx?|docm|dotx?|rtf|odt)$/i, 'Word'], [/\.(xlsx?|xlsm|xlsb|xltx|csv|ods)$/i, 'Excel'],
    [/\.(pptx?|pptm|ppsx|odp)$/i, 'PowerPoint'], [/\.vsdx?$/i, 'Visio'], [/\.mpp$/i, 'Project'], [/\.(msg|eml)$/i, 'Outlook'],
  ];
  const appFor = (name) => { const a = APPS.find(([re]) => re.test(name)); return a ? a[1] : null; };
  const editLabel = (name) => { const a = appFor(name); return a ? L('Edit in {app}', { app: a }) : L('Open in its program'); };

  function launch(action, path) {
    if (Companion.on) return Companion.open(path, action);
    const a = document.createElement('a');
    a.href = 'pfr:' + action + '/' + encodeURIComponent(path);
    document.body.appendChild(a); a.click(); a.remove();
  }

  /* path: relative to the data folder. action: open (file in its program, folder in Explorer) | show (select in Explorer).
     fallback: what to do instead when the helper is not set up (e.g. open a copy in the browser). */
  function open(path, action = 'open', fallback) {
    if (!Disk.isOn()) {
      toast(L('The data folder is not connected.'), { tone: 'bad', actions: [{ label: L('Connect'), primary: true, fn: () => Disk.reconnect() }] });
      return false;
    }
    if (!ready()) { setup(() => launch(action, path), fallback); return false; }
    launch(action, path);
    return true;
  }

  /* The folder index.html is in, as a Windows path (when the app is opened as a local file) */
  function appFolder() {
    if (location.protocol !== 'file:') return '';
    let p = decodeURIComponent(location.pathname).replace(/\/[^/]*$/, '');
    if (/^\/[A-Za-z]:/.test(p)) p = p.slice(1);
    return p.replace(/\//g, '\\');
  }

  function setup(then, fallback) {
    const dir = appFolder();
    const tools = (dir ? dir + '\\' : '') + 'tools';
    const m = App.modal(`<h2>${U.esc(L('Open files in Word, Excel and other programs'))}</h2>
      <p>${U.esc(L('A web page cannot start Word by itself. A small helper does it for P-FR. Set it up once on this computer:'))}</p>
      <ol class="steps">
        <li>${U.esc(L('In Windows Explorer, open this folder:'))}<div class="pathbox"><code>${U.esc(tools)}</code><button class="btn xs" data-a="copy">${U.esc(L('Copy'))}</button></div></li>
        <li>${U.esc(L('Double-click “Install file opener.cmd”. When it asks, choose your data folder “{name}”.', { name: Disk.name || L('Data folder') }))}</li>
        <li>${U.esc(L('Come back and click “It is installed”. The first time, Chrome asks whether to open the link: tick “Always allow” if it is offered, then click Open.'))}</li>
      </ol>
      <p class="muted small">${U.esc(L('The helper only opens files inside your data folder and never runs programs (.exe, .bat and similar). No administrator rights are needed. To remove it, run “Uninstall file opener.cmd”.'))}</p>
      <div class="modal-foot">${fallback ? `<button class="btn ghost" data-a="fb">${U.esc(L('Open a copy instead'))}</button>` : ''}<span class="spacer"></span><button class="btn ghost" data-a="c">${U.esc(L('Not now'))}</button><button class="btn primary" data-a="ok">${U.esc(L('It is installed'))}</button></div>`);
    const q = (a) => m.el.querySelector(`[data-a=${a}]`);
    q('copy').onclick = () => { navigator.clipboard && navigator.clipboard.writeText(tools).then(() => toast(L('Copied'))); };
    q('c').onclick = m.close;
    if (q('fb')) q('fb').onclick = () => { m.close(); fallback(); };
    q('ok').onclick = () => { localStorage.setItem(KEY, '1'); m.close(); if (then) then(); };
  }

  const reset = () => localStorage.removeItem(KEY);
  return { ready, open, setup, reset, appFor, editLabel };
})();

const Explorer = (() => {
  const esc = U.esc;
  const S = new Map();   // item id -> { cwd, sel, rows, err, busy, anchor }
  const st = (id) => { let s = S.get(id); if (!s) S.set(id, (s = { cwd: '', sel: new Set(), rows: null, err: '', busy: null, anchor: null })); return s; };
  const join = (...p) => p.filter(Boolean).join('/');
  const parent = (p) => (p.includes('/') ? p.slice(0, p.lastIndexOf('/')) : '');
  const isDisk = (it) => !!it.dir;
  const cmp = (a, b) => (b.dir - a.dir) || a.name.localeCompare(b.name, LOCALE, { numeric: true, sensitivity: 'base' });
  const boxOf = (id) => document.querySelector(`.card[data-id="${CSS.escape(id)}"] .fx`);
  const BAD_NAME = /[\\/:*?"<>|]/;
  const fmtWhen = (t) => new Date(t).toLocaleString(LOCALE, { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });

  /* ---------- reading ---------- */
  function listRows(it, sub) {
    let node = U.fileTree(it.files || []);
    for (const part of sub ? sub.split('/') : []) { node = node.dirs.get(part); if (!node) return null; }
    return [...node.dirs.values()].map((d) => ({ name: d.name, path: d.path, dir: true, count: d.count }))
      .concat(node.files.map((f) => ({ name: U.baseName(f.path), path: f.path, dir: false, size: f.size, modified: f.added, type: f.type, fid: f.id })))
      .sort(cmp);
  }

  async function load(id) {
    const it = Store.item(id); if (!it) return;
    const s = st(id);
    if (!isDisk(it)) {
      s.rows = listRows(it, s.cwd);
      if (!s.rows) { s.cwd = ''; s.rows = listRows(it, ''); }
      s.err = '';
    } else if (!Disk.isOn()) {
      s.rows = null; s.err = 'offline';
    } else {
      try {
        s.rows = (await Disk.list(join(it.dir, s.cwd))).map((r) => ({ ...r, path: join(s.cwd, r.name) })).sort(cmp);
        s.err = '';
      } catch (e) {
        if (s.cwd) { s.cwd = ''; return load(id); }   // the subfolder is gone: back to the top
        s.rows = null; s.err = 'missing';
      }
    }
    if (s.rows) { const have = new Set(s.rows.map((r) => r.path)); for (const p of [...s.sel]) if (!have.has(p)) s.sel.delete(p); }
    paint(id);
  }

  const rowOf = (id, path) => (st(id).rows || []).find((r) => r.path === path);

  /* Every file under the given paths: [{ rel, file }]; folders keep their name as the top level */
  async function collect(it, paths) {
    const out = [];
    for (const p of paths) {
      const top = p ? U.baseName(p) : (it.title || L('Files'));
      if (isDisk(it)) {
        const full = join(it.dir, p);
        const kind = await Disk.kindOf(full);
        if (kind === 'dir') for (const f of await Disk.walk(full)) out.push({ rel: top + '/' + f.rel, file: f.file });
        else if (kind === 'file') { const f = await Disk.readFile(full); if (f) out.push({ rel: top, file: f }); }
      } else {
        for (const f of it.files || []) {
          let rel = null;
          if (!p) rel = top + '/' + f.path;
          else if (f.path === p) rel = top;
          else if (f.path.startsWith(p + '/')) rel = top + '/' + f.path.slice(p.length + 1);
          if (rel == null) continue;
          const rec = await Files.get(f.id);
          if (rec) out.push({ rel, file: rec.blob, date: f.added });
        }
      }
    }
    return out;
  }

  async function blobOf(it, path) {
    if (isDisk(it)) return Disk.readFile(join(it.dir, path));
    const f = (it.files || []).find((x) => x.path === path);
    const rec = f && await Files.get(f.id);
    return rec ? rec.blob : null;
  }

  /* ---------- painting ---------- */
  function rowHtml(r, s) {
    return `<div class="fx-row${s.sel.has(r.path) ? ' sel' : ''}" data-p="${esc(r.path)}"${r.dir ? ' data-d="1"' : ''} title="${esc(r.name)}">`
      + `<span class="fx-ic">${r.dir ? U.icon('folder') : `<span class="ext">${esc(U.extLabel(r.name, r.type))}</span>`}</span>`
      + `<span class="nm">${esc(r.name)}</span>`
      + `<span class="sz">${r.dir ? (r.count != null ? esc(L(r.count === 1 ? '1 file' : '{n} files', { n: r.count })) : '') : esc(U.fmtBytes(r.size || 0))}</span>`
      + `<span class="dt">${r.modified ? esc(fmtWhen(r.modified)) : ''}</span>`
      + (r.dir ? '<span class="fx-e"></span>' : `<button class="fx-e" data-fx="edit" title="${esc(Opener.editLabel(r.name))}">${U.icon('edit')}</button>`)
      + '</div>';
  }

  function statusHtml(it, s) {
    const bits = [];
    if (s.rows) {
      const files = s.rows.filter((r) => !r.dir);
      bits.push(L(s.rows.length === 1 ? '1 item' : '{n} items', { n: s.rows.length }));
      if (files.length) bits.push(U.fmtBytes(files.reduce((k, r) => k + (r.size || 0), 0)));
      if (s.sel.size > 1) bits.push(L('{n} selected', { n: s.sel.size }));
    }
    const busy = s.busy ? `<span class="fx-busy">${esc(L('Copying {done} / {total}…', { done: s.busy.done, total: s.busy.total }))}</span>` : '';
    const where = isDisk(it) ? '' : `<span class="fx-where" title="${esc(L('These files are kept in this browser. Choose a data folder to keep them as normal files you can edit.'))}">${esc(L('in this browser'))}</span>`;
    return esc(bits.join(' · ')) + busy + where;
  }

  function html(it, s) {
    const disk = isDisk(it);
    const crumbs = [`<a data-go="">${esc(it.title || L('Folder'))}</a>`];
    let acc = '';
    for (const part of s.cwd ? s.cwd.split('/') : []) { acc = join(acc, part); crumbs.push(`<a data-go="${esc(acc)}">${esc(part)}</a>`); }
    const btn = (a, icon, title, off) => `<button class="fx-b" data-fx="${a}" title="${esc(title)}"${off ? ' disabled' : ''}>${U.icon(icon)}</button>`;
    let body;
    if (s.err === 'offline') body = `<div class="fx-msg">${esc(L('The data folder is not connected.'))} <button class="btn xs primary" data-fx="connect">${esc(L('Connect'))}</button></div>`;
    else if (s.err === 'missing') body = `<div class="fx-msg">${esc(L('This folder is no longer in the data folder: {path}', { path: it.dir }))}</div>`;
    else if (!s.rows) body = `<div class="fx-msg muted">${esc(L('Loading…'))}</div>`;
    else if (!s.rows.length) body = `<div class="fx-msg muted">${esc(L(s.cwd ? 'This folder is empty' : 'Drop files or folders here'))}</div>`;
    else body = s.rows.map((r) => rowHtml(r, s)).join('');
    return `<div class="fx-bar">${btn('up', 'up', L('Up one level'), !s.cwd)}<div class="fx-crumbs">${crumbs.join('<span class="sep">/</span>')}</div>`
      + (disk ? btn('newdir', 'newfolder', L('New folder')) : '') + btn('add', 'upload', L('Add files or a folder'))
      + btn('zip', 'download', L('Export as ZIP…')) + (disk ? btn('reveal', 'external', L('Open in Windows Explorer')) + btn('refresh', 'refresh', L('Refresh')) : '')
      + `</div><div class="fx-cols"><span class="nm">${esc(L('Name'))}</span><span class="sz">${esc(L('Size'))}</span><span class="dt">${esc(L('Modified'))}</span><span class="fx-e"></span></div>`
      + `<div class="fx-list" tabindex="0">${body}</div><div class="fx-status">${statusHtml(it, s)}</div>`;
  }

  function paint(id) {
    const box = boxOf(id); const it = Store.item(id);
    if (!box || !it) return;
    const list = box.querySelector('.fx-list');
    const top = list ? list.scrollTop : 0;
    const focused = list && document.activeElement === list;
    box.innerHTML = html(it, st(id));
    const nl = box.querySelector('.fx-list');
    nl.scrollTop = top;
    if (focused) nl.focus({ preventScroll: true });
  }
  function paintSel(id) {
    const box = boxOf(id); if (!box) return;
    const s = st(id);
    box.querySelectorAll('.fx-row').forEach((r) => r.classList.toggle('sel', s.sel.has(r.dataset.p)));
    const it = Store.item(id); const sb = box.querySelector('.fx-status');
    if (sb && it) sb.innerHTML = statusHtml(it, s);
  }

  /* Called by the canvas each time the card is drawn */
  function mount(cardEl, it) {
    const box = cardEl.querySelector('.fx'); if (!box) return;
    const s = st(it.id);
    box.innerHTML = html(it, s);
    bind(box, it.id);
    load(it.id);
  }

  /* ---------- interaction ---------- */
  function bind(box, id) {
    box.addEventListener('click', (e) => {
      const b = e.target.closest('[data-fx]');
      const row = e.target.closest('.fx-row');
      if (b && !b.disabled) { e.stopPropagation(); return action(id, b.dataset.fx, e, row && row.dataset.p); }
      const go = e.target.closest('[data-go]');
      if (go) { e.stopPropagation(); return cd(id, go.dataset.go); }
      if (row) { e.stopPropagation(); return select(id, row.dataset.p, e); }
      if (e.target.closest('.fx-list')) { const s = st(id); if (s.sel.size) { s.sel.clear(); paintSel(id); } }
    });
    box.addEventListener('dblclick', (e) => {
      e.stopPropagation();
      const row = e.target.closest('.fx-row');
      if (row && !e.target.closest('[data-fx]')) openRow(id, row.dataset.p);
    });
    box.addEventListener('contextmenu', (e) => {
      if (!e.target.closest('.fx-list')) return;
      e.preventDefault(); e.stopPropagation();
      const row = e.target.closest('.fx-row');
      rowMenu(id, e, row ? row.dataset.p : null);
    });
    box.addEventListener('keydown', (e) => {
      if (!e.target.closest('.fx-list')) return;
      if ((e.ctrlKey || e.metaKey) && /^[zyc]$/i.test(e.key)) return;   // undo / redo / copy stay global
      const s = st(id);
      const rows = s.rows || [];
      const cur = [...s.sel].pop();
      const idx = rows.findIndex((r) => r.path === cur);
      let handled = true;
      if (e.key === 'Enter' && cur) openRow(id, cur);
      else if (e.key === 'Backspace') { if (s.cwd) cd(id, parent(s.cwd)); }
      else if (e.key === 'Delete' && s.sel.size) deleteRows(id, [...s.sel]);
      else if (e.key === 'F2' && cur) renameRow(id, cur);
      else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'a') { s.sel = new Set(rows.map((r) => r.path)); paintSel(id); }
      else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        const n = Math.max(0, Math.min(rows.length - 1, idx + (e.key === 'ArrowDown' ? 1 : -1)));
        if (rows[n]) { s.sel = new Set([rows[n].path]); s.anchor = rows[n].path; paintSel(id); scrollTo(id, rows[n].path); }
      } else if (e.key === 'Escape') { e.target.blur(); s.sel.clear(); paintSel(id); }
      else handled = !e.ctrlKey && !e.metaKey && !e.altKey;   // letters must not trigger the canvas shortcuts
      if (handled) { e.stopPropagation(); if (e.key !== 'Escape' && e.key.length > 1) e.preventDefault(); }
    });
  }

  function scrollTo(id, path) {
    const box = boxOf(id); const el = box && box.querySelector(`.fx-row[data-p="${CSS.escape(path)}"]`);
    if (el) el.scrollIntoView({ block: 'nearest' });
  }

  function select(id, path, e) {
    const s = st(id);
    const rows = s.rows || [];
    if (e.shiftKey && s.anchor) {
      const a = rows.findIndex((r) => r.path === s.anchor), b = rows.findIndex((r) => r.path === path);
      if (a >= 0 && b >= 0) s.sel = new Set(rows.slice(Math.min(a, b), Math.max(a, b) + 1).map((r) => r.path));
    } else if (e.ctrlKey || e.metaKey) { s.sel.has(path) ? s.sel.delete(path) : s.sel.add(path); s.anchor = path; }
    else { s.sel = new Set([path]); s.anchor = path; }
    paintSel(id);
    const box = boxOf(id); const list = box && box.querySelector('.fx-list');
    if (list) list.focus({ preventScroll: true });
  }

  function cd(id, path) {
    const s = st(id);
    s.cwd = path || ''; s.sel.clear(); s.anchor = null; s.rows = null;
    paint(id); load(id);
  }

  function action(id, a, e, path) {
    const it = Store.item(id); if (!it) return;
    const s = st(id);
    switch (a) {
      case 'up': cd(id, parent(s.cwd)); break;
      case 'refresh': load(id); break;
      case 'newdir': newFolder(id); break;
      case 'add': App.menu(e.clientX, e.clientY, [{ label: L('Add files…'), fn: () => pick(id, 'files') }, { label: L('Add folder…'), fn: () => pick(id, 'folder') }]); break;
      case 'zip': exportZip(id, s.sel.size ? [...s.sel] : [s.cwd]); break;
      case 'reveal': Opener.open(join(it.dir, s.cwd), 'open'); break;
      case 'connect': Disk.reconnect(); break;
      case 'edit': if (path) openRow(id, path, 'edit'); break;
    }
  }

  /* Double-click / Enter / Edit: folders open in the tile, files in their program */
  async function openRow(id, path, how = 'auto') {
    const it = Store.item(id); if (!it) return;
    const r = rowOf(id, path);
    if (r && r.dir) return cd(id, path);
    if (how === 'copy') return openCopy(it, path);
    if (isDisk(it)) return Opener.open(join(it.dir, path), 'open', () => openCopy(it, path));
    // Browser-only tile: its files may still have a copy in the data folder
    const f = (it.files || []).find((x) => x.path === path);
    const rec = f && await DB.get('files', f.id);
    if (rec && rec.disk && Disk.isOn()) return Opener.open(rec.disk, 'open', () => openCopy(it, path));
    if (how === 'edit') {
      toast(L('To edit files in Word or Excel, choose a data folder first: the files are then kept there as normal files.'), {
        timeout: 9000, actions: [{ label: L('Choose a data folder…'), primary: true, fn: () => App.dataFolderModal() }],
      });
    }
    return openCopy(it, path);
  }

  /* A copy in the browser: PDFs, pictures and text open in a tab, other files download */
  async function openCopy(it, path) {
    const blob = await blobOf(it, path);
    if (!blob) return toast(L('File not found'), { tone: 'bad' });
    const name = U.baseName(path);
    const type = blob.type || (rowOf(it.id, path) || {}).type || '';
    if (U.safePreview(type) || /\.pdf$/i.test(name)) {
      const typed = blob.type ? blob : new Blob([blob], { type: /\.pdf$/i.test(name) ? 'application/pdf' : type });
      const u = URL.createObjectURL(typed);
      window.open(u, '_blank');
      setTimeout(() => URL.revokeObjectURL(u), 60000);
    } else U.download(name, blob);
  }

  async function download(id, path) {
    const it = Store.item(id); const blob = it && await blobOf(it, path);
    if (blob) U.download(U.baseName(path), blob); else toast(L('File not found'), { tone: 'bad' });
  }

  function rowMenu(id, e, path) {
    const it = Store.item(id); if (!it) return;
    const s = st(id);
    const disk = isDisk(it);
    if (path && !s.sel.has(path)) { s.sel = new Set([path]); s.anchor = path; paintSel(id); }
    const sel = [...s.sel];
    const r = path && rowOf(id, path);
    let items;
    if (!path) {
      items = [
        ...(disk ? [{ label: L('New folder…'), fn: () => newFolder(id) }] : []),
        { label: L('Add files…'), fn: () => pick(id, 'files') },
        { label: L('Add folder…'), fn: () => pick(id, 'folder') },
        { sep: true },
        { label: L('Export this folder as ZIP…'), fn: () => exportZip(id, [s.cwd]) },
        ...(disk ? [{ label: L('Open in Windows Explorer'), fn: () => Opener.open(join(it.dir, s.cwd), 'open') }, { label: L('Refresh'), fn: () => load(id) }] : []),
      ];
    } else if (sel.length > 1) {
      items = [
        { label: L('Export {n} items as ZIP…', { n: sel.length }), fn: () => exportZip(id, sel) },
        { sep: true },
        { label: L('Delete {n} items…', { n: sel.length }), danger: true, fn: () => deleteRows(id, sel) },
      ];
    } else if (r && r.dir) {
      items = [
        { label: L('Open|verb'), fn: () => cd(id, path) },
        ...(disk ? [{ label: L('Open in Windows Explorer'), fn: () => Opener.open(join(it.dir, path), 'open') }] : []),
        { label: L('Export as ZIP…'), fn: () => exportZip(id, [path]) },
        { sep: true },
        { label: L('Rename…'), key: 'F2', fn: () => renameRow(id, path) },
        { label: L('Delete…'), key: 'Del', danger: true, fn: () => deleteRows(id, [path]) },
      ];
    } else {
      items = [
        { html: `<b>${esc(Opener.editLabel(U.baseName(path)))}</b>`, key: 'Enter', fn: () => openRow(id, path, 'edit') },
        { label: L('Open a copy in the browser'), fn: () => openCopy(it, path) },
        ...(disk ? [{ label: L('Show in Windows Explorer'), fn: () => Opener.open(join(it.dir, path), 'show') }] : []),
        { sep: true },
        { label: L('Download'), fn: () => download(id, path) },
        { label: L('Export as ZIP…'), fn: () => exportZip(id, [path]) },
        { sep: true },
        { label: L('Rename…'), key: 'F2', fn: () => renameRow(id, path) },
        { label: L('Delete…'), key: 'Del', danger: true, fn: () => deleteRows(id, [path]) },
      ];
    }
    App.menu(e.clientX, e.clientY, items);
  }

  /* ---------- changes ---------- */
  async function pick(id, kind) {
    const it = Store.item(id);
    if (kind === 'folder' && Companion.on && it && isDisk(it) && Disk.isOn()) {
      const r = await Companion.pickFolder(L('Add folder…'));
      if (r) await importInto(id, r.abs, r.name);
      return;
    }
    const groups = kind === 'folder' ? App.groupsFromPicked(await App.folderPicker()) : [{ name: null, files: (await App.filePicker(true)).map((f) => ({ file: f, path: f.name })) }];
    if (groups.reduce((n, g) => n + g.files.length, 0)) addGroups(id, groups);
  }

  /* Companion: Windows copies a folder (by its real path) into the folder the tile is showing */
  async function importInto(id, abs, name) {
    const it = Store.item(id);
    if (!it || !isDisk(it) || !Disk.isOn()) return;
    const job = await Companion.api('import', { abs, dest: join(it.dir, st(id).cwd, Zip.clean(name)) }).catch((e) => { toast(String(e.message || e), { tone: 'bad' }); return null; });
    if (job) trackJob(id, job.job);
  }

  /* Dropped or picked files go into the folder the tile is showing */
  async function addGroups(id, groups, sub) {
    const it = Store.item(id); if (!it) return;
    const s = st(id);
    if (sub == null) sub = s.cwd;
    if (!isDisk(it)) return App.addGroupsToFolder(id, groups, sub);
    if (!Disk.isOn()) return toast(L('The data folder is not connected.'), { tone: 'bad', actions: [{ label: L('Connect'), primary: true, fn: () => Disk.reconnect().then(() => { if (Disk.isOn()) addGroups(id, groups, sub); }) }] });
    const base = join(it.dir, sub);
    const jobs = [];
    for (const g of groups) {
      if (g.name) {
        const top = await Disk.newDir(join(base, g.name));   // "Drawings (2)" when the name is taken
        for (const f of g.files) jobs.push(Disk.copy(join(top, f.path), f.file, false));
      } else for (const f of g.files) jobs.push(Disk.copy(join(base, f.file.name || U.baseName(f.path)), f.file, true));
    }
    track(id, jobs);
  }

  /* Show copy progress on the tile and refresh its list as files arrive */
  function track(id, jobs) {
    if (!jobs.length) return;
    const s = st(id);
    s.busy = s.busy || { done: 0, total: 0, ok: 0 };
    s.busy.total += jobs.length;
    paint(id);
    let last = Date.now();
    for (const j of jobs) {
      j.then((p) => {
        const b = s.busy; if (!b) return;
        b.done++; if (p) b.ok++;
        if (b.done >= b.total) {
          s.busy = null;
          const it = Store.item(id);
          if (b.ok) toast(L(b.ok === 1 ? 'Copied 1 file into “{name}”' : 'Copied {n} files into “{name}”', { n: b.ok, name: it ? it.title : '' }));
          load(id);
        } else if (Date.now() - last > 600) { last = Date.now(); load(id); }
        else { const box = boxOf(id); const sb = box && box.querySelector('.fx-status'); const it = Store.item(id); if (sb && it) sb.innerHTML = statusHtml(it, s); }
      });
    }
  }

  /* A copy done by the companion (Windows speed): show its progress on the tile */
  function trackJob(id, jobId) {
    const s = st(id);
    const poll = async () => {
      let j;
      try { j = await Companion.api('job', { id: jobId }); } catch (e) { s.busy = null; return load(id); }
      s.busy = { done: j.done, total: Math.max(j.total, j.done), ok: j.done - j.failed.length };
      if (j.finished) {
        s.busy = null;
        const it = Store.item(id);
        if (j.failed.length) toast(L('{n} files could not be copied to the data folder: {names}', { n: j.failed.length, names: j.failed.slice(0, 3).join('; ') }), { tone: 'bad', timeout: 12000 });
        toast(L(j.done - j.failed.length === 1 ? 'Copied 1 file into “{name}”' : 'Copied {n} files into “{name}”', { n: j.done - j.failed.length, name: it ? it.title : '' }));
        return load(id);
      }
      load(id);
      setTimeout(poll, 800);
    };
    s.busy = { done: 0, total: 0, ok: 0 };
    paint(id);
    poll();
  }

  async function newFolder(id) {
    const it = Store.item(id); if (!it || !isDisk(it)) return;
    const name = await App.askText(L('New folder'), L('New folder'), L('Create'));
    if (!name) return;
    if (BAD_NAME.test(name)) return toast(L('A name cannot contain \\ / : * ? " < > |'), { tone: 'bad' });
    const s = st(id);
    const path = join(it.dir, s.cwd, name.trim());
    if (await Disk.kindOf(path)) return toast(L('“{name}” already exists here', { name }), { tone: 'bad' });
    try { await Disk.dirHandle(path, true); } catch (e) { return toast(String(e.message || e), { tone: 'bad' }); }
    s.sel = new Set([join(s.cwd, name.trim())]);
    load(id);
  }

  async function renameRow(id, path) {
    const it = Store.item(id); if (!it) return;
    const old = U.baseName(path);
    const name = (await App.askText(L('Rename'), old, L('Rename')) || '').trim();
    if (!name || name === old) return;
    if (BAD_NAME.test(name)) return toast(L('A name cannot contain \\ / : * ? " < > |'), { tone: 'bad' });
    const s = st(id);
    const to = join(parent(path), name);
    if (isDisk(it)) {
      try { await Disk.rename(join(it.dir, path), name); } catch (e) { return toast(String(e.message || e), { tone: 'bad' }); }
    } else {
      const files = it.files || [];
      if (files.some((f) => f.path === to || f.path.startsWith(to + '/'))) return toast(L('“{name}” already exists here', { name }), { tone: 'bad' });
      Store.update('items', id, { files: files.map((f) => (f.path === path ? { ...f, path: to } : f.path.startsWith(path + '/') ? { ...f, path: to + f.path.slice(path.length) } : f)) }, { label: 'Rename' });
    }
    s.sel = new Set([to]); s.anchor = to;
    load(id);
  }

  function deleteRows(id, paths) {
    const it = Store.item(id); if (!it || !paths.length) return;
    const disk = isDisk(it);
    const what = paths.length === 1 ? `“${U.baseName(paths[0])}”` : L('{n} items', { n: paths.length });
    App.confirmModal(L('Delete {what}?', { what }),
      disk ? L('It is moved to the “P-FR deleted” folder inside your data folder, so you can still get it back in Windows Explorer.') : L('It is removed from this tile.'),
      L('Delete'), async () => {
        const s = st(id);
        if (disk) {
          let n = 0;
          for (const p of paths) { try { if (await Disk.trash(join(it.dir, p))) n++; } catch (e) { toast(String(e.message || e), { tone: 'bad' }); } }
          if (n) toast(L(n === 1 ? 'Moved 1 item to “P-FR deleted”' : 'Moved {n} items to “P-FR deleted”', { n }));
        } else {
          const gone = (f) => paths.some((p) => f.path === p || f.path.startsWith(p + '/'));
          Store.update('items', id, { files: (it.files || []).filter((f) => !gone(f)) }, { label: 'Remove file' });
        }
        s.sel.clear();
        load(id);
      });
  }

  /* ZIP of the given paths ('' = the whole tile), saved where the user picks */
  async function exportZip(id, paths) {
    const it = Store.item(id); if (!it) return;
    const s = st(id);
    const name = (paths.length === 1 ? (paths[0] ? U.baseName(paths[0]).replace(/\.[^.]+$/, '') : it.title || L('Files')) : (s.cwd ? U.baseName(s.cwd) : it.title || L('Files'))) + '.zip';
    if (Companion.on && isDisk(it)) {
      const close = toast(L('Preparing ZIP…'), { timeout: 0 });
      try {
        const r = await Companion.api('zip', { name: Zip.clean(name), items: paths.map((p) => ({ path: join(it.dir, p), top: p ? U.baseName(p) : (it.title || L('Files')) })) });
        if (r.cancel) return;
        if (!r.error) return toast(L('Saved “{name}” ({n} files)', { name: r.name, n: r.n }), { timeout: 6000 });
      } catch (e) { return toast(L('Could not create the ZIP: {err}', { err: e.message || e }), { tone: 'bad' }); } finally { close(); }
    }
    let fh = null;
    if (window.showSaveFilePicker) {
      try { fh = await window.showSaveFilePicker({ suggestedName: Zip.clean(name), id: 'pfr-zip', types: [{ description: L('ZIP archive'), accept: { 'application/zip': ['.zip'] } }] }); }
      catch (e) { if (e && e.name === 'AbortError') return; fh = null; }
    }
    const close = toast(L('Preparing ZIP…'), { timeout: 0 });
    try {
      const list = await collect(it, paths);
      if (!list.length) return toast(L('That folder is empty'));
      const zip = await Zip.build(list.map((f) => ({ path: f.rel, blob: f.file, date: f.date || f.file.lastModified })));
      if (fh) {
        const w = await fh.createWritable(); await w.write(zip); await w.close();
        toast(L('Saved “{name}” ({n} files)', { name: fh.name, n: list.length }), { timeout: 6000 });
      } else {
        U.download(Zip.clean(name), zip);
        toast(L('ZIP ready: {n} files. Open it in Windows Explorer or choose "Extract all".', { n: list.length }), { timeout: 6000 });
      }
    } catch (e) {
      console.error(e);
      toast(L('Could not create the ZIP: {err}', { err: e.message || e }), { tone: 'bad' });
    } finally { close(); }
  }

  /* Coming back from Word or Windows Explorer: show the current state of the folders */
  function refreshAll() {
    for (const el of document.querySelectorAll('.card.t-folder')) {
      const it = Store.item(el.dataset.id);
      if (it && isDisk(it)) load(it.id);
    }
  }

  /* Single file cards and attachments: edit the data folder's copy when there is one */
  async function openFile(fileId, how = 'auto') {
    const rec = fileId && await DB.get('files', fileId);
    if (rec && rec.disk && Disk.isOn() && (how === 'edit' || Opener.ready())) return Opener.open(rec.disk, 'open', () => Files.open(fileId));
    if (how === 'edit' && (!rec || !rec.disk)) toast(L('This file is only in the browser. Files added after choosing a data folder can be edited in their programs.'), { timeout: 7000 });
    return Files.open(fileId);
  }

  // Show a single file (a file or photo card, or an attachment) selected in Windows Explorer.
  async function revealFile(fileId) {
    const rec = fileId && await DB.get('files', fileId);
    if (rec && rec.disk && Disk.isOn()) return Opener.open(rec.disk, 'show');
    toast(L('This file is only in the browser, not in the data folder, so it cannot be shown in Windows Explorer.'), { timeout: 7000 });
  }

  return { mount, load, addGroups, importInto, track, trackJob, exportZip, pick, refreshAll, openFile, revealFile, cd, state: st };
})();
