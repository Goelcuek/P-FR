/* App shell: home screen, navigation, menus, modals, files, shortcuts, search, reminders, backup. */
'use strict';

const App = (() => {
  let view = 'canvas';
  let screen = 'home';
  let spaceDown = false;
  const DOCK_SHORT = { issue: 'Issue', part: 'Part' };
  const BOARD_COLORS = ['#3c6e9f', '#3d7d5c', '#9a7420', '#b04040', '#5d63a3', '#3a7480', '#7d5a7d', '#b0652b', '#5f6b7a'];

  /* ---------- boot ---------- */
  /* Static text and tooltips that are written in index.html */
  function translatePage() {
    U.$$('[data-l]').forEach((n) => { n.textContent = L(n.textContent.trim()); });
    U.$$('[title]').forEach((n) => { n.title = L.maybe(n.title); });
    U.$$('[placeholder]').forEach((n) => { n.placeholder = L.maybe(n.placeholder); });
    const lb = U.$('#langBtn');
    if (lb) {
      lb.innerHTML = `<span class="${LANG === 'en' ? 'on' : ''}">EN</span><span class="${LANG === 'tr' ? 'on' : ''}">TR</span>`;
      lb.title = LANG === 'tr' ? 'Dil: Türkçe. Switch to English' : 'Language: English. Türkçe\'ye geç';
      lb.onclick = () => L.setLang(LANG === 'tr' ? 'en' : 'tr');
    }
  }

  async function boot() {
    translatePage();
    try {
      await DB.open();
      await Sync.load();
      await Store.load();
    } catch (e) {
      document.body.innerHTML = `<div class="fatal"><h1>${L("Storage unavailable")}</h1><p>${U.esc(e.message || e)}</p><p>${L("This app keeps your data in the browser (IndexedDB). Private / incognito windows or blocked site storage prevent that.")}</p></div>`;
      return;
    }
    for (const [id, ic] of [['undoBtn', 'undo'], ['redoBtn', 'redo'], ['searchBtn', 'search'], ['menuBtn', 'more'], ['zoomOut', 'minus'], ['zoomIn', 'plus'], ['zoomFit', 'fit'], ['inspClose', 'close']]) U.$('#' + id).innerHTML = U.icon(ic);
    U.$('#bellBtn').insertAdjacentHTML('afterbegin', U.icon('bell'));
    // The restyle switched the default to the light theme; apply it once for existing installs.
    if (Store.meta.styleV !== 2) Store.setMeta({ styleV: 2, theme: 'light' });
    applyTheme();
    Canvas.init(); Inspector.init(); ActionsView.init(); TimelineView.init(); DashView.init();
    buildDock();
    bindTopbar();
    bindKeys();
    bindClipboard();
    refreshOwners();
    Store.on(onStoreChange);

    // Connect the data folder first (it may bring colleagues' changes), then clean up files no card uses
    Disk.onChange(() => { diskBar(); presenceChip(); if (screen === 'home') renderHome(); });
    U.$('#presence').onclick = presenceMenu;
    Disk.init().catch((e) => console.error(e)).then(() => {
      const refs = new Set();
      for (const it of Store.allItems()) for (const f of Rules.fileRefs(it)) refs.add(f);
      return Files.gc(refs);
    }).catch(() => {});
    Store.on((kind, rec, origin) => { if (origin !== 'remote') Disk.changed(); });
    window.addEventListener('pagehide', () => Disk.flush());
    Sync.onPresence(presenceChip);
    // Files still being copied into the data folder: warn before the window closes
    Disk.onBusy(busyPill);
    window.addEventListener('beforeunload', (e) => { if (Disk.busy.total) { e.preventDefault(); e.returnValue = ''; } });
    // Back from Word or Windows Explorer: show the folders as they are now
    let lastFocus = 0;
    window.addEventListener('focus', () => { if (Date.now() - lastFocus > 1500) { lastFocus = Date.now(); Explorer.refreshAll(); } });

    if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});

    const last = Store.meta.lastBoard;
    if (location.hash.startsWith('#b=') && Store.board(location.hash.slice(3))) openBoard(location.hash.slice(3), Store.meta.view);
    else if (last && Store.board(last)) openBoard(last, Store.meta.view);
    else showHome();

    if (!Store.data.boards.size) setTimeout(() => newProjectModal(true), 300);

    setInterval(checkReminders, 15000);
    setTimeout(checkReminders, 1500);
    setInterval(updateBell, 60000);
    updateBell();
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) Disk.flush();
      else { checkReminders(); updateBell(); Sync.poll(); Explorer.refreshAll(); }
    });

    if ('serviceWorker' in navigator && /^https?:/.test(location.protocol) && !Companion.on) navigator.serviceWorker.register('sw.js').catch(() => {});
    window.addEventListener('hashchange', () => {
      const h = location.hash;
      if (h.startsWith('#b=') && Store.board(h.slice(3)) && h.slice(3) !== Canvas.boardId) openBoard(h.slice(3));
      if (h === '' || h === '#') showHome();
    });
  }

  /* ---------- change propagation ---------- */
  const rerenderView = U.debounce(() => {
    if (screen === 'board') {
      if (view === 'actions') ActionsView.render();
      if (view === 'timeline') TimelineView.render();
      if (view === 'dashboard') DashView.render();
      boardHeader();
    } else renderHome();
    updateBell();
    updateUndo();
  }, 120);

  function onStoreChange(kind, rec) {
    if (kind === 'boards' && rec._deleted && Canvas.boardId === rec.id) showHome();
    // Keep the active table/timeline stable while someone is typing in the inspector
    rerenderView();
  }

  /* ---------- theme ---------- */
  function applyTheme() {
    document.documentElement.dataset.theme = Store.meta.theme || 'light';
    U.$('#themeBtn') && (U.$('#themeBtn').innerHTML = U.icon(Store.meta.theme === 'dark' ? 'sun' : 'moon'));
  }
  function toggleTheme() { Store.setMeta({ theme: Store.meta.theme === 'dark' ? 'light' : 'dark' }); applyTheme(); Canvas.redrawMini(); }

  /* ---------- screens ---------- */
  function showHome() {
    screen = 'home';
    document.body.dataset.screen = 'home';
    Store.setMeta({ lastBoard: null });
    if (location.hash) history.replaceState(null, '', location.pathname + location.search);
    Inspector.hide();
    renderHome();
    updateUndo();
  }

  /* ---------- working together: who else is in the data folder ---------- */
  function presenceChip() {
    const el = U.$('#presence'); if (!el) return;
    const on = Sync.active() && Disk.isOn();
    el.hidden = !on;
    if (!on) return;
    const list = Sync.others;
    const initials = (n) => String(n || '?').trim().split(/\s+/).map((w) => w[0]).slice(0, 2).join('').toUpperCase();
    const here = (r) => r.board && r.board === Canvas.boardId;
    el.innerHTML = list.length
      ? list.slice(0, 4).map((r) => `<span class="pp${here(r) ? ' here' : ''}">${U.esc(initials(r.name))}</span>`).join('') + (list.length > 4 ? `<span class="pp more">+${list.length - 4}</span>` : '')
      : `<span class="pp me">${U.esc(initials(Sync.me()))}</span>`;
    el.title = list.length
      ? L('Working now:') + '\n' + list.map((r) => '• ' + r.name + (r.boardTitle ? ' · ' + r.boardTitle : '')).join('\n')
      : L('Nobody else is working in this data folder right now');
  }
  function presenceMenu() {
    const r = U.$('#presence').getBoundingClientRect();
    const list = Sync.others;
    menu(r.left, r.bottom + 4, [
      ...list.map((o) => ({ html: `<b>${U.esc(o.name)}</b> <span class="muted">${U.esc(o.boardTitle ? o.boardTitle : L('Projects'))}</span>`, fn: () => { if (o.board && Store.board(o.board)) openBoard(o.board); } })),
      ...(list.length ? [{ sep: true }] : []),
      { html: `${U.esc(L('You: {name}', { name: Sync.me() }))}`, fn: () => askName() },
      { label: L('Change your name…'), fn: () => askName() },
    ], list.length ? L('Working now') : L('Nobody else is working in this data folder right now'));
  }
  async function askName() {
    const n = await askText(L('Your name, as colleagues see it'), Sync.me(), L('OK'));
    if (n != null) { Sync.setName(n); presenceChip(); }
  }

  function openBoard(id, v) {
    if (!Store.board(id)) return showHome();
    setTimeout(() => { Sync.writePresence(true); presenceChip(); });
    screen = 'board';
    document.body.dataset.screen = 'board';
    if (Canvas.boardId !== id) { Canvas.load(id); Inspector.hide(); }
    Store.setMeta({ lastBoard: id });
    if (location.hash !== '#b=' + id) history.replaceState(null, '', '#b=' + id);
    boardHeader();
    setView(v || view || 'canvas');
    U.$('#filterInput').value = '';
    Canvas.setFilter({ text: '', mode: 'all' });
    U.$('#filterMode').value = 'all';
    refreshFilterOwners();
  }

  function boardHeader() {
    const b = Store.board(Canvas.boardId); if (!b) return;
    U.$('#boardName').textContent = b.name;
    U.$('#boardDot').style.background = b.color || '#3c6e9f';
    document.title = `${b.name} · P-FR`;
    const m = Metrics.of(Store.itemsOf(b.id));
    const od = U.$('#tabOverdue');
    od.textContent = m.overdue.length || '';
    od.hidden = !m.overdue.length;
  }

  function setView(v) {
    view = v;
    Store.setMeta({ view: v });
    document.body.dataset.view = v;
    U.$$('#tabs [data-view]').forEach((b) => b.classList.toggle('on', b.dataset.view === v));
    if (v === 'actions') ActionsView.render();
    if (v === 'timeline') TimelineView.render();
    if (v === 'dashboard') DashView.render();
    if (v === 'canvas') { Canvas.redrawMini(); Canvas.redrawEdges(); }
  }

  /* ---------- home ---------- */
  function renderHome() {
    const root = U.$('#home');
    const q = U.fold(U.$('#homeSearch') && U.$('#homeSearch').value || '');
    const showArchived = !!Store.meta.showArchived;
    const boards = [...Store.data.boards.values()]
      .filter((b) => (showArchived || !b.archived) && (!q || U.fold([b.name, b.customer, b.partNo, b.lead].join(' ')).includes(q)))
      .sort((a, b) => (a.archived ? 1 : 0) - (b.archived ? 1 : 0) || (b.pinned ? 1 : 0) - (a.pinned ? 1 : 0) || (b.updated || 0) - (a.updated || 0));
    const all = Store.allItems();
    const gm = Metrics.of(all);
    const archivedCount = [...Store.data.boards.values()].filter((b) => b.archived).length;
    const hadFocus = document.activeElement && document.activeElement.id === 'homeSearch';

    root.innerHTML = `
      <div class="home-wrap">
        <div class="home-top">
          <div><h1>${L("Projects")}</h1><div class="muted">${U.esc(L('{n} projects', { n: Store.data.boards.size }))} · ${U.esc(L('{n} open items', { n: gm.open.length }))}${gm.overdue.length ? ` · <b class="bad-t">${U.esc(L('{n} overdue', { n: gm.overdue.length }))}</b>` : ''} · ${diskLine()}</div></div>
          <span class="spacer"></span>
          <input id="homeSearch" class="inp" placeholder="${L("Search projects…")}" value="${U.esc(q)}">
          <button class="btn" data-a="import">${L("Import backup")}</button>
          <button class="btn primary" data-a="new">${L("New project")}</button>
        </div>
        ${Disk.supported() && Disk.state === 'none' ? `<div class="disk-note"><div><b>${U.esc(L('Your data is only inside this browser.'))}</b> ${U.esc(L('Choose a data folder to keep all projects and files as normal files on this computer or a network drive.'))}</div><button class="btn primary" data-a="disk">${U.esc(L('Choose a data folder…'))}</button></div>` : ''}
        ${gm.overdue.length || gm.week.length ? `<div class="home-focus"><h3>${L("Your follow-ups")}</h3><div class="focus-list">${[...gm.overdue, ...gm.week.filter((x) => !gm.overdue.includes(x))].slice(0, 8).map((it) => `<div class="li-row ${Rules.isOverdue(it) ? 'overdue' : ''}" data-item="${U.esc(it.id)}"><span class="tbadge" style="--tc:${TYPES[it.type].color}">${TYPES[it.type].icon}</span><span class="grow">${U.esc(titleOf(it))}<span class="muted small"> · ${U.esc((Store.board(it.boardId) || {}).name || '')}</span></span>${it.owner ? U.avatar(it.owner, 'xs') : ''}<span class="due ${Rules.dueTone(it)}">${U.esc(U.rel(Rules.due(it)))}</span></div>`).join('')}</div></div>` : ''}
        <div class="board-grid">
          ${boards.map((b) => {
            const m = Metrics.of(Store.itemsOf(b.id));
            const next = m.ms.find((x) => !Rules.isDone(x));
            const rag = b.rag ? { G: 'ok', A: 'warn', R: 'bad' }[b.rag] : m.health;
            return `<div class="bcard ${b.archived ? 'archived' : ''}" data-board="${U.esc(b.id)}" style="--bc:${U.esc(b.color || '#3c6e9f')}">
              <div class="bc-top"><span class="health-dot ${rag}" title="${L("Status")}"></span><h3>${U.esc(b.name)}${b.pinned ? ` <span class="muted small">(${U.esc(L('pinned'))})</span>` : ''}</h3><button class="icon-btn" data-menu="${U.esc(b.id)}" title="${L("More")}">${U.icon('more')}</button></div>
              <div class="muted small">${[b.customer, b.partNo].filter(Boolean).map(U.esc).join(' · ') || '&nbsp;'}</div>
              <div class="bc-stats">
                <div><b>${m.open.length}</b><span>${L("open")}</span></div>
                <div class="${m.overdue.length ? 'bad' : ''}"><b>${m.overdue.length}</b><span>${L("overdue")}</span></div>
                <div class="${m.openIssues.length ? 'warn' : ''}"><b>${m.openIssues.length}</b><span>${L("issues")}</span></div>
                <div><b>${m.msDone}/${m.ms.length}</b><span>${L("milestones")}</span></div>
              </div>
              ${next ? `<div class="bc-next ${Rules.dueTone(next)}">${U.esc(L('Next:'))} ${U.esc(titleOf(next))} · ${U.esc(U.rel(next.due))}</div>` : '<div class="bc-next muted">' + L("No upcoming milestone") + '</div>'}
              <div class="small muted">${b.archived ? U.esc(L('Archived')) + ' · ' : ''}${U.esc(L('Updated {t}', { t: U.ago(b.updated) }))}</div>
            </div>`;
          }).join('')}
          <button class="bcard new" data-a="new">${U.icon('plus')}${U.esc(L('New project'))}</button>
        </div>
        ${archivedCount ? `<div class="center"><button class="btn ghost sm" data-a="arch">${U.esc(L(showArchived ? 'Hide {n} archived' : 'Show {n} archived', { n: archivedCount }))}</button></div>` : ''}
      </div>`;

    const s = U.$('#homeSearch');
    s.oninput = U.debounce(() => renderHome(), 150);
    if (hadFocus) { s.focus(); s.setSelectionRange(s.value.length, s.value.length); }
    root.querySelectorAll('[data-a=new]').forEach((b) => { b.onclick = () => newProjectModal(); });
    root.querySelector('[data-a=import]').onclick = importBackup;
    root.querySelectorAll('[data-a=disk]').forEach((b) => { b.onclick = (e) => { e.preventDefault(); dataFolderModal(); }; });
    const ab = root.querySelector('[data-a=arch]'); if (ab) ab.onclick = () => { Store.setMeta({ showArchived: !showArchived }); renderHome(); };
    root.querySelectorAll('[data-board]').forEach((c) => {
      c.onclick = (e) => { if (e.target.closest('[data-menu]')) return; openBoard(c.dataset.board, 'canvas'); };
    });
    root.querySelectorAll('[data-item]').forEach((r) => { r.onclick = () => focusItem(r.dataset.item); });
    root.querySelectorAll('[data-menu]').forEach((btn) => {
      btn.onclick = (e) => {
        e.stopPropagation();
        const id = btn.dataset.menu; const b = Store.board(id);
        menu(e.clientX, e.clientY, [
          { label: L('Open|verb'), fn: () => openBoard(id, 'canvas') },
          { label: L('Settings…'), fn: () => boardSettings(id) },
          { label: L(b.pinned ? 'Unpin' : 'Pin to top'), fn: () => Store.update('boards', id, { pinned: !b.pinned }) },
          { label: L('Duplicate'), fn: () => duplicateBoard(id) },
          { label: L('Export to Excel (.xlsx)…'), fn: () => excel([id]) },
          { label: L('Export backup (.json)'), fn: () => exportData([id]) },
          { label: L(b.archived ? 'Unarchive' : 'Archive'), fn: () => Store.update('boards', id, { archived: !b.archived }) },
          { sep: true },
          { label: L('Delete project…'), danger: true, fn: () => deleteBoard(id) },
        ]);
      };
    });
  }

  /* ---------- projects ---------- */
  function newProjectModal(first) {
    let tpl = 'blank';
    let color = BOARD_COLORS[Store.data.boards.size % BOARD_COLORS.length];
    const m = modal(`
      <h2>${U.esc(L('New project'))}</h2>
      ${first ? '<p class="muted">' + L(Disk.isOn() ? "A blank-canvas project follow-up tool for the shop floor. Start from a template or a blank board. Everything is saved in your data folder." : "A blank-canvas project follow-up tool for the shop floor. Start from a template or a blank board. Everything stays in this browser and works offline.") + '</p>' : ''}
      <div class="grid2">
        <div class="fld"><label>${L("Project name")}</label><input class="inp big" data-k="name" placeholder="${L("e.g. Bracket X12: launch Line 4")}" autofocus></div>
        <div class="fld"><label>${L("Customer / internal sponsor")}</label><input class="inp" data-k="customer" placeholder="${L("optional")}"></div>
        <div class="fld"><label>${L("Part no. / program")}</label><input class="inp" data-k="partNo" placeholder="${L("optional")}"></div>
        <div class="fld"><label>${L("SOP / target date")}</label><input type="date" class="inp" data-k="sop"></div>
      </div>
      <div class="fld"><label>${L("Colour")}</label><div class="swatches">${BOARD_COLORS.map((c) => `<button class="sw ${c === color ? 'on' : ''}" data-c="${c}" style="background:${c}"></button>`).join('')}</div></div>
      <div class="fld"><label>${L("Start from")}</label>
        <div class="tpl-grid">${Object.entries(TEMPLATES).map(([k, t]) => `<button class="tpl ${k === tpl ? 'on' : ''}" data-t="${k}"><b>${U.esc(L(t.name))}</b><span class="small muted">${U.esc(L(t.desc))}</span></button>`).join('')}</div>
      </div>
      <div class="modal-foot">${first ? '<button class="btn ghost" data-a="import">' + L("Import a backup instead") + '</button>' : ''}<span class="spacer"></span><button class="btn ghost" data-a="cancel">${L("Cancel")}</button><button class="btn primary" data-a="ok">${L("Create project")}</button></div>`, 'wide');
    const el = m.el;
    el.querySelectorAll('[data-t]').forEach((b) => { b.onclick = () => { tpl = b.dataset.t; el.querySelectorAll('[data-t]').forEach((x) => x.classList.toggle('on', x === b)); const n = el.querySelector('[data-k=name]'); if (!n.value && tpl !== 'blank') n.placeholder = L(TEMPLATES[tpl].name); }; });
    el.querySelectorAll('[data-c]').forEach((b) => { b.onclick = () => { color = b.dataset.c; el.querySelectorAll('[data-c]').forEach((x) => x.classList.toggle('on', x === b)); }; });
    el.querySelector('[data-a=cancel]').onclick = m.close;
    const imp = el.querySelector('[data-a=import]'); if (imp) imp.onclick = () => { m.close(); importBackup(); };
    const create = () => {
      const v = (k) => el.querySelector(`[data-k=${k}]`).value.trim();
      const name = v('name') || (tpl !== 'blank' ? L(TEMPLATES[tpl].name) : L('Untitled project'));
      const b = Store.create('boards', { id: U.uid(), name, customer: v('customer'), partNo: v('partNo'), sop: v('sop'), color, template: tpl, rag: null, desc: '' }, { history: false });
      instantiateTemplate(b.id, tpl);
      m.close();
      openBoard(b.id, 'canvas');
      setTimeout(() => Canvas.fit(), 60);
      if (tpl === 'blank') setTimeout(() => toast(U.esc(L('Tip: double-click anywhere for a note, press {key} for an action, or drop photos, files or folders onto the canvas.')).replace('{key}', '<b>T</b>'), { html: true, timeout: 7000 }), 400);
    };
    el.querySelector('[data-a=ok]').onclick = create;
    el.querySelector('[data-k=name]').onkeydown = (e) => { if (e.key === 'Enter') create(); };
    setTimeout(() => el.querySelector('[data-k=name]').focus(), 50);
  }

  function boardSettings(id) {
    const b = Store.board(id); if (!b) return;
    let color = b.color;
    const m = modal(`
      <h2>${L("Project settings")}</h2>
      <div class="grid2">
        <div class="fld"><label>${L("Name")}</label><input class="inp big" data-k="name" value="${U.esc(b.name)}"></div>
        <div class="fld"><label>${L("Project lead")}</label><input class="inp" data-k="lead" list="ownersList" value="${U.esc(b.lead || '')}"></div>
        <div class="fld"><label>${L("Customer / sponsor")}</label><input class="inp" data-k="customer" value="${U.esc(b.customer || '')}"></div>
        <div class="fld"><label>${L("Part no. / program")}</label><input class="inp" data-k="partNo" value="${U.esc(b.partNo || '')}"></div>
        <div class="fld"><label>${L("SOP / target date")}</label><input type="date" class="inp" data-k="sop" value="${U.esc(b.sop || '')}"></div>
        <div class="fld"><label>${L("Overall status")}</label><select class="inp" data-k="rag"><option value="">${L("Automatic (from data)")}</option><option value="G" ${b.rag === 'G' ? 'selected' : ''}>${L("Green")}</option><option value="A" ${b.rag === 'A' ? 'selected' : ''}>${L("Amber")}</option><option value="R" ${b.rag === 'R' ? 'selected' : ''}>${L("Red")}</option></select></div>
      </div>
      <div class="fld"><label>${L("Scope / description")}</label><textarea class="inp" rows="3" data-k="desc">${U.esc(b.desc || '')}</textarea></div>
      <div class="fld"><label>${L("Colour")}</label><div class="swatches">${BOARD_COLORS.map((c) => `<button class="sw ${c === color ? 'on' : ''}" data-c="${c}" style="background:${c}"></button>`).join('')}</div></div>
      <div class="modal-foot"><button class="btn danger ghost" data-a="del">${L("Delete project")}</button><button class="btn ghost" data-a="exp">${L("Export backup")}</button><span class="spacer"></span><button class="btn ghost" data-a="cancel">${L("Cancel")}</button><button class="btn primary" data-a="ok">${L("Save")}</button></div>`);
    const el = m.el;
    el.querySelectorAll('[data-c]').forEach((x) => { x.onclick = () => { color = x.dataset.c; el.querySelectorAll('[data-c]').forEach((y) => y.classList.toggle('on', y === x)); }; });
    el.querySelector('[data-a=cancel]').onclick = m.close;
    el.querySelector('[data-a=exp]').onclick = () => exportData([id]);
    el.querySelector('[data-a=del]').onclick = () => { m.close(); deleteBoard(id); };
    el.querySelector('[data-a=ok]').onclick = () => {
      const p = { color };
      el.querySelectorAll('[data-k]').forEach((i) => { p[i.dataset.k] = i.value.trim(); });
      p.rag = p.rag || null;
      if (!p.name) p.name = L('Untitled project');
      Store.update('boards', id, p, { label: 'Project settings' });
      m.close();
      boardHeader();
    };
  }

  function deleteBoard(id) {
    const b = Store.board(id);
    const n = Store.itemsOf(id).length;
    confirmModal(L('Delete “{name}”?', { name: b.name }), L('This removes the project and its {n} cards from this browser. Export a backup first if you might need it.', { n }), L('Delete project'), () => {
      Store.remove('boards', id);
      if (Canvas.boardId === id) showHome(); else renderHome();
      toast(L('Project deleted'), { actions: [{ label: L('Undo'), fn: () => { undo(); renderHome(); } }], timeout: 8000 });
    });
  }

  function duplicateBoard(id) {
    const b = Store.board(id);
    const nb = Store.create('boards', { ...U.clone(b), id: U.uid(), name: b.name + ' (' + L('copy') + ')', pinned: false, created: Date.now(), updated: Date.now() }, { history: false });
    const map = {};
    Store.batch(() => {
      for (const it of Store.itemsOf(id)) { const n = { ...U.clone(it), id: U.uid(), boardId: nb.id }; map[it.id] = n.id; Store.create('items', n); }
      for (const e of Store.edgesOf(id)) Store.create('edges', { ...U.clone(e), id: U.uid(), boardId: nb.id, from: map[e.from], to: map[e.to] });
    });
    renderHome();
    toast(L('Project duplicated'));
  }

  /* ---------- dock ---------- */
  function buildDock() {
    const dock = U.$('#dock');
    dock.innerHTML = DOCK_ORDER.map((t) => {
      const T = TYPES[t];
      return `<button class="dock-btn" data-type="${t}" style="--tc:${T.color}" title="${U.esc(T.label)}: ${U.esc(T.desc)}${T.key ? ` (${T.key.toUpperCase()})` : ''}" draggable="true"><span class="di">${T.icon}</span><span class="dl">${U.esc(DOCK_SHORT[t] ? L(DOCK_SHORT[t]) : T.label)}</span></button>`;
    }).join('') + '<div class="dock-sep"></div><button class="dock-btn" data-up="1" title="' + L("Upload photos & files (or drag them onto the canvas, or paste with Ctrl+V)") + '"><span class="di">' + U.icon('upload') + '</span><span class="dl">' + L("Upload") + '</span></button>' +
      '<button class="dock-btn" data-folder="1" title="' + L("Add a whole folder (with subfolders) as a zone") + '"><span class="di">' + U.icon('folder') + '</span><span class="dl">' + L("Folder") + '</span></button>';
    dock.querySelectorAll('[data-type]').forEach((b) => {
      b.onclick = () => { if (view !== 'canvas') setView('canvas'); Canvas.addItem(b.dataset.type); };
      b.ondragstart = (e) => { e.dataTransfer.setData('text/x-pfr-type', b.dataset.type); e.dataTransfer.effectAllowed = 'copy'; };
    });
    dock.querySelector('[data-up]').onclick = () => { if (view !== 'canvas') setView('canvas'); pickFiles(); };
    dock.querySelector('[data-folder]').onclick = () => pickFolder();
    const wrap = U.$('#canvas');
    wrap.addEventListener('dragover', (e) => { if (e.dataTransfer.types.includes('text/x-pfr-type')) e.preventDefault(); });
    wrap.addEventListener('drop', (e) => {
      const t = e.dataTransfer.getData('text/x-pfr-type');
      if (!t) return;
      e.preventDefault();
      const p = Canvas.toWorld(e.clientX, e.clientY);
      Canvas.addItem(t, { x: p.x - 40, y: p.y - 20 });
    });
  }

  /* ---------- topbar ---------- */
  function bindTopbar() {
    U.$('#homeBtn').onclick = showHome;
    U.$('#boardTitle').onclick = () => boardSettings(Canvas.boardId);
    U.$$('#tabs [data-view]').forEach((b) => { b.onclick = () => setView(b.dataset.view); });
    U.$('#reportBtn').onclick = () => Report.open();
    U.$('#themeBtn').onclick = toggleTheme;
    U.$('#searchBtn').onclick = () => palette();
    U.$('#undoBtn').onclick = undo;
    U.$('#redoBtn').onclick = redo;
    U.$('#bellBtn').onclick = (e) => bellMenu(e);
    U.$('#menuBtn').onclick = (e) => {
      const r = e.currentTarget.getBoundingClientRect();
      menu(r.right - 240, r.bottom + 6, [
        ...(Disk.supported() ? [{ label: Disk.isOn() ? L('Data folder: {name}', { name: Disk.name }) : L('Choose a data folder…'), fn: dataFolderModal }] : []),
        ...(Disk.isOn() && !Companion.on ? [{ label: L(Opener.ready() ? 'Opening files in Windows programs: on' : 'Open files in Word, Excel…: set up'), fn: () => Opener.setup() }] : []),
        ...(Disk.supported() ? [{ sep: true }] : []),
        ...(screen === 'board' ? [{ label: L('Export this project to Excel…'), fn: () => excel([Canvas.boardId]) }] : []),
        { label: L('Export all projects to Excel…'), fn: () => excel([...Store.data.boards.values()].filter((b) => !b.archived).map((b) => b.id)) },
        ...(Disk.isOn() ? [] : [{ label: L('Export everything (backup)'), fn: () => exportData(null) }]),
        ...(screen === 'board' ? [{ label: L('Export this project'), fn: () => exportData([Canvas.boardId]) }, { label: L('Project settings…'), fn: () => boardSettings(Canvas.boardId) }] : []),
        { label: L('Import backup…'), fn: importBackup },
        { sep: true },
        { label: L(Store.meta.snap ? 'Snap cards to grid: on' : 'Snap cards to grid: off'), fn: () => Store.setMeta({ snap: !Store.meta.snap }) },
        { label: L(Store.meta.minimap !== false ? 'Minimap: on' : 'Minimap: off'), fn: () => { Store.setMeta({ minimap: Store.meta.minimap === false }); document.body.classList.toggle('no-mini', Store.meta.minimap === false); Canvas.redrawMini(); } },
        { label: L('Enable desktop notifications'), fn: () => askNotify(true) },
        { label: L('Storage used…'), fn: storageInfo },
        { sep: true },
        { label: L('Keyboard shortcuts & help'), key: '?', fn: helpModal },
        { sep: true },
        { label: LANG === 'tr' ? 'Language: Türkçe → switch to English' : 'Dil: English → Türkçe\'ye geç', fn: () => L.setLang(LANG === 'tr' ? 'en' : 'tr') },
      ]);
    };
    document.body.classList.toggle('no-mini', Store.meta.minimap === false);
    const fi = U.$('#filterInput');
    fi.oninput = () => Canvas.setFilter({ text: fi.value });
    fi.onkeydown = (e) => { if (e.key === 'Escape') { fi.value = ''; Canvas.setFilter({ text: '' }); fi.blur(); } };
    U.$('#filterMode').onchange = (e) => Canvas.setFilter({ mode: e.target.value });
  }

  function refreshOwners() {
    U.$('#ownersList').innerHTML = Store.owners().map((o) => `<option value="${U.esc(o)}">`).join('');
    refreshFilterOwners();
  }
  function refreshFilterOwners() {
    const s = U.$('#filterMode'); const cur = s.value;
    const owners = Store.owners();
    s.innerHTML = `<option value="all">${L("Show all")}</option><option value="open">${L("Hide completed")}</option><option value="overdue">${L("Overdue only")}</option><option value="week">${L("Due within 7 days")}</option><option value="issues">${L("Issues & risks")}</option>${owners.length ? `<optgroup label="${U.esc(L('Owner'))}">${owners.map((o) => `<option value="owner:${U.esc(o)}">${U.esc(o)}</option>`).join('')}</optgroup>` : ''}`;
    s.value = [...s.options].some((o) => o.value === cur) ? cur : 'all';
  }

  /* ---------- selection & navigation ---------- */
  function selectionChanged() {
    const ids = Canvas.selected();
    if (ids.length) Inspector.show(ids); else Inspector.hide();
  }
  function select(ids) {
    const it = Store.item(ids[0]);
    if (it && it.boardId !== Canvas.boardId) openBoard(it.boardId, view);
    Canvas.setSelection(ids);
  }
  function focusItem(id) {
    const it = Store.item(id); if (!it) return;
    if (screen !== 'board' || Canvas.boardId !== it.boardId) openBoard(it.boardId, 'canvas');
    if (view !== 'canvas') setView('canvas');
    Canvas.setSelection([id]);
    requestAnimationFrame(() => Canvas.centerOn(id));
  }

  /* ---------- undo ---------- */
  function undo() { const h = Store.undo(); if (h) { toast(L('Undone') + (h.label ? ': ' + L.maybe(h.label) : ''), { timeout: 1500 }); afterHistory(); } }
  function redo() { const h = Store.redo(); if (h) { toast(L('Redone') + (h.label ? ': ' + L.maybe(h.label) : ''), { timeout: 1500 }); afterHistory(); } }
  function afterHistory() {
    if (screen === 'board' && !Store.board(Canvas.boardId)) return showHome();
    if (screen === 'board') {
      // boards restored by undo need their cards re-rendered
      Canvas.rerenderAll();
      Canvas.redrawEdges();
      Canvas.setSelection(Canvas.selected().filter((id) => Store.item(id)), { silent: true });
      selectionChanged();
    }
    rerenderView();
  }
  function updateUndo() { U.$('#undoBtn').disabled = !Store.canUndo; U.$('#redoBtn').disabled = !Store.canRedo; }

  /* ---------- menus ---------- */
  function hideMenus() { U.$$('.ctx').forEach((m) => m.remove()); }
  function menu(x, y, items, title) {
    hideMenus();
    const m = U.el(`<div class="ctx">${title ? `<div class="ctx-title">${U.esc(title)}</div>` : ''}</div>`);
    for (const it of items) {
      if (it.sep) { m.appendChild(U.el('<div class="ctx-sep"></div>')); continue; }
      const b = U.el(`<button class="ctx-item ${it.danger ? 'danger' : ''}"><span>${it.html || U.esc(it.label)}</span>${it.key ? `<kbd>${U.esc(it.key)}</kbd>` : ''}</button>`);
      b.onclick = (e) => { e.stopPropagation(); if (!it.sub) hideMenus(); it.fn && it.fn(); };
      m.appendChild(b);
    }
    document.body.appendChild(m);
    const r = m.getBoundingClientRect();
    m.style.left = Math.max(6, Math.min(x, innerWidth - r.width - 6)) + 'px';
    m.style.top = Math.max(6, Math.min(y, innerHeight - r.height - 6)) + 'px';
    setTimeout(() => document.addEventListener('pointerdown', function h(e) { if (!m.contains(e.target)) { m.remove(); document.removeEventListener('pointerdown', h, true); } }, true));
    return m;
  }
  function typeMenu(x, y, cb, title = L('Add'), extra = []) {
    return menu(x, y, [
      ...DOCK_ORDER.map((t) => ({ html: `<span class="mi" style="--tc:${TYPES[t].color}">${TYPES[t].icon}</span> ${U.esc(TYPES[t].label)}`, key: TYPES[t].key ? TYPES[t].key.toUpperCase() : '', fn: () => cb(t) })),
      ...extra,
    ], title);
  }

  /* ---------- modals ---------- */
  function modal(html, cls = '') {
    const ov = U.el(`<div class="modal-ov"><div class="modal ${cls}" role="dialog">${html}</div></div>`);
    document.body.appendChild(ov);
    const close = () => { ov.remove(); document.removeEventListener('keydown', esc, true); };
    const esc = (e) => { if (e.key === 'Escape') { e.stopPropagation(); close(); } };
    document.addEventListener('keydown', esc, true);
    ov.addEventListener('pointerdown', (e) => { if (e.target === ov) close(); });
    return { el: ov.querySelector('.modal'), close };
  }
  function confirmModal(title, text, okLabel, fn) {
    const m = modal(`<h2>${U.esc(title)}</h2><p>${U.esc(text)}</p><div class="modal-foot"><span class="spacer"></span><button class="btn ghost" data-a="c">${L("Cancel")}</button><button class="btn danger" data-a="ok">${U.esc(okLabel)}</button></div>`);
    m.el.querySelector('[data-a=c]').onclick = m.close;
    m.el.querySelector('[data-a=ok]').onclick = () => { m.close(); fn(); };
    m.el.querySelector('[data-a=ok]').focus();
  }

  function askYesNo(title, text, okLabel) {
    return new Promise((res) => {
      const m = modal(`<h2>${U.esc(title)}</h2><p>${U.esc(text)}</p><div class="modal-foot"><span class="spacer"></span><button class="btn ghost" data-a="c">${L("Cancel")}</button><button class="btn primary" data-a="ok">${U.esc(okLabel)}</button></div>`);
      const done = (v) => { m.close(); res(v); };
      m.el.querySelector('[data-a=c]').onclick = () => done(false);
      m.el.querySelector('[data-a=ok]').onclick = () => done(true);
      m.el.closest('.modal-ov').addEventListener('pointerdown', (e) => { if (e.target === e.currentTarget) res(false); });
      document.addEventListener('keydown', function k(e) { if (e.key === 'Escape') { document.removeEventListener('keydown', k, true); res(false); } }, true);
    });
  }

  /* One-line text question (rename, new folder). Resolves to the text, or null. */
  function askText(title, value = '', okLabel) {
    return new Promise((res) => {
      const m = modal(`<h2>${U.esc(title)}</h2><input class="inp" data-k="v" value="${U.esc(value)}"><div class="modal-foot"><span class="spacer"></span><button class="btn ghost" data-a="c">${L("Cancel")}</button><button class="btn primary" data-a="ok">${U.esc(okLabel || L('OK'))}</button></div>`);
      const inp = m.el.querySelector('input');
      let done = false;
      const fin = (v) => { if (done) return; done = true; obs.disconnect(); m.close(); res(v); };
      const obs = new MutationObserver(() => { if (!m.el.isConnected) fin(null); });   // closed with Esc or a click outside
      obs.observe(document.body, { childList: true });
      m.el.querySelector('[data-a=c]').onclick = () => fin(null);
      m.el.querySelector('[data-a=ok]').onclick = () => fin(inp.value);
      inp.onkeydown = (e) => { if (e.key === 'Enter') fin(inp.value); };
      // Like Windows: the name is selected, the extension is not
      setTimeout(() => { inp.focus(); const dot = value.lastIndexOf('.'); inp.setSelectionRange(0, dot > 0 ? dot : value.length); });
    });
  }

  function busyPill(b) {
    let el = U.$('#busyPill');
    if (!b.total) { if (el) el.remove(); return; }
    if (!el) { el = U.el('<div id="busyPill"></div>'); document.body.appendChild(el); }
    let left = '';
    const spent = (Date.now() - b.start) / 1000;
    if (b.done >= 10 && spent > 3) {
      const sec = Math.round(spent / b.done * (b.total - b.done));
      left = ' · ' + (sec >= 90 ? L('about {n} min left', { n: Math.round(sec / 60) }) : L('about {n} s left', { n: Math.max(1, sec) }));
    }
    el.textContent = L('Copying to the data folder: {done} / {total}', { done: b.done, total: b.total }) + left;
  }

  function helpModal() {
    const k = (a, b) => `<tr><td><kbd>${U.esc(L.maybe(a))}</kbd></td><td>${U.esc(L.maybe(b))}</td></tr>`;
    const m = modal(`<h2>${L("How it works")}</h2>
      <div class="grid2 help">
        <div>
          <h3>${L("Canvas")}</h3>
          <table>${k('Drag background', 'Pan around')}${k('Wheel / pinch', 'Zoom')}${k('Shift + drag', 'Select an area')}${k('Double-click', 'New note at that spot')}${k('Right-click', 'Add / card menu')}${k('Drag the dot on a card', 'Link cards (drop on empty space to create a linked card)')}${k('Drop files or a folder', 'One file → its own card; several files or a folder → a Folder tile you can browse')}${k('Ctrl + V', 'Paste screenshot, text or copied cards')}</table>
          <h3>${L("Tips")}</h3>
          <ul class="small"><li>${U.esc(L('Click a status pill on a card to advance it.'))}</li><li>${U.esc(L('Moving a Zone moves everything inside it.'))}</li><li>${U.esc(L('Use Report for a printable weekly status (PDF).'))}</li><li>${U.esc(L('Everything saves automatically, in this browser. Use Menu → Export for backups or to move to another PC.'))}</li></ul>
        </div>
        <div>
          <h3>${L("Keys")}</h3>
          <table>${DOCK_ORDER.filter((t) => TYPES[t].key).map((t) => k(TYPES[t].key.toUpperCase(), L('New {type}', { type: TYPES[t].label }))).join('')}
          ${k('Ctrl K', 'Search everything')}${k('Ctrl Z / Ctrl Shift Z', 'Undo / redo')}${k('Ctrl D', 'Duplicate')}${k('Ctrl C / V', 'Copy / paste cards')}${k('Del', 'Delete selection')}${k('F', 'Fit to screen')}${k('Arrows', 'Nudge (Shift = more)')}${k('1 2 3 4', 'Canvas / Actions / Timeline / Dashboard')}${k('Space + drag', 'Pan')}${k('Esc', 'Clear selection')}</table>
        </div>
      </div>
      <div class="modal-foot"><span class="spacer"></span><button class="btn primary" data-a="ok">${L("Got it")}</button></div>`, 'wide');
    m.el.querySelector('[data-a=ok]').onclick = m.close;
  }

  async function lightbox(fileId, title) {
    const url = await Files.url(fileId); if (!url) return;
    const meta = await Files.meta(fileId);
    const ov = U.el(`<div class="lightbox"><img src="${url}" alt=""><div class="lb-bar"><b>${U.esc(title || (meta && meta.name) || '')}</b><span class="muted">${meta ? U.esc(meta.name) + ' · ' + U.fmtBytes(meta.size) : ''}</span><span class="spacer"></span><button class="btn sm" data-a="dl">${L("Download")}</button><button class="btn sm" data-a="new">${L("Open in new tab")}</button><button class="btn sm" data-a="x">${L("Close")}</button></div></div>`);
    document.body.appendChild(ov);
    const close = () => { ov.remove(); document.removeEventListener('keydown', k, true); };
    const k = (e) => { if (e.key === 'Escape') { e.stopPropagation(); close(); } };
    document.addEventListener('keydown', k, true);
    const img = ov.querySelector('img');
    let zoomed = false;
    img.onclick = () => { zoomed = !zoomed; ov.classList.toggle('zoomed', zoomed); };
    ov.onclick = (e) => { if (e.target === ov) close(); };
    ov.querySelector('[data-a=x]').onclick = close;
    ov.querySelector('[data-a=dl]').onclick = () => Files.download(fileId);
    ov.querySelector('[data-a=new]').onclick = async () => { const m = await Files.meta(fileId); if (m && U.safePreview(m.type)) window.open(url, '_blank'); else Files.download(fileId); };
  }

  /* ---------- files ---------- */
  function filePicker(multiple, accept) {
    return new Promise((res) => {
      const i = document.createElement('input');
      i.type = 'file'; i.multiple = !!multiple; if (accept) i.accept = accept;
      i.onchange = () => res([...i.files]);
      i.click();
    });
  }

  /* ---------- dropped files & folders ---------- */
  const SKIP = /^(\.|~\$)|^(thumbs\.db|desktop\.ini)$/i;
  const fileOf = (en) => new Promise((res, rej) => en.file(res, rej));
  async function walk(dir, prefix, out) {
    const reader = dir.createReader();
    for (;;) {
      const batch = await new Promise((res, rej) => reader.readEntries(res, rej));
      if (!batch.length) break;
      for (const en of batch) {
        if (SKIP.test(en.name)) continue;
        if (en.isFile) out.push({ file: await fileOf(en), path: prefix + en.name });
        else if (en.isDirectory) await walk(en, prefix + en.name + '/', out);
      }
    }
  }
  /* Newer API (Chrome/Edge 86+): also works when the app is opened as a local file, where the old
     entries API refuses to list a folder's contents. */
  async function walkHandle(dir, prefix, out) {
    for await (const h of dir.values()) {
      if (SKIP.test(h.name)) continue;
      if (h.kind === 'file') out.push({ file: await h.getFile(), path: prefix + h.name });
      else await walkHandle(h, prefix + h.name + '/', out);
    }
  }
  const dirOf = (f) => (f.path.includes('/') ? f.path.slice(0, f.path.lastIndexOf('/')) : '');
  const cmpName = (x, y) => x.localeCompare(y, undefined, { numeric: true, sensitivity: 'base' });
  // Files at the top of the folder first, then each subfolder together
  const sortGroup = (g) => g.files.sort((a, b) => (dirOf(a) ? 1 : 0) - (dirOf(b) ? 1 : 0) || cmpName(dirOf(a), dirOf(b)) || cmpName(a.path, b.path));

  /* Must be called synchronously inside the drop event: the browser invalidates items afterwards.
     Resolves to groups: loose files (name null) and one group per dropped folder. */
  function readDrop(dt) {
    const raw = [...(dt.items || [])].filter((i) => i.kind === 'file').map((i) => {
      let handle = null, entry = null, file = null;
      try { handle = i.getAsFileSystemHandle ? i.getAsFileSystemHandle() : null; } catch (e) { /* unsupported */ }
      try { entry = i.webkitGetAsEntry ? i.webkitGetAsEntry() : null; } catch (e) { /* unsupported */ }
      try { file = i.getAsFile(); } catch (e) { /* unsupported */ }
      return { handle, entry, file };
    });
    const plain = [...(dt.files || [])];
    return (async () => {
      if (!raw.length) return plain.length ? [{ name: null, files: plain.map((f) => ({ file: f, path: f.name })) }] : [];
      const loose = { name: null, files: [] };
      const groups = [];
      const failed = [];
      for (const r of raw) {
        const h = r.handle ? await Promise.resolve(r.handle).catch(() => null) : null;
        const isDir = h ? h.kind === 'directory' : !!(r.entry && r.entry.isDirectory);
        const name = (h && h.name) || (r.entry && r.entry.name) || (r.file && r.file.name) || 'folder';
        if (!isDir) {
          if (SKIP.test(name)) continue;
          const f = r.file || (h && (await h.getFile().catch(() => null)));
          if (f) loose.files.push({ file: f, path: f.name });
          continue;
        }
        // P-FR.exe window: the real path is known, so Windows copies the folder (or links it) at full speed
        if (Companion.native && Disk.isOn() && r.file) {
          const n = await Companion.droppedFolder(r.file);
          if (n) {
            if (n.rel === '') { toast(L('That is the data folder itself. Choose a folder inside it.'), { tone: 'bad' }); continue; }
            groups.push(n.rel ? { name, files: [], link: n.rel, abs: n.abs } : { name, files: [], abs: n.abs });
            continue;
          }
        }
        // Already inside the data folder (moved there in Windows Explorer): show it as it is, nothing to copy
        const linked = h && Disk.isOn() ? await Disk.relativeOf(h) : null;
        if (linked) { groups.push({ name, files: [], link: linked, handle: h }); continue; }
        let files = null;
        if (h) { try { files = []; await walkHandle(h, '', files); } catch (e) { console.warn('folder handle failed', name, e); files = null; } }
        if (!files && r.entry) { try { files = []; await walk(r.entry, '', files); } catch (e) { console.warn('folder entry failed', name, e); files = null; } }
        if (files) groups.push({ name, files }); else failed.push(name);
      }
      groups.forEach(sortGroup);
      if (failed.length) {
        toast(L('The browser would not open “{name}” from a drag. Use Add folder instead.', { name: failed.join('”, “') }), {
          tone: 'bad', timeout: 12000,
          actions: [{ label: L('Add folder…'), fn: () => pickFolder() }],
        });
      }
      const out = [...(loose.files.length ? [loose] : []), ...groups];
      out.failed = failed.length;
      return out;
    })();
  }

  /* Folder picker: works in every Chromium browser, including from a local file. */
  function folderPicker() {
    return new Promise((res) => {
      const i = document.createElement('input');
      i.type = 'file'; i.webkitdirectory = true; i.multiple = true;
      i.onchange = () => res([...i.files]);
      i.click();
    });
  }
  function groupsFromPicked(files) {
    const byTop = new Map();
    for (const f of files) {
      const parts = (f.webkitRelativePath || f.name).split('/');
      if (parts.some((p) => SKIP.test(p))) continue;
      const top = parts.length > 1 ? parts[0] : null;
      if (!byTop.has(top)) byTop.set(top, { name: top, files: [] });
      byTop.get(top).files.push({ file: f, path: parts.slice(top ? 1 : 0).join('/') });
    }
    const groups = [...byTop.values()];
    groups.forEach(sortGroup);
    return groups;
  }
  async function pickFolder(at) {
    if (view !== 'canvas') setView('canvas');
    // Companion: a Windows folder dialog; inside the data folder it is linked, else Windows copies it
    if (Companion.on && Disk.isOn()) {
      const r = await Companion.pickFolder(L('Add folder…'));
      if (!r) return;
      if (r.rel === '') return toast(L('That is the data folder itself. Choose a folder inside it.'), { tone: 'bad' });
      if (r.rel) return addGroups([{ name: r.name, files: [], link: r.rel }], at);
      const id = await importFolder(r, at || Canvas.viewCenter());
      if (id) Canvas.setSelection([id]);
      return;
    }
    // With a data folder: the folder dialog starts there, and a folder chosen inside it is linked, not copied
    if (Disk.isOn() && window.showDirectoryPicker) {
      let h;
      try { h = await window.showDirectoryPicker({ id: 'pfr-add', startIn: Disk.root, mode: 'read' }); } catch (e) { if (e && e.name === 'AbortError') return; h = null; }
      if (h) {
        const linked = await Disk.relativeOf(h);
        if (linked === '') return toast(L('That is the data folder itself. Choose a folder inside it.'), { tone: 'bad' });
        if (linked) return addGroups([{ name: h.name, files: [], link: linked, handle: h }], at);
        const files = [];
        await walkHandle(h, '', files);
        if (!files.length) return toast(L('That folder is empty'));
        const g = { name: h.name, files }; sortGroup(g);
        return addGroups([g], at);
      }
    }
    const files = await folderPicker();
    if (!files.length) return;
    const groups = groupsFromPicked(files);
    if (!groups.reduce((n, g) => n + g.files.length, 0)) return toast(L('That folder is empty'));
    return addGroups(groups, at);
  }

  /* ---------- uploads: one file -> its own card; several files or a folder -> one Folder tile ---------- */
  /* Companion: Windows copies a folder from its real path into the project; the tile appears at once */
  async function importFolder(r, at) {
    let job;
    try { job = await Companion.api('import', { abs: r.abs, dest: Disk.projectDir(Canvas.boardId) + '/' + Zip.clean(r.name) }); } catch (e) { toast(String(e.message || e), { tone: 'bad' }); return null; }
    const id = createFolderCard(r.name, [], { x: at.x, y: at.y }, job.dest);
    Explorer.trackJob(id, job.job);
    return id;
  }

  async function handleDrop(dt, at, targetId) {
    let groups = await readDrop(dt);
    const total = groups.reduce((n, g) => n + (g.link || g.abs ? 1 : g.files.length), 0);
    if (!total) return groups.failed ? undefined : toast(L(groups.length ? 'That folder is empty' : 'Nothing to add'), { tone: groups.length ? '' : 'bad' });
    const target = targetId && Store.item(targetId);
    const go = async () => {
      if (target && target.type === 'folder') {
        // Dropped on a tile: Windows copies folders with a known path; the rest is copied by the page
        const byPath = groups.filter((g) => g.abs);
        if (byPath.length) {
          if (!target.dir) toast(L('Drop the folder on an empty part of the canvas instead.'), { tone: 'bad' });
          else for (const g of byPath) await Explorer.importInto(target.id, g.abs, g.name);
          groups = groups.filter((g) => !g.abs);
          if (!groups.length) return;
        }
        // A linked folder is copied into it like any other folder
        for (const g of groups) if (g.link) { g.files = []; await walkHandle(g.handle, '', g.files); delete g.link; }
        return Explorer.addGroups(target.id, groups);
      }
      if (target && (target.type === 'image' || target.type === 'file') && total === 1 && !groups.some((g) => g.name)) return setFileOn(target.id, groups[0].files[0].file);
      return addGroups(groups, at);
    };
    // The browser asks for one click before the app may write into the data folder again
    if (Disk.state === 'permission') {
      return toast(L('Your data folder needs one click to reconnect before the files can be copied into it.'), {
        timeout: 20000,
        actions: [
          { label: L('Connect and add'), primary: true, fn: () => Disk.reconnect().then(go) },
          { label: L('Keep in this browser only'), fn: go },
        ],
      });
    }
    return go();
  }

  async function addFiles(files, at) { return addGroups([{ name: null, files: files.map((f) => ({ file: f, path: f.name })) }], at); }

  /* Store the blobs; returns [{ id, path, size, type, added }] for a Folder tile. */
  /* diskBase: the tile's name, used as the folder name on disk */
  async function storeEntries(list, prefix = '', diskBase = '') {
    const out = [];
    const closeToast = list.length > 5 ? toast(L('Adding {n} files…', { n: list.length }), { timeout: 0 }) : null;
    try {
      for (const { file, path } of list) {
        if (file.size > 200 * 1024 * 1024) { toast(L('{name} is larger than 200 MB, skipped', { name: file.name }), { tone: 'bad' }); continue; }
        const rec = await Files.add(file, (diskBase ? diskBase + '/' : '') + prefix + path);
        out.push({ id: rec.id, path: prefix + path, size: file.size, type: file.type || '', added: Date.now() });
      }
    } finally { if (closeToast) closeToast(); }
    return out;
  }

  async function addGroups(groups, at) {
    if (!Canvas.boardId) return;
    const loose = groups.find((g) => !g.name);
    const folders = groups.filter((g) => g.name && (g.files.length || g.link || g.abs));
    let { x, y } = at || Canvas.viewCenter();
    const created = [];
    let count = 0;
    // A single loose file keeps its own card (photos stay visible as pictures)
    if (loose && loose.files.length === 1) {
      const id = await addSingle(loose.files[0].file, { x, y });
      if (id) { created.push(id); count++; x += 280; }
    } else if (loose && loose.files.length > 1) {
      const title = L('Files · {d}', { d: U.fmtDate(U.todayStr()) });
      created.push(await folderTile(title, loose.files, { x, y }));
      count += loose.files.length; x += 500;
    }
    for (const g of folders) {
      if (g.link) { created.push(createFolderCard(g.name, [], { x, y }, g.link)); x += 500; continue; }
      if (g.abs) { const id = await importFolder(g, { x, y }); if (id) { created.push(id); x += 500; } continue; }
      created.push(await folderTile(g.name, g.files, { x, y }));
      count += g.files.length; x += 500;
    }
    if (folders.some((g) => g.link) && !count) {
      Canvas.setSelection(created);
      return toast(L(created.length === 1 ? 'Linked the folder from your data folder. Nothing was copied.' : 'Linked {n} folders from your data folder. Nothing was copied.', { n: created.length }));
    }
    // Many files: Windows Explorer copies far faster than the browser can
    if (count >= 300) toast(L('Tip for big folders: move them into your data folder with Windows Explorer, then drag them from there onto the canvas. They are linked at once, without copying.'), { timeout: 15000 });
    if (!created.length) return;
    Canvas.setSelection(created);
    const nf = folders.length;
    if (Disk.isOn() && (nf || count > 1)) return;   // the tile shows the copy progress
    toast(nf ? L(nf > 1 ? 'Added {n} files from {f} folders' : 'Added {n} files from 1 folder', { n: count, f: nf }) : L(count === 1 ? 'Added 1 file' : 'Added {n} files', { n: count }));
  }

  /* A Folder tile. With a data folder: the files are copied into Files/<project>/<name> in the
     background and the tile shows that folder. Without: the files are kept in the browser. */
  async function folderTile(title, files, pos) {
    if (Disk.isOn()) {
      const dir = await Disk.newDir(Disk.projectDir(Canvas.boardId) + '/' + title);
      const id = createFolderCard(title, [], pos, dir);
      Explorer.track(id, files.map((f) => Disk.copy(Disk.join(dir, f.path), f.file, false)));
      return id;
    }
    return createFolderCard(title, await storeEntries(files, '', title), pos);
  }

  function createFolderCard(title, files, pos, dir) {
    const it = newItem(Canvas.boardId, 'folder', { x: Math.round(pos.x), y: Math.round(pos.y), title, files, ...(dir ? { dir } : {}), z: Store.maxZ(Canvas.boardId) + 1 });
    Store.create('items', it, { label: 'Upload' });
    return it.id;
  }

  async function addSingle(file, pos) {
    if (file.size > 200 * 1024 * 1024) { toast(L('{name} is larger than 200 MB, skipped', { name: file.name }), { tone: 'bad' }); return null; }
    const rec = await Files.add(file);
    const img = Files.isImage(file);
    let w = 240, h;
    if (img) { h = 180; try { const d = await imageSize(rec.id); h = Math.max(80, Math.min(300, Math.round(w * d.h / d.w))); } catch (_) { /* keep default */ } }
    const it = newItem(Canvas.boardId, img ? 'image' : 'file', {
      x: Math.round(pos.x), y: Math.round(pos.y), fileId: rec.id, z: Store.maxZ(Canvas.boardId) + 1,
      title: img ? '' : file.name.replace(/\.[^.]+$/, ''), ...(img ? { w, h } : {}),
    });
    Store.create('items', it, { label: 'Upload' });
    return it.id;
  }

  /* Add dropped/picked groups into an existing Folder tile. Folders keep their name as a subfolder. */
  async function addGroupsToFolder(itemId, groups, sub = '') {
    const it = Store.item(itemId); if (!it) return;
    if (it.dir) return Explorer.addGroups(itemId, groups, sub || undefined);
    let added = [];
    for (const g of groups) added = added.concat(await storeEntries(g.files, (sub ? sub + '/' : '') + (g.name ? g.name + '/' : ''), it.title || L('Files')));
    if (!added.length) return;
    const cur = Store.item(itemId).files || [];
    const taken = new Set(cur.map((f) => f.path));
    for (const f of added) {
      // Same path already there: keep both, like Windows does ("name (2).pdf")
      if (taken.has(f.path)) {
        const dot = f.path.lastIndexOf('.') > f.path.lastIndexOf('/') ? f.path.lastIndexOf('.') : f.path.length;
        let k = 2; let p;
        do { p = f.path.slice(0, dot) + ` (${k++})` + f.path.slice(dot); } while (taken.has(p));
        f.path = p;
      }
      taken.add(f.path);
    }
    Store.update('items', itemId, { files: [...cur, ...added] }, { label: 'Add files' });
    toast(L(added.length === 1 ? 'Added 1 file' : 'Added {n} files', { n: added.length }));
  }

  const addToFolder = (itemId, kind) => Explorer.pick(itemId, kind);
  function addToFolderMenu(itemId, x, y) {
    menu(x, y, [{ label: L('Add files…'), fn: () => addToFolder(itemId, 'files') }, { label: L('Add folder…'), fn: () => addToFolder(itemId, 'folder') }]);
  }

  function removeFromFolder(itemId, path, isDir) {
    const it = Store.item(itemId); if (!it) return;
    const keep = (it.files || []).filter((f) => (isDir ? !f.path.startsWith(path + '/') : f.path !== path));
    Store.update('items', itemId, { files: keep }, { label: 'Remove file' });
  }

  /* Files of a tile (optionally one subfolder) with paths relative to the download root. */
  function folderEntries(it, sub) {
    const root = Zip.clean(sub ? U.baseName(sub) : (it.title || L('Files')));
    return (it.files || [])
      .filter((f) => !sub || f.path.startsWith(sub + '/'))
      .map((f) => ({ ...f, rel: root + '/' + (sub ? f.path.slice(sub.length + 1) : f.path) }));
  }

  const downloadFolder = (itemId, sub) => Explorer.exportZip(itemId, [sub || '']);

  /* Write the tree straight into a folder the user picks (Chrome / Edge). */
  async function saveFolderTo(itemId, sub) {
    const it = Store.item(itemId); if (!it) return;
    if (!window.showDirectoryPicker) return downloadFolder(itemId, sub);
    const list = folderEntries(it, sub);
    if (!list.length) return toast(L('That folder is empty'));
    let dir;
    try { dir = await window.showDirectoryPicker({ mode: 'readwrite' }); } catch (e) {
      if (e && e.name === 'AbortError') return;
      return toast(L('The browser would not allow saving to a folder. Use Download all as ZIP instead.'), { tone: 'bad', actions: [{ label: L('Download ZIP'), fn: () => downloadFolder(itemId, sub) }] });
    }
    const close = toast(L('Saving {n} files…', { n: list.length }), { timeout: 0 });
    let n = 0;
    try {
      for (const f of list) {
        const parts = f.rel.split('/').map(Zip.clean);
        let d = dir;
        for (const p of parts.slice(0, -1)) d = await d.getDirectoryHandle(p, { create: true });
        const rec = await Files.get(f.id); if (!rec) continue;
        const fh = await d.getFileHandle(parts[parts.length - 1], { create: true });
        const w = await fh.createWritable(); await w.write(rec.blob); await w.close();
        n++;
      }
      toast(L('Saved {n} files to “{name}”', { n, name: dir.name + '/' + list[0].rel.split('/')[0] }), { timeout: 6000 });
    } catch (e) {
      console.error(e);
      toast(L('Saving stopped after {n} files: {err}', { n, err: e.message || e }), { tone: 'bad', actions: [{ label: L('Download ZIP'), fn: () => downloadFolder(itemId, sub) }] });
    } finally { close(); }
  }

  async function imageSize(fileId) {
    const url = await Files.url(fileId);
    return new Promise((res, rej) => { const im = new Image(); im.onload = () => res({ w: im.naturalWidth, h: im.naturalHeight }); im.onerror = rej; im.src = url; });
  }

  async function setFileOn(itemId, file) {
    const it = Store.item(itemId); if (!it) return;
    const rec = await Files.add(file);
    const patch = { fileId: rec.id };
    if (it.type === 'file' && !it.title) patch.title = file.name.replace(/\.[^.]+$/, '');
    if (it.type === 'image') { try { const d = await imageSize(rec.id); patch.h = Math.round((it.w || 320) * d.h / d.w); } catch (_) { /* ignore */ } }
    Store.update('items', itemId, patch, { label: 'Set file' });
  }
  async function pickFileFor(itemId) {
    const it = Store.item(itemId);
    const [f] = await filePicker(false, it && it.type === 'image' ? 'image/*' : '');
    if (f) setFileOn(itemId, f);
  }
  async function pickFiles(at) { const fs = await filePicker(true); if (fs.length) addFiles(fs, at); }
  async function attachFiles(itemId, files) {
    const ids = [];
    for (const f of files) ids.push((await Files.add(f, L('Attachments') + '/' + f.name)).id);
    const it = Store.item(itemId);
    Store.update('items', itemId, { attachments: [...(it.attachments || []), ...ids] }, { label: 'Attach' });
    toast(L(ids.length > 1 ? 'Attached {n} files' : 'Attached 1 file', { n: ids.length }));
  }
  async function attachTo(itemId) { const fs = await filePicker(true); if (fs.length) attachFiles(itemId, fs); }

  /* ---------- clipboard ---------- */
  function bindClipboard() {
    document.addEventListener('copy', (e) => {
      if (screen !== 'board' || view !== 'canvas' || isTyping()) return;
      const token = Canvas.copy();
      if (token) { e.clipboardData.setData('text/plain', token); e.preventDefault(); toast(L('Copied {n} card(s)', { n: Canvas.selected().length }), { timeout: 1200 }); }
    });
    document.addEventListener('cut', (e) => {
      if (screen !== 'board' || view !== 'canvas' || isTyping()) return;
      const token = Canvas.copy();
      if (token) { e.clipboardData.setData('text/plain', token); e.preventDefault(); Canvas.deleteSelected(); }
    });
    document.addEventListener('paste', (e) => {
      if (screen !== 'board' || isTyping()) return;
      const files = [...(e.clipboardData.files || [])];
      if (files.length) {
        e.preventDefault();
        if (view !== 'canvas') setView('canvas');
        const sel = Canvas.selected();
        const it = sel.length === 1 && Store.item(sel[0]);
        if (it && (it.type === 'image' || it.type === 'file') && !it.fileId) return setFileOn(it.id, files[0]);
        const named = files.map((f, i) => (f.name && f.name !== 'image.png' ? f : new File([f], `screenshot-${new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-')}${i ? '-' + i : ''}.png`, { type: f.type })));
        return addFiles(named);
      }
      const text = e.clipboardData.getData('text/plain');
      if (text && text === Canvas.clipToken()) { e.preventDefault(); if (view !== 'canvas') setView('canvas'); Canvas.paste(null); return; }
      if (text && text.trim()) {
        e.preventDefault();
        if (view !== 'canvas') setView('canvas');
        const lines = text.trim().split(/\r?\n/);
        const isUrl = /^https?:\/\/\S+$/.test(text.trim());
        Canvas.addItem('note', null, { title: isUrl ? L('Link') : '', body: text.trim().slice(0, 20000), w: lines.length > 8 || text.length > 300 ? 320 : 240 }, { noFocus: true });
      }
    });
  }

  /* ---------- keyboard ---------- */
  const isTyping = () => { const a = document.activeElement; return a && (a.tagName === 'INPUT' || a.tagName === 'TEXTAREA' || a.tagName === 'SELECT' || a.isContentEditable); };

  function bindKeys() {
    document.addEventListener('keydown', (e) => {
      const mod = e.ctrlKey || e.metaKey;
      if (mod && e.key.toLowerCase() === 'k') { e.preventDefault(); palette(); return; }
      if (document.querySelector('.modal-ov, .palette-ov, .lightbox, .report-overlay')) return;
      if (e.key === 'Escape') {
        if (isTyping()) { document.activeElement.blur(); return; }
        hideMenus();
        if (screen === 'board') { Canvas.setSelection([]); }
        return;
      }
      if (isTyping()) return;
      if (mod && e.key.toLowerCase() === 'z') { e.preventDefault(); e.shiftKey ? redo() : undo(); return; }
      if (mod && e.key.toLowerCase() === 'y') { e.preventDefault(); redo(); return; }
      if (screen !== 'board') { if (e.key === 'n' && !mod) newProjectModal(); return; }
      if (mod && e.key.toLowerCase() === 'd') { e.preventDefault(); Canvas.duplicateSelected(); return; }
      if (mod && e.key.toLowerCase() === 'a' && view === 'canvas') { e.preventDefault(); Canvas.selectAll(); return; }
      if (mod && e.key.toLowerCase() === 'p') { e.preventDefault(); Report.open(); return; }
      if (mod) return;
      if (e.key === ' ' && !spaceDown) { spaceDown = true; U.$('#canvas').classList.add('space'); e.preventDefault(); return; }
      if (['1', '2', '3', '4'].includes(e.key)) { setView(['canvas', 'actions', 'timeline', 'dashboard'][Number(e.key) - 1]); return; }
      if (e.key === '?') { helpModal(); return; }
      if (e.key === '/') { e.preventDefault(); if (view !== 'canvas') setView('canvas'); U.$('#filterInput').focus(); return; }
      if (view !== 'canvas') return;
      if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); Canvas.deleteSelected(); return; }
      if (e.key === 'f' || e.key === 'F') { Canvas.fit(); return; }
      if (e.key === 'Enter' && Canvas.selected().length === 1) { e.preventDefault(); Inspector.focusMain(); return; }
      if (e.key === '+' || e.key === '=') { Canvas.zoomAt(null, 1.2); return; }
      if (e.key === '-') { Canvas.zoomAt(null, 1 / 1.2); return; }
      if (e.key === '0') { Canvas.setZoom(1); return; }
      const arrows = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
      if (arrows[e.key] && Canvas.selected().length) { e.preventDefault(); const s = e.shiftKey ? 40 : 8; Canvas.nudge(arrows[e.key][0] * s, arrows[e.key][1] * s); return; }
      const t = DOCK_ORDER.find((x) => TYPES[x].key === e.key.toLowerCase());
      if (t) { e.preventDefault(); Canvas.addItem(t); }
    });
    document.addEventListener('keyup', (e) => { if (e.key === ' ') { spaceDown = false; U.$('#canvas').classList.remove('space'); } });
    window.addEventListener('blur', () => { spaceDown = false; U.$('#canvas').classList.remove('space'); });
  }

  /* ---------- command palette ---------- */
  function palette() {
    if (document.querySelector('.palette-ov')) return;
    const ov = U.el(`<div class="palette-ov"><div class="palette"><input class="inp big" placeholder="${L("Search cards, projects, owners, part numbers… or type a command")}"><div class="pal-list"></div><div class="pal-foot small muted">${U.esc(L('↑↓ to move · Enter to open · Esc to close'))}</div></div></div>`);
    document.body.appendChild(ov);
    const inp = ov.querySelector('input'), list = ov.querySelector('.pal-list');
    let results = [], idx = 0;
    const close = () => ov.remove();
    const cmds = () => [
      ...(screen === 'board' ? DOCK_ORDER.map((t) => ({ k: 'cmd', label: L('New {type}', { type: TYPES[t].label }), icon: t, fn: () => { setView('canvas'); Canvas.addItem(t); } })) : []),
      { k: 'cmd', label: L('New project'), icon: 'plus', fn: () => newProjectModal() },
      ...(screen === 'board' ? [
        { k: 'cmd', label: L('Go to Canvas'), icon: 'grid', fn: () => setView('canvas') },
        { k: 'cmd', label: L('Go to Actions'), icon: 'list', fn: () => setView('actions') },
        { k: 'cmd', label: L('Go to Timeline'), icon: 'timeline', fn: () => setView('timeline') },
        { k: 'cmd', label: L('Go to Dashboard'), icon: 'dashboard', fn: () => setView('dashboard') },
        { k: 'cmd', label: L('Status report (print / PDF)'), icon: 'print', fn: () => Report.open() },
        { k: 'cmd', label: L('Upload files'), icon: 'upload', fn: () => { setView('canvas'); pickFiles(); } },
        { k: 'cmd', label: L('Add folder'), icon: 'folder', fn: () => pickFolder() },
        { k: 'cmd', label: L('Fit canvas to screen'), icon: 'fit', fn: () => { setView('canvas'); Canvas.fit(); } },
      ] : []),
      { k: 'cmd', label: L('All projects (home)'), icon: 'home', fn: showHome },
      { k: 'cmd', label: L('Export backup'), icon: 'download', fn: () => exportData(null) },
      { k: 'cmd', label: L('Import backup'), icon: 'upload', fn: importBackup },
      { k: 'cmd', label: L('Toggle light / dark theme'), icon: 'moon', fn: toggleTheme },
      { k: 'cmd', label: L('Keyboard shortcuts'), icon: 'help', fn: helpModal },
    ];
    const search = () => {
      const q = U.fold(inp.value.trim());
      const words = q.split(/\s+/).filter(Boolean);
      const hit = (s) => words.every((w) => s.includes(w));
      results = [];
      if (!q) {
        const recent = Store.allItems().sort((a, b) => (b.updated || 0) - (a.updated || 0)).slice(0, 6);
        results.push(...recent.map((it) => ({ k: 'item', it })));
        results.push(...cmds().slice(0, 8));
      } else {
        results.push(...cmds().filter((c) => hit(U.fold(c.label))).slice(0, 5));
        results.push(...[...Store.data.boards.values()].filter((b) => hit(U.fold([b.name, b.customer, b.partNo].join(' ')))).map((b) => ({ k: 'board', b })));
        const items = Store.allItems().filter((it) => hit(Rules.searchText(it))).sort((a, b) => {
          const at = U.fold(a.title).includes(q) ? 0 : 1, bt = U.fold(b.title).includes(q) ? 0 : 1;
          return at - bt || (b.updated || 0) - (a.updated || 0);
        }).slice(0, 40);
        results.push(...items.map((it) => ({ k: 'item', it })));
      }
      idx = 0;
      draw();
    };
    const draw = () => {
      list.innerHTML = results.map((r, i) => {
        if (r.k === 'cmd') return `<div class="pal-row ${i === idx ? 'on' : ''}" data-i="${i}"><span class="pi">${U.icon(r.icon)}</span><span class="grow">${U.esc(r.label)}</span><span class="muted small">${L("command")}</span></div>`;
        if (r.k === 'board') return `<div class="pal-row ${i === idx ? 'on' : ''}" data-i="${i}"><span class="pi"><span class="sq" style="background:${U.esc(r.b.color)}"></span></span><span class="grow"><b>${U.esc(r.b.name)}</b></span><span class="muted small">${L("project")}</span></div>`;
        const it = r.it;
        return `<div class="pal-row ${i === idx ? 'on' : ''} ${Rules.isOverdue(it) ? 'overdue' : ''}" data-i="${i}"><span class="pi" style="color:${TYPES[it.type].color}">${TYPES[it.type].icon}</span><span class="grow">${U.esc(titleOf(it))}<span class="muted small"> · ${U.esc((Store.board(it.boardId) || {}).name || '')}</span></span>${it.owner ? U.avatar(it.owner, 'xs') : ''}${Rules.isActionable(it) ? Cards.pill(Rules.statusOf(it), false) : `<span class="muted small">${U.esc(TYPES[it.type].label)}</span>`}</div>`;
      }).join('') || '<div class="empty">' + L("No matches") + '</div>';
      const on = list.querySelector('.on'); if (on) on.scrollIntoView({ block: 'nearest' });
      list.querySelectorAll('[data-i]').forEach((n) => { n.onclick = () => { idx = Number(n.dataset.i); go(); }; });
    };
    const go = () => {
      const r = results[idx]; if (!r) return;
      close();
      if (r.k === 'cmd') r.fn();
      if (r.k === 'board') openBoard(r.b.id, 'canvas');
      if (r.k === 'item') focusItem(r.it.id);
    };
    inp.oninput = search;
    inp.onkeydown = (e) => {
      if (e.key === 'ArrowDown') { e.preventDefault(); idx = Math.min(results.length - 1, idx + 1); draw(); }
      if (e.key === 'ArrowUp') { e.preventDefault(); idx = Math.max(0, idx - 1); draw(); }
      if (e.key === 'Enter') { e.preventDefault(); go(); }
      if (e.key === 'Escape') { e.preventDefault(); close(); }
    };
    ov.addEventListener('pointerdown', (e) => { if (e.target === ov) close(); });
    search();
    inp.focus();
  }

  /* ---------- reminders & notifications ---------- */
  function askNotify(explicit) {
    if (!('Notification' in window)) { if (explicit) toast(L('This browser does not support notifications')); return; }
    if (Notification.permission === 'granted') { if (explicit) toast(L('Notifications are on')); return; }
    if (Notification.permission === 'denied') { if (explicit) toast(L('Notifications are blocked in the browser settings for this site'), { tone: 'bad' }); return; }
    Notification.requestPermission().then((p) => { if (p === 'granted') toast(L('Desktop notifications enabled')); });
  }

  function checkReminders() {
    const now = new Date();
    for (const it of Store.allItems()) {
      if (it.type !== 'reminder' || it.done || !it.remindAt) continue;
      if (new Date(it.remindAt) > now || it.notifiedFor === it.remindAt) continue;
      Store.update('items', it.id, { notifiedFor: it.remindAt }, { history: false, touch: false });
      const board = Store.board(it.boardId);
      const title = it.title || L('Reminder');
      toast(`<b>${U.esc(L('Reminder: {t}', { t: title }))}</b><div class="small">${U.esc(board ? board.name : '')}${it.body ? ' · ' + U.esc(U.plain(it.body, 80)) : ''}</div>`, {
        html: true, timeout: 0, tone: 'rem',
        actions: [
          { label: L('Open|verb'), fn: () => focusItem(it.id) },
          { label: L('Snooze 15 min'), fn: () => snooze(it.id, 15) },
          { label: L('Snooze 1 h'), fn: () => snooze(it.id, 60) },
          { label: L('Done'), primary: true, fn: () => { const cur = Store.item(it.id); if (cur) Store.update('items', it.id, Rules.donePatch(cur, true)); } },
        ],
      });
      beep();
      if ('Notification' in window && Notification.permission === 'granted') {
        try {
          const n = new Notification(L('Reminder: {t}', { t: title }), { body: (board ? board.name + ': ' : '') + U.plain(it.body, 120), tag: it.id, requireInteraction: true });
          n.onclick = () => { window.focus(); focusItem(it.id); n.close(); };
        } catch (_) { /* some platforms need a service worker */ }
      }
    }
    updateBell();
  }
  function snooze(id, min) {
    const d = new Date(); d.setMinutes(d.getMinutes() + min);
    Store.update('items', id, { remindAt: U.dtLocal(d), notifiedFor: null, done: false }, { label: 'Snooze' });
    toast(L('Snoozed until {t}', { t: U.fmtTime(d) }), { timeout: 1800 });
  }
  function beep() {
    try {
      const ctx = new (window.AudioContext || window.webkitAudioContext)();
      [0, 0.18].forEach((t) => {
        const o = ctx.createOscillator(), g = ctx.createGain();
        o.frequency.value = 880; o.connect(g); g.connect(ctx.destination);
        g.gain.setValueAtTime(0.0001, ctx.currentTime + t);
        g.gain.exponentialRampToValueAtTime(0.2, ctx.currentTime + t + 0.02);
        g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + t + 0.15);
        o.start(ctx.currentTime + t); o.stop(ctx.currentTime + t + 0.16);
      });
    } catch (_) { /* audio not allowed yet */ }
  }

  function attention() {
    return Store.allItems().filter((it) => Rules.isActionable(it) && !Rules.isDone(it) && (Rules.isOverdue(it) || U.daysUntil(Rules.due(it)) === 0))
      .sort((a, b) => (Rules.due(a) || '').localeCompare(Rules.due(b) || ''));
  }
  function updateBell() {
    const n = attention().length;
    const b = U.$('#bellCount');
    b.textContent = n > 99 ? '99+' : n;
    b.hidden = !n;
    if (screen === 'board') boardHeader();
  }
  function bellMenu(e) {
    const list = attention();
    const r = e.currentTarget.getBoundingClientRect();
    const upcoming = Store.allItems().filter((it) => it.type === 'reminder' && !it.done && it.remindAt && new Date(it.remindAt) > new Date()).sort((a, b) => a.remindAt.localeCompare(b.remindAt)).slice(0, 5);
    menu(r.right - 340, r.bottom + 6, [
      ...(list.length ? list.slice(0, 14).map((it) => ({ html: `<span class="mi" style="--tc:${TYPES[it.type].color}">${TYPES[it.type].icon}</span><span class="grow">${U.esc(titleOf(it))}<div class="small muted">${U.esc((Store.board(it.boardId) || {}).name || '')}${it.owner ? ' · ' + U.esc(it.owner) : ''}</div></span><span class="due ${Rules.dueTone(it)}">${U.esc(it.type === 'reminder' ? U.fmtDT(it.remindAt) : U.rel(Rules.due(it)))}</span>`, fn: () => focusItem(it.id) })) : [{ html: '<span class="muted">' + L("Nothing overdue or due today.") + '</span>' }]),
      ...(upcoming.length ? [{ sep: true }, ...upcoming.map((it) => ({ html: `<span class="mi">${TYPES.reminder.icon}</span><span class="grow">${U.esc(titleOf(it))}</span><span class="small muted">${U.esc(U.fmtDT(it.remindAt))}</span>`, fn: () => focusItem(it.id) }))] : []),
      { sep: true },
      { label: L('Open the full actions list'), fn: () => { if (screen !== 'board') { const b = [...Store.data.boards.values()][0]; if (b) openBoard(b.id); } Store.setMeta({ actions: { ...(Store.meta.actions || {}), scope: 'all', status: 'overdue' } }); ActionsView.init(); setView('actions'); } },
    ], L('Needs attention')).classList.add('bell-menu');
  }

  /* ---------- data folder ---------- */
  function diskLine() {
    if (Disk.isOn()) return U.esc(L('saved in the folder “{name}”', { name: Disk.name }));
    if (Disk.state === 'permission' || Disk.state === 'missing') return `<b class="bad-t">${U.esc(L('data folder not connected'))}</b>`;
    return Disk.supported() ? `${U.esc(L('saved in this browser only'))} · <a href="#" data-a="disk">${U.esc(L('choose a data folder'))}</a>` : U.esc(L('saved in this browser only'));
  }

  /* Bar under the top bar when the folder needs a click to reconnect */
  function diskBar() {
    let bar = U.$('#diskBar');
    const need = Disk.state === 'permission' || Disk.state === 'missing';
    if (!need) { if (bar) bar.remove(); document.body.classList.remove('has-diskbar'); return; }
    if (!bar) { bar = U.el('<div id="diskBar"></div>'); U.$('#topbar').after(bar); }
    document.body.classList.add('has-diskbar');
    const missing = Disk.state === 'missing';
    bar.innerHTML = `<span>${U.esc(missing
      ? L('The data folder “{name}” cannot be reached (network drive offline?). Changes are kept in this browser until it is back.', { name: Disk.name })
      : L('Click Connect so the app can keep saving into your data folder “{name}”. Until then, changes are kept in this browser.', { name: Disk.name }))}</span>
      <button class="btn sm primary" data-a="go">${U.esc(L(missing ? 'Try again' : 'Connect'))}</button>${missing ? `<button class="btn sm" data-a="pick">${U.esc(L('Choose another folder…'))}</button>` : ''}`;
    bar.querySelector('[data-a=go]').onclick = () => Disk.reconnect();
    const pk = bar.querySelector('[data-a=pick]'); if (pk) pk.onclick = () => Disk.choose();
  }

  function dataFolderModal() {
    const on = Disk.isOn();
    const m = modal(`<h2>${U.esc(L('Data folder'))}</h2>
      <p>${U.esc(on ? L('Everything is saved automatically in the folder “{name}”.', { name: Disk.name }) : L('Pick a folder on this computer, a USB drive or a network drive. The app keeps all projects and files there, automatically.'))}</p>
      <div class="disk-layout small">
        <div><b>P-FR data.json</b> · ${U.esc(L('projects, cards and links'))}</div>
        <div><b>Files/&lt;${U.esc(L('project'))}&gt;/</b> · ${U.esc(L('every uploaded file as a normal file; folder tiles keep their subfolders'))}</div>
        <div><b>P-FR history/</b> · ${U.esc(L('a copy of the data file for each of the last 14 days'))}</div>
        <div><b>P-FR deleted/</b> · ${U.esc(L('files and folders you delete in a tile, by date, so nothing is lost by mistake'))}</div>
      </div>
      <p class="muted small">${U.esc(L('To work together, put the data folder on a network drive and let each colleague choose the same folder. Everyone can edit at the same time; changes appear on the others’ screens within a few seconds.'))}</p>
      ${Companion.on ? '' : `<p class="muted small">${U.esc(L('Chrome may ask once per session to allow editing the folder. Choose “Allow on every visit” if it is offered.'))}</p>`}
      <div class="modal-foot">${on ? `<button class="btn ghost danger" data-a="off">${U.esc(L('Disconnect'))}</button>` : ''}<span class="spacer"></span><button class="btn ghost" data-a="c">${U.esc(L('Close'))}</button><button class="btn primary" data-a="pick">${U.esc(L(on ? 'Choose another folder…' : 'Choose a data folder…'))}</button></div>`);
    m.el.querySelector('[data-a=c]').onclick = m.close;
    m.el.querySelector('[data-a=pick]').onclick = () => { m.close(); Disk.choose(); };
    const off = m.el.querySelector('[data-a=off]'); if (off) off.onclick = () => { m.close(); Disk.disconnect(); };
  }

  /* ---------- backup ---------- */
  async function excel(ids) {
    if (!ids.length) return toast(L('No projects to export'));
    try { await Xlsx.exportProjects(ids); } catch (e) { console.error(e); toast(L('Could not create the Excel file: {e}', { e: e.message || e }), { tone: 'bad' }); }
  }

  async function exportData(boardIds) {
    const boards = boardIds ? boardIds.map(Store.board).filter(Boolean) : [...Store.data.boards.values()];
    const ids = new Set(boards.map((b) => b.id));
    let items = Store.allItems().filter((i) => ids.has(i.boardId));
    const edges = [...Store.data.edges.values()].filter((e) => ids.has(e.boardId));
    const fileIds = new Set();
    for (const it of items) for (const f of Rules.fileRefs(it)) fileIds.add(f);
    const done = toast(L('Preparing backup…'), { timeout: 0 });
    const files = [];
    for (const id of fileIds) {
      const r = await Files.get(id);
      if (r) files.push({ id: r.id, name: r.name, type: r.type, size: r.size, added: r.added, data: await U.blobToDataURL(r.blob) });
    }
    // Folder tiles kept in the data folder: pack their files too, so the backup is complete
    let skipped = 0;
    items = await Promise.all(items.map(async (it) => {
      if (!it.dir) return it;
      if (!Disk.isOn()) { skipped++; return it; }
      const list = await Disk.walk(it.dir).catch(() => []);
      const entries = [];
      for (const f of list) {
        const id = U.uid();
        files.push({ id, name: f.file.name, type: f.file.type || '', size: f.file.size, added: f.file.lastModified, data: await U.blobToDataURL(f.file) });
        entries.push({ id, path: f.rel, size: f.file.size, type: f.file.type || '', added: f.file.lastModified });
      }
      const { dir, ...rest } = it;
      return { ...rest, files: entries };
    }));
    done();
    if (skipped) toast(L('{n} folder tiles were exported without their files because the data folder is not connected.', { n: skipped }), { tone: 'bad', timeout: 9000 });
    const payload = { app: 'pfr', version: 1, exported: new Date().toISOString(), boards, items, edges, files };
    const name = boards.length === 1 ? boards[0].name.replace(/[^\w\- ]+/g, '').trim().replace(/\s+/g, '-') : 'all-projects';
    U.download(`pfr-${name}-${U.todayStr()}.json`, JSON.stringify(payload), 'application/json');
    Store.setMeta({ lastBackup: Date.now() });
    toast(L('Backup saved ({p} projects, {f} files)', { p: boards.length, f: files.length }));
  }

  async function importBackup() {
    const [f] = await filePicker(false, '.json,application/json');
    if (!f) return;
    let data;
    try { data = JSON.parse(await f.text()); } catch (e) { return toast(L('That file is not a valid backup'), { tone: 'bad' }); }
    if (!data || data.app !== 'pfr' || !Array.isArray(data.boards)) return toast(L('That file is not a P-FR backup'), { tone: 'bad' });
    const close = toast(L('Importing…'), { timeout: 0 });
    // Fresh ids so an import never overwrites existing work
    const fmap = {}, bmap = {}, imap = {};
    for (const fl of data.files || []) {
      try {
        const blob = await U.dataURLToBlob(fl.data);
        const id = U.uid();
        await DB.put('files', { id, name: fl.name, type: fl.type, size: fl.size, added: fl.added || Date.now(), blob });
        fmap[fl.id] = id;
      } catch (e) { console.warn('file import failed', e); }
    }
    for (const b of data.boards) {
      const nb = { ...b, id: U.uid(), viewport: b.viewport };
      bmap[b.id] = nb.id;
      if ([...Store.data.boards.values()].some((x) => x.name === b.name)) nb.name = b.name + ' (imported)';
      Store.create('boards', nb, { history: false });
    }
    for (const it of data.items || []) {
      if (!bmap[it.boardId] || !TYPES[it.type]) continue;
      const n = { ...it, id: U.uid(), boardId: bmap[it.boardId], fileId: it.fileId ? fmap[it.fileId] || null : it.fileId, attachments: (it.attachments || []).map((a) => fmap[a]).filter(Boolean), ...(it.files ? { files: it.files.filter((f) => fmap[f.id]).map((f) => ({ ...f, id: fmap[f.id] })) } : {}) };
      imap[it.id] = n.id;
      Store.create('items', n, { history: false });
    }
    for (const e of data.edges || []) {
      if (imap[e.from] && imap[e.to]) Store.create('edges', { ...e, id: U.uid(), boardId: bmap[e.boardId], from: imap[e.from], to: imap[e.to] }, { history: false });
    }
    close();
    refreshOwners();
    Disk.sync();  // copy the imported files into the data folder too
    toast(L('Imported {n} project(s)', { n: data.boards.length }));
    if (data.boards.length === 1) openBoard(bmap[data.boards[0].id], 'canvas'); else showHome();
  }

  async function storageInfo() {
    let txt = U.esc(L('Unknown'));
    if (navigator.storage && navigator.storage.estimate) {
      const e = await navigator.storage.estimate();
      const persisted = navigator.storage.persisted ? await navigator.storage.persisted() : false;
      txt = `${U.esc(L('{used} used of about {total} available.', { used: U.fmtBytes(e.usage), total: U.fmtBytes(e.quota) }))}<br>${U.esc(L(persisted ? 'Storage is persistent: the browser will not clear it automatically.' : 'Storage is not marked persistent; the browser may clear it under disk pressure. Export backups regularly.'))}`;
    }
    const lb = Store.meta.lastBackup;
    const m = modal(`<h2>${L("Storage")}</h2><p>${txt}</p><p>${L("Last backup:")} <b>${U.esc(lb ? new Date(lb).toLocaleString(LOCALE) : L('never'))}</b></p><p class="muted small">${L("All data (projects, cards, photos, files) is stored in this browser's IndexedDB on this computer. To move to another PC or share with a colleague, export a backup and import it there.")}</p><div class="modal-foot"><span class="spacer"></span><button class="btn" data-a="exp">${L("Export backup now")}</button><button class="btn primary" data-a="ok">${L("OK")}</button></div>`);
    m.el.querySelector('[data-a=ok]').onclick = m.close;
    m.el.querySelector('[data-a=exp]').onclick = () => { m.close(); exportData(null); };
  }

  return {
    boot, openBoard, showHome, setView, select, focusItem, selectionChanged, menu, typeMenu, hideMenus, lightbox,
    askYesNo, askText, modal, confirmModal, folderPicker, filePicker, groupsFromPicked, dataFolderModal, addFiles, handleDrop, readDrop, pickFolder, downloadFolder, saveFolderTo, addToFolder, addToFolderMenu, addGroupsToFolder, removeFromFolder, setFileOn, pickFileFor, pickFiles, attachTo, attachFiles, refreshOwners, askNotify, undo, redo,
    get spaceDown() { return spaceDown; },
    get tool() { return 'pan'; },
    get view() { return view; },
  };
})();

document.addEventListener('DOMContentLoaded', () => App.boot());
