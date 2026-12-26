/* system/ipc-bridge.js
   承接 init() 的「主进程 IPC 订阅 + 全局键盘/鼠标监听」注册。
   只搬注册动作，不改注册顺序；启动编排仍保留在 app.js 的 init()。
   沿用项目 UMD 惯例：Node 走 module.exports；浏览器挂 root.systemIpcBridge + 顶层全局。 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    const fns = factory();
    root.systemIpcBridge = fns;
    Object.keys(fns).forEach((k) => { root[k] = fns[k]; });
  }
}(typeof self !== 'undefined' ? self : null, function () {
  'use strict';

/* ——— 全局输入监听：空格平移 / 撤销重做快捷键 / 拖入拦截 / 选区与表格失焦 ——— */
function bindGlobalInput() {
  // 空格+左键拖 = 平移画布（空格仅在该编辑器未聚焦时生效，避免干扰输入空格）
  window.addEventListener('keydown', (e) => {
    if (e.code !== 'Space') return;
    const t = e.target;
    if (t instanceof Element && t.closest('input, textarea, select, button, [contenteditable="true"]')) return;
    if (state.settings.viewMode !== 'board') return;
    e.preventDefault();
    spaceDown = true;
    document.body.classList.add('pan-mode');
  });
  window.addEventListener('keyup', (e) => {
    if (e.code !== 'Space') return;
    spaceDown = false;
    document.body.classList.remove('pan-mode');
  });
  window.addEventListener('blur', () => {
    spaceDown = false;
    document.body.classList.remove('pan-mode');
  });

  // 结构操作撤销/重做：走「应用级(app)」快捷键体系（可改键）；输入/编辑区内交给浏览器原生撤销/重做
  const isEditableTarget = (t) => t && t.closest && t.closest('input, textarea, select, [contenteditable="true"]');
  window.addEventListener('keydown', (e) => {
    if (!e.ctrlKey || e.altKey || e.shiftKey || e.metaKey || e.key.toLowerCase() !== 'k' ||
        e.defaultPrevented || e.isComposing || e.keyCode === 229) return;
    const search = $('#searchInput');
    if (!(search instanceof HTMLInputElement) || !search.hasAttribute('aria-keyshortcuts') ||
        !search.offsetWidth || search.disabled || search.closest('[inert]') ||
        document.querySelector('dialog[open], [data-modal-overlay], [id$="Overlay"]:not(.hidden), :popover-open')) return;
    e.preventDefault();
    search.focus();
    search.select();
  });
  window.addEventListener('keydown', (e) => {
    if (isEditableTarget(e.target)) return;
    if (dataReadonly) {
      // 只读：仅放行复制等无副作用操作，撤销/重做会改结构并触发写入，直接拦截
      const sc0 = Shortcuts.whichShortcut(e, state.settings, 'app');
      if (sc0 === 'undo' || sc0 === 'redo') e.preventDefault();
      return;
    }
    const sc = Shortcuts.whichShortcut(e, state.settings, 'app');
    if (sc === 'undo') { e.preventDefault(); undo(); }
    else if (sc === 'redo') { e.preventDefault(); redo(); }
  });

  // 阻止拖入文件/链接时浏览器默认导航（否则会打开空白窗口）
  window.addEventListener('dragover', (e) => { e.preventDefault(); });
  window.addEventListener('drop', (e) => { e.preventDefault(); });

  document.addEventListener('mousedown', (e) => {
    const t = e.target;
    if (t instanceof Element && t.closest('#btnDocFind, #docFind')) return;
    if (savedRange && !(t instanceof Element && t.closest('.doc-fmt-btn'))) return;
    if (!(t instanceof Element && t.closest('.t-image, .doc-fmt-btn, .t-color'))) return;
    const sel = window.getSelection();
    if (!sel || !sel.rangeCount) return;
    const node = sel.anchorNode;
    if (!node) return;
    const content = node instanceof Element
      ? node.closest('.note-content, .doc-content')
      : (node.parentElement && node.parentElement.closest('.note-content, .doc-content'));
    if (!content) return;
    savedRange = sel.getRangeAt(0).cloneRange();
    savedSelText = sel.toString();
    const noteEl = content.closest('[data-id]');
    savedNoteId = noteEl ? noteEl.getAttribute('data-id') : (docNoteId || null);
  }, true);

  document.addEventListener('mousedown', (e) => {
    if (!(e.target instanceof Element)) return;
    if (!e.target.closest('.inline-img')) {
      $$('.inline-img.selected').forEach((x) => x.classList.remove('selected'));
    }
    if (activeTableEl && !activeTableEl.contains(e.target) && !(activeTableToolbar && activeTableToolbar.contains(e.target))) {
      deselectTable();
    }
  });
}

/* ——— 主进程 IPC 订阅（全部注册动作，顺序与原 init 保持一致） ——— */
function registerIpc() {
  window.api.onCreateNote(() => {
    if (state.settings.viewMode === 'todo') {
      const n = createEmptyTodoNote();
      openReminder(n);
    } else {
      createNote();
    }
  });

  window.api.onAlwaysOnTop((flag) => {
    state.settings.alwaysOnTop = flag;
    const pinBtn = $('#btnPin');
    if (pinBtn) {
      pinBtn.classList.toggle('active', !!flag);
      pinBtn.setAttribute('aria-pressed', String(!!flag));
    }
  });

  window.api.onMaximized((flag) => {
    document.body.classList.toggle('maximized', !!flag);
  });

  // 关闭确认：主进程询问 → 弹主题化选择框 → 回传决定
  window.api.onCloseRequest(async (intent) => {
    const historyDialog = document.querySelector('#noteHistory');
    if (historyDialog instanceof HTMLDialogElement) {
      if (historyDialog.getAttribute('aria-busy') === 'true') return window.api.replyCloseDecision('cancel');
      historyDialog.close();
    }
    if (intent !== 'quit' && closeDecisionResolve) {
      $('#btnCloseCancel').focus({ preventScroll: true });
      return;
    }
    const choice = intent === 'quit' ? 'quit' : await showCloseDecisionModal();
    // 正常退出前等待主进程确认落盘；失败时留在应用中，避免把未保存改动丢掉。
    if (choice === 'quit' && !dataReadonly && !(await saveNow())) {
      window.api.replyCloseDecision('cancel');
      return;
    }
    if (choice) window.api.replyCloseDecision(choice);
    else window.api.replyCloseDecision('cancel');
  });
  window.api.onWindowSaveFailed(() => reportSaveError(new Error('独立便签保存失败')));

  window.api.onUpdateAvailable(async (info) => {
    const ver = (info && info.version) || '';
    const ok = await confirmModal(t('update_available_title'), t('update_available_msg').replace('{v}', ver));
    if (ok) {
      // 下载失败不再静默：主进程 downloadUpdate 的异常会回传（此前未 await 导致点了没反应）
      const r = await window.api.downloadUpdate();
      if (r && r.ok === false) toast(t('update_download_fail') + (r.error ? (' ' + r.error) : ''), { tone: 'error', channel: 'update' });
    }
  });
  window.api.onUpdateDownloaded(async (info) => {
    const ver = (info && info.version) || '';
    const ok = await confirmModal(t('update_ready_title'), t('update_ready_msg').replace('{v}', ver));
    if (!ok) return;
    // 更新处理会直接销毁窗口，先等待主窗口及独立便签的待保存内容落盘。
    if (!dataReadonly && !(await saveNow())) return;
    try {
      const result = await window.api.quitAndInstall();
      if (result && result.ok === false) toast(t('toast_save_failed') + (result.error ? (' ' + result.error) : ''), { tone: 'error', channel: 'update' });
    } catch (err) {
      reportSaveError(err);
    }
  });

  window.api.onReminderOpen((id) => {
    if (alarmNoteId === id) dismissAlarm();
    if (docNoteId !== id || !docPickerReturn) openNoteDetail(id);
  });
  window.api.onReminderFired((id, at) => {
    const n = state.notes.find((x) => x.id === id);
    if (n?.reminder?.enabled && !n.reminder.fired && (!at || n.reminder.time === at)) {
      const next = Recurrence.next(n.reminder, Date.now());
      if (next) n.reminder.time = next;
      else n.reminder.fired = true;
      void saveNow();
      renderAll();
      showAlarmModal(n);
      const el = document.querySelector('[data-id="' + CSS.escape(id) + '"]');
      if (el) el.scrollIntoView({ behavior: preferredScrollBehavior(), block: 'center' });
    }
  });

  window.api.onNoteChanged((note) => {
    if (note.gadget) {
      const current = state.notes.find(item => item.id === note.id && item.gadget?.kind === note.gadget.kind);
      if (current) {
        Object.assign(current.gadget, note.gadget);
        boardEls.get(note.id)?.__refreshGadget?.();
      }
      return;
    }
    state.notes = state.notes.map((n) => (n.id === note.id ? mergeDetachedEdits(n, note) : n));
    // UX-20A：独立窗标题变化只刷新桌面便签摘要，不重渲染编辑器/焦点。
    if (typeof renderDesktopNotes === 'function') renderDesktopNotes();
  });

  window.api.onNoteUnpinned((id) => {
    const n = state.notes.find((x) => x.id === id);
    if (n) {
      if (n.desktopPin && !n.archived) rememberUnpinned(id);
      n.desktopPin = false;
      save();
      renderAll();
    }
  });

  window.api.onNoteDeleted((id) => {
    const idx = state.notes.findIndex((x) => x.id === id);
    if (idx >= 0) {
      const n = state.notes[idx];
      state.notes.splice(idx, 1);
      n.desktopPin = false;
      state.trash.push({ note: n, deletedAt: Date.now() });
      if (docNoteId === id) docNoteId = null;
      save();
      renderAll();
      renderTrashPanel();
      showRemovalToast([n]);
    }
  });

  window.api.onReminderSound((info) => {
    playReminderSound(info);
  });

  window.api.onFontSize((v) => {
    if (v && v !== state.settings.fontSize) {
      state.settings.fontSize = v;
      const fs = $('#fontSize');
      if (fs) fs.value = String(v);
      applyTheme();
    }
  });

  // 钉窗右键菜单调整「便签不透明度」：同步全局设置并实时应用到所有便签卡片
  window.api.onNoteOpacitySetting((v) => {
    if (typeof v === 'number' && v <= 100 && state.settings.noteOpacity !== v) {
      state.settings.noteOpacity = v;
      applyTheme();
      save();
    }
  });

  window.addEventListener('beforeunload', () => {
    if (dataReadonly) return;
    window.api.saveData(AppState.workspaceData()).catch(reportSaveError);
  });
}

  return { bindGlobalInput, registerIpc };
}));
