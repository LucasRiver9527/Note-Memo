/* The outline lives outside the editing host. Only the read-only preview
   receives heading markup, so typing, IME and native undo keep their DOM. */
const DocReading = (() => {
  const preference = 'note-memo.doc.readTime';
  const byContent = new WeakMap();

  function sectionAt(sections, top) {
    let lo = -1, hi = sections.length;
    while (lo + 1 < hi) {
      const mid = (lo + hi) >> 1;
      if (sections[mid].range.getBoundingClientRect().top <= top) lo = mid;
      else hi = mid;
    }
    return lo;
  }

  // The cover and headings change height on preview. Keep the same section
  // relative to the toolbar, falling back to the scroll offset for plain notes.
  function bookmark() {
    const canvas = $('#canvas');
    const scroll = canvas.scrollTop;
    const sections = byContent.get($('#docContent')) || [];
    const edge = () => $('.doc-toolbar').getBoundingClientRect().bottom;
    const index = scroll ? sectionAt(sections, edge() + 40) : -1;
    const offset = index < 0 ? 0 : sections[index].range.getBoundingClientRect().top - edge();
    return () => {
      const anchor = byContent.get($('#docContent'))?.[index];
      canvas.scrollTop = anchor ? canvas.scrollTop + anchor.range.getBoundingClientRect().top - edge() - offset : scroll;
    };
  }

  function bindFocus(active) {
    const button = $('#btnDocWriting');
    const list = $('#docList');
    function set(on) {
      button.setAttribute('aria-pressed', String(on));
      button.title = t(on ? 'doc_exit_focus' : 'doc_focus');
      button.setAttribute('aria-label', button.title);
      if (button.hasAttribute('data-tip-text')) button.dataset.tipText = button.title;
    }
    set(active);
    button.onclick = () => set(button.getAttribute('aria-pressed') !== 'true');
    const escape = event => {
      if (event.key !== 'Escape' || event.defaultPrevented || TextEditing.isComposing(event) ||
          list.querySelector(':popover-open, #docFind:not([hidden])') ||
          button.getAttribute('aria-pressed') !== 'true') return;
      event.preventDefault();
      set(false);
    };
    list.onkeydown = escape;
  }

  function collect(markdown) {
    const sections = [];
    let fence = '';
    // Reuse the find scanner's line breaks and inline text offsets. A pasted
    // text node can also contain literal newlines instead of <br> elements.
    function line(text, spans) {
      if (!markdown || (!fence && !/[#`~]/.test(text))) return;
      if (spans[0].node.parentElement.closest('table,.note-table-block,.file-link')) return;
      let i = 0;
      for (const row of text.matchAll(/^.*$/gm)) {
        const marker = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(row[0]);
        if (marker && !fence) { fence = marker[1]; continue; }
        if (fence) {
          if (marker && marker[1].startsWith(fence) && !marker[2].trim()) fence = '';
          continue;
        }
        const match = /^( {0,3}(#{1,6})[^\S\r\n]+)(.+)$/.exec(row[0]);
        if (!match || !match[3].trim()) continue;
        const start = row.index, end = start + row[0].length;
        const range = new Range();
        while (spans[i + 1]?.offset <= start) i++;
        range.setStart(spans[i].node, start - spans[i].offset);
        while (spans[i + 1]?.offset < end) i++;
        range.setEnd(spans[i].node, end - spans[i].offset);
        sections.push({ level: match[2].length, label: match[3].trim(), prefix: match[1].length, range });
      }
    }
    return { line, sections };
  }

  function preview(section) {
    const { range, level } = section;
    const heading = document.createElement('span');
    heading.setAttribute('role', 'heading');
    heading.setAttribute('aria-level', level);
    // Include complete trailing inline wrappers, otherwise extractContents()
    // leaves an empty copy of the last bold, highlight or link in the line.
    let end = range.endContainer;
    if (end instanceof Text && range.endOffset === end.length) {
      while (!end.nextSibling && end.parentElement?.matches('b,strong,span,a') &&
             !end.parentElement.contains(range.startContainer)) {
        end = end.parentElement;
        range.setEndAfter(end);
      }
    }
    heading.append(range.extractContents());
    const walker = document.createTreeWalker(heading, NodeFilter.SHOW_TEXT);
    let remaining = section.prefix;
    while (remaining && walker.nextNode()) {
      const node = /** @type {Text} */ (walker.currentNode);
      const length = Math.min(remaining, node.length);
      node.deleteData(0, length);
      remaining -= length;
    }
    range.insertNode(heading);
    range.selectNodeContents(heading);
  }

  function bind(content, signal) {
    const canvas = $('#canvas');
    const toolbar = $('.doc-toolbar');
    const trigger = $('#btnDocOutline');
    const time = $('#docReadTime');
    const toggle = $('#btnDocReadTime');
    let showTime = true;
    try { showTime = localStorage.getItem(preference) !== 'off'; } catch {}
    const nav = document.createElement('nav');
    nav.id = 'docOutline';
    nav.setAttribute('aria-label', t('doc_outline'));
    const label = document.createElement('div');
    label.textContent = t('doc_outline');
    const links = document.createElement('div');
    nav.append(label, links);
    toolbar.append(nav);
    trigger.setAttribute('aria-controls', nav.id);
    let sections = [], current = -1, frame = 0, decorated = false;
    let rail = false, folded = false;
    const compact = () => !rail;
    const open = () => trigger.getAttribute('aria-expanded') === 'true';
    function menu(on) {
      nav.classList.toggle('open', on);
      trigger.setAttribute('aria-expanded', String(on));
    }
    function layout() {
      const wide = getComputedStyle(toolbar).getPropertyValue('--doc-rail').trim() === '1';
      if (wide !== rail) {
        rail = wide;
        menu(rail && !folded);
      }
    }
    menu(false);
    layout();
    trigger.onclick = () => {
      menu(!open());
      if (rail) folded = !open();
      if (open()) {
        follow();
        const selected = links.querySelector('button[aria-current]');
        if (selected instanceof HTMLElement) selected.focus({ preventScroll: true });
      }
    };
    document.addEventListener('pointerdown', e => {
      if (compact() && open() && e.target instanceof Node && !nav.contains(e.target) && !trigger.contains(e.target)) menu(false);
    }, { signal });
    toolbar.addEventListener('keydown', e => {
      if (e.key === 'Escape' && compact() && open()) {
        e.preventDefault();
        menu(false);
        trigger.focus({ preventScroll: true });
      }
    });
    function select(index) {
      if (current === index) return;
      links.children[current]?.removeAttribute('aria-current');
      current = index;
      const link = /** @type {HTMLElement} */ (links.children[index]);
      link.setAttribute('aria-current', 'location');
      if (link.offsetTop < links.scrollTop) links.scrollTop = link.offsetTop;
      else if (link.offsetTop + link.offsetHeight > links.scrollTop + links.clientHeight)
        links.scrollTop = link.offsetTop + link.offsetHeight - links.clientHeight;
    }
    function follow() {
      frame = 0;
      if (!sections.length || !open()) return;
      const top = toolbar.getBoundingClientRect().bottom + 32;
      let lo = Math.max(0, sectionAt(sections, top));
      if (canvas.scrollTop && canvas.scrollTop + canvas.clientHeight >= canvas.scrollHeight - 1) lo = sections.length - 1;
      select(lo);
    }
    const schedule = () => { if (sections.length && !frame) frame = requestAnimationFrame(follow); };
    canvas.addEventListener('scroll', schedule, { signal, passive: true });
    const resize = new ResizeObserver(() => { layout(); schedule(); });
    resize.observe(content);
    resize.observe(toolbar);
    signal.addEventListener('abort', () => { cancelAnimationFrame(frame); resize.disconnect(); });
    links.onclick = e => {
      const item = /** @type {Element} */ (e.target).closest('button');
      if (!item) return;
      const index = Number(item.dataset.index);
      if (compact()) { menu(false); trigger.focus({ preventScroll: true }); }
      canvas.scrollTop += sections[index].range.getBoundingClientRect().top - toolbar.getBoundingClientRect().bottom - 22;
      select(index);
    };
    function paintTime() {
      toggle.setAttribute('aria-pressed', String(showTime));
      time.hidden = !showTime || !time.textContent;
    }
    toggle.onclick = () => {
      showTime = !showTime;
      try { localStorage.setItem(preference, showTime ? 'on' : 'off'); } catch {}
      paintTime();
    };
    function refresh(outline, count) {
      if (!outline) return;
      const next = outline.sections;
      if (!content.isContentEditable) {
        for (let i = next.length - 1; i >= 0; i--) preview(next[i]);
        decorated = true;
      }
      time.textContent = count ? t('doc_minutes').replace('{n}', String(Math.ceil(count / 400))) : '';
      paintTime();
      if (sections.length !== next.length || next.some((s, i) => s.label !== sections[i].label || s.level !== sections[i].level)) {
        const base = next.reduce((min, s) => Math.min(min, s.level), 6);
        links.replaceChildren(...next.map((s, index) => {
          const link = document.createElement('button');
          link.dataset.index = String(index);
          link.textContent = link.title = s.label;
          link.style.paddingInlineStart = (12 + 10 * (s.level - base)) + 'px';
          return link;
        }));
        current = -1;
      }
      trigger.hidden = nav.hidden = !next.length;
      if (!next.length && compact()) menu(false);
      sections = next;
      byContent.set(content, sections);
      schedule();
    }
    return { beginScan: () => decorated ? null : collect(state.settings.markdown !== false), refresh };
  }
  // Only touch the read-only DOM. Keep editable hosts, legacy ink anchors
  // and the shared rich text cache unchanged.
  function cardPreview(card, note) {
    if (!(note.preview || note.contentLocked) || note.type === 'todo' ||
        (note.ink?.length && note.inkLayout !== 'paper')) return;
    const content = card.querySelector('.note-content.note-preview');
    if (!content) return;
    const lead = content.firstChild;
    if (lead?.nodeType === Node.ELEMENT_NODE && lead.matches('.inline-img') &&
        (card.querySelector('.memo-photo') || lead.matches('.cover-source'))) {
      const next = lead.nextSibling;
      if (next instanceof Text) next.data = next.data.replace(/^\r?\n/, '');
      else if (next?.nodeName === 'BR') next.remove();
    }
    if (state.settings.markdown === false || !note.content?.includes('#')) return;
    const outline = collect(true);
    DocTools.scan(content, '', outline);
    for (const section of outline.sections.reverse()) preview(section);
  }
  return { bindFocus, bind, bookmark, cardPreview };
})();
