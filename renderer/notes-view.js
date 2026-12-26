function updateWorkspaceGreeting(hour = new Date().getHours()) {
  const night = hour < 6 || hour >= 18;
  const period = hour < 6 ? 'night' : hour < 12 ? 'morning' : hour < 18 ? 'afternoon' : 'evening';
  $('#workspaceGreetingIcon').setAttribute('href', night ? '#ui-moon' : '#ui-sun');
  $('#workspaceGreeting').textContent = t('workspace_' + period);
}

/* 便签视图（薄壳）：承载主渲染入口 renderAll / setViewMode / syncBoardSize 与增量渲染缓存。
   具体域已拆分到 board/*（卡片、媒体、表格、拖动、画布）等模块。
   非 UMD（需 DOM / window.api）；加载顺序须在 app.js 之前、各域模块之后。 */

/* ============ 表格 ============ */
// 表格选中状态见 core/app-state.js。

/* ============ 主渲染 ============ */
// 富文本渲染 + 指纹缓存：内容/媒体/语言/markdown 有任一变化才重新解析
function renderRichCached(n) {
  const s = state.settings;
  const key = [
    n.content || '',
    JSON.stringify(n.images || []),
    JSON.stringify(n.files || []),
    JSON.stringify(n.tables || []),
    s.markdown !== false ? 1 : 0,
    s.language || 'zh'
  ].join('|');
  const hit = richCache.get(n.id);
  if (hit && hit.key === key) return hit.html;
  const html = renderRichContent(n.content || '', n);
  richCache.set(n.id, { key, html });
  // 防止无界增长：保留仍在用的便签，剔除已删除项
  if (richCache.size > state.notes.length + 64) {
    const ids = new Set(state.notes.map((x) => x.id));
    for (const id of Array.from(richCache.keys())) if (!ids.has(id)) richCache.delete(id);
  }
  return html;
}

function mountWorkspaceView(mode, views) {
  for (const [name, element] of Object.entries(views)) {
    element.classList.toggle('hidden', name !== mode);
  }
  if (lastRenderView === 'doc' && mode !== 'doc') DocTools.dispose();
  if (lastRenderView === 'todo' && mode !== 'todo') todoView.disposeAgenda();
  if (lastRenderView === mode) return;
  if (lastRenderView === 'board') clearBoardSearchCache();
  for (const element of Object.values(views)) element.replaceChildren();
  boardEls.clear();
  lastRenderView = mode;
}

// Only reuse rows still mounted in a long list. Never keep filtered editors alive.
function refreshMemoRows(list, visible, query) {
  const large = visible.length >= 200;
  list.classList.toggle('large-list', large);
  const sorted = getSortedNotes(visible);
  if (!large) {
    list.replaceChildren();
    for (const note of sorted) list.appendChild(buildMemoEl(note));
    return;
  }

  const rows = new Map(Array.from(list.children, row => [row.dataset.id, row]));
  const ids = new Set(sorted.map(n => n.id));
  for (const [id, row] of rows) if (!ids.has(id)) row.remove();
  const groups = new Map(state.groups.map(g => [g.id, [g.name, g.color]]));
  const today = new Date().toDateString();
  const settings = state.settings;
  let next = list.firstElementChild;
  for (const note of sorted) {
    const old = rows.get(note.id);
    // Check object identity too: event handlers capture the original note. Rebuild
    // rich attachments, reminders and checklists with their own interactive state.
    const simple = note.type === 'note' && !note.gadget && !note.ink?.length && !note.reminder && !note.images?.length &&
      !note.files?.length && !note.tables?.length;
    // Compare the body separately so a long document is never copied into a JSON key.
    const key = simple && JSON.stringify([note.title, note.updatedAt || note.createdAt,
      note.color, note.textColor, note.fontSize, note.fontFamily, note.pinned, note.archived,
      note.groupId, groups.get(note.groupId), note.contentLocked, note.preview,
      settings.noteTextColor, note.textColor && currentBg(), settings.noteToolbarCompact, settings.noteToolbarHidden,
      settings.language, settings.markdown, today, dataReadonly]);
    let row = old;
    if (!key || !old || old.__boundNote !== note || old.__memoKey !== key || old.__memoBody !== note.content) {
      row = buildMemoEl(note);
      if (key) {
        row.__boundNote = note;
        row.__memoKey = key;
        row.__memoBody = note.content;
        row.addEventListener('input', () => { row.__memoKey = null; }, { once: true });
      }
      if (old) {
        old.replaceWith(row);
        if (next === old) next = row;
      }
    } else if (row.__memoQuery !== query) {
      cardSearchView.refreshCardSearch(row, note);
    }
    row.__memoQuery = query;
    if (row !== next) list.insertBefore(row, next);
    next = row.nextElementSibling;
  }
}

function refreshWorkspaceContent(mode, views, visible, query, detailOpen, animateCards) {
  if (mode === 'todo') return renderTodoView(visible, query);
  if (mode === 'memo') {
    refreshMemoRows(views.memo, visible, query);
  } else if (mode === 'doc') {
    if (!detailOpen && docNoteId && !visible.some((note) => note.id === docNoteId)) {
      docNoteId = null;
      docPickerReturn = null;
    }
    renderDocView(visible);
  } else {
    refreshBoardCards(views.board, visible, animateCards);
  }
  return visible.length;
}

function renderAll(motion) {
  if (activeColorPop?.disposePreview) closePops();
  deselectTable();
  if (docPickerReturn && !state.notes.some((note) => note.id === docNoteId)) {
    returnFromNoteDetail();
    return;
  }

  const views = { board: $('#board'), memo: $('#memoList'), todo: $('#todoList'), doc: $('#docList') };
  const visible = visibleNotes();
  const query = filter.query.trim().toLowerCase();
  const detailOpen = !!docPickerReturn;
  const mode = detailOpen ? 'doc' : state.settings.viewMode;
  const previous = mode === 'board' && (motion === 'layout' || motion === 'history')
    ? WorkspaceMotion.captureLayout() : null;
  WorkspaceMotion.interrupt();
  BoardNavigation.beforeRender(mode);
  const visitingLink = syncLinkReturn(mode);
  const restorePosition = workspaceMemory?.prepare(state.settings, filter, mode, docNoteId, visitingLink);
  mountWorkspaceView(Object.hasOwn(views, mode) ? mode : 'board', views);
  // The neighbourhood is a drawing scope only. Commands, counts, select-all
  // and marquee selection still use the original matching set.
  if (linkOrigin?.around && !visible.some(n => n.id === linkOrigin.matchId)) linkOrigin.around = false;
  const nearby = linkOrigin?.around && !multiSelect;
  const mounted = nearby ? state.notes.filter(noteInWorkspaceScope) : visible;
  const count = refreshWorkspaceContent(mode, views, mounted, query, detailOpen, motion === 'cards' || motion === 'history');
  const resultCount = nearby ? visible.length : count;
  $('#searchLocate').classList.toggle('hidden', mode !== 'board' || !query || !resultCount);
  $('#btnRecentNotes').disabled = !!query || detailOpen || !visible.some(note => !note.gadget);

  $('#memoHeading').classList.toggle('hidden', mode !== 'memo' || !resultCount);
  if (mode === 'memo') {
    const sort = $('#memoSort');
    if (!sort.options.length) sort.replaceChildren(...Array.from($('#sortMode').options, o => o.cloneNode(true)));
    sort.value = state.settings.sortMode || 'updated';
  }
  const empty = !state.notes.some(note => supportsNoteInView(note, mode));
  const hasFilter = !!query || !!filter.archive || filter.group !== 'all' ||
    Object.values(state.settings.collapsedGroups || {}).some(Boolean);
  const group = state.groups.find((g) => g.id === filter.group);
  $('#workspaceTitle').textContent = filter.archive ? t('archive_view') :
    filter.group === 'ungrouped' ? t('ungrouped') : group?.name || t('workspace_all');
  const noMatches = !detailOpen && !empty && hasFilter && resultCount === 0 &&
    !(mode === 'todo' && agendaFiltered());
  const showEmpty = !detailOpen && empty && mode !== 'todo';
  updateWorkspaceGreeting();
  const otherMatches = renderOtherMatches(detailOpen ? '' : query, resultCount);
  renderWorkspaceHint(mode, { resultCount, showEmpty, noMatches, hasFilter, query, otherMatches, detailOpen });
  if (noMatches && mode === 'todo') views.todo.classList.add('hidden');
  if ((noMatches || showEmpty) && mode === 'doc') views.doc.classList.add('hidden');
  $('#btnBatchToggle').classList.toggle('hidden', empty);
  const arrangeButton = $('#btnQuickArrange');
  arrangeButton.disabled = empty || mode !== 'board';
  arrangeButton.classList.toggle('arrange-unavailable', arrangeButton.disabled);
  $('#btnSaveOrder').classList.toggle('hidden', empty || mode !== 'board');
  if (multiSelect) syncSelectedVisual();

  syncCanvasInk();
  syncCanvasGadgets();
  if (mode === 'board') syncBoardSize(mounted);
  restorePosition?.();
  BoardNavigation.refresh();
  WorkspaceMotion.moveCards(previous);
  if (typeof syncZoomToolbar === 'function') syncZoomToolbar();
  syncCanvasLinks();
  if (typeof renderDesktopNotes === 'function') renderDesktopNotes();
  if (typeof renderFilterStatus === 'function') renderFilterStatus(resultCount, mode, visible.some(note => note.gadget), otherMatches);
  window.BoardFind?.update(visible);
  // UX-30B：显式「恢复保存布局」按钮的可用性随视图/筛选/查询/保存/导入更新。
  const restoreBtn = $('#btnRestoreLayout');
  if (restoreBtn) restoreBtn.disabled = !(typeof canRestoreSavedLayout === 'function' && canRestoreSavedLayout());
}

function renderWorkspaceHint(mode,{resultCount,showEmpty,noMatches,hasFilter,query,otherMatches,detailOpen}) {
  const hint=$('#emptyHint');
  const welcome=mode==='board' && !hasFilter && !dataReadonly && !resultCount;
  const searching=!!query && !detailOpen && (noMatches||showEmpty);
  const archive=!searching && filter.archive && mode!=='todo';
  const group=!searching && !archive && filter.group!=='all' && !isGroupCollapsed(filter.group) && mode!=='todo';
  const filtered=!searching && !archive && !group && noMatches;
  const canCreate=!dataReadonly && !searching && !archive && !filtered && mode!=='todo';
  hint.classList.toggle('board-welcome',welcome);
  hint.classList.toggle('hidden',!welcome && !showEmpty && (!noMatches||otherMatches));
  const icon=searching?'search':archive?'archive':group?'folder':filtered?'layers':'doc';
  $('#emptyHintIcon use').setAttribute('href','#ui-'+icon);
  $('#emptyTitle').textContent=t(searching?'no_matches':archive?'hint_archive':group?'hint_group':
    filtered?'no_matches':welcome?'empty_board':'no_notes');
  $('#emptySub').textContent=t(searching?'hint_search_sub':archive?'hint_archive_sub':group?'hint_group_sub':
    filtered?'no_matches_sub':welcome?'no_notes_sub':'hint_view_sub');
  $('#btnEmptyCreate').classList.toggle('hidden',!canCreate);
  $('#btnEmptyQuick').classList.toggle('hidden',!welcome);
  $('#emptyPinTip').classList.toggle('hidden',!welcome);
  const clear=$('#btnClearFilters');
  clear.classList.toggle('hidden',!searching&&!archive&&!filtered&&(!group||canCreate));
  clear.textContent=t(searching?'hint_query_clear':archive||group?'hint_show_all':'clear_filters');
  clear.onclick=()=>{
    if(searching){
      $('#searchClear').click();
      $('#searchInput').focus();
    } else if(archive||group) setFilter('group','all');
    else clearViewFilters();
  };
}

function clearViewFilters() {
  filter.query = '';
  filter.group = 'all';
  filter.archive = false;
  sortPanelGroupId = 'all';
  const search = $('#searchInput');
  search.value = '';
  $('#searchClear').classList.add('hidden');
  const collapsed = state.settings.collapsedGroups || {};
  const snapshots = state.settings.collapseSnapshot || {};
  const collapsedIds = Object.keys(collapsed).filter((id) => collapsed[id]);
  collapsedIds.forEach((id) => {
    if (snapshots[id]) restoreBoardLayout(snapshots[id]);
    delete snapshots[id];
    collapsed[id] = false;
  });
  if (collapsedIds.length) save();
  renderGroupChips();
  renderAll();
  search.focus();
}

// 新建内容必须立即可见：保留当前分组归属，仅退出会把空白新便签藏起来的条件。
function prepareNewNoteVisibility() {
  BoardNavigation.exit();
  if (filter.query) {
    filter.query = '';
    $('#searchInput').value = '';
    $('#searchClear').classList.add('hidden');
  }
  if (filter.archive) {
    filter.archive = false;
    renderGroupChips();
  }
  if (isGroupCollapsed(filter.group)) toggleGroupCollapse(filter.group);
}

let scheduleBoardEdgeFade;

function bindBoardEdgeFade(canvas, board) {
  let frame = 0;
  let faded = new Set();

  function syncEdges() {
    frame = 0;
    const updates = new Map();
    const previous = faded;
    faded = new Set();
    if (board.offsetWidth && !canvas.classList.contains('is-focusing')) {
      const zoom = boardZoom();
      const scrollLeft = canvas.scrollLeft;
      const scrollTop = canvas.scrollTop;
      const right = scrollLeft + canvas.clientWidth;
      const bottom = scrollTop + canvas.clientHeight;
      const fadeWidth = 7;
      const fadeX = Math.min(fadeWidth, canvas.scrollWidth - right);
      const fadeY = Math.min(fadeWidth, canvas.scrollHeight - bottom);
      if (fadeX > 1 || fadeY > 1) {
        for (const card of board.querySelectorAll('.note')) {
          const left = card.offsetLeft;
          const top = card.offsetTop;
          if (left * zoom >= right || top * zoom >= bottom ||
              (left + card.offsetWidth) * zoom <= scrollLeft ||
              (top + card.offsetHeight) * zoom <= scrollTop) continue;
          const masks = [];
          if (fadeX > 1 && (left + card.offsetWidth) * zoom > right) {
            const edge = right / zoom - left;
            masks.push(`linear-gradient(to right, #000 ${edge - fadeX / zoom}px, transparent ${edge}px)`);
          }
          if (fadeY > 1 && (top + card.offsetHeight) * zoom > bottom) {
            const edge = bottom / zoom - top;
            masks.push(`linear-gradient(to bottom, #000 ${edge - fadeY / zoom}px, transparent ${edge}px)`);
          }
          if (masks.length) {
            updates.set(card, masks.join(', '));
            faded.add(card);
            previous.delete(card);
          }
        }
      }
    }
    // Finish all geometry reads before changing any masks.
    for (const [card, mask] of updates) {
      if (card.style.getPropertyValue('--note-edge-mask') !== mask) card.style.setProperty('--note-edge-mask', mask);
    }
    for (const card of previous) card.style.removeProperty('--note-edge-mask');
  }

  const schedule = () => {
    if (!frame) frame = requestAnimationFrame(syncEdges);
  };
  canvas.addEventListener('scroll', schedule, { passive: true });
  const observer = new ResizeObserver(schedule);
  observer.observe(canvas);
  observer.observe(board);
  return schedule;
}

// 自适应画布尺寸：让「画布」高度/宽度至少等于视口，随便签内容增大。
// 这样内容不超视口时不出现滚动条（#canvas overflow:auto 因 content<=client 而无滚动），
// 超出时出现并让滚动条拇指长度随内容自适应。仅画布视图需要。
// 内部始终以「未缩放坐标」计算内容边界，再交给 setBoardScaledSize 套用缩放（宽度/高度 *= zoom + transform）。
// Estimate paper coverage in canvas units. Ignore extra pan space, drawings
// and viewport size. This only highlights the existing user-initiated action.
function suggestCompact(visible) {
  const button = $('#btnQuickArrange');
  const sparse = !button.disabled && !multiSelect && !filter.query && visible.length > 1 && hasLargeGaps(visible);
  if (button.classList.contains('suggest-compact') === sparse) return;
  button.classList.toggle('suggest-compact', sparse);
  const caption = sparse ? 'compact_hint' : 'quick_arrange';
  const hint = sparse ? 'compact_explain' : 'quick_arrange';
  const label = button.querySelector('span');
  label.dataset.i18n = caption;
  label.textContent = t(caption);
  button.dataset.i18nTitle = hint;
  button.title = t(hint);
  button.dataset.i18nAriaLabel = sparse ? caption : 'workspace_arrange_action';
  button.setAttribute('aria-label', t(button.dataset.i18nAriaLabel));
}

function hasLargeGaps(notes) {
  let right=0,bottom=0,area=0;
  for(const n of notes){
    const {x,y}=effPos(n);
    const w=n.w||LAYOUT.defaultW,h=Math.max(n.h||0,LAYOUT.defaultH);
    right=Math.max(right,x+w);
    bottom=Math.max(bottom,y+h);
    area+=w*h;
  }
  return right*bottom>area*3 && (right>LAYOUT.defaultW*3 || bottom>LAYOUT.defaultH*3);
}

function syncBoardSize(visible) {
  const board = $('#board');
  const canvas = $('#canvas');
  if (!board || !canvas) return;
  scheduleBoardEdgeFade ??= bindBoardEdgeFade(canvas, board);
  scheduleBoardEdgeFade();
  const L = (typeof BoardLayout !== 'undefined' && BoardLayout.LAYOUT) ? BoardLayout.LAYOUT : { margin: 20, gap: 18 };
  const cw = canvas.clientWidth || 0;
  const ch = canvas.clientHeight || 0;
  // 当前可见便签：复用单一选择器 visibleNotes（与 renderAll/arrange 完全一致，含查询过滤），
  // 避免被搜索隐藏的便签仍把画布尺寸撑大。
  let maxRight = L.margin;
  let maxBottom = L.margin;
  const cards = Array.isArray(visible) ? visible : visibleNotes();
  suggestCompact(cards);
  cards.forEach((n) => {
    const p = effPos(n);
    const w = n.w || L.defaultW || L.margin;
    const h = n.h || L.defaultH || L.margin;
    if (p && typeof p.x === 'number') maxRight = Math.max(maxRight, p.x + w + L.gap);
    if (p && typeof p.y === 'number') maxBottom = Math.max(maxBottom, p.y + h + L.gap);
  });
  for (const stroke of canvasBackgroundInk()) {
    for (const [x, y] of stroke.points) {
      maxRight = Math.max(maxRight, x + stroke.width / 2 + L.gap);
      maxBottom = Math.max(maxBottom, y + stroke.width / 2 + L.gap);
    }
  }
  const boardW = Math.max(cw, maxRight);
  const boardH = Math.max(ch, maxBottom);
  board.dataset.uw = boardW;
  board.dataset.uh = boardH;
  BoardNavigation.schedule();
  if (typeof setBoardScaledSize === 'function') setBoardScaledSize();
  else { board.style.width = boardW + 'px'; board.style.height = boardH + 'px'; }
}
