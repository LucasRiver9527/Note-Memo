/* Only clipboard suggestions are heuristic. Explicit selections may always
   be split into lines. Never look up a URL or parse clipboard HTML here. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.TaskText = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const bullet = /^(?:[-+*·]\s+|[•◦▪‣●]|(?:\d{1,3}|[一二三四五六七八九十]+)(?:[.)．]\s+|、)|[（(](?:\d{1,3}|[一二三四五六七八九十]+)[）)])/u;
  const checked = /^(?:\[[xX ]\]|[☐☑☒✅])\s*/u;
  function parse(line) {
    let text = line.trim();
    const prefix = text.match(bullet);
    if (prefix) text = text.slice(prefix[0].length).trim();
    const check = text.match(checked);
    if (check) text = text.slice(check[0].length).trim();
    if (!text) return { text:line.trim(), done:false, marked:false };
    return { text, done:!!check && /[xX☑☒✅]/u.test(check[0]), marked:!!(check || prefix) };
  }
  function entries(value) {
    return value.split(/\r\n?|\n/).filter(line => line.trim()).map(parse);
  }
  function items(value) {
    return entries(value).map(({text,done}) => ({text,done}));
  }
  function recognize(value) {
    if (!value || value.length > 8192 || /[\t\0]|\x60{3}|\[\[(?:file|img|table):/i.test(value)) return '';
    const text = value.trim();
    if (/^(?:https?:\/\/|www\.)[^\s<>"']+$/i.test(text)) {
      try {
        const url = new URL(/^www\./i.test(text) ? 'https://' + text : text);
        return url.hostname && !url.username && !url.password ? 'link' : '';
      } catch { return ''; }
    }
    if (/^(?:[-*+] )?(?:\[[xX ]\]|[☐☑☒✅])\s*\S[^\r\n]*$/u.test(text)) return 'list';
    const rows = entries(text);
    if (rows.length < 2 || rows.length > 80) return '';
    if (rows.every(r => r.marked)) return 'list';
    // Avoid prose, mixed headings, code, blank paragraphs and ambiguous markup.
    if (rows.some(r => r.marked || r.text.length > 46 || /[。！？；;{}<>]|[.!?:：]$/.test(r.text)) ||
        /\n\s*\n/.test(text.replace(/\r\n?/g, '\n'))) return '';
    return 'list';
  }
  function lineCount(value) {
    return value.split(/\r\n?|\n/).filter(line => line.trim()).length;
  }
  return {items, recognize, lineCount};
});
