/* Temporary canvas navigation. Only the ordinary board owns saved zoom and
   scroll. Both modes use the mounted cards, never hidden notes or copies. */
window.BoardNavigation = (() => {
  const canvas = document.getElementById('canvas');
  const board = document.getElementById('board');
  const strip = document.getElementById('focusStrip');
  const panel = document.getElementById('boardOverview');
  const map = document.getElementById('overviewMap');
  const frame = document.getElementById('overviewFrame');
  let session = null;
  let overview = false, redraw = 0, drag = null;
  const scope = () => JSON.stringify([filter.group, filter.archive, filter.query]);
  const enabled = () => state.settings.viewMode === 'board' && !docPickerReturn &&
    !canvas.classList.contains('canvas-drawing') && !board.classList.contains('canvas-linking') &&
    !multiSelect && !canvas.inert;

  function exit() {
    if (!session) return;
    const old = session;
    session = null;
    strip.classList.add('hidden');
    canvas.classList.remove('is-focusing');
    board.style.removeProperty('translate');
    for (const card of board.querySelectorAll('.focus-muted')) {
      card.classList.remove('focus-muted');
      card.inert = false;
    }
    setBoardScaledSize();
    canvas.scrollTo(old.left, old.top);
    syncZoomToolbar();
    scheduleCanvasLinks();
    if (old.returnFocus && boardEls.has(old.id)) {
      const target = boardEls.get(old.id).querySelector('.t-more, .note-title, .gadget-start');
      target?.focus({preventScroll:true});
    }
  }

  function fitFocus() {
    const {id, linked} = session;
    const related = new Set([id]);
    for (const note of state.notes) {
      if (!boardEls.has(note.id)) continue;
      for (const {targetId} of note.links || []) {
        if (note.id === id && boardEls.has(targetId)) related.add(targetId);
        if (targetId === id) related.add(note.id);
      }
    }
    const group = linked && related.size > 1;
    session.shown = group ? related : new Set([id]);
    $('#focusLinked').classList.toggle('hidden', related.size === 1);
    $('#focusCount').textContent = related.size;
    $('#focusLinked').setAttribute('aria-pressed', String(group));
    $('#focusSingle').setAttribute('aria-pressed', String(!group));
    let x = Infinity, y = Infinity, right = 0, bottom = 0;
    for (const key of session.shown) {
      const card = boardEls.get(key);
      x = Math.min(x, card.offsetLeft);
      y = Math.min(y, card.offsetTop);
      right = Math.max(right, card.offsetLeft + card.offsetWidth);
      bottom = Math.max(bottom, card.offsetTop + card.offsetHeight);
    }
    for (const [key, card] of boardEls) {
      const muted = !session.shown.has(key);
      card.classList.toggle('focus-muted', muted);
      card.inert = muted;
    }
    const w = canvas.clientWidth, h = canvas.clientHeight - 60;
    const fit = Math.min((w - 72) / (right - x), (h - 56) / (bottom - y));
    session.zoom = session.manual || clampZoom(Math.floor(Math.min(fit, group ? 1.25 : 1.55) * 100) / 100);
    setBoardScaledSize();
    session.x = Math.round((w - (x + right) * session.zoom) / 2);
    session.y = Math.round((h - (y + bottom) * session.zoom) / 2);
    session.limitX = (w + (right - x) * session.zoom) / 2 - 60;
    session.limitY = (h + (bottom - y) * session.zoom) / 2 - 60;
    pan(0, 0);
    syncZoomToolbar();
    scheduleCanvasLinks();
  }

  function focus(id, linked = false) {
    if (!enabled() || !boardEls.has(id)) return;
    WorkspaceMotion.interrupt();
    closeMap();
    if (!session) {
      workspaceMemory?.flush();
      session = {scope:scope(), left:canvas.scrollLeft, top:canvas.scrollTop};
      canvas.scrollTo(0, 0);
      canvas.classList.add('is-focusing');
      strip.classList.remove('hidden');
    }
    Object.assign(session, {id, linked, manual:null, panX:0, panY:0});
    fitFocus();
    $(session.linked ? '#focusLinked' : '#focusSingle').focus({preventScroll:true});
  }

  function setZoom(value) {
    session.manual = clampZoom(value);
    fitFocus();
  }

  // The focused canvas is clipped. Move only its temporary transform,
  // keeping an edge of the group reachable even on very large boards.
  function pan(dx, dy) {
    session.panX = Math.max(-session.limitX, Math.min(session.limitX, session.panX + dx));
    session.panY = Math.max(-session.limitY, Math.min(session.limitY, session.panY + dy));
    board.style.translate = (session.x + session.panX) + 'px ' + (session.y + session.panY) + 'px';
  }

  // The thumbnail contains only card silhouettes. Its viewport updates on
  // scroll without redrawing the cards or looking at the text of a note.
  function moveFrame() {
    if (!overview) return;
    const sx = map.clientWidth / canvas.scrollWidth;
    const sy = map.clientHeight / canvas.scrollHeight;
    Object.assign(frame.style, {
      width: canvas.clientWidth * sx + 'px', height: canvas.clientHeight * sy + 'px',
      transform: 'translate(' + canvas.scrollLeft * sx + 'px,' + canvas.scrollTop * sy + 'px)'
    });
  }

  function drawMap() {
    redraw = 0;
    if (!overview) return;
    const drawing = map.querySelector('canvas');
    const w = map.clientWidth, h = map.clientHeight, ratio = window.devicePixelRatio;
    drawing.width = Math.round(w * ratio);
    drawing.height = Math.round(h * ratio);
    const ctx = drawing.getContext('2d');
    ctx.scale(ratio, ratio);
    const sx = w * boardZoom() / canvas.scrollWidth;
    const sy = h * boardZoom() / canvas.scrollHeight;
    ctx.strokeStyle = getComputedStyle(panel).getPropertyValue('--border');
    for (const card of boardEls.values()) {
      ctx.fillStyle = card.style.backgroundColor;
      ctx.beginPath();
      ctx.roundRect(card.offsetLeft * sx, card.offsetTop * sy,
        Math.max(3,card.offsetWidth * sx), Math.max(3,card.offsetHeight * sy), 3);
      ctx.fill();
      ctx.stroke();
    }
    moveFrame();
  }
  function schedule() {
    if (overview && !redraw) redraw = requestAnimationFrame(drawMap);
  }
  function closeMap() {
    if (!overview) return;
    overview = false;
    drag = null;
    panel.classList.add('hidden');
    $('#btnOverview').setAttribute('aria-expanded','false');
  }
  function renderBookmarks() {
    const group = filter.group;
    const host = $('#boardMarks');
    host.hidden = !!(filter.archive || filter.query.trim() || linkOrigin || !workspaceMemory);
    if (host.hidden) return;
    const list = $('#markList');
    const marks = workspaceMemory.bookmarks(group);
    list.replaceChildren();
    if (!marks.length) list.textContent = t('mark_hint');
    const add = $('#markAdd');
    async function edit(mark, remove = false) {
      const view = {x:canvas.scrollLeft, y:canvas.scrollTop, zoom:boardZoom()};
      let name = null;
      if (remove) {
        if (!await confirmModal(t('mark_delete'),t('mark_confirm').replace('{name}',mark.name))) return;
      } else {
        name = await promptModal(t(mark ? 'mark_rename':'mark_save'),t('mark_name'),mark?.name || '');
        if (!name?.trim()) return;
      }
      if (!overview || group !== filter.group || host.hidden) return;
      if (!workspaceMemory.setBookmark(group,mark?.id || uid(),name,mark ? null : view)) {
        toast(t('mark_error'));
        return;
      }
      renderBookmarks();
      add.focus({preventScroll:true});
    }
    add.onclick = () => edit(null);
    for (const mark of marks) {
      const row = document.createElement('div');
      const jump = document.createElement('button');
      jump.type = 'button';
      jump.innerHTML = '<span></span><small></small>';
      jump.firstChild.textContent = mark.name;
      jump.lastChild.textContent = Math.round(mark.zoom*100)+'%';
      jump.title = mark.name;
      jump.onclick = () => {
        closeMap();
        applyBoardZoomRatio(mark.zoom);
        canvas.scrollTo(mark.x,mark.y);
        workspaceMemory.flush();
        $('#ctExpand').focus({preventScroll:true});
      };
      row.append(jump);
      for (const [key,icon] of [['mark_rename','pen'],['mark_delete','trash']]) {
        const action = document.createElement('button');
        action.type = 'button';
        action.title = t(key);
        action.setAttribute('aria-label',action.title+' · '+mark.name);
        action.innerHTML = '<svg class="ui-icon" aria-hidden="true"><use href="#ui-'+icon+'"/></svg>';
        action.onclick = () => edit(mark,key === 'mark_delete');
        row.append(action);
      }
      list.append(row);
    }
  }

  function toggleMap() {
    WorkspaceMotion.stopTravel();
    if (overview) return closeMap();
    if (!enabled() || !boardEls.size) return;
    exit();
    overview = true;
    panel.classList.remove('hidden');
    $('#btnOverview').setAttribute('aria-expanded','true');
    $('#canvasToolbar').classList.remove('expanded');
    syncZoomToolbar();
    renderBookmarks();
    drawMap();
    map.focus({preventScroll:true});
  }
  function navigate(event) {
    if (!drag || drag.pointer !== event.pointerId) return;
    const box = map.getBoundingClientRect();
    canvas.scrollTo((event.clientX - box.left - drag.dx) / box.width * canvas.scrollWidth,
      (event.clientY - box.top - drag.dy) / box.height * canvas.scrollHeight);
    moveFrame();
  }

  function beforeRender(mode) {
    if (mode !== 'board' || !enabled()) {
      reset();
    } else if (session && scope() !== session.scope) exit();
  }
  function reset() {
    exit();
    closeMap();
  }
  function refresh() {
    if (session) {
      if (!boardEls.has(session.id)) exit();
      else fitFocus();
    }
    if (!boardEls.size) closeMap();
    if (overview) renderBookmarks();
    schedule();
  }
  function leaveFocus() {
    if (!session) return;
    session.returnFocus = strip.contains(document.activeElement);
    exit();
  }
  function dismissMap() {
    const restore = panel.contains(document.activeElement);
    closeMap();
    if (restore) $('#ctExpand').focus({preventScroll:true});
  }

  function bind() {
    $('#focusSingle').onclick = () => focus(session.id);
    $('#focusLinked').onclick = () => focus(session.id, true);
    $('#focusExit').onclick = leaveFocus;
    $('#btnOverview').onclick = toggleMap;
    $('#overviewClose').onclick = dismissMap;
    $('#overviewFit').onclick = fitVisibleNotes;
    map.onpointerdown = event => {
      if (event.button !== 0 || !event.isPrimary) return;
      const box = frame.getBoundingClientRect();
      const inside = event.target === frame;
      drag = { pointer:event.pointerId, dx:inside ? event.clientX-box.left : box.width/2,
        dy:inside ? event.clientY-box.top : box.height/2 };
      map.setPointerCapture(event.pointerId);
      navigate(event);
    };
    map.onpointermove = navigate;
    map.onlostpointercapture = () => { drag = null; };
    map.onkeydown = event => {
      const step = {ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,-1],ArrowDown:[0,1]}[event.key];
      if (!step) return;
      event.preventDefault();
      event.stopPropagation();
      canvas.scrollBy(step[0] * canvas.clientWidth / 3, step[1] * canvas.clientHeight / 3);
    };
    canvas.addEventListener('scroll', moveFrame, {passive:true});
    new ResizeObserver(() => {
      if (session) fitFocus();
      schedule();
    }).observe(canvas);
    new ResizeObserver(schedule).observe(board);
    window.addEventListener('keydown', event => {
      if ((!overview && !session) || event.key !== 'Escape' || event.defaultPrevented || event.isComposing ||
          document.querySelector('.ctx-menu,.color-pop,:popover-open,[data-modal-overlay],dialog[open],#canvasToolbar.expanded')) return;
      event.preventDefault();
      if (session) leaveFocus();
      else dismissMap();
    });
    canvas.addEventListener('pointerdown', event => {
      if (!session || event.target.closest('.note') || event.button === 1 || spaceDown) return;
      event.stopImmediatePropagation();
      if (event.button === 0) exit();
    }, true);
  }

  return {bind, focus, exit, reset, toggleMap, refresh, beforeRender, schedule, setZoom, pan,
    get available() { return enabled() && boardEls.size > 0; },
    get zoom() { return session?.zoom; },
    get anchor() { return session?.id; },
    includesLink: (a,b) => session?.shown.has(a) && session.shown.has(b)};
})();
