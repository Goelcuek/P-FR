/* HTML for a card on the canvas. Interactive bits carry data-act for the canvas click handler. */
'use strict';

const Cards = (() => {
  const esc = U.esc;

  function pill(status, act = true) {
    if (!status) return '';
    return `<span class="pill ${tone(status)}" ${act ? 'data-act="cycle" title="' + esc(L('Click to change status')) + '"' : ''}>${esc(L(status))}</span>`;
  }

  /* Status on a card: a small shape plus the word. The shape carries the meaning too (hollow = not started,
     half = under way, solid = done, crossed = stuck), so it reads without relying on colour alone. */
  function st(status) {
    if (!status) return '';
    return `<span class="st t-${tone(status)}" data-act="cycle" title="${esc(L('Click to change status'))}"><i></i>${esc(L(status))}</span>`;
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
    const T = TYPES[it.type];
    if (T.code && it.no) bits.push(`<span class="c-id" title="${esc(L('Card number'))}">${esc(T.code)}-${String(it.no).padStart(3, '0')}</span>`);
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
    return it.body ? `<div class="c-body">${clip(it.body, n)}</div>` : '';
  }
  /* A card the user made taller (it.h) shows its texts in full; otherwise they are shortened */
  let FULL = false;
  const SIZED = new Set(['frame', 'image', 'folder']);   // always sized by hand
  function clip(text, n) { return FULL ? esc(String(text || '').trim()) : esc(U.plain(text, n)); }
  const lim = (n) => (FULL ? 1000 : n);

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
  /* The explorer (js/explorer.js) fills .fx after the card is drawn */
  function folderCard(it) {
    return `<div class="fx" data-act="fx"></div>`;
  }

  function html(it) {
    const T = TYPES[it.type];
    FULL = !!it.h && !SIZED.has(it.type);
    const done = Rules.isDone(it);
    const titleHtml = it.title ? esc(it.title) : `<span class="muted">${it.type === 'note' ? '' : esc(L('Untitled {type}', { type: T.label }))}</span>`;

    if (it.type === 'frame') {
      return `<div class="f-label"><span>${it.title ? esc(it.title) : esc(L('Zone'))}</span></div>${it.body ? `<div class="f-note">${clip(it.body, 200)}</div>` : ''}`;
    }

    if (it.type === 'image') {
      return `<div class="img-wrap" data-act="lightbox">${it.fileId ? `<img data-file="${esc(it.fileId)}" alt="" draggable="false">` : `<div class="img-empty" data-act="pickfile">${esc(L('Click to add a photo'))}</div>`}</div>
        ${it.title || it.body ? `<div class="img-cap">${it.title ? `<b>${esc(it.title)}</b> ` : ''}${clip(it.body, 120)}</div>` : ''}`;
    }

    if (it.type === 'note') {
      const h = `<div class="c-head"><span class="c-type">${it.title ? esc(it.title) : ''}</span></div><div class="c-note md">${U.md(it.body) || `<span class="muted">${esc(L('Double-click to write…'))}</span>`}</div>`;
      return h + meta(it);
    }

    /* Each type has its own layout, so it is recognised by its shape before anything is read:
       action = round checkbox, milestone = calendar leaf, objective = progress ring, reminder = clock face,
       issue = solid severity block, risk = heat cell, KPI = big number, log = time line, file = document badge. */
    const title = (cls = '') => `<div class="c-title ${cls}">${titleHtml}</div>`;
    const kick = (extra = '', right = '') => `<div class="c-kick"><span class="k-ico">${T.icon}</span><span class="k-name">${esc(T.label)}</span>${extra}<span class="k-sp"></span>${right}</div>`;
    const status = STATUS[it.type] ? st(it.status) : '';
    let h = '';

    switch (it.type) {
      case 'task': {
        const pr = it.priority || 'Medium';
        const t = tone(it.status);
        const notes = [];
        if (it.status === 'In progress' || it.status === 'Blocked') notes.push(`<span class="tk-st t-${t}">${esc(L(it.status))}</span>`);
        if (pr !== 'Medium') notes.push(`<span class="prio p-${pr.toLowerCase()}">${esc(L('{p} priority', { p: L(pr) }))}</span>`);
        if (it.start) notes.push(`<span class="muted">${esc(L('from {d}', { d: U.fmtDate(it.start) }))}</span>`);
        h += `<div class="tk"><span class="tk-box t-${t}" data-act="cycle" title="${esc(L(it.status) + ' · ' + L('Click to change status'))}">${done ? U.icon('check') : ''}</span>`
          + `<div class="tk-main">${title()}${notes.length ? `<div class="tk-notes">${notes.join('')}</div>` : ''}</div></div>`;
        h += body(it, 120) + checklist(it, lim(5));
        break;
      }
      case 'checklist': {
        const p = Rules.checkProgress(it);
        h += kick() + title() + (checklist(it, lim(12)) || `<div class="muted small">${esc(L('Add items in the side panel'))}</div>`);
        break;
      }
      case 'reminder': {
        const at = it.remindAt ? new Date(it.remindAt) : null;
        const ok = at && !isNaN(at);
        h += `<div class="rm"><div class="rm-clock ${Rules.isOverdue(it) ? 'bad' : ''}${it.done ? ' done' : ''}"><b>${ok ? esc(U.fmtTime(at)) : '--:--'}</b><span>${ok ? esc(at.toLocaleDateString(LOCALE, { day: 'numeric', month: 'short' })) : esc(L('No time set'))}</span></div>`
          + `<div class="rm-main">${title()}<div class="rm-sub">${it.repeat && it.repeat !== 'none' ? esc(L('repeats {r}', { r: L(it.repeat) })) : esc(L(it.done ? 'Done' : Rules.isOverdue(it) ? 'Due now' : 'Scheduled'))}</div>`
          + `${it.done ? '' : `<button class="btn xs" data-act="done">${esc(L('Mark done'))}</button>`}</div></div>` + body(it, 100);
        break;
      }
      case 'objective': {
        const pct = Math.max(0, Math.min(100, Number(it.progress) || 0));
        const C = 2 * Math.PI * 21;
        h += `<div class="ob"><svg class="ring t-${tone(it.status)}" viewBox="0 0 52 52"><circle cx="26" cy="26" r="21" class="trk"/><circle cx="26" cy="26" r="21" class="val" stroke-dasharray="${(C * pct / 100).toFixed(1)} ${C.toFixed(1)}" transform="rotate(-90 26 26)"/><text x="26" y="30.5" text-anchor="middle">${pct}%</text></svg>`
          + `<div class="ob-main">${kick('', status)}${title('big')}</div></div>` + body(it);
        break;
      }
      case 'milestone': {
        const d = U.pdate(it.due);
        const rel = it.due ? (done ? L('done') : U.rel(it.due)) : L('No date');
        h += `<div class="ms"><div class="cal ${Rules.dueTone(it)}">${d ? `<span class="m">${esc(d.toLocaleDateString(LOCALE, { month: 'short' }).replace('.', ''))}</span><b>${d.getDate()}</b><span class="y">${d.getFullYear()}</span>` : '<b>?</b>'}</div>`
          + `<div class="ms-main">${kick('', status)}${title()}<div class="ms-rel ${Rules.dueTone(it)}">${it.gate ? `<span class="gate">${esc(L(it.gate))}</span>` : ''}${esc(rel)}</div></div></div>`;
        h += checklist(it, lim(6)) + body(it, 100);
        break;
      }
      case 'issue': {
        const sv = (it.severity || '').toLowerCase();
        h += `<div class="is-top">${it.severity ? `<span class="sevb s-${sv}">${esc(L(it.severity))}</span>` : ''}<span class="k-name">${esc(T.label)}</span></div>`;
        h += title() + `<div class="is-steps" data-act="cycle" title="${esc(L('Click to change status'))}">${stepper(it.status)}<span>${esc(L(it.status))}</span></div>`;
        const facts = [it.partNo && `P/N <b>${esc(it.partNo)}</b>`, it.line && `@ ${esc(it.line)}`, it.qty && `${esc(L('Qty'))} ${esc(it.qty)}`].filter(Boolean);
        if (facts.length) h += `<div class="c-facts">${facts.join(' · ')}</div>`;
        h += body(it, 110);
        if (FULL) {
          // Taller card: the whole problem-solving record
          const kv = (label, v) => (v ? `<div class="c-kv"><span>${esc(L(label))}</span>${clip(v)}</div>` : '');
          h += kv('Containment', it.containment);
          const whys = (it.whys || []).map((w, i) => [i + 1, w]).filter(([, w]) => w);
          if (whys.length) h += `<div class="c-kv"><span>${esc(L('5 Whys'))}</span><ol class="c-whys">${whys.map(([i, w]) => `<li value="${i}">${clip(w)}</li>`).join('')}</ol></div>`;
          h += kv('Root cause', it.rootCause) + kv('Corrective action', it.action);
        } else if (it.rootCause) h += `<div class="c-kv"><span>${esc(L('Root cause'))}</span>${clip(it.rootCause, 90)}</div>`;
        else if ((it.whys || []).some(Boolean)) h += `<div class="c-kv"><span>${esc(L('Why'))} ×${it.whys.filter(Boolean).length}</span>${clip(it.whys.filter(Boolean).pop(), 90)}</div>`;
        break;
      }
      case 'risk': {
        const r = Rules.rpn(it);
        h += `<div class="rk"><div class="heat t-${Rules.rpnTone(r)}"><b>${r}</b><span>${esc(L('RPN'))}</span></div>`
          + `<div class="rk-main">${kick('', status)}${title()}<div class="sod">${esc(L('S'))} <b>${it.sev}</b> · ${esc(L('O'))} <b>${it.occ}</b> · ${esc(L('D'))} <b>${it.det}</b></div></div></div>`;
        h += body(it, 100);
        if (it.mitigation) h += `<div class="c-kv"><span>${esc(L('Mitigation'))}</span>${clip(it.mitigation, 90)}</div>`;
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
        h += kick() + title('kpi-name');
        h += `<div class="kpi-row"><div class="kpi-val ${t}">${U.fmtNum(it.value)}<small>${esc(it.unit || '')}</small></div>${trend}</div>`;
        h += `<div class="kpi-tgt">${esc(L('Target'))} ${it.better === 'lower' ? '≤' : '≥'} <b>${U.fmtNum(it.target)}</b> ${esc(it.unit || '')}${(it.history || []).length ? ` · ${esc(L('{n} readings', { n: it.history.length }))}` : ''}</div>`;
        h += spark(it.history, it.target, it.better) || `<div class="muted small">${esc(L('Record values to see the trend'))}</div>`;
        break;
      }
      case 'log': {
        h += kick() + title();
        const ent = (it.entries || []).slice(-lim(4)).reverse();
        h += ent.length ? `<ul class="c-log">${ent.map((e) => `<li><span class="t">${esc(U.fmtDT(e.t))}</span>${e.who ? `<b>${esc(e.who)}:</b> ` : ''}${clip(e.text, 120)}</li>`).join('')}</ul>` : `<div class="muted small">${esc(L('No entries yet'))}</div>`;
        if ((it.entries || []).length > lim(4)) h += `<div class="muted small">${esc(L('+ {n} older entries', { n: it.entries.length - lim(4) }))}</div>`;
        break;
      }
      case 'part': {
        h += kick('', status);
        if (it.partNo) h += `<div class="pn">${esc(it.partNo)}</div>`;
        h += title();
        const facts = [it.qty && `${esc(L('Qty'))} <b>${esc(it.qty)}</b>`, it.supplier && esc(it.supplier), it.po && `${esc(L('PO'))} ${esc(it.po)}`].filter(Boolean);
        if (facts.length) h += `<div class="c-facts">${facts.join(' · ')}</div>`;
        h += `<div class="c-sub">${dueChip(it, L('ETA'))}</div>` + body(it, 90);
        break;
      }
      case 'folder':
        h += kick() + title() + body(it, 100) + folderCard(it);
        break;
      case 'file':
        h += it.fileId
          ? `<div class="fl" data-act="openfile"><span class="fbadge" data-fileicon="${esc(it.fileId)}">${esc(L('FILE'))}</span><div class="fl-main">${title()}<div class="file-name" data-filemeta="${esc(it.fileId)}">…</div></div></div>`
          : kick() + title() + `<div class="img-empty" data-act="pickfile">${esc(L('Click to attach a file'))}</div>`;
        h += body(it, 100);
        break;
      default:
        h += kick('', status) + title() + body(it);
    }
    return h + meta(it);
  }

  return { html, spark, pill, progressBar, stepper, treeRows, folderSummary };
})();
