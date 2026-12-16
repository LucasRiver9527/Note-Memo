/* 画布与备忘录卡片的结构、工具栏和增量刷新。 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    const fns = factory();
    root.noteCardView = fns;
    Object.keys(fns).forEach((k) => { root[k] = fns[k]; });
  }
}(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

function noteText(n) {
  const raw = n.type === 'todo'
    ? (n.items || []).map((i) => i.text).join(' ')
    : n.content || '';
  let txt = raw.replace(/\[\[(?:img|file|table):[a-zA-Z0-9_-]+\]\]/g, '').replace(/\[\[c:[^\]]+\]\]|\[\[\/c\]\]/g, '').trim();
  (n.tables || []).forEach((tb) => {
    (tb.cells || []).forEach((row) => {
      (row || []).forEach((c) => { if (c) txt += ' ' + c; });
    });
    (tb.diagonals || []).forEach((d) => { if (d.t1) txt += ' ' + d.t1; if (d.t2) txt += ' ' + d.t2; });
  });
  return txt;
}

// 摘要保留一行可读文字，不能改变复制、分组建议使用的原始 noteText。
const summarySegments = new Intl.Segmenter();
function noteSummary(n, limit) {
  let text = noteText(n);
  if (n.type !== 'todo') {
    text = text.replace(/\[\[(?:align(?:img)?:(?:left|center|right)|\/align(?:img)?)\]\]/g, '\n');
    // 与 formatInlineText 一样只处理成对标记。URL、待办输入框中的符号按字面显示。
    if (state.settings.markdown !== false && (text.includes('**') || text.includes('=='))) {
      text = text.replace(/(?:https?:\/\/|www\.)[^\s<>"']+|\*\*([^*\n]+)\*\*|==([^=\n]+)==/gi, (match, bold, highlight) => {
        if (bold) return bold.replace(/==([^=\n]+)==/g, '$1');
        if (highlight) return highlight.replace(/\*\*([^*\n]+)\*\*/g, '$1');
        return match;
      });
    }
  }
  text = text.replace(/\s+/g, ' ').trim();
  if (text.length <= limit) return text;
  // 先去掉标记再按可见字符截断，避免在长高亮或 emoji 中间切开。
  let count = 0;
  for (const { index } of summarySegments.segment(text)) {
    if (count++ === limit) return text.slice(0, index) + '…';
  }
  return text;
}

function renderCardBody(n, isTodo) {
  let bodyHtml = '';
  if (isTodo) {
    bodyHtml = NoteLogic.checklistHtml(n.items || [], t, n.contentLocked);
  } else if (n.preview || n.contentLocked) {
    // 预览：渲染后的富文本只读展示（不进入编辑）
    bodyHtml = `<div class="note-content note-preview" contenteditable="false" spellcheck="false">${renderRichCached(n)}</div>`;
  } else {
    bodyHtml = `<div class="note-content" contenteditable="true" spellcheck="false" data-placeholder="${t('note_content')}">${renderRichCached(n)}</div>`;
  }
  return bodyHtml;
}

/* —— 便签卡片工具栏（单一来源）——
   按钮 id 同时用于 settings.noteToolbarHidden（显示/隐藏）。
   primary：精简模式下直接显示；其余在精简模式收进「⋯ 更多」。
   ponytail: 「更多」直接复用便签右键菜单（showNoteContextMenu）作为溢出面板，
   省去重复的按钮动作；若日后要「图标式溢出」再单独做，不必现在抽象。 */
const NOTE_TOOL_PRIMARY = ['desktop', 'group', 'color', 'pin', 'del'];
const NOTE_TOOL_SECONDARY = ['todo', 'image', 'table', 'remind', 'preview'];

function noteToolHtml(id, n, isTodo) {
  // 纯图标按钮：本地化名称同时写入 title 与 aria-label（aria-label 显式覆盖符号文本）。
  // 名称只来自 i18n 静态文案，不含用户内容；进属性前用 escapeHtml 转义。
  const A = (key) => `title="${escapeHtml(t(key))}" aria-label="${escapeHtml(t(key))}"`;
  const pressed = (on) => `aria-pressed="${on ? 'true' : 'false'}"`;
  switch (id) {
    case 'desktop': return `<button class="t-desktop" ${A(n.gadget && n.desktopPin ? 'unpin' : 'desktop')}><svg class="ui-icon" aria-hidden="true" focusable="false"><use href="#ui-pin"/></svg></button>`;
    case 'todo': return `<button class="t-todo ${isTodo ? 'active' : ''}" ${A('todo_mode')} ${pressed(isTodo)}><svg class="ui-icon" aria-hidden="true" focusable="false"><use href="#ui-todo"/></svg></button>`;
    case 'group': return `<button class="t-group ${n.groupId ? 'active' : ''}" ${A(n.groupId && !n.gadget ? 'remove_from_group' : 'add_to_group')}><svg class="ui-icon" aria-hidden="true" focusable="false"><use href="#ui-folder"/></svg></button>`;
    case 'image': return `<button class="t-image" ${A('insert_image')}><svg class="ui-icon" aria-hidden="true" focusable="false"><use href="#ui-image"/></svg></button>`;
    case 'table': return `<button class="t-table" ${A('insert_table')}><svg class="ui-icon" aria-hidden="true" focusable="false"><use href="#ui-arrange"/></svg></button>`;
    case 'remind': return `<button class="t-remind" ${A('todo_remind')}><svg class="ui-icon" aria-hidden="true" focusable="false"><use href="#ui-clock"/></svg></button>`;
    case 'color': return `<button class="t-color" ${A('color')}><svg class="ui-icon" aria-hidden="true" focusable="false"><use href="#ui-color"/></svg></button>`;
    case 'preview': return isTodo ? '' : `<button class="t-preview ${n.preview ? 'active' : ''}" ${A(n.preview ? 'note_preview_off' : 'note_preview')} ${pressed(n.preview)}><svg class="ui-icon" aria-hidden="true" focusable="false"><use href="#ui-eye"/></svg></button>`;
    case 'pin': return `<button class="t-pin ${n.pinned ? 'active' : ''}" ${A('pin')} ${pressed(n.pinned)}><svg class="ui-icon" aria-hidden="true" focusable="false"><use href="#ui-raise"/></svg></button>`;
    case 'del': return `<button class="t-del" ${A('delete')}><svg class="ui-icon" aria-hidden="true" focusable="false"><use href="#ui-trash"/></svg></button>`;
    default: return '';
  }
}

function noteToolsHtml(n, isTodo, onBoard = false) {
  const hidden = new Set(state.settings.noteToolbarHidden || []);
  if (n.contentLocked) ['todo', 'image', 'table', 'preview'].forEach(id => hidden.add(id));
  const compact = !!n.gadget || state.settings.noteToolbarCompact !== false;
  const render = (ids) => ids.filter((id) => !hidden.has(id)).map((id) => noteToolHtml(id, n, isTodo)).join('');
  const allTools = NOTE_TOOL_PRIMARY.concat(NOTE_TOOL_SECONDARY);
  if (!compact && onBoard) return render(allTools);
  const primaryTools = onBoard ? NOTE_TOOL_PRIMARY.filter((id) => id !== 'pin') : NOTE_TOOL_PRIMARY;
  const quickTools = render(compact ? primaryTools : allTools);
  return `<div class="${compact ? 'compact-quick-tools' : 'memo-full-tools'}">${quickTools}</div><button class="t-more" title="${escapeHtml(t('more'))}" aria-label="${escapeHtml(t('more'))}"><svg class="ui-icon" aria-hidden="true" focusable="false"><use href="#ui-more"/></svg></button>`;
}

function lockBadge(n) {
  return n.contentLocked ? `<button class="lock-badge" type="button" title="${t('unlock_content')}" aria-label="${t('unlock_content')}"><svg class="ui-icon" aria-hidden="true"><use href="#ui-lock"/></svg></button>` : '';
}

function buildNoteEl(n) {
  const el = document.createElement('div');
  el.className = 'note' + (n.pinned ? ' pinned' : '') + (n.archived ? ' archived' : '');
  el.dataset.id = n.id;
  const pos = effPos(n);
  el.style.left = pos.x + 'px';
  el.style.top = pos.y + 'px';
  el.style.width = (n.w || LAYOUT.defaultW) + 'px';
  el.style.height = (n.h || LAYOUT.defaultH) + 'px';
  el.style.background = n.color;
  el.style.setProperty('--note-color', n.color);
  if (n.fontSize) el.style.setProperty('--note-font-size', n.fontSize + 'px');
  el.style.zIndex = n.z || (++zCounter);

  let textColor = n.textColor || state.settings.noteTextColor;
  if (!textColor) textColor = autoTextColor(n.color);
  el.style.color = textColor;
  el.classList.toggle('note-text-light', !isDarkColor(textColor));
  if (n.fontFamily && n.fontFamily !== 'system') el.style.fontFamily = FONTS[n.fontFamily] || n.fontFamily;

  const group = state.groups.find((g) => g.id === n.groupId);
  const groupName = escapeHtml(group ? group.name : t('ungrouped'));
  if (n.gadget) {
    buildCanvasGadget(el, n, noteToolsHtml(n, false, true), groupName, sanitizeCss(group && group.color));
    noteCardEvents.wireNoteEvents(el, n);
    return el;
  }
  const updated = formatDate(n.updatedAt || n.createdAt);
  const isTodo = n.type === 'todo';
  const reminder = n.reminder && n.reminder.enabled && n.reminder.time;
  const overdue = reminder && !n.reminder.fired && new Date(n.reminder.time).getTime() < Date.now();

  const bodyHtml = renderCardBody(n, isTodo);

  el.innerHTML = `
    <div class="note-head">
      <div class="note-title-row">
        <span class="note-grip" aria-hidden="true"></span>${lockBadge(n)}
        <input class="note-title" ${n.contentLocked ? 'readonly ' : ''}value="${escapeHtml(n.title || '')}" placeholder="${t('note_title')}" />
      </div>
      <div class="note-tools${state.settings.noteToolbarCompact !== false ? ' compact-tools' : ''}">${noteToolsHtml(n, isTodo, true)}</div>
    </div>
    <div class="note-body">${bodyHtml}</div>
    <div class="note-foot">
      <span class="group-tag" title="${groupName}"><span class="dot" style="background:${sanitizeCss(group && group.color) || '#999'}"></span><span class="note-foot-label">${groupName}</span></span>
      ${reminder ? `<span class="reminder-chip ${overdue ? 'overdue' : ''}" title="${formatDate(n.reminder.time)}"><svg class="ui-icon" aria-hidden="true" focusable="false"><use href="#ui-clock"/></svg><span class="note-foot-label">${formatDate(n.reminder.time)}</span></span>` : ''}
      <span class="date" title="${updated}">${updated}</span>
    </div>
    <div class="resize-handle"></div>`;

  noteCardEvents.wireNoteEvents(el, n);
  cardSearchView.bindCardSearch(el, n);
  return el;
}

function buildMemoEl(n) {
  const el = document.createElement('div');
  el.className = 'memo-row' + (n.pinned ? ' pinned' : '') + (n.archived ? ' archived' : '');
  el.dataset.id = n.id;
  el.style.setProperty('--note-color', n.color);
  if (n.fontSize) el.style.setProperty('--note-font-size', n.fontSize + 'px');

  let textColor = n.textColor || state.settings.noteTextColor;
  if (!textColor) textColor = autoTextColor(n.color);
  el.style.color = textColor;
  el.classList.toggle('note-text-light', !isDarkColor(textColor));
  if (n.fontFamily && n.fontFamily !== 'system') el.style.fontFamily = FONTS[n.fontFamily] || n.fontFamily;

  const group = state.groups.find((g) => g.id === n.groupId);
  const isTodo = n.type === 'todo';
  const reminder = n.reminder && n.reminder.enabled && n.reminder.time;
  const overdue = reminder && !n.reminder.fired && new Date(n.reminder.time).getTime() < Date.now();

  const bodyHtml = renderCardBody(n, isTodo);

  el.innerHTML = `
    <div class="memo-content">
      <div class="memo-head">
        <span class="memo-grip" title="${t('drag_sort')}"></span>${lockBadge(n)}
        <input class="note-title" ${n.contentLocked ? 'readonly ' : ''}value="${escapeHtml(n.title || '')}" placeholder="${t('note_title')}" />
        <div class="memo-tools${state.settings.noteToolbarCompact !== false ? ' compact-tools' : ''}">${noteToolsHtml(n, isTodo)}</div>
      </div>
      <div class="memo-body">${bodyHtml}</div>
      <div class="memo-foot">
        <span class="group-tag${group ? '' : ' memo-ungrouped'}" title="${t('set_group')}"><span class="dot" style="background:${sanitizeCss(group && group.color) || '#999'}"></span>${group ? escapeHtml(group.name) : t('ungrouped')}</span>
        ${reminder ? `<span class="reminder-chip ${overdue ? 'overdue' : ''}" title="${formatDate(n.reminder.time)}"><svg class="ui-icon" aria-hidden="true" focusable="false"><use href="#ui-clock"/></svg><span>${formatDate(n.reminder.time)}</span></span>` : ''}
        <span class="date">${formatDate(n.updatedAt || n.createdAt)}</span>
      </div>
    </div>`;

  noteCardEvents.wireMemoEvents(el, n);
  cardSearchView.bindCardSearch(el, n);
  return el;
}

const retiringCards = new Set();

function afterCardMotion(el, done) {
  const finish = () => {
    el.removeEventListener('animationend', finish);
    el.removeEventListener('animationcancel', finish);
    clearTimeout(timer);
    done();
  };
  const timer = setTimeout(finish, 250); // Hidden boards may never start the animation.
  el.addEventListener('animationend', finish);
  el.addEventListener('animationcancel', finish);
}

// Remove interactive cards synchronously. Only their empty color silhouettes
// fade, so quick undo cannot duplicate editors, image nodes or note IDs.
function retireCard(board, el) {
  const shape = document.createElement('div');
  shape.className = 'card-retire';
  shape.setAttribute('aria-hidden', 'true');
  for (const prop of ['left', 'top', 'width', 'height', 'zIndex', 'backgroundColor']) {
    shape.style[prop] = el.style[prop];
  }
  board.appendChild(shape);
  retiringCards.add(shape);
  afterCardMotion(shape, () => {
    retiringCards.delete(shape);
    shape.remove();
  });
}

// Only keep detached, lightweight cards during a short search in the same workspace.
// They stay out of boardEls so selection, navigation and links see just the matches.
let searchCards, searchScope, searchExpiry;
function clearBoardSearchCache() {
  clearTimeout(searchExpiry);
  searchCards = searchScope = null;
}

function prepareSearchCache(searching) {
  if (!searching && !searchCards) return;
  if (state.notes.length < 200 || multiSelect || dataReadonly) {
    clearBoardSearchCache();
    return;
  }
  const scope = JSON.stringify([filter.group, filter.archive, state.settings.noteTextColor,
    state.groups.map(g => [g.id, g.name, g.color])]);
  if (scope !== searchScope) clearBoardSearchCache();
  if (searching) {
    searchScope = scope;
    searchCards ||= new WeakMap();
    clearTimeout(searchExpiry);
    searchExpiry = setTimeout(clearBoardSearchCache, 30000);
  }
}

function refreshBoardCards(board, visible, animateCards = false) {
  const searching = !!filter.query.trim();
  prepareSearchCache(searching);
  for (const shape of retiringCards) shape.remove();
  retiringCards.clear();
  // Bound work during bulk operations. Ordinary refreshes, typing and searches are immediate.
  let remaining = animateCards && !window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 12 : 0;
  board.classList.toggle('large-board', visible.length >= 200);
  const visibleIds = new Set(visible.map((n) => n.id));
  for (const [id, el] of boardEls) {
    if (!visibleIds.has(id)) {
      const note = el.__boundNote;
      if (searchCards && searching && note?.type === 'note' && !note.gadget && !note.reminder &&
          (note.content || '').length <= 8192 && !note.images?.length && !note.files?.length && !note.tables?.length &&
          !el.matches(':focus-within,.selected,.dragging,.focused,.link-source,.link-destination')) {
        searchCards.set(note, el);
      }
      if (remaining > 0) { retireCard(board, el); remaining--; }
      el.remove();
      boardEls.delete(id);
    }
  }
  getSortedNotes(visible).forEach((n) => {
    const mounted = boardEls.get(n.id);
    const existing = mounted || searchCards?.get(n);
    if (!mounted && existing) searchCards.delete(n);
    const snap = noteFingerprint(n);
    if (existing && existing.__snap === snap && existing.__boundNote === n) {
      if (!n.gadget) cardSearchView.refreshCardSearch(existing, n);
      if (!mounted) {
        board.appendChild(existing);
        boardEls.set(n.id, existing);
      }
      return;
    }
    const el = buildNoteEl(n);
    el.__snap = snap;
    el.__boundNote = n;
    if (!existing && remaining > 0) {
      remaining--;
      el.classList.add('card-appear');
      afterCardMotion(el, () => el.classList.remove('card-appear'));
    }
    if (mounted) mounted.replaceWith(el); else board.appendChild(el);
    boardEls.set(n.id, el);
  });
  if (searchCards && !searching) clearBoardSearchCache();
}

function refreshFoot(el, n) {
  const date = $('.date', el);
  if (date) date.textContent = formatDate(n.updatedAt || n.createdAt);
}

  return { noteText, noteSummary, buildNoteEl, buildMemoEl, refreshBoardCards, refreshFoot, clearBoardSearchCache };
}));
