/* panels/trash-panel.js
   沿用项目 UMD 惯例：Node 走 module.exports；浏览器挂 root.trashPanelView + 顶层全局。
   —— 本模块的函数通过顶层全局访问其他模块（与 board-layout.js 等同构）。 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    const fns = factory();
    root.trashPanelView = fns;
    Object.keys(fns).forEach((k) => { root[k] = fns[k]; });
  }
}(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

/* ============ 回收站 ============ */
function deleteNote(id) {
  const n = state.notes.find((x) => x.id === id);
  if (!n) return;
  pushUndo();
  if (n.desktopPin) window.api.unpinFromDesktop(id);
  n.desktopPin = false;
  state.notes = state.notes.filter((x) => x.id !== id);
  state.trash.push({ note: n, deletedAt: Date.now() });
  closePops();
  save();
  renderAll('cards');
  showRemovalToast([n]);
}

function purgeTrash() {
  const days = Number(state.settings.recycleBinDays != null ? state.settings.recycleBinDays : 7);
  if (!days) return;
  const cutoff = Date.now() - days * 86400000;
  const before = state.trash.length;
  state.trash = state.trash.filter((t) => t.deletedAt >= cutoff);
  if (state.trash.length !== before) {
    pruneNoteLinks(state);
    save();
  }
}

function showRemovalToast(notes, message = t('toast_removed')) {
  // 仅恢复本次实际删除的对象，期间的新编辑、其他删除和撤销不受影响。
  const targets = new Set(notes);
  toast(message, { label: t('undo'), run: () => restoreTrashEntries(entry => targets.has(entry.note)) });
}

function restoreTrashItem(id) {
  restoreTrashEntries(entry => entry.note.id === id);
}

function restoreTrashEntries(matches) {
  if (dataReadonly) return;
  const taken = new Set(state.notes.map(note => note.id));
  const restored = [];
  const remaining = state.trash.filter(entry => {
    if (!matches(entry) || taken.has(entry.note.id)) return true;
    taken.add(entry.note.id);
    restored.push(entry.note);
    return false;
  });
  if (!restored.length) return;
  pushUndo();
  state.trash = remaining;
  for (const note of restored) {
    note.desktopPin = false;
    state.notes.push(note);
  }
  ensureOrder();
  save();
  renderAll('cards');
  renderTrashPanel();
  toast(t('toast_restored'));
}

function deleteTrashItem(id) {
  state.trash = state.trash.filter((t) => t.note.id !== id);
  pruneNoteLinks(state);
  save();
  renderTrashPanel();
}

function emptyTrash() {
  state.trash = [];
  pruneNoteLinks(state);
  save();
  renderTrashPanel();
  toast(t('toast_trash_empty'));
}

function renderTrashPanel() {
  const wrap = $('#trashList');
  if (!wrap) return;
  purgeTrash();
  if (state.trash.length === 0) {
    wrap.innerHTML = `<div class="trash-empty">${t('trash_empty')}</div>`;
    return;
  }
  wrap.innerHTML = '';
  state.trash.slice().sort((a, b) => b.deletedAt - a.deletedAt).forEach((tr) => {
    const n = tr.note;
    const el = document.createElement('div');
    el.className = 'trash-item';
    const title = n.title ? n.title.slice(0, 40) : noteSummary(n, 40) || t('untitled');
    el.innerHTML = `
      <span class="trash-color" style="background:${n.color}"></span>
      <div class="trash-info">
        <div class="trash-title">${escapeHtml(title)}</div>
        <div class="trash-date">${t('deleted_at')}${formatDate(tr.deletedAt)}</div>
      </div>
      <button class="restore" title="${t('restore_note')}">${t('restore_note')}</button>
      <button class="del" title="${t('delete_forever')}">${t('delete')}</button>`;
    $('.restore', el).onclick = () => restoreTrashItem(n.id);
    $('.del', el).onclick = async () => {
      if (await confirmModal(t('delete'), t('history_delete'))) deleteTrashItem(n.id);
    };
    wrap.appendChild(el);
  });
}

  return { showRemovalToast, purgeTrash, restoreTrashItem, deleteTrashItem, emptyTrash, renderTrashPanel, deleteNote };
}));
