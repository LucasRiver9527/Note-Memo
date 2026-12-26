/* panels/desktop-notes.js
   UX-20A：桌面便签摘要（只读标题列表 + 精确计数 + 安全唤起）。
   沿用项目 UMD 惯例：Node 走 module.exports；浏览器挂 root.desktopNotesView + 顶层全局。
   —— 通过顶层全局访问 state/t/$/toast/window.api（与其它 panels 同构）。 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    const fns = factory();
    root.desktopNotesView = fns;
    Object.keys(fns).forEach((k) => { root[k] = fns[k]; });
  }
}(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  function desktopNotes() {
    return (state.notes || []).filter((n) => n && n.desktopPin);
  }

  // Only keep local IDs. Titles are always read from the current workspace.
  const recentKey = 'note-memo.recent-unpinned.v1';
  const limit = 5;
  let recent = [];
  try {
    const ids = JSON.parse(localStorage.getItem(recentKey) || '[]');
    if (Array.isArray(ids)) recent = [...new Set(ids.filter(id => typeof id === 'string'))].slice(0, limit);
  } catch { /* Optional local history. */ }

  function setRecent(ids) {
    recent = ids;
    try {
      if (ids.length) localStorage.setItem(recentKey, JSON.stringify(ids));
      else localStorage.removeItem(recentKey);
    } catch { /* Keep this session usable even without storage. */ }
  }

  function rememberUnpinned(id) {
    setRecent([id, ...recent.filter(old => old !== id)].slice(0, limit));
  }

  function clearRecentDesktopNotes() {
    setRecent([]);
    $('#recentUnpinned').open = false;
  }

  function renderRecent() {
    const box = $('#recentUnpinned');
    const list = $('#recentUnpinnedList');
    const visible = recent.map(id => state.notes.find(n => n.id === id))
      .filter(n => n && !n.desktopPin && !n.archived);
    if (!dataReadonly && visible.length !== recent.length) setRecent(visible.map(n => n.id));
    box.classList.toggle('hidden', !visible.length || dataReadonly);
    if (!visible.length) box.open = false;
    list.replaceChildren(...visible.map(note => {
      const row = noteRow(note, 'dn-repin', t('desktop_repin'), 'pin');
      row.onclick = async () => {
        if (dataReadonly || !state.notes.includes(note) || note.desktopPin || note.archived) return;
        row.disabled = true;
        try {
          if (await pinNoteToDesktop(note)) {
            const target = Array.from($('#desktopNotesList').children).find(el => el.dataset.id === note.id);
            target?.focus({ preventScroll: true });
          }
        } finally {
          row.disabled = false;
        }
      };
      return row;
    }));
  }

  function noteRow(note, className, action, icon) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = className;
    b.dataset.id = note.id;
    const label = String(note.title || '').trim() || t('untitled');
    b.title = label + ' · ' + action;
    b.setAttribute('aria-label', b.title);
    const dot = document.createElement('span');
    dot.className = 'note-swatch';
    dot.style.backgroundColor = note.color || defaultNoteColor();
    const name = document.createElement('span');
    name.textContent = label;
    name.className = 'note-name';
    const target = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    target.classList.add('ui-icon');
    target.setAttribute('aria-hidden', 'true');
    const use = document.createElementNS(target.namespaceURI, 'use');
    use.setAttribute('href', '#ui-' + icon);
    target.append(use);
    b.append(dot, name, target);
    return b;
  }

  // 只提供定位和查看，不让桌面或归档便签进入工作区的批量操作与排序。
  function renderOtherMatches(query, resultCount) {
    const panel = $('#otherMatches');
    const list = $('.match-list', panel);
    const hits = query ? state.notes.filter(n =>
      ((n.desktopPin && !n.gadget) || (n.archived && !filter.archive && !n.gadget)) &&
      matchesWorkspaceSearch(n, query)) : [];
    panel.classList.toggle('hidden', !hits.length);
    const nextScope = JSON.stringify([query, filter.group, filter.archive, state.settings.viewMode]);
    if (panel.dataset.scope !== nextScope) panel.open = !!hits.length && !resultCount;
    panel.dataset.scope = nextScope;
    list.replaceChildren();
    if (!hits.length) return false;
    $('summary', panel).textContent = t(hits.length === 1 ? 'search_elsewhere_one' : 'search_elsewhere').replace('{n}', hits.length);
    const appendHits = () => {
      if (!panel.open || list.childElementCount) return;
      const rows = document.createDocumentFragment();
      for (const n of hits) {
        const action = t(n.desktopPin ? 'search_desktop' : 'search_archive');
        const b = noteRow(n, 'match-row', action, n.desktopPin ? 'desktop' : 'archive');
        const text = document.createElement('span');
        text.textContent = action;
        b.append(text);
        b.onclick = () => n.desktopPin ? revealDesktopNote(n.id) : openNoteDetail(n.id, b);
        rows.append(b);
      }
      list.append(rows);
    };
    panel.ontoggle = appendHits;
    appendHits();
    return true;
  }

  // 只读标题列表；重建时保留折叠状态与仍存在行的键盘焦点（不抢焦点）。
  function renderDesktopNotes() {
    const box = $('#desktopNotes');
    const list = $('#desktopNotesList');
    if (!box || !list) return;
    wireOnce(box);

    const notes = desktopNotes();
    syncVisibility(temporarilyHidden, notes.length);
    const activeScene = renderSceneBar(notes);
    const count = $('#desktopNotesCount');
    const members = activeScene && new Set(activeScene.ids);
    const inside = members ? notes.filter(n => members.has(n.id)) : notes;
    const outside = members ? notes.filter(n => !members.has(n.id)) : [];
    const name = $('#desktopSceneName');
    name.textContent = name.title = activeScene?.name || '';
    name.classList.toggle('hidden', !activeScene);
    count.textContent = activeScene ? inside.length + '/' + notes.length : String(notes.length);
    count.title = t('desktop_scene_count').replace('{n}', inside.length).replace('{total}', notes.length);
    count.setAttribute('aria-label', count.title);

    const active = document.activeElement;
    const focusedId = active?.closest('.dn-row, .dn-repin')?.dataset.id;

    list.textContent = '';
    function appendRows(items, other) {
      if (!items.length) return;
      if (outside.length) {
        const heading = document.createElement('div');
        heading.className = 'dn-section';
        heading.textContent = t(other ? 'desktop_scene_outside' : 'desktop_scene_inside');
        list.append(heading);
      }
      for (const n of items) {
        const b = noteRow(n, 'dn-row', t('search_desktop'), 'locate');
        if (other) b.classList.add('outside-scene');
        b.addEventListener('click', () => { revealDesktopNote(n.id); });
        list.appendChild(b);
      }
    }
    appendRows(inside, false);
    appendRows(outside, true);
    renderRecent();
    const emptyEl = $('#desktopNotesEmpty');
    if (emptyEl) emptyEl.classList.toggle('hidden', notes.length > 0);
    list.classList.toggle('hidden', notes.length === 0);

    if (focusedId) {
      const again = Array.from(box.querySelectorAll('.dn-row, .dn-repin')).find(el => el.dataset.id === focusedId);
      if (again) again.focus({ preventScroll: true });
    }
  }

  // 唤起（显示/恢复/聚焦）匹配的独立便签窗口；失败给出本地化提示，绝不改动数据。
  async function revealDesktopNote(id) {
    let ok = false;
    try { ok = (await window.api.showDesktopNote(id)) === true; } catch (e) { ok = false; }
    if (!ok) { try { toast(t('desktop_notes_stale')); } catch (e) { /* ignore */ } }
    return ok;
  }

  let temporarilyHidden = false;
  function syncVisibility(hidden, count = desktopNotes().length) {
    temporarilyHidden = hidden;
    const button = $('#btnDesktopVisibility');
    if (!button) return;
    button.classList.toggle('hidden', !count);
    $('#desktopHiddenState').classList.toggle('hidden', !hidden || !count);
    $('#desktopNotes').classList.toggle('temporarily-hidden', !!hidden && !!count);
    button.setAttribute('aria-label', button.title = t(hidden ? 'desktop_show' : 'desktop_hide'));
    button.querySelector('use').setAttribute('href', hidden ? '#ui-eye-off' : '#ui-eye');
  }

  let wired = false;
  function wireOnce(box) {
    if (wired) return;
    wired = true;
    const toggle = $('#btnDesktopVisibility');
    if (toggle) {
      window.api.onDesktopVisibility(hidden => syncVisibility(hidden));
      window.api.desktopNotesHidden().then(hidden => syncVisibility(hidden));
      toggle.addEventListener('click', e => {
        e.preventDefault();
        e.stopPropagation();
        window.api.toggleDesktopNotes().catch(() => toast(t('desktop_notes_stale')));
      });
    }
    const focusSummary = () => { const s = $('#desktopNotesSummary'); if (s && typeof s.focus === 'function') s.focus(); };
    box.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && box.open) { e.preventDefault(); box.open = false; focusSummary(); }
    });
  }

  return { renderDesktopNotes, revealDesktopNote, renderOtherMatches, rememberUnpinned, clearRecentDesktopNotes };
}));
