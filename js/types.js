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

/* Card families. Five groups instead of thirteen colours: people tell apart about five to seven colours at a
   glance, so each family gets one, and the card's layout tells the types inside a family apart. */
const FAMILY = {
  objective: 'goal', milestone: 'goal',
  task: 'work', checklist: 'work', reminder: 'work',
  issue: 'problem', risk: 'problem',
  kpi: 'measure', log: 'measure',
  part: 'ref', file: 'ref', image: 'ref', folder: 'ref',
};

const SWATCHES = {
  yellow: '#e9dc9c', orange: '#e6c39c', pink: '#e2bcc4', purple: '#c9c2e0',
  blue: '#b8cde2', green: '#bcd8c4', teal: '#b5d6d2', slate: '#cbd2db', red: '#e2b7b3', white: '#f4f5f7',
};

const SEVERITY = ['Minor', 'Major', 'Critical', 'Safety'];
const PRIORITY = ['Low', 'Medium', 'High', 'Critical'];

function defaultRemindAt() { const d = new Date(); d.setDate(d.getDate() + 1); d.setHours(8, 0, 0, 0); return U.dtLocal(d); }

const TYPES = {
  objective: {
    label: L('Objective'), icon: '', code: 'OBJ', color: '#6b4fa8', w: 280, key: 'o', desc: L('A goal with progress and health'),
    defaults: () => ({ status: 'On track', progress: 0, owner: '', due: '', body: '' }),
    fields: ['title', 'status', 'progress', 'owner', 'due', 'body', 'tags', 'attachments'],
  },
  milestone: {
    label: L('Milestone'), icon: '', code: 'MS', color: '#6b4fa8', w: 260, key: 'm', desc: L('Gate or key date with deliverables'),
    defaults: () => ({ status: 'Planned', gate: '', due: U.addDays(U.todayStr(), 14), owner: '', body: '', checklist: [] }),
    fields: ['title', 'status', 'gate', 'due', 'owner', 'checklist', 'body', 'tags', 'attachments'],
    labels: { checklist: L('Deliverables / gate criteria') },
  },
  task: {
    label: L('Action'), icon: '', code: 'ACT', color: '#2f6db0', w: 260, key: 't', desc: L('Action item: who, what, by when'),
    defaults: () => ({ status: 'Open', priority: 'Medium', owner: '', start: '', due: U.addDays(U.todayStr(), 7), body: '', checklist: [] }),
    fields: ['title', 'status', 'priority', 'owner', 'start', 'due', 'body', 'checklist', 'tags', 'attachments'],
    labels: { checklist: L('Sub-steps') },
  },
  reminder: {
    label: L('Reminder'), icon: '', code: 'REM', color: '#2f6db0', w: 240, key: 'r', desc: L('Pops up and notifies you at a set time'),
    defaults: () => ({ remindAt: defaultRemindAt(), repeat: 'none', done: false, body: '' }),
    fields: ['title', 'remindAt', 'repeat', 'done', 'body', 'tags'],
  },
  note: {
    label: L('Note'), icon: '', color: '#7d7650', w: 240, key: 'n', desc: L('Free text (supports **bold**, - lists)'),
    defaults: () => ({ body: '', color: 'yellow' }),
    fields: ['title', 'body', 'swatch', 'tags', 'attachments'],
    labels: { body: L('Text') },
  },
  issue: {
    label: L('Issue / NCR'), icon: '', code: 'NCR', color: '#c03a2f', w: 300, key: 'i', desc: L('Problem, non-conformance, 5-Why'),
    defaults: () => ({ status: 'Open', severity: 'Major', partNo: '', qty: '', line: '', owner: '', due: U.addDays(U.todayStr(), 3), body: '', containment: '', whys: ['', '', '', '', ''], rootCause: '', action: '' }),
    fields: ['title', 'status', 'severity', 'owner', 'due', 'partNo', 'line', 'qty', 'body', 'containment', 'whys', 'rootCause', 'action', 'tags', 'attachments'],
    labels: { body: L('Problem description (what / where / when / how many)') },
  },
  risk: {
    label: L('Risk'), icon: '', code: 'RSK', color: '#c03a2f', w: 260, key: 'x', desc: L('FMEA-style risk with RPN'),
    defaults: () => ({ status: 'Open', sev: 5, occ: 5, det: 5, owner: '', due: '', body: '', mitigation: '' }),
    fields: ['title', 'status', 'rpn', 'owner', 'due', 'body', 'mitigation', 'tags', 'attachments'],
    labels: { body: L('Failure mode / effect') },
  },
  kpi: {
    label: L('KPI'), icon: '', code: 'KPI', color: '#2c8a55', w: 240, key: 'k', desc: L('Metric with target and trend'),
    defaults: () => ({ value: null, target: null, unit: '%', better: 'higher', history: [], owner: '', body: '' }),
    fields: ['title', 'kpi', 'owner', 'body', 'tags'],
  },
  checklist: {
    label: L('Checklist'), icon: '', code: 'CHK', color: '#2f6db0', w: 260, key: 'c', desc: L('Audit, startup or gate checklist'),
    defaults: () => ({ checklist: [], owner: '', due: '' }),
    fields: ['title', 'owner', 'due', 'checklist', 'tags', 'attachments'],
  },
  log: {
    label: L('Log'), icon: '', code: 'LOG', color: '#2c8a55', w: 300, key: 'l', desc: L('Timestamped shift / gemba / meeting log'),
    defaults: () => ({ entries: [] }),
    fields: ['title', 'log', 'tags'],
  },
  part: {
    label: L('Part / Order'), icon: '', code: 'PRT', color: '#8a6a3a', w: 260, key: 'p', desc: L('Part, tool or machine on order'),
    defaults: () => ({ status: 'Ordered', partNo: '', supplier: '', po: '', qty: '', eta: U.addDays(U.todayStr(), 21), owner: '', body: '' }),
    fields: ['title', 'status', 'partNo', 'supplier', 'po', 'qty', 'eta', 'owner', 'body', 'tags', 'attachments'],
    labels: { qty: L('Quantity') },
  },
  file: {
    label: L('File'), icon: '', code: 'DOC', color: '#8a6a3a', w: 240, desc: L('Drawing, spec, report, spreadsheet…'),
    defaults: () => ({ fileId: null, body: '' }),
    fields: ['title', 'fileslot', 'body', 'tags'],
    labels: { body: L('Comment') },
  },
  image: {
    label: L('Image'), icon: '', code: 'IMG', color: '#8a6a3a', w: 320, h: 240, desc: L('Photo from the floor, defect, layout'),
    defaults: () => ({ fileId: null, body: '' }),
    fields: ['title', 'fileslot', 'body', 'tags'],
    labels: { body: L('Caption') },
  },
  folder: {
    label: L('Folder'), icon: '', code: 'DIR', color: '#8a6a3a', w: 480, h: 340, desc: L('Many files in one tile, with their folders kept'),
    defaults: () => ({ files: [], body: '' }),
    fields: ['title', 'filelist', 'body', 'tags'],
    labels: { body: L('Comment') },
  },
  frame: {
    label: L('Zone'), icon: '', color: '#8a94a3', w: 640, h: 420, key: 'z', desc: L('Area that groups cards (moves its contents)'),
    defaults: () => ({ color: 'slate', body: '' }),
    fields: ['title', 'swatch', 'body'],
    labels: { body: L('Notes') },
  },
};

for (const k of Object.keys(TYPES)) TYPES[k].icon = U.icon(k);

const DOCK_ORDER = ['objective', 'milestone', 'task', 'issue', 'risk', 'kpi', 'checklist', 'reminder', 'part', 'log', 'note', 'frame'];
const ACTIONABLE = ['task', 'issue', 'milestone', 'reminder', 'risk', 'part', 'checklist', 'objective'];

const FIELDS = {
  title: { t: 'text', label: L('Title') },
  status: { t: 'status', label: L('Status') },
  progress: { t: 'range', label: L('Progress') },
  owner: { t: 'owner', label: L('Owner') },
  due: { t: 'date', label: L('Due date') },
  start: { t: 'date', label: L('Start date') },
  eta: { t: 'date', label: L('ETA / delivery date') },
  body: { t: 'textarea', label: L('Description') },
  gate: { t: 'select', label: L('Gate / phase'), opts: ['', 'Concept / plan', 'Product design', 'Process design', 'Validation / PPAP', 'Launch / SOP', 'Ramp-up', 'Closure'] },
  priority: { t: 'seg', label: L('Priority'), opts: PRIORITY },
  severity: { t: 'seg', label: L('Severity'), opts: SEVERITY },
  remindAt: { t: 'datetime', label: L('Remind me at') },
  repeat: { t: 'select', label: L('Repeat'), opts: ['none', 'daily', 'weekdays', 'weekly', 'monthly'] },
  done: { t: 'bool', label: L('Done') },
  partNo: { t: 'text', label: L('Part number') },
  line: { t: 'text', label: L('Line / station') },
  qty: { t: 'text', label: L('Qty affected') },
  supplier: { t: 'text', label: L('Supplier') },
  po: { t: 'text', label: L('PO number') },
  containment: { t: 'textarea', label: L('Containment') },
  rootCause: { t: 'textarea', label: L('Root cause') },
  action: { t: 'textarea', label: L('Corrective / preventive action') },
  mitigation: { t: 'textarea', label: L('Mitigation / controls') },
  whys: { t: 'whys', label: L('5 Whys') },
  rpn: { t: 'rpn', label: L('Severity × Occurrence × Detection') },
  kpi: { t: 'kpi', label: L('Measure') },
  checklist: { t: 'checklist', label: L('Checklist') },
  log: { t: 'log', label: L('Entries') },
  tags: { t: 'tags', label: L('Tags') },
  attachments: { t: 'attachments', label: L('Attachments') },
  fileslot: { t: 'fileslot', label: L('File') },
  filelist: { t: 'filelist', label: L('Files') },
  swatch: { t: 'swatch', label: L('Colour') },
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

  /* Every stored file a card uses (for backups and clean-up) */
  fileRefs: (it) => [it.fileId, ...(it.attachments || []), ...(it.files || []).map((f) => f.id)].filter(Boolean),

  searchText(it) {
    return U.fold([it.title, it.body, it.owner, (it.tags || []).join(' '), it.partNo, it.supplier, it.po, it.line, it.status, it.gate,
      it.rootCause, it.containment, it.action, it.mitigation, TYPES[it.type] && TYPES[it.type].label, it.status && L(it.status),
      ...(it.checklist || []).map((c) => c.text), ...(it.entries || []).map((e) => e.text), ...(it.files || []).map((f) => f.path)].filter(Boolean).join(' '));
  },
};
