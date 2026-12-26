/* panels/batch-select.js
   沿用项目 UMD 惯例：Node 走 module.exports；浏览器挂 root.batchSelectView + 顶层全局。
   —— 本模块的函数通过顶层全局访问其他模块（与 board-layout.js 等同构）。 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    const fns = factory();
    root.batchSelectView = fns;
    Object.keys(fns).forEach((k) => { root[k] = fns[k]; });
  }
}(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

/* ============ 批量选中 ============ */
// 进入批量 UI（不切换开关）：显示批量工具条 + 进入 multi-select 态，供框选等批量入口复用
function ensureMultiSelectActive() {
  if (globalThis.BoardFind && linkOrigin?.around) returnFromLink();
  globalThis.BoardNavigation?.reset();
  if (!multiSelect) {
    multiSelect = true;
    globalThis.BoardFind?.update();
    document.body.classList.add('multi-select');
    const toggle = $('#btnBatchToggle');
    if (toggle) toggle.classList.add('active');
    $('#batchBar').classList.remove('hidden');
    syncCanvasLinks();
    syncCanvasInk();
    syncCanvasGadgets();
  }
  syncSelectedVisual();
}

// 框选：空白背景左键拖拽画出一个选择框，框内（与框相交）的可见便签被选中并进入批量 UI。
// 纯逻辑（矩形相交判定）复用 BoardLayout.rectsIntersect。
function startBoxSelect(e) {
  const board = $('#board');
  const z = boardZoom();
  const rect = board.getBoundingClientRect();
  const startBX = (e.clientX - rect.left) / z;
  const startBY = (e.clientY - rect.top) / z;
  let active = false;
  let marquee = null;
  let cur = { x: startBX, y: startBY, w: 0, h: 0 };

  const onMove = (ev) => {
    const bx = (ev.clientX - rect.left) / z;
    const by = (ev.clientY - rect.top) / z;
    if (!active) {
      const dist = Math.abs(ev.clientX - e.clientX) + Math.abs(ev.clientY - e.clientY);
      if (dist < 4) return;
      active = true;
      marquee = document.createElement('div');
      marquee.id = 'marquee';
      board.appendChild(marquee);
    }
    const x = Math.min(startBX, bx);
    const y = Math.min(startBY, by);
    const w = Math.abs(bx - startBX);
    const h = Math.abs(by - startBY);
    cur = { x, y, w, h };
    marquee.style.left = x + 'px';
    marquee.style.top = y + 'px';
    marquee.style.width = w + 'px';
    marquee.style.height = h + 'px';
  };
  const onUp = () => {
    document.removeEventListener('pointermove', onMove);
    document.removeEventListener('pointerup', onUp);
    document.removeEventListener('pointercancel', onUp);
    if (marquee) marquee.remove();
    if (active) {
      selectedNotes.clear();
      visibleNotes().forEach((n) => {
        const p = effPos(n);
        const nr = { x: p.x, y: p.y, w: n.w || LAYOUT.defaultW, h: n.h || LAYOUT.defaultH };
        if (BoardLayout.rectsIntersect(nr, cur)) selectedNotes.add(n.id);
      });
      if (selectedNotes.size) ensureMultiSelectActive();
      else clearSelection();
    } else {
      // 空白处单击：取消全部选择（不新建，双击仍负责新建）
      if (selectedNotes.size) clearSelection();
    }
  };
  document.addEventListener('pointermove', onMove);
  document.addEventListener('pointerup', onUp);
  document.addEventListener('pointercancel', onUp);
}

function selectAllVisible() {
  visibleNotes().forEach((n) => selectedNotes.add(n.id));
  syncSelectedVisual();
}

function toggleMultiSelect() {
  if (globalThis.BoardFind && linkOrigin?.around) returnFromLink();
  globalThis.BoardNavigation?.reset();
  multiSelect = !multiSelect;
  globalThis.BoardFind?.update();
  syncCanvasLinks();
  syncCanvasInk();
  syncCanvasGadgets();
  document.body.classList.toggle('multi-select', multiSelect);
  const toggle = $('#btnBatchToggle');
  if (toggle) toggle.classList.toggle('active', multiSelect);
  if (multiSelect) {
    selectedNotes.clear();
    // 进入批量模式：若正聚焦在某个可编辑区，先失焦，避免后续点击直接进入编辑
    const ae = document.activeElement;
    if (ae && ae !== document.body && ae.blur) ae.blur();
    syncSelectedVisual();
    $('#batchBar').classList.remove('hidden');
  } else {
    clearSelection();
  }
}

function clearSelection() {
  selectedNotes.clear();
  syncSelectedVisual();
  if (!multiSelect) $('#batchBar').classList.add('hidden');
  updateBatchCount();
}

function syncSelectedVisual() {
  const visibleIds = new Set(visibleNotes().map((n) => n.id));
  $$('.note, .memo-row').forEach((el) => {
    el.classList.toggle('selected', selectedNotes.has(el.dataset.id));
  });
  // 保持选中集只含可见便签（避免筛选/分组后仍留着看不见的）
  for (const id of Array.from(selectedNotes)) {
    if (!visibleIds.has(id)) selectedNotes.delete(id);
  }
  if (multiSelect && state.settings.viewMode === 'board') scheduleCanvasLinks();
  updateBatchCount();
}

function toggleSelectNote(id) {
  if (selectedNotes.has(id)) selectedNotes.delete(id);
  else selectedNotes.add(id);
  syncSelectedVisual();
}

function updateBatchCount() {
  const el = $('#batchCount');
  if (el) el.textContent = t('batch_selected_count').replace('{n}', selectedNotes.size);
  for (const id of ['btnBatchClear', 'btnBatchMove', 'btnBatchDelete']) {
    const button = document.getElementById(id);
    if (button) button.disabled = selectedNotes.size === 0;
  }
  const arrange = $('#btnBatchArrange');
  if (arrange) {
    const onBoard = state.settings.viewMode === 'board';
    arrange.classList.toggle('hidden', !onBoard);
    arrange.disabled = !onBoard || selectedNotes.size === 0;
    window.FineLayout?.sync(onBoard, selectedNotes.size);
  }
}

function batchDeleteSelected() {
  const ids = Array.from(selectedNotes);
  if (!ids.length) return;
  const count = ids.length;
  pushUndo();
  const idSet = new Set(ids);
  const removed = state.notes.filter((n) => idSet.has(n.id));
  state.notes = state.notes.filter((n) => !idSet.has(n.id));
  removed.forEach((n) => {
    if (n.desktopPin) window.api.unpinFromDesktop(n.id);
    n.desktopPin = false;
    state.trash.push({ note: n, deletedAt: Date.now() });
  });
  clearSelection();
  save();
  renderAll('cards');
  showRemovalToast(removed, t('toast_batch_deleted').replace('{n}', count));
}

function batchMoveSelected() {
  const ids = Array.from(selectedNotes);
  if (!ids.length) return;
  openGroupPopForBatch();
}

function setBatchGroup(groupId) {
  const count = selectedNotes.size;
  if (!count) return;
  pushUndo();
  const idSet = new Set(selectedNotes);
  state.notes.forEach((n) => {
    if (idSet.has(n.id)) n.groupId = groupId;
  });
  clearSelection();
  save();
  renderAll();
  toast(t('toast_batch_moved').replace('{n}', count));
}

function openGroupPopForBatch() {
  closePops();
  const pop = document.createElement('div');
  pop.className = 'color-pop ctx-menu';
  pop.style.gridTemplateColumns = '1fr';
  pop.style.minWidth = '150px';
  pop.style.padding = '5px';

  const mkItem = (label, labelColor, onClick, active) => {
    const b = document.createElement('button');
    b.style.cssText = 'background:transparent;border:none;color:var(--fg);padding:6px 10px;border-radius:6px;cursor:pointer;text-align:left;font-size:12.5px;font-family:inherit;width:100%;display:flex;align-items:center;gap:8px;';
    b.innerHTML = `<span class="dot" style="background:${labelColor};width:10px;height:10px;border-radius:50%;flex-shrink:0"></span><span>${label}</span>`;
    if (active) b.style.background = 'var(--accent-soft)';
    b.onmouseenter = () => (b.style.background = 'var(--accent-soft)');
    b.onmouseleave = () => (b.style.background = active ? 'var(--accent-soft)' : 'transparent');
    b.onclick = () => { closePops(); onClick(); };
    pop.appendChild(b);
  };

  mkItem(t('ungrouped'), '#999', () => setBatchGroup(null), false);
  state.groups.forEach((g) => {
    mkItem(escapeHtml(g.name), g.color, () => setBatchGroup(g.id), false);
  });

  const rect = ($('#batchBar') || document.body).getBoundingClientRect();
  const elW = $('#btnBatchMove');
  const anchor = (elW || $('#batchBar') || document.body).getBoundingClientRect();
  document.body.appendChild(pop);
  const x = Math.max(8, Math.min(anchor.left, window.innerWidth - pop.offsetWidth - 8));
  const y = Math.max(8, Math.min(anchor.top - pop.offsetHeight - 6, window.innerHeight - pop.offsetHeight - 8));
  pop.style.left = x + 'px';
  pop.style.top = y + 'px';
  activeColorPop = pop;
  setTimeout(() => document.addEventListener('mousedown', closePopsOnce), 0);
}

  return { startBoxSelect, ensureMultiSelectActive, selectAllVisible, toggleMultiSelect, clearSelection, syncSelectedVisual, toggleSelectNote, updateBatchCount, batchDeleteSelected, batchMoveSelected, setBatchGroup, openGroupPopForBatch };
}));
