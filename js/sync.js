/* Working together on one data folder (for example on a network drive).

   Every computer writes its own changes to its own log file in the data folder:
     P-FR shared/changes/<computer>.<n>.jsonl    one line per change, only ever added to
     P-FR shared/presence/<computer>.json        who is working right now, and in which project
   Every few seconds each computer reads what the others added and applies it. As nobody writes into
   anybody else's file, nothing is overwritten. When two people change the same card at the same time,
   each field keeps the most recent value (title from one, due date from the other, ...).
   "P-FR data.json" is a full copy made now and then, so a computer joining later starts fast.

   A change line: { k: 'items', id, t, by, set: { field: value } } (full: true when it creates the record)
                  { k: 'items', id, t, by, del: 1 }
   t is a clock that only goes up: the newest value of a field wins. */
'use strict';

const Sync = (() => {
  const DIR = 'P-FR shared';
  const CHANGES = DIR + '/changes';
  const PRESENCE = DIR + '/presence';
  const SEG_MAX = 512 * 1024;            // start a new log file after this size
  const KINDS = ['boards', 'items', 'edges', 'files'];
  const SKIP = new Set(['_ft']);         // never sent as a field

  // st is kept in IndexedDB ('meta', id 'sync'), so a restart continues where it stopped
  let st = { id: 'sync', folderId: null, cursors: {}, deleted: {}, clock: 0, seg: 0, segSize: 0, outbox: [] };
  let loaded = false, flushing = null, flushTimer = null, pollTimer = null, polling = false;
  let lastPoll = 0, lastPresence = 0, lastSnap = Date.now(), opsSinceSnap = 0;
  let others = [];                       // [{ name, board, boardTitle, t }]
  const presenceListeners = [];

  const device = () => Disk.deviceId();
  const ownPrefix = () => device() + '.';
  const segName = () => `${device()}.${st.seg}.jsonl`;
  const persist = U.debounce(() => DB.put('meta', st), 400);

  async function load() {
    const s = await DB.get('meta', 'sync');
    if (s) st = { ...st, ...s };
    loaded = true;
  }

  /* Changes are recorded once this computer works with a data folder */
  const active = () => loaded && !!st.folderId;

  function now() {
    st.clock = Math.max(Date.now(), (st.clock || 0) + 1);
    return st.clock;
  }

  /* ---------- names ---------- */
  function me() {
    return localStorage.getItem('pfr-user-name') || localStorage.getItem('pfr-user-default') || L('PC {id}', { id: device().slice(0, 4) });
  }
  function setName(n) {
    n = String(n || '').trim();
    if (n) localStorage.setItem('pfr-user-name', n); else localStorage.removeItem('pfr-user-name');
    writePresence(true);
  }

  /* ---------- local changes -> the outbox ---------- */
  const same = (a, b) => (a === b) || JSON.stringify(a) === JSON.stringify(b);

  /* Called by Store for every change made on this computer. Returns the record with field times. */
  function stamp(kind, before, after) {
    if (!active()) return after;
    const t = now();
    if (!after) {
      const id = before && before.id;
      if (!id) return after;
      st.deleted[kind + ':' + id] = t;
      queue({ k: kind, id, t, by: device(), del: 1 });
      return after;
    }
    const ft = { ...((before && before._ft) || {}) };
    const set = {};
    const keys = new Set([...Object.keys(after), ...Object.keys(before || {})]);
    for (const f of keys) {
      if (SKIP.has(f) || f === 'id') continue;
      if (before && same(before[f], after[f])) continue;
      set[f] = after[f] === undefined ? null : after[f];
      ft[f] = t;
    }
    if (!Object.keys(set).length) return { ...after, _ft: ft };
    if (kind === 'items' || kind === 'boards') { set.updatedBy = me(); ft.updatedBy = t; }
    queue({ k: kind, id: after.id, t, by: device(), set, ...(before ? {} : { full: 1 }) });
    return { ...after, ...(set.updatedBy ? { updatedBy: set.updatedBy } : {}), _ft: ft };
  }

  /* A file's details (name, size, place in the data folder), so other computers can show it */
  function fileMeta(rec) {
    if (!active() || !rec) return;
    const { blob, ...m } = rec;
    queue({ k: 'files', id: rec.id, t: now(), by: device(), set: m, full: 1 });
  }

  function queue(op) {
    st.outbox.push(op);
    opsSinceSnap++;
    persist();
    changed();
  }

  function changed() {
    clearTimeout(flushTimer);
    flushTimer = setTimeout(() => flush(), 700);
  }

  /* Write the outbox to this computer's log file */
  async function flush() {
    if (flushing) { await flushing; if (!st.outbox.length) return; }
    if (!active() || !Disk.isOn() || !st.outbox.length) return;
    flushing = (async () => {
      const ops = st.outbox.slice();
      const text = ops.map((o) => JSON.stringify(o)).join('\n') + '\n';
      const bytes = new TextEncoder().encode(text).length;
      if (st.segSize && st.segSize + bytes > SEG_MAX) { st.seg++; st.segSize = 0; }
      const name = segName();
      try {
        const size = await Disk.appendText(CHANGES + '/' + name, text);
        st.segSize = size || st.segSize + bytes;
        st.cursors[name] = st.segSize;
        st.outbox.splice(0, ops.length);
        persist();
      } catch (e) {
        console.warn('Could not write the change log', e);   // kept in the outbox; tried again later
      }
    })();
    try { await flushing; } finally { flushing = null; }
  }

  /* ---------- other computers' changes ---------- */
  function fieldTime(rec, f) {
    const ft = rec._ft || {};
    return ft[f] != null ? ft[f] : (rec.updated || rec.created || 0);
  }

  async function applyOp(op) {
    if (!op || !KINDS.includes(op.k) || !op.id) return;
    st.clock = Math.max(st.clock || 0, op.t || 0);
    const key = op.k + ':' + op.id;
    if (op.k === 'files') return applyFile(op);
    const cur = Store.data[op.k].get(op.id);
    if (op.del) {
      if ((st.deleted[key] || 0) >= op.t) return;
      st.deleted[key] = op.t;
      if (!cur) return;
      // Deleted unless someone changed it after the delete
      const newest = Math.max(0, ...Object.keys(cur).filter((f) => !SKIP.has(f)).map((f) => fieldTime(cur, f)));
      if (newest <= op.t) Store.applyRemote(op.k, op.id, null);
      return;
    }
    if (!cur && !op.full) return;                          // a change to something this computer does not have
    if (!cur && (st.deleted[key] || 0) >= op.t) return;    // created, then deleted later
    const next = cur ? { ...cur } : { id: op.id };
    const ft = { ...((cur && cur._ft) || {}) };
    let changedAny = !cur;
    for (const [f, v] of Object.entries(op.set || {})) {
      if (SKIP.has(f) || f === 'id') continue;
      const have = cur ? fieldTime(cur, f) : 0;
      if (cur && have >= op.t) continue;
      if (v === null) delete next[f]; else next[f] = v;
      ft[f] = op.t;
      changedAny = true;
    }
    if (!changedAny) return;
    next._ft = ft;
    Store.applyRemote(op.k, op.id, next);
  }

  async function applyFile(op) {
    const cur = await DB.get('files', op.id);
    if (cur && (cur._t || 0) >= op.t) return;
    await DB.put('files', { ...(cur || {}), ...op.set, id: op.id, blob: (cur && cur.blob) || null, _t: op.t });
    // Cards showing this file can now show it
    for (const it of Store.allItems()) if (Rules.fileRefs(it).includes(op.id)) Store.applyRemote('items', it.id, { ...it });
  }

  async function poll() {
    if (polling || !active() || !Disk.isOn()) return;
    polling = true; lastPoll = Date.now();
    try {
      let entries = [];
      try { entries = await Disk.list(CHANGES); } catch (e) { entries = []; }
      let n = 0;
      for (const e of entries) {
        if (e.dir || !/\.jsonl$/.test(e.name) || e.name.startsWith(ownPrefix())) continue;
        const from = st.cursors[e.name] || 0;
        if (!(e.size > from)) continue;
        let buf;
        try { buf = await Disk.readFrom(CHANGES + '/' + e.name, from); } catch (err) { continue; }
        let end = buf.lastIndexOf(10);             // only whole lines: the other computer may be writing
        if (end < 0) continue;
        const text = new TextDecoder().decode(buf.subarray(0, end + 1));
        for (const line of text.split('\n')) {
          if (!line.trim()) continue;
          let op; try { op = JSON.parse(line); } catch (err) { continue; }
          await applyOp(op); n++;
        }
        st.cursors[e.name] = from + end + 1;
      }
      if (n) { persist(); opsSinceSnap += n; }
      if (Date.now() - lastPresence > 20000) await writePresence();
      await readPresence();
      // A full copy now and then, so a computer joining later does not replay every change
      if (opsSinceSnap > 0 && Date.now() - lastSnap > 10 * 60000) { lastSnap = Date.now(); opsSinceSnap = 0; await Disk.save(true); }
    } finally { polling = false; }
  }

  /* ---------- who is working now ---------- */
  async function writePresence(force) {
    if (!active() || !Disk.isOn()) return;
    if (!force && document.hidden && Date.now() - lastPresence < 60000) return;
    lastPresence = Date.now();
    const b = Canvas.boardId && Store.board(Canvas.boardId);
    const rec = { name: me(), board: b ? b.id : null, boardTitle: b ? b.name : '', t: Date.now(), device: device() };
    try { await Disk.writeText(PRESENCE + '/' + device() + '.json', JSON.stringify(rec)); } catch (e) { /* folder busy */ }
  }
  async function readPresence() {
    let entries = [];
    try { entries = await Disk.list(PRESENCE); } catch (e) { return; }
    const list = [];
    for (const e of entries) {
      if (e.dir || !e.name.endsWith('.json') || e.name === device() + '.json') continue;
      if (e.modified && Date.now() - e.modified > 5 * 60000) continue;
      try {
        const r = JSON.parse(await Disk.readText(PRESENCE + '/' + e.name));
        if (r && Date.now() - r.t < 90000) list.push(r);
      } catch (err) { /* being written */ }
    }
    const key = (l) => l.map((r) => r.device + r.board + r.name).sort().join('|');
    if (key(list) !== key(others)) { others = list; presenceListeners.forEach((f) => f(others)); }
  }

  /* ---------- connecting to the data folder ---------- */
  function startPolling() {
    clearInterval(pollTimer);
    pollTimer = setInterval(() => {
      if (document.hidden && Date.now() - lastPoll < 15000) return;
      poll().catch((e) => console.warn(e));
    }, 3000);
    flush().then(() => poll());
  }

  /* The folder's full copy (or null) was read; decide how this computer joins */
  async function connect(snap) {
    if (!snap) {
      // A new data folder: this computer starts it
      st.folderId = U.uid(); st.cursors = {}; st.deleted = {}; st.seg = 0; st.segSize = 0;
      await DB.put('meta', st);
      await Disk.save(true);
      return startPolling();
    }
    if (!snap.folderId) {
      // Made by an earlier P-FR (one computer only): this computer's copy is current, start sharing from it
      st.folderId = U.uid(); st.cursors = {}; st.deleted = {};
      await DB.put('meta', st);
      await Disk.save(true);
      return startPolling();
    }
    if (st.folderId === snap.folderId) return startPolling();
    // First time on this computer: take the folder's copy, then the changes made since
    await adopt(snap);
    location.reload();
  }

  /* Remember the folder's full copy as the starting point (used before the app restarts with it) */
  async function adopt(snap) {
    const keepOutbox = st.folderId === snap.folderId ? st.outbox : [];
    st = { ...st, folderId: snap.folderId || U.uid(), cursors: { ...(snap.cursors || {}) }, deleted: { ...(snap.deleted || {}) }, clock: Math.max(st.clock || 0, snap.clock || 0), outbox: keepOutbox };
    // Keep writing our own log where it was, or start a new one
    const own = Object.keys(st.cursors).filter((n) => n.startsWith(ownPrefix()));
    st.seg = own.length ? Math.max(...own.map((n) => Number(n.split('.')[1]) || 0)) + 1 : 0;
    st.segSize = 0;
    await DB.put('meta', st);
  }

  /* What the full copy records about the logs */
  function snapshotState() {
    return { folderId: st.folderId, cursors: { ...st.cursors }, deleted: { ...st.deleted }, clock: st.clock };
  }

  function stop() { clearInterval(pollTimer); pollTimer = null; }
  function forget() { stop(); st = { id: 'sync', folderId: null, cursors: {}, deleted: {}, clock: st.clock, seg: 0, segSize: 0, outbox: [] }; DB.put('meta', st); }

  return {
    load, active, stamp, fileMeta, changed, flush, poll, connect, adopt, snapshotState, stop, forget,
    me, setName, onPresence: (fn) => presenceListeners.push(fn),
    get others() { return others; }, get pending() { return st.outbox.length; },
    writePresence,
  };
})();
