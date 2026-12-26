/* editors/todo-view.js
   沿用项目 UMD 惯例：Node 走 module.exports；浏览器挂 root.todoView + 顶层全局。
   —— 本模块的函数通过顶层全局访问其他模块（与 board-layout.js 等同构）。 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    const fns = factory();
    root.todoView = fns;
    Object.keys(fns).forEach((k) => { root[k] = fns[k]; });
  }
}(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

/* ============ 待办区 ============ */
function createTodoNote(text, x, y, plannedDay = '') {
  prepareNewNoteVisibility();
  pushUndo();
  const pos = (x != null && y != null) ? { x, y } : nextGridPosition();
  const allPos = (filter.group === 'all') ? pos : nextAllPosition();
  const n = {
    id: uid(),
    title: t('view_short_todo'),
    content: '',
    type: 'todo',
    items: [{ id: uid(), text, done: false, ...(plannedDay ? {plannedDay} : {}) }],
    color: defaultNoteColor(),
    textColor: null,
    fontFamily: null,
    images: [],
    files: [],
    groupId: (filter.group && filter.group !== 'all' && filter.group !== 'ungrouped') ? filter.group : null,
    pinned: false,
    desktopPin: false,
    archived: false,
    preview: false,
    reminder: null,
    x: pos.x,
    y: pos.y,
    positionAll: { x: allPos.x, y: allPos.y },
    w: LAYOUT.defaultW,
    h: LAYOUT.newH,
    createdAt: Date.now(),
    updatedAt: Date.now()
  };
  state.notes.push(n);
  ensureOrder();
  save();
  return n;
}

function createEmptyTodoNote() {
  prepareNewNoteVisibility();
  pushUndo();
  const pos = nextGridPosition();
  const allPos = (filter.group === 'all') ? pos : nextAllPosition();
  const n = {
    id: uid(),
    title: t('view_short_todo'),
    content: '',
    type: 'todo',
    items: [],
    color: defaultNoteColor(),
    textColor: null,
    fontFamily: null,
    images: [],
    files: [],
    groupId: (filter.group && filter.group !== 'all' && filter.group !== 'ungrouped') ? filter.group : null,
    pinned: false,
    desktopPin: false,
    archived: false,
    preview: false,
    reminder: null,
    x: pos.x,
    y: pos.y,
    positionAll: { x: allPos.x, y: allPos.y },
    w: LAYOUT.defaultW,
    h: LAYOUT.newH,
    createdAt: Date.now(),
    updatedAt: Date.now()
  };
  state.notes.push(n);
  ensureOrder();
  save();
  renderAll();
  return n;
}

let hideCompleted = false;
let timeFilter = 'all';
function focusTask(id, itemId) {
  const note = state.notes.find(n=>n.id===id);
  if (!note || dataReadonly || multiSelect || note.archived) return;
  // null identifies a note reminder. A manually linked timer has no
  // focusItemId and must never be started as a side effect.
  const item = itemId === null ? null : note.items?.find(i=>i.id===itemId);
  if (itemId === null ? !note.reminder : !item || item.done) return;
  let timer = state.notes.find(n=>!n.archived && n.gadget?.kind==='timer' && n.focusItemId===itemId &&
    n.links?.some(link=>link.targetId===id));
  if (filter.group !== 'all') filter.group = note.groupId || 'ungrouped';
  prepareNewNoteVisibility();
  setViewMode('board');
  if (timer) {
    if (isGroupCollapsed(timer.groupId)) toggleGroupCollapse(timer.groupId);
    if (timer.groupId !== note.groupId) filter.group = 'all';
    const g = timer.gadget;
    if (!(g.endAt>Date.now())) {
      if (timer.desktopPin) sendGadgetAction(timer.id,{type:'start'});
      else {
        g.endAt = Date.now() + (g.endAt ? g.minutes*60000 : g.remaining || g.minutes*60000);
        save();
      }
    }
    renderAll();
  } else {
    const text = item ? item.text : note.title || noteSummary(note, 180);
    timer = createNote(null, null, {kind:'timer', minutes:25, remaining:1500000, endAt:Date.now()+1500000, text:text.slice(0,2000)},
      {focusItemId:itemId, links:[{targetId:note.id,label:''}]});
  }
  renderGroupChips();
  boardEls.get(timer.id)?.scrollIntoView({block:'center',inline:'center'});
  highlightLinkedCard(timer.id);
}

let typeFilter = 'all';
let selectedTask = '';
let quickDay = 'today';
let quickDraft = '';
let inlineOpen = false;
const symbol = name => `<svg class="ui-icon" aria-hidden="true"><use href="#ui-${name}"/></svg>`;
const taskKey = (note, item) => JSON.stringify([note.id, item?.id]);
const timeLabels = {
  all:'agenda_all', tomorrowFirst:'agenda_tomorrowFirst', today:'todo_filter_today',
  tomorrow:'agenda_tomorrow', future:'todo_filter_future', late:'todo_filter_late',
  undated:'agenda_undated', done:'todo_filter_done', later:'agenda_later'
};

function agendaEntries(visible, query) {
  const groups = new Map(state.groups.map(g => [g.id, g.name]));
  return getSortedNotes(visible).map(note => {
    const context = !query || [note.title, groups.get(note.groupId)].some(s => s?.toLowerCase().includes(query));
    const isList = note.type === 'todo';
    const items = isList ? (note.items || []).filter(item => context || item.text?.toLowerCase().includes(query)) : [];
    const r = note.reminder;
    const includeReminder = r?.time && (r.enabled || r.repeat) &&
      (context || (isList ? note.content?.toLowerCase().includes(query) : noteSearchContentMatches(note, query)));
    return {note, items, includeReminder};
  });
}

function taskAction(kind, icon, title, attrs = '') {
  return `<button type="button" class="${kind}" title="${t(title)}" aria-label="${t(title)}" ${attrs}>${symbol(icon)}</button>`;
}

function options(labels, selected) {
  return Object.entries(labels).map(([value,key]) =>
    `<option value="${value}"${value === selected ? ' selected' : ''}>${t(key)}</option>`).join('');
}

function agendaHeader(total, open) {
  const count = t('todo_all_items') + (state.settings.language === 'en' ? ' ('+total+')' : '（'+total+'）');
  const kinds = {all:'todo_filter_all',tasks:'agenda_tasks',reminders:'agenda_reminders'};
  const dates = {today:'today',tomorrow:'agenda_tomorrow',undated:'agenda_no_day'};
  const {later, ...times} = timeLabels;
  return `<div class="todo-panel-head">
    <h1>${t('view_short_todo')}</h1>
    <span class="count" title="${count}">${t('todo_open_count')} ${open}</span>
    <div class="task-filter">
      <label><select id="taskWhen" aria-label="${t('todo_when')}">${options(times,timeFilter)}</select>${symbol('chevron-down')}</label>
      <label class="task-kind" title="${t('agenda_kind')}">${symbol('filter')}${typeFilter === 'all' ? '' : t(kinds[typeFilter])}
        <select id="taskKind" aria-label="${t('agenda_kind')}">${options(kinds,typeFilter)}</select></label>
    </div>
  </div>
  <div class="todo-add-box">${symbol('plus')}
    <input id="todoQuickInput" type="text" placeholder="${t('agenda_add')}" aria-label="${t('add_todo_ph')}" />
    <label title="${t('agenda_day')}">${symbol('calendar')}${t(dates[quickDay])}
      <select id="quickDay" aria-label="${t('agenda_day')}">${options(dates,quickDay)}</select></label>
    <button type="button" id="btnQuickAdd" title="${t('add')}" aria-label="${t('add')}">${symbol('enter')}</button>
  </div>`;
}

function reminderLabel(note) {
  const r = note.reminder;
  return t(r.enabled ? 'repeat_' + (Recurrence.valid(r) ? r.repeat : 'once') : 'repeat_paused');
}

function taskRow({note, item, bell, day}, period) {
  const id = escapeHtml(note.id);
  const title = escapeHtml(note.title || t('untitled'));
  const done = item?.done;
  const stamp = bell && note.reminder.enabled ? formatDate(note.reminder.time) : '';
  const date = period === 'later' || period === 'late' || (done && TaskAgenda.plan(item)) ? day.slice(5).replace('-', '/') : '';
  const clock = stamp && stamp.slice(-5);
  const rule = bell ? `<button type="button" class="tl-rule" title="${t('agenda_repeat')} · ${stamp} ${reminderLabel(note)}">${symbol('bell')}${[date,clock].filter(Boolean).join(' ') || reminderLabel(note)}${clock && Recurrence.valid(note.reminder) ? ' · ' + reminderLabel(note) : ''}</button>` :
    date ? `<span class="tl-flag">${date}</span>` : '';
  const summary = item ? '' : noteSummary(note, 70);
  const text = item ? item.text || t('empty_item') :
    (clock && summary.startsWith(clock + ' ') ? summary.slice(6) : summary) || note.title || t('untitled');
  const schedulable = item && !dataReadonly && !multiSelect && !note.archived && !note.contentLocked;
  const actions = item ? (schedulable ? taskAction('tl-plan','calendar','plan_handle') : '') + (!done && !note.archived && !dataReadonly ? taskAction('tl-focus','play','todo_focus') : '') +
    (note.contentLocked ? taskAction('tl-unlock','lock','unlock_content') :
      taskAction('tl-edit','pen','todo_edit_item') + taskAction('tl-del','close','delete_todo')) :
    taskAction('tl-del','close','clear_time',`data-remind-clear="${id}"`);
  return `<div class="todo-line${done ? ' done' : ''}" data-note="${id}" ${day ? 'data-day="'+day+'"' : ''} ${item ? 'data-item="'+escapeHtml(item.id)+'"' : ''}>
    ${item ? `<input type="checkbox" ${note.contentLocked ? 'disabled' : ''} aria-label="${escapeHtml(text)}" ${done ? 'checked' : ''} />` : ''}
    <div class="tl-body">${rule}
      <button type="button" class="tl-text" aria-controls="taskContext">${escapeHtml(text)}</button>
      <div class="tl-meta">
        <button type="button" class="link" data-goto="${id}" title="${t('open_note')} · ${title}">
          <span class="dot" style="--source:${sanitizeCss(note.color || defaultNoteColor())}"></span><span>${title}</span>
        </button>
      </div>
    </div>
    <div class="tl-actions">${actions}</div>
    ${taskAction('tl-preview','cm-chevron','agenda_preview','aria-controls="taskContext"')}
  </div>`;
}

let midnight, disposePlanning;
function disposeAgenda() {
  disposePlanning?.();
  disposePlanning = null;
  clearTimeout(midnight);
  previewObserver?.disconnect();
  previewObserver = null;
}

function renderTodoView(visible, query) {
  const list = $('#todoList');
  if (!list) return 0;
  disposeAgenda();
  // Reclassify local calendar days without polling or interrupting typing.
  const nextDay = new Date();
  nextDay.setHours(24,0,0,0);
  function rollover() {
    if (list.querySelector('input:not([type=checkbox]):focus,select:focus')) {
      midnight = setTimeout(rollover, 30000);
    } else renderAll();
  }
  midnight = setTimeout(rollover, nextDay.getTime() - Date.now() + 50);
  const periods = TaskAgenda.group(agendaEntries(visible || [], query || ''), timeFilter, typeFilter);
  const rows = Array.from(periods.values()).flat();
  const tasks = rows.filter(row => row.item);
  const doneCount = periods.get('done')?.length || 0;
  const collapsible = doneCount && !query && timeFilter !== 'done';
  let html = agendaHeader(tasks.length, tasks.length - doneCount);
  const shown = [];
  for (const [period, entries] of periods) {
    const icon = {today:'sun',late:'clock',done:'check',undated:'todo'}[period] || 'calendar';
    const heading = period === 'done' && collapsible ?
      `<button id="toggleCompleted" aria-expanded="${!hideCompleted}" aria-label="${t(hideCompleted?'todo_show_done':'todo_hide_done').replace('{n}',doneCount)}">${symbol('chevron-down')}${t('todo_filter_done')} <small>${doneCount}</small></button>` :
      symbol(icon) + t(timeLabels[period]);
    html += `<section class="task-period" data-period="${period}"><h2>${heading}</h2>`;
    if (!(period === 'done' && collapsible && hideCompleted)) {
      let prev;
      for (const entry of entries) {
        const kind = entry.item ? 'items' : 'remind';
        if (kind !== prev) html += (prev ? '</div>' : '') + `<div class="todo-section ${kind}">`;
        prev = kind;
        shown.push(entry);
        html += taskRow(entry, period);
      }
      html += '</div>';
    }
    html += '</section>';
  }
  if (!rows.length) {
    const filtered = agendaFiltered();
    html += `<div class="todo-empty">${t(filtered?'todo_empty_filter':'no_todos')}
      ${filtered ? `<button id="clearAgenda">${t('agenda_reset')}</button>` : ''}</div>`;
  }
  list.innerHTML = `<div class="agenda-layout"><div class="agenda-main">${html}</div>
    <aside id="taskContext" class="task-context" aria-label="${t('agenda_origin')}"></aside></div>`;
  wireTodoView();
  const preview = bindSourcePreview(list, shown);
  if (preview) disposePlanning = bindTaskPlanning(list, shown, changePlan, preview);
  return rows.length;
}

function agendaFiltered() {
  return timeFilter !== 'all' || typeFilter !== 'all';
}

// A single preview follows selection. At narrow widths it opens below the
// requested row, so reading the source never hides the remaining controls.
let previewObserver;
function bindSourcePreview(list, entries) {
  const panel = $('#taskContext',list);
  const layout = panel.parentElement;
  const lines = $$('.todo-line',list);
  if (!entries.length) { panel.hidden = true; return; }
  let index = entries.findIndex(row => taskKey(row.note,row.item) === selectedTask);
  if (index < 0) { index = 0; inlineOpen = false; }
  function place() {
    const narrow = getComputedStyle(layout).getPropertyValue('--inline-preview').trim() === '1';
    const row = lines[index];
    if (narrow && row.nextElementSibling !== panel) row.after(panel);
    if (!narrow && panel.parentElement !== layout) layout.append(panel);
    panel.hidden = narrow && !inlineOpen;
    row.classList.toggle('is-current', !panel.hidden);
    $('.tl-text',row).setAttribute('aria-expanded', String(!panel.hidden));
    $('.tl-preview',row).setAttribute('aria-expanded', String(!panel.hidden));
  }
  function show(next, clicked) {
    if (clicked) inlineOpen = index !== next || !inlineOpen;
    const old = lines[index];
    old.classList.remove('is-current');
    for (const btn of $$('.tl-preview,.tl-text',old)) btn.setAttribute('aria-expanded','false');
    index = next;
    const {note,item} = entries[index];
    selectedTask = taskKey(note,item);
    renderSource(panel, lines[index], note, item);
    place();
  }
  lines.forEach((line,i) => {
    for (const btn of $$('.tl-text,.tl-preview',line)) {
      btn.setAttribute('aria-expanded','false');
      btn.onclick = () => show(i,true);
    }
    line.addEventListener('click',event => {
      if (!event.target.closest('button,input,.todo-search')) show(i,true);
    });
  });
  show(index,false);
  previewObserver = new ResizeObserver(place);
  previewObserver.observe(list);
  return i => {
    // Preview the row being dragged only in the two-column layout. Moving
    // the inline preview would move the drop targets under the pointer.
    if (panel.hidden || panel.parentElement !== layout || index === i) return;
    const previous = index;
    show(i,false);
    return () => show(previous,false);
  };
}

function renderSource(panel, line, note, item) {
  panel.dataset.note = note.id;
  const editable = !dataReadonly && !multiSelect && !note.archived;
  const hasReminder = note.reminder?.time && (note.reminder.enabled || note.reminder.repeat);
  const title = escapeHtml(note.title || t('untitled'));
  const preview = note.type === 'todo' ? (note.items || []).map(it =>
    `<li class="${it.done ? 'checked' : ''}"><input type="checkbox" aria-label="${escapeHtml(it.text || t('empty_item'))}" ${it.done?'checked':''} ${!editable || note.contentLocked?'disabled':''}>
    <span${it === item ? ' class="task-hit"' : ''}>${escapeHtml(it.text || t('empty_item'))}</span></li>`).join('') : '';
  panel.innerHTML = `<h3>${t('agenda_origin')}</h3>
    <div class="task-origin"><h4>${title}</h4>${preview ? '<ul>'+preview+'</ul>' : '<p>'+escapeHtml(noteSummary(note,220))+'</p>'}</div>
    <button class="source-open">${symbol('memo-expand')}${t('open_note')}</button>
    ${!item?.done && editable ? `<button class="source-focus">${symbol('clock')}${t('todo_focus')}</button>` : ''}
    ${item && editable && !note.contentLocked ? `<label class="source-plan" title="${t('agenda_day')}">${symbol('calendar')}<span>${t('agenda_plan')}</span><input type="date" value="${TaskAgenda.plan(item)}"></label>` : ''}
    ${editable ? `<div class="source-reminder"><button class="source-rule">${symbol('bell')}${hasReminder ? t('agenda_repeat') : t('agenda_alarm')}</button>${hasReminder ? taskAction('source-clear','close','agenda_clear') : ''}</div>` : ''}
    ${hasReminder && item ? `<p class="source-scope">${escapeHtml(formatDate(note.reminder.time))} · ${reminderLabel(note)}<br>${t('agenda_hint')}</p>` : ''}`;
  const origin = $('.task-origin',panel);
  origin.style.backgroundColor = note.color;
  origin.style.color = autoTextColor(note.color);
  if (note.ink?.length) origin.append(noteCardView.memoDrawing(note.ink));
  $$('li input', origin).forEach((cb, index) => {
    cb.onchange = () => completeTask(note, note.items[index], cb, true);
  });
  const hit = $('.task-hit',origin);
  if (hit) requestAnimationFrame(() => {
    if (hit.isConnected && origin.scrollHeight > origin.clientHeight) origin.scrollTop = hit.offsetTop - origin.clientHeight / 2;
  });
  $('.source-open',panel).onclick = () => openNoteDetail(note.id,line);
  $('.source-focus',panel)?.addEventListener('click',()=>focusTask(note.id,item?.id ?? null));
  $('.source-rule',panel)?.addEventListener('click',()=>openReminder(note));
  $('.source-clear',panel)?.addEventListener('click',()=>clearTaskReminder(note));
  const plan = $('.source-plan input',panel);
  if (!plan) return;
  // Save a calendar choice immediately. Typed years can emit change between
  // digits, so keep their draft until Enter or blur.
  let typing = false;
  plan.onkeydown = event => {
    if (/^\d$/.test(event.key)) typing = true;
    if (event.key !== 'Enter' && event.key !== 'Escape') return;
    // The next focus target is a button. Do not forward Enter to that button.
    event.preventDefault();
    event.stopPropagation();
    if (event.key === 'Escape') plan.value = TaskAgenda.plan(item);
    plan.blur();
  };
  plan.onchange = () => { if (!typing) commitPlan(); };
  plan.onblur = commitPlan;
  function commitPlan() {
    if (!plan.isConnected || !plan.validity.valid || plan.value === TaskAgenda.plan(item)) return;
    changePlan(note,item,plan.value);
  }
}

// Drag, quick choices and the source panel use the same plan-only edit.
function changePlan(note, item, day) {
  if (dataReadonly || multiSelect || note.archived || note.contentLocked || !state.notes.includes(note) ||
      !note.items.includes(item) || !TaskAgenda.canPlan(item, day, note.reminder)) return;
  pushUndo();
  if (day || note.reminder?.time) item.plannedDay = day;
  else delete item.plannedDay;
  selectedTask = taskKey(note,item);
  save();
  renderAll();
  const row = $$('#todoList .todo-line[data-item]').find(el =>
    el.dataset.note === note.id && el.dataset.item === item.id);
  const active = row?.querySelector('.tl-text');
  (active || $('#taskWhen'))?.focus({preventScroll:true});
  row?.scrollIntoView({block:'nearest'});
  toast(day ? t('plan_changed').replace('{date}',day) : t('plan_cleared'));
}

function completeTask(n, item, cb, fromSource = false) {
  if (!item || n.contentLocked || dataReadonly || multiSelect || !state.notes.includes(n)) {
    cb.checked = !!item?.done;
    return;
  }
  if (!fromSource) selectedTask = taskKey(n,item);
  const hadFocus = document.activeElement === cb;
  pushUndo();
  item.done = cb.checked;
  n.updatedAt = Date.now();
  save();
  renderAll();
  const fresh = $$('#todoList .todo-line[data-item]').find(row =>
    row.dataset.note === n.id && row.dataset.item === item.id);
  const feedback = fresh || $('#todoList .todo-panel-head .count');
  if (feedback && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
    feedback.classList.add('just-toggled');
    const animations = feedback.getAnimations({subtree:true}).filter(a=>a.animationName?.startsWith('task-'));
    Promise.allSettled(animations.map(a=>a.finished)).then(()=>feedback.classList.remove('just-toggled'));
  }
  const sourceBox = fromSource && $('#taskContext')?.dataset.note === n.id &&
    $$('.task-origin li input')[n.items.indexOf(item)];
  if (hadFocus) (sourceBox || fresh?.querySelector('input') || $('#toggleCompleted') ||
    $('#taskWhen'))?.focus({preventScroll:true});
}

async function clearTaskReminder(n) {
  if (!n?.reminder || dataReadonly) return;
  const rule = n.reminder;
  if (Recurrence.valid(rule) && !(await confirmModal(t('repeat_clear'), t('repeat_clear_info')))) return;
  if (dataReadonly || !state.notes.includes(n) || rule !== n.reminder) return;
  pushUndo();
  n.reminder = null;
  n.updatedAt = Date.now();
  save();
  renderAll();
}

function wireTodoView() {
  const qinput = $('#todoQuickInput');
  qinput.value = quickDraft;
  qinput.oninput = () => { quickDraft = qinput.value; };
  $('#taskWhen').onchange = e => {
    timeFilter = e.target.value;
    renderAll();
    $('#taskWhen')?.focus({preventScroll:true});
  };
  $('#taskKind').onchange = e => {
    typeFilter = e.target.value;
    renderAll();
    $('#taskKind')?.focus({preventScroll:true});
  };
  $('#clearAgenda')?.addEventListener('click', () => {
    timeFilter = typeFilter = 'all';
    renderAll();
    $('#taskWhen')?.focus({preventScroll:true});
  });
  $('#quickDay').onchange = e => {
    quickDay = e.target.value;
    renderAll();
    $('#todoQuickInput').focus();
  };
  const toggle = $('#toggleCompleted');
  if (toggle) toggle.onclick = () => {
    hideCompleted = !hideCompleted;
    renderAll();
    $('#toggleCompleted')?.focus({ preventScroll: true });
  };
  const addTodo = () => {
    const text = qinput.value.trim();
    if (!text || dataReadonly || multiSelect) return;
    timeFilter = typeFilter = 'all';
    const day = quickDay === 'undated' ? '' : TaskAgenda.dayKey(Date.now(), quickDay === 'tomorrow' ? 1 : 0);
    const note = createTodoNote(text, null, null, day);
    selectedTask = taskKey(note,note.items[0]);
    quickDraft = '';
    inlineOpen = false;
    renderAll();
    $('#todoQuickInput').focus({preventScroll:true});
    toast(t('toast_todo_added'));
  };
  $('#btnQuickAdd').onclick = addTodo;
  qinput.onkeydown = e => { if (!e.isComposing && e.key === 'Enter') addTodo(); };

  $$('#todoList .todo-line').forEach((line) => {
    const noteId = line.dataset.note;
    const focus = $('.tl-focus',line);
    if (focus) focus.onclick = ()=>focusTask(noteId,line.dataset.item);
    const rule = $('.tl-rule',line);
    if (rule) rule.onclick = ()=>openReminder(state.notes.find(n=>n.id===noteId));
    const cb = $('input[type=checkbox]', line);
    const unlock = $('.tl-unlock', line);
    if (unlock) unlock.onclick = () => {
      const note = state.notes.find(item => item.id === noteId);
      if (note?.contentLocked) toggleContentLock(note);
    };
    if (cb && !cb.disabled) {
      cb.addEventListener('change', () => {
        const n = state.notes.find((x) => x.id === noteId);
        if (!n || n.contentLocked) return;
        const item = (n.items || []).find((i) => i.id === line.dataset.item);
        if (!item) return;
        completeTask(n,item,cb);
      });
    }
    const edit = $('.tl-edit', line);
    if (edit) edit.onclick = async () => {
      const n = state.notes.find(x => x.id === noteId);
      const item = n?.items.find(i => i.id === line.dataset.item);
      if (!item) return;
      const original = item.text;
      const text = (await promptModal(t('todo_edit_item'), '', original))?.trim();
      if (n.contentLocked || !text || text === original || item.text !== original || !state.notes.includes(n) || !n.items.includes(item)) return;
      pushUndo();
      item.text = text;
      n.updatedAt = Date.now();
      save();
      renderAll();
      const fresh = $$('#todoList .todo-line').find(el => el.dataset.note === noteId && el.dataset.item === item.id);
      (fresh?.querySelector('.tl-edit') || $('#todoQuickInput'))?.focus({ preventScroll: true });
    };
    const del = $('.tl-del', line);
    if (del) {
      if (del.dataset.remindClear) {
        del.onclick = () => clearTaskReminder(state.notes.find(n => n.id === noteId));
      } else {
        del.onclick = () => {
          const n = state.notes.find((x) => x.id === noteId);
          if (n && !n.contentLocked) { pushUndo(); n.items = (n.items || []).filter((i) => i.id !== line.dataset.item); n.updatedAt = Date.now(); save(); renderAll(); }
        };
      }
    }
    $$('.link[data-goto]', line).forEach((link) => {
      link.onclick = () => openNoteDetail(link.dataset.goto, link);
    });
  });

  // V128-01D2：按当前查询注入搜索解释（展示层；不改变过滤/数据）。
  applyTodoSearch();
}

function openNoteById(id) {
  filter.group = 'all';
  filter.query = '';
  const si = $('#searchInput');
  if (si) si.value = '';
  const sc = $('#searchClear');
  if (sc) sc.classList.add('hidden');
  renderGroupChips();
  setViewMode('board');
  const el = boardEls.get(id);
  if (el) {
    el.scrollIntoView({ behavior: preferredScrollBehavior(), block: 'center' });
    bringToFront(el);
    const target = $('.note-title', el) || $('.note-content', el);
    if (target) target.focus();
  }
  return el || null; // V128-01D2：附加返回，供搜索定位复用（不改变既有调用方语义）
}

/* ============ V128-01D2：待办视图搜索解释与安全定位 ============ */
// 只检查「当前这一行」自身的任务项 + 该便签的标题/分组，绝不借用兄弟项。
// 返回 { kind: 'todo'|'title'|'group'|'fallback', hit, itemIndex? } 或 null（无查询）。
// 优先级（确定性）：本行任务项 > 标题 > 分组 > 通用回退（仅原始正文/跨字段命中时）。
function todoSearchTarget(note, item, query) {
  if (!query || !note) return null;
  if (item) {
    const own = findNoteSearchMatches({ items: [item] }, null, query).find((h) => h.field === 'todo');
    if (own) return { kind: 'todo', hit: own };
  }
  const title = findNoteSearchMatches({ title: note.title }, null, query).find((h) => h.field === 'title');
  if (title) return { kind: 'title', hit: title };
  const group = state.groups.find((g) => g.id === note.groupId);
  const groupHit = group ? findNoteSearchMatches({}, group.name, query).find((h) => h.field === 'group') : null;
  if (groupHit) return { kind: 'group', hit: groupHit };
  // 仅原始富文本正文 / 跨字段索引命中：不做精确富文本偏移声明，给出诚实的通用回退。
  return { kind: 'fallback', hit: null };
}

// 构造一行紧凑的「来源 + 片段 + 定位」节点（纯 DOM、textContent，绝不拼接 HTML）。
function buildTodoSearchNodes(target) {
  const wrap = document.createElement('span');
  wrap.className = 'todo-search';
  const source = document.createElement('span');
  source.className = 'todo-search-source';
  const snippet = document.createElement('span');
  snippet.className = 'todo-search-snippet';
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'todo-search-locate';

  if (!target || target.kind === 'fallback') {
    source.textContent = t('search_hit_content');
    snippet.textContent = t('search_hit_fallback');
    button.textContent = t('search_view_note');
  } else if (target.kind === 'todo') {
    // 任务文字已在 .tl-text 内高亮，此处不重复整段摘要，仅给来源标签与定位。
    source.textContent = t('search_hit_todo');
    button.textContent = t('search_locate');
  } else {
    const hit = target.hit;
    source.textContent = t('search_hit_' + hit.field);
    const summary = buildSearchSnippet(hit.text, hit.start, hit.end);
    if (summary.truncatedBefore) snippet.appendChild(document.createTextNode('…'));
    summary.parts.forEach((part) => {
      const seg = document.createElement(part.matched ? 'mark' : 'span');
      seg.textContent = part.text; // 字面用户文本，绝不 HTML 注入
      snippet.appendChild(seg);
    });
    if (summary.truncatedAfter) snippet.appendChild(document.createTextNode('…'));
    button.textContent = target.kind === 'group' ? t('search_view_group') : t('search_locate');
  }
  wrap.append(source, snippet, button);
  return wrap;
}

// 给当前列表的每一行按需注入搜索解释；查询为空时清理，恢复原状。
function applyTodoSearch() {
  const list = $('#todoList');
  if (!list) return;
  const query = filter.query.trim();
  $$('.todo-line', list).forEach((line) => {
    const prev = $('.todo-search', line);
    if (prev) prev.remove();
    if (!query) return;
    const note = state.notes.find((n) => n.id === line.dataset.note);
    if (!note) return;
    const item = line.dataset.item ? (note.items || []).find((i) => i.id === line.dataset.item) : null;
    const target = todoSearchTarget(note, item, query);
    if (!target) return;
    // 本行任务命中：安全标记既有 .tl-text（纯 DOM 文本节点，不改可编辑态/数据模型）。
    if (target.kind === 'todo' && item) {
      const tlText = $('.tl-text', line);
      if (tlText) {
        tlText.textContent = '';
        const before = item.text.slice(0, target.hit.start);
        const mid = item.text.slice(target.hit.start, target.hit.end);
        const after = item.text.slice(target.hit.end);
        if (before) tlText.appendChild(document.createTextNode(before));
        const mark = document.createElement('mark');
        mark.textContent = mid;
        tlText.appendChild(mark);
        if (after) tlText.appendChild(document.createTextNode(after));
      }
    }
    const meta = $('.tl-meta', line);
    if (meta) {
      const nodes = buildTodoSearchNodes(target);
      // 搜索操作绝不触发批量选择/删除/拖动等副作用。
      ['click', 'pointerdown', 'mousedown', 'contextmenu'].forEach((name) => nodes.addEventListener(name, (e) => e.stopPropagation()));
      const btn = $('.todo-search-locate', nodes);
      if (btn) btn.addEventListener('click', (e) => { e.stopPropagation(); locateTodoSearch(note.id, item ? item.id : null, query); });
      meta.appendChild(nodes);
    }
  });
}

// 定位：重新计算实时命中（不信任旧偏移），导航到画布后按稳定 item id/index 或标题聚焦并选中。
function locateTodoSearch(noteId, itemId, query) {
  const note = state.notes.find((n) => n.id === noteId);
  if (!note) return;
  const item = itemId ? (note.items || []).find((i) => i.id === itemId) : null;
  const target = todoSearchTarget(note, item, query);
  const el = openNoteById(noteId); // 会清空查询并切到画布；返回构建好的卡片元素
  if (!el) return;
  if (target && target.kind === 'todo' && item) {
    const idx = (note.items || []).indexOf(item);
    const input = $$('.todo-text', el)[idx];
    if (input) {
      const fresh = findNoteSearchMatches({ items: [item] }, null, query).find((h) => h.field === 'todo');
      input.focus({ preventScroll: true });
      if (fresh) input.setSelectionRange(fresh.start, fresh.end);
      input.scrollIntoView({ block: 'nearest' });
    }
    return;
  }
  if (target && target.kind === 'title') {
    const input = $('.note-title', el);
    if (input) {
      const fresh = findNoteSearchMatches({ title: note.title }, null, query).find((h) => h.field === 'title');
      input.focus({ preventScroll: true });
      if (fresh) input.setSelectionRange(fresh.start, fresh.end);
      input.scrollIntoView({ block: 'nearest' });
    }
    return;
  }
  if (target && target.kind === 'group') {
    const tag = $('.group-tag', el);
    if (tag) {
      if (!tag.hasAttribute('tabindex')) tag.tabIndex = -1;
      tag.focus({ preventScroll: true });
      tag.scrollIntoView({ block: 'nearest' });
    }
    return;
  }
  // 原始正文 / 跨字段回退：安全打开并聚焦卡片本身，不声明精确插入符，也不触发链接/文件。
  if (!el.hasAttribute('tabindex')) el.tabIndex = -1;
  el.focus({ preventScroll: true });
}

  return { createTodoNote, createEmptyTodoNote, renderTodoView, wireTodoView, openNoteById, agendaFiltered, disposeAgenda };
}));
