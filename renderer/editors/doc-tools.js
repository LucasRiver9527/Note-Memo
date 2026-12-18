/* 文档内查找只读可见文本。CSS 高亮不插入 DOM，不改变编辑选区或富文本协议。 */
const DocTools = (() => {
  let dispose = () => {};

  /** @param {HTMLElement} content @param {string} query */
  function scan(content, query, outline) {
    /** @type {Range[]} */
    const hits = [];
    const pattern = query && new RegExp(query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'giu');
    let count = 0;
    let text = '';
    /** @type {{node: Text, offset: number}[]} */
    const spans = [];

    function flush() {
      if (!text) return;
      if (outline) outline.line(text, spans);
      // 按 Unicode 码点计数，避免为整篇长文生成字符数组。
      for (const _ of text.replace(/\s/g, '')) count++;
      if (pattern) {
        let i = 0;
        for (const match of text.matchAll(pattern)) {
          const end = match.index + match[0].length;
          while (spans[i + 1]?.offset <= match.index) i++;
          const range = new Range();
          range.setStart(spans[i].node, match.index - spans[i].offset);
          while (spans[i + 1]?.offset < end) i++;
          range.setEnd(spans[i].node, end - spans[i].offset);
          hits.push(range);
        }
      }
      spans.length = 0;
      text = '';
    }

    // 允许跨行内格式匹配。段落、图片、单元格和文件名各自划界。
    /** @param {Node} node */
    function walk(node) {
      if (node instanceof Text) {
        if ((pattern || outline) && node.length) spans.push({ node, offset: text.length });
        text += node.data;
        return;
      }
      if (!(node instanceof HTMLElement) || node.hidden || node.matches('button, input, .tbl-toolbar')) return;
      if (node.matches('br, .inline-img')) return flush();
      const boundary = node.matches('div, p, td, th, .tbl-t1, .tbl-t2, .file-link');
      if (boundary) flush();
      for (let child = node.firstChild; child; child = child.nextSibling) walk(child);
      if (boundary) flush();
    }
    walk(content);
    return { count, hits };
  }

  /** @param {HTMLElement} content */
  function bind(content) {
    const bar = $('#docFind');
    const input = /** @type {HTMLInputElement} */ ($('#docFindInput'));
    const canvas = $('#canvas');
    const toolbar = $('.doc-toolbar');
    const find = $('#btnDocFind');
    const previous = /** @type {HTMLButtonElement} */ ($('#btnDocPrevious'));
    const next = /** @type {HTMLButtonElement} */ ($('#btnDocNext'));
    const saved = $('#docSaved');
    const events = new AbortController();
    const { signal } = events;
    const reading = DocReading.bind(content, signal);
    let pending = false;
    let fade, refresh;
    let focus, selection;
    /** @type {Range[]} */
    let hits = [];
    let index = 0;

    function clear() {
      CSS.highlights.delete('doc-matches');
      CSS.highlights.delete('doc-current');
      hits = [];
    }

    function move(delta, scroll = true) {
      index = hits.length ? (index + delta + hits.length) % hits.length : 0;
      $('#docFindCount').textContent = input.value ? (hits.length ? (index + 1) + ' / ' + hits.length : '0 / 0') : '';
      previous.disabled = next.disabled = !hits.length;
      if (!hits.length) return;
      const current = new Highlight(hits[index]);
      current.priority = 1;
      CSS.highlights.set('doc-current', current);
      if (!scroll) return;
      const rect = hits[index].getBoundingClientRect();
      const top = toolbar.getBoundingClientRect().bottom + 10;
      const bottom = canvas.getBoundingClientRect().bottom - 10;
      if (rect.top < top || rect.bottom > bottom) canvas.scrollTop += rect.top - (top + bottom - rect.height) / 2;
    }

    function update(locate = false) {
      clearTimeout(refresh);
      clear();
      const outline = reading.beginScan();
      const result = scan(content, bar.hidden ? '' : input.value, outline);
      reading.refresh(outline, result.count);
      if (outline) $('#docChars').textContent = result.count.toLocaleString() + ' ' + t(result.count === 1 ? 'doc_chars_one' : 'doc_chars');
      if (bar.hidden) return;
      hits = result.hits;
      index = locate ? 0 : Math.max(0, Math.min(index, hits.length - 1));
      const matches = new Highlight();
      for (const hit of hits) matches.add(hit);
      CSS.highlights.set('doc-matches', matches);
      move(0, locate);
    }

    function open() {
      if (bar.hidden) {
        focus = document.activeElement;
        const sel = window.getSelection();
        selection = sel?.rangeCount && content.contains(sel.anchorNode) ? sel.getRangeAt(0).cloneRange() : null;
        bar.hidden = false;
        find.setAttribute('aria-expanded', 'true');
      }
      input.focus({ preventScroll: true });
      input.select();
      update(true);
    }

    function close() {
      bar.hidden = true;
      find.setAttribute('aria-expanded', 'false');
      clear();
      if (content.contains(document.activeElement)) return;
      const target = focus instanceof HTMLElement && focus.isConnected && focus !== document.body ? focus : find;
      target.focus({ preventScroll: true });
      if (target === content && selection && content.contains(selection.startContainer)) {
        const sel = window.getSelection();
        sel.removeAllRanges();
        sel.addRange(selection);
      }
    }

    // 工具栏按钮默认会在 mousedown 抢走焦点，导致尚未上屏的候选词提前提交。
    const guardComposition = event => {
      if (toolbar.contains(document.activeElement) || !TextEditing.composingIn(document.activeElement)) return;
      event.preventDefault();
      event.stopPropagation();
    };
    toolbar.addEventListener('mousedown', guardComposition, true);
    toolbar.addEventListener('click', guardComposition, true);
    find.setAttribute('aria-expanded', 'false');
    find.setAttribute('aria-controls', bar.id);
    find.addEventListener('mousedown', event => event.preventDefault());
    find.onclick = () => bar.hidden ? open() : close();
    $('#btnDocCloseFind').onclick = close;
    previous.onclick = () => move(-1);
    next.onclick = () => move(1);
    input.addEventListener('input', event => { if (!(event instanceof InputEvent && event.isComposing)) update(true); });
    window.addEventListener('keydown', event => {
      if (event.defaultPrevented || TextEditing.isComposing(event) || !find.getClientRects().length) return;
      if (event.ctrlKey && !event.shiftKey && !event.altKey && event.key.toLowerCase() === 'f') {
        if (event.target instanceof Element && event.target !== document.body && !event.target.closest('#workspaceContent, #docList')) return;
        event.preventDefault();
        open();
      } else if (!bar.hidden && event.key === 'Escape' && !toolbar.querySelector(':popover-open')) {
        if (!bar.contains(document.activeElement) && !content.contains(document.activeElement)) return;
        event.preventDefault();
        close();
      } else if (document.activeElement === input && ['Enter', 'ArrowDown', 'ArrowUp'].includes(event.key)) {
        event.preventDefault();
        move(event.key === 'ArrowUp' || (event.key === 'Enter' && event.shiftKey) ? -1 : 1);
      }
    }, { signal });

    // 只在内容变化后重算。查找框输入和工具栏状态均不触发正文保存。
    const observer = new MutationObserver(() => {
      clearTimeout(refresh);
      if (!TextEditing.composingIn(content)) refresh = window.setTimeout(update, 120);
    });
    content.addEventListener('compositionstart', () => clearTimeout(refresh));
    content.addEventListener('compositionend', () => {
      clearTimeout(refresh);
      refresh = window.setTimeout(update, 120);
    });
    $('.doc-editor').addEventListener('input', event => {
      if (event.target !== content && event.target !== $('#docTitle')) return;
      if (pending) return;
      pending = true;
      clearTimeout(fade);
      if (!saved.hidden) saved.hidden = true;
    });
    window.addEventListener('workspace-saved', () => {
      if (!pending) return;
      pending = false;
      saved.hidden = false;
      clearTimeout(fade);
      fade = window.setTimeout(() => { saved.hidden = true; }, 1800);
    }, { signal });
    dispose = () => {
      events.abort();
      observer.disconnect();
      clearTimeout(refresh);
      clearTimeout(fade);
      clear();
      dispose = () => {};
    };
    update();
    observer.observe(content, { subtree: true, characterData: true, childList: true });
  }
  return { bind, scan, dispose: () => dispose() };
})();
