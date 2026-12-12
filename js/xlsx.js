/* Excel export: builds a real .xlsx workbook (several sheets, header row frozen, filters on, real dates)
   without any library. An .xlsx file is a ZIP of XML files; js/zip.js does the packing. */
'use strict';

const Xlsx = (() => {
  const NS = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
  const RNS = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
  const xml = (s) => String(s).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f￾￿]/g, '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const col = (i) => { let s = ''; i += 1; while (i) { const m = (i - 1) % 26; s = String.fromCharCode(65 + m) + s; i = Math.floor((i - 1) / 26); } return s; };

  // Cell styles (index into cellXfs in styles.xml below)
  const S = { text: 0, head: 1, date: 2, datetime: 3, wrap: 4, late: 5, bold: 6, title: 7 };

  // Values: plain strings and numbers, or { date: 'YYYY-MM-DD' }, { at: Date|timestamp|'YYYY-MM-DDTHH:mm' }, { v, s } for a style
  const EPOCH = Date.UTC(1899, 11, 30);
  function serialDate(str) {
    const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(str || ''); if (!m) return null;
    return (Date.UTC(+m[1], +m[2] - 1, +m[3]) - EPOCH) / 864e5;
  }
  function serialTime(v) {
    const d = v instanceof Date ? v : new Date(v); if (isNaN(d)) return null;
    return (Date.UTC(d.getFullYear(), d.getMonth(), d.getDate(), d.getHours(), d.getMinutes(), d.getSeconds()) - EPOCH) / 864e5;
  }

  function cellXml(v, ref, style) {
    if (v === null || v === undefined || v === '') return '';
    if (typeof v === 'object' && !(v instanceof Date)) {
      if ('date' in v) { const n = serialDate(v.date); return n === null ? '' : `<c r="${ref}" s="${v.late ? S.late : S.date}"><v>${n}</v></c>`; }
      if ('at' in v) { const n = v.at ? serialTime(v.at) : null; return n === null ? '' : `<c r="${ref}" s="${S.datetime}"><v>${n}</v></c>`; }
      if ('v' in v) return cellXml(v.v, ref, v.s);
    }
    if (typeof v === 'boolean') v = v ? L('Yes') : L('No');
    if (typeof v === 'number' && isFinite(v)) return `<c r="${ref}"${style ? ` s="${style}"` : ''}><v>${v}</v></c>`;
    const s = String(v);
    const st = style !== undefined ? style : s.includes('\n') ? S.wrap : S.text;
    return `<c r="${ref}" t="inlineStr"${st ? ` s="${st}"` : ''}><is><t xml:space="preserve">${xml(s)}</t></is></c>`;
  }

  // sheet: { name, cols: [{ h, w }], rows: [[...]], pre: [[...]] (lines above the table, e.g. a title) }
  function sheetXml(sh) {
    const pre = sh.pre || [];
    const headRow = pre.length + 1;
    const rows = [];
    pre.forEach((r, i) => rows.push(`<row r="${i + 1}">${r.map((v, c) => cellXml(v, col(c) + (i + 1), i === 0 ? S.title : undefined)).join('')}</row>`));
    rows.push(`<row r="${headRow}">${sh.cols.map((c, i) => cellXml(c.h, col(i) + headRow, S.head)).join('')}</row>`);
    sh.rows.forEach((r, i) => {
      const n = headRow + 1 + i;
      rows.push(`<row r="${n}">${r.map((v, c) => cellXml(v, col(c) + n)).join('')}</row>`);
    });
    const last = col(sh.cols.length - 1) + (headRow + sh.rows.length);
    return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="${NS}" xmlns:r="${RNS}"><sheetViews><sheetView workbookViewId="0"><pane ySplit="${headRow}" topLeftCell="A${headRow + 1}" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>`
      + `<sheetFormatPr defaultRowHeight="15"/><cols>${sh.cols.map((c, i) => `<col min="${i + 1}" max="${i + 1}" width="${c.w || 14}" customWidth="1"/>`).join('')}</cols>`
      + `<sheetData>${rows.join('')}</sheetData>${sh.rows.length ? `<autoFilter ref="A${headRow}:${last}"/>` : ''}</worksheet>`;
  }

  const STYLES = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="${NS}">
<fonts count="5"><font><sz val="11"/><name val="Calibri"/><family val="2"/></font><font><b/><sz val="11"/><name val="Calibri"/><family val="2"/></font><font><b/><sz val="11"/><color rgb="FFB0281F"/><name val="Calibri"/><family val="2"/></font><font><b/><sz val="14"/><name val="Calibri"/><family val="2"/></font><font><sz val="10"/><color rgb="FF5B6570"/><name val="Calibri"/><family val="2"/></font></fonts>
<fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FFE4E8ED"/><bgColor indexed="64"/></patternFill></fill></fills>
<borders count="2"><border><left/><right/><top/><bottom/><diagonal/></border><border><left/><right/><top/><bottom style="thin"><color rgb="FF8B949D"/></bottom><diagonal/></border></borders>
<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
<cellXfs count="8">
<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"><alignment vertical="top"/></xf>
<xf numFmtId="0" fontId="1" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1"><alignment vertical="center" wrapText="1"/></xf>
<xf numFmtId="14" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"><alignment horizontal="left" vertical="top"/></xf>
<xf numFmtId="22" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"><alignment horizontal="left" vertical="top"/></xf>
<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0" applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf>
<xf numFmtId="14" fontId="2" fillId="0" borderId="0" xfId="0" applyNumberFormat="1" applyFont="1"><alignment horizontal="left" vertical="top"/></xf>
<xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"><alignment vertical="top"/></xf>
<xf numFmtId="0" fontId="3" fillId="0" borderId="0" xfId="0" applyFont="1"/>
</cellXfs>
<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>
</styleSheet>`;

  // Excel sheet names: at most 31 characters, none of : \ / ? * [ ], unique
  function sheetNames(list) {
    const used = new Set();
    return list.map((n) => {
      let base = String(n).replace(/[:\\/?*[\]]/g, ' ').trim().slice(0, 31) || 'Sheet';
      let name = base, k = 2;
      while (used.has(name.toLowerCase())) name = base.slice(0, 28) + ' ' + k++;
      used.add(name.toLowerCase());
      return name;
    });
  }

  async function build(sheets) {
    const names = sheetNames(sheets.map((s) => s.name));
    const enc = (s) => new Blob([s], { type: 'application/xml' });
    const files = [];
    files.push({ path: '[Content_Types].xml', blob: enc(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${sheets.map((s, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('')}<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/></Types>`) });
    files.push({ path: '_rels/.rels', blob: enc(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${RNS}/officeDocument" Target="xl/workbook.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/></Relationships>`) });
    const now = new Date().toISOString().replace(/\.\d+Z$/, 'Z');
    files.push({ path: 'docProps/core.xml', blob: enc(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"><dc:creator>P-FR</dc:creator><dcterms:created xsi:type="dcterms:W3CDTF">${now}</dcterms:created><dcterms:modified xsi:type="dcterms:W3CDTF">${now}</dcterms:modified></cp:coreProperties>`) });
    const filters = sheets.map((s, i) => {
      if (!s.rows.length) return '';
      const h = (s.pre || []).length + 1;
      return `<definedName name="_xlnm._FilterDatabase" localSheetId="${i}" hidden="1">'${xml(names[i].replace(/'/g, "''"))}'!$A$${h}:$${col(s.cols.length - 1)}$${h + s.rows.length}</definedName>`;
    }).join('');
    files.push({ path: 'xl/workbook.xml', blob: enc(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="${NS}" xmlns:r="${RNS}"><bookViews><workbookView activeTab="0"/></bookViews><sheets>${names.map((n, i) => `<sheet name="${xml(n)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets>${filters ? `<definedNames>${filters}</definedNames>` : ''}</workbook>`) });
    files.push({ path: 'xl/_rels/workbook.xml.rels', blob: enc(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${sheets.map((s, i) => `<Relationship Id="rId${i + 1}" Type="${RNS}/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')}<Relationship Id="rId${sheets.length + 1}" Type="${RNS}/styles" Target="styles.xml"/></Relationships>`) });
    files.push({ path: 'xl/styles.xml', blob: enc(STYLES) });
    sheets.forEach((s, i) => files.push({ path: `xl/worksheets/sheet${i + 1}.xml`, blob: enc(sheetXml(s)) }));
    const zip = await Zip.build(files);
    return new Blob([zip], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  }

  /* ---------- P-FR projects -> sheets ---------- */

  const code = (it) => (TYPES[it.type].code && it.no ? `${TYPES[it.type].code}-${String(it.no).padStart(3, '0')}` : '');
  const txt = (s) => U.plain(s || '', 32000);
  const day = (s) => (s ? { date: s } : '');
  const dueCell = (it) => { const d = Rules.due(it); return d ? { date: d, late: Rules.isOverdue(it) } : ''; };
  const stamp = (t) => (t ? { at: t } : '');
  const doneOn = (it) => (it.doneAt ? { at: it.doneAt } : '');
  const lateDays = (it) => (Rules.isOverdue(it) ? -U.daysUntil(Rules.due(it)) : '');
  const tags = (it) => (it.tags || []).join(', ');
  const steps = (it) => { const p = Rules.checkProgress(it); return p.total ? `${p.done}/${p.total}` : ''; };

  // Which zone a card sits in (its top-left corner inside the zone)
  function zoneOf(it, frames) {
    for (const f of frames) if (it.x >= f.x && it.y >= f.y && it.x < f.x + (f.w || 0) && it.y < f.y + (f.h || 0)) return f.title || L('Zone');
    return '';
  }

  async function projectSheets(boardIds) {
    const many = boardIds.length > 1;
    const boards = boardIds.map((id) => Store.board(id)).filter(Boolean);
    const P = (b) => (many ? [b.name] : []);
    const pc = many ? [{ h: L('Project'), w: 22 }] : [];
    const out = {};
    const add = (key, name, cols, rows) => { if (!out[key]) out[key] = { name, cols: [...pc, ...cols], rows: [] }; out[key].rows.push(...rows); };
    const sum = [];

    for (const b of boards) {
      const items = Store.itemsOf(b.id).slice().sort((x, y) => (x.type === y.type ? (x.no || 0) - (y.no || 0) : 0));
      const frames = items.filter((i) => i.type === 'frame');
      const byId = new Map(items.map((i) => [i.id, i]));
      const of = (t) => items.filter((i) => i.type === t);
      const Z = (it) => zoneOf(it, frames);
      const name = (it) => it.title || L('Untitled {type}', { type: TYPES[it.type].label });

      add('task', L('Actions'), [{ h: L('No.'), w: 10 }, { h: L('Zone'), w: 16 }, { h: L('Title'), w: 40 }, { h: L('Owner'), w: 18 }, { h: L('Status'), w: 13 }, { h: L('Priority'), w: 11 },
        { h: L('Start date'), w: 12 }, { h: L('Due date'), w: 12 }, { h: L('Days late'), w: 10 }, { h: L('Completed'), w: 16 }, { h: L('Sub-steps'), w: 10 }, { h: L('Description'), w: 50 }, { h: L('Tags'), w: 18 }],
      of('task').map((it) => [...P(b), code(it), Z(it), name(it), it.owner, L(it.status), L(it.priority || ''), day(it.start), dueCell(it), lateDays(it), doneOn(it), steps(it), txt(it.body), tags(it)]));

      add('issue', L('Issues'), [{ h: L('No.'), w: 10 }, { h: L('Zone'), w: 16 }, { h: L('Title'), w: 36 }, { h: L('Severity'), w: 10 }, { h: L('Status'), w: 16 }, { h: L('Owner'), w: 16 }, { h: L('Due date'), w: 12 },
        { h: L('Part no'), w: 14 }, { h: L('Line'), w: 12 }, { h: L('Qty'), w: 8 }, { h: L('Description'), w: 44 }, { h: L('Containment'), w: 36 },
        ...[1, 2, 3, 4, 5].map((n) => ({ h: L('Why') + ' ' + n, w: 28 })), { h: L('Root cause'), w: 36 }, { h: L('Corrective action'), w: 36 }, { h: L('Completed'), w: 16 }],
      of('issue').map((it) => [...P(b), code(it), Z(it), name(it), L(it.severity || ''), L(it.status), it.owner, dueCell(it), it.partNo, it.line, it.qty === '' ? '' : Number(it.qty) || it.qty, txt(it.body), txt(it.containment),
        ...[0, 1, 2, 3, 4].map((i) => txt((it.whys || [])[i])), txt(it.rootCause), txt(it.action), doneOn(it)]));

      add('risk', L('Risks'), [{ h: L('No.'), w: 10 }, { h: L('Zone'), w: 16 }, { h: L('Title'), w: 34 }, { h: L('Failure mode / effect'), w: 40 }, { h: L('S'), w: 5 }, { h: L('O'), w: 5 }, { h: L('D'), w: 5 }, { h: L('RPN'), w: 7 },
        { h: L('Status'), w: 13 }, { h: L('Mitigation'), w: 40 }, { h: L('Owner'), w: 16 }, { h: L('Due date'), w: 12 }],
      of('risk').map((it) => [...P(b), code(it), Z(it), name(it), txt(it.body), Number(it.sev) || 0, Number(it.occ) || 0, Number(it.det) || 0, { v: Rules.rpn(it), s: S.bold }, L(it.status), txt(it.mitigation), it.owner, dueCell(it)]));

      add('milestone', L('Milestones'), [{ h: L('No.'), w: 10 }, { h: L('Title'), w: 34 }, { h: L('Gate'), w: 16 }, { h: L('Due date'), w: 12 }, { h: L('Days late'), w: 10 }, { h: L('Status'), w: 13 },
        { h: L('Deliverables'), w: 12 }, { h: L('Owner'), w: 16 }, { h: L('Notes'), w: 40 }],
      of('milestone').map((it) => [...P(b), code(it), name(it), L(it.gate || ''), dueCell(it), lateDays(it), L(it.status), steps(it), it.owner, txt(it.body)]));

      add('objective', L('Objectives'), [{ h: L('No.'), w: 10 }, { h: L('Title'), w: 40 }, { h: L('Progress') + ' %', w: 11 }, { h: L('Status'), w: 13 }, { h: L('Owner'), w: 16 }, { h: L('Due date'), w: 12 }, { h: L('Notes'), w: 44 }],
      of('objective').map((it) => [...P(b), code(it), name(it), Number(it.progress) || 0, L(it.status), it.owner, dueCell(it), txt(it.body)]));

      add('kpi', L('KPIs'), [{ h: L('No.'), w: 10 }, { h: L('Title'), w: 30 }, { h: L('Value'), w: 10 }, { h: L('Unit'), w: 8 }, { h: L('Target'), w: 10 }, { h: L('Better when'), w: 12 }, { h: L('On target'), w: 10 },
        { h: L('Readings'), w: 10 }, { h: L('Owner'), w: 16 }, { h: L('Notes'), w: 40 }],
      of('kpi').map((it) => [...P(b), code(it), name(it), it.value === null || it.value === '' ? '' : Number(it.value), it.unit, it.target === null || it.target === '' ? '' : Number(it.target),
        L(it.better === 'lower' ? 'lower' : 'higher'), Rules.kpiTone(it) === 'neutral' ? '' : Rules.kpiTone(it) === 'ok', (it.history || []).length, it.owner, txt(it.body)]));
      add('kpiRead', L('KPI readings'), [{ h: L('KPI'), w: 30 }, { h: L('Date'), w: 17 }, { h: L('Value'), w: 10 }, { h: L('Unit'), w: 8 }],
        of('kpi').flatMap((it) => (it.history || []).map((r) => [...P(b), name(it), stamp(r.t), Number(r.v), it.unit])));

      add('part', L('Parts and orders'), [{ h: L('No.'), w: 10 }, { h: L('Title'), w: 30 }, { h: L('Part no'), w: 16 }, { h: L('Qty'), w: 8 }, { h: L('Supplier'), w: 20 }, { h: L('PO'), w: 14 },
        { h: L('ETA'), w: 12 }, { h: L('Status'), w: 14 }, { h: L('Owner'), w: 16 }, { h: L('Notes'), w: 40 }],
      of('part').map((it) => [...P(b), code(it), name(it), it.partNo, it.qty === '' ? '' : Number(it.qty) || it.qty, it.supplier, it.po, dueCell(it), L(it.status), it.owner, txt(it.body)]));

      add('check', L('Checklists'), [{ h: L('Card'), w: 30 }, { h: L('Type'), w: 14 }, { h: L('Item'), w: 50 }, { h: L('Done'), w: 8 }],
        items.filter((i) => ['checklist', 'milestone', 'task'].includes(i.type) && (i.checklist || []).length)
          .flatMap((it) => it.checklist.map((c) => [...P(b), `${code(it)} ${name(it)}`.trim(), TYPES[it.type].label, c.text, !!c.done])));

      add('reminder', L('Reminders'), [{ h: L('No.'), w: 10 }, { h: L('Title'), w: 36 }, { h: L('Time'), w: 17 }, { h: L('Repeats'), w: 12 }, { h: L('Done'), w: 8 }, { h: L('Notes'), w: 40 }],
        of('reminder').map((it) => [...P(b), code(it), name(it), stamp(it.remindAt), it.repeat && it.repeat !== 'none' ? L(it.repeat) : '', !!it.done, txt(it.body)]));

      add('log', L('Log entries'), [{ h: L('Log'), w: 26 }, { h: L('Time'), w: 17 }, { h: L('Who'), w: 16 }, { h: L('Entry'), w: 70 }],
        of('log').flatMap((it) => (it.entries || []).map((e) => [...P(b), name(it), stamp(e.t), e.who, txt(e.text)])));

      add('note', L('Notes'), [{ h: L('Zone'), w: 16 }, { h: L('Title'), w: 28 }, { h: L('Text'), w: 80 }, { h: L('Tags'), w: 18 }],
        of('note').map((it) => [...P(b), Z(it), it.title, txt(it.body), tags(it)]));

      const fileRows = [];
      for (const it of items) {
        if ((it.type === 'file' || it.type === 'image') && it.fileId) {
          const m = await Files.meta(it.fileId);
          fileRows.push([...P(b), `${code(it)} ${name(it)}`.trim(), TYPES[it.type].label, m ? m.name : '', m ? Math.round(m.size / 102.4) / 10 : '', '']);
        }
        if (it.type === 'folder') {
          if (it.dir) fileRows.push([...P(b), `${code(it)} ${name(it)}`.trim(), TYPES.folder.label, '', '', it.dir]);
          for (const f of it.files || []) fileRows.push([...P(b), `${code(it)} ${name(it)}`.trim(), TYPES.folder.label, U.baseName(f.path), Math.round((f.size || 0) / 102.4) / 10, f.path]);
        }
        for (const a of it.attachments || []) {
          const m = await Files.meta(a);
          fileRows.push([...P(b), `${code(it)} ${name(it)}`.trim(), L('Attachment'), m ? m.name : '', m ? Math.round(m.size / 102.4) / 10 : '', '']);
        }
      }
      add('files', L('Files'), [{ h: L('Card'), w: 30 }, { h: L('Type'), w: 12 }, { h: L('File name'), w: 40 }, { h: L('Size (KB)'), w: 11 }, { h: L('Path in folder'), w: 50 }], fileRows);

      add('links', L('Links'), [{ h: L('From'), w: 36 }, { h: L('To'), w: 36 }, { h: L('Label'), w: 18 }],
        Store.edgesOf(b.id).map((e) => { const f = byId.get(e.from), t = byId.get(e.to); return f && t ? [...P(b), `${code(f)} ${name(f)}`.trim(), `${code(t)} ${name(t)}`.trim(), e.label || ''] : null; }).filter(Boolean));

      const open = (t) => of(t).filter((i) => !Rules.isDone(i)).length;
      const next = of('milestone').filter((m) => !Rules.isDone(m) && m.due).sort((x, y) => (x.due < y.due ? -1 : 1))[0];
      sum.push([b.name, items.filter((i) => i.type !== 'frame').length, open('task'), items.filter((i) => Rules.isOverdue(i)).length, open('issue'),
        of('risk').filter((r) => !Rules.isDone(r) && Rules.rpn(r) >= 100).length, next ? name(next) : '', next ? dueCell(next) : '', b.updated ? stamp(b.updated) : '']);
    }

    const summary = {
      name: L('Summary'),
      pre: [[many ? L('P-FR projects') : boards[0].name], [L('Exported on {d}', { d: U.fmtDT(Date.now()) })], []],
      cols: [{ h: L('Project'), w: 30 }, { h: L('Cards'), w: 8 }, { h: L('Open actions'), w: 12 }, { h: L('Overdue'), w: 10 }, { h: L('Open issues'), w: 12 },
        { h: L('Risks with RPN ≥ 100'), w: 14 }, { h: L('Next milestone'), w: 28 }, { h: L('Milestone date'), w: 14 }, { h: L('Last changed'), w: 17 }],
      rows: sum,
    };
    const order = ['task', 'issue', 'risk', 'milestone', 'objective', 'kpi', 'kpiRead', 'part', 'check', 'reminder', 'log', 'note', 'files', 'links'];
    return [summary, ...order.map((k) => out[k]).filter((s) => s && s.rows.length)];
  }

  async function exportProjects(boardIds) {
    const sheets = await projectSheets(boardIds);
    const names = boardIds.map((id) => (Store.board(id) || {}).name).filter(Boolean);
    const file = `${Zip.clean(boardIds.length === 1 ? names[0] : L('P-FR projects'))} ${U.todayStr()}.xlsx`;
    await save(file, await build(sheets));
  }

  // A plain list of cards (the Actions view) as one sheet
  async function exportList(list, title) {
    const cols = [{ h: L('Project'), w: 22 }, { h: L('No.'), w: 10 }, { h: L('Type'), w: 12 }, { h: L('Title'), w: 40 }, { h: L('Owner'), w: 18 }, { h: L('Due date'), w: 12 }, { h: L('Days late'), w: 10 },
      { h: L('Status'), w: 14 }, { h: L('Priority/Severity'), w: 14 }, { h: L('Part no'), w: 14 }, { h: L('Line'), w: 12 }, { h: L('Description'), w: 50 }, { h: L('Created'), w: 16 }, { h: L('Completed'), w: 16 }];
    const rows = list.map((it) => [(Store.board(it.boardId) || {}).name, code(it), TYPES[it.type].label, it.title || '', it.owner, dueCell(it), lateDays(it), L(Rules.statusOf(it)),
      it.type === 'issue' ? L(it.severity || '') : it.type === 'risk' ? Rules.rpn(it) : L(it.priority || ''), it.partNo, it.line, txt(it.body), stamp(it.created), doneOn(it)]);
    await save(`${Zip.clean(title)} ${U.todayStr()}.xlsx`, await build([{ name: title, cols, rows }]));
  }

  // Ask where to save (Chrome / Edge / P-FR.exe); otherwise a normal download
  async function save(name, blob) {
    if (window.showSaveFilePicker) {
      let fh;
      try { fh = await window.showSaveFilePicker({ suggestedName: name, id: 'pfr-xlsx', types: [{ description: L('Excel workbook'), accept: { 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': ['.xlsx'] } }] }); }
      catch (e) { if (e && e.name === 'AbortError') return; fh = null; }
      if (fh) {
        const w = await fh.createWritable(); await w.write(blob); await w.close();
        toast(L('Saved {name}', { name: fh.name }));
        return;
      }
    }
    U.download(name, blob);
  }

  return { build, projectSheets, exportProjects, exportList };
})();
