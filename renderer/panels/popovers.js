/* panels/popovers.js
   沿用项目 UMD 惯例：Node 走 module.exports；浏览器挂 root.popoversView + 顶层全局。
   —— 本模块的函数通过顶层全局访问其他模块（与 board-layout.js 等同构）。 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    const fns = factory();
    root.popoversView = fns;
    Object.keys(fns).forEach((k) => { root[k] = fns[k]; });
  }
}(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

/* ============ 颜色 / 分组弹窗 ============ */
function closePops() {
  document.removeEventListener('mousedown', closePopsOnce);
  document.removeEventListener('keydown', navigateContextMenu, true);
  if (activeColorPop) {
    activeColorPop.disposePreview?.();
    activeColorPop.remove();
    activeColorPop = null;
  }
  if (activeGroupPop) { activeGroupPop.remove(); activeGroupPop = null; }
}

async function exportNoteAsMarkdown(n) {
  const fname = ((n.title || '').replace(/[\\/:*?"<>|]/g, '_').trim() || '便签') + '.md';
  let md;
  try {
    md = noteToMarkdown(n, { image: (src) => src });
  } catch (err) {
    // P0-04：表格过大等导出被拒时给出可见提示，而不是未处理的 promise 拒绝。
    if (err && err.code === 'TABLE_MD_TOO_LARGE') {
      toast(t('table_rows') + ' / ' + t('table_cols') + ' ≤ ' + err.limit, { tone: 'warning', channel: 'export' });
      return { ok: false, error: err.message, code: err.code };
    }
    const msg = (err && err.message) ? err.message : String(err);
    toast(t('toast_export_fail') + msg, { tone: 'error', channel: 'export' });
    return { ok: false, error: msg };
  }
  const r = await window.api.exportNoteMarkdown(md, fname);
  if (r.ok) toast(t('toast_exported') + r.path, { tone: 'success', channel: 'export' });
  else if (!r.canceled) toast(t('toast_export_fail') + r.error, { tone: 'error', channel: 'export' });
  return r;
}

const menuIcon = (name) => '<svg class="ui-icon cm-icon" aria-hidden="true" focusable="false"><use href="#ui-' + name + '"/></svg>';

// Keep mouse-opened menus from stealing an editor selection. Move focus
// into the menu only on keyboard navigation, or on a keyboard invocation.
function navigateContextMenu(event) {
  const pop = activeColorPop;
  if (!pop?.isConnected || !pop.menuOpener || event.defaultPrevented || event.isComposing || event.keyCode===229 ||
      event.altKey || event.metaKey || event.ctrlKey || event.shiftKey) return;
  const {key, target} = event;
  if (!(target instanceof Element) || (!pop.contains(target) && target!==pop.menuOpener)) return;
  if (!['Escape','ArrowUp','ArrowDown','Home','End','ArrowLeft','ArrowRight'].includes(key)) return;
  const panel = pop.querySelector('.cm-submenu:popover-open');
  const host = panel || pop;
  const horizontal = key === 'ArrowLeft' || key === 'ArrowRight';
  const strip = target.closest('.cm-clipboard,.cm-palette');
  if (horizontal && !strip) return; // Disclosure keys stay relative to the opening side.
  if (key === 'Escape') {
    if (panel) {
      panel.hidePopover();
      panel.previousElementSibling.focus({preventScroll:true});
    } else {
      const origin = pop.menuOpener;
      closePops();
      if (origin?.isConnected) origin.focus({preventScroll:true});
    }
  } else {
    const buttons = Array.from((horizontal ? strip : host).querySelectorAll('button:enabled,input:enabled'))
      .filter(el => el.offsetWidth && (el.closest('.cm-submenu') || pop) === host);
    if (!buttons.length) return;
    const index = buttons.indexOf(target);
    const prev = key==='ArrowUp' || key==='ArrowLeft';
    const next = key==='Home' ? 0 : key==='End' || (index<0 && prev) ? buttons.length-1 :
      (index + (prev ? -1 : 1) + buttons.length) % buttons.length;
    buttons[next].focus({preventScroll:true});
    if (host.scrollHeight > host.clientHeight) buttons[next].scrollIntoView({block:'nearest'});
  }
  event.preventDefault();
  event.stopPropagation();
}

function bindContextKeys(pop, opener, keyboard) {
  pop.menuOpener = opener;
  document.addEventListener('keydown', navigateContextMenu, true);
  if (keyboard) pop.querySelector('button')?.focus({preventScroll:true});
}

// 空白画布右键菜单：快捷插入（新建便签 / 新建待办 / 粘贴为新便签 / 一键整理）
function showBoardContextMenu(e) {
  e.preventDefault();
  e.stopPropagation();
  closePops();
  const board = $('#board');
  const z = boardZoom();
  const rect = board.getBoundingClientRect();
  const bx = (e.clientX - rect.left) / z;
  const by = (e.clientY - rect.top) / z;
  const pop = document.createElement('div');
  pop.className = 'color-pop ctx-menu';
  const addItem = (icon, label, onClick) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'cm-row';
    button.innerHTML = `<svg class="ui-icon cm-icon" aria-hidden="true" focusable="false"><use href="#ui-${icon}"/></svg><span class="cm-label"></span>`;
    button.querySelector('.cm-label').textContent = label;
    button.onclick = () => { closePops(); onClick(); };
    pop.appendChild(button);
    return button;
  };

  addItem('plus', t('board_new_note'), () => createNote(Math.round(bx), Math.round(by)));
  addItem('todo', t('board_new_todo'), () => {
    const n = createTodoNote('', Math.round(bx), Math.round(by));
    renderAll();
    focusNewNote(n.id);
  });
  addItem('cm-paste', t('board_paste_note'), async () => {
    const text = await window.api.readClipboard();
    if (text && text.trim()) createNoteWithContent(Math.round(bx), Math.round(by), text);
    else toast(t('toast_paste_empty'), { tone: 'warning' });
  });
  const separator = document.createElement('div');
  separator.className = 'cm-separator';
  pop.appendChild(separator);
  addItem('arrange', t('board_arrange'), () => arrangeNotes());
  if (BoardNavigation.available) addItem('map', t('board_overview'), () => BoardNavigation.toggleMap());
  if (!dataReadonly) {
    const always = state.settings.showCanvasLinks !== false;
    const toggle = addItem('eye', t('canvas_link_show_always'), () => {
      state.settings.showCanvasLinks = !always;
      scheduleCanvasLinks();
      save();
    });
    toggle.setAttribute('aria-pressed', String(always));
    if (always) toggle.insertAdjacentHTML('beforeend', '<svg class="ui-icon cm-icon" aria-hidden="true"><use href="#ui-check"/></svg>');
  }
  // 仅在存在可恢复的已保存布局（当前作用域、当前可见）时显示「恢复保存布局」。
  if (typeof canRestoreSavedLayout === 'function' && canRestoreSavedLayout()) {
    addItem('undo', t('restore_layout'), () => restoreSavedLayout());
  }

  // 菜单外观（透明度/亚克力）已归位到「设置 → 外观」，不再挂在每个右键菜单底部
  document.body.appendChild(pop);
  const x = Math.max(8, Math.min(e.clientX, window.innerWidth - pop.offsetWidth - 8));
  const y = Math.max(8, Math.min(e.clientY, window.innerHeight - pop.offsetHeight - 8));
  pop.style.left = x + 'px';
  pop.style.top = y + 'px';
  activeColorPop = pop;
  bindContextKeys(pop, document.activeElement, false);
  setTimeout(() => document.addEventListener('mousedown', closePopsOnce), 0);
}

function showNoteContextMenu(e, n) {
  e.preventDefault();
  e.stopPropagation();
  closePops();
  savedNoteId = n.id;
  captureSelection();
  const cutField = e.target.closest('.note-title, .todo-text');
  const fieldSelection = cutField && [cutField.selectionStart, cutField.selectionEnd, cutField.selectionDirection];
  savedImageSrc = getSelectedImageSrc(n);
  // 菜单锚点：切换模式/展开二级后需按同一锚点重新定位，避免菜单"跳走"
  const trigger = e.type === 'click' && e.detail === 0 && e.currentTarget instanceof HTMLElement
    ? e.currentTarget.getBoundingClientRect() : null;
  const anchorX = trigger ? trigger.left : e.clientX;
  const anchorY = trigger ? trigger.bottom : e.clientY;
  const pop = document.createElement('div');
  pop.className = 'color-pop ctx-menu';
  const row = (icon, label, end = '') => menuIcon(icon) + '<span class="cm-label">' + label + '</span>' + end;
  const addItem = (icon, label, onClick, danger, accel, host) => {
    const button = document.createElement('button');
    button.className = danger ? 'cm-row cm-danger' : 'cm-row';
    button.innerHTML = row(icon, label, accel ? '<kbd class="cm-key">' + accel + '</kbd>' : '');
    button.onclick = () => { closePops(); onClick(); };
    (host || pop).appendChild(button);
    return button;
  };
  const addSep = () => {
    if (pop.lastElementChild?.classList.contains('cm-separator')) return;
    const separator = document.createElement('div');
    separator.className = 'cm-separator';
    pop.appendChild(separator);
  };

  // 在精简菜单旁预留一列，靠近右边缘时改向左展开。
  const positionMenu = () => {
    const width = pop.offsetWidth;
    let x = Math.max(8, Math.min(anchorX, window.innerWidth - width - 8));
    const y = Math.max(8, Math.min(anchorY, window.innerHeight - pop.offsetHeight - 8));
    if (pop.classList.contains('cm-compact')) {
      const left = window.innerWidth - x - width < width + 14 && x >= (window.innerWidth - width) / 2;
      pop.classList.toggle('cm-left', left);
      x = left ? Math.max(x, width + 14) : Math.min(x, window.innerWidth - 2 * width - 14);
    }
    pop.style.left = x + 'px';
    pop.style.top = y + 'px';
  };

  const addSubmenu = (icon, label) => {
    const btn = document.createElement('button');
    btn.setAttribute('aria-expanded', 'false');
    btn.className = 'cm-row cm-disclosure';
    btn.innerHTML = row(icon, label, menuIcon('cm-chevron'));
    const panel = document.createElement('div');
    panel.className = 'cm-submenu';
    panel.popover = 'manual';
    panel.addEventListener('beforetoggle', event => {
      btn.setAttribute('aria-expanded', String(event.newState === 'open'));
    });
    btn.onclick = event => {
      event.stopPropagation();
      const previous = pop.querySelector('.cm-submenu:popover-open');
      previous?.hidePopover();
      if (previous === panel) return;
      panel.style.width = pop.offsetWidth + 'px';
      panel.showPopover();
      const x = pop.offsetLeft + (pop.classList.contains('cm-left') ? -pop.offsetWidth - 6 : pop.offsetWidth + 6);
      const y = btn.getBoundingClientRect().top - 6;
      panel.style.left = x + 'px';
      panel.style.top = Math.max(8, Math.min(y, window.innerHeight - panel.offsetHeight - 8)) + 'px';
      if (event.detail === 0) panel.querySelector('button')?.focus();
    };
    const openKey = () => pop.classList.contains('cm-left') ? 'ArrowLeft' : 'ArrowRight';
    btn.onkeydown = event => {
      if (event.key !== openKey()) return;
      event.preventDefault();
      if (panel.matches(':popover-open')) panel.querySelector('button')?.focus();
      else btn.click();
    };
    panel.onkeydown = event => {
      const backKey = openKey() === 'ArrowLeft' ? 'ArrowRight' : 'ArrowLeft';
      if (event.key !== backKey) return;
      event.stopPropagation();
      event.preventDefault();
      panel.hidePopover();
      btn.focus({ preventScroll: true });
    };
    pop.append(btn, panel);
    return panel;
  };

  // 高亮色板行（可放一级或收进二级）
  const addHighlightRow = (host) => {
    const hlLabel = document.createElement('div');
    hlLabel.style.cssText = 'font-size:11px;color:var(--fg-dim);padding:8px 10px 2px;';
    hlLabel.textContent = t('highlight_color');
    host.appendChild(hlLabel);
    const hlRow = document.createElement('div');
    hlRow.className = 'cm-palette';
    function chooseHighlight(value) {
      setHighlightColor(value);
      hlCustom.value = value;
      for (const button of hlRow.querySelectorAll('button')) {
        const selected = button.dataset.highlightColor === value.toLowerCase();
        button.classList.toggle('active', selected);
        button.setAttribute('aria-pressed', String(selected));
      }
    }
    HIGHLIGHT_COLORS.forEach((c) => {
      const s = document.createElement('button');
      s.className = 'swatch' + (highlightColor().toLowerCase() === c.toLowerCase() ? ' active' : '');
      s.style.background = c;
      s.title = c;
      s.dataset.highlightColor = c.toLowerCase();
      s.setAttribute('aria-label',t('highlight_color')+' '+c);
      s.setAttribute('aria-pressed',String(s.classList.contains('active')));
      s.onclick = (e) => { e.stopPropagation(); chooseHighlight(c); };
      hlRow.appendChild(s);
    });
    const hlCustom = document.createElement('input');
    hlCustom.type = 'color';
    hlCustom.value = highlightColor();
    hlCustom.title = t('custom');
    hlCustom.style.cssText = 'width:26px;height:26px;border:1px solid var(--border);border-radius:7px;background:transparent;cursor:pointer;padding:0;';
    hlCustom.setAttribute('aria-label',t('highlight_color')+' · '+t('custom'));
    hlCustom.oninput = (e) => chooseHighlight(e.target.value);
    hlCustom.onclick = (e) => e.stopPropagation();
    if (host === pop) hlRow.appendChild(hlCustom);
    else {
      hlLabel.className = 'cm-palette-label';
      hlLabel.appendChild(hlCustom);
    }
    host.appendChild(hlRow);
  };

  // —— 各菜单项的动作（与显示模式无关，两种模式共用同一份回调） ——
  const fnCopy = () => {
    const imgSrc = savedImageSrc;
    if (imgSrc) {
      const imgObj = (n.images || []).find((im) => im.src === imgSrc);
      copiedImage = { src: imgSrc, w: (imgObj && imgObj.w) || 200 };
      window.api.copyImage(imgSrc);
      toast(t('toast_img_copied'), { tone: 'success', channel: 'image' });
    } else {
      copiedImage = null;
      if (savedSelText) window.api.writeClipboard(savedSelText);
      else window.api.writeClipboard(noteText(n));
    }
    clearSavedSelection();
  };
  const fnCut = () => {
    if (savedNoteId === n.id) {
      const cut = cutField
        ? TextEditing.cutInput(cutField, ...fieldSelection)
        : TextEditing.cut(focusNoteContent(n), savedRange);
      if (cut) copiedImage = null;
    }
    clearSavedSelection();
  };
  const fnPaste = async () => {
    if (copiedImage) {
      insertImageReferenceAtCursor(n, copiedImage.src, copiedImage.w);
      clearSavedSelection();
      return;
    }
    const files = await window.api.readClipboardFiles();
    if (files && files.length) {
      await insertPastedFilesAtCursor(n, files);
      clearSavedSelection();
      return;
    }
    const imgDataUrl = await readClipboardImageAsDataUrl();
    if (imgDataUrl) {
      await addNoteImageFromDataUrl(imgDataUrl, n);
      clearSavedSelection();
      return;
    }
    const text = await window.api.readClipboard();
    const c = focusNoteContent(n);
    const range = savedNoteId === n.id ? savedRange : null;
    if (!dataReadonly && !n.contentLocked && state.notes.includes(n) && c && !TextEditing.composingIn(c) &&
        !$('#selectionTools').offerPaste(c, text, range)) {
      TextEditing.insertText(c, text, { range, focus: true });
    }
    clearSavedSelection();
  };
  const fnSelectAll = () => {
    const c = focusNoteContent(n);
    const active = document.activeElement;
    TextEditing.selectAll(c || (typeof active?.select === 'function' || active?.isContentEditable ? active : document.body));
    clearSavedSelection();
  };

  const alignNote = (cmd) => {
    const c = focusNoteContent(n);
    if (c) {
      c.focus();
      if (savedRange && savedNoteId === n.id) restoreSelection();
      alignBlock(c, cmd);
      n.content = readRichContent(c);
      n.updatedAt = Date.now();
      save();
      renderAll();
    }
    clearSavedSelection();
  };
  const fnBold = () => {
    const c = focusNoteContent(n);
    if (c) {
      c.focus();
      if (savedRange && savedNoteId === n.id) restoreSelection();
      toggleBold(c);
    }
    clearSavedSelection();
  };
  const fnHighlight = () => {
    const c = focusNoteContent(n);
    if (c) {
      c.focus();
      if (savedRange && savedNoteId === n.id) restoreSelection();
      toggleHighlight(c);
    }
    clearSavedSelection();
  };
  const fnTable = () => openTableInsertDialog(n);
  const fnImage = async () => {
    const r = await window.api.pickNoteImage();
    if (r.ok) insertImageByUrl(n, r.url);
    else if (!r.canceled) toast(t('toast_img_saved_fail') + r.error, { tone: 'error', channel: 'image' });
  };
  const fnPin = () => { n.pinned = !n.pinned; n.updatedAt = Date.now(); save(); renderAll(); };
  const fnTodo = () => {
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
  };
  const fnGroup = () => {
    if (n.groupId) moveToUngrouped(n);
    else openGroupPop(noteAnchor(n), n);
  };
  const fnDesktop = () => pinNoteToDesktop(n);
  const fnRemind = () => openReminder(n);
  const fnColor = () => openColorPop(noteAnchor(n), n, anchorX, anchorY);
  const fnArchive = () => {
    n.archived = !n.archived;
    n.updatedAt = Date.now();
    save();
    renderAll();
    toast(t(n.archived ? 'toast_archived' : 'toast_unarchived'));
  };
  const fnPreview = () => {
    n.preview = !n.preview;
    n.updatedAt = Date.now();
    save();
    renderAll();
  };
  const fnExportMd = () => exportNoteAsMarkdown(n);
  // ★ 删除：始终一级，保持原有调用链（deleteNote 内含存在性校验 / pushUndo / desktopPin 解绑 / 入回收站）
  const fnDelete = () => deleteNote(n.id);
  const triggerElement = e.currentTarget || e.target;
  const addLinkActions = () => {
    if (canLinkCanvasNotes() && boardEls.has(n.id)) {
      addItem('link', t('canvas_link'), () => startCanvasLink(n.id));
    }
    if (!dataReadonly && canvasRelationsFor(n.id).length) {
      addItem('memo', t('canvas_link_manage'), () => openCanvasRelations(n.id, triggerElement));
    }
  };

  /* —— 菜单体构建：mode 变化时整块重建 ——
     ⚠️ 重建时不得调用 closePops()（会关闭菜单）或 clearSavedSelection()（会清空已捕获的选区），
        否则切换「精简/完整」后粘贴、加粗等依赖选区的操作会失效。 */
  const buildMenu = (mode) => {
    const compact = mode !== 'full';
    pop.innerHTML = '';
    pop.classList.toggle('cm-compact', compact);
    state.settings.ctxMenuMode = compact ? 'compact' : 'full';

    // 模式开关：切换即时生效
    const sw = document.createElement('button');
    sw.setAttribute('role', 'switch');
    sw.setAttribute('aria-checked', compact ? 'false' : 'true');
    sw.title = t('ctx_menu_switch_tip');
    sw.className = 'cm-row cm-mode';
    sw.innerHTML = row('menu', t('ctx_menu_compact') + ' / ' + t('ctx_menu_full'),
      '<span class="cm-mode-value">' + t(compact ? 'ctx_menu_compact' : 'ctx_menu_full') + '</span>');
    sw.onclick = (ev) => {
      ev.stopPropagation();
      state.settings.ctxMenuMode = compact ? 'full' : 'compact';
      save();
      buildMenu(state.settings.ctxMenuMode);      // 原地重建：菜单不关闭、选区不清空
      if (!ev.detail) pop.querySelector('.cm-mode')?.focus({preventScroll:true});
    };
    pop.appendChild(sw);
    addSep();

    // 精简模式优先显示编辑快捷栏，完整模式仍在导出操作之后逐项排列。
    const clipboard = compact ? document.createElement('div') : pop;
    if (compact) {
      clipboard.className = 'cm-clipboard';
      pop.appendChild(clipboard);
      addSep();
    }

    // —— 文本编辑：两种模式都在一级（绝对高频，且带原生/全局快捷键） ——
    addItem(n.contentLocked ? 'unlock' : 'lock', t(n.contentLocked ? 'unlock_content' : 'lock_content'), () => toggleContentLock(n));
    if (!n.gadget) addItem('history', t('history_title'), () => openNoteHistory(n.id),
      false, historyRecording === false ? t('history_disabled') : null);
    addItem('cm-export', t('export_markdown'), fnExportMd);
    addSep();
    const editAction = (icon, label, action, shortcut) => {
      const button = addItem(icon, t(label), action, false, compact ? null : shortcut, clipboard);
      if (compact) button.title = t(label) + ' (' + shortcut + ')';
    };
    editAction('cm-copy', 'copy', fnCopy, 'Ctrl+C');
    if (!n.contentLocked) {
      editAction('cm-cut', 'cut', fnCut, 'Ctrl+X');
      editAction('cm-paste', 'paste', fnPaste, 'Ctrl+V');
    }
    editAction('cm-select', 'select_all', fnSelectAll, 'Ctrl+A');
    if (!compact) addSep();
    if (!n.contentLocked) {
      const isBold = !!document.queryCommandState('bold');
      const content = focusNoteContent(n);
      const isHl = content ? TextEditing.selectionHasHighlight(content) : false;
      const fmtHost = compact ? addSubmenu('settings', t('ctx_menu_format')) : pop;
      addItem('cm-bold', isBold ? t('unbold') : t('bold'), fnBold, false, 'Ctrl+B', fmtHost);
      addItem('cm-highlight', isHl ? t('unhighlight') : t('highlight'), fnHighlight, false, 'Ctrl+H', fmtHost);
      addItem('cm-align-left', t('align_left'), () => alignNote('justifyLeft'), false, 'Ctrl+L', fmtHost);
      addItem('cm-align-center', t('align_center'), () => alignNote('justifyCenter'), false, 'Ctrl+E', fmtHost);
      addItem('cm-align-right', t('align_right'), () => alignNote('justifyRight'), false, 'Ctrl+R', fmtHost);
      addHighlightRow(fmtHost);
      if (!compact) addSep();
    }

    // —— 便签操作：精简收进「便签 ▸」，完整平铺 ——
    const noteHost = compact ? addSubmenu('doc', t('ctx_menu_note')) : pop;
    if (!dataReadonly && !multiSelect) {
      addItem('cm-copy', t('reuse_copy'), () => NoteReuse.duplicate(n), false, 'Ctrl+D', noteHost);
      addItem('layers', t('reuse_save'), () => NoteReuse.store(n), false, null, noteHost);
    }
    if (boardEls.has(n.id) && !multiSelect) addItem('focus-card', t('board_focus'), () => BoardNavigation.focus(n.id), false, null, noteHost);
    if (!n.contentLocked) addItem('cm-table', t('insert_table'), fnTable, false, null, noteHost);
    if (!n.contentLocked) addItem('image', t('insert_image'), fnImage, false, null, noteHost);
    addItem('raise', n.pinned ? t('unpin_note') : t('pin'), fnPin, false, null, noteHost);
    if (!n.contentLocked) addItem('todo', t('todo_mode'), fnTodo, false, null, noteHost);
    addItem(n.groupId ? 'folder-out' : 'folder', n.groupId ? t('remove_from_group') : t('add_to_group'), fnGroup, false, null, noteHost);
    addItem('pin', t('desktop'), fnDesktop, false, null, noteHost);
    addItem('clock', t('todo_remind'), fnRemind, false, null, noteHost);
    addItem('color', t('color'), fnColor, false, null, noteHost);
    if (!n.contentLocked && n.type !== 'todo') addItem('eye', t(n.preview ? 'note_preview_off' : 'note_preview'), fnPreview, false, null, noteHost);
    addItem('archive', t(n.archived ? 'note_unarchive' : 'note_archive'), fnArchive, false, null, noteHost);
    addSep();

    addLinkActions();
    if (!docNoteId && ['board', 'memo'].includes(state.settings.viewMode)) {
      addItem('doc', t('open_detail'), () => openNoteDetail(n.id, e.target));
    }
    addSep();

    // ★ 删除：固定一级（不折叠进二级），danger 样式 + 独立分隔线
    addItem('trash', t('delete'), fnDelete, true);

    // 菜单外观（透明度/亚克力）已归位到「设置 → 外观」，不再挂在每个右键菜单底部
    positionMenu();
  };

  document.body.appendChild(pop);
  activeColorPop = pop;
  if (n.gadget) {
    if (!dataReadonly && !multiSelect) addItem('cm-copy', t('reuse_copy'), () => NoteReuse.duplicate(n), false, 'Ctrl+D');
    if (boardEls.has(n.id) && !multiSelect) addItem('focus-card', t('board_focus'), () => BoardNavigation.focus(n.id));
    addItem('pin', t(n.desktopPin ? 'unpin' : 'desktop'), () => {
      if (n.desktopPin) window.api.unpinFromDesktop(n.id);
      else fnDesktop();
    });
    addItem('folder', t('add_to_group'), () => openGroupPop(noteAnchor(n), n));
    addItem('color', t('color'), fnColor);
    addItem('archive', t(n.archived ? 'note_unarchive' : 'note_archive'), fnArchive);
    addSep();
    addLinkActions();
    addSep();
    addItem('trash', t('delete'), fnDelete, true);
    positionMenu();
  } else buildMenu(state.settings.ctxMenuMode === 'full' ? 'full' : 'compact');
  bindContextKeys(pop, trigger ? e.currentTarget : document.activeElement, !!trigger);
  setTimeout(() => document.addEventListener('mousedown', closePopsOnce), 0);
}

function openColorPop(el, n, atX, atY) {
  closePops();
  const selRange = savedRange;
  const selNoteId = savedNoteId;
  const selText = savedSelText;
  clearSavedSelection();
  const pop = document.createElement('div');
  pop.className = 'color-pop';

  const resetTextColor = bindNotePalette(pop, n, { range: selRange, id: selNoteId, text: selText });

  const fontLabel = document.createElement('div');
  fontLabel.className = 'color-pop-label';
  fontLabel.textContent = t('font');
  pop.appendChild(fontLabel);

  const fontSelect = document.createElement('select');
  fontSelect.style.cssText = 'grid-column:1/-1;width:100%;background:var(--bg-soft);color:var(--fg);border:1px solid var(--border);border-radius:7px;padding:5px 8px;font-family:inherit;font-size:12px;cursor:pointer;';
  const defFontOpt = document.createElement('option');
  defFontOpt.value = '';
  defFontOpt.textContent = t('follow_global');
  fontSelect.appendChild(defFontOpt);
  FONT_OPTIONS.forEach((f) => {
    const o = document.createElement('option');
    o.value = f.v;
    o.textContent = f.label;
    fontSelect.appendChild(o);
  });
  (state.settings.customFonts || []).forEach((f) => {
    const o = document.createElement('option');
    o.value = f.family;
    o.textContent = f.name;
    fontSelect.appendChild(o);
  });
  fontSelect.value = n.fontFamily || '';
  fontSelect.addEventListener('change', () => {
    n.fontFamily = fontSelect.value || null;
    n.updatedAt = Date.now();
    save();
    renderAll();
  });
  pop.appendChild(fontSelect);

  const def = document.createElement('button');
  def.className = 'color-pop-def';
  def.textContent = t('default_color');
  def.onclick = (e) => { e.stopPropagation(); resetTextColor(); };
  pop.appendChild(def);

  document.body.appendChild(pop);
  let left, top;
  if (atX != null && atY != null) {
    left = Math.max(8, Math.min(atX + 8, window.innerWidth - pop.offsetWidth - 8));
    top = Math.max(8, Math.min(atY - 6, window.innerHeight - pop.offsetHeight - 8));
  } else {
    const r = el.getBoundingClientRect();
    left = Math.min(r.right - pop.offsetWidth, window.innerWidth - pop.offsetWidth - 8);
    top = Math.max(8, Math.min(r.top + 28, window.innerHeight - pop.offsetHeight - 8));
  }
  // Prefer the free side of the card so a preview remains visible.
  if (el.matches('.note') && el.isConnected) {
    const r = el.getBoundingClientRect();
    if (r.right + pop.offsetWidth + 16 <= innerWidth) left = r.right + 8;
    else if (r.left - pop.offsetWidth >= 16) left = r.left - pop.offsetWidth - 8;
  }
  pop.style.left = Math.max(8, left) + 'px';
  pop.style.top = top + 'px';
  activeColorPop = pop;
  if (document.activeElement?.matches(':focus-visible')) pop.focus({ preventScroll:true });
  document.addEventListener('mousedown', closePopsOnce);
}

function openGroupPop(el, n) {
  closePops();
  clearSavedSelection();
  const pop = document.createElement('div');
  pop.className = 'color-pop';
  pop.style.gridTemplateColumns = '1fr';
  pop.style.minWidth = '140px';
  pop.style.padding = '6px';

  const assignGroup = (id) => {
    closePops();
    if (!id && n.groupId) return moveToUngrouped(n);
    if (n.groupId === id) return;
    pushUndo();
    n.groupId = id;
    n.updatedAt = Date.now();
    save();
    renderAll();
  };

  // 标签建议：按笔记文本 + 最近使用推荐最可能归属的分组（顶到最前面，便于快速选择）
  const suggestIds = (typeof BoardLayout !== 'undefined' && BoardLayout.suggestGroupIds)
    ? BoardLayout.suggestGroupIds(noteText(n), state.groups, state.settings.recentGroups)
    : [];
  if (suggestIds.length) {
    const lbl = document.createElement('div');
    lbl.className = 'color-pop-label';
    lbl.textContent = t('group_suggest');
    pop.appendChild(lbl);
    suggestIds.forEach((id) => {
      const g = state.groups.find((x) => x.id === id);
      if (!g) return;
      const b = document.createElement('button');
      b.style.cssText = 'background:var(--accent-soft);border:none;color:var(--fg);padding:7px 10px;border-radius:7px;cursor:pointer;text-align:left;font-size:13px;font-family:inherit;';
      b.innerHTML = `<span class="dot" style="display:inline-block;width:8px;height:8px;border-radius:50%;background:${sanitizeCss(g.color) || 'transparent'};margin-right:6px"></span>${escapeHtml(g.name)}${n.groupId === g.id ? ' ✓' : ''}`;
      b.onmouseenter = () => (b.style.background = 'var(--accent)');
      b.onmouseleave = () => (b.style.background = 'var(--accent-soft)');
      b.onclick = (e) => { e.stopPropagation(); assignGroup(g.id); };
      pop.appendChild(b);
    });
    const sep = document.createElement('div');
    sep.style.cssText = 'height:1px;background:var(--border);margin:4px 0;';
    pop.appendChild(sep);
  }

  const items = [
    { label: t('ungrouped'), id: null },
    ...state.groups.map((g) => ({ label: g.name, id: g.id }))
  ];
  items.forEach((it) => {
    const b = document.createElement('button');
    b.style.cssText = 'background:transparent;border:none;color:var(--fg);padding:7px 10px;border-radius:7px;cursor:pointer;text-align:left;font-size:13px;font-family:inherit;';
    b.innerHTML = `${it.id ? `<span class="dot" style="display:inline-block;width:8px;height:8px;border-radius:50%;background:${sanitizeCss((state.groups.find(g=>g.id===it.id)||{}).color) || 'transparent'};margin-right:6px"></span>` : ''}${escapeHtml(it.label)}${n.groupId === it.id ? ' ✓' : ''}`;
    b.onmouseenter = () => (b.style.background = 'var(--accent-soft)');
    b.onmouseleave = () => (b.style.background = 'transparent');
    b.onclick = (e) => { e.stopPropagation(); assignGroup(it.id); };
    pop.appendChild(b);
  });

  const newBtn = document.createElement('button');
  newBtn.style.cssText = 'background:transparent;border:1px dashed var(--border);color:var(--fg-dim);padding:7px 10px;border-radius:7px;cursor:pointer;text-align:left;font-size:13px;font-family:inherit;margin-top:4px;';
  newBtn.textContent = t('add_group');
  newBtn.onclick = (e) => {
    e.stopPropagation();
    closePops();
    promptModal(t('new_group'), t('group_name'), '').then((name) => {
      if (name) {
        const g = createGroup(name.trim());
        pushUndo();
        n.groupId = g.id;
        n.updatedAt = Date.now();
        save();
        renderAll();
      }
    });
  };
  pop.appendChild(newBtn);

  document.body.appendChild(pop);
  const r = el.getBoundingClientRect();
  pop.style.left = r.left + 'px';
  pop.style.top = Math.min(r.bottom + 4, window.innerHeight - pop.offsetHeight - 8) + 'px';
  activeGroupPop = pop;
  setTimeout(() => document.addEventListener('mousedown', closePopsOnce), 0);
}

function closePopsOnce(e) {
  if (activeColorPop && !activeColorPop.contains(e.target)) { closePops(); clearSavedSelection(); }
  if (activeGroupPop && !activeGroupPop.contains(e.target)) { activeGroupPop.remove(); activeGroupPop = null; document.removeEventListener('mousedown', closePopsOnce); clearSavedSelection(); }
}

function openGroupEditPop(anchorEl, g) {
  closePops();
  clearSavedSelection();
  const pop = document.createElement('div');
  pop.className = 'color-pop ctx-menu group-edit-pop';

  const addBtn = (icon, label, onClick, danger = false) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = danger ? 'cm-row cm-danger' : 'cm-row';
    button.innerHTML = menuIcon(icon) + '<span class="cm-label"></span>';
    button.lastElementChild.textContent = label;
    button.onclick = (event) => { event.stopPropagation(); closePops(); onClick(); };
    pop.appendChild(button);
  };

  addBtn('pen', t('rename_group'), () => {
    promptModal(t('rename_group'), t('group_name'), g.name).then((name) => {
      if (name && name.trim()) {
        g.name = name.trim();
        save();
        renderGroupChips();
        renderAll();
      }
    });
  });

  const collapsed = isGroupCollapsed(g.id);
  const count = collapsed ? state.notes.filter((note) => note.groupId === g.id).length : 0;
  const collapseLabel = t(collapsed ? 'group_expand' : 'group_collapse') + (count ? '（' + count + '）' : '');
  addBtn(collapsed ? 'cm-chevron' : 'chevron-down', collapseLabel, () => {
    toggleGroupCollapse(g.id);
  });
  if (!dataReadonly) {
    addBtn('pin', t(g.sidebarPinned === true ? 'sidebar_unpin' : 'sidebar_pin'), () => SidebarGroups.togglePin(g));
    if (SidebarGroups.manual()) addBtn('history', t('sidebar_restore_recent'), () => SidebarGroups.reset(g));
  }

  const colorLabel = document.createElement('div');
  colorLabel.className = 'group-edit-color-label';
  colorLabel.textContent = t('change_color');
  pop.appendChild(colorLabel);

  const colorRow = document.createElement('div');
  colorRow.className = 'group-edit-colors';
  colorRow.setAttribute('role', 'group');
  colorRow.setAttribute('aria-label', t('change_color'));
  ACCENTS.forEach((c) => {
    const s = document.createElement('button');
    const selected = g.color?.toLowerCase() === c;
    s.type = 'button';
    s.className = 'group-edit-color';
    s.style.setProperty('--swatch-color', c);
    s.setAttribute('aria-label', c);
    s.setAttribute('aria-pressed', String(selected));
    if (selected) s.innerHTML = menuIcon('check');
    s.onclick = (e) => {
      e.stopPropagation();
      g.color = c;
      save();
      renderGroupChips();
      closePops();
    };
    colorRow.appendChild(s);
  });
  pop.appendChild(colorRow);

  const separator = document.createElement('div');
  separator.className = 'cm-separator';
  pop.appendChild(separator);

  addBtn('trash', t('delete_group'), () => {
    confirmModal(t('delete_group'), `${t('confirm_delete_group_msg')}（${g.name}）`).then((ok) => {
      if (ok) {
        pushUndo();
        state.groups = state.groups.filter((x) => x.id !== g.id);
        workspaceMemory?.pruneMarks(state.groups);
        if (state.settings.boardInk) delete state.settings.boardInk[g.id];
        state.notes.forEach((n) => { if (n.groupId === g.id) n.groupId = null; });
        if (filter.group === g.id) filter.group = 'all';
        save();
        renderGroupChips();
        renderAll();
        toast(t('toast_group_deleted'));
      }
    });
  }, true);

  document.body.appendChild(pop);
  const anchor = anchorEl.getBoundingClientRect();
  const below = anchor.bottom + 4;
  const above = anchor.top - pop.offsetHeight - 4;
  const topLimit = window.innerHeight - pop.offsetHeight - 8;
  pop.style.left = Math.max(8, Math.min(anchor.left, window.innerWidth - pop.offsetWidth - 8)) + 'px';
  pop.style.top = Math.max(8, below <= topLimit ? below : above >= 8 ? above : topLimit) + 'px';
  pop.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape') return;
    event.preventDefault();
    event.stopPropagation();
    closePops();
    anchorEl.focus({ preventScroll: true });
  });
  activeColorPop = pop;
  pop.querySelector('button').focus({ preventScroll: true });
  setTimeout(() => document.addEventListener('mousedown', closePopsOnce), 0);
}

/* 【预留 API，当前生产代码无调用点】
   原用于在右键菜单底部附加「外观」控制（亚克力开关 + 透明度滑杆）。
   2026-09-23 起该控件已归位到「设置 → 外观」（#menuOpacity / #menuAcrylicToggle，
   绑定见 bind/appearance-bind.js，初始同步见 settings-panel.js 的 syncSettingsInputs）。
   移出理由：菜单外观是与当前便签无关的**全局**设置，挂在每次右键里既是噪音，
   也易误触（拖动滑杆会立刻改全局并落盘）。
   暂保留本函数以备将来需要「就地快捷调节」时复用；确认不再需要可直接删除（同步改下方 return 导出）。 */
function appendMenuAppearanceFooter(pop) {
  if (typeof applyMenuAppearance !== 'function') return;
  const row = document.createElement('div');
  row.className = 'cm-opacity-row';
  const op = (state.settings.menuOpacity != null) ? state.settings.menuOpacity : 88;
  const acrylic = !!state.settings.menuAcrylic;
  row.innerHTML = `<span>${t('ctx_menu_opacity')}</span>
    <input type="range" class="cm-opacity" min="30" max="100" value="${op}" />
    <label><input type="checkbox" class="cm-acrylic" ${acrylic ? 'checked' : ''}/>${t('ctx_menu_acrylic')}</label>`;
  pop.appendChild(row);
  const range = row.querySelector('.cm-opacity');
  const cb = row.querySelector('.cm-acrylic');
  range.addEventListener('input', (e) => {
    e.stopPropagation();
    state.settings.menuOpacity = Number(range.value);
    applyMenuAppearance();
    save();
  });
  cb.addEventListener('change', (e) => {
    e.stopPropagation();
    state.settings.menuAcrylic = cb.checked;
    applyMenuAppearance();
    save();
  });
}

  return { closePops, showBoardContextMenu, showNoteContextMenu, openColorPop, openGroupPop, closePopsOnce, openGroupEditPop, appendMenuAppearanceFooter, exportNoteAsMarkdown };
}));
