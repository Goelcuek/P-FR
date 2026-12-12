/* The infinite canvas: pan, zoom, drag, resize, link cards, drop files, minimap. */
'use strict';

const Canvas = (() => {
  let wrap, world, svg, marquee, mini, tempPath;
  let boardId = null;
  let vp = { x: 0, y: 0, z: 1 };
  const els = new Map();
  const sel = new Set();
  let selEdge = null;
  let filter = { text: '', mode: 'all' };
  let drag = null;
  const pointers = new Map();
  let pinch = null;
  let edgeRaf = 0, miniRaf = 0;
  let clipboard = null;
  const GRID = 8;

  /* ---------- setup ---------- */
  function init() {
    wrap = U.$('#canvas');
    world = U.$('#world');
    svg = U.$('#edges');
    marquee = U.$('#marquee');
    mini = U.$('#minimap');

    wrap.addEventListener('pointerdown', onDown);
    wrap.addEventListener('pointermove', onMove);
    wrap.addEventListener('pointerup', onUp);
    wrap.addEventListener('pointercancel', onUp);
    wrap.addEventListener('wheel', onWheel, { passive: false });
    wrap.addEventListener('dblclick', onDbl);
    wrap.addEventListener('click', onClick);
    wrap.addEventListener('contextmenu', onContext);
    const dropInto = (el) => { U.$$('.card.drop-into').forEach((c) => { if (c !== el) c.classList.remove('drop-into'); }); if (el) el.classList.add('drop-into'); };
    wrap.addEventListener('dragover', (e) => {
      if (!e.dataTransfer.types.includes('Files')) return;
      e.preventDefault(); wrap.classList.add('drop');
      dropInto(e.target.closest && e.target.closest('.card.t-folder'));
    });
    wrap.addEventListener('dragleave', (e) => { if (e.target === wrap) { wrap.classList.remove('drop'); dropInto(null); } });
    wrap.addEventListener('drop', (e) => {
      wrap.classList.remove('drop'); dropInto(null);
      if (!e.dataTransfer.types.includes('Files')) return;
      e.preventDefault();
      const target = e.target.closest && e.target.closest('.card');
      App.handleDrop(e.dataTransfer, toWorld(e.clientX, e.clientY), target && target.dataset.id);
    });

    mini.addEventListener('pointerdown', (e) => {
      e.stopPropagation();
      const move = (ev) => miniNav(ev);
      miniNav(e);
      mini.setPointerCapture(e.pointerId);
      mini.onpointermove = move;
      mini.onpointerup = () => { mini.onpointermove = null; };
    });

    U.$('#zoomIn').onclick = () => zoomAt(null, 1.2);
    U.$('#zoomOut').onclick = () => zoomAt(null, 1 / 1.2);
    U.$('#zoomFit').onclick = () => fit();
    U.$('#zoomLabel').onclick = () => { setZoom(1); };

    Store.on(onStore);
    new ResizeObserver(() => { scheduleMini(); }).observe(wrap);
  }

  function onStore(kind, rec, origin) {
    if (!boardId) return;
    if (kind === 'items') {
      if (rec._deleted) {
        const el = els.get(rec.id);
        if (el) { el.remove(); els.delete(rec.id); }
        if (sel.delete(rec.id)) App.selectionChanged();
        scheduleEdges(); scheduleMini();
      } else if (rec.boardId === boardId) {
        renderCard(rec);
      }
    } else if (kind === 'edges') {
      if (rec._deleted && selEdge === rec.id) selEdge = null;
      scheduleEdges();
    } else if (kind === 'boards' && rec.id === boardId && origin === 'history') {
      // nothing visual to do
    }
  }

  /* ---------- board load / render ---------- */
  function load(id) {
    boardId = id;
    for (const el of els.values()) el.remove();
    els.clear(); sel.clear(); selEdge = null;
    const b = Store.board(id);
    vp = b && b.viewport ? { ...b.viewport } : { x: 120, y: 120, z: 1 };
    Store.numberBoard(id);
    for (const it of Store.itemsOf(id)) renderCard(it);
    applyVp();
    scheduleEdges();
    if (!b.viewport) requestAnimationFrame(() => fit(true));
  }

  function renderCard(it) {
    let el = els.get(it.id);
    if (!el) {
      el = document.createElement('div');
      el.dataset.id = it.id;
      world.appendChild(el);
      els.set(it.id, el);
    }
    const T = TYPES[it.type];
    const done = Rules.isDone(it);
    const sized = !FIXED_H.has(it.type) && !!it.h;
    el.className = `card t-${it.type}${FAMILY[it.type] ? ' f-' + FAMILY[it.type] : ''}${sized ? ' sized' : ''}${sel.has(it.id) ? ' sel' : ''}${done ? ' done' : ''}${Rules.isOverdue(it) ? ' overdue' : ''}${matches(it) ? '' : ' dim'}`;
    el.style.left = it.x + 'px';
    el.style.top = it.y + 'px';
    el.style.width = (it.w || T.w) + 'px';
    el.style.height = FIXED_H.has(it.type) || sized ? (it.h || T.h) + 'px' : '';
    el.style.zIndex = it.type === 'frame' ? '1' : String(Math.max(3, 10 + Math.round(it.z || 0)));
    el.style.setProperty('--tc', T.color);
    if (it.type === 'note' || it.type === 'frame') el.style.setProperty('--sw', SWATCHES[it.color] || SWATCHES.yellow);
    const inner = Cards.html(it);
    el.innerHTML = (sized ? `<div class="c-scroll">${inner}</div>` : inner) + (it.type === 'frame' ? '' : '<div class="conn" title="' + U.esc(L('Drag to link to another card')) + '"></div>') + '<div class="rsz" title="' + U.esc(L('Resize. Drag down to show everything; double-click to fit the content.')) + '"></div>';
    Files.hydrate(el);
    if (it.type === 'folder') Explorer.mount(el, it);
    scheduleEdges();
    scheduleMini();
  }

  function rerenderAll() { for (const it of Store.itemsOf(boardId)) renderCard(it); }

  /* ---------- viewport ---------- */
  const saveVp = U.debounce(() => { if (boardId && Store.board(boardId)) Store.update('boards', boardId, { viewport: { ...vp } }, { history: false, touch: false }); }, 400);

  function applyVp() {
    world.style.transform = `translate(${vp.x}px, ${vp.y}px) scale(${vp.z})`;
    const g = 24 * vp.z;
    wrap.style.backgroundSize = `${g}px ${g}px, ${g * 5}px ${g * 5}px`;
    wrap.style.backgroundPosition = `${vp.x}px ${vp.y}px`;
    U.$('#zoomLabel').textContent = Math.round(vp.z * 100) + '%';
    wrap.classList.toggle('far', vp.z < 0.45);
    saveVp();
    scheduleMini();
  }

  function toWorld(cx, cy) {
    const r = wrap.getBoundingClientRect();
    return { x: (cx - r.left - vp.x) / vp.z, y: (cy - r.top - vp.y) / vp.z };
  }
  function viewCenter() {
    const r = wrap.getBoundingClientRect();
    return toWorld(r.left + r.width / 2, r.top + r.height / 2);
  }

  function zoomAt(client, factor) {
    const r = wrap.getBoundingClientRect();
    const cx = client ? client.x - r.left : r.width / 2;
    const cy = client ? client.y - r.top : r.height / 2;
    const nz = Math.min(3, Math.max(0.1, vp.z * factor));
    const wx = (cx - vp.x) / vp.z, wy = (cy - vp.y) / vp.z;
    vp.z = nz; vp.x = cx - wx * nz; vp.y = cy - wy * nz;
    applyVp();
  }
  function setZoom(z) { zoomAt(null, z / vp.z); }

  function bounds(items) {
    if (!items.length) return null;
    let x1 = Infinity, y1 = Infinity, x2 = -Infinity, y2 = -Infinity;
    for (const it of items) {
      const r = rectOf(it);
      x1 = Math.min(x1, r.x); y1 = Math.min(y1, r.y); x2 = Math.max(x2, r.x + r.w); y2 = Math.max(y2, r.y + r.h);
    }
    return { x: x1, y: y1, w: x2 - x1, h: y2 - y1 };
  }

  function fit(quiet) {
    const items = sel.size ? [...sel].map(Store.item).filter(Boolean) : Store.itemsOf(boardId);
    const b = bounds(items);
    const r = wrap.getBoundingClientRect();
    if (!b || !r.width) { vp = { x: r.width / 2 - 150, y: r.height / 2 - 100, z: 1 }; applyVp(); return; }
    const pad = 60;
    const z = Math.min(1.25, Math.max(0.1, Math.min((r.width - pad * 2) / b.w, (r.height - pad * 2) / b.h)));
    vp.z = z;
    vp.x = (r.width - b.w * z) / 2 - b.x * z;
    vp.y = (r.height - b.h * z) / 2 - b.y * z;
    applyVp();
    if (!quiet) world.classList.add('anim'), setTimeout(() => world.classList.remove('anim'), 260);
  }

  function centerOn(id, flash = true) {
    const it = Store.item(id); if (!it) return;
    const r = wrap.getBoundingClientRect();
    const rc = rectOf(it);
    if (vp.z < 0.6) vp.z = 0.9;
    vp.x = r.width / 2 - (rc.x + rc.w / 2) * vp.z;
    vp.y = r.height / 2 - (rc.y + rc.h / 2) * vp.z;
    world.classList.add('anim');
    applyVp();
    setTimeout(() => world.classList.remove('anim'), 300);
    if (flash) { const el = els.get(id); if (el) { el.classList.remove('flash'); void el.offsetWidth; el.classList.add('flash'); } }
  }

  const FIXED_H = new Set(['frame', 'image', 'folder']);   // cards whose height is always set by resizing
  let lastCorner = { id: null, t: 0 };
  // Every other card grows with its content; dragging its corner down gives it a fixed height (it.h),
  // and then it shows its texts in full. Double-click the corner to fit the content again.
  const MIN = { folder: { w: 300, h: 200 } };
  function rectOf(it) {
    const el = els.get(it.id);
    const T = TYPES[it.type];
    const w = it.w || T.w;
    const h = FIXED_H.has(it.type) || it.h ? (it.h || T.h) : (el ? el.offsetHeight : 120);
    return { x: it.x, y: it.y, w, h };
  }

  /* ---------- selection ---------- */
  function setSelection(ids, opts = {}) {
    const prev = new Set(sel);
    sel.clear();
    for (const id of ids) if (Store.item(id)) sel.add(id);
    if (sel.size) selEdge = null;
    for (const id of new Set([...prev, ...sel])) { const el = els.get(id); if (el) el.classList.toggle('sel', sel.has(id)); }
    scheduleEdges();
    if (!opts.silent) App.selectionChanged();
  }
  const selected = () => [...sel];

  /* ---------- filter ---------- */
  function matches(it) {
    const q = U.fold(filter.text.trim());
    if (q && !Rules.searchText(it).includes(q)) return false;
    switch (filter.mode) {
      case 'open': return !Rules.isActionable(it) || !Rules.isDone(it);
      case 'overdue': return Rules.isOverdue(it);
      case 'week': { const n = U.daysUntil(Rules.due(it)); return Rules.isActionable(it) && !Rules.isDone(it) && n !== null && n <= 7; }
      case 'issues': return it.type === 'issue' || it.type === 'risk';
      default:
        if (filter.mode.startsWith('owner:')) return (it.owner || '') === filter.mode.slice(6);
        return true;
    }
  }
  function setFilter(f) {
    filter = { ...filter, ...f };
    for (const [id, el] of els) { const it = Store.item(id); if (it) el.classList.toggle('dim', !matches(it)); }
  }

  /* ---------- edges ---------- */
  let routeSig = '';
  const routeCache = new Map();   // edge id -> route points (or null); worked out again only when something moves
  function scheduleEdges() { if (!edgeRaf) edgeRaf = requestAnimationFrame(() => { edgeRaf = 0; drawEdges(); }); }

  function liveRect(id) {
    const el = els.get(id); if (!el) return null;
    return { x: parseFloat(el.style.left), y: parseFloat(el.style.top), w: el.offsetWidth, h: el.offsetHeight };
  }

  function anchors(a, b) {
    const ac = { x: a.x + a.w / 2, y: a.y + a.h / 2 }, bc = { x: b.x + b.w / 2, y: b.y + b.h / 2 };
    const dx = bc.x - ac.x, dy = bc.y - ac.y;
    if (Math.abs(dx) * 0.8 > Math.abs(dy)) {
      return dx > 0
        ? { p1: { x: a.x + a.w, y: ac.y }, p2: { x: b.x, y: bc.y }, dir: 'h' }
        : { p1: { x: a.x, y: ac.y }, p2: { x: b.x + b.w, y: bc.y }, dir: 'h' };
    }
    return dy > 0
      ? { p1: { x: ac.x, y: a.y + a.h }, p2: { x: bc.x, y: b.y }, dir: 'v' }
      : { p1: { x: ac.x, y: a.y }, p2: { x: bc.x, y: b.y + b.h }, dir: 'v' };
  }

  function curve(p1, p2, dir) {
    const k = Math.max(40, (dir === 'h' ? Math.abs(p2.x - p1.x) : Math.abs(p2.y - p1.y)) * 0.45);
    const c1 = dir === 'h' ? { x: p1.x + Math.sign(p2.x - p1.x || 1) * k, y: p1.y } : { x: p1.x, y: p1.y + Math.sign(p2.y - p1.y || 1) * k };
    const c2 = dir === 'h' ? { x: p2.x - Math.sign(p2.x - p1.x || 1) * k, y: p2.y } : { x: p2.x, y: p2.y - Math.sign(p2.y - p1.y || 1) * k };
    return `M${p1.x},${p1.y} C${c1.x},${c1.y} ${c2.x},${c2.y} ${p2.x},${p2.y}`;
  }

  function drawEdges() {
    if (!boardId) return;
    let h = '<defs><marker id="arr" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" class="arrow"/></marker>' +
      '<marker id="arrS" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" class="arrow sel"/></marker></defs>';
    // Rectangles of every card on the board; zones are not obstacles (lines may cross them).
    const rects = new Map(), solid = [];
    let sig = '';
    for (const it of Store.itemsOf(boardId)) {
      const r = liveRect(it.id); if (!r) continue;
      rects.set(it.id, r);
      if (it.type !== 'frame') solid.push(r);
      sig += it.id + ':' + r.x + ',' + r.y + ',' + r.w + ',' + r.h + ';';
    }
    const edges = Store.edgesOf(boardId).filter((e) => rects.has(e.from) && rects.has(e.to)).sort((x, y) => (x.id < y.id ? -1 : 1));
    sig += '|' + edges.map((e) => e.id + e.from + e.to).join(',');
    const moving = drag && (drag.mode === 'move' || drag.mode === 'resize');
    if (sig !== routeSig) {
      routeSig = sig;
      const rk = (r) => r.x + ',' + r.y + ',' + r.w + ',' + r.h;
      const occ = Route.lanes(), todo = [];
      // While cards are dragged, keep the routes that are still clear and re-route only the others;
      // once the drag ends, all links are routed afresh, one after the other, each keeping off the ones before it.
      for (const e of edges) {
        const a = rects.get(e.from), b = rects.get(e.to), c = routeCache.get(e.id);
        const keep = moving && c && c.pts && c.ka === rk(a) && c.kb === rk(b) && Route.clear(c.pts, solid, a, b);
        if (keep) Route.occupy(occ, c.pts); else todo.push(e);
      }
      // short links first: cards that sit next to each other get the straight, direct lines
      const dist = (e) => { const a = rects.get(e.from), b = rects.get(e.to); return Math.abs(a.x + a.w / 2 - b.x - b.w / 2) + Math.abs(a.y + a.h / 2 - b.y - b.h / 2); };
      todo.sort((x, y) => dist(x) - dist(y));
      for (const e of todo) {
        const a = rects.get(e.from), b = rects.get(e.to);
        let r = null;
        try { r = Route.route(a, b, solid, occ); } catch (err) { r = null; }
        if (r) Route.occupy(occ, r);
        routeCache.set(e.id, { ka: rk(a), kb: rk(b), pts: r });
      }
    }
    for (const e of edges) {
      const a = rects.get(e.from), b = rects.get(e.to);
      const c = routeCache.get(e.id) || { pts: null };
      const pts = c.pts;
      let d, mid;
      if (pts) { d = Route.path(pts); mid = Route.labelAt(pts); }
      else {                                       // no way round (cards overlap or are boxed in): plain curve
        const { p1, p2, dir } = anchors(a, b);
        d = curve(p1, p2, dir); mid = { x: (p1.x + p2.x) / 2, y: (p1.y + p2.y) / 2 };
      }
      const isSel = selEdge === e.id;
      const hot = sel.has(e.from) || sel.has(e.to);
      const fi = Store.item(e.from);
      const fromDone = fi && Rules.isActionable(fi) && Rules.isDone(fi);
      h += `<path class="edge-hit" data-edge="${e.id}" d="${d}"/>`;
      h += `<path class="edge${isSel ? ' sel' : ''}${hot ? ' hot' : ''}${fromDone ? ' done' : ''}" d="${d}" marker-end="url(#${isSel ? 'arrS' : 'arr'})"/>`;
      if (e.label) {
        h += mid.vertical
          ? `<text class="edge-label" x="${mid.x + 6}" y="${mid.y + 4}" text-anchor="start">${U.esc(e.label)}</text>`
          : `<text class="edge-label" x="${mid.x}" y="${mid.y - 6}" text-anchor="middle">${U.esc(e.label)}</text>`;
      }
    }
    svg.innerHTML = h + (tempPath ? `<path class="edge temp" d="${tempPath}"/>` : '');
  }

  /* ---------- minimap ---------- */
  function scheduleMini() { if (!miniRaf) miniRaf = requestAnimationFrame(() => { miniRaf = 0; drawMini(); }); }
  let miniMap = null;
  function drawMini() {
    if (!boardId || mini.offsetParent === null) return;
    const items = Store.itemsOf(boardId);
    const r = wrap.getBoundingClientRect();
    const view = { x: -vp.x / vp.z, y: -vp.y / vp.z, w: r.width / vp.z, h: r.height / vp.z };
    const b = bounds(items) || view;
    const x1 = Math.min(b.x, view.x), y1 = Math.min(b.y, view.y);
    const x2 = Math.max(b.x + b.w, view.x + view.w), y2 = Math.max(b.y + b.h, view.y + view.h);
    const W = mini.width = mini.clientWidth * devicePixelRatio, H = mini.height = mini.clientHeight * devicePixelRatio;
    const s = Math.min(W / (x2 - x1 + 200), H / (y2 - y1 + 200));
    const ox = (W - (x2 - x1) * s) / 2 - x1 * s, oy = (H - (y2 - y1) * s) / 2 - y1 * s;
    miniMap = { s, ox, oy };
    const c = mini.getContext('2d');
    c.clearRect(0, 0, W, H);
    const sorted = [...items].sort((a, b2) => (a.type === 'frame' ? -1 : 0) - (b2.type === 'frame' ? -1 : 0));
    for (const it of sorted) {
      const rc = rectOf(it);
      c.globalAlpha = it.type === 'frame' ? 0.18 : 0.85;
      c.fillStyle = it.type === 'frame' ? (SWATCHES[it.color] || '#94a3b8') : (Rules.isOverdue(it) ? '#ef4444' : TYPES[it.type].color);
      c.fillRect(rc.x * s + ox, rc.y * s + oy, Math.max(2, rc.w * s), Math.max(2, rc.h * s));
    }
    c.globalAlpha = 1;
    c.strokeStyle = getComputedStyle(document.body).getPropertyValue('--accent').trim() || '#2b5d8c';
    c.lineWidth = 2 * devicePixelRatio;
    c.strokeRect(view.x * s + ox, view.y * s + oy, view.w * s, view.h * s);
  }
  function miniNav(e) {
    if (!miniMap) return;
    const r = mini.getBoundingClientRect();
    const px = (e.clientX - r.left) * devicePixelRatio, py = (e.clientY - r.top) * devicePixelRatio;
    const wx = (px - miniMap.ox) / miniMap.s, wy = (py - miniMap.oy) / miniMap.s;
    const wr = wrap.getBoundingClientRect();
    vp.x = wr.width / 2 - wx * vp.z; vp.y = wr.height / 2 - wy * vp.z;
    applyVp();
  }

  /* ---------- pointer interaction ---------- */
  function onDown(e) {
    if (e.target.closest('#minimap, #zoomCtl, .canvas-hint')) return;
    App.hideMenus();
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.size === 2) { startPinch(); return; }
    if (e.button === 2) return;
    // Right after a press the canvas can still hold the pointer: use what is really under it
    const t = e.target === wrap ? document.elementFromPoint(e.clientX, e.clientY) || e.target : e.target;
    const cardEl = t.closest('.card');
    const id = cardEl && cardEl.dataset.id;

    if (e.button === 1 || (e.button === 0 && App.spaceDown)) { startPan(e); return; }

    if (t.closest('.conn') && id) {
      drag = { mode: 'connect', from: id, sx: e.clientX, sy: e.clientY };
      wrap.setPointerCapture(e.pointerId);
      e.preventDefault();
      return;
    }
    if (t.closest('.rsz') && id) {
      const it = Store.item(id);
      // Second press on the corner within a moment (double-click): the card fits its content again
      const now = Date.now();
      if (lastCorner.id === id && now - lastCorner.t < 450) {
        lastCorner = { id: null, t: 0 };
        if (it.h && !FIXED_H.has(it.type)) Store.update('items', id, { h: null }, { label: 'Resize' });
        e.preventDefault();
        return;
      }
      lastCorner = { id, t: now };
      const rc = rectOf(it);
      drag = { mode: 'resize', id, sx: e.clientX, sy: e.clientY, w: rc.w, h: rc.h };
      setSelection([id]);
      wrap.setPointerCapture(e.pointerId);
      e.preventDefault();
      return;
    }
    if (t.closest('.edge-hit')) {
      selEdge = t.closest('.edge-hit').dataset.edge;
      setSelection([]);
      selEdge = t.closest('.edge-hit').dataset.edge;
      scheduleEdges();
      return;
    }
    if (t.closest('[data-act]') && id) {
      if (!sel.has(id)) setSelection([id]);
      return;
    }
    if (id) {
      if (t.closest('a')) return;
      if (e.shiftKey || e.ctrlKey || e.metaKey) {
        const s = new Set(sel);
        s.has(id) ? s.delete(id) : s.add(id);
        setSelection([...s]);
      } else if (!sel.has(id)) setSelection([id]);
      const orig = new Map();
      const add = (iid) => { const it = Store.item(iid); if (it && !orig.has(iid)) orig.set(iid, { x: it.x, y: it.y }); };
      for (const sid of sel) add(sid);
      // Moving a zone carries the cards that sit inside it
      for (const sid of sel) {
        const f = Store.item(sid);
        if (f && f.type === 'frame') {
          const fr = rectOf(f);
          for (const it of Store.itemsOf(boardId)) {
            if (it.id === f.id) continue;
            const rc = rectOf(it);
            if (rc.x >= fr.x && rc.y >= fr.y && rc.x + rc.w <= fr.x + fr.w && rc.y + rc.h <= fr.y + fr.h) add(it.id);
          }
        }
      }
      drag = { mode: 'move', id, sx: e.clientX, sy: e.clientY, orig, moved: false, additive: e.shiftKey || e.ctrlKey || e.metaKey };
      wrap.setPointerCapture(e.pointerId);
      return;
    }
    // Background
    if (e.shiftKey || App.tool === 'select') {
      const p = toWorld(e.clientX, e.clientY);
      drag = { mode: 'marquee', sx: e.clientX, sy: e.clientY, wx: p.x, wy: p.y, base: e.shiftKey ? new Set(sel) : new Set() };
      wrap.setPointerCapture(e.pointerId);
      return;
    }
    startPan(e);
  }

  function startPan(e) {
    drag = { mode: 'pan', sx: e.clientX, sy: e.clientY, vx: vp.x, vy: vp.y, moved: false };
    wrap.classList.add('panning');
    wrap.setPointerCapture(e.pointerId);
  }

  function startPinch() {
    drag = null;
    const [a, b] = [...pointers.values()];
    pinch = { d: Math.hypot(a.x - b.x, a.y - b.y), mx: (a.x + b.x) / 2, my: (a.y + b.y) / 2, vp: { ...vp } };
  }

  const snap = (v) => (Store.meta.snap ? Math.round(v / GRID) * GRID : Math.round(v));

  function onMove(e) {
    if (pointers.has(e.pointerId)) pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pinch && pointers.size === 2) {
      const [a, b] = [...pointers.values()];
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
      const r = wrap.getBoundingClientRect();
      const z = Math.min(3, Math.max(0.1, pinch.vp.z * d / pinch.d));
      const wx = (pinch.mx - r.left - pinch.vp.x) / pinch.vp.z, wy = (pinch.my - r.top - pinch.vp.y) / pinch.vp.z;
      vp.z = z; vp.x = mx - r.left - wx * z; vp.y = my - r.top - wy * z;
      applyVp();
      return;
    }
    if (!drag) return;
    const dx = e.clientX - drag.sx, dy = e.clientY - drag.sy;
    switch (drag.mode) {
      case 'pan':
        if (Math.abs(dx) + Math.abs(dy) > 3) drag.moved = true;
        vp.x = drag.vx + dx; vp.y = drag.vy + dy; applyVp();
        break;
      case 'move': {
        if (!drag.moved && Math.abs(dx) + Math.abs(dy) < 4) return;
        if (!drag.moved) { drag.moved = true; wrap.classList.add('dragging'); for (const id of drag.orig.keys()) els.get(id)?.classList.add('lifting'); }
        for (const [id, o] of drag.orig) {
          const el = els.get(id); if (!el) continue;
          el.style.left = snap(o.x + dx / vp.z) + 'px';
          el.style.top = snap(o.y + dy / vp.z) + 'px';
        }
        scheduleEdges();
        autoPan(e);
        break;
      }
      case 'resize': {
        const it = Store.item(drag.id); const el = els.get(drag.id);
        const mn = MIN[it.type] || { w: 160, h: 80 };
        el.style.width = Math.max(mn.w, snap(drag.w + dx / vp.z)) + 'px';
        if (FIXED_H.has(it.type) || it.h || Math.abs(dy) > 8) { drag.tall = true; el.style.height = Math.max(mn.h, snap(drag.h + dy / vp.z)) + 'px'; }
        scheduleEdges();
        break;
      }
      case 'marquee': {
        const r = wrap.getBoundingClientRect();
        const x = Math.min(e.clientX, drag.sx) - r.left, y = Math.min(e.clientY, drag.sy) - r.top;
        Object.assign(marquee.style, { display: 'block', left: x + 'px', top: y + 'px', width: Math.abs(dx) + 'px', height: Math.abs(dy) + 'px' });
        const p = toWorld(e.clientX, e.clientY);
        const mx1 = Math.min(p.x, drag.wx), my1 = Math.min(p.y, drag.wy), mx2 = Math.max(p.x, drag.wx), my2 = Math.max(p.y, drag.wy);
        const ids = new Set(drag.base);
        for (const it of Store.itemsOf(boardId)) {
          const rc = rectOf(it);
          const inside = it.type === 'frame'
            ? rc.x >= mx1 && rc.y >= my1 && rc.x + rc.w <= mx2 && rc.y + rc.h <= my2
            : rc.x < mx2 && rc.x + rc.w > mx1 && rc.y < my2 && rc.y + rc.h > my1;
          if (inside) ids.add(it.id);
        }
        setSelection([...ids], { silent: true });
        break;
      }
      case 'connect': {
        const a = liveRect(drag.from);
        const p = toWorld(e.clientX, e.clientY);
        const { p1, dir } = anchors(a, { x: p.x - 1, y: p.y - 1, w: 2, h: 2 });
        tempPath = curve(p1, p, dir);
        U.$$('.card.link-target').forEach((x) => x.classList.remove('link-target'));
        const over = document.elementFromPoint(e.clientX, e.clientY);
        const c = over && over.closest('.card');
        if (c && c.dataset.id !== drag.from) c.classList.add('link-target');
        scheduleEdges();
        break;
      }
    }
  }

  let autoPanT = 0;
  function autoPan(e) {
    const r = wrap.getBoundingClientRect();
    const m = 30;
    let ax = 0, ay = 0;
    if (e.clientX < r.left + m) ax = 12; else if (e.clientX > r.right - m) ax = -12;
    if (e.clientY < r.top + m) ay = 12; else if (e.clientY > r.bottom - m) ay = -12;
    if ((ax || ay) && Date.now() - autoPanT > 16) {
      autoPanT = Date.now();
      vp.x += ax; vp.y += ay; drag.sx += ax; drag.sy += ay; applyVp();
    }
  }

  function onUp(e) {
    pointers.delete(e.pointerId);
    if (pinch) { if (pointers.size < 2) pinch = null; return; }
    if (!drag) return;
    const d = drag; drag = null;
    if (d && (d.mode === 'move' || d.mode === 'resize')) { routeSig = ''; routeCache.clear(); scheduleEdges(); }
    wrap.classList.remove('panning', 'dragging');
    switch (d.mode) {
      case 'pan':
        if (!d.moved) { setSelection([]); if (selEdge) { selEdge = null; scheduleEdges(); } }
        break;
      case 'move':
        U.$$('.card.lifting').forEach((x) => x.classList.remove('lifting'));
        if (d.moved) {
          let z = Store.maxZ(boardId);
          Store.batch(() => {
            for (const [id] of d.orig) {
              const el = els.get(id); const it = Store.item(id); if (!el || !it) continue;
              const patch = { x: parseFloat(el.style.left), y: parseFloat(el.style.top) };
              if (it.type !== 'frame' && sel.has(id) && (it.z || 0) < z) patch.z = ++z;
              Store.update('items', id, patch);
            }
          }, 'Move');
        } else if (!d.additive && sel.size > 1) setSelection([d.id]);
        break;
      case 'resize': {
        const el = els.get(d.id); const it = Store.item(d.id);
        const patch = { w: parseFloat(el.style.width) };
        if (FIXED_H.has(it.type) || d.tall) patch.h = parseFloat(el.style.height);
        if (patch.w !== (it.w || TYPES[it.type].w) || (patch.h != null && patch.h !== it.h)) Store.update('items', d.id, patch, { label: 'Resize' });
        break;
      }
      case 'marquee':
        marquee.style.display = 'none';
        App.selectionChanged();
        break;
      case 'connect': {
        tempPath = null;
        U.$$('.card.link-target').forEach((x) => x.classList.remove('link-target'));
        const over = document.elementFromPoint(e.clientX, e.clientY);
        const c = over && over.closest('.card');
        if (c && c.dataset.id !== d.from) link(d.from, c.dataset.id);
        else if (!c && Math.hypot(e.clientX - d.sx, e.clientY - d.sy) > 30) {
          const p = toWorld(e.clientX, e.clientY);
          App.typeMenu(e.clientX, e.clientY, (type) => {
            const it = addItem(type, { x: p.x, y: p.y - 30 }, {}, { noFocus: false });
            link(d.from, it.id);
          }, 'Create linked card');
        }
        scheduleEdges();
        break;
      }
    }
  }

  function link(from, to) {
    if (from === to) return;
    const exists = Store.edgesOf(boardId).some((e) => (e.from === from && e.to === to) || (e.from === to && e.to === from));
    if (exists) return toast(L('Those cards are already linked'));
    Store.create('edges', { id: U.uid(), boardId, from, to }, { label: 'Link' });
  }

  function onWheel(e) {
    if (e.target.closest('#minimap')) return;
    const scrollable = e.target.closest('.c-scroll, .c-note, .c-check, .c-log, .fx-list');
    if (scrollable && scrollable.scrollHeight > scrollable.clientHeight && !e.ctrlKey) return;
    e.preventDefault();
    const mouseWheel = e.deltaMode === 1 || (e.deltaX === 0 && Math.abs(e.deltaY) >= 50 && Number.isInteger(e.deltaY));
    if (e.ctrlKey || e.metaKey || (mouseWheel && !e.shiftKey)) {
      const f = Math.exp(-e.deltaY * (e.deltaMode === 1 ? 0.05 : e.ctrlKey ? 0.01 : 0.0015));
      zoomAt({ x: e.clientX, y: e.clientY }, f);
    } else {
      vp.x -= e.shiftKey && !e.deltaX ? e.deltaY : e.deltaX;
      vp.y -= e.shiftKey && !e.deltaX ? 0 : e.deltaY;
      applyVp();
    }
  }

  function onDbl(e) {
    // After a press on a card the canvas holds the pointer (for dragging), so the browser reports the
    // double-click on the canvas itself: look at what is really under the pointer
    const under = e.target === wrap ? document.elementFromPoint(e.clientX, e.clientY) || e.target : e.target;
    if (under !== e.target && under.closest('.fx')) return;
    const c = under.closest('.card');
    if (c && under.closest('.rsz')) return;
    if (c) {
      const it = Store.item(c.dataset.id);
      if (it.type === 'image' && it.fileId) return App.lightbox(it.fileId, it.title);
      if (it.type === 'file' && it.fileId) return Explorer.openFile(it.fileId);
      if (it.type === 'folder' && under.closest('.fx')) return;
      setSelection([it.id]);
      Inspector.focusMain();
      return;
    }
    if (under.closest('#minimap, #zoomCtl')) return;
    const p = toWorld(e.clientX, e.clientY);
    addItem('note', { x: p.x - 120, y: p.y - 40 });
  }

  function onClick(e) {
    const a = e.target.closest('[data-act]');
    if (!a) return;
    const c = a.closest('.card'); if (!c) return;
    const it = Store.item(c.dataset.id); if (!it) return;
    e.stopPropagation();
    switch (a.dataset.act) {
      case 'cycle': {
        const list = STATUS[it.type]; if (!list) return;
        const next = list[(list.indexOf(it.status) + 1) % list.length];
        Store.update('items', it.id, { status: next }, { label: 'Status' });
        break;
      }
      case 'check': {
        const i = Number(a.dataset.i);
        const cl = (it.checklist || []).map((x, j) => (j === i ? { ...x, done: !x.done } : x));
        Store.update('items', it.id, { checklist: cl }, { label: 'Check' });
        break;
      }
      case 'done': Store.update('items', it.id, Rules.donePatch(it, !Rules.isDone(it))); break;
      case 'openfile': Explorer.openFile(a.dataset.fid || it.fileId); break;
      case 'zip': App.downloadFolder(it.id); break;
      case 'addfiles': App.addToFolderMenu(it.id, e.clientX, e.clientY); break;
      case 'lightbox': if (it.fileId) App.lightbox(it.fileId, it.title); else App.pickFileFor(it.id); break;
      case 'pickfile': App.pickFileFor(it.id); break;
    }
  }

  function onContext(e) {
    e.preventDefault();
    const c = e.target.closest('.card');
    const edgeHit = e.target.closest('.edge-hit');
    if (edgeHit) {
      const id = edgeHit.dataset.edge;
      selEdge = id; scheduleEdges();
      return App.menu(e.clientX, e.clientY, [
        { label: L('Label link…'), fn: () => { const ed = Store.data.edges.get(id); const l = prompt(L('Link label (e.g. "blocks", "feeds", "depends on")'), ed.label || ''); if (l !== null) Store.update('edges', id, { label: l.trim() }); } },
        { label: L('Reverse direction'), fn: () => { const ed = Store.data.edges.get(id); Store.update('edges', id, { from: ed.to, to: ed.from }); } },
        { label: L('Delete link'), danger: true, fn: () => Store.remove('edges', id) },
      ]);
    }
    if (c) {
      const id = c.dataset.id;
      if (!sel.has(id)) setSelection([id]);
      const it = Store.item(id);
      const items = [];
      if (Rules.isActionable(it)) items.push({ label: L(Rules.isDone(it) ? 'Reopen' : 'Mark done'), fn: () => Store.batch(() => selected().forEach((sid) => { const x = Store.item(sid); if (Rules.isActionable(x)) Store.update('items', sid, Rules.donePatch(x, !Rules.isDone(it))); })) });
      items.push(
        { label: L('Edit'), fn: () => Inspector.focusMain() },
        { label: L('Duplicate'), key: 'Ctrl+D', fn: duplicateSelected },
        { label: L('Bring to front'), fn: () => toFront(selected()) },
        { label: L('Send to back'), fn: () => { const mn = Math.min(0, ...Store.itemsOf(boardId).map((i) => i.z || 0)); Store.batch(() => selected().forEach((sid, k) => Store.update('items', sid, { z: mn - 1 - k }))); } },
      );
      if (TYPES[it.type].fields.includes('attachments')) items.push({ label: L('Attach file…'), fn: () => App.attachTo(id) });
      if (it.type === 'folder') {
        items.push({ label: L('Export all as ZIP…'), fn: () => Explorer.exportZip(id, ['']) }, { label: L('Add files…'), fn: () => Explorer.pick(id, 'files') }, { label: L('Add folder…'), fn: () => Explorer.pick(id, 'folder') });
        if (it.dir) items.push({ label: L('Open in Windows Explorer'), fn: () => Opener.open(it.dir, 'open') });
      }
      if (it.type === 'file' && it.fileId) {
        const name = c.querySelector('.file-name b'); const nm = name ? name.textContent : '';
        items.push({ label: Opener.editLabel(nm), fn: () => Explorer.openFile(it.fileId, 'edit') });
      }
      if ((it.type === 'file' || it.type === 'image') && it.fileId && Disk.isOn()) items.push({ label: L('Show in Windows Explorer'), fn: () => Explorer.revealFile(it.fileId) });
      if (!['frame', 'note', 'folder'].includes(it.type)) items.push({ label: L('Convert to…'), sub: true, fn: () => App.typeMenu(e.clientX, e.clientY, (t) => convert(id, t), L('Convert to')) });
      items.push({ sep: true }, { label: sel.size > 1 ? L('Delete {n} cards', { n: sel.size }) : L('Delete'), key: 'Del', danger: true, fn: deleteSelected });
      return App.menu(e.clientX, e.clientY, items);
    }
    const p = toWorld(e.clientX, e.clientY);
    App.typeMenu(e.clientX, e.clientY, (type) => addItem(type, { x: p.x, y: p.y }), L('Add here'), [
      { sep: true },
      { label: L('Upload files here…'), fn: () => App.pickFiles(p) },
      ...(clipboard ? [{ label: L('Paste {n} card(s)', { n: clipboard.items.length }), fn: () => paste(p) }] : []),
      { label: L('Fit to screen'), key: 'F', fn: () => fit() },
    ]);
  }

  /* ---------- commands ---------- */
  function addItem(type, at, props = {}, opts = {}) {
    if (!boardId) return null;
    const T = TYPES[type];
    let pos = at;
    if (!pos) pos = freeSpot(T.w, type === 'frame' ? T.h : 140);
    const it = newItem(boardId, type, { x: snap(pos.x), y: snap(pos.y), z: type === 'frame' ? 0 : Store.maxZ(boardId) + 1, ...props });
    Store.create('items', it, { label: L('Add {type}', { type: T.label }) });
    setSelection([it.id]);
    if (!opts.noFocus) Inspector.focusMain();
    return it;
  }

  /* Nearest empty spot to the middle of the screen, so new cards don't pile up. */
  function freeSpot(w, h) {
    const c = viewCenter();
    const others = Store.itemsOf(boardId).filter((i) => i.type !== 'frame').map(rectOf);
    const free = (x, y) => others.every((r) => x + w + 16 < r.x || x > r.x + r.w + 16 || y + h + 16 < r.y || y > r.y + r.h + 16);
    const x0 = c.x - w / 2, y0 = c.y - h / 2;
    for (let ring = 0; ring < 14; ring++) {
      const step = 60;
      for (let i = -ring; i <= ring; i++) {
        for (const [dx, dy] of [[i, -ring], [i, ring], [-ring, i], [ring, i]]) {
          const x = x0 + dx * step * 1.6, y = y0 + dy * step;
          if (free(x, y)) return { x, y };
        }
      }
    }
    return { x: x0 + 24, y: y0 + 24 };
  }

  function convert(id, type) {
    const it = Store.item(id);
    const T = TYPES[type];
    const base = T.defaults();
    const keep = {};
    for (const k of Object.keys(base)) if (it[k] !== undefined && k !== 'status') keep[k] = it[k];
    Store.update('items', id, { ...base, ...keep, type, w: it.w || T.w }, { label: 'Convert' });
  }

  function deleteSelected() {
    if (selEdge) { Store.remove('edges', selEdge); selEdge = null; return; }
    const ids = selected(); if (!ids.length) return;
    Store.batch(() => ids.forEach((id) => Store.remove('items', id)), 'Delete');
    setSelection([]);
    toast(L(ids.length > 1 ? 'Deleted {n} cards' : 'Deleted 1 card', { n: ids.length }), { actions: [{ label: L('Undo'), fn: () => App.undo() }] });
  }

  function toFront(ids) {
    let z = Store.maxZ(boardId);
    Store.batch(() => ids.forEach((id) => { const it = Store.item(id); if (it && it.type !== 'frame') Store.update('items', id, { z: ++z }); }));
  }

  function copy() {
    const ids = selected(); if (!ids.length) return false;
    const items = ids.map((id) => U.clone(Store.item(id)));
    const edges = Store.edgesOf(boardId).filter((e) => ids.includes(e.from) && ids.includes(e.to)).map(U.clone);
    clipboard = { items, edges, token: 'pfr-cards:' + U.uid() };
    return clipboard.token;
  }
  const clipToken = () => clipboard && clipboard.token;

  function paste(at, offset = 32) {
    if (!clipboard) return;
    const b = bounds(clipboard.items.map((i) => ({ ...i, h: i.h || 100 })));
    const dx = at ? at.x - b.x : offset, dy = at ? at.y - b.y : offset;
    const map = {};
    const ids = [];
    let z = Store.maxZ(boardId);
    Store.batch(() => {
      for (const src of clipboard.items) {
        const it = { ...U.clone(src), id: U.uid(), boardId, x: snap(src.x + dx), y: snap(src.y + dy), z: src.type === 'frame' ? 0 : ++z, created: Date.now(), updated: Date.now() };
        map[src.id] = it.id; ids.push(it.id);
        Store.create('items', it);
      }
      for (const e of clipboard.edges) Store.create('edges', { id: U.uid(), boardId, from: map[e.from], to: map[e.to], label: e.label });
    }, 'Paste');
    if (!at) clipboard.items = clipboard.items.map((i) => ({ ...i, x: i.x + offset, y: i.y + offset }));
    setSelection(ids);
  }

  function duplicateSelected() {
    const saved = clipboard;
    if (!copy()) return;
    paste(null);
    clipboard = saved;
  }

  function nudge(dx, dy) {
    const ids = selected(); if (!ids.length) return;
    Store.batch(() => ids.forEach((id) => { const it = Store.item(id); Store.update('items', id, { x: it.x + dx, y: it.y + dy }, { key: 'nudge' }); }), 'Nudge');
  }

  function selectAll() { setSelection(Store.itemsOf(boardId).map((i) => i.id)); }

  function align(mode) {
    const items = selected().map(Store.item).filter(Boolean);
    if (items.length < 2) return;
    const rs = items.map((i) => ({ it: i, r: rectOf(i) }));
    Store.batch(() => {
      if (mode === 'left') { const x = Math.min(...rs.map((o) => o.r.x)); rs.forEach((o) => Store.update('items', o.it.id, { x })); }
      if (mode === 'top') { const y = Math.min(...rs.map((o) => o.r.y)); rs.forEach((o) => Store.update('items', o.it.id, { y })); }
      if (mode === 'row') { rs.sort((a, b) => a.r.x - b.r.x); let x = rs[0].r.x; const y = Math.min(...rs.map((o) => o.r.y)); rs.forEach((o) => { Store.update('items', o.it.id, { x, y }); x += o.r.w + 24; }); }
      if (mode === 'col') { rs.sort((a, b) => a.r.y - b.r.y); let y = rs[0].r.y; const x = Math.min(...rs.map((o) => o.r.x)); rs.forEach((o) => { Store.update('items', o.it.id, { x, y }); y += o.r.h + 24; }); }
      if (mode === 'grid') {
        const cols = Math.ceil(Math.sqrt(rs.length));
        const x0 = Math.min(...rs.map((o) => o.r.x)), y0 = Math.min(...rs.map((o) => o.r.y));
        const cw = Math.max(...rs.map((o) => o.r.w)) + 24;
        rs.sort((a, b) => a.r.y - b.r.y || a.r.x - b.r.x);
        let rowH = 0, y = y0;
        rs.forEach((o, i) => {
          if (i && i % cols === 0) { y += rowH + 24; rowH = 0; }
          Store.update('items', o.it.id, { x: x0 + (i % cols) * cw, y });
          rowH = Math.max(rowH, o.r.h);
        });
      }
    }, 'Arrange');
  }

  return {
    init, load, renderCard, rerenderAll, setSelection, selected, setFilter, fit, centerOn, addItem, deleteSelected,
    duplicateSelected, copy, paste, clipToken, nudge, selectAll, viewCenter, toWorld, zoomAt, setZoom, align, link, toFront, rectOf,
    get boardId() { return boardId; },
    get selEdge() { return selEdge; },
    redrawMini: scheduleMini, redrawEdges: scheduleEdges,
  };
})();
