/* HTML for a card on the canvas. Interactive bits carry data-act for the canvas click handler. */
'use strict';

const Cards = (() => {
  const esc = U.esc;

  function pill(status, act = true) {
    if (!status) return '';
    return `<span class="pill ${tone(status)}" ${act ? 'data-act="cycle" title="' + esc(L('Click to change status')) + '"' : ''}>${esc(L(status))}</span>`;
  }

  function dueChip(it, label) {
    const d = Rules.due(it); if (!d) return '';
    const t = Rules.dueTone(it);
    return `<span class="chip due ${t}" title="${esc(U.fmtDate(d, true))}">${label ? esc(label) + ' ' : ''}${esc(U.fmtDate(d))}<span class="rel">· ${esc(Rules.isDone(it) ? L('done') : U.rel(d))}</span></span>`;
  }

  function meta(it) {
    const bits = [];
    if (it.owner) bits.push(`<span class="chip owner">${U.avatar(it.owner, 'xs')}${esc(it.owner)}</span>`);
    if (!['milestone', 'reminder', 'part'].includes(it.type)) { const dc = dueChip(it); if (dc) bits.push(dc); }
    for (const t of (it.tags || []).slice(0, 4)) bits.push(`<span class="chip tag">#${esc(t)}</span>`);
    if ((it.attachments || []).length) bits.push(`<span class="chip">${esc(L('{n} attached', { n: it.attachments.length }))}</span>`);
    return bits.length ? `<div class="c-meta">${bits.join('')}</div>` : '';
  }

  function progressBar(pct, t = '') {
    pct = Math.max(0, Math.min(100, Number(pct) || 0));
    return `<div class="bar ${t}"><span style="width:${pct}%"></span></div>`;
  }

  function checklist(it, max = 8) {
    const c = it.checklist || [];
    if (!c.length) return '';
    const p = Rules.checkProgress(it);
    let h = `<div class="c-check-head"><span>${p.done}/${p.total}</span>${progressBar(p.total ? (p.done / p.total) * 100 : 0, p.done === p.total ? 'ok' : '')}</div><ul class="c-check">`;
    c.slice(0, max).forEach((x, i) => {
      h += `<li class="${x.done ? 'done' : ''}" data-act="check" data-i="${i}"><span class="box">${x.done ? U.icon('check') : ''}</span><span>${esc(x.text)}</span></li>`;
    });
    if (c.length > max) h += `<li class="more">${esc(L('+ {n} more', { n: c.length - max }))}</li>`;
    return h + '</ul>';
  }

  function spark(hist, tgt, better, w = 200, h = 42) {
    const pts = (hist || []).filter((p) => p.v !== '' && p.v != null && !isNaN(p.v)).slice(-24);
    if (pts.length < 2) return '';
    const vals = pts.map((p) => Number(p.v));
    if (tgt != null && tgt !== '') vals.push(Number(tgt));
    let mn = Math.min(...vals), mx = Math.max(...vals);
    if (mn === mx) { mn -= 1; mx += 1; }
    const pad = 4;
    const X = (i) => pad + (i * (w - pad * 2)) / (pts.length - 1);
    const Y = (v) => h - pad - ((v - mn) / (mx - mn)) * (h - pad * 2);
    const line = pts.map((p, i) => `${X(i).toFixed(1)},${Y(Number(p.v)).toFixed(1)}`).join(' ');
    let s = `<svg class="spark" viewBox="0 0 ${w} ${h}" preserveAspectRatio="none">`;
    if (tgt != null && tgt !== '') s += `<line x1="0" x2="${w}" y1="${Y(Number(tgt))}" y2="${Y(Number(tgt))}" class="tgt"/>`;
    s += `<polyline points="${line}" class="ln"/>`;
    const lx = X(pts.length - 1), ly = Y(Number(pts[pts.length - 1].v));
    s += `<circle cx="${lx}" cy="${ly}" r="3" class="dot"/></svg>`;
    return s;
  }

  const STEPS8D = STATUS.issue;
  function stepper(status) {
    const idx = STEPS8D.indexOf(status);
    return `<div class="stepper" title="${esc(L(status))}">${STEPS8D.map((s, i) => `<span class="${i <= idx ? 'on' : ''}" title="${esc(L(s))}"></span>`).join('')}</div>`;
  }

  function body(it, n = 160) {
    return it.body ? `<div class="c-body">${esc(U.plain(it.body, n))}</div>` : '';
  }

  /* Flatten a file tree into display rows (folders first, then files, depth-first). */
  function treeRows(node, depth = 0, out = [], maxDepth = Infinity) {
    for (const d of node.dirs.values()) {
      out.push({ dir: true, depth, name: d.name, path: d.path, count: d.count });
      if (depth + 1 < maxDepth) treeRows(d, depth + 1, out, maxDepth);
    }
    for (const f of node.files) out.push({ dir: false, depth, name: U.baseName(f.path), f });
    return out;
  }
  function folderSummary(tree) {
    return [L(tree.count === 1 ? '1 file' : '{n} files', { n: tree.count }), tree.folders ? L(tree.folders === 1 ? '1 folder' : '{n} folders', { n: tree.folders }) : '', U.fmtBytes(tree.size)].filter(Boolean).join(' · ');
  }
  function folderCard(it, max = 14) {
    const files = it.files || [];
    if (!files.length) return `<div class="img-empty" data-act="addfiles">${esc(L('Click to add files or a folder'))}</div>`;
    const tree = U.fileTree(files);
    // The tile shows the top level only; the side panel has the full tree
    const rows = treeRows(tree, 0, [], 1);
    let h = `<div class="fl-sum">${esc(folderSummary(tree))}</div><ul class="fl-tree">`;
    for (const r of rows.slice(0, max)) {
      const pad = `style="padding-left:${r.depth * 14}px"`;
      h += r.dir
        ? `<li class="fl-dir" ${pad}>${U.icon('folder')}<span class="nm">${esc(r.name)}</span><span class="muted">${esc(L(r.count === 1 ? '1 file' : '{n} files', { n: r.count }))}</span></li>`
        : `<li class="fl-file" ${pad} data-act="openfile" data-fid="${esc(r.f.id)}" title="${esc(r.f.path)}"><span class="ext">${esc(U.extLabel(r.name, r.f.type))}</span><span class="nm">${esc(r.name)}</span><span class="muted">${esc(U.fmtBytes(r.f.size))}</span></li>`;
    }
    if (rows.length > max) h += `<li class="more">${esc(L('+ {n} more', { n: rows.length - max }))}</li>`;
    return h + `</ul><button class="btn xs" data-act="zip">${U.icon('download')}${esc(L('Download all'))}</button>`;
  }

  function html(it) {
    const T = TYPES[it.type];
    const done = Rules.isDone(it);
    const titleHtml = it.title ? esc(it.title) : `<span class="muted">${it.type === 'note' ? '' : esc(L('Untitled {type}', { type: T.label }))}</span>`;
    let statusHtml = '';
    if (STATUS[it.type]) statusHtml = pill(it.status);
    else if (it.type === 'reminder') statusHtml = `<span class="pill ${it.done ? 'ok' : Rules.isOverdue(it) ? 'bad' : 'neutral'}" data-act="done">${esc(L(it.done ? 'Done' : Rules.isOverdue(it) ? 'Due now' : 'Scheduled'))}</span>`;

    if (it.type === 'frame') {
      return `<div class="f-label"><span>${it.title ? esc(it.title) : esc(L('Zone'))}</span></div>${it.body ? `<div class="f-note">${esc(U.plain(it.body, 200))}</div>` : ''}`;
    }

    if (it.type === 'image') {
      return `<div class="img-wrap" data-act="lightbox">${it.fileId ? `<img data-file="${esc(it.fileId)}" alt="" draggable="false">` : `<div class="img-empty" data-act="pickfile">${esc(L('Click to add a photo'))}</div>`}</div>
        ${it.title || it.body ? `<div class="img-cap">${it.title ? `<b>${esc(it.title)}</b> ` : ''}${esc(U.plain(it.body, 120))}</div>` : ''}`;
    }

    let h = `<div class="c-head"><span class="c-ico">${T.icon}</span><span class="c-type">${esc(T.label)}</span>${statusHtml}</div>`;

    if (it.type === 'note') {
      h = `<div class="c-head"><span class="c-type">${it.title ? esc(it.title) : ''}</span></div><div class="c-note md">${U.md(it.body) || `<span class="muted">${esc(L('Double-click to write…'))}</span>`}</div>`;
      return h + meta(it);
    }

    h += `<div class="c-title">${titleHtml}</div>`;

    switch (it.type) {
      case 'objective':
        h += `<div class="c-prog"><b>${Number(it.progress) || 0}%</b>${progressBar(it.progress, tone(it.status))}</div>` + body(it);
        break;
      case 'milestone': {
        const d = it.due;
        h += `<div class="ms-date ${Rules.dueTone(it)}"><span class="dia">${U.icon('milestone')}</span><b>${d ? esc(U.fmtDate(d, true)) : esc(L('No date'))}</b><span class="rel">${d ? esc(done ? L('done') : U.rel(d)) : ''}</span></div>`;
        if (it.gate) h += `<div class="c-sub">${esc(L(it.gate))}</div>`;
        h += checklist(it, 6) + body(it, 100);
        break;
      }
      case 'task': {
        const pr = it.priority || 'Medium';
        h += `<div class="c-sub"><span class="prio p-${pr.toLowerCase()}">${esc(L('{p} priority', { p: L(pr) }))}</span>${it.start ? ` <span class="muted">${esc(L('from {d}', { d: U.fmtDate(it.start) }))}</span>` : ''}</div>`;
        h += body(it, 120) + checklist(it, 5);
        break;
      }
      case 'reminder':
        h += `<div class="rem-time ${Rules.isOverdue(it) ? 'bad' : ''}">${it.remindAt ? esc(U.fmtDT(it.remindAt)) : esc(L('No time set'))}${it.repeat && it.repeat !== 'none' ? ` <span class="chip">${esc(L('repeats {r}', { r: L(it.repeat) }))}</span>` : ''}</div>` + body(it, 100);
        if (!it.done) h += `<button class="btn xs" data-act="done">${esc(L('Mark done'))}</button>`;
        break;
      case 'issue': {
        h += `<div class="c-sub"><span class="sev s-${(it.severity || '').toLowerCase()}">${esc(L(it.severity || ''))}</span>${stepper(it.status)}</div>`;
        const facts = [it.partNo && `P/N <b>${esc(it.partNo)}</b>`, it.line && `@ ${esc(it.line)}`, it.qty && `${esc(L('Qty'))} ${esc(it.qty)}`].filter(Boolean);
        if (facts.length) h += `<div class="c-facts">${facts.join(' · ')}</div>`;
        h += body(it, 110);
        if (it.rootCause) h += `<div class="c-kv"><span>${esc(L('Root cause'))}</span>${esc(U.plain(it.rootCause, 90))}</div>`;
        else if ((it.whys || []).some(Boolean)) h += `<div class="c-kv"><span>${esc(L('Why'))} ×${it.whys.filter(Boolean).length}</span>${esc(U.plain(it.whys.filter(Boolean).pop(), 90))}</div>`;
        break;
      }
      case 'risk': {
        const r = Rules.rpn(it);
        h += `<div class="rpn-row"><div class="rpn ${Rules.rpnTone(r)}"><b>${r}</b><span>${esc(L('RPN'))}</span></div><div class="sod"><span>${esc(L('S'))} <b>${it.sev}</b></span><span>${esc(L('O'))} <b>${it.occ}</b></span><span>${esc(L('D'))} <b>${it.det}</b></span></div></div>`;
        h += body(it, 100);
        if (it.mitigation) h += `<div class="c-kv"><span>${esc(L('Mitigation'))}</span>${esc(U.plain(it.mitigation, 90))}</div>`;
        break;
      }
      case 'kpi': {
        const t = Rules.kpiTone(it);
        const last = (it.history || []).slice(-2);
        let trend = '';
        if (last.length === 2) {
          const d = Number(last[1].v) - Number(last[0].v);
          if (d) { const good = (d > 0) === (it.better !== 'lower'); trend = `<span class="trend ${good ? 'ok' : 'bad'}">${d > 0 ? '▲' : '▼'} ${U.fmtNum(Math.abs(d))}</span>`; }
        }
        h += `<div class="kpi-row"><div class="kpi-val ${t}">${U.fmtNum(it.value)}<small>${esc(it.unit || '')}</small></div>${trend}</div>`;
        h += `<div class="kpi-tgt">${esc(L('Target'))} ${it.better === 'lower' ? '≤' : '≥'} <b>${U.fmtNum(it.target)}</b> ${esc(it.unit || '')}${(it.history || []).length ? ` · ${esc(L('{n} readings', { n: it.history.length }))}` : ''}</div>`;
        h += spark(it.history, it.target, it.better) || `<div class="muted small">${esc(L('Record values to see the trend'))}</div>`;
        break;
      }
      case 'checklist':
        h += checklist(it, 12) || `<div class="muted small">${esc(L('Add items in the side panel'))}</div>`;
        break;
      case 'log': {
        const ent = (it.entries || []).slice(-4).reverse();
        h += ent.length ? `<ul class="c-log">${ent.map((e) => `<li><span class="t">${esc(U.fmtDT(e.t))}</span>${e.who ? `<b>${esc(e.who)}:</b> ` : ''}${esc(U.plain(e.text, 120))}</li>`).join('')}</ul>` : `<div class="muted small">${esc(L('No entries yet'))}</div>`;
        if ((it.entries || []).length > 4) h += `<div class="muted small">${esc(L('+ {n} older entries', { n: it.entries.length - 4 }))}</div>`;
        break;
      }
      case 'part': {
        const facts = [it.partNo && `P/N <b>${esc(it.partNo)}</b>`, it.qty && `${esc(L('Qty'))} ${esc(it.qty)}`, it.supplier && esc(it.supplier), it.po && `${esc(L('PO'))} ${esc(it.po)}`].filter(Boolean);
        if (facts.length) h += `<div class="c-facts">${facts.join(' · ')}</div>`;
        h += `<div class="c-sub">${dueChip(it, L('ETA'))}</div>` + body(it, 90);
        break;
      }
      case 'folder':
        h += folderCard(it) + body(it, 100);
        break;
      case 'file':
        h += it.fileId
          ? `<div class="file-box" data-act="openfile"><span class="ext" data-fileicon="${esc(it.fileId)}">${esc(L('FILE'))}</span><span class="file-name" data-filemeta="${esc(it.fileId)}">…</span></div>`
          : `<div class="img-empty" data-act="pickfile">${esc(L('Click to attach a file'))}</div>`;
        h += body(it, 100);
        break;
    }
    return h + meta(it);
  }

  return { html, spark, pill, progressBar, stepper, treeRows, folderSummary };
})();
