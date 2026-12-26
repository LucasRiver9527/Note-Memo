/* 工作区便签的可见范围、新建和落点。延续工作区模块的 UMD 接口。 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    const fns = factory();
    root.workspaceNotesView = fns;
    Object.keys(fns).forEach((k) => { root[k] = fns[k]; });
  }
}(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

function nextGridPosition() {
  const z = (typeof boardZoom === 'function') ? boardZoom() : 1;
  const maxX = Math.round((($('#canvas').clientWidth) || LAYOUT.defaultW * 6) / z);
  // 只按当前分组/筛选的可见便签找空位，避免「其他分组的便签占位」导致新便签落点怪异
  const inCurrentView = (n) => {
    if (n.desktopPin) return false;
    if (!!n.archived !== !!filter.archive) return false;
    if (isGroupCollapsed(n.groupId)) return false;
    if (!filter.archive) {
      if (filter.group === 'ungrouped') return !n.groupId;
      if (filter.group !== 'all' && filter.group !== 'ungrouped') return n.groupId === filter.group;
    }
    return true;
  };
  const vis = state.notes.filter(inCurrentView);
  // 与当前视图（分组/全部）不重叠：占用集合取当前视图内便签在该作用域下的位置（分组独立，不跨组占用）
  const allOccupied = vis.map((n) => { const p = effPos(n); return { x: p.x, y: p.y, w: n.w, h: n.h }; });
  // 候选：把新便签追加到当前分组便签的紧凑排列之后（紧邻），但不与任何便签重叠
  const placed = BoardLayout.arrangeShelf(
    vis.map((n) => ({ id: n.id, w: n.w, h: n.h })).concat([{ id: '__new', w: LAYOUT.defaultW, h: LAYOUT.newH }]),
    maxX
  );
  const last = placed[placed.length - 1];
  if (!BoardLayout.overlapsAny(last.x, last.y, LAYOUT.defaultW, LAYOUT.newH, allOccupied)) return { x: last.x, y: last.y };
  // 候选与现有便签重叠时，回退到全局网格扫描找真正空位
  return BoardLayout.nextGridPosition(allOccupied, maxX);
}

// 「全部」视图作用域下的新便签空位：避开所有便签的 positionAll，保证回到「全部」时不重叠。
// 用于在分组/未分组视图新建便签时，独立给出 positionAll（与分组作用域的 x,y 分开）。
function nextAllPosition() {
  const z = (typeof boardZoom === 'function') ? boardZoom() : 1;
  const maxX = Math.round((($('#canvas').clientWidth) || LAYOUT.defaultW * 6) / z);
  const occupied = state.notes.map((n) => {
    const p = n.positionAll || { x: n.x || 0, y: n.y || 0 };
    return { x: p.x, y: p.y, w: n.w || LAYOUT.defaultW, h: n.h || LAYOUT.defaultH };
  });
  return BoardLayout.nextGridPosition(occupied, maxX, {}, LAYOUT.defaultW, LAYOUT.newH);
}

function createNote(x, y, gadget = null, initialContent = null) {
  prepareNewNoteVisibility();
  pushUndo();
  const pos = (x != null && y != null) ? { x, y } : nextGridPosition();
  // 仅在「全部」视图时 positionAll 与当前作用域一致；分组/未分组视图独立算一个不重叠的「全部」空位。
  const allPos = (filter.group === 'all') ? pos : nextAllPosition();
  const groupId = (filter.group && filter.group !== 'all' && filter.group !== 'ungrouped') ? filter.group : null;
  const n = makeWorkspaceNote(pos, allPos, groupId, gadget);
  if (initialContent) Object.assign(n, structuredClone(initialContent));
  state.notes.push(n);
  ensureOrder();
  save();
  renderAll('cards');
  focusNewNote(n.id);
  return n;
}

function makeWorkspaceNote(pos, allPos, groupId, gadget = null) {
  return {
    id: uid(),
    title: gadget ? t('gadget_' + gadget.kind) : '',
    ...(gadget ? { gadget } : {}),
    content: '',
    type: 'note',
    items: [],
    color: defaultNoteColor(),
    textColor: null,
    fontFamily: null,
    images: [],
    groupId,
    pinned: false,
    desktopPin: false,
    archived: false,
    preview: false,
    reminder: null,
    x: pos.x,
    y: pos.y,
    positionAll: { x: allPos.x, y: allPos.y },
    w: gadget?.kind === 'calendar' ? 262 : LAYOUT.defaultW,
    h: gadget?.kind === 'calendar' ? 378 : LAYOUT.newH,
    createdAt: Date.now(),
    updatedAt: Date.now()
  };
}

function makeCanvasGadget(kind) {
  if (kind === 'timer') return { kind, minutes: 25, remaining: 25 * 60 * 1000, endAt: 0 };
  return kind === 'calendar' ? { kind } : null;
}

// Create the card and its edge in one structural edit. The all-notes canvas
// and the card's own group have independent coordinate systems.
function createLinkedNote(source, kind, point, capture = null) {
  const note = makeWorkspaceNote(source, source, source.groupId, makeCanvasGadget(kind));
  if (kind === 'todo') {
    note.type = 'todo';
    note.title = t('view_short_todo');
    const items = capture ? TaskText.items(capture.text) : [{ text:'', done:false }];
    if (!items.length) return;
    note.items = items.map(item => ({ id:uid(), ...item }));
    if (capture && source.title) note.title = source.title + ' · ' + note.title;
  } else if (capture) {
    note.content = capture.text;
  }

  const canvas = $('#canvas'), rect = canvas.getBoundingClientRect(), board = $('#board').getBoundingClientRect();
  const z = boardZoom();
  const view = { x:(rect.left-board.left)/z, y:(rect.top-board.top)/z, w:canvas.clientWidth/z, h:canvas.clientHeight/z };
  const local = point && { x:(point.x-board.left)/z, y:(point.y-board.top)/z };
  function position(all) {
    const bounds = n => {
      const p = all && n.positionAll ? n.positionAll : n;
      return { x:p.x, y:p.y, w:n.w || LAYOUT.defaultW, h:n.h || LAYOUT.defaultH };
    };
    const occupied = state.notes.filter(n => !n.archived && (all || n.groupId === source.groupId)).map(bounds);
    if (all === (filter.group === 'all')) {
      const from = bounds(source);
      const next = local || { x:from.x + from.w + LAYOUT.gap * 3 + note.w/2, y:from.y + note.h/2 };
      return BoardLayout.linkedPosition(next, note, from, occupied, view);
    }
    return BoardLayout.nextGridPosition(occupied, view.w, {}, note.w, note.h);
  }
  Object.assign(note, position(false));
  note.positionAll = position(true);
  pushUndo();
  state.notes.push(note);
  (source.links ||= []).push({ targetId: note.id, label: '' });
  ensureOrder();
  save();
  if (capture) {
    // Keep the actual source editor mounted, including its caret, native
    // undo history and its scroll position, even while a filter is active.
    const visible = visibleNotes();
    if (capture.editor.id !== 'docContent' && visible.includes(note)) {
      noteCardView.appendLinkedCard(note);
      syncBoardSize(visible);
      syncCanvasLinks();
      BoardNavigation.refresh();
    }
    renderFilterStatus(visible.length, docPickerReturn ? 'doc' : state.settings.viewMode, visible.some(n => n.gadget));
    window.BoardFind?.update(visible);
    const fresh = boardEls.get(note.id)?.getBoundingClientRect();
    const inView = fresh && fresh.top >= rect.top && fresh.bottom <= rect.bottom &&
      fresh.left >= rect.left && fresh.right <= rect.right;
    if (!inView) toast(!visible.includes(note) ? t('canvas_link_filtered') : kind === 'todo'
      ? t('text_list_done').replace('{n}', note.items.length) : t('text_note_done'));
    return note;
  }
  renderAll('cards');
  if (isHiddenByWorkspaceSearch(note)) {
    toast(t('canvas_link_filtered'));
    return note;
  }
  const card = boardEls.get(note.id);
  if (!card) return note;
  // Newly created cards must be editable even if the source was a thumbnail.
  if (boardZoom() < .8) applyBoardZoomRatio(1);
  const target = card.querySelector(kind === 'todo' ? '.todo-text' : kind === 'timer' ?
    '.gadget-start' : kind === 'calendar' ? '.gadget-days [aria-pressed="true"]' : '.note-content');
  target?.focus({ preventScroll: true });
  card.scrollIntoView({ behavior: preferredScrollBehavior(), block:'nearest', inline:'nearest' });
  return note;
}

function focusNewNote(id) {
  if (boardEls.has(id) && boardZoom() < .8) applyBoardZoomRatio(1);
  const el = document.querySelector('[data-id="' + id + '"]');
  if (el) {
    const target = $('.note-content', el) || $('.note-title', el) || $('.gadget-body button', el);
    if (target) target.focus();
    el.scrollIntoView({ behavior: preferredScrollBehavior(), block: 'nearest' });
  }
}

function supportsNoteInView(note, mode) {
  return !note.gadget || mode === 'board' ||
    (mode === 'memo' && note.gadget.kind === 'timer' && !note.desktopPin);
}

function noteInWorkspaceScope(note) {
  if (note.desktopPin && !note.gadget) return false;
  if (note.gadget && !supportsNoteInView(note, docPickerReturn ? 'doc' : state.settings.viewMode)) return false;
  if (!!note.archived !== !!filter.archive || isGroupCollapsed(note.groupId)) return false;
  if (filter.archive || filter.group === 'all') return true;
  return filter.group === 'ungrouped' ? !note.groupId : note.groupId === filter.group;
}

function matchesWorkspaceSearch(note, query) {
  if (!query) return true;
  const group = state.groups.find((item) => item.id === note.groupId);
  const title = note.gadget?.kind === 'timer' && state.settings.viewMode === 'memo' ? t('gadget_timer') : note.title;
  return (title || '').toLowerCase().includes(query) ||
    !!group?.name.toLowerCase().includes(query) ||
    (note.gadget?.kind === 'timer' && !!note.gadget.text?.toLowerCase().includes(query)) ||
    noteSearchContentMatches(note, query);
}

function visibleNotes() {
  const query = filter.query.trim().toLowerCase();
  return state.notes.filter(note => noteInWorkspaceScope(note) && matchesWorkspaceSearch(note, query));
}

function isHiddenByWorkspaceSearch(note) {
  return !docPickerReturn && state.settings.viewMode !== 'todo' &&
    noteInWorkspaceScope(note) && !matchesWorkspaceSearch(note, filter.query.trim().toLowerCase());
}

// 在指定位置新建一条带初始内容的便签（右键「粘贴为新便签」用）
function createNoteWithContent(x, y, content) {
  const n = createNote(x, y);
  n.content = content;
  n.updatedAt = Date.now();
  save();
  renderAll();
  focusNewNote(n.id);
  return n;
}

  return { noteInWorkspaceScope, makeCanvasGadget, createLinkedNote, nextGridPosition, nextAllPosition, createNote, makeWorkspaceNote, focusNewNote, createNoteWithContent, visibleNotes, matchesWorkspaceSearch, isHiddenByWorkspaceSearch, supportsNoteInView };
}));
