/* Monochrome line icons (16×16, drawn with currentColor). Replaces emoji throughout the UI. */
'use strict';

const ICONS = {
  objective: '<circle cx="8" cy="8" r="6"/><circle cx="8" cy="8" r="2.75"/>',
  milestone: '<path d="M8 1.75 14.25 8 8 14.25 1.75 8z"/>',
  task: '<rect x="2.25" y="2.25" width="11.5" height="11.5"/><path d="M5 8.25 7 10.25 11 5.75"/>',
  reminder: '<circle cx="8" cy="8.75" r="5.25"/><path d="M8 5.75v3l2 1.25M2.5 3.25l1.5-1.25M13.5 3.25 12 2"/>',
  note: '<path d="M2.75 2.25h10.5v7.5l-4 4h-6.5z"/><path d="M9.25 13.75v-4h4"/>',
  issue: '<path d="M8 2.25 14.25 13.5H1.75z"/><path d="M8 6.5v3.25M8 11.25v.75"/>',
  risk: '<path d="M8 1.75 13.25 3.75v4c0 3.25-2.25 5.25-5.25 6.25-3-1-5.25-3-5.25-6.25v-4z"/>',
  kpi: '<path d="M2.25 2v11.75H14"/><path d="M4.75 10.5 7.25 7.5l2.25 2 3.5-4.75"/>',
  checklist: '<path d="M2 4.25 3.25 5.5 5.5 3M2 9.25l1.25 1.25L5.5 8M7.5 4.5H14M7.5 9.5H14M7.5 13.5H14M2.25 13.5h2.5"/>',
  log: '<rect x="2.75" y="1.75" width="10.5" height="12.5"/><path d="M5.25 5h5.5M5.25 8h5.5M5.25 11h3.5"/>',
  part: '<path d="M8 1.75 14 4.75v6.5L8 14.25 2 11.25v-6.5z"/><path d="M2 4.75 8 7.75l6-3M8 7.75v6.5"/>',
  file: '<path d="M3.25 1.75h6.25l3.25 3.25v9.25h-9.5z"/><path d="M9.5 1.75V5h3.25"/>',
  image: '<rect x="1.75" y="2.75" width="12.5" height="10.5"/><path d="M1.75 11 5.25 7.5l3 3 2-2 4 4"/><circle cx="10.75" cy="5.75" r="1"/>',
  frame: '<path d="M1.75 1.75h12.5v12.5H1.75z" stroke-dasharray="2.2 1.6"/>',
  home: '<path d="M2 7.5 8 2.5l6 5"/><path d="M3.5 6.5v7.25h9V6.5"/>',
  search: '<circle cx="7" cy="7" r="4.5"/><path d="m10.25 10.25 3.75 3.75"/>',
  bell: '<path d="M4 11V7a4 4 0 0 1 8 0v4l1.25 1.5H2.75z"/><path d="M6.5 14.25h3"/>',
  undo: '<path d="M5 3.75 2 6.75l3 3"/><path d="M2 6.75h7.25a3.5 3.5 0 0 1 0 7H6.5"/>',
  redo: '<path d="m11 3.75 3 3-3 3"/><path d="M14 6.75H6.75a3.5 3.5 0 0 0 0 7H9.5"/>',
  more: '<circle cx="3.5" cy="8" r=".9" fill="currentColor" stroke="none"/><circle cx="8" cy="8" r=".9" fill="currentColor" stroke="none"/><circle cx="12.5" cy="8" r=".9" fill="currentColor" stroke="none"/>',
  sun: '<circle cx="8" cy="8" r="3"/><path d="M8 1.25v1.75M8 13v1.75M1.25 8H3M13 8h1.75M3.25 3.25l1.25 1.25M11.5 11.5l1.25 1.25M3.25 12.75l1.25-1.25M11.5 4.5l1.25-1.25"/>',
  moon: '<path d="M13.25 10A5.75 5.75 0 0 1 6 2.75 5.75 5.75 0 1 0 13.25 10z"/>',
  print: '<path d="M4.25 6V1.75h7.5V6"/><path d="M4.25 12H1.75V6h12.5v6h-2.5"/><path d="M4.25 9.25h7.5v5h-7.5z"/>',
  close: '<path d="m3.5 3.5 9 9M12.5 3.5l-9 9"/>',
  refresh: '<path d="M13.25 8a5.25 5.25 0 1 1-1.6-3.77"/><path d="M13.5 2.25v3h-3"/>',
  up: '<path d="M8 13.25V3M4 7l4-4 4 4"/>',
  edit: '<path d="M10.5 2.5 13.5 5.5 5.75 13.25H2.75v-3z"/><path d="M9 4l3 3"/>',
  trash: '<path d="M2.75 4.25h10.5M6.25 4.25V2.5h3.5v1.75M4.25 4.25l.6 9.25h6.3l.6-9.25"/>',
  external: '<path d="M9.25 2.75h4v4M13.25 2.75 7.5 8.5"/><path d="M11.75 9.5v3.75h-9v-9H6.5"/>',
  newfolder: '<path d="M1.75 3.25h4.5l1.5 1.75h6.5v8H1.75z"/><path d="M8 7.25v4M6 9.25h4"/>',
  folder: '<path d="M1.5 3.5h4.5l1.5 1.5h7v8h-13z"/>',
  upload: '<path d="M8 11V2.5M4.75 5.75 8 2.5l3.25 3.25M2.5 10.5v3h11v-3"/>',
  download: '<path d="M8 2.5V11M4.75 7.75 8 11l3.25-3.25M2.5 10.5v3h11v-3"/>',
  plus: '<path d="M8 3v10M3 8h10"/>',
  minus: '<path d="M3 8h10"/>',
  fit: '<path d="M2 6V2h4M10 2h4v4M14 10v4h-4M6 14H2v-4"/>',
  check: '<path d="m3 8.5 3.25 3.25L13 4.75"/>',
  chevron: '<path d="m4.5 6 3.5 3.5L11.5 6"/>',
  link: '<path d="M6.5 9.5 9.5 6.5"/><path d="M7 4.5 8.5 3a2.5 2.5 0 0 1 3.5 3.5L10.5 8M9 11.5 7.5 13A2.5 2.5 0 0 1 4 9.5L5.5 8"/>',
  grid: '<path d="M2 2h5v5H2zM9 2h5v5H9zM2 9h5v5H2zM9 9h5v5H9z"/>',
  list: '<path d="M2 3.5h12M2 8h12M2 12.5h12"/>',
  timeline: '<path d="M2 3.5h7M5 8h7M3.5 12.5h9"/>',
  dashboard: '<path d="M2 2h5v7H2zM9 2h5v4H9zM9 8h5v6H9zM2 11h5v3H2z"/>',
  help: '<circle cx="8" cy="8" r="6"/><path d="M6.25 6.25a1.75 1.75 0 1 1 2.5 1.6c-.5.25-.75.6-.75 1.15v.5M8 11.25v.5"/>',
};

U.icon = (name, cls = '') => {
  const body = ICONS[name];
  if (!body) return '';
  return `<svg class="ic ${cls}" viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="square" stroke-linejoin="miter" aria-hidden="true">${body}</svg>`;
};

/* Short uppercase file-type label (PDF, DOCX, XLSX…) used instead of file emoji. */
U.extLabel = (name = '', type = '') => {
  const ext = (String(name).split('.').length > 1 ? String(name).split('.').pop() : '').toUpperCase();
  if (ext && ext.length <= 5) return ext;
  if (/pdf/.test(type)) return 'PDF';
  if (/^image\//.test(type)) return 'IMG';
  if (/^video\//.test(type)) return 'VID';
  return 'FILE';
};
