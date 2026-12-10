/* Board sub-views: Actions list, Timeline (Gantt), Dashboard, printable Report. */
'use strict';

const esc = U.esc;
const typeName = (it) => TYPES[it.type].label;
const titleOf = (it) => it.title || (it.type === 'note' ? U.plain(it.body, 40) : '') || L('Untitled {type}', { type: typeName(it) });

/* =================== ACTIONS =================== */
const ActionsView = (() => {
  let root;
  let st = { scope: 'board', status: 'open', owner: '', type: '', q: '', sort: 'due', dir: 1, group: 'none' };

  function init() {
    root = U.$('#actionsView');
    st = { ...st, ...(Store.meta.actions || {}) };
  }
  const save = () => Store.setMeta({ actions: st });

  function rows() {
    const bid = Canvas.boardId;
    let list = (st.scope === 'all' ? Store.allItems() : Store.itemsOf(bid)).filter(Rules.isActionable);
    const q = U.fold(st.q.trim());
    list = list.filter((it) => {
      if (st.type && it.type !== st.type) return false;
      if (st.owner === '__none' ? it.owner : st.owner && it.owner !== st.owner) return false;
      if (q && !Rules.searchText(it).includes(q)) return false;
      const done = Rules.isDone(it);
      const n = U.daysUntil(Rules.due(it));
      switch (st.status) {
        case 'open': return !done;
        case 'overdue': return Rules.isOverdue(it);
        case 'week': return !done && n !== null && n <= 7;
        case 'done': return done;
        default: return true;
      }
    });
    const key = {
      due: (it) => Rules.due(it) || '9999',
      title: (it) => U.fold(titleOf(it)),
      owner: (it) => U.fold(it.owner || '~'),
      status: (it) => Rules.statusOf(it) || '',
      type: (it) => it.type,
      prio: (it) => -(it.type === 'issue' ? SEVERITY.indexOf(it.severity) + 1 : it.type === 'risk' ? Rules.rpn(it) / 100 : PRIORITY.indexOf(it.priority) + 1),
      board: (it) => (Store.board(it.boardId) || {}).name || '',
      updated: (it) => -(it.updated || 0),
    }[st.sort] || ((it) => Rules.due(it));
    list.sort((a, b) => { const x = key(a), y = key(b); return (x < y ? -1 : x > y ? 1 : 0) * st.dir; });
    return list;
  }

  function prioCell(it) {
    if (it.type === 'issue') return `<span class="sev s-${(it.severity || '').toLowerCase()}">${esc(L(it.severity))}</span>`;
    if (it.type === 'risk') { const r = Rules.rpn(it); return `<span class="rpn-mini ${Rules.rpnTone(r)}">${esc(L('RPN'))} ${r}</span>`; }
    if (it.type === 'task') return `<span class="prio p-${(it.priority || 'medium').toLowerCase()}">${esc(L(it.priority))}</span>`;
    return '';
  }

  function statusCell(it) {
    if (STATUS[it.type]) return `<select class="inp sm st-sel ${tone(it.status)}" data-id="${esc(it.id)}">${STATUS[it.type].map((s) => `<option value="${esc(s)}" ${s === it.status ? 'selected' : ''}>${esc(L(s))}</option>`).join('')}</select>`;
    return Cards.pill(Rules.statusOf(it), false);
  }

  function render() {
    if (!root) return;
    const list = rows();
    const owners = Store.owners();
    const th = (k, l) => `<th data-sort="${k}" class="${st.sort === k ? 'sorted' : ''}">${esc(L(l))}${st.sort === k ? (st.dir > 0 ? ' ▲' : ' ▼') : ''}</th>`;
    const showBoard = st.scope === 'all';
    const rowHtml = (it) => {
      const due = Rules.due(it);
      const done = Rules.isDone(it);
      return `<tr data-id="${esc(it.id)}" class="${done ? 'done' : ''} ${Rules.isOverdue(it) ? 'overdue' : ''}">
        <td class="ck"><input type="checkbox" ${done ? 'checked' : ''} data-done="${esc(it.id)}" title="${L("Mark done")}"></td>
        <td><span class="tbadge" style="--tc:${TYPES[it.type].color}">${TYPES[it.type].icon}${esc(typeName(it))}</span></td>
        <td class="ttl">${esc(titleOf(it))}${it.type === 'checklist' || (it.checklist || []).length ? ` <span class="muted small">${Rules.checkProgress(it).done}/${Rules.checkProgress(it).total}</span>` : ''}${(it.tags || []).map((t) => ` <span class="chip tag">#${esc(t)}</span>`).join('')}</td>
        <td>${it.owner ? `${U.avatar(it.owner, 'xs')} ${esc(it.owner)}` : '<span class="muted">–</span>'}</td>
        <td class="due ${Rules.dueTone(it)}">${due ? `${esc(U.fmtDate(due))}<div class="small">${esc(done ? '' : U.rel(due))}</div>` : '<span class="muted">–</span>'}</td>
        <td>${statusCell(it)}</td>
        <td>${prioCell(it)}</td>
        ${showBoard ? `<td class="small">${esc((Store.board(it.boardId) || {}).name || '')}</td>` : ''}
      </tr>`;
    };
    let tbody = '';
    if (st.group === 'owner' || st.group === 'type') {
      const groups = new Map();
      for (const it of list) {
        const g = st.group === 'owner' ? (it.owner || L('Unassigned')) : typeName(it);
        if (!groups.has(g)) groups.set(g, []);
        groups.get(g).push(it);
      }
      for (const [g, items] of [...groups.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
        const od = items.filter(Rules.isOverdue).length;
        tbody += `<tr class="grp"><td colspan="${showBoard ? 8 : 7}">${st.group === 'owner' ? U.avatar(g === L('Unassigned') ? '' : g, 'xs') : ''} <b>${esc(g)}</b> <span class="muted">${items.length}</span>${od ? ` <span class="pill bad">${esc(L('{n} overdue', { n: od }))}</span>` : ''}</td></tr>`;
        tbody += items.map(rowHtml).join('');
      }
    } else tbody = list.map(rowHtml).join('');

    const total = list.length, overdue = list.filter(Rules.isOverdue).length;
    root.innerHTML = `
      <div class="vbar">
        <div class="seg">${[['board', 'This project'], ['all', 'All projects']].map(([v, l]) => `<button class="segb ${st.scope === v ? 'on' : ''}" data-scope="${v}">${esc(L(l))}</button>`).join('')}</div>
        <div class="seg">${[['open', 'Open'], ['overdue', 'Overdue'], ['week', 'Due ≤ 7 days'], ['done', 'Done'], ['all', 'All']].map(([v, l]) => `<button class="segb ${st.status === v ? 'on' : ''}" data-status="${v}">${esc(L(l))}</button>`).join('')}</div>
        <select class="inp sm" data-f="owner"><option value="">${L("All owners")}</option><option value="__none" ${st.owner === '__none' ? 'selected' : ''}>${L("Unassigned")}</option>${owners.map((o) => `<option ${o === st.owner ? 'selected' : ''}>${esc(o)}</option>`).join('')}</select>
        <select class="inp sm" data-f="type"><option value="">${L("All types")}</option>${ACTIONABLE.map((t) => `<option value="${t}" ${t === st.type ? 'selected' : ''}>${esc(TYPES[t].label)}</option>`).join('')}</select>
        <select class="inp sm" data-f="group"><option value="none">${L("No grouping")}</option><option value="owner" ${st.group === 'owner' ? 'selected' : ''}>${L("Group by owner")}</option><option value="type" ${st.group === 'type' ? 'selected' : ''}>${L("Group by type")}</option></select>
        <input class="inp sm" data-f="q" placeholder="${L("Search…")}" value="${esc(st.q)}">
        <span class="spacer"></span>
        <span class="muted small">${esc(L('{n} items', { n: total }))}${overdue ? ` · <b class="bad-t">${esc(L('{n} overdue', { n: overdue }))}</b>` : ''}</span>
        <button class="btn sm" data-a="csv" title="${L("Open in Excel")}">${L("Export CSV")}</button>
        <button class="btn sm primary" data-a="new">${L("New action")}</button>
      </div>
      <div class="tbl-wrap"><table class="tbl">
        <thead><tr><th></th>${th('type', 'Type')}${th('title', 'What')}${th('owner', 'Who')}${th('due', 'When')}${th('status', 'Status')}${th('prio', 'Priority')}${showBoard ? th('board', 'Project') : ''}</tr></thead>
        <tbody>${tbody || `<tr><td colspan="8" class="empty">${esc(L('Nothing here.'))} ${esc(L(st.status === 'overdue' ? 'No overdue items.' : 'Add actions, issues or milestones on the canvas.'))}</td></tr>`}</tbody>
      </table></div>`;
    bind(list);
  }

  function bind(list) {
    root.querySelectorAll('[data-scope]').forEach((b) => { b.onclick = () => { st.scope = b.dataset.scope; save(); render(); }; });
    root.querySelectorAll('[data-status]').forEach((b) => { b.onclick = () => { st.status = b.dataset.status; save(); render(); }; });
    root.querySelectorAll('[data-sort]').forEach((b) => { b.onclick = () => { const k = b.dataset.sort; st.dir = st.sort === k ? -st.dir : 1; st.sort = k; save(); render(); }; });
    root.querySelectorAll('select[data-f]').forEach((s) => { s.onchange = () => { st[s.dataset.f] = s.value; save(); render(); }; });
    const q = root.querySelector('input[data-f=q]');
    q.oninput = U.debounce(() => { st.q = q.value; save(); render(); const n = root.querySelector('input[data-f=q]'); n.focus(); n.setSelectionRange(n.value.length, n.value.length); }, 250);
    root.querySelectorAll('[data-done]').forEach((c) => {
      c.onclick = (e) => e.stopPropagation();
      c.onchange = () => { const it = Store.item(c.dataset.done); Store.update('items', it.id, Rules.donePatch(it, c.checked)); };
    });
    root.querySelectorAll('.st-sel').forEach((s) => {
      s.onclick = (e) => e.stopPropagation();
      s.onchange = () => Store.update('items', s.dataset.id, { status: s.value });
    });
    root.querySelectorAll('tbody tr[data-id]').forEach((tr) => {
      tr.onclick = () => { App.select([tr.dataset.id]); root.querySelectorAll('tr.sel').forEach((x) => x.classList.remove('sel')); tr.classList.add('sel'); };
      tr.ondblclick = () => App.focusItem(tr.dataset.id);
    });
    root.querySelector('[data-a=csv]').onclick = () => exportCsv(list);
    root.querySelector('[data-a=new]').onclick = () => {
      if (!Canvas.boardId) return;
      Canvas.addItem('task');
    };
  }

  function exportCsv(list) {
    // Turkish Excel expects ';' between columns
    const sep = LANG === 'tr' ? ';' : ',';
    const head = ['Project', 'Type', 'Title', 'Owner', 'Due', 'Status', 'Priority/Severity', 'Part no', 'Line', 'Description', 'Created', 'Completed'].map((h) => L(h));
    const lines = [head.join(sep)];
    for (const it of list) {
      lines.push([
        (Store.board(it.boardId) || {}).name, typeName(it), titleOf(it), it.owner, Rules.due(it), L(Rules.statusOf(it)),
        it.type === 'issue' ? L(it.severity) : it.type === 'risk' ? L('RPN') + ' ' + Rules.rpn(it) : L(it.priority || ''),
        it.partNo, it.line, U.plain(it.body, 500), it.created ? new Date(it.created).toISOString().slice(0, 10) : '', it.doneAt ? new Date(it.doneAt).toISOString().slice(0, 10) : '',
      ].map(U.csvCell).join(sep));
    }
    U.download(`${L('actions')}-${U.todayStr()}.csv`, '﻿' + lines.join('\r\n'), 'text/csv;charset=utf-8');
  }

  return { init, render };
})();

/* =================== TIMELINE =================== */
const TimelineView = (() => {
  let root;
  let zoom = 'week';
  const DAYW = { day: 34, week: 14, month: 4 };
  const LANES = ['milestone', 'objective', 'task', 'issue', 'part', 'risk', 'checklist', 'reminder'];
  const LANE_NAMES = { milestone: 'Milestones', objective: 'Objectives', task: 'Actions', issue: 'Issues / NCRs', part: 'Parts / Orders', risk: 'Risks', checklist: 'Checklists', reminder: 'Reminders' };

  function init() { root = U.$('#timelineView'); zoom = Store.meta.tlZoom || 'week'; }

  function render() {
    if (!root) return;
    const bid = Canvas.boardId;
    const items = Store.itemsOf(bid).filter((it) => LANES.includes(it.type));
    const dated = items.filter((it) => Rules.due(it));
    const undated = items.filter((it) => !Rules.due(it) && !Rules.isDone(it));
    const today = U.todayStr();
    let min = U.addDays(today, -14), max = U.addDays(today, 60);
    for (const it of dated) {
      const s = it.start || Rules.due(it), e = Rules.due(it);
      if (s < min) min = U.addDays(s, -7);
      if (e > max) max = U.addDays(e, 14);
    }
    // start on a Monday
    const md = U.pdate(min); md.setDate(md.getDate() - ((md.getDay() + 6) % 7)); min = U.dstr(md);
    const days = U.diffDays(min, max) + 1;
    const dw = DAYW[zoom];
    const W = days * dw;
    const X = (d) => U.diffDays(min, d) * dw;

    // headers
    let months = '', ticks = '', shades = '';
    for (let i = 0; i < days; i++) {
      const d = U.pdate(U.addDays(min, i));
      if (d.getDate() === 1 || i === 0) months += `<div class="tl-month" style="left:${i * dw}px">${esc(d.toLocaleDateString(LOCALE, { month: 'long', year: 'numeric' }))}</div>`;
      const wd = d.getDay();
      if (zoom === 'day') ticks += `<div class="tl-tick ${wd === 0 || wd === 6 ? 'we' : ''}" style="left:${i * dw}px;width:${dw}px">${d.getDate()}<small>${[...L('SMTWTFS')][wd]}</small></div>`;
      else if (zoom === 'week' && wd === 1) ticks += `<div class="tl-tick" style="left:${i * dw}px;width:${dw * 7}px">${L('W')}${isoWeek(d)}<small>${d.getDate()}/${d.getMonth() + 1}</small></div>`;
      else if (zoom === 'month' && wd === 1 && isoWeek(d) % 2 === 1) ticks += `<div class="tl-tick" style="left:${i * dw}px;width:${dw * 14}px">${L('W')}${isoWeek(d)}</div>`;
      if (zoom !== 'month' && (wd === 0 || wd === 6)) shades += `<div class="tl-we" style="left:${i * dw}px;width:${dw}px"></div>`;
      if (wd === 1) shades += `<div class="tl-wk" style="left:${i * dw}px"></div>`;
    }

    // rows
    let rowsHtml = '', labels = '';
    let y = 0;
    const RH = 34;
    const sortKey = (it) => (it.start || Rules.due(it));
    for (const lane of LANES) {
      const li = dated.filter((it) => it.type === lane).sort((a, b) => sortKey(a).localeCompare(sortKey(b)));
      if (!li.length) continue;
      labels += `<div class="tl-lane" style="top:${y}px">${esc(L(LANE_NAMES[lane]))}</div>`;
      rowsHtml += `<div class="tl-lanebg" style="top:${y}px;width:${W}px"></div>`;
      y += 26;
      for (const it of li) {
        const due = Rules.due(it);
        const done = Rules.isDone(it);
        const cls = `${done ? 'done' : ''} ${Rules.isOverdue(it) ? 'overdue' : ''}`;
        labels += `<div class="tl-label ${cls}" style="top:${y}px" data-id="${esc(it.id)}" title="${esc(titleOf(it))}">${it.owner ? U.avatar(it.owner, 'xs') : ''}<span>${esc(titleOf(it))}</span></div>`;
        if (it.type === 'milestone') {
          rowsHtml += `<div class="tl-ms ${cls}" data-id="${esc(it.id)}" data-mode="move" style="left:${X(due) + dw / 2 - 9}px;top:${y + 7}px;--tc:${TYPES.milestone.color}" title="${esc(titleOf(it))} · ${esc(U.fmtDate(due, true))}"></div><div class="tl-txt" style="left:${X(due) + dw / 2 + 14}px;top:${y + 8}px">${esc(titleOf(it))}</div>`;
        } else {
          const s = it.start && it.start <= due ? it.start : due;
          const left = X(s), w = Math.max(dw, X(due) - X(s) + dw);
          const p = it.type === 'objective' ? Number(it.progress) || 0 : (it.checklist || []).length ? (Rules.checkProgress(it).done / it.checklist.length) * 100 : done ? 100 : 0;
          rowsHtml += `<div class="tl-bar ${cls}" data-id="${esc(it.id)}" data-mode="move" style="left:${left}px;top:${y + 6}px;width:${w}px;--tc:${TYPES[it.type].color}" title="${esc(titleOf(it))}\n${it.start ? esc(U.fmtDate(it.start)) + ' → ' : ''}${esc(U.fmtDate(due, true))}${it.owner ? ' · ' + esc(it.owner) : ''}">
            <span class="fill" style="width:${p}%"></span><span class="lbl">${w > 60 ? esc(titleOf(it)) : ''}</span>${it.type === 'task' ? '<span class="h-end" data-mode="end"></span><span class="h-start" data-mode="start"></span>' : ''}</div>`;
          if (w <= 60) rowsHtml += `<div class="tl-txt" style="left:${left + w + 6}px;top:${y + 8}px">${esc(titleOf(it))}</div>`;
        }
        y += RH;
      }
    }

    // edges as dependency lines between dated items
    let deps = '';
    const pos = {};
    // compute y positions from labels
    {
      let yy = 0;
      for (const lane of LANES) {
        const li = dated.filter((it) => it.type === lane).sort((a, b) => sortKey(a).localeCompare(sortKey(b)));
        if (!li.length) continue;
        yy += 26;
        for (const it of li) { pos[it.id] = { y: yy + RH / 2 - 2, xs: X(it.start && it.start <= Rules.due(it) ? it.start : Rules.due(it)), xe: X(Rules.due(it)) + dw }; yy += RH; }
      }
    }
    for (const e of Store.edgesOf(bid)) {
      const a = pos[e.from], b = pos[e.to];
      if (!a || !b) continue;
      const x1 = a.xe, x2 = b.xs, mid = Math.max(x1 + 10, (x1 + x2) / 2);
      const late = x2 < x1 - 1;
      deps += `<path d="M${x1},${a.y} C${mid},${a.y} ${Math.min(mid, x2 - 10)},${b.y} ${x2},${b.y}" class="${late ? 'late' : ''}"/>`;
    }

    const todayX = X(today);
    root.innerHTML = `
      <div class="vbar">
        <div class="seg">${['day', 'week', 'month'].map((z) => `<button class="segb ${zoom === z ? 'on' : ''}" data-z="${z}">${esc(L({ day: 'Day', week: 'Week', month: 'Month' }[z]))}</button>`).join('')}</div>
        <button class="btn sm" data-a="today">${L("Today")}</button>
        <span class="muted small">${L("Drag bars to reschedule · drag a bar's right edge to change its duration · click to edit")}</span>
        <span class="spacer"></span>
        ${undated.length ? `<span class="muted small">${esc(L('{n} open items without a date', { n: undated.length }))}</span>` : ''}
      </div>
      <div class="tl">
        <div class="tl-left"><div class="tl-head-l">${L("Item")}</div><div class="tl-labels" style="height:${y + 20}px">${labels}</div></div>
        <div class="tl-right">
          <div class="tl-scroll" style="width:${W}px">
            <div class="tl-head"><div class="tl-months">${months}</div><div class="tl-ticks">${ticks}</div></div>
            <div class="tl-body" style="height:${Math.max(y + 20, 200)}px">${shades}
              <svg class="tl-deps" width="${W}" height="${y + 20}">${deps}</svg>
              ${rowsHtml}
              <div class="tl-today" style="left:${todayX + dw / 2}px"><span>${L("Today")}</span></div>
            </div>
          </div>
        </div>
      </div>
      ${!dated.length ? '<div class="empty big">' + L("No dated items yet. Give milestones, actions or issues a due date and they appear here.") + '</div>' : ''}
      ${undated.length ? `<div class="tl-undated"><b>${L("No date:")}</b> ${undated.map((it) => `<span class="chip link" data-id="${esc(it.id)}">${esc(titleOf(it))}</span>`).join(' ')}</div>` : ''}`;

    const right = root.querySelector('.tl-right');
    const left = root.querySelector('.tl-left');
    right.onscroll = () => { left.scrollTop = right.scrollTop; };
    left.onwheel = (e) => { right.scrollTop += e.deltaY; };
    if (root._scrollX == null || root._zoom !== zoom) right.scrollLeft = Math.max(0, todayX - right.clientWidth / 3);
    else { right.scrollLeft = root._scrollX; right.scrollTop = root._scrollY; }
    root._zoom = zoom;
    right.addEventListener('scroll', () => { root._scrollX = right.scrollLeft; root._scrollY = right.scrollTop; });

    root.querySelectorAll('[data-z]').forEach((b) => { b.onclick = () => { zoom = b.dataset.z; Store.setMeta({ tlZoom: zoom }); render(); }; });
    root.querySelector('[data-a=today]').onclick = () => { right.scrollLeft = Math.max(0, todayX - right.clientWidth / 3); };
    root.querySelectorAll('.tl-label, .tl-undated [data-id]').forEach((n) => { n.onclick = () => App.select([n.dataset.id]); n.ondblclick = () => App.focusItem(n.dataset.id); });
    bindDrag(dw);
  }

  function bindDrag(dw) {
    root.querySelectorAll('.tl-bar, .tl-ms').forEach((bar) => {
      bar.onpointerdown = (e) => {
        e.preventDefault();
        const id = bar.dataset.id;
        const mode = e.target.dataset.mode || 'move';
        const it = Store.item(id);
        const sx = e.clientX;
        const ol = parseFloat(bar.style.left), ow = parseFloat(bar.style.width) || 0;
        let delta = 0, moved = false;
        bar.setPointerCapture(e.pointerId);
        bar.classList.add('dragging');
        bar.onpointermove = (ev) => {
          delta = Math.round((ev.clientX - sx) / dw);
          if (Math.abs(ev.clientX - sx) > 3) moved = true;
          if (mode === 'move') bar.style.left = ol + delta * dw + 'px';
          if (mode === 'end') bar.style.width = Math.max(dw, ow + delta * dw) + 'px';
          if (mode === 'start') { const nd = Math.min(delta, Math.round(ow / dw) - 1); bar.style.left = ol + nd * dw + 'px'; bar.style.width = ow - nd * dw + 'px'; }
          bar.title = L('{n} days', { n: (delta > 0 ? '+' : '') + delta });
        };
        bar.onpointerup = () => {
          bar.onpointermove = bar.onpointerup = null;
          bar.classList.remove('dragging');
          if (!moved) { App.select([id]); return; }
          if (!delta) return render();
          const dueKey = it.type === 'part' ? 'eta' : 'due';
          const patch = {};
          if (it.type === 'reminder') {
            const d = new Date(it.remindAt); d.setDate(d.getDate() + delta);
            Object.assign(patch, { remindAt: U.dtLocal(d), notifiedFor: null });
          } else if (mode === 'move') {
            patch[dueKey] = U.addDays(it[dueKey], delta);
            if (it.start) patch.start = U.addDays(it.start, delta);
          } else if (mode === 'end') {
            const nd = U.addDays(it.due, delta);
            patch.due = it.start && nd < it.start ? it.start : nd;
          } else if (mode === 'start') {
            const base = it.start || it.due;
            const ns = U.addDays(base, delta);
            patch.start = ns > it.due ? it.due : ns;
          }
          Store.update('items', id, patch, { label: 'Reschedule' });
          toast(L('Moved “{t}” by {n} days', { t: titleOf(it), n: (delta > 0 ? '+' : '') + delta }), { actions: [{ label: L('Undo'), fn: () => App.undo() }] });
        };
      };
    });
  }

  function isoWeek(d) {
    const t = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()));
    const day = t.getUTCDay() || 7;
    t.setUTCDate(t.getUTCDate() + 4 - day);
    const y0 = new Date(Date.UTC(t.getUTCFullYear(), 0, 1));
    return Math.ceil(((t - y0) / 86400000 + 1) / 7);
  }

  return { init, render, isoWeek };
})();

/* =================== DASHBOARD =================== */
const Metrics = {
  of(items) {
    const act = items.filter(Rules.isActionable);
    const open = act.filter((i) => !Rules.isDone(i));
    const overdue = open.filter(Rules.isOverdue);
    const week = open.filter((i) => { const n = U.daysUntil(Rules.due(i)); return n !== null && n >= 0 && n <= 7; });
    const issues = items.filter((i) => i.type === 'issue');
    const openIssues = issues.filter((i) => !Rules.isDone(i));
    const risks = items.filter((i) => i.type === 'risk' && !Rules.isDone(i)).sort((a, b) => Rules.rpn(b) - Rules.rpn(a));
    const ms = items.filter((i) => i.type === 'milestone').sort((a, b) => (a.due || '9').localeCompare(b.due || '9'));
    const kpis = items.filter((i) => i.type === 'kpi');
    const doneRecent = act.filter((i) => i.doneAt && Date.now() - i.doneAt < 7 * 86400000);
    const tasks = items.filter((i) => i.type === 'task');
    const msDone = ms.filter(Rules.isDone).length;
    let health = 'ok';
    if (overdue.length || openIssues.some((i) => i.severity === 'Critical' || i.severity === 'Safety') || ms.some((m) => m.status === 'Slipped' || (Rules.isOverdue(m)))) health = 'bad';
    else if (week.length > 5 || risks.some((r) => Rules.rpn(r) >= 200) || ms.some((m) => m.status === 'At risk')) health = 'warn';
    return { act, open, overdue, week, issues, openIssues, risks, ms, kpis, doneRecent, tasks, msDone, health };
  },
};

const DashView = (() => {
  let root;
  function init() { root = U.$('#dashView'); }

  function tile(label, value, sub, t = '', filter) {
    return `<div class="tile ${t}" ${filter ? `data-filter="${filter}"` : ''}><div class="tile-v">${value}</div><div class="tile-l">${esc(L(label))}</div>${sub ? `<div class="tile-s">${sub}</div>` : ''}</div>`;
  }

  function render() {
    if (!root) return;
    const b = Store.board(Canvas.boardId);
    if (!b) return;
    const items = Store.itemsOf(b.id);
    const m = Metrics.of(items);
    const healthTxt = L({ ok: 'On track', warn: 'Needs attention', bad: 'Action required' }[m.health]);
    const manual = b.rag ? { G: 'ok', A: 'warn', R: 'bad' }[b.rag] : null;
    const nextMs = m.ms.find((x) => !Rules.isDone(x));
    const sevCount = SEVERITY.map((s) => [s, m.openIssues.filter((i) => i.severity === s).length]);
    const maxSev = Math.max(1, ...sevCount.map((x) => x[1]));

    const ownerMap = new Map();
    for (const it of m.open) { const o = it.owner || L('Unassigned'); const r = ownerMap.get(o) || { n: 0, od: 0 }; r.n++; if (Rules.isOverdue(it)) r.od++; ownerMap.set(o, r); }
    const owners = [...ownerMap.entries()].sort((a, b2) => b2[1].n - a[1].n).slice(0, 10);
    const maxO = Math.max(1, ...owners.map((o) => o[1].n));

    const sop = b.sop ? U.daysUntil(b.sop) : null;
    const tp = m.tasks.length ? Math.round((m.tasks.filter(Rules.isDone).length / m.tasks.length) * 100) : null;

    root.innerHTML = `
      <div class="dash">
        <div class="dash-head">
          <div><h2>${esc(b.name)}</h2><div class="muted">${[b.customer, b.partNo, b.sop ? `${L('SOP')} ${U.fmtDate(b.sop, true)}` : ''].filter(Boolean).map(esc).join(' · ')}</div></div>
          <div class="health ${manual || m.health}"><span class="dot"></span><div><b>${esc(manual ? L({ G: 'Green', A: 'Amber', R: 'Red' }[b.rag]) : healthTxt)}</b><div class="small">${esc(L(manual ? 'Status set manually' : 'Automatic status'))} · <a href="#" data-a="rag">${L("change")}</a></div></div></div>
        </div>
        <div class="tiles">
          ${tile('Open items', m.open.length, esc(L('{n} due in 7 days', { n: m.week.length })), '', 'open')}
          ${tile('Overdue', m.overdue.length, esc(L(m.overdue.length ? 'Needs follow-up' : 'All on time')), m.overdue.length ? 'bad' : 'ok', 'overdue')}
          ${tile('Open issues', m.openIssues.length, esc(L('{n} critical / safety', { n: m.openIssues.filter((i) => ['Critical', 'Safety'].includes(i.severity)).length })), m.openIssues.length ? 'warn' : '', 'issues')}
          ${tile('Milestones', `${m.msDone}/${m.ms.length}`, nextMs ? `${esc(L('Next:'))} ${esc(titleOf(nextMs))} · ${esc(U.rel(nextMs.due))}` : esc(L('None pending')))}
          ${tile('Top risk RPN', m.risks.length ? Rules.rpn(m.risks[0]) : '–', m.risks.length ? esc(titleOf(m.risks[0])) : esc(L('No open risks')), m.risks.length ? Rules.rpnTone(Rules.rpn(m.risks[0])) : '')}
          ${sop !== null ? tile(sop >= 0 ? 'Days to SOP' : 'Days since SOP', Math.abs(sop), esc(U.fmtDate(b.sop, true)), sop < 14 && sop >= 0 ? 'warn' : '') : tile('Actions done', tp === null ? '–' : tp + '%', esc(L('{n} closed this week', { n: m.doneRecent.length })))}
        </div>
        <div class="dash-grid">
          <section class="panel">
            <h3>${L("Milestones")}</h3>
            ${m.ms.length ? `<ol class="ms-list">${m.ms.map((x) => { const p = Rules.checkProgress(x); return `<li class="${Rules.isDone(x) ? 'done' : ''} ${Rules.isOverdue(x) ? 'overdue' : ''}" data-id="${esc(x.id)}"><span class="dia ${tone(x.status)}"></span><div class="grow"><b>${esc(titleOf(x))}</b><div class="small muted">${esc(U.fmtDate(x.due, true))} · ${esc(Rules.isDone(x) ? L('done') : U.rel(x.due))}${x.owner ? ' · ' + esc(x.owner) : ''}</div>${p.total ? Cards.progressBar((p.done / p.total) * 100, p.done === p.total ? 'ok' : '') : ''}</div>${Cards.pill(x.status, false)}</li>`; }).join('')}</ol>` : '<div class="empty">' + L("No milestones yet") + '</div>'}
          </section>
          <section class="panel">
            <h3>${L("Overdue & due this week")}</h3>
            ${[...m.overdue, ...m.week.filter((i) => !m.overdue.includes(i))].slice(0, 12).map((it) => `<div class="li-row ${Rules.isOverdue(it) ? 'overdue' : ''}" data-id="${esc(it.id)}"><span class="tbadge" style="--tc:${TYPES[it.type].color}">${TYPES[it.type].icon}</span><span class="grow">${esc(titleOf(it))}</span>${it.owner ? U.avatar(it.owner, 'xs') : ''}<span class="due ${Rules.dueTone(it)}">${esc(U.rel(Rules.due(it)))}</span></div>`).join('') || '<div class="empty">' + L("Nothing overdue or due this week.") + '</div>'}
          </section>
          <section class="panel">
            <h3>${L("Open issues by severity")}</h3>
            <div class="hbars">${sevCount.map(([s, n]) => `<div class="hb"><span class="sev s-${s.toLowerCase()}">${esc(L(s))}</span><div class="hb-track"><div class="hb-fill s-${s.toLowerCase()}" style="width:${(n / maxSev) * 100}%"></div></div><b>${n}</b></div>`).join('')}</div>
            ${m.openIssues.slice(0, 6).map((it) => `<div class="li-row" data-id="${esc(it.id)}"><span class="sev s-${(it.severity || '').toLowerCase()}">${esc(L(it.severity))}</span><span class="grow">${esc(titleOf(it))}</span>${Cards.stepper(it.status)}</div>`).join('')}
          </section>
          <section class="panel">
            <h3>${L("Workload by owner")}</h3>
            ${owners.length ? `<div class="hbars">${owners.map(([o, r]) => `<div class="hb" data-owner="${esc(o)}">${U.avatar(o === L('Unassigned') ? '' : o, 'xs') || '<span class="avatar xs empty">?</span>'}<span class="hb-name">${esc(o)}</span><div class="hb-track"><div class="hb-fill" style="width:${(r.n / maxO) * 100}%"></div>${r.od ? `<div class="hb-fill bad" style="width:${(r.od / maxO) * 100}%"></div>` : ''}</div><b>${r.n}${r.od ? ` <span class="bad-t">(${r.od})</span>` : ''}</b></div>`).join('')}</div><div class="small muted">${L("Open items · (overdue)")}</div>` : '<div class="empty">' + L("No open items") + '</div>'}
          </section>
          <section class="panel">
            <h3>${L("KPIs")}</h3>
            ${m.kpis.length ? `<div class="kpi-grid">${m.kpis.map((k) => `<div class="kpi-tile ${Rules.kpiTone(k)}" data-id="${esc(k.id)}"><div class="small">${esc(titleOf(k))}</div><div class="kpi-val">${U.fmtNum(k.value)}<small>${esc(k.unit || '')}</small></div><div class="small muted">${esc(L('target'))} ${k.better === 'lower' ? '≤' : '≥'} ${U.fmtNum(k.target)}</div>${Cards.spark(k.history, k.target, k.better, 160, 30)}</div>`).join('')}</div>` : '<div class="empty">' + L("Add KPI cards to track scrap, OEE, output, ppm…") + '</div>'}
          </section>
          <section class="panel">
            <h3>${L("Top risks")}</h3>
            ${m.risks.length ? `<table class="tbl compact"><thead><tr><th>${L("Risk")}</th><th>${L("S")}</th><th>${L("O")}</th><th>${L("D")}</th><th>${L('RPN')}</th><th>${L("Owner")}</th></tr></thead><tbody>${m.risks.slice(0, 8).map((r) => `<tr data-id="${esc(r.id)}"><td>${esc(titleOf(r))}</td><td>${r.sev}</td><td>${r.occ}</td><td>${r.det}</td><td><span class="rpn-mini ${Rules.rpnTone(Rules.rpn(r))}">${Rules.rpn(r)}</span></td><td>${esc(r.owner || '')}</td></tr>`).join('')}</tbody></table>` : '<div class="empty">' + L("No open risks") + '</div>'}
          </section>
          <section class="panel wide">
            <h3>${L("Completed in the last 7 days")}</h3>
            ${m.doneRecent.length ? m.doneRecent.sort((a, b2) => b2.doneAt - a.doneAt).map((it) => `<div class="li-row done" data-id="${esc(it.id)}"><span class="ok-t">${U.icon('check')}</span><span class="grow">${esc(titleOf(it))}</span>${it.owner ? U.avatar(it.owner, 'xs') : ''}<span class="small muted">${esc(U.ago(it.doneAt))}</span></div>`).join('') : '<div class="empty">' + L("Nothing closed yet this week") + '</div>'}
          </section>
        </div>
      </div>`;
    root.querySelectorAll('[data-id]').forEach((n) => { n.onclick = () => App.select([n.dataset.id]); n.ondblclick = () => App.focusItem(n.dataset.id); });
    root.querySelectorAll('[data-filter]').forEach((n) => {
      n.onclick = () => {
        const f = n.dataset.filter;
        Store.setMeta({ actions: { ...(Store.meta.actions || {}), scope: 'board', status: f === 'issues' ? 'open' : f, type: f === 'issues' ? 'issue' : '', owner: '' } });
        ActionsView.init();
        App.setView('actions');
      };
    });
    root.querySelectorAll('[data-owner]').forEach((n) => {
      n.onclick = () => {
        const o = n.dataset.owner;
        Store.setMeta({ actions: { ...(Store.meta.actions || {}), scope: 'board', status: 'open', type: '', owner: o === L('Unassigned') ? '__none' : o } });
        ActionsView.init();
        App.setView('actions');
      };
    });
    root.querySelector('[data-a=rag]').onclick = (e) => {
      e.preventDefault();
      App.menu(e.clientX, e.clientY, [
        { label: L('Automatic (from data)'), fn: () => Store.update('boards', b.id, { rag: null }) },
        { label: L('Green: on track'), fn: () => Store.update('boards', b.id, { rag: 'G' }) },
        { label: L('Amber: at risk'), fn: () => Store.update('boards', b.id, { rag: 'A' }) },
        { label: L('Red: escalation needed'), fn: () => Store.update('boards', b.id, { rag: 'R' }) },
      ]);
    };
  }

  return { init, render };
})();

/* =================== REPORT =================== */
const Report = (() => {
  function open() {
    const b = Store.board(Canvas.boardId);
    if (!b) return;
    const items = Store.itemsOf(b.id);
    const m = Metrics.of(items);
    const rag = b.rag ? { G: 'ok', A: 'warn', R: 'bad' }[b.rag] : m.health;
    const ragTxt = L({ ok: 'GREEN', warn: 'AMBER', bad: 'RED' }[rag]);
    const notes = items.filter((i) => i.type === 'note' && i.body).slice(0, 4);
    const logs = items.filter((i) => i.type === 'log').flatMap((l) => (l.entries || []).map((e) => ({ ...e, log: l.title }))).filter((e) => Date.now() - e.t < 7 * 86400000).sort((a, b2) => b2.t - a.t).slice(0, 12);
    const byOwner = new Map();
    for (const it of m.open) { const o = it.owner || L('Unassigned'); if (!byOwner.has(o)) byOwner.set(o, []); byOwner.get(o).push(it); }
    const row = (it) => `<tr class="${Rules.isOverdue(it) ? 'overdue' : ''}"><td>${esc(typeName(it))}</td><td>${esc(titleOf(it))}</td><td>${esc(it.owner || '')}</td><td>${esc(U.fmtDate(Rules.due(it)))}${Rules.isOverdue(it) ? ' (' + esc(L('late')) + ')' : ''}</td><td>${esc(L(Rules.statusOf(it)))}</td></tr>`;

    const html = `<div class="report">
      <div class="rep-actions no-print"><button class="btn primary" data-a="print">${L("Print / Save as PDF")}</button><button class="btn" data-a="copy">${L("Copy as text")}</button><button class="btn ghost" data-a="close">${L("Close")}</button></div>
      <header class="rep-head">
        <div><div class="rep-kicker">${esc(L('Project status report'))} · ${esc(new Date().toLocaleDateString(LOCALE, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }))} · ${esc(L('Week {n}', { n: TimelineView.isoWeek(new Date()) }))}</div>
        <h1>${esc(b.name)}</h1><div>${[b.customer && L('Customer') + ': ' + b.customer, b.partNo && L('Part / program') + ': ' + b.partNo, b.sop && L('SOP') + ': ' + U.fmtDate(b.sop, true), b.lead && L('Project lead') + ': ' + b.lead].filter(Boolean).map(esc).join(' · ')}</div></div>
        <div class="rep-rag ${rag}">${ragTxt}</div>
      </header>
      ${b.desc ? `<p>${esc(b.desc)}</p>` : ''}
      <div class="rep-kpis">
        <div><b>${m.open.length}</b>${L("open items")}</div><div class="${m.overdue.length ? 'bad' : ''}"><b>${m.overdue.length}</b>${L("overdue")}</div>
        <div><b>${m.openIssues.length}</b>${L("open issues")}</div><div><b>${m.msDone}/${m.ms.length}</b>${L("milestones done")}</div><div><b>${m.doneRecent.length}</b>${L("closed this week")}</div>
      </div>
      <h2>${L("Milestones")}</h2>
      ${m.ms.length ? `<table><thead><tr><th>${L("Milestone")}</th><th>${L("Date")}</th><th>${L("Status")}</th><th>${L("Deliverables")}</th><th>${L("Owner")}</th></tr></thead><tbody>${m.ms.map((x) => { const p = Rules.checkProgress(x); return `<tr class="${Rules.isOverdue(x) ? 'overdue' : ''}"><td>${esc(titleOf(x))}</td><td>${esc(U.fmtDate(x.due, true))}</td><td>${esc(L(x.status))}</td><td>${p.total ? `${p.done}/${p.total}` : '–'}</td><td>${esc(x.owner || '')}</td></tr>`; }).join('')}</tbody></table>` : '<p class="muted">' + L("None") + '</p>'}
      ${m.kpis.length ? `<h2>${L("KPIs")}</h2><table><thead><tr><th>${L('KPI')}</th><th>${L("Actual")}</th><th>${L("Target")}</th><th>${L("Status")}</th><th>${L("Trend")}</th></tr></thead><tbody>${m.kpis.map((k) => `<tr><td>${esc(titleOf(k))}</td><td><b>${U.fmtNum(k.value)}</b> ${esc(k.unit || '')}</td><td>${k.better === 'lower' ? '≤' : '≥'} ${U.fmtNum(k.target)} ${esc(k.unit || '')}</td><td><span class="dotc ${Rules.kpiTone(k)}"></span></td><td>${Cards.spark(k.history, k.target, k.better, 120, 24)}</td></tr>`).join('')}</tbody></table>` : ''}
      <h2>${L("Open issues")}</h2>
      ${m.openIssues.length ? `<table><thead><tr><th>${L("Issue")}</th><th>${L("Severity")}</th><th>${L("Status")}</th><th>${L("Containment")}</th><th>${L("Root cause")}</th><th>${L("Owner")}</th><th>${L("Due")}</th></tr></thead><tbody>${m.openIssues.map((i) => `<tr class="${Rules.isOverdue(i) ? 'overdue' : ''}"><td>${esc(titleOf(i))}${i.partNo ? `<div class="small">${esc(L('P/N'))} ${esc(i.partNo)}</div>` : ''}</td><td>${esc(L(i.severity))}</td><td>${esc(L(i.status))}</td><td class="small">${esc(U.plain(i.containment, 120))}</td><td class="small">${esc(U.plain(i.rootCause, 120))}</td><td>${esc(i.owner || '')}</td><td>${esc(U.fmtDate(i.due))}</td></tr>`).join('')}</tbody></table>` : '<p class="muted">' + L("No open issues") + '</p>'}
      ${m.risks.length ? `<h2>${L("Top risks")}</h2><table><thead><tr><th>${L("Risk")}</th><th>${L('RPN')}</th><th>${L("Mitigation")}</th><th>${L("Owner")}</th></tr></thead><tbody>${m.risks.slice(0, 8).map((r) => `<tr><td>${esc(titleOf(r))}</td><td><b>${Rules.rpn(r)}</b></td><td class="small">${esc(U.plain(r.mitigation, 160))}</td><td>${esc(r.owner || '')}</td></tr>`).join('')}</tbody></table>` : ''}
      <h2>${L("Open actions by owner")}</h2>
      ${byOwner.size ? `<table><thead><tr><th>${L("Type")}</th><th>${L("Action")}</th><th>${L("Owner")}</th><th>${L("Due")}</th><th>${L("Status")}</th></tr></thead><tbody>${[...byOwner.entries()].sort((a, b2) => a[0].localeCompare(b2[0])).map(([, list]) => list.sort((a, b2) => (Rules.due(a) || '9').localeCompare(Rules.due(b2) || '9')).filter((i) => i.type !== 'milestone' && i.type !== 'issue').map(row).join('')).join('')}</tbody></table>` : '<p class="muted">' + L("None") + '</p>'}
      ${m.doneRecent.length ? `<h2>${L("Completed this week")}</h2><ul>${m.doneRecent.map((i) => `<li>${esc(titleOf(i))}${i.owner ? ` (${esc(i.owner)})` : ''}</li>`).join('')}</ul>` : ''}
      ${logs.length ? `<h2>${L("Log highlights (7 days)")}</h2><ul>${logs.map((e) => `<li><span class="small">${esc(U.fmtDT(e.t))} · ${esc(e.log || L('Log'))}</span> ${e.who ? `<b>${esc(e.who)}:</b> ` : ''}${esc(U.plain(e.text, 200))}</li>`).join('')}</ul>` : ''}
      ${notes.length ? `<h2>${L("Notes")}</h2>${notes.map((n) => `<div class="rep-note">${n.title ? `<b>${esc(n.title)}</b>` : ''}<div class="md">${U.md(n.body)}</div></div>`).join('')}` : ''}
      <footer class="small muted">${esc(L('Generated by P-FR Project Follow-up'))} · ${esc(new Date().toLocaleString(LOCALE))}</footer>
    </div>`;

    const ov = U.el(`<div class="report-overlay">${html}</div>`);
    document.body.appendChild(ov);
    document.body.classList.add('reporting');
    const close = () => { ov.remove(); document.body.classList.remove('reporting'); };
    ov.querySelector('[data-a=close]').onclick = close;
    ov.querySelector('[data-a=print]').onclick = () => window.print();
    ov.querySelector('[data-a=copy]').onclick = async () => {
      const clone = ov.querySelector('.report').cloneNode(true); clone.querySelectorAll('.no-print').forEach((n) => n.remove()); clone.style.cssText = 'position:fixed;left:-9999px'; document.body.appendChild(clone); const text = clone.innerText.replace(/\n{3,}/g, '\n\n'); clone.remove();
      try { await navigator.clipboard.writeText(text); toast(L('Report copied, ready to paste into an email')); } catch (_) { toast(L('Copy failed. Select the text manually.'), { tone: 'bad' }); }
    };
    ov.addEventListener('keydown', (e) => { if (e.key === 'Escape') close(); });
    ov.tabIndex = -1; ov.focus();
    Report.close = close;
  }
  return { open, close: () => {} };
})();
