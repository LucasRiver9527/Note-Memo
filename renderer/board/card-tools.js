/* Resolve all candidate positions in one pass, only when opening a strip.
   The gap also keeps its pointer bridge off neighbouring notes. */
function freeBoardToolSpace(card, choices, gap) {
  function exclude(other) {
    const box = other.getBoundingClientRect();
    for (let i = choices.length - 1; i >= 0; i--) {
      const {x, y, w, h} = choices[i];
      if (box.right > x - gap && box.left < x + w + gap &&
          box.bottom > y - gap && box.top < y + h + gap) choices.splice(i, 1);
    }
  }
  for (const other of boardEls.values()) {
    if (!choices.length) return;
    if (other !== card) exclude(other);
  }
  for (const panel of document.querySelectorAll('.board-float:not(.hidden)')) exclude(panel);
  for (const label of document.querySelectorAll('#canvasLinks .note-link-label')) {
    if (!choices.length) return;
    exclude(label);
  }
  return choices[0];
}

/* Float the existing controls, keeping focus, shortcuts and the user's tool
   selection. All measurements are viewport pixels, including on a zoomed board. */
function bindCardTools() {
  const canvas = $('#canvas');
  const board = $('#board');
  const gap = 6;
  let current = null;
  let leaveTimer;

  function dock() {
    clearTimeout(leaveTimer);
    if (!current) return;
    const { tools } = current;
    current = null;
    changes.disconnect();
    if (tools.matches(':popover-open')) tools.hidePopover();
    tools.removeAttribute('popover');
    tools.removeAttribute('data-side');
    tools.style.removeProperty('left');
    tools.style.removeProperty('top');
  }

  function place(card, tools) {
    const rect = card.getBoundingClientRect();
    const viewport = canvas.getBoundingClientRect();
    const left = viewport.left + gap, top = viewport.top + gap;
    const right = viewport.left + canvas.clientWidth - gap;
    const bottom = viewport.top + canvas.clientHeight - gap;
    const width = tools.offsetWidth, height = tools.offsetHeight;
    const x = Math.max(left, Math.min(right - width, rect.right - width));
    const y = Math.max(top, Math.min(bottom - width, rect.top));
    // Same button strip, rotated into a column when only side space is free.
    const choices = [
      {side:'above', x, y:rect.top - height - gap, w:width, h:height},
      {side:'below', x, y:rect.bottom + gap, w:width, h:height},
      {side:'right', x:rect.right + gap, y, w:height, h:width},
      {side:'left', x:rect.left - height - gap, y, w:height, h:width}
    ].filter(p => p.x >= left && p.y >= top && p.x+p.w <= right && p.y+p.h <= bottom);
    const position = freeBoardToolSpace(card, choices, gap);
    if (!position) {
      dock();
      // Reserve the inline row for a genuinely crowded card. Closing a
      // floating strip (e.g. to type) must not reopen it in the title bar.
      tools.setAttribute('data-inline', '');
      return;
    }
    tools.dataset.side = position.side;
    tools.style.left = position.x + 'px';
    tools.style.top = position.y + 'px';
  }

  board.addEventListener('pointerover', event => {
    const card = event.target.closest('.note');
    if (!card || event.buttons || event.pointerType === 'touch') return;
    if (current?.card === card) {
      clearTimeout(leaveTimer);
      return;
    }
    if (card.contains(event.relatedTarget)) return;
    dock();
    if (multiSelect || canvas.classList.contains('canvas-drawing') || board.classList.contains('canvas-linking') ||
        card.matches('.dragging,:has(.note-title:focus)') || event.target.closest('.note-tools,.zoom-preview') ||
        document.querySelector('.ctx-menu,.color-pop,#selectionTools:not(.hidden)')) return;
    const tools = card.querySelector('.note-tools.compact-tools');
    if (!tools || tools.matches(':focus-within') || !tools.querySelector('.compact-quick-tools button')) return;
    current = { card, tools, x:canvas.scrollLeft, y:canvas.scrollTop };
    tools.popover = 'manual';
    tools.showPopover();
    changes.observe(board, { childList:true, attributes:true, attributeFilter:['style','class'] });
    changes.observe(canvas, { attributes:true, attributeFilter:['class','inert'] });
    place(card, tools);
  });
  board.addEventListener('pointerout', event => {
    const card = event.target.closest('.note');
    if (!card || card.contains(event.relatedTarget)) return;
    card.querySelector('.note-tools[data-inline]')?.removeAttribute('data-inline');
    if (current?.card !== card) return;
    clearTimeout(leaveTimer);
    leaveTimer = setTimeout(dock, 135);
  });
  document.addEventListener('pointerdown', event => {
    if (!current || current.tools.contains(event.target)) return;
    if (!current.card.contains(event.target) || event.button !== 0 ||
        event.target.closest('.resize-handle,.board-cover,.note-title,.note-content') ||
        (event.target.closest('.note-head') && !event.target.closest('button'))) dock();
  }, true);
  board.addEventListener('click', event => {
    if (current?.tools.contains(event.target)) queueMicrotask(dock);
  }, true);
  board.addEventListener('focusin', event => {
    if (event.target.matches('.note-title')) dock();
  });
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape' || event.key === 'Tab') dock();
  }, true);
  // Zoom can deliver a queued scroll after placement at the new coordinates.
  canvas.addEventListener('scroll', () => {
    if (current && (canvas.scrollLeft !== current.x || canvas.scrollTop !== current.y)) dock();
  });
  window.addEventListener('resize', dock);
  window.addEventListener('blur', dock);
  // Keyboard zoom, view changes and remote edits can move a card without
  // pointer events. Never leave a detached toolbar in the top layer.
  const changes = new MutationObserver(records => {
    // Redrawing the link layer alone leaves card geometry unchanged.
    if (records.some(r => r.type === 'attributes' ||
      [...r.addedNodes, ...r.removedNodes].some(n => n.classList?.contains('note')))) dock();
  });
}
