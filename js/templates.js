/* Starter boards for typical manufacturing projects. Every card stays fully editable. */
'use strict';

const TEMPLATES = (() => {
  const D = (n) => U.addDays(U.todayStr(), n);
  const cl = (...xs) => xs.map((text) => ({ id: U.uid(), text, done: false }));
  const at = (n, h, m = 0) => { const d = U.pdate(D(n)); d.setHours(h, m, 0, 0); return U.dtLocal(d); };

  return {
    blank: {
      name: 'Blank canvas', desc: 'Empty board. Build it your way.',
      build: () => ({ items: [], edges: [] }),
    },

    npi: {
      name: 'New product launch (APQP)', desc: '5 gates with deliverables, launch KPIs, issue and risk zones.',
      build: () => {
        const gates = [
          ['Gate 1 · Plan & define', 'Concept / plan', 14, cl('Customer requirements & CSR reviewed', 'Feasibility commitment signed', 'Preliminary BOM & process flow', 'Team & RACI defined', 'Master timing plan approved')],
          ['Gate 2 · Product design', 'Product design', 60, cl('DFMEA complete', 'Drawings & specs released', 'Special characteristics identified', 'Prototype build & test', 'Design review sign-off')],
          ['Gate 3 · Process design', 'Process design', 120, cl('Process flow diagram', 'PFMEA', 'Pre-launch control plan', 'Floor plan / line layout', 'Tooling & gauges ordered', 'Packaging specification')],
          ['Gate 4 · Validation / PPAP', 'Validation / PPAP', 180, cl('MSA / Gauge R&R < 10 %', 'Initial capability Ppk ≥ 1.67', 'Run @ Rate passed', 'Production control plan', 'PPAP submitted', 'PSW approved by customer')],
          ['Gate 5 · Launch / SOP', 'Launch / SOP', 240, cl('Operators trained & certified', 'Work instructions at stations', 'Safe-launch / GP12 containment', 'Spare parts & PM plan in place', 'Lessons learned captured')],
        ];
        const items = [
          { ref: 'fG', type: 'frame', title: 'Program gates', x: 0, y: 0, w: 1500, h: 420, color: 'blue' },
          { ref: 'fI', type: 'frame', title: 'Open issues', x: 0, y: 470, w: 730, h: 420, color: 'red' },
          { ref: 'fR', type: 'frame', title: 'Risks', x: 770, y: 470, w: 730, h: 420, color: 'orange' },
          { ref: 'obj', type: 'objective', title: 'Launch on time with PPAP approval', x: -340, y: 60, due: D(240), body: 'SOP date held, PPAP approved first time, launch scrap below target.' },
          { ref: 'k1', type: 'kpi', title: 'Run @ Rate output', x: 1550, y: 20, unit: 'pcs/h', target: 120, better: 'higher' },
          { ref: 'k2', type: 'kpi', title: 'Launch scrap rate', x: 1550, y: 230, unit: '%', target: 2, better: 'lower' },
          { ref: 'k3', type: 'kpi', title: 'First time through', x: 1550, y: 440, unit: '%', target: 95, better: 'higher' },
          { ref: 'r1', type: 'risk', title: 'Tooling supplier lead time', x: 800, y: 530, sev: 7, occ: 5, det: 4, body: 'Injection mould delivered late, so validation slips.', mitigation: 'Weekly supplier call; second-source quote on standby.' },
          { ref: 'n1', type: 'note', title: 'How to use this board', x: -340, y: 330, color: 'yellow', body: '- Tick gate deliverables on the milestones\n- Drop NCRs into **Open issues**\n- Record KPI values every week\n- Use **Report** for the weekly program review' },
        ];
        gates.forEach(([title, gate, d, checklist], i) => items.push({ ref: 'g' + i, type: 'milestone', title, gate, due: D(d), checklist, x: 30 + i * 290, y: 70 }));
        const edges = [['g0', 'g1'], ['g1', 'g2'], ['g2', 'g3'], ['g3', 'g4']];
        return { items, edges };
      },
    },

    eightD: {
      name: '8D problem solving', desc: 'Customer complaint or NCR from containment through closure.',
      build: () => ({
        items: [
          { ref: 'f1', type: 'frame', title: 'D3 · Containment', x: 380, y: 0, w: 600, h: 360, color: 'red' },
          { ref: 'f2', type: 'frame', title: 'D4 · Root cause analysis', x: 1020, y: 0, w: 600, h: 360, color: 'orange' },
          { ref: 'f3', type: 'frame', title: 'D5–D7 · Corrective actions', x: 380, y: 400, w: 1240, h: 360, color: 'blue' },
          { ref: 'iss', type: 'issue', title: 'Customer complaint: describe the defect', x: 0, y: 0, severity: 'Major', due: D(10), body: 'What: \nWhere found: \nWhen: \nHow many: \nCustomer ref #: ' },
          { ref: 'chk', type: 'checklist', title: '8D progress', x: 0, y: 420, due: D(30), checklist: cl('D0 · Emergency response', 'D1 · Team formed', 'D2 · Problem described (5W2H)', 'D3 · Containment in place', 'D4 · Root cause identified & verified', 'D5 · Permanent corrective action chosen', 'D6 · PCA implemented & validated', 'D7 · FMEA / control plan / WI updated', 'D8 · Team recognised & closed') },
          { ref: 't1', type: 'task', title: 'Quarantine suspect stock (WIP, FG, in transit)', x: 410, y: 60, priority: 'Critical', due: D(1) },
          { ref: 't2', type: 'task', title: 'Sort at customer / 3rd-party inspection', x: 700, y: 60, priority: 'High', due: D(2) },
          { ref: 't3', type: 'task', title: 'Fishbone session with cross-functional team', x: 1050, y: 60, priority: 'High', due: D(5) },
          { ref: 'lg', type: 'log', title: 'Investigation log', x: 1330, y: 60, w: 270 },
          { ref: 't4', type: 'task', title: 'Update PFMEA & control plan', x: 410, y: 460, due: D(21) },
          { ref: 't5', type: 'task', title: 'Poka-yoke / error-proofing at station', x: 700, y: 460, due: D(18), priority: 'High' },
          { ref: 'kp', type: 'kpi', title: 'Defect rate', x: 1000, y: 460, unit: 'ppm', target: 50, better: 'lower' },
          { ref: 'rm', type: 'reminder', title: '8D report due to customer', x: 1290, y: 460, remindAt: at(10, 9) },
        ],
        edges: [['iss', 't1'], ['iss', 't3'], ['t3', 't5'], ['t5', 'kp']],
      }),
    },

    kaizen: {
      name: 'Kaizen / CI event', desc: 'Current vs future state, waste hunt, 5S, action plan.',
      build: () => ({
        items: [
          { ref: 'obj', type: 'objective', title: 'Reduce cycle time on Line 1 by 15 %', x: 0, y: 0, due: D(30) },
          { ref: 'k1', type: 'kpi', title: 'Cycle time', x: 0, y: 220, unit: 's', target: 42, better: 'lower' },
          { ref: 'k2', type: 'kpi', title: 'OEE', x: 0, y: 430, unit: '%', target: 85, better: 'higher' },
          { ref: 'f1', type: 'frame', title: 'Current state', x: 330, y: 0, w: 560, h: 380, color: 'slate' },
          { ref: 'f2', type: 'frame', title: 'Waste found (TIMWOODS)', x: 930, y: 0, w: 560, h: 380, color: 'yellow' },
          { ref: 'f3', type: 'frame', title: 'Future state', x: 1530, y: 0, w: 560, h: 380, color: 'green' },
          { ref: 'f4', type: 'frame', title: 'Action plan', x: 330, y: 420, w: 1760, h: 340, color: 'blue' },
          { ref: 'lg', type: 'log', title: 'Gemba walk log', x: 360, y: 60 },
          { ref: 'n1', type: 'note', title: 'Wastes', x: 960, y: 60, color: 'yellow', body: '- Transport\n- Inventory\n- Motion\n- Waiting\n- Over-production\n- Over-processing\n- Defects\n- Skills unused' },
          { ref: 'c5', type: 'checklist', title: '5S audit', x: 1560, y: 60, checklist: cl('Sort: red-tag unneeded items', 'Set in order: shadow boards & labels', 'Shine: cleaning standard', 'Standardise: visual standards', 'Sustain: audit schedule') },
          { ref: 't1', type: 'task', title: 'Time study: 10 cycles per station', x: 360, y: 480, due: D(2) },
          { ref: 't2', type: 'task', title: 'Spaghetti diagram of operator path', x: 650, y: 480, due: D(3) },
          { ref: 't3', type: 'task', title: 'Rebalance line & update standard work', x: 940, y: 480, due: D(10), priority: 'High' },
          { ref: 'ms', type: 'milestone', title: 'Kaizen report-out', x: 1250, y: 480, due: D(5), checklist: cl('Before/after data', 'Photos', 'Sustain plan') },
        ],
        edges: [['t1', 't3'], ['t2', 't3'], ['t3', 'obj']],
      }),
    },

    equipment: {
      name: 'Equipment install & commissioning', desc: 'PO → FAT → install → SAT → production release.',
      build: () => {
        const ms = [['PO placed', 0, 'Done'], ['FAT at supplier', 45], ['Shipment & rigging', 60], ['Installation complete', 75], ['SAT / acceptance', 85], ['Production release', 100]];
        const items = ms.map(([title, d, status], i) => ({ ref: 'm' + i, type: 'milestone', title, due: D(d), status: status || 'Planned', x: i * 290, y: 0 }));
        items[1].checklist = cl('Capability run on customer parts', 'Safety functions verified', 'Documentation package', 'Spare parts list', 'Punch list agreed');
        items[4].checklist = cl('Cycle time demonstrated', 'Cpk on key characteristics', '72 h run without major stop', 'Operator & maintenance training');
        items.push(
          { ref: 'p', type: 'part', title: 'Machine: model / serial', x: 0, y: 260, supplier: '', eta: D(60), status: 'Ordered' },
          { ref: 'u', type: 'checklist', title: 'Utilities ready', x: 290, y: 260, due: D(70), checklist: cl('Power drop & breaker', 'Compressed air', 'Cooling water', 'Network / IT / MES', 'Foundation & anchoring', 'Extraction / ventilation') },
          { ref: 's', type: 'checklist', title: 'Safety & compliance', x: 580, y: 260, due: D(85), checklist: cl('Risk assessment', 'LOTO procedure', 'CE / declaration of conformity', 'Guarding & interlocks checked', 'Operator training records') },
          { ref: 'r', type: 'risk', title: 'Supplier delivery delay', x: 870, y: 260, sev: 6, occ: 5, det: 3, mitigation: 'Penalty clause, weekly status, buffer stock on old line.' },
          { ref: 't1', type: 'task', title: 'Prepare floor space & remove old equipment', x: 1160, y: 260, due: D(55) },
          { ref: 't2', type: 'task', title: 'Book rigging company', x: 1160, y: 440, due: D(40) },
        );
        const edges = [['m0', 'm1'], ['m1', 'm2'], ['m2', 'm3'], ['m3', 'm4'], ['m4', 'm5'], ['p', 'm2']];
        return { items, edges };
      },
    },

    tier: {
      name: 'Daily tier board (SQDCP)', desc: 'Safety, Quality, Delivery, Cost, People: KPI + log per pillar.',
      build: () => {
        const pillars = [
          ['Safety', 'green', 'Days without lost-time accident', 'days', 365, 'higher'],
          ['Quality', 'red', 'Internal rejects', 'ppm', 500, 'lower'],
          ['Delivery', 'blue', 'On-time delivery', '%', 98, 'higher'],
          ['Cost', 'yellow', 'Scrap cost (week)', '€', 2000, 'lower'],
          ['People', 'purple', 'Absenteeism', '%', 3, 'lower'],
        ];
        const items = [];
        pillars.forEach(([name, color, kpi, unit, target, better], i) => {
          const x = i * 340;
          items.push({ ref: 'f' + i, type: 'frame', title: name, x, y: 0, w: 320, h: 560, color });
          items.push({ ref: 'k' + i, type: 'kpi', title: kpi, x: x + 20, y: 50, w: 280, unit, target, better });
          items.push({ ref: 'l' + i, type: 'log', title: `${name} log`, x: x + 20, y: 270, w: 280 });
        });
        items.push(
          { ref: 'fa', type: 'frame', title: 'Actions from tier meeting', x: 0, y: 600, w: 1680, h: 300, color: 'slate' },
          { ref: 't1', type: 'task', title: 'Example: fix air leak at station 4', x: 30, y: 650, owner: 'Maintenance', due: D(1) },
          { ref: 'rm', type: 'reminder', title: 'Tier 1 meeting', x: 330, y: 650, remindAt: at(1, 8, 30), repeat: 'weekdays' },
        );
        return { items, edges: [] };
      },
    },
  };
})();

/* Turn a template into real records on a board. Returns created items. */
function instantiateTemplate(boardId, key) {
  const tpl = TEMPLATES[key] || TEMPLATES.blank;
  const { items, edges } = tpl.build();
  const refs = {};
  let z = 1;
  const created = [];
  Store.batch(() => {
    for (const p of items) {
      const { ref, ...props } = p;
      // Template text is written in English; fill it in the chosen language
      for (const k of ['title', 'body', 'mitigation', 'owner']) if (typeof props[k] === 'string' && props[k]) props[k] = L(props[k]);
      if (props.unit) props.unit = L.maybe(props.unit);
      if (props.checklist) props.checklist = props.checklist.map((c) => ({ ...c, text: L(c.text) }));
      const it = newItem(boardId, p.type, { ...props, z: p.type === 'frame' ? 0 : z++ });
      refs[ref] = it.id;
      created.push(Store.create('items', it));
    }
    for (const [a, b] of edges) {
      if (refs[a] && refs[b]) Store.create('edges', { id: U.uid(), boardId, from: refs[a], to: refs[b] });
    }
  });
  return created;
}
