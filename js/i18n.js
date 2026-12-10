/* Language support. English text in the code is the key; TR holds the Turkish for each key.
   The language is kept in localStorage so it is known before anything renders. */
'use strict';

const LANG = (() => {
  try {
    const saved = localStorage.getItem('pfr-lang');
    if (saved === 'en' || saved === 'tr') return saved;
  } catch (e) { /* storage blocked */ }
  return String(navigator.language || '').toLowerCase().startsWith('tr') ? 'tr' : 'en';
})();
const LOCALE = LANG === 'tr' ? 'tr-TR' : undefined;
document.documentElement.lang = LANG;

const TR = {};

/* L('Added {n} files', { n: 3 }) -> translated text with the values filled in */
function L(s, vars) {
  if (s == null || s === '') return s;
  // "Open|verb": text after | only tells translators which meaning is meant
  let out = s.includes('|') ? s.slice(0, s.indexOf('|')) : s;
  if (LANG === 'tr') {
    if (Object.prototype.hasOwnProperty.call(TR, s)) out = TR[s];
    else L.missing.add(s);
  }
  return vars ? out.replace(/\{(\w+)\}/g, (m, k) => (vars[k] != null ? vars[k] : m)) : out;
}
L.missing = new Set();
L.setLang = (lang) => { try { localStorage.setItem('pfr-lang', lang); } catch (e) { /* ignore */ } location.reload(); };
/* Translate if the text is a known key, otherwise return it untouched (for labels that may be user text). */
L.maybe = (s) => (LANG === 'tr' && s && Object.prototype.hasOwnProperty.call(TR, s) ? TR[s] : s);
