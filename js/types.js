/* Card types, their fields and the rules that decide "done", "due" and "overdue". */
'use strict';

const STATUS = {
  objective: ['On track', 'At risk', 'Off track', 'Achieved'],
  milestone: ['Planned', 'In progress', 'At risk', 'Slipped', 'Done'],
  task: ['Open', 'In progress', 'Blocked', 'Done'],
  issue: ['Open', 'Contained', 'Root cause', 'Corrective action', 'Verified', 'Closed'],
  risk: ['Open', 'Mitigating', 'Accepted', 'Closed'],
  part: ['Requested', 'Ordered', 'In transit', 'Received', 'Inspected OK', 'Rejected'],
};

const TONE = {
  'On track': 'ok', 'Achieved': 'ok', 'Done': 'ok', 'Closed': 'ok', 'Verified': 'ok', 'Received': 'ok', 'Inspected OK': 'ok', 'Accepted': 'muted',
  'At risk': 'warn', 'Contained': 'warn', 'Mitigating': 'warn', 'In transit': 'info', 'Root cause': 'warn', 'Corrective action': 'info',
  'Off track': 'bad', 'Blocked': 'bad', 'Slipped': 'bad', 'Rejected': 'bad',
  'In progress': 'info', 'Ordered': 'info', 'Planned': 'muted', 'Requested': 'muted', 'Open': 'neutral',
};
const tone = (s) => TONE[s] || 'neutral';

const SWATCHES = {
  yellow: '#e9dc9c', orange: '#e6c39c', pink: '#e2bcc4', purple: '#c9c2e0',
  blue: '#b8cde2', green: '#bcd8c4', teal: '#b5d6d2', slate: '#cbd2db', red: '#e2b7b3', white: '#f4f5f7',
};

const SEVERITY = ['Minor', 'Major', 'Critical', 'Safety'];
const PRIORITY = ['Low', 'Medium', 'High', 'Critical'];

function defaultRemindAt() { const d = new Date(); d.setDate(d.getDate() + 1); d.setHours(8, 0, 0, 0); return U.dtLocal(d); }

const TYPES = {
  objective: {
    label: 'Objective', icon: '', color: '#5d63a3', w: 280, key: 'o', desc: 'A goal with progress and health',
    defaults: () => ({ status: 'On track', progress: 0, owner: '', due: '', body: '' }),
    fields: ['title', 'status', 'progress', 'owner', 'due', 'body', 'tags', 'attachments'],
  },
  milestone: {
    label: 'Milestone', icon: '', color: '#9a7420', w: 260, key: 'm', desc: 'Gate or key date with deliverables',
    defaults: () => ({ status: 'Planned', gate: '', due: U.addDays(U.todayStr(), 14), owner: '', body: '', checklist: [] }),
    fields: ['title', 'status', 'gate', 'due', 'owner', 'checklist', 'body', 'tags', 'attachments'],
    labels: { checklist: 'Deliverables / gate criteria' },
  },
  task: {
    label: 'Action', icon: '', color: '#3c6e9f', w: 260, key: 't', desc: 'Action item: who, what, by when',
    defaults: () => ({ status: 'Open', priority: 'Medium', owner: '', start: '', due: U.addDays(U.todayStr(), 7), body: '', checklist: [] }),
    fields: ['title', 'status', 'priority', 'owner', 'start', 'due', 'body', 'checklist', 'tags', 'attachments'],
    labels: { checklist: 'Sub-steps' },
  },
  reminder: {
    label: 'Reminder', icon: '', color: '#7d5a7d', w: 240, key: 'r', desc: 'Pops up and notifies you at a set time',
    defaults: () => ({ remindAt: defaultRemindAt(), repeat: 'none', done: false, body: '' }),
    fields: ['title', 'remindAt', 'repeat', 'done', 'body', 'tags'],
  },
  note: {
    label: 'Note', icon: '', color: '#7d7650', w: 240, key: 'n', desc: 'Free text (supports **bold**, - lists)',
    defaults: () => ({ body: '', color: 'yellow' }),
    fields: ['title', 'body', 'swatch', 'tags', 'attachments'],
    labels: { body: 'Text' },
  },
  issue: {
    label: 'Issue / NCR', icon: '', color: '#b04040', w: 300, key: 'i', desc: 'Problem, non-conformance, 5-Why',
    defaults: () => ({ status: 'Open', severity: 'Major', partNo: '', qty: '', line: '', owner: '', due: U.addDays(U.todayStr(), 3), body: '', containment: '', whys: ['', '', '', '', ''], rootCause: '', action: '' }),
    fields: ['title', 'status', 'severity', 'owner', 'due', 'partNo', 'line', 'qty', 'body', 'containment', 'whys', 'rootCause', 'action', 'tags', 'attachments'],
    labels: { body: 'Problem description (what / where / when / how many)' },
  },
  risk: {
    label: 'Risk', icon: '', color: '#b0652b', w: 260, key: 'x', desc: 'FMEA-style risk with RPN',
    defaults: () => ({ status: 'Open', sev: 5, occ: 5, det: 5, owner: '', due: '', body: '', mitigation: '' }),
    fields: ['title', 'status', 'rpn', 'owner', 'due', 'body', 'mitigation', 'tags', 'attachments'],
    labels: { body: 'Failure mode / effect' },
  },
  kpi: {
    label: 'KPI', icon: '', color: '#3d7d5c', w: 240, key: 'k', desc: 'Metric with target and trend',
    defaults: () => ({ value: null, target: null, unit: '%', better: 'higher', history: [], owner: '', body: '' }),
    fields: ['title', 'kpi', 'owner', 'body', 'tags'],
  },
  checklist: {
    label: 'Checklist', icon: '', color: '#3a7480', w: 260, key: 'c', desc: 'Audit, startup or gate checklist',
    defaults: () => ({ checklist: [], owner: '', due: '' }),
    fields: ['title', 'owner', 'due', 'checklist', 'tags', 'attachments'],
  },
  log: {
    label: 'Log', icon: '', color: '#5f6b7a', w: 300, key: 'l', desc: 'Timestamped shift / gemba / meeting log',
    defaults: () => ({ entries: [] }),
    fields: ['title', 'log', 'tags'],
  },
  part: {
    label: 'Part / Order', icon: '', color: '#7d6246', w: 260, key: 'p', desc: 'Part, tool or machine on order',
    defaults: () => ({ status: 'Ordered', partNo: '', supplier: '', po: '', qty: '', eta: U.addDays(U.todayStr(), 21), owner: '', body: '' }),
    fields: ['title', 'status', 'partNo', 'supplier', 'po', 'qty', 'eta', 'owner', 'body', 'tags', 'attachments'],
    labels: { qty: 'Quantity' },
  },
  file: {
    label: 'File', icon: '', color: '#5a6472', w: 240, desc: 'Drawing, spec, report, spreadsheet…',
    defaults: () => ({ fileId: null, body: '' }),
    fields: ['title', 'fileslot', 'body', 'tags'],
    labels: { body: 'Comment' },
  },
  image: {
    label: 'Image', icon: '', color: '#5a6472', w: 320, h: 240, desc: 'Photo from the floor, defect, layout',
    defaults: () => ({ fileId: null, body: '' }),
    fields: ['title', 'fileslot', 'body', 'tags'],
    labels: { body: 'Caption' },
  },
  frame: {
    label: 'Zone', icon: '', color: '#8a94a3', w: 640, h: 420, key: 'z', desc: 'Area that groups cards (moves its contents)',
    defaults: () => ({ color: 'slate', body: '' }),
    fields: ['title', 'swatch', 'body'],
    labels: { body: 'Notes' },
  },
};

for (const k of Object.keys(TYPES)) TYPES[k].icon = U.icon(k);

const DOCK_ORDER = ['objective', 'milestone', 'task', 'issue', 'risk', 'kpi', 'checklist', 'reminder', 'part', 'log', 'note', 'frame'];
const ACTIONABLE = ['task', 'issue', 'milestone', 'reminder', 'risk', 'part', 'checklist', 'objective'];

const FIELDS = {
  title: { t: 'text', label: 'Title' },
  status: { t: 'status', label: 'Status' },
  progress: { t: 'range', label: 'Progress' },
  owner: { t: 'owner', label: 'Owner' },
  due: { t: 'date', label: 'Due date' },
  start: { t: 'date', label: 'Start date' },
  eta: { t: 'date', label: 'ETA / delivery date' },
  body: { t: 'textarea', label: 'Description' },
  gate: { t: 'select', label: 'Gate / phase', opts: ['', 'Concept / plan', 'Product design', 'Process design', 'Validation / PPAP', 'Launch / SOP', 'Ramp-up', 'Closure'] },
  priority: { t: 'seg', label: 'Priority', opts: PRIORITY },
  severity: { t: 'seg', label: 'Severity', opts: SEVERITY },
  remindAt: { t: 'datetime', label: 'Remind me at' },
  repeat: { t: 'select', label: 'Repeat', opts: ['none', 'daily', 'weekdays', 'weekly', 'monthly'] },
  done: { t: 'bool', label: 'Done' },
  partNo: { t: 'text', label: 'Part number' },
  line: { t: 'text', label: 'Line / station' },
  qty: { t: 'text', label: 'Qty affected' },
  supplier: { t: 'text', label: 'Supplier' },
  po: { t: 'text', label: 'PO number' },
  containment: { t: 'textarea', label: 'Containment' },
  rootCause: { t: 'textarea', label: 'Root cause' },
  action: { t: 'textarea', label: 'Corrective / preventive action' },
  mitigation: { t: 'textarea', label: 'Mitigation / controls' },
  whys: { t: 'whys', label: '5 Whys' },
  rpn: { t: 'rpn', label: 'Severity × Occurrence × Detection' },
  kpi: { t: 'kpi', label: 'Measure' },
  checklist: { t: 'checklist', label: 'Checklist' },
  log: { t: 'log', label: 'Entries' },
  tags: { t: 'tags', label: 'Tags' },
  attachments: { t: 'attachments', label: 'Attachments' },
  fileslot: { t: 'fileslot', label: 'File' },
  swatch: { t: 'swatch', label: 'Colour' },
};

const fieldLabel = (type, k) => (TYPES[type].labels && TYPES[type].labels[k]) || FIELDS[k].label;

/* ---------- Business rules ---------- */
const Rules = {
  isDone(it) {
    switch (it.type) {
      case 'task': case 'milestone': return it.status === 'Done';
      case 'objective': return it.status === 'Achieved';
      case 'issue': case 'risk': return it.status === 'Closed' || it.status === 'Accepted';
      case 'part': return it.status === 'Received' || it.status === 'Inspected OK';
      case 'reminder': return !!it.done;
      case 'checklist': return (it.checklist || []).length > 0 && it.checklist.every((c) => c.done);
      default: return false;
    }
  },
  due(it) {
    if (it.type === 'reminder') return it.remindAt ? it.remindAt.slice(0, 10) : '';
    if (it.type === 'part') return it.eta || '';
    return it.due || '';
  },
  isActionable: (it) => ACTIONABLE.includes(it.type),
  isOverdue(it) {
    if (!Rules.isActionable(it) || Rules.isDone(it)) return false;
    if (it.type === 'reminder') return it.remindAt && new Date(it.remindAt) < new Date();
    const d = Rules.due(it); return !!d && U.daysUntil(d) < 0;
  },
  dueTone(it) {
    if (Rules.isDone(it)) return 'ok';
    const n = U.daysUntil(Rules.due(it));
    if (n === null) return '';
    if (n < 0) return 'bad';
    if (n <= 2) return 'warn';
    return '';
  },
  rpn: (it) => (Number(it.sev) || 0) * (Number(it.occ) || 0) * (Number(it.det) || 0),
  rpnTone: (r) => (r >= 200 ? 'bad' : r >= 100 ? 'warn' : 'ok'),
  kpiTone(it) {
    if (it.value == null || it.value === '' || it.target == null || it.target === '') return 'neutral';
    const v = Number(it.value), t = Number(it.target);
    const good = it.better === 'lower' ? v <= t : v >= t;
    if (good) return 'ok';
    const gap = Math.abs(v - t) / (Math.abs(t) || 1);
    return gap <= 0.1 ? 'warn' : 'bad';
  },
  checkProgress(it) {
    const c = it.checklist || [];
    return { done: c.filter((x) => x.done).length, total: c.length };
  },
  /* Single "status label" for list views */
  statusOf(it) {
    if (STATUS[it.type]) return it.status;
    if (it.type === 'reminder') return it.done ? 'Done' : (Rules.isOverdue(it) ? 'Due' : 'Scheduled');
    if (it.type === 'checklist') { const p = Rules.checkProgress(it); return p.total ? `${p.done}/${p.total}` : 'Empty'; }
    return '';
  },
  /* What "complete" means for one-click done */
  doneStatus: { task: 'Done', milestone: 'Done', objective: 'Achieved', issue: 'Closed', risk: 'Closed', part: 'Received' },
  reopenStatus: { task: 'Open', milestone: 'In progress', objective: 'On track', issue: 'Open', risk: 'Open', part: 'Ordered' },

  nextOccurrence(it) {
    const d = new Date(it.remindAt || Date.now());
    const now = new Date();
    const step = () => {
      switch (it.repeat) {
        case 'daily': d.setDate(d.getDate() + 1); break;
        case 'weekdays': do { d.setDate(d.getDate() + 1); } while (d.getDay() === 0 || d.getDay() === 6); break;
        case 'weekly': d.setDate(d.getDate() + 7); break;
        case 'monthly': d.setMonth(d.getMonth() + 1); break;
        default: return false;
      }
      return true;
    };
    let guard = 0;
    do { if (!step()) return null; } while (d <= now && guard++ < 2000);
    return U.dtLocal(d);
  },

  /* Patch that marks an item done (or reopens it) */
  donePatch(it, done = true) {
    if (it.type === 'reminder') {
      if (done && it.repeat && it.repeat !== 'none') {
        const nx = Rules.nextOccurrence(it);
        if (nx) return { remindAt: nx, notifiedFor: null, done: false };
      }
      return { done, notifiedFor: done ? it.notifiedFor : null };
    }
    if (it.type === 'checklist') return { checklist: (it.checklist || []).map((c) => ({ ...c, done })) };
    if (done && Rules.doneStatus[it.type]) return { status: Rules.doneStatus[it.type], ...(it.type === 'objective' ? { progress: 100 } : {}) };
    if (!done && Rules.reopenStatus[it.type]) return { status: Rules.reopenStatus[it.type] };
    return {};
  },

  searchText(it) {
    return [it.title, it.body, it.owner, (it.tags || []).join(' '), it.partNo, it.supplier, it.po, it.line, it.status, it.gate,
      it.rootCause, it.containment, it.action, it.mitigation, TYPES[it.type] && TYPES[it.type].label,
      ...(it.checklist || []).map((c) => c.text), ...(it.entries || []).map((e) => e.text)].filter(Boolean).join(' ').toLowerCase();
  },
};
