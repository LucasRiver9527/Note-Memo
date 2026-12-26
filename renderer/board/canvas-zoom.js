/* 画布视口缩放与平移。延续工作区模块的 UMD 接口。 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    const fns = factory();
    root.canvasZoomView = fns;
    Object.keys(fns).forEach((k) => { root[k] = fns[k]; });
  }
}(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

/* ============ 画布缩放 / 平移 ============ */
// The editing subtree stays mounted. Summary text uses the same inert text
// extraction as search. Build it only on the first zoom-out or after edits.
function prepareZoomCard(card) {
  const n = card.__boundNote;
  if (!n || card.querySelector('.zoom-preview')) return;
  const preview = document.createElement('button');
  preview.type = 'button';
  preview.className = 'zoom-preview';
  const title = document.createElement('strong');
  title.textContent = n.gadget ? t('gadget_' + n.gadget.kind) : n.title || t('untitled');
  preview.title = t('zoom_edit') + ' · ' + title.textContent;
  const group = document.createElement('span');
  group.className = 'zoom-group';
  group.textContent = card.querySelector('.group-tag')?.textContent.trim() || t('ungrouped');
  const text = document.createElement('span');
  text.className = 'zoom-text';
  let icon = n.pinned ? 'pin' : n.reminder?.enabled ? 'clock' : n.contentLocked ? 'lock' : '';
  if (n.type === 'todo') {
    const items = n.items || [];
    group.textContent = items.filter(i => i.done).length + '/' + items.length + ' · ' + group.textContent;
    text.textContent = items.find(i => !i.done)?.text || items[0]?.text;
    icon ||= 'todo';
  } else if (n.gadget) {
    icon ||= n.gadget.kind === 'timer' ? 'clock' : 'calendar';
    text.textContent = n.gadget.text || '';
  } else {
    text.textContent = noteSearchUnits(n)[0]?.slice(0,150) || '';
  }
  const photo = card.querySelector('.board-cover img, .note-content .inline-img img');
  if (photo) {
    const image = document.createElement('img');
    image.src = photo.src;
    image.alt = '';
    image.style.objectPosition = photo.style.objectPosition;
    preview.append(image);
    icon ||= 'image';
  }
  if (icon) group.insertAdjacentHTML('afterbegin','<svg aria-hidden="true" class="ui-icon"><use href="#ui-'+icon+'"/></svg>');
  preview.append(title,text);
  if (!photo && n.ink?.length) preview.append(memoDrawing(n.ink));
  preview.append(group);
  card.append(preview);
}

function invalidateZoomCard(card) {
  const preview = card?.querySelector('.zoom-preview');
  if (!preview) return;
  preview.remove();
  if (card.parentElement?.dataset.density) prepareZoomCard(card);
}

function updateDensity(board, zoom) {
  const level = zoom >= .8 ? '' : zoom >= .5 ? 'summary' : zoom >= .25 ? 'group' : 'dot';
  if (board.dataset.density === level) return;
  if (level && !board.dataset.density) for (const card of boardEls.values()) prepareZoomCard(card);
  board.dataset.density = level;
}

function boardZoom() {
  return window.BoardNavigation?.zoom || window.BoardFind?.zoom() || state.settings.boardZoom || 1;
}

// 把 #board 的已算好的未缩放尺寸（dataset.uw/uh）套用当前缩放：width/height *= zoom + transform: scale。
// 缩放作用于 #board（transform-origin:0 0），这样便签的 left/top 仍用未缩放坐标，视觉按 zoom 放大。
function setBoardScaledSize() {
  const board = $('#board');
  if (!board) return;
  const z = boardZoom();
  const uw = parseFloat(board.dataset.uw) || (board.clientWidth + 100);
  const uh = parseFloat(board.dataset.uh) || (board.clientHeight + 100);
  board.style.width = (uw * z) + 'px';
  board.style.height = (uh * z) + 'px';
  board.style.transform = 'scale(' + z + ')';
  board.style.transformOrigin = '0 0';
  updateDensity(board, z);
  window.BoardFind?.requestAway();
}

// 页头缩放入口只在便签画布显示。
function syncZoomToolbar() {
  const wrap = $('#canvasToolbar');
  if (!wrap) return;
  const settingsOpen = $('#settingsPanel') && !$('#settingsPanel').classList.contains('hidden');
  const boardView = state.settings.viewMode === 'board';
  const show = boardView && !settingsOpen && !docPickerReturn;
  wrap.classList.toggle('hidden', !show);
  if (!show) wrap.classList.remove('expanded');
  const expanded = wrap.classList.contains('expanded');
  $('#ctGroup').inert = !expanded;
  $('#btnZoomFit').disabled = !boardEls.size;
  $('#btnOverview').disabled = !BoardNavigation.available;
  const ratio = Math.round(boardZoom() * 100) + '%';
  const toggle = $('#ctExpand');
  const action = t(expanded ? 'canvas_zoom_toggle_close' : 'canvas_zoom_toggle');
  $('#zoomLabel').textContent = ratio;
  toggle.title = action;
  toggle.setAttribute('aria-expanded', String(expanded));
  toggle.setAttribute('aria-label', action + ' · ' + ratio);
}

// 调整缩放。anchor：{ mode: 'cursor'|'center'|'reset', x, y }。
function applyBoardZoomRatio(newRatio, anchor) {
  WorkspaceMotion.interrupt();
  if (BoardNavigation.zoom) return BoardNavigation.setZoom(newRatio);
  const canvas = $('#canvas');
  const board = $('#board');
  if (!canvas || !board) return;
  const oldZ = boardZoom();
  const newZ = clampZoom(newRatio);
  if (newZ === oldZ) return;
  const cRect = canvas.getBoundingClientRect();
  const bRect = board.getBoundingClientRect();
  const anchorObj = anchor || {};
  const useCursor = anchorObj.mode === 'cursor';
  const refScreenX = useCursor ? (anchorObj.x != null ? anchorObj.x : cRect.left + cRect.width / 2) : cRect.left + cRect.width / 2;
  const refScreenY = useCursor ? (anchorObj.y != null ? anchorObj.y : cRect.top + cRect.height / 2) : cRect.top + cRect.height / 2;
  // 参考点（光标/中心）在「未缩放板坐标」上的位置
  const refX = (refScreenX - bRect.left) / oldZ;
  const refY = (refScreenY - bRect.top) / oldZ;
  const temporary = window.BoardFind?.setZoom(newZ);
  if (!temporary) {
    state.settings.boardZoom = newZ;
    workspaceMemory?.setZoom(newZ);
  }
  setBoardScaledSize();
  // 让参考点在新缩放下仍落在原屏幕位置：scrollLeft = cRect.left + refX*newZ - refScreenX
  canvas.scrollLeft = Math.max(0, cRect.left + refX * newZ - refScreenX);
  canvas.scrollTop = Math.max(0, cRect.top + refY * newZ - refScreenY);
  syncZoomToolbar();
  scheduleCanvasLinks();
  if (!temporary) save();
}

function fitVisibleNotes() {
  BoardNavigation.exit();
  const canvas = $('#canvas');
  // 使用当前渲染的卡片，排除搜索隐藏项、折叠分组、钉桌便签与画布背景笔迹。
  const rects = Array.from(boardEls.values(), el => ({
    x: el.offsetLeft, y: el.offsetTop, w: el.offsetWidth, h: el.offsetHeight
  }));
  const fit = BoardLayout.fitNoteBounds(rects, canvas.clientWidth, canvas.clientHeight);
  if (!fit) return;
  applyBoardZoomRatio(fit.zoom);
  // 即使缩放比例不变，也要把滚出视口的卡片带回来。
  canvas.scrollTo(fit.x, fit.y);
  if (fit.limited) toast(t('canvas_fit_limit'));
}

function zoomStep(dir) {
  applyBoardZoomRatio(boardZoom() + dir * LAYOUT.zoomStep, { mode: 'center' });
}

function zoomReset() {
  applyBoardZoomRatio(1, {mode:'center'});
}

function startCanvasPan(e) {
  const canvas = $('#canvas');
  const pointerId = e.pointerId;
  let startX = e.clientX;
  let startY = e.clientY;
  const focused = BoardNavigation.anchor;
  const sl = canvas.scrollLeft;
  const st = canvas.scrollTop;
  canvas.style.cursor = 'grabbing';
  document.body.classList.add('panning');
  canvas.setPointerCapture(pointerId);
  const onMove = (ev) => {
    if (ev.pointerId !== pointerId) return;
    if (focused !== BoardNavigation.anchor) return onUp();
    if (focused) {
      BoardNavigation.pan(ev.clientX - startX, ev.clientY - startY);
      startX = ev.clientX;
      startY = ev.clientY;
      return;
    }
    canvas.scrollLeft = Math.max(0, sl - (ev.clientX - startX));
    canvas.scrollTop = Math.max(0, st - (ev.clientY - startY));
  };
  const onUp = () => {
    document.removeEventListener('pointermove', onMove);
    document.removeEventListener('pointerup', onUp);
    document.removeEventListener('pointercancel', onUp);
    window.removeEventListener('blur', onUp);
    if (canvas.hasPointerCapture(pointerId)) canvas.releasePointerCapture(pointerId);
    canvas.style.cursor = '';
    document.body.classList.remove('panning');
  };
  document.addEventListener('pointermove', onMove);
  document.addEventListener('pointerup', onUp);
  document.addEventListener('pointercancel', onUp);
  window.addEventListener('blur', onUp);
}

  return { prepareZoomCard, invalidateZoomCard, boardZoom, setBoardScaledSize, syncZoomToolbar, applyBoardZoomRatio, fitVisibleNotes, zoomStep, zoomReset, startCanvasPan };
}));
