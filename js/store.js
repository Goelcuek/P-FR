/* In-memory state mirrored to IndexedDB on every change, with undo/redo. */
'use strict';

const Store = (() => {
  const data = { boards: new Map(), items: new Map(), edges: new Map() };
  let meta = { id: 'ui', theme: 'light', lastBoard: null, view: 'canvas', snap: true, minimap: true, actions: {} };
  const listeners = [];
  const undoStack = [], redoStack = [];
  let pending = null;

  async function load() {
    for (const k of Object.keys(data)) {
      const rows = await DB.all(k);
      for (const r of rows) data[k].set(r.id, r);
    }
    const m = await DB.get('meta', 'ui');
    if (m) meta = { ...meta, ...m };
    // Drop orphaned links (card deleted in another tab, etc.)
    for (const e of data.edges.values()) if (!data.items.has(e.from) || !data.items.has(e.to)) { data.edges.delete(e.id); DB.del('edges', e.id); }
  }

  const on = (fn) => listeners.push(fn);
  const emit = (kind, rec, origin) => { for (const f of listeners) { try { f(kind, rec, origin); } catch (e) { console.error(e); } } };

  function write(kind, id, rec, origin) {
    // Changes made here are recorded for colleagues working on the same data folder (js/sync.js)
    if (origin !== 'remote') rec = Sync.stamp(kind, data[kind].get(id) || null, rec);
    if (rec) { data[kind].set(id, rec); DB.put(kind, rec); }
    else { data[kind].delete(id); DB.del(kind, id); }
    emit(kind, rec || { id, _deleted: true }, origin);
  }

  function record(entry, key, label) {
    if (pending) { pending.push(entry); return; }
    push([entry], key, label);
  }
  function push(entries, key, label) {
    const now = Date.now();
    const last = undoStack[undoStack.length - 1];
    if (key && last && last.key === key && now - last.t < 1500 && entries.length === 1 && last.entries.length === 1) {
      last.entries[0].after = entries[0].after; last.t = now;
    } else {
      undoStack.push({ entries, key, label, t: now });
      if (undoStack.length > 300) undoStack.shift();
    }
    redoStack.length = 0;
  }

  const touchBoard = (() => {
    const timers = new Map();
    return (bid) => {
      const b = data.boards.get(bid); if (!b) return;
      b.updated = Date.now();
      clearTimeout(timers.get(bid));
      timers.set(bid, setTimeout(() => { const bb = data.boards.get(bid); if (bb) DB.put('boards', bb); }, 800));
    };
  })();

  // Cards get a document number per type and project, like NCR-003, that never changes.
  function nextNo(boardId, type, selfId) {
    let mx = 0;
    for (const x of data.items.values()) if (x.boardId === boardId && x.type === type && x.id !== selfId && x.no > mx) mx = x.no;
    return mx + 1;
  }
  function numberTaken(rec) {
    for (const x of data.items.values()) if (x.id !== rec.id && x.boardId === rec.boardId && x.type === rec.type && x.no === rec.no) return true;
    return false;
  }
  // Give numbers to the cards of a project that have none yet (made before numbering existed), oldest first.
  function numberBoard(boardId) {
    const todo = [...data.items.values()].filter((x) => x.boardId === boardId && !x.no && TYPES[x.type] && TYPES[x.type].code)
      .sort((a, b) => (a.created || 0) - (b.created || 0));
    for (const x of todo) update('items', x.id, { no: nextNo(boardId, x.type, x.id) }, { history: false, touch: false });
  }

  function create(kind, rec, o = {}) {
    const now = Date.now();
    rec = { created: now, updated: now, ...rec };
    if (kind === 'items' && o.origin !== 'remote' && TYPES[rec.type] && TYPES[rec.type].code && (!rec.no || numberTaken(rec))) rec.no = nextNo(rec.boardId, rec.type, rec.id);
    write(kind, rec.id, rec, o.origin);
    if (o.history !== false) record({ kind, id: rec.id, before: null, after: U.clone(rec) }, null, o.label);
    if (kind !== 'boards') touchBoard(rec.boardId);
    return rec;
  }

  function update(kind, id, patch, o = {}) {
    const cur = data[kind].get(id);
    if (!cur) return null;
    const next = { ...cur, ...patch };
    if (kind === 'items' && patch.type && patch.type !== cur.type && !('no' in patch)) next.no = nextNo(next.boardId, next.type, id);
    if (o.touch !== false) next.updated = Date.now();
    if (kind === 'items') {
      const was = Rules.isDone(cur), now = Rules.isDone(next);
      if (now && !was) next.doneAt = Date.now();
      if (!now && was) next.doneAt = null;
    }
    write(kind, id, next, o.origin);
    if (o.history !== false) record({ kind, id, before: U.clone(cur), after: U.clone(next) }, o.key, o.label);
    if (kind !== 'boards' && o.touch !== false) touchBoard(next.boardId);
    return next;
  }

  function remove(kind, id, o = {}) {
    const cur = data[kind].get(id);
    if (!cur) return;
    batch(() => {
      if (kind === 'items') {
        for (const e of [...data.edges.values()]) if (e.from === id || e.to === id) remove('edges', e.id);
      }
      if (kind === 'boards') {
        for (const it of [...data.items.values()]) if (it.boardId === id) remove('items', it.id);
      }
      write(kind, id, null, o.origin);
      record({ kind, id, before: U.clone(cur), after: null });
      if (kind !== 'boards') touchBoard(cur.boardId);
    });
  }

  function batch(fn, label) {
    const outer = !pending;
    if (outer) pending = [];
    try { return fn(); }
    finally {
      if (outer) { const p = pending; pending = null; if (p.length) push(p, null, label); }
    }
  }

  function apply(entries, dir) {
    const list = dir === 'undo' ? [...entries].reverse() : entries;
    for (const e of list) {
      const rec = dir === 'undo' ? e.before : e.after;
      write(e.kind, e.id, rec ? U.clone(rec) : null, 'history');
    }
  }
  /* A change made on another computer (js/sync.js): no undo entry, not recorded again */
  function applyRemote(kind, id, rec) {
    write(kind, id, rec, 'remote');
    if (rec && kind !== 'boards') touchBoard(rec.boardId);
  }

  function undo() { const h = undoStack.pop(); if (!h) return null; apply(h.entries, 'undo'); redoStack.push(h); return h; }
  function redo() { const h = redoStack.pop(); if (!h) return null; apply(h.entries, 'redo'); undoStack.push(h); return h; }

  const saveMeta = U.debounce(() => DB.put('meta', meta), 300);
  function setMeta(patch) { meta = { ...meta, ...patch }; saveMeta(); }

  const itemsOf = (bid) => [...data.items.values()].filter((i) => i.boardId === bid);
  const edgesOf = (bid) => [...data.edges.values()].filter((e) => e.boardId === bid);
  const allItems = () => [...data.items.values()];
  const owners = () => [...new Set(allItems().map((i) => (i.owner || '').trim()).filter(Boolean))].sort((a, b) => a.localeCompare(b));
  const maxZ = (bid) => itemsOf(bid).reduce((m, i) => Math.max(m, i.z || 0), 0);

  return {
    data, load, on, create, update, remove, batch, undo, redo, applyRemote, numberBoard, itemsOf, edgesOf, allItems, owners, maxZ, setMeta,
    get meta() { return meta; },
    get canUndo() { return undoStack.length > 0; },
    get canRedo() { return redoStack.length > 0; },
    item: (id) => data.items.get(id),
    board: (id) => data.boards.get(id),
  };
})();

/* Create a card with all defaults filled in. */
function newItem(boardId, type, props = {}) {
  const T = TYPES[type];
  return {
    id: U.uid(), boardId, type, title: '', tags: [], attachments: [],
    x: 0, y: 0, w: T.w, ...(T.h ? { h: T.h } : {}),
    z: 0, ...T.defaults(), ...props,
  };
}
