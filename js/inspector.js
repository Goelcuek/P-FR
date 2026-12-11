/* Right-hand side panel: edit every field of the selected card(s). */
'use strict';

const Inspector = (() => {
  const expanded = new Set(); // open subfolders in the Folder tile panel
  let root, body;
  let currentId = null;
  let multi = null;
  const esc = U.esc;

  function init() {
    root = U.$('#inspector');
    body = U.$('#inspBody');
    U.$('#inspClose').onclick = () => { Canvas.setSelection([]); App.selectionChanged(); hide(); };
    let pendingRemote = false;
    Store.on((kind, rec, origin) => {
      if (kind === 'items' && currentId && rec.id === currentId) {
        if (rec._deleted) return hide();
        // A colleague changed this card while you are typing in it: show it once you leave the field
        if (origin === 'remote' && root.contains(document.activeElement) && /INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName)) {
          if (!pendingRemote) { pendingRemote = true; root.addEventListener('focusout', () => setTimeout(() => { pendingRemote = false; if (!root.contains(document.activeElement) && currentId) render(); }), { once: true }); }
          return;
        }
        if (origin !== 'inspector') render();
        else refreshHeader();
      }
      if (kind === 'edges' && currentId) {
        const ln = U.$('#inspLinks', root); if (ln) ln.replaceWith(linksEl(Store.item(currentId)));
      }
    });
    root.addEventListener('dragover', (e) => { if (currentId && e.dataTransfer.types.includes('Files')) { e.preventDefault(); root.classList.add('drop'); } });
    root.addEventListener('dragleave', () => root.classList.remove('drop'));
    root.addEventListener('drop', (e) => {
      root.classList.remove('drop');
      if (!currentId || !e.dataTransfer.types.includes('Files')) return;
      e.preventDefault();
      const it = Store.item(currentId);
      const pending = App.readDrop(e.dataTransfer);
      pending.then((groups) => {
        const files = groups.flatMap((g) => g.files.map((f) => f.file));
        if (!files.length) return;
        if (it.type === 'folder') App.addGroupsToFolder(it.id, groups);
        else if (it.type === 'image' || it.type === 'file') App.setFileOn(it.id, files[0]);
        else if (TYPES[it.type].fields.includes('attachments')) App.attachFiles(it.id, files);
      });
    });
  }

  function show(ids) {
    if (!ids.length) return hide();
    if (ids.length > 1) { currentId = null; multi = ids; renderMulti(); root.classList.add('open'); return; }
    multi = null;
    if (currentId !== ids[0]) { currentId = ids[0]; render(); body.scrollTop = 0; }
    else render();
    root.classList.add('open');
  }
  function hide() { currentId = null; multi = null; root.classList.remove('open'); body.innerHTML = ''; }
  const isOpen = () => root.classList.contains('open');

  function upd(patch, key) {
    if (!currentId) return;
    Store.update('items', currentId, patch, { origin: 'inspector', key: key ? currentId + ':' + key : undefined });
  }
  function updFull(patch, label) { if (currentId) Store.update('items', currentId, patch, { label }); }

  function refreshHeader() {
    const it = Store.item(currentId); if (!it) return;
    const h = U.$('#inspTitle'); if (h) h.innerHTML = headHtml(it);
  }
  function headHtml(it) {
    const T = TYPES[it.type];
    return `<span class="ico" style="--tc:${T.color}">${T.icon}</span><span>${esc(T.label)}</span>${Rules.isOverdue(it) ? '<span class="pill bad">' + L("Overdue") + '</span>' : ''}`;
  }

  /* Keep focus & caret when the panel re-renders */
  function render() {
    const it = Store.item(currentId);
    if (!it) return hide();
    const a = document.activeElement;
    const fk = a && root.contains(a) && a.dataset.fk;
    let s1, s2; try { s1 = a.selectionStart; s2 = a.selectionEnd; } catch (_) { /* not text */ }
    U.$('#inspTitle').innerHTML = headHtml(it);
    body.innerHTML = '';
    const T = TYPES[it.type];
    for (const k of T.fields) {
      const f = field(it, k);
      if (f) body.appendChild(f);
    }
    if (it.type !== 'frame') body.appendChild(linksEl(it));
    body.appendChild(footEl(it));
    Files.hydrate(body);
    U.$$('textarea', body).forEach(autoGrow);
    if (fk) {
      const n = body.querySelector(`[data-fk="${fk}"]`);
      if (n) { n.focus({ preventScroll: true }); try { if (s1 != null) n.setSelectionRange(s1, s2); } catch (_) { /* ignore */ } }
    }
  }

  function focusMain() {
    if (!isOpen()) return;
    const it = Store.item(currentId); if (!it) return;
    const target = it.type === 'note' ? body.querySelector('[data-fk="body"]') : body.querySelector('[data-fk="title"]');
    if (target) { target.focus(); try { target.select(); } catch (_) { /* ignore */ } }
  }

  function autoGrow(t) { t.style.height = 'auto'; t.style.height = Math.min(420, t.scrollHeight + 2) + 'px'; }

  function wrapField(label, inner, cls = '') {
    const d = U.el(`<div class="fld ${cls}"><label>${esc(label)}</label></div>`);
    if (typeof inner === 'string') d.insertAdjacentHTML('beforeend', inner); else d.appendChild(inner);
    return d;
  }

  function quick(btns) { return `<div class="quick">${btns.map(([l, v]) => `<button type="button" class="btn xs ghost" data-q="${esc(v)}">${esc(L(l))}</button>`).join('')}</div>`; }

  function field(it, k) {
    const F = FIELDS[k];
    const label = fieldLabel(it.type, k);
    const v = it[k];
    switch (F.t) {
      case 'text': {
        const big = k === 'title';
        const d = wrapField(label, `<input type="text" class="inp${big ? ' big' : ''}" data-fk="${k}" value="${esc(v || '')}" placeholder="${big ? esc(L('Give it a clear name…')) : ''}">`);
        d.querySelector('input').oninput = (e) => upd({ [k]: e.target.value }, k);
        return d;
      }
      case 'textarea': {
        const ph = { body: it.type === 'note' ? 'Write anything. Supports **bold**, *italic*, - lists, # headings' : 'Details…', containment: 'Sort, quarantine, 100% inspection, customer notified…', rootCause: 'Verified root cause (occurrence & non-detection)', action: 'Permanent fix, owner, verification of effectiveness', mitigation: 'Controls that reduce occurrence or improve detection' }[k] || '';
        const d = wrapField(label, `<textarea class="inp" data-fk="${k}" rows="3" placeholder="${esc(L(ph))}">${esc(v || '')}</textarea>`);
        const t = d.querySelector('textarea');
        t.oninput = () => { autoGrow(t); upd({ [k]: t.value }, k); };
        return d;
      }
      case 'owner': {
        const d = wrapField(label, `<div class="row">${U.avatar(v || '', '') || '<span class="avatar empty">?</span>'}<input type="text" class="inp" list="ownersList" data-fk="${k}" value="${esc(v || '')}" placeholder="${L("Who is responsible?")}"></div>`);
        d.querySelector('input').oninput = (e) => upd({ [k]: e.target.value }, k);
        d.querySelector('input').onchange = () => { App.refreshOwners(); render(); };
        return d;
      }
      case 'status': {
        const opts = STATUS[it.type];
        const d = wrapField(label, `<div class="seg wrap">${opts.map((o) => `<button type="button" class="segb ${tone(o)} ${o === v ? 'on' : ''}" data-v="${esc(o)}">${esc(L(o))}</button>`).join('')}</div>`);
        d.querySelectorAll('.segb').forEach((b) => { b.onclick = () => updFull({ status: b.dataset.v }, 'Status'); });
        return d;
      }
      case 'seg': {
        const d = wrapField(label, `<div class="seg">${F.opts.map((o) => `<button type="button" class="segb ${k === 'severity' ? 'sev s-' + o.toLowerCase() : 'prio p-' + o.toLowerCase()} ${o === v ? 'on' : ''}" data-v="${esc(o)}">${esc(L(o))}</button>`).join('')}</div>`);
        d.querySelectorAll('.segb').forEach((b) => { b.onclick = () => updFull({ [k]: b.dataset.v }); });
        return d;
      }
      case 'select': {
        const names = { none: 'Does not repeat', daily: 'Every day', weekdays: 'Every weekday (Mon–Fri)', weekly: 'Every week', monthly: 'Every month' };
        const d = wrapField(label, `<select class="inp" data-fk="${k}">${F.opts.map((o) => `<option value="${esc(o)}" ${o === (v || '') ? 'selected' : ''}>${esc(o ? L(names[o] || o) : '–')}</option>`).join('')}</select>`);
        d.querySelector('select').onchange = (e) => updFull({ [k]: e.target.value });
        return d;
      }
      case 'date': {
        const rel = v ? `<span class="hint ${Rules.dueTone(it)}">${esc(U.rel(v))}</span>` : '';
        const d = wrapField(label, `<div class="row"><input type="date" class="inp" data-fk="${k}" value="${esc(v || '')}">${rel}</div>${quick([['Today', 0], ['+1 day', 1], ['+1 week', 7], ['+2 weeks', 14], ['+1 month', 30], ['Clear', 'x']])}`);
        d.querySelector('input').onchange = (e) => updFull({ [k]: e.target.value });
        d.querySelectorAll('[data-q]').forEach((b) => {
          b.onclick = () => {
            const q = b.dataset.q;
            if (q === 'x') return updFull({ [k]: '' });
            const base = q === '0' ? U.todayStr() : (v && U.daysUntil(v) >= 0 ? v : U.todayStr());
            updFull({ [k]: U.addDays(base, Number(q)) });
          };
        });
        return d;
      }
      case 'datetime': {
        const d = wrapField(label, `<input type="datetime-local" class="inp" data-fk="${k}" value="${esc(v || '')}">${quick([['In 1 h', 'h1'], ['Tomorrow 08:00', 't8'], ['Next Monday', 'mon'], ['+1 week', 'w1']])}`);
        d.querySelector('input').onchange = (e) => updFull({ [k]: e.target.value, notifiedFor: null, done: false });
        d.querySelectorAll('[data-q]').forEach((b) => {
          b.onclick = () => {
            const n = new Date();
            const q = b.dataset.q;
            if (q === 'h1') n.setHours(n.getHours() + 1);
            if (q === 't8') { n.setDate(n.getDate() + 1); n.setHours(8, 0, 0, 0); }
            if (q === 'mon') { n.setDate(n.getDate() + ((8 - n.getDay()) % 7 || 7)); n.setHours(8, 0, 0, 0); }
            if (q === 'w1') { n.setDate(n.getDate() + 7); }
            updFull({ [k]: U.dtLocal(n), notifiedFor: null, done: false });
            App.askNotify();
          };
        });
        return d;
      }
      case 'bool': {
        const d = wrapField(label, `<label class="switch"><input type="checkbox" ${v ? 'checked' : ''}><span></span> ${esc(L(v ? 'Completed' : 'Not done'))}</label>`);
        d.querySelector('input').onchange = (e) => updFull(Rules.donePatch(it, e.target.checked));
        return d;
      }
      case 'range': {
        const d = wrapField(label, `<div class="row"><input type="range" min="0" max="100" step="5" value="${Number(v) || 0}" data-fk="${k}"><b class="rng">${Number(v) || 0}%</b></div>`);
        const r = d.querySelector('input'), o = d.querySelector('.rng');
        r.oninput = () => { o.textContent = r.value + '%'; upd({ [k]: Number(r.value) }, k); };
        return d;
      }
      case 'tags': {
        const d = wrapField(label, `<input type="text" class="inp" data-fk="tags" value="${esc((v || []).join(', '))}" placeholder="${L("line-3, tooling, customer-x")}">`);
        const i = d.querySelector('input');
        i.oninput = () => upd({ tags: i.value.split(',').map((t) => t.trim().replace(/^#/, '')).filter(Boolean) }, 'tags');
        return d;
      }
      case 'swatch': {
        const d = wrapField(label, `<div class="swatches">${Object.entries(SWATCHES).map(([n, c]) => `<button type="button" class="sw ${it.color === n ? 'on' : ''}" data-c="${n}" style="background:${c}" title="${esc(L(n))}"></button>`).join('')}</div>`);
        d.querySelectorAll('.sw').forEach((b) => { b.onclick = () => updFull({ color: b.dataset.c }); });
        return d;
      }
      case 'checklist': return checklistEl(it, label);
      case 'whys': return whysEl(it);
      case 'rpn': return rpnEl(it, label);
      case 'kpi': return kpiEl(it);
      case 'log': return logEl(it);
      case 'attachments': return attachEl(it, label);
      case 'fileslot': return fileslotEl(it);
      case 'filelist': return filelistEl(it, label);
    }
    return null;
  }

  function checklistEl(it, label) {
    const list = it.checklist || [];
    const p = Rules.checkProgress(it);
    const d = wrapField(`${label}${p.total ? ` · ${p.done}/${p.total}` : ''}`, '<ul class="ed-check"></ul><div class="row"><input type="text" class="inp" data-fk="cl-new" placeholder="' + L("Add item and press Enter") + '"><button class="btn sm" type="button">' + L("Add") + '</button></div>');
    const ul = d.querySelector('ul');
    list.forEach((c, i) => {
      const li = U.el(`<li class="${c.done ? 'done' : ''}" draggable="true"><span class="grip"></span><input type="checkbox" ${c.done ? 'checked' : ''}><input type="text" class="inp flat" data-fk="cl-${c.id}" value="${esc(c.text)}"><button class="x" title="${L("Remove")}">×</button></li>`);
      li.querySelector('input[type=checkbox]').onchange = (e) => updFull({ checklist: list.map((x, j) => (j === i ? { ...x, done: e.target.checked } : x)) }, 'Check');
      li.querySelector('input[type=text]').oninput = (e) => upd({ checklist: Store.item(it.id).checklist.map((x) => (x.id === c.id ? { ...x, text: e.target.value } : x)) }, 'cl-' + c.id);
      li.querySelector('input[type=text]').onkeydown = (e) => {
        if (e.key === 'Enter') { e.preventDefault(); d.querySelector('[data-fk="cl-new"]').focus(); }
        if (e.key === 'Backspace' && !e.target.value) { e.preventDefault(); updFull({ checklist: list.filter((_, j) => j !== i) }); }
      };
      li.querySelector('.x').onclick = () => updFull({ checklist: list.filter((_, j) => j !== i) });
      li.ondragstart = (e) => { e.dataTransfer.setData('text/x-cl', String(i)); li.classList.add('dragging'); };
      li.ondragend = () => li.classList.remove('dragging');
      li.ondragover = (e) => { if (e.dataTransfer.types.includes('text/x-cl')) { e.preventDefault(); e.stopPropagation(); } };
      li.ondrop = (e) => {
        const from = Number(e.dataTransfer.getData('text/x-cl'));
        if (isNaN(from) || from === i) return;
        e.preventDefault(); e.stopPropagation();
        const arr = [...list]; const [m] = arr.splice(from, 1); arr.splice(i, 0, m);
        updFull({ checklist: arr }, 'Reorder');
      };
      ul.appendChild(li);
    });
    const inp = d.querySelector('[data-fk="cl-new"]');
    const add = () => {
      const lines = inp.value.split('\n').map((s) => s.trim()).filter(Boolean);
      if (!lines.length) return;
      inp.value = '';
      updFull({ checklist: [...(Store.item(it.id).checklist || []), ...lines.map((text) => ({ id: U.uid(), text, done: false }))] }, 'Add item');
    };
    inp.onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); add(); } };
    inp.onpaste = (e) => {
      const t = e.clipboardData.getData('text');
      if (t.includes('\n')) { e.preventDefault(); inp.value = t; add(); }
    };
    d.querySelector('button.btn').onclick = add;
    return d;
  }

  function whysEl(it) {
    const w = [...(it.whys || ['', '', '', '', ''])];
    while (w.length < 5) w.push('');
    const d = wrapField(L('5 Whys (ask "why?" until you reach the root cause)'), `<div class="whys">${w.map((x, i) => `<div class="why"><span>${esc(L('Why {n}', { n: i + 1 }))}</span><input type="text" class="inp" data-fk="why${i}" value="${esc(x)}" placeholder="${esc(L(i === 0 ? 'Why did the problem happen?' : 'Why did that happen?'))}"></div>`).join('')}</div>`);
    d.querySelectorAll('input').forEach((inp, i) => {
      inp.oninput = () => { const arr = [...(Store.item(it.id).whys || w)]; while (arr.length < 5) arr.push(''); arr[i] = inp.value; upd({ whys: arr }, 'why' + i); };
      inp.onkeydown = (e) => { if (e.key === 'Enter') { const n = d.querySelector(`[data-fk="why${i + 1}"]`); if (n) n.focus(); } };
    });
    return d;
  }

  function rpnEl(it, label) {
    const r = Rules.rpn(it);
    const sel = (k, name, help) => `<div class="rpn-in"><span title="${esc(L(help))}">${esc(L(name))}</span><select class="inp" data-k="${k}">${Array.from({ length: 10 }, (_, i) => `<option ${Number(it[k]) === i + 1 ? 'selected' : ''}>${i + 1}</option>`).join('')}</select></div>`;
    const d = wrapField(label, `<div class="rpn-ed">${sel('sev', 'Severity', '1 = no effect … 10 = safety / regulatory')}<b>×</b>${sel('occ', 'Occurrence', '1 = very unlikely … 10 = almost certain')}<b>×</b>${sel('det', 'Detection', '1 = certain to detect … 10 = cannot detect')}<b>=</b><div class="rpn ${Rules.rpnTone(r)}"><b>${r}</b><span>${esc(L('RPN'))}</span></div></div><div class="hint">${esc(L('≥ 200 high · 100–199 medium · < 100 low. Severity ≥ 9 needs action regardless.'))}</div>`);
    d.querySelectorAll('select').forEach((s) => { s.onchange = () => updFull({ [s.dataset.k]: Number(s.value) }); });
    return d;
  }

  function kpiEl(it) {
    const hist = [...(it.history || [])].sort((a, b) => a.t - b.t);
    const t = Rules.kpiTone(it);
    const d = U.el(`<div class="fld kpi-ed">
      <label>${L("Current value")}</label>
      <div class="kpi-big ${t}">${U.fmtNum(it.value)} <small>${esc(it.unit || '')}</small></div>
      <div class="row"><input type="date" class="inp" data-fk="kpi-d" value="${U.todayStr()}"><input type="number" step="any" class="inp" data-fk="kpi-v" placeholder="${L("New reading")}"><button class="btn sm primary" type="button">${L("Record")}</button></div>
      <div class="grid3">
        <div><label>${L("Target")}</label><input type="number" step="any" class="inp" data-fk="kpi-t" value="${it.target ?? ''}"></div>
        <div><label>${L("Unit")}</label><input type="text" class="inp" data-fk="kpi-u" value="${esc(it.unit || '')}" placeholder="${L("%, ppm, pcs/h")}"></div>
        <div><label>${L("Better when")}</label><select class="inp" data-fk="kpi-b"><option value="higher" ${it.better !== 'lower' ? 'selected' : ''}>${L("Higher")}</option><option value="lower" ${it.better === 'lower' ? 'selected' : ''}>${L("Lower")}</option></select></div>
      </div>
      <div class="kpi-chart">${Cards.spark(hist, it.target, it.better, 300, 70)}</div>
      <label>${L("Readings")}</label>
      <ul class="kpi-hist">${hist.slice().reverse().slice(0, 30).map((h) => `<li><span>${esc(U.fmtDate(U.dstr(new Date(h.t)), true))}</span><b>${U.fmtNum(h.v)} ${esc(it.unit || '')}</b><button class="x" data-t="${h.t}" title="${L("Delete reading")}">×</button></li>`).join('') || '<li class="muted">' + L("No readings yet") + '</li>'}</ul>
    </div>`);
    const vIn = d.querySelector('[data-fk="kpi-v"]'), dIn = d.querySelector('[data-fk="kpi-d"]');
    const record = () => {
      if (vIn.value === '' || isNaN(vIn.value)) return vIn.focus();
      const dt = U.pdate(dIn.value) || new Date();
      const now = new Date();
      dt.setHours(now.getHours(), now.getMinutes(), now.getSeconds());
      const h2 = [...hist, { t: dt.getTime(), v: Number(vIn.value) }].sort((a, b) => a.t - b.t);
      updFull({ history: h2, value: h2[h2.length - 1].v }, 'Record KPI');
    };
    d.querySelector('button.primary').onclick = record;
    vIn.onkeydown = (e) => { if (e.key === 'Enter') record(); };
    d.querySelector('[data-fk="kpi-t"]').oninput = (e) => upd({ target: e.target.value === '' ? null : Number(e.target.value) }, 'kpi-t');
    d.querySelector('[data-fk="kpi-u"]').oninput = (e) => upd({ unit: e.target.value }, 'kpi-u');
    d.querySelector('[data-fk="kpi-b"]').onchange = (e) => updFull({ better: e.target.value });
    d.querySelectorAll('.x[data-t]').forEach((b) => {
      b.onclick = () => {
        const h2 = hist.filter((h) => String(h.t) !== b.dataset.t);
        updFull({ history: h2, value: h2.length ? h2[h2.length - 1].v : null });
      };
    });
    return d;
  }

  function logEl(it) {
    const entries = [...(it.entries || [])].sort((a, b) => b.t - a.t);
    const d = U.el(`<div class="fld log-ed">
      <label>${L("New entry")}</label>
      <textarea class="inp" rows="3" data-fk="log-new" placeholder="${L("What happened? (Ctrl+Enter to add)")}"></textarea>
      <div class="row"><input type="text" class="inp" list="ownersList" data-fk="log-who" placeholder="${L("Who (optional)")}" value="${esc(Store.meta.lastWho || '')}"><button class="btn sm primary" type="button">${L("Add entry")}</button></div>
      <label>${entries.length} entries</label>
      <ul class="log-list">${entries.map((e) => `<li><div class="t">${esc(U.fmtDT(e.t))}${e.who ? ` · <b>${esc(e.who)}</b>` : ''}<button class="x" data-id="${esc(e.id)}" title="${L("Delete")}">×</button></div><div class="md">${U.md(e.text)}</div></li>`).join('')}</ul>
    </div>`);
    const ta = d.querySelector('textarea'), who = d.querySelector('[data-fk="log-who"]');
    const add = () => {
      const text = ta.value.trim(); if (!text) return ta.focus();
      Store.setMeta({ lastWho: who.value.trim() });
      updFull({ entries: [...(Store.item(it.id).entries || []), { id: U.uid(), t: Date.now(), text, who: who.value.trim() }] }, 'Log entry');
      setTimeout(() => { const n = body.querySelector('[data-fk="log-new"]'); if (n) { n.value = ''; n.focus(); } });
    };
    d.querySelector('button.primary').onclick = add;
    ta.onkeydown = (e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); add(); } };
    d.querySelectorAll('.x[data-id]').forEach((b) => { b.onclick = () => updFull({ entries: (Store.item(it.id).entries || []).filter((x) => x.id !== b.dataset.id) }); });
    return d;
  }

  function attachEl(it, label) {
    const ids = it.attachments || [];
    const d = wrapField(label, `<ul class="att">${ids.map((id) => `<li data-id="${esc(id)}"><img data-file="${esc(id)}" class="att-thumb" alt="" onerror="this.replaceWith(Object.assign(document.createElement('span'),{className:'ext',textContent:'FILE'}))"><span class="att-name" data-filemeta="${esc(id)}">…</span><button class="btn xs ghost" data-a="open">${L("Open|verb")}</button><button class="btn xs ghost" data-a="dl" title="${L("Download")}">${U.icon('download')}</button>${Disk.isOn() ? `<button class="btn xs ghost" data-a="reveal" title="${esc(L('Show in Windows Explorer'))}">${U.icon('external')}</button>` : ''}<button class="x" data-a="rm" title="${L("Remove")}">×</button></li>`).join('')}</ul><button class="btn sm" type="button" data-a="add">${L("Attach files")}</button><span class="hint">${L("or drop files on this panel")}</span>`);
    d.querySelectorAll('li').forEach((li) => {
      const id = li.dataset.id;
      li.querySelector('[data-a=open]').onclick = () => Files.open(id);
      li.querySelector('[data-a=dl]').onclick = () => Files.download(id);
      if (li.querySelector('[data-a=reveal]')) li.querySelector('[data-a=reveal]').onclick = () => Explorer.revealFile(id);
      li.querySelector('[data-a=rm]').onclick = () => updFull({ attachments: (Store.item(it.id).attachments || []).filter((x) => x !== id) }, 'Remove attachment');
      Files.meta(id).then((m) => { if (m && !/^image\//.test(m.type)) { const img = li.querySelector('img'); if (img) img.replaceWith(Object.assign(document.createElement('span'), { className: 'ext', textContent: Files.iconFor(m.name, m.type) })); } });
    });
    d.querySelector('[data-a=add]').onclick = () => App.attachTo(it.id);
    return d;
  }

  /* Folder tile: full tree with open / download / remove, plus ZIP and save-to-folder for everything. */
  function filelistEl(it, label) {
    if (it.dir) return dirInfoEl(it, label);
    const files = it.files || [];
    const tree = U.fileTree(files);
    const fileRow = (f) => `<li class="fl-file" data-fid="${esc(f.id)}" data-path="${esc(f.path)}"><span class="ext">${esc(U.extLabel(f.path, f.type))}</span><span class="nm" title="${esc(f.path)}">${esc(U.baseName(f.path))}</span><span class="muted sz">${esc(U.fmtBytes(f.size))}</span>`
      + `<button class="btn xs ghost" data-a="open">${esc(L('Open|verb'))}</button><button class="btn xs ghost" data-a="dl" title="${esc(L('Download'))}">${U.icon('download')}</button><button class="x" data-a="rm" title="${esc(L('Remove'))}">×</button></li>`;
    const dirEl = (d) => `<li class="fl-dirwrap"><details ${expanded.has(d.path) ? 'open' : ''} data-path="${esc(d.path)}"><summary class="fl-dir">${U.icon('folder')}<span class="nm">${esc(d.name)}</span><span class="muted sz">${esc(L('{n} files', { n: d.count }))}</span>`
      + `<button class="btn xs ghost" data-a="zipdir" title="${esc(L('Download this folder as ZIP'))}">${U.icon('download')}</button><button class="x" data-a="rmdir" title="${esc(L('Remove folder'))}">×</button></summary><ul>${listEl(d)}</ul></details></li>`;
    const listEl = (n) => [...n.dirs.values()].map(dirEl).join('') + n.files.map(fileRow).join('');
    const d = wrapField(label, `
      <div class="fl-sum">${esc(files.length ? Cards.folderSummary(tree) : L('No files yet'))}</div>
      <div class="row wrap fl-actions">
        ${files.length ? `<button class="btn sm primary" data-a="zip">${U.icon('download')} ${esc(L('Download all as ZIP'))}</button>` : ''}
        ${files.length && window.showDirectoryPicker ? `<button class="btn sm" data-a="save" title="${esc(L('Write all files, with their folders, into a folder you choose'))}">${esc(L('Save to a folder…'))}</button>` : ''}
        <button class="btn sm" data-a="addf">${esc(L('Add files'))}</button><button class="btn sm" data-a="addd">${esc(L('Add folder'))}</button>
      </div>
      <ul class="fl-tree ed">${listEl(tree)}</ul>
      <div class="hint">${esc(L('Drop files or folders on this panel to add them. Folders keep their structure.'))}</div>`);
    const q = (a) => d.querySelector(`[data-a=${a}]`);
    if (q('zip')) q('zip').onclick = () => App.downloadFolder(it.id);
    if (q('save')) q('save').onclick = () => App.saveFolderTo(it.id);
    q('addf').onclick = () => App.addToFolder(it.id, 'files');
    q('addd').onclick = () => App.addToFolder(it.id, 'folder');
    d.querySelectorAll('details').forEach((el) => { el.ontoggle = () => { if (el.open) expanded.add(el.dataset.path); else expanded.delete(el.dataset.path); }; });
    d.querySelectorAll('li.fl-file').forEach((li) => {
      li.querySelector('[data-a=open]').onclick = () => Files.open(li.dataset.fid);
      li.querySelector('[data-a=dl]').onclick = () => Files.download(li.dataset.fid);
      li.querySelector('[data-a=rm]').onclick = () => App.removeFromFolder(it.id, li.dataset.path, false);
      li.ondblclick = () => Files.open(li.dataset.fid);
    });
    d.querySelectorAll('summary.fl-dir').forEach((sm) => {
      const p = sm.parentElement.dataset.path;
      sm.querySelector('[data-a=zipdir]').onclick = (e) => { e.preventDefault(); App.downloadFolder(it.id, p); };
      sm.querySelector('[data-a=rmdir]').onclick = (e) => { e.preventDefault(); App.removeFromFolder(it.id, p, true); };
    });
    return d;
  }

  /* Tile kept as a real folder in the data folder: where it is, and the main actions */
  function dirInfoEl(it, label) {
    const d = wrapField(label, `
      <div class="fl-sum">${esc(L('In the data folder:'))} <code class="path">${esc(it.dir.replace(/\//g, '\\'))}</code></div>
      <div class="row wrap fl-actions">
        <button class="btn sm" data-a="reveal">${U.icon('external')} ${esc(L('Open in Windows Explorer'))}</button>
        <button class="btn sm" data-a="zip">${U.icon('download')} ${esc(L('Export as ZIP…'))}</button>
        <button class="btn sm" data-a="addf">${esc(L('Add files'))}</button><button class="btn sm" data-a="addd">${esc(L('Add folder'))}</button>
      </div>
      <div class="hint">${esc(L('Browse the files in the tile on the canvas. Double-click a file to open it in its program (Word, Excel…); right-click for more. Files you add to this folder in Windows Explorer show up in the tile too.'))}</div>`);
    const q = (a) => d.querySelector(`[data-a=${a}]`);
    q('reveal').onclick = () => Opener.open(it.dir, 'open');
    q('zip').onclick = () => Explorer.exportZip(it.id, ['']);
    q('addf').onclick = () => Explorer.pick(it.id, 'files');
    q('addd').onclick = () => Explorer.pick(it.id, 'folder');
    return d;
  }

  function fileslotEl(it) {
    const isImg = it.type === 'image';
    const d = wrapField(L(isImg ? 'Image' : 'File'), it.fileId
      ? `${isImg ? `<img data-file="${esc(it.fileId)}" class="slot-img" alt="">` : `<div class="slot-file"><span class="ext" data-fileicon="${esc(it.fileId)}">${L("FILE")}</span><span data-filemeta="${esc(it.fileId)}">…</span></div>`}
         <div class="row"><button class="btn sm" data-a="open">${esc(L(isImg ? 'View full size' : 'Open|verb'))}</button><button class="btn sm" data-a="dl">${L("Download")}</button>${Disk.isOn() ? `<button class="btn sm" data-a="reveal">${U.icon('external')} ${esc(L('Show in Windows Explorer'))}</button>` : ''}<button class="btn sm ghost" data-a="rep">${L("Replace…")}</button></div>`
      : `<button class="btn" data-a="rep">${esc(L(isImg ? 'Choose an image…' : 'Choose a file…'))}</button>`);
    const q = (a) => d.querySelector(`[data-a=${a}]`);
    if (q('open')) q('open').onclick = () => (isImg ? App.lightbox(it.fileId, it.title) : Explorer.openFile(it.fileId));
    if (q('dl')) q('dl').onclick = () => Files.download(it.fileId);
    if (q('reveal')) q('reveal').onclick = () => Explorer.revealFile(it.fileId);
    q('rep').onclick = () => App.pickFileFor(it.id);
    return d;
  }

  function linksEl(it) {
    const edges = Store.edgesOf(it.boardId).filter((e) => e.from === it.id || e.to === it.id);
    const others = Store.itemsOf(it.boardId).filter((x) => x.id !== it.id && x.type !== 'frame' && !edges.some((e) => e.from === x.id || e.to === x.id));
    const nm = (x) => `${x.title || L('Untitled {type}', { type: TYPES[x.type].label })} (${TYPES[x.type].label})`;
    const d = U.el(`<div class="fld" id="inspLinks"><label>${esc(L('Linked cards ({n})', { n: edges.length }))}</label>
      <ul class="links">${edges.map((e) => {
        const out = e.from === it.id; const o = Store.item(out ? e.to : e.from); if (!o) return '';
        return `<li data-go="${esc(o.id)}"><span class="dir">${out ? '→' : '←'}</span><span class="nm">${esc(nm(o))}</span>${e.label ? `<span class="chip">${esc(e.label)}</span>` : ''}${Rules.isActionable(o) ? Cards.pill(Rules.statusOf(o), false) : ''}<button class="x" data-rm="${esc(e.id)}" title="${L("Unlink")}">×</button></li>`;
      }).join('')}</ul>
      ${others.length ? `<select class="inp sm"><option value="">${L("Link to another card…")}</option>${others.sort((a, b) => (a.title || '').localeCompare(b.title || '')).map((x) => `<option value="${esc(x.id)}">${esc(nm(x))}</option>`).join('')}</select>` : ''}
      <div class="hint">${L("Tip: drag the dot on a card's right edge onto another card.")}</div></div>`);
    d.querySelectorAll('[data-go]').forEach((li) => { li.onclick = (e) => { if (e.target.closest('.x')) return; App.focusItem(li.dataset.go); }; });
    d.querySelectorAll('[data-rm]').forEach((b) => { b.onclick = () => Store.remove('edges', b.dataset.rm); });
    const s = d.querySelector('select');
    if (s) s.onchange = () => { if (s.value) Canvas.link(it.id, s.value); };
    return d;
  }

  function footEl(it) {
    const d = U.el(`<div class="insp-foot">
      <div class="muted small">${esc(L('Created {a} · updated {b}', { a: U.fmtDT(it.created), b: U.ago(it.updated) }))}${it.updatedBy && Sync.active() ? ` ${esc(L('by {name}', { name: it.updatedBy }))}` : ''}${it.doneAt ? ` · ${esc(L('completed {d}', { d: U.fmtDT(it.doneAt) }))}` : ''}</div>
      <div class="row">${Rules.isActionable(it) ? `<button class="btn sm ${Rules.isDone(it) ? '' : 'primary'}" data-a="done">${esc(L(Rules.isDone(it) ? 'Reopen' : 'Mark done'))}</button>` : ''}
      <button class="btn sm" data-a="dup">${L("Duplicate")}</button><button class="btn sm" data-a="find">${L("Find on canvas")}</button><span class="spacer"></span><button class="btn sm danger" data-a="del">${L("Delete")}</button></div></div>`);
    const q = (a) => d.querySelector(`[data-a=${a}]`);
    if (q('done')) q('done').onclick = () => updFull(Rules.donePatch(it, !Rules.isDone(it)));
    q('dup').onclick = () => { Canvas.setSelection([it.id], { silent: true }); Canvas.duplicateSelected(); };
    q('find').onclick = () => App.focusItem(it.id);
    q('del').onclick = () => { Canvas.setSelection([it.id], { silent: true }); Canvas.deleteSelected(); };
    return d;
  }

  function renderMulti() {
    const items = multi.map(Store.item).filter(Boolean);
    U.$('#inspTitle').innerHTML = `<span>${esc(L('{n} cards selected', { n: items.length }))}</span>`;
    const counts = {};
    items.forEach((i) => { counts[i.type] = (counts[i.type] || 0) + 1; });
    body.innerHTML = '';
    const d = U.el(`<div>
      <div class="fld"><label>${L("Selection")}</label><div class="chips">${Object.entries(counts).map(([t, n]) => `<span class="chip">${n} × ${esc(TYPES[t].label)}</span>`).join('')}</div></div>
      <div class="fld"><label>${L("Arrange")}</label><div class="row wrap">
        <button class="btn sm" data-al="left">${L("Align left")}</button><button class="btn sm" data-al="top">${L("Align top")}</button>
        <button class="btn sm" data-al="row">${L("In a row")}</button><button class="btn sm" data-al="col">${L("In a column")}</button><button class="btn sm" data-al="grid">${L("Grid")}</button></div></div>
      <div class="fld"><label>${L("Set owner for all")}</label><div class="row"><input class="inp" list="ownersList" placeholder="${L("Name")}"><button class="btn sm" data-a="owner">${L("Apply")}</button></div></div>
      <div class="fld"><label>${L("Set due date for all")}</label><div class="row"><input type="date" class="inp" data-fk="mdue"><button class="btn sm" data-a="due">${L("Apply")}</button></div></div>
      <div class="fld"><label>${L("Add tag to all")}</label><div class="row"><input class="inp" data-fk="mtag" placeholder="${L("tag")}"><button class="btn sm" data-a="tag">${L("Apply")}</button></div></div>
      <div class="row wrap"><button class="btn sm primary" data-a="done">${L("Mark all done")}</button><button class="btn sm" data-a="dup">${L("Duplicate")}</button><button class="btn sm" data-a="front">${L("Bring to front")}</button><button class="btn sm danger" data-a="del">${L("Delete all")}</button></div>
    </div>`);
    d.querySelectorAll('[data-al]').forEach((b) => { b.onclick = () => Canvas.align(b.dataset.al); });
    const q = (a) => d.querySelector(`[data-a=${a}]`);
    q('owner').onclick = () => { const v = q('owner').previousElementSibling.value.trim(); Store.batch(() => items.forEach((i) => { if (TYPES[i.type].fields.includes('owner')) Store.update('items', i.id, { owner: v }); })); App.refreshOwners(); };
    q('due').onclick = () => { const v = d.querySelector('[data-fk=mdue]').value; Store.batch(() => items.forEach((i) => { const k = i.type === 'part' ? 'eta' : 'due'; if (TYPES[i.type].fields.includes(k)) Store.update('items', i.id, { [k]: v }); })); };
    q('tag').onclick = () => { const v = d.querySelector('[data-fk=mtag]').value.trim().replace(/^#/, ''); if (!v) return; Store.batch(() => items.forEach((i) => { if (!(i.tags || []).includes(v)) Store.update('items', i.id, { tags: [...(i.tags || []), v] }); })); };
    q('done').onclick = () => Store.batch(() => items.forEach((i) => { const cur = Store.item(i.id); if (cur && Rules.isActionable(cur)) Store.update('items', i.id, Rules.donePatch(cur, true)); }), 'Mark done');
    q('dup').onclick = () => Canvas.duplicateSelected();
    q('front').onclick = () => Canvas.toFront(multi);
    q('del').onclick = () => Canvas.deleteSelected();
    body.appendChild(d);
  }

  return { init, show, hide, focusMain, isOpen, get currentId() { return currentId; } };
})();
