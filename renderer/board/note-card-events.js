/* 画布与备忘录卡片的事件绑定、置顶层级及钉桌事务。 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    const fns = factory();
    root.noteCardEvents = fns;
    Object.keys(fns).forEach((k) => { root[k] = fns[k]; });
  }
}(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

// 三个钉桌入口共用同一事务：先保存最新编辑，再请求主进程落盘并开窗。
const desktopPinPending = new Set();
async function pinNoteToDesktop(n) {
  if (desktopPinPending.has(n.id)) return false;
  desktopPinPending.add(n.id);
  try {
    if (!(await saveNow())) return false;
    let pinned;
    try {
      pinned = await window.api.pinToDesktop(n.id);
    } catch (err) {
      console.error('[note] 钉到桌面失败：', err);
    }
    if (pinned !== true) {
      toast(t('toast_pin_failed'), { tone: 'error', channel: 'pin' });
      return false;
    }
    pushUndo();
    n.desktopPin = true;
    renderAll();
    toast(t('pin_destination'), { tone: 'success', channel: 'pin',
      label: t('pin_reveal'), run: () => revealDesktopNote(n.id) });
    return true;
  } finally {
    desktopPinPending.delete(n.id);
  }
}

// An action toast can outlive other edits. Restore just this membership,
// never undo whichever edit happens to be at the top of the stack.
function moveToUngrouped(n) {
  if (dataReadonly || !n.groupId || !state.notes.includes(n)) return;
  const prior = n.groupId;
  pushUndo();
  n.groupId = null;
  n.updatedAt = Date.now();
  save();
  renderAll();
  toast(t('moved_ungrouped'), { label: t('undo'), channel: 'membership', run: () => {
    if (dataReadonly || n.groupId || !state.notes.includes(n) ||
        !state.groups.some(g => g.id === prior)) return;
    pushUndo();
    n.groupId = prior;
    n.updatedAt = Date.now();
    save();
    renderAll();
  }});
}

function toggleContentLock(n) {
  if (dataReadonly || n.gadget || n.desktopPin || desktopPinPending.has(n.id) || !state.notes.includes(n)) return;
  clearSavedSelection();
  n.contentLocked = !n.contentLocked;
  // 立即走草稿与保存失败重试流程，切换锁不改变预览偏好和排序时间。
  saveNow();
  renderAll();
}

function wireCommon(el, n) {
  const titleInput = $('.note-title', el);
  const content = $('.note-content', el);
  const todoTexts = $$('.todo-text', el);

  el.addEventListener('contextmenu', (e) => {
    if (e.target.closest('button') && !e.target.closest('.canvas-gadget .gadget-body,.inline-img')) return;
    showNoteContextMenu(e, n);
  });
  const checkboxes = $$('.todo-item input[type=checkbox]', el);

  titleInput?.addEventListener('keydown', (event) => {
    if (event.key !== 'Tab' || event.shiftKey || event.isComposing) return;
    const firstTool = el.querySelector('.note-tools button:not(:disabled,.t-focus), .memo-tools .t-more:not(:disabled)');
    if (!firstTool) return;
    event.preventDefault();
    titleInput.blur();
    firstTool.focus();
  });
  if (!n.contentLocked) titleInput?.addEventListener('input', () => { n.title = titleInput.value; n.updatedAt = Date.now(); save({ editedNote: n }); refreshFoot(el, n); });
  if (content) {
    content.addEventListener('click', (e) => {
      const link = e.target.closest('a.note-link');
      if (link) {
        const url = link.getAttribute('data-url');
        if (url) window.api.openExternal(url);
        return;
      }
      const fl = e.target.closest('.file-link');
      if (fl) {
        e.stopPropagation();
        openWorkspaceAttachment(n.id, fl.dataset.fileId);
        return;
      }
      const ii = e.target.closest('.inline-img');
      if (ii && !e.target.closest('.img-resize') && !e.target.closest('.img-del')) {
        $$('.inline-img', el).forEach((x) => x.classList.remove('selected'));
        ii.classList.add('selected');
      }
    });
    if (!n.preview && !n.contentLocked) {
    content.addEventListener('input', () => {
      n.content = readRichContent(content);
      const now = Date.now();
      const minuteChanged = Math.floor(n.updatedAt / 60000) !== Math.floor(now / 60000);
      n.updatedAt = now;
      if (minuteChanged) refreshFoot(el, n);
      save({ editedNote: n });
    });
    content.addEventListener('drop', async (e) => {
      e.preventDefault();
      e.stopPropagation();
      const paths = await window.api.getDroppedFilePaths();
      if (paths.length) {
        content.focus();
        await insertPastedFilesAtCursor(n, paths);
      }
    });
    content.addEventListener('blur', (e) => {
      const text = readRichContent(content);
      if (n.content !== text) { n.content = text; n.updatedAt = Date.now(); }
      refreshFoot(el, n);
      const rt = e.relatedTarget;
      const inTable = rt && rt.closest && rt.closest('.note-table-block');
      if (!savedRange && !inTable && !rt?.closest?.('.inline-img')) {
        content.innerHTML = renderRichCached(n);
        if (n.images?.length) {
          wireImages(el, n);
          if (el.classList.contains('note')) BoardCover.bind(el, n);
        }
      }
      save();
    });
    content.addEventListener('wheel', (e) => {
      if (!e.ctrlKey) return;
      e.preventDefault();
      const size = Math.round(parseFloat(getComputedStyle(content).fontSize));
      adjustNoteFontSize(n, e.deltaY < 0 ? 1 : -1, (sz) => { el.style.setProperty('--note-font-size', sz + 'px'); }, size);
    }, { passive: false });
    content.addEventListener('keydown', (e) => {
      if (e.target !== content || TextEditing.isComposing(e)) return;
      const sc = whichShortcut(e, state.settings, 'editor');
      if (sc === 'bold') { e.preventDefault(); toggleBold(content); }
      else if (sc === 'highlight') { e.preventDefault(); toggleHighlight(content); }
      else if (sc === 'alignLeft') { e.preventDefault(); alignBlock(content, 'justifyLeft'); n.content = readRichContent(content); n.updatedAt = Date.now(); save(); }
      else if (sc === 'alignCenter') { e.preventDefault(); alignBlock(content, 'justifyCenter'); n.content = readRichContent(content); n.updatedAt = Date.now(); save(); }
      else if (sc === 'alignRight') { e.preventDefault(); alignBlock(content, 'justifyRight'); n.content = readRichContent(content); n.updatedAt = Date.now(); save(); }
      else if (sc === 'copyImage') {
        const imgSrc = getSelectedImageSrc(n);
        if (imgSrc) {
          e.preventDefault();
          const imgObj = (n.images || []).find((im) => im.src === imgSrc);
          copiedImage = { src: imgSrc, w: (imgObj && imgObj.w) || 200 };
          window.api.copyImage(imgSrc);
          toast(t('toast_img_copied'), { tone: 'success', channel: 'image' });
        } else {
          copiedImage = null;
        }
      }
    });
    }
  }
  if (!n.contentLocked) todoTexts.forEach((inp) => {
    inp.addEventListener('input', () => {
      const idx = Number(inp.closest('.todo-item').dataset.idx);
      n.items[idx].text = inp.value;
      inp.previousElementSibling.setAttribute('aria-label', inp.value || t('empty_item'));
      n.updatedAt = Date.now();
      refreshFoot(el, n);
      save();
    });
  });
  if (!n.contentLocked) checkboxes.forEach((cb) => {
    cb.addEventListener('change', () => {
      const idx = Number(cb.closest('.todo-item').dataset.idx);
      n.items[idx].done = cb.checked;
      cb.closest('.todo-item').classList.toggle('done', cb.checked);
      n.updatedAt = Date.now();
      refreshFoot(el, n);
      save();
    });
  });

  // 工具栏按钮统一走「存在才绑定」：精简模式或显示/隐藏设置下部分按钮可能不在 DOM
  const onTool = (sel, fn) => { const b = $(sel, el); if (b) b.onclick = fn; };
  // 「更多」：复用便签操作菜单作为溢出面板（见 noteToolsHtml 注释）
  onTool('.lock-badge', () => toggleContentLock(n));
  onTool('.t-more', (e) => { e.stopPropagation(); showNoteContextMenu(e, n); });
  onTool('.t-focus', () => BoardNavigation.focus(n.id));
  onTool('.t-pin', () => { pushUndo(); n.pinned = !n.pinned; n.updatedAt = Date.now(); save(); renderAll(); });
  onTool('.t-preview', () => { n.preview = !n.preview; n.updatedAt = Date.now(); save(); renderAll(); });
  onTool('.t-del', () => deleteNote(n.id));
  onTool('.t-color', (e) => { e.stopPropagation(); openColorPop(el, n); });
  onTool('.t-remind', () => openReminder(n));
  onTool('.t-group', (e) => {
    e.stopPropagation();
    if (n.gadget) { openGroupPop(el, n); return; }
    if (n.groupId) moveToUngrouped(n);
    else openGroupPop(el, n);
  });
  onTool('.t-desktop', (e) => {
    e.stopPropagation();
    if (n.gadget && n.desktopPin) window.api.unpinFromDesktop(n.id);
    else pinNoteToDesktop(n);
  });
  onTool('.t-image', async (e) => {
    e.stopPropagation();
    const r = await window.api.pickNoteImage();
    if (r.ok) {
      insertImageByUrl(n, r.url);
    } else {
      clearSavedSelection();
      if (!r.canceled) toast(t('toast_img_saved_fail') + r.error, { tone: 'error', channel: 'image' });
    }
  });
  onTool('.t-table', (e) => {
    e.stopPropagation();
    openTableInsertDialog(n);
  });
  onTool('.t-todo', () => {
    pushUndo();
    if (n.type !== 'todo') {
      n.type = 'todo';
      n.items = n.items || [];
      if (n.content) { n.items.push({ id: uid(), text: n.content, done: false }); n.content = ''; }
    } else {
      n.type = 'note';
    }
    n.updatedAt = Date.now();
    save();
    renderAll();
  });

  const addBtn = $('.todo-add', el);
  if (addBtn) {
    addBtn.onclick = () => {
      n.items = n.items || [];
      n.items.push({ id: uid(), text: '', done: false });
      n.updatedAt = Date.now();
      save();
      renderAll();
      const last = $$('[data-id="' + n.id + '"] .todo-text').pop();
      if (last) last.focus();
    };
  }

  $$('.todo-del', el).forEach((b) => {
    b.onclick = () => {
      const idx = Number(b.closest('.todo-item').dataset.idx);
      n.items.splice(idx, 1);
      n.updatedAt = Date.now();
      save();
      renderAll();
    };
  });

  const groupTag = $('.group-tag', el);
  if (groupTag) groupTag.onclick = (e) => { e.stopPropagation(); openGroupPop(el, n); };

  if (n.contentLocked) return;
  wireImages(el, n);
  wireTables(el, n);
}

function wireNoteEvents(el, n) {
  wireCommon(el, n);
  if (n.images?.length && !n.gadget && n.type !== 'todo') BoardCover.bind(el, n);

  const head = $('.note-head', el);
  const grab = (e) => {
    if (BoardNavigation.anchor) return;
    if (e.button !== 0) return;
    if (e.target.closest('button, input, .note-tools')) return;
    e.preventDefault();
    if (multiSelect) {
      // 点击未选中的便签：选中；点击已选中的便签：拖动整组
      if (!selectedNotes.has(n.id)) { toggleSelectNote(n.id); return; }
      e.currentTarget.setPointerCapture(e.pointerId);
      startDrag(el, n, e);
      return;
    }
    e.currentTarget.setPointerCapture(e.pointerId);
    startDrag(el, n, e);
  };
  head.addEventListener('pointerdown', grab);
  // In batch overview the summary covers the header. Keep its top strip
  // draggable, while a click on the body still toggles membership.
  el.addEventListener('pointerdown', e => {
    if (e.target !== el || !multiSelect || !selectedNotes.has(n.id) ||
        !el.querySelector('.zoom-preview')?.getClientRects().length) return;
    const rect = el.getBoundingClientRect();
    if (e.clientY - rect.top < Math.min(rect.height / 2, Math.max(18, 40 * boardZoom()))) grab(e);
  });
  $('.board-cover', el)?.addEventListener('pointerdown', grab);

  const handle = $('.resize-handle', el);
  wireResize(el,n,handle);
  handle.addEventListener('pointerdown', (e) => {
    if (BoardNavigation.anchor) return;
    if (multiSelect || e.button !== 0 || !e.isPrimary || dataReadonly) return;
    e.preventDefault();
    e.stopPropagation();
    handle.setPointerCapture(e.pointerId);
    startResize(el, n, e);
  });

  el.addEventListener('mousedown', (e) => {
    if (BoardNavigation.anchor || e.target.closest('.zoom-preview')) return;
    if (multiSelect) {
      if (isBatchDragging) return;
      e.preventDefault();
      toggleSelectNote(n.id);
      return;
    }
    el.style.zIndex = ++zCounter;
    n.z = el.style.zIndex;
    bringToFront(el);
  });
}

function wireMemoEvents(el, n) {
  wireCommon(el, n);
  const format = $('.memo-format', el);
  if (format) {
    const editor = $('.note-content', el);
    format.addEventListener('mousedown', e => e.preventDefault());
    $('.memo-bold', format)?.addEventListener('click', () => toggleBold(editor));
    $('.memo-highlight', format)?.addEventListener('click', () => toggleHighlight(editor));
    $('.memo-open-detail', format).onclick = event => openNoteDetail(n.id, event.currentTarget);
  }

  if (multiSelect) el.classList.toggle('selected', selectedNotes.has(n.id));
  // 批量模式：mousedown 即选中并阻止进入编辑（contenteditable 在 mousedown 时聚焦，click 已太晚）
  el.addEventListener('mousedown', (e) => {
    if (!multiSelect) return;
    if (e.button !== 0) return;
    if (isBatchDragging) return;
    e.preventDefault();
    toggleSelectNote(n.id);
  });

  // 备忘录：拖拽把手改用指针事件（原生 HTML5 DnD 拖拽时会禁用滚轮，无法边拖边滚）。
  // 指针拖拽期间仍可滚动画布滚轮，落点由 startPointerReorder 实时计算并指示。
  const grip = $('.memo-grip', el);
  if (grip) {
    grip.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      if (multiSelect) return;
      e.preventDefault();
      startPointerReorder(n.id, {
        container: $('#memoList'),
        itemSel: '.memo-row',
        gapFn: (clientY) => computeListGap($('#memoList'), '.memo-row', clientY),
        commit: (gap) => placeMemoAtGap($('#memoList'), '.memo-row', n.id, gap),
        threshold: 0,
      }, e);
    });
  }
}

function bringToFront(el) {
  $$('.note.focused').forEach((x) => x.classList.remove('focused'));
  el.classList.add('focused');
}

  return { moveToUngrouped, isDesktopPinPending: id => desktopPinPending.has(id), pinNoteToDesktop, toggleContentLock, wireCommon, wireNoteEvents, wireMemoEvents, bringToFront };
}));
