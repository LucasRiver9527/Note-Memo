/* One selection toolbar for the whole canvas. Keep the native editing host
   focused so these buttons share the editor's selection, input and undo path. */
function bindSelectionTools() {
  const tools = $('#selectionTools');
  const canvas = $('#canvas');
  const board = $('#board');
  const bold = $('[data-format="bold"]', tools);
  const highlight = $('[data-format="highlight"]', tools);
  let selecting = false;
  let frame = 0;

  function hide() {
    if (frame) cancelAnimationFrame(frame);
    frame = 0;
    if (!tools.classList.contains('hidden')) tools.classList.add('hidden');
  }

  function selection() {
    const editor = document.activeElement;
    if (!editor?.matches('#board .note-body > .note-content[contenteditable=true], #docContent[contenteditable=true]') ||
        selecting || dataReadonly || multiSelect || state.settings.markdown === false ||
        TextEditing.composingIn(editor) || canvas.classList.contains('canvas-drawing') ||
        board.classList.contains('canvas-linking') || tools.inert || !editor.offsetWidth) return;
    const range = TextEditing.selectionWithin(editor);
    if (!range || range.collapsed) return;
    // Embedded controls own their own shortcuts and undo stacks.
    for (const node of editor.querySelectorAll('.note-table-block, .inline-img, .file-link')) {
      if (range.intersectsNode(node)) return;
    }
    return { editor, range };
  }

  function show() {
    frame = 0;
    const current = selection();
    if (!current) return hide();
    const { editor, range } = current;
    const bounds = range.getBoundingClientRect();
    const body = editor.parentElement.getBoundingClientRect();
    const viewport = canvas.getBoundingClientRect();
    const left = Math.max(bounds.left, viewport.left, body.left);
    const right = Math.min(bounds.right, viewport.right, body.right);
    const ceiling = editor.id === 'docContent' ? $('.doc-toolbar').getBoundingClientRect().bottom : viewport.top;
    const top = Math.max(bounds.top, ceiling, body.top);
    const bottom = Math.min(bounds.bottom, viewport.bottom, body.bottom);
    if (right <= left || bottom <= top) return hide();

    bold.setAttribute('aria-pressed', String(document.queryCommandState('bold')));
    highlight.setAttribute('aria-pressed', String(TextEditing.selectionHasHighlight(editor)));
    tools.classList.remove('hidden');
    const origin = tools.offsetParent.getBoundingClientRect();
    const width = tools.offsetWidth;
    const height = tools.offsetHeight;
    const note = editor.closest('.note');
    const x = Math.max(viewport.left + 6, Math.min((left + right - width) / 2, viewport.right - width - 6));
    const above = top - height - 6;
    if (editor.id === 'docContent') {
      const y = above >= ceiling ? above : bottom + 6;
      if (y + height > viewport.bottom) return hide();
      tools.style.left = Math.round(x - origin.left) + 'px';
      tools.style.top = Math.round(y - origin.top) + 'px';
      return;
    }
    const card = note.getBoundingClientRect();
    const mid = Math.max(viewport.top + 3, (top + bottom - height) / 2);
    const sides = [card.left - width - 6, card.right + 6];
    if (left - card.left > card.right - right) sides.reverse();
    // Keep the first line's title readable. In a tight cluster, fall back below
    // the selection inside the current card, never across another card.
    const choices = [
      [x, above >= body.top ? above : card.top - height - 3],
      ...sides.map(start => [start, mid]),
      [x, bottom + 6]
    ].filter(([l, t]) => l >= viewport.left + 3 && l + width <= viewport.left + canvas.clientWidth - 3 &&
      t >= viewport.top && t + height <= viewport.top + canvas.clientHeight)
      .map(([x, y]) => ({x, y, w:width, h:height}));
    const position = freeBoardToolSpace(note, choices, 2);
    if (!position) return hide();
    tools.style.left = Math.round(position.x - origin.left) + 'px';
    tools.style.top = Math.round(position.y - origin.top) + 'px';
  }

  function schedule() {
    if (!frame) frame = requestAnimationFrame(show);
  }

  tools.addEventListener('pointerdown', event => event.preventDefault());
  tools.addEventListener('click', event => {
    const action = event.target.closest('button')?.dataset.format;
    const current = selection();
    if (!current) return hide();
    if (action === 'bold') toggleBold(current.editor);
    if (action === 'highlight') toggleHighlight(current.editor);
    schedule();
  });
  document.addEventListener('selectionchange', () => {
    if (selecting || document.getSelection()?.isCollapsed) return hide();
    if (board.contains(document.activeElement) || document.activeElement?.id === 'docContent') schedule();
    else hide();
  });
  document.addEventListener('pointerdown', event => {
    if (tools.contains(event.target)) return;
    hide();
    selecting = event.button === 0 && !!event.target.closest?.('#board .note-content, #docContent');
  }, true);
  document.addEventListener('pointerup', () => {
    if (!selecting) return;
    selecting = false;
    schedule();
  }, true);
  const cancel = () => { selecting = false; hide(); };
  document.addEventListener('pointercancel', cancel, true);
  canvas.addEventListener('focusout', cancel);
  canvas.addEventListener('compositionstart', cancel);
  canvas.addEventListener('keydown', event => {
    if (event.key === 'Escape' && !event.isComposing) hide();
  });
  canvas.addEventListener('scroll', hide, true);
  canvas.addEventListener('wheel', hide, { passive: true });
  window.addEventListener('resize', hide);
  window.addEventListener('blur', cancel);
}
