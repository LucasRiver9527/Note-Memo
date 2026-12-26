/* One strip for canvas and document text. Pointer and keyboard actions
   leave the browser's editing host, selection and IME in charge. */
function bindSelectionTools() {
  const tools = $('#selectionTools');
  const canvas = $('#canvas');
  const board = $('#board');
  const bold = $('[data-format="bold"]', tools);
  const highlight = $('[data-format="highlight"]', tools);
  const todo = $('[data-capture="todo"]', tools);
  const sourceOf = editor => editor.id === 'docContent' ? state.notes.find(n => n.id === docNoteId)
    : editor.closest('.note')?.__boundNote;
  let selecting = false;
  let frame = 0;
  let paste = null;
  let choice = null;
  let recent = null;
  let revision = 0;

  function hide() {
    if (frame) cancelAnimationFrame(frame);
    frame = 0;
    paste = null;
    choose(null);
    if (!tools.classList.contains('hidden')) tools.classList.add('hidden');
  }

  function selection() {
    const editor = document.activeElement;
    if (!editor?.matches('#board .note-body > .note-content[contenteditable=true], #docContent[contenteditable=true]') ||
        selecting || dataReadonly || multiSelect || TextEditing.composingIn(editor) || !editor.offsetWidth ||
        canvas.classList.contains('canvas-drawing') || board.classList.contains('canvas-linking') || tools.inert) return;
    const range = TextEditing.selectionWithin(editor);
    if (!range || (!paste && (range.collapsed || state.settings.markdown === false))) return;
    if (paste && (paste.editor !== editor || !sameRange(range, paste.range))) return;
    for (const node of editor.querySelectorAll('.note-table-block, .inline-img, .file-link')) {
      if (range.intersectsNode(node)) return;
    }
    return { editor, range, source:sourceOf(editor) };
  }

  function sameRange(a,b) {
    return a && b && a.startContainer === b.startContainer && a.endContainer === b.endContainer &&
      a.startOffset === b.startOffset && a.endOffset === b.endOffset;
  }

  function canLink(source) {
    return source && !source.archived && !source.contentLocked && !source.preview && !source.desktopPin;
  }

  function place(editor, range) {
    const body = editor.parentElement.getBoundingClientRect();
    let bounds = range.getBoundingClientRect();
    if (!bounds.height && range.collapsed) {
      const box = editor.getBoundingClientRect();
      bounds = { left:box.left, right:box.left+1, top:box.top, bottom:box.top+24 };
    }
    const viewport = canvas.getBoundingClientRect();
    const left = Math.max(bounds.left, viewport.left, body.left);
    const right = Math.min(bounds.right, viewport.right, body.right);
    const ceiling = editor.id === 'docContent' ? $('.doc-toolbar').getBoundingClientRect().bottom : viewport.top;
    const top = Math.max(bounds.top, ceiling, body.top);
    const bottom = Math.min(bounds.bottom, viewport.bottom, body.bottom);
    if (right < left || bottom <= top) return false;
    const origin = tools.offsetParent.getBoundingClientRect();
    const note = editor.closest('.note');
    const card = note?.getBoundingClientRect();
    const snug = card && card.top-ceiling >= 33 && card.top-ceiling < 44;
    tools.classList.toggle('snug', !!snug);
    for (const compact of [false, true]) {
      tools.classList.toggle('compact', compact);
      const w = tools.offsetWidth, h = tools.offsetHeight;
      const end = viewport.left + canvas.clientWidth;
      const start = card && w <= card.width-12 ? card.left+6 : viewport.left+6;
      const x = Math.max(viewport.left+6, Math.min(Math.max(start, (left+right-w)/2), end-w-6));
      const above = top - h - 7;
      const mid = Math.max(ceiling + 3, (top + bottom - h) / 2);
      const choices = [[x, card && above < body.top ? card.top - h - (snug ? 3 : 5) : above]];
      if (card) {
        // Try the gutter (including compact controls) before covering the
        // following paragraph in a short card.
        choices.push([card.right + 6, mid], [card.left - w - 6, mid]);
        if (compact || paste) choices.push([x, bottom + 7]);
      } else choices.push([x, bottom + 7], [right + 6, mid], [left - w - 6, mid]);
      const valid = choices.filter(([a,b]) => a >= viewport.left + 3 && a + w <= end - 3 &&
        b >= ceiling && b + h <= viewport.top + canvas.clientHeight)
        .map(([x,y]) => ({x,y,w,h}));
      const position = card ? freeBoardToolSpace(note, valid, 2) : valid[0];
      if (!position) continue;
      tools.style.left = Math.round(position.x - origin.left) + 'px';
      tools.style.top = Math.round(position.y - origin.top) + 'px';
      return true;
    }
    return false;
  }

  function show() {
    frame = 0;
    const current = selection();
    if (!current) return hide();
    const { editor, range, source } = current;
    const text = paste ? paste.text : document.getSelection().toString();
    const count = canLink(source) ? TaskText.lineCount(text) : 0;
    bold.setAttribute('aria-pressed', String(document.queryCommandState('bold')));
    highlight.setAttribute('aria-pressed', String(TextEditing.selectionHasHighlight(editor)));
    tools.classList.toggle('pasting', !!paste);
    tools.classList.toggle('format-only', !count);
    tools.classList.toggle('link-only', paste?.kind === 'link');
    tools.setAttribute('aria-description', t('text_shortcuts'));
    $('span', todo).textContent = t(count > 1 ? 'text_list' : 'text_one');
    $('small', todo).textContent = count > 1 ? String(count) : '';
    todo.setAttribute('aria-label', t('text_list_hint') + (count > 1 ? ' · ' + count : ''));
    tools.classList.remove('hidden');
    if (!place(editor, range)) return hide();
    return true;
  }

  function schedule() {
    if (!frame) frame = requestAnimationFrame(show);
  }

  function choose(button) {
    choice?.classList.remove('chosen');
    choice = button;
    choice?.classList.add('chosen');
  }

  function apply(button) {
    const current = selection();
    if (!current || !button?.offsetWidth) return hide();
    const { editor, source, range } = current;
    if (button === bold || button === highlight) {
      if (button === bold) toggleBold(editor);
      else toggleHighlight(editor);
      schedule();
      return;
    }
    const kind = button.dataset.capture;
    const value = paste?.text ?? document.getSelection().toString();
    hide();
    if (kind === 'paste') return TextEditing.insertText(editor, value, { range });
    if (!['todo','note'].includes(kind) || !canLink(source) || !value.trim() || !state.notes.includes(source)) return;
    const note = createLinkedNote(source, kind, null, { editor, text:value });
    if (note) recent = { editor, snapshot:UndoHistory.stacks().undoStack.at(-1) };
  }

  // The original clipboard path is shared by board, memo and document.
  // Only an explicit choice can change a recognized paste into a new note.
  canvas.addEventListener('paste', async event => {
    if (event.defaultPrevented) return;
    const editor = event.target.closest?.('.note-content[contenteditable=true],#docContent[contenteditable=true]');
    if (!editor) return;
    event.preventDefault();
    const memo = editor.closest('.memo-row');
    const source = memo ? state.notes.find(n => n.id === memo.dataset.id) : sourceOf(editor);
    if (!source || dataReadonly || source.contentLocked || source.preview || TextEditing.composingIn(editor)) return;
    const cd = event.clipboardData;
    const text = cd?.getData('text/plain');
    const image = Array.from(cd?.items || []).some(it => it.type.startsWith('image'));
    const range = TextEditing.selectionWithin(editor);
    const version = ++revision;
    hide();
    if (copiedImage) return insertImageReferenceAtCursor(source, copiedImage.src, copiedImage.w);
    const files = await window.api.readClipboardFiles();
    if (version !== revision || !editor.isConnected || dataReadonly || source.contentLocked ||
        !state.notes.includes(source) || TextEditing.composingIn(editor)) return;
    if (files?.length) return insertPastedFilesAtCursor(source, files);
    if (image) return handleImagePaste(cd, source);
    if (!text || !range || !sameRange(range, TextEditing.selectionWithin(editor))) return;
    if (!tools.offerPaste(editor, text, range)) TextEditing.insertText(editor, text, { range });
  });

  // The context menu has already resolved files and images when it reaches
  // this entry. Do not read the clipboard again or use a stale selection.
  tools.offerPaste = (editor, text, range) => {
    if (!editor?.isConnected || !range || !editor.contains(range.startContainer) ||
        !editor.contains(range.endContainer) || !canLink(sourceOf(editor)) ||
        dataReadonly || multiSelect || TextEditing.composingIn(editor)) return false;
    const kind = TaskText.recognize(text);
    if (!kind) return false;
    hide();
    if (editor !== document.activeElement) editor.focus({preventScroll:true});
    if (!sameRange(range, TextEditing.selectionWithin(editor))) {
      const selection = document.getSelection();
      selection.removeAllRanges();
      selection.addRange(range);
    }
    paste = { editor, range, text, kind };
    if (!show()) return false;
    choose($('[data-capture="paste"]', tools));
    return true;
  };

  tools.addEventListener('pointerdown', event => event.preventDefault());
  tools.addEventListener('click', event => apply(event.target.closest('button')));
  document.addEventListener('selectionchange', () => {
    if (paste) { if (!selection()) hide(); return; }
    if (selecting || document.getSelection()?.isCollapsed) return hide();
    if (board.contains(document.activeElement) || document.activeElement?.id === 'docContent') schedule();
    else hide();
  });
  document.addEventListener('pointerdown', event => {
    if (tools.contains(event.target)) return;
    recent = null;
    hide();
    selecting = event.button === 0 && !!event.target.closest?.('#board .note-content, #docContent');
  }, true);
  document.addEventListener('pointerup', () => {
    if (!selecting) return;
    selecting = false;
    schedule();
  }, true);
  const cancel = () => { revision++; selecting = false; recent = null; hide(); };
  document.addEventListener('pointercancel', cancel, true);
  canvas.addEventListener('focusout', cancel);
  canvas.addEventListener('compositionstart', cancel);
  canvas.addEventListener('beforeinput', cancel);
  canvas.addEventListener('keydown', event => {
    if (TextEditing.isComposing(event)) return;
    // Only the very next undo after a link is structural. Typing, moving or
    // changing focus hands Ctrl+Z straight back to the native editor.
    if (recent && !['Control','Meta','Shift','Alt'].includes(event.key)) {
      const last = recent;
      recent = null;
      if (last.editor === event.target && event.ctrlKey && !event.shiftKey && !event.altKey &&
          event.key.toLowerCase() === 'z' && last.snapshot === UndoHistory.stacks().undoStack.at(-1)) {
        event.preventDefault();
        event.stopPropagation();
        undo();
        return;
      }
    }
    if (tools.classList.contains('hidden')) return;
    const key = event.key;
    if (key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      hide();
      return;
    }
    const start = event.altKey && key === 'Enter';
    if (!choice && !start) return;
    if (key === 'Enter' && event.repeat) { event.preventDefault(); return; }
    const buttons = $$('button', tools).filter(b => b.offsetWidth);
    if (start) choose(todo.offsetWidth ? todo : buttons[0]);
    else if (key === 'Enter' || (key === ' ' && !paste)) apply(choice);
    else if (['ArrowLeft','ArrowRight','Tab'].includes(key)) {
      const step = key === 'ArrowLeft' || (key === 'Tab' && event.shiftKey) ? -1 : 1;
      choose(buttons[(buttons.indexOf(choice) + step + buttons.length) % buttons.length]);
    } else {
      if (!['Shift','Control','Meta','Alt'].includes(key)) hide();
      return;
    }
    event.preventDefault();
    event.stopPropagation();
  }, true);
  canvas.addEventListener('scroll', hide, true);
  canvas.addEventListener('wheel', hide, { passive:true });
  window.addEventListener('resize', hide);
  window.addEventListener('blur', cancel);
}
