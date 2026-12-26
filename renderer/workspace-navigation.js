'use strict';

// 工作区视图切换、详情导航及来源视图的位置和焦点恢复。
function openNoteDetail(id, trigger) {
  if (!state.notes.some((note) => note.id === id && !note.gadget)) return;
  const canvas = $('#canvas');
  const source = trigger?.closest('.note, .memo-row, .todo-line, .doc-pick-item');
  const from = WorkspaceMotion.surface(source);
  BoardNavigation.exit();
  docPickerReturn = {
    id, mode: state.settings.viewMode, top: canvas.scrollTop, left: canvas.scrollLeft,
    rowId: source?.dataset.item,
    more: !!trigger?.closest('.t-more'),
    memoTarget: trigger?.closest('.memo-photo') ? '.memo-photo' :
      trigger?.closest('.memo-open-detail') ? '.note-content' : null,
    fromRecent: !!trigger?.closest('#recentNotes'),
    fromMatches: !!trigger?.closest('#otherMatches'),
  };
  docNoteId = id;
  renderAll();
  if (filter.query.trim() || filter.archive) canvas.scrollTo(0, 0);
  $('#btnDocBack')?.focus({ preventScroll: true });
  WorkspaceMotion.detail(from, $('#docList .doc-editor'));
}

function returnFromNoteDetail(restoreFocus = true) {
  const origin = docPickerReturn;
  const from = restoreFocus && origin && WorkspaceMotion.surface($('#docList .doc-editor'));
  docPickerReturn = null;
  docNoteId = null;
  renderAll();
  if (!origin) return;
  $('#canvas').scrollTo(origin.left, origin.top);
  if (!restoreFocus) return;
  if (origin.findPanel && window.BoardFind?.resume(origin.findPanel)) return;
  if (origin.fromMatches) {
    const panel = $('#otherMatches');
    panel.open = true;
    requestAnimationFrame(() => {
      const target = $$('.match-row', panel).find(el => el.dataset.id === origin.id);
      (target || $('#searchInput')).focus({ preventScroll: true });
    });
    return;
  }
  if (origin.fromRecent) {
    $('#searchInput').focus({ preventScroll: true });
    return;
  }
  const rows = { board: '#board .note', memo: '#memoList .memo-row',
    todo: '#todoList .todo-line', doc: '#docList .doc-pick-item' };
  const row = $$(rows[origin.mode]).find((item) =>
    (item.dataset.id || item.dataset.note) === origin.id && item.dataset.item === origin.rowId);
  const target = origin.mode === 'doc' ? row : row?.querySelector(
    origin.mode === 'todo' ? '[data-goto]' : origin.more ? '.t-more' : origin.memoTarget || '.note-title'
  );
  (target || $('#searchInput'))?.focus({ preventScroll: true });
  // 长列表重建后屏外行高是估算值，原 scrollTop 不一定还能看到焦点行。
  if (origin.mode === 'doc' && row?.closest('.large-list')) {
    row.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }
  WorkspaceMotion.detail(from, row, true);
}

function syncViewToggles(mode) {
  mode = (mode === 'memo' || mode === 'todo' || mode === 'doc') ? mode : 'board';
  ['board', 'memo', 'todo', 'doc'].forEach((m) => {
    const btn = $('#view' + m.charAt(0).toUpperCase() + m.slice(1));
    if (!btn) return;
    btn.classList.toggle('active', mode === m);
    btn.setAttribute('aria-pressed', mode === m ? 'true' : 'false');
  });
}

function setViewMode(mode) {
  state.settings.viewMode = mode;
  if (mode !== 'doc' || docPickerReturn) { docNoteId = null; docPickerReturn = null; }
  syncViewToggles(mode);
  save();
  renderAll();
}

// 连续查找和关联跳转共用首次定位前的视口。主动改筛选或换视图会结束浏览。
let linkOrigin = null;
function syncLinkReturn(mode) {
  const back = linkNavigator?.back;
  if (!back) return false;
  if (linkOrigin && (mode !== 'board' || filter.group !== linkOrigin.destination ||
      filter.query !== linkOrigin.query || filter.archive !== linkOrigin.archive ||
      !state.notes.some(n => n.id === linkOrigin.note.id))) {
    linkOrigin = null;
    $('#board .link-destination')?.classList.remove('link-destination');
  }
  back.classList.toggle('hidden', !linkOrigin);
  back.textContent = '← ' + t('link_back');
  back.title = t('link_back');
  back.onclick = returnFromLink;
  return !!linkOrigin;
}

function applyLinkFilter(scope) {
  Object.assign(filter, scope);
  if (!['all', 'ungrouped'].includes(filter.group) && !state.groups.some(g => g.id === filter.group)) filter.group = 'all';
  sortPanelGroupId = filter.group;
  $('#searchInput').value = filter.query;
  $('#searchClear').classList.toggle('hidden', !filter.query);
  renderGroupChips();
  renderAll();
}

let highlightTimer;
function highlightLinkedCard(id) {
  const card = boardEls.get(id);
  if (!card) return;
  const last = $('#board .link-destination');
  if (last === card) {
    const animation = card.getAnimations().find(a => a.animationName === 'locate-card');
    if (animation) animation.currentTime = 0;
  } else {
    last?.classList.remove('link-destination');
    card.classList.add('link-destination');
  }
  clearTimeout(highlightTimer);
  highlightTimer = setTimeout(() => card.classList.remove('link-destination'), 1700);
}

function rememberBoardOrigin(note, fromSearch) {
  BoardNavigation.exit();
  const canvas = $('#canvas');
  linkOrigin ||= {
    note, fromSearch, scope: { ...filter }, left: canvas.scrollLeft, top: canvas.scrollTop,
    selection: [$('#searchInput').selectionStart, $('#searchInput').selectionEnd, $('#searchInput').selectionDirection],
    zoom: boardZoom(), destination: filter.group, archive: filter.archive, query: filter.query
  };
}

function viewAround(note) {
  if (linkOrigin?.around) return returnFromLink();
  if (multiSelect || filter.archive || !boardEls.has(note.id)) return;
  rememberBoardOrigin(note, true);
  linkOrigin.matchId = note.id;
  linkOrigin.around = true;
  renderAll();
  locateSearchResult(1, note.id);
}

function locateSearchResult(direction, pick) {
  if (!filter.query.trim() || docPickerReturn || multiSelect || state.settings.viewMode !== 'board' ||
      $('#canvas').classList.contains('canvas-drawing') || $('#board').classList.contains('canvas-linking')) return false;
  const results = getSortedNotes(visibleNotes());
  if (!results.length) return false;
  const previous = results.findIndex(note => note.id === linkOrigin?.matchId);
  const requested = pick ? results.findIndex(n => n.id === pick) : -1;
  if (pick && requested < 0) return false;
  const index = requested >= 0 ? requested : previous < 0 ? (direction > 0 ? 0 : results.length - 1) :
    (previous + direction + results.length) % results.length;
  const note = results[index];
  const card = boardEls.get(note.id);
  if (!card) return false;
  rememberBoardOrigin(note, true);
  linkOrigin.matchId = note.id;
  syncLinkReturn('board');
  $('#searchInput').focus({ preventScroll: true });
  WorkspaceMotion.locate(card);
  highlightLinkedCard(note.id);
  window.BoardFind?.jumped(note.id);
  if (linkOrigin.around) scheduleCanvasLinks();
  return true;
}

function navigateToLinkedNote(id, anchor) {
  const note = state.notes.find(n => n.id === id);
  if (!note) return;
  if (linkOrigin?.around) {
    const card = boardEls.get(id);
    if (!card || !noteInWorkspaceScope(note)) return;
    WorkspaceMotion.locate(card);
    highlightLinkedCard(id);
    linkNavigator.back.focus({preventScroll:true});
    return;
  }
  if (note.desktopPin) return revealDesktopNote(id);
  if (isGroupCollapsed(note.groupId)) {
    if (!note.gadget) return openNoteDetail(id, anchor);
    toggleGroupCollapse(note.groupId);
  }
  rememberBoardOrigin(state.notes.find(n => n.id === anchor.closest('.note').dataset.id), false);
  linkOrigin.around = false;
  linkOrigin.query = '';
  linkOrigin.destination = boardEls.has(id) || filter.group === 'all' ? filter.group : note.groupId || 'ungrouped';
  linkOrigin.archive = !!note.archived;
  applyLinkFilter({ group: linkOrigin.destination, archive: linkOrigin.archive, query: '' });
  const card = boardEls.get(id);
  if (card) WorkspaceMotion.locate(card);
  highlightLinkedCard(id);
  linkNavigator.back.focus({ preventScroll: true });
}

function returnFromLink() {
  BoardNavigation.exit();
  const origin = linkOrigin;
  if (!origin) return;
  linkOrigin = null;
  state.settings.boardZoom = origin.zoom;
  workspaceMemory?.setZoom(origin.zoom);
  applyLinkFilter(origin.scope);
  $('#canvas').scrollTo(origin.left, origin.top);
  if (origin.fromSearch) {
    $('#board .link-destination')?.classList.remove('link-destination');
    $('#searchInput').focus({ preventScroll: true });
    $('#searchInput').setSelectionRange(...origin.selection);
    return;
  }
  highlightLinkedCard(origin.note.id);
  boardEls.get(origin.note.id)?.querySelector('.link-count')?.focus({ preventScroll: true });
}
