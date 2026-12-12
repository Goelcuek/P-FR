/* Small helpers shared by every module. */
'use strict';

const U = {
  uid: () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8),

  esc: (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])),

  /* File types that may be shown in a browser tab. Web pages, SVG and XML could run code inside the app,
     so they are downloaded (or opened in their own program) instead. */
  safePreview: (type) => /^(image\/(png|jpe?g|gif|webp|bmp|avif|x-icon)|video\/|audio\/|application\/pdf$|text\/(plain|csv)\b)/i.test(String(type || '')),

  clone: (o) => (o == null ? o : structuredClone(o)),

  pad: (n) => String(n).padStart(2, '0'),

  dstr(d) { return `${d.getFullYear()}-${U.pad(d.getMonth() + 1)}-${U.pad(d.getDate())}`; },
  todayStr() { return U.dstr(new Date()); },
  pdate(s) {
    if (!s) return null;
    const [y, m, d] = String(s).slice(0, 10).split('-').map(Number);
    if (!y || !m || !d) return null;
    return new Date(y, m - 1, d);
  },
  addDays(s, n) { const d = U.pdate(s) || new Date(); d.setDate(d.getDate() + n); return U.dstr(d); },
  diffDays(a, b) { return Math.round((U.pdate(b) - U.pdate(a)) / 86400000); },
  daysUntil(s) { const d = U.pdate(s); if (!d) return null; return Math.round((d - U.pdate(U.todayStr())) / 86400000); },

  fmtDate(s, long) {
    const d = U.pdate(s); if (!d) return '';
    const o = { day: 'numeric', month: 'short' };
    if (long || d.getFullYear() !== new Date().getFullYear()) o.year = 'numeric';
    return d.toLocaleDateString(LOCALE, o);
  },
  fmtDT(v) {
    if (!v) return '';
    const d = typeof v === 'number' ? new Date(v) : new Date(v);
    if (isNaN(d)) return '';
    return d.toLocaleString(LOCALE, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
  },
  // The family a file belongs to, for colouring its badge the way people know it (Word blue, Excel green, PDF red…).
  fileKind(name, type) {
    const e = String(name || '').toLowerCase().split('.').pop();
    if (/^(docx?|docm|dotx|odt|rtf)$/.test(e)) return 'word';
    if (/^(xlsx?|xlsm|xlsb|csv|ods)$/.test(e)) return 'excel';
    if (/^(pptx?|pptm|odp)$/.test(e)) return 'ppt';
    if (e === 'pdf') return 'pdf';
    if (/^(dwg|dxf|step|stp|iges|igs|sldprt|sldasm|slddrw|ipt|iam|idw|catpart|catproduct|prt|x_t|stl|3mf)$/.test(e)) return 'cad';
    if (/^image\//.test(type || '') || /^(png|jpe?g|gif|bmp|webp|tiff?|heic|svg)$/.test(e)) return 'img';
    if (/^(zip|7z|rar|tar|gz)$/.test(e)) return 'zip';
    if (/^(msg|eml)$/.test(e)) return 'mail';
    return 'other';
  },
  fmtTime(v) { const d = new Date(v); return d.toLocaleTimeString(LOCALE, { hour: '2-digit', minute: '2-digit' }); },
  ago(ts) {
    if (!ts) return '';
    const s = (Date.now() - ts) / 1000;
    if (s < 60) return L('just now');
    if (s < 3600) return L('{n} min ago', { n: Math.floor(s / 60) });
    if (s < 86400) return L('{n} h ago', { n: Math.floor(s / 3600) });
    if (s < 86400 * 30) return L('{n} d ago', { n: Math.floor(s / 86400) });
    return new Date(ts).toLocaleDateString(LOCALE);
  },
  rel(s) {
    const n = U.daysUntil(s);
    if (n === null) return '';
    if (n === 0) return L('today');
    if (n === 1) return L('tomorrow');
    if (n === -1) return L('1 day late');
    return n < 0 ? L('{n} days late', { n: -n }) : L('in {n} days', { n });
  },
  /* datetime-local string for a Date */
  dtLocal(d) { return `${U.dstr(d)}T${U.pad(d.getHours())}:${U.pad(d.getMinutes())}`; },

  fmtBytes(b) {
    if (b == null) return '';
    const u = ['B', 'KB', 'MB', 'GB']; let i = 0;
    while (b >= 1024 && i < u.length - 1) { b /= 1024; i++; }
    return (i ? b.toFixed(1) : b) + ' ' + u[i];
  },
  fmtNum(v) {
    if (v == null || v === '' || isNaN(v)) return '–';
    const n = Number(v);
    return Math.abs(n) >= 1000 ? n.toLocaleString(LOCALE, { maximumFractionDigits: 0 }) : n.toLocaleString(LOCALE, { maximumFractionDigits: 2 });
  },

  /* Lower-case and drop accents so "is" finds "İş" and "sasi" finds "şasi". */
  fold: (s) => String(s ?? '').toLocaleLowerCase(LANG === 'tr' ? 'tr' : 'en').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/ı/g, 'i'),

  /* Nested tree from [{ path: 'a/b/c.pdf', ... }]: { dirs: Map(name -> node), files: [entry] }, sorted. */
  fileTree(files) {
    const root = { name: '', path: '', dirs: new Map(), files: [] };
    for (const f of files) {
      const parts = f.path.split('/');
      let node = root;
      for (const d of parts.slice(0, -1)) {
        if (!node.dirs.has(d)) node.dirs.set(d, { name: d, path: node.path ? node.path + '/' + d : d, dirs: new Map(), files: [] });
        node = node.dirs.get(d);
      }
      node.files.push(f);
    }
    const cmp = (a, b) => a.localeCompare(b, LOCALE, { numeric: true, sensitivity: 'base' });
    const sort = (n) => {
      n.dirs = new Map([...n.dirs.entries()].sort((a, b) => cmp(a[0], b[0])));
      n.files.sort((a, b) => cmp(a.path, b.path));
      n.dirs.forEach(sort);
      n.count = n.files.length + [...n.dirs.values()].reduce((k, d) => k + d.count, 0);
      n.size = n.files.reduce((k, f) => k + (f.size || 0), 0) + [...n.dirs.values()].reduce((k, d) => k + d.size, 0);
      n.folders = n.dirs.size + [...n.dirs.values()].reduce((k, d) => k + d.folders, 0);
    };
    sort(root);
    return root;
  },
  baseName: (p) => String(p).slice(String(p).lastIndexOf('/') + 1),

  debounce(fn, ms) { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; },

  initials(name) {
    const p = String(name || '').trim().split(/\s+/).filter(Boolean);
    if (!p.length) return '?';
    return (p[0][0] + (p.length > 1 ? p[p.length - 1][0] : (p[0][1] || ''))).toUpperCase();
  },
  hue(str) { let h = 0; for (const c of String(str)) h = (h * 31 + c.charCodeAt(0)) % 360; return h; },
  avatar(name, size) {
    if (!name) return '';
    return `<span class="avatar${size ? ' ' + size : ''}" title="${U.esc(name)}">${U.esc(U.initials(name))}</span>`;
  },

  /* Tiny markdown: headings, bold, italic, code, links, bullet + task lists. Input is escaped first. */
  md(text) {
    if (!text) return '';
    const inline = (s) => s
      .replace(/`([^`]+)`/g, '<code>$1</code>')
      .replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>')
      .replace(/(^|[^*])\*([^*\s][^*]*)\*/g, '$1<i>$2</i>')
      .replace(/(https?:\/\/[^\s<]+)/g, '<a href="$1" target="_blank" rel="noopener">$1</a>');
    const lines = U.esc(text).split('\n');
    let out = '', inList = false;
    for (const raw of lines) {
      const l = raw.trimEnd();
      const li = l.match(/^\s*[-*]\s+(.*)$/);
      if (li) {
        if (!inList) { out += '<ul>'; inList = true; }
        const t = li[1].replace(/^\[( |x)\]\s*/i, (m, x) => `<span class="mdchk${x.trim() ? ' on' : ''}"></span> `);
        out += `<li>${inline(t)}</li>`;
        continue;
      }
      if (inList) { out += '</ul>'; inList = false; }
      const hd = l.match(/^(#{1,3})\s+(.*)$/);
      if (hd) { out += `<div class="mdh mdh${hd[1].length}">${inline(hd[2])}</div>`; continue; }
      out += l ? `<div>${inline(l)}</div>` : '<div class="mdgap"></div>';
    }
    if (inList) out += '</ul>';
    return out;
  },

  plain(text, n = 140) {
    const s = String(text || '').replace(/[#*`>\-\[\]]/g, '').replace(/\s+/g, ' ').trim();
    return s.length > n ? s.slice(0, n - 1) + '…' : s;
  },

  el(html) { const t = document.createElement('template'); t.innerHTML = html.trim(); return t.content.firstElementChild; },
  $: (s, r = document) => r.querySelector(s),
  $$: (s, r = document) => Array.from(r.querySelectorAll(s)),

  download(name, data, mime = 'application/octet-stream') {
    const blob = data instanceof Blob ? data : new Blob([data], { type: mime });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = name;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  },

  blobToDataURL(blob) {
    return new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = () => rej(r.error); r.readAsDataURL(blob); });
  },
  async dataURLToBlob(url) { const r = await fetch(url); return r.blob(); },

  csvCell(v) { const s = String(v ?? ''); return /[",\n;]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; },
};

/* ---------- Toasts ---------- */
function toast(msg, opts = {}) {
  const root = U.$('#toasts');
  const t = U.el(`<div class="toast ${opts.tone || ''}"><div class="toast-msg">${opts.html ? msg : U.esc(msg)}</div><div class="toast-actions"></div></div>`);
  const acts = t.querySelector('.toast-actions');
  const close = () => { t.classList.add('out'); setTimeout(() => t.remove(), 250); };
  for (const a of opts.actions || []) {
    const b = U.el(`<button class="btn sm ${a.primary ? 'primary' : ''}">${U.esc(a.label)}</button>`);
    b.onclick = () => { close(); a.fn && a.fn(); };
    acts.appendChild(b);
  }
  if (!opts.actions || !opts.actions.length) acts.remove();
  t.addEventListener('dblclick', close);
  root.appendChild(t);
  const ms = opts.timeout === 0 ? 0 : (opts.timeout || 3500);
  if (ms) setTimeout(close, ms);
  return close;
}
