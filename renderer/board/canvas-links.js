
/* Canvas link selection and its transient overlay. Coordinates are local to #board. */
(() => {
  const svgNS = 'http://www.w3.org/2000/svg';
  let active = false;
  let sourceId = null;
  let hoverId = null;
  let cursor = null;
  let frame = 0;
  let actions;
  let creation;
  let leaveTimer;
  const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)');
  let pendingChanges = [];

  // Consume once, on the next SVG redraw. Hover, zoom, filtering and boot
  // must not make existing links look like new connections.
  function cueLink(from, to, action) {
    if (!reduceMotion.matches && pendingChanges.length < 12) pendingChanges.push({from, to, action});
  }

  function retractLinks(board, previous, changes) {
    if (!previous || !changes.some(c => c.action === 'remove')) return;
    const retiring = document.createElementNS(svgNS, 'svg');
    retiring.classList.add('retiring-links');
    retiring.setAttribute('aria-hidden', 'true');
    for (const group of previous.querySelectorAll('g[data-from]')) {
      const {from, to} = group.dataset;
      if (!changes.some(c => c.action === 'remove' && c.from === from && c.to === to)) continue;
      if (!boardEls.has(from) || !boardEls.has(to) ||
          state.notes.find(n=>n.id===from)?.links?.some(link=>link.targetId===to)) continue;
      // Reuse only the visible stroke. The old label and hit target vanish immediately.
      const path = group.querySelector('.note-link-line');
      path.setAttribute('pathLength', '1');
      retiring.append(path);
    }
    if (!retiring.childElementCount) return;
    board.prepend(retiring);
    const animations = retiring.getAnimations({subtree:true});
    Promise.allSettled(animations.map(a=>a.finished)).then(()=>retiring.remove());
  }

  const boardIsAvailable = () =>
    state.settings.viewMode === 'board' && !docPickerReturn &&
    $('#settingsPanel').classList.contains('hidden');

  function canLinkCanvasNotes() {
    return boardIsAvailable() && !multiSelect && !filter.archive && !dataReadonly && boardEls.size > 0;
  }

  function stopLinking() {
    creation?.clear();
    active = false;
    sourceId = null;
    cursor = null;
    syncCanvasLinks();
  }

  function syncCanvasLinks() {
    actions?.sync();
    creation?.hide();
    if (active && (!canLinkCanvasNotes() || (sourceId && !boardEls.has(sourceId)))) {
      stopLinking();
      return;
    }
    const button = $('#btnCanvasLink');
    button.setAttribute('aria-pressed', String(active));
    button.disabled = !canLinkCanvasNotes();
    button.title = t(button.disabled ? 'canvas_link_unavailable' : 'canvas_link');
    $('#canvasLinkPrompt').classList.toggle('hidden', !active);
    $('#btnCanvasLinkCreate').classList.toggle('hidden', !active || !sourceId);
    $('#board').classList.toggle('canvas-linking', active);
    for (const [id, el] of boardEls) {
      el.classList.toggle('link-source', active && id === sourceId);
      if (active) el.tabIndex = 0;
      else if (el.tabIndex === 0) el.removeAttribute('tabindex');
    }
    const scope = linkOrigin?.around ? state.notes.filter(noteInWorkspaceScope) : state.notes;
    linkNavigator?.sync(scope, boardEls, active || multiSelect || dataReadonly);
    if (active) $('#canvasLinkStatus').textContent = t(sourceId ? 'canvas_link_target' : 'canvas_link_start');
    scheduleCanvasLinks();
  }

  function startCanvasLink(startId = null) {
    if (!canLinkCanvasNotes() || (startId && !boardEls.has(startId))) return;
    BoardNavigation.reset();
    clearTimeout(leaveTimer);
    leaveTimer = null;
    stopCanvasInk();
    active = true;
    sourceId = startId;
    cursor = null;
    syncCanvasLinks();
    const start = startId ? boardEls.get(startId) : boardEls.values().next().value;
    start.focus({ preventScroll: true });
  }

  function pickNote(id) {
    if (!boardEls.has(id) || !canLinkCanvasNotes()) return;
    if (!sourceId) {
      sourceId = id;
      syncCanvasLinks();
      return;
    }
    if (id === sourceId) return;
    const source = state.notes.find(note => note.id === sourceId);
    if (!source) return stopLinking();
    if (source.links?.some(link => link.targetId === id)) {
      toast(t('canvas_link_duplicate'));
      return;
    }
    pushUndo();
    (source.links ||= []).push({ targetId: id, label: '' });
    cueLink(source.id, id, 'add');
    hoverId = id;
    stopLinking();
    save();
    toast(t('canvas_link_added'));
  }

  function edge(rect, toward) {
    const dx = toward.x - rect.x, dy = toward.y - rect.y;
    const factor = Math.max(Math.abs(dx) / (rect.width / 2), Math.abs(dy) / (rect.height / 2));
    if (!factor) return { x: rect.x, y: rect.y, dx: 1, dy: 0 };
    const horizontal = Math.abs(dx) / rect.width >= Math.abs(dy) / rect.height;
    return { x: rect.x + dx / factor, y: rect.y + dy / factor,
      dx: horizontal ? Math.sign(dx) : 0, dy: horizontal ? 0 : Math.sign(dy) };
  }

  function adjacent(from, to, id) {
    if (multiSelect && selectedNotes.size) return selectedNotes.has(from) || selectedNotes.has(to);
    return from === id || to === id;
  }

  function emphasize(layer, id) {
    if (!layer) return;
    id = BoardNavigation.anchor || id;
    const links = layer.querySelectorAll('g[data-from]');
    let found = false;
    for (const link of links) {
      const match = adjacent(link.dataset.from, link.dataset.to, id);
      link.classList.toggle('related', match);
      found ||= match;
    }
    layer.classList.toggle('highlighting', found);
  }

  const measure = document.createElement('canvas').getContext('2d');
  const segments = new Intl.Segmenter();
  function placeCaption(route, label, center, side, direction, gap, diagonal) {
    const chars = [];
    for (const { segment } of segments.segment(label)) {
      if (chars.length === 25) break;
      chars.push(segment);
    }
    const fit = (value, stacked = false) => {
      const w = stacked ? 16 : Math.ceil(measure.measureText(value).width) + 10;
      const h = stacked ? Array.from(value).length * 16 + 4 : 22;
      if (gap && w + 2 > gap) return null;
      const x = center.x + side * (w / 2 + 3);
      const y = center.y + direction * (stacked ? h / 2 + 13 : 16);
      const dy = direction || 1;
      // Leave the crossing visible where diagonal links meet between two rows.
      if (diagonal) {
        const cx = x + diagonal * (w / 2 + 12);
        if (route.reserveLabel(cx, y, w, h)) return { x: cx, y, w, h, value, stacked };
      }
      for (const [cx, cy] of [[x, y], [x, y + dy * 26], [x, y - dy * 32],
        [center.x - w / 2 - 12, y], [center.x + w / 2 + 12, y], [x, y - dy * 58]]) {
        if (route.reserveLabel(cx, cy, w, h)) return { x: cx, y: cy, w, h, value, stacked };
      }
      return null;
    };
    const full = chars.length <= 24 && fit(label);
    if (full) return full;
    // Compact arrange leaves an 18px gutter. Keep short East Asian labels legible.
    if (gap >= 18 && (gap < 50 || chars.length <= 4)) {
      const cjk = /^[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]+$/u.test(chars.join(''));
      if (cjk || gap < 26) {
        const value = chars.length <= 4 ? label : chars.slice(0, 3).join('') + '…';
        const vertical = fit(cjk ? value : '…', true);
        if (vertical) return vertical;
      }
    }
    // Try a few shorter captions. Never modify the stored label or its editor.
    for (let count = Math.min(24, chars.length - 1); count >= 0; count -= count > 6 ? 3 : 1) {
      const short = fit(chars.slice(0, count).join('') + '…');
      if (short) return short;
    }
    return null;
  }
  function drawLinks() {
    const board = $('#board');
    const previous = board.querySelector('#canvasLinks');
    previous?.remove();
    board.querySelector('.retiring-links')?.remove();
    const changes = pendingChanges;
    pendingChanges = [];
    if (!boardIsAvailable()) return;
    if (changes.length && !reduceMotion.matches) retractLinks(board, previous, changes);
    // Follow moving cards on small boards. Defer heavier routing to the
    // final geometry instead of rebuilding dense SVG graphs on every frame.
    const moving = board.classList.contains('shifting');
    if (moving && (boardEls.size > 32 || state.notes.length > 100 ||
        state.notes.reduce((count, n) => count + (n.links?.length || 0), 0) > 24)) return;
    const focusedId = document.activeElement?.closest('#board .note')?.dataset.id;
    const currentId = BoardNavigation.anchor || actions?.source() || hoverId || focusedId ||
      (linkOrigin?.around ? linkOrigin.matchId : null);
    const always = state.settings.showCanvasLinks !== false;
    if (!active && !always && !currentId && !(multiSelect && selectedNotes.size)) return;
    const layer = document.createElementNS(svgNS, 'svg');
    layer.id = 'canvasLinks';
    if (!active && canLinkCanvasNotes()) layer.classList.add('interactive');
    layer.setAttribute('aria-hidden', 'true');
    const origin = board.getBoundingClientRect();
    const zoom = boardZoom();
    const local = (x, y) => ({ x: (x - origin.left) / zoom, y: (y - origin.top) / zoom });
    const bounds = new Map();
    const rect = id => {
      if (bounds.has(id)) return bounds.get(id);
      const el = boardEls.get(id);
      if (!el?.isConnected) return null;
      const b = el.getBoundingClientRect();
      const value = { ...local(b.left + b.width / 2, b.top + b.height / 2), width: b.width / zoom, height: b.height / zoom };
      bounds.set(id, value);
      return value;
    };
    let route;
    const ports = new Map();
    function spread(id, p, card) {
      const key = id + ':' + p.dx + ':' + p.dy;
      const index = ports.get(key) || 0;
      ports.set(key, index + 1);
      const shift = Math.ceil(index / 2) * (index % 2 ? 12 : -12);
      const axis = p.dx ? 'y' : 'x';
      const reach = Math.max(0, (p.dx ? card.height : card.width) / 2 - 12);
      p[axis] = Math.max(card[axis] - reach, Math.min(card[axis] + reach, p[axis] + shift));
      return shift;
    }
    function append(from, to, point, label, reciprocal = false) {
      const a = rect(from);
      const b = to ? rect(to) : null;
      if (!a || (!b && !point)) return;
      const start = edge(a, b || point);
      const end = b ? edge(b, a) : { ...point, dx: 0, dy: 0 };
      let shift = 0;
      if (b && !point) {
        shift = spread(from, start, a);
        spread(to, end, b);
      }
      const dx = end.x - start.x, dy = end.y - start.y;
      const length = Math.hypot(dx, dy);
      if (length < 1) return;
      const bend = Math.min(70, length * 0.42);
      const path = document.createElementNS(svgNS, 'path');
      // Reversing the direction also reverses the normal, so each line bends to its own side.
      // A shallow bow separates short horizontal relations from the caption above.
      const bow = b && start.dx && end.dx && Math.abs(dy) < length * .35;
      const separation = reciprocal ? Math.min(20 / zoom, length * 0.24)
        : bow ? Math.sign(dx) * Math.min(14 / zoom, length * .16) : 0;
      const offsetX = -dy / length * separation, offsetY = dx / length * separation;
      const c1 = { x: start.x + start.dx * bend + offsetX, y: start.y + start.dy * bend + offsetY };
      const c2 = { x: end.x + end.dx * bend + offsetX, y: end.y + end.dy * bend + offsetY };
      if (b && !point && !route) {
        for (const id of boardEls.keys()) rect(id);
        route = createLinkRouter(bounds.values(), origin.width / zoom, origin.height / zoom);
      }
      const bypass = b && !point ? route(a, b, start, c1, c2, end, reciprocal, shift) : null;
      const group = document.createElementNS(svgNS, 'g');
      if (!point) {
        group.dataset.from = from;
        group.dataset.to = to;
        if (actions?.marked(from, to)) group.classList.add('link-selected');
      }
      layer.append(group);
      path.setAttribute('d', bypass?.d || ['M', start.x, start.y, 'C', c1.x, c1.y, c2.x, c2.y, end.x, end.y].join(' '));
      path.classList.add(point ? 'link-preview' : 'note-link-line');
      group.append(path);
      if (!point && layer.classList.contains('interactive')) {
        const hit = path.cloneNode(false);
        hit.setAttribute('class', 'link-hit');
        group.append(hit);
      }
      if (!point && changes.some(c => c.action === 'add' && c.from === from && c.to === to)) {
        path.setAttribute('pathLength', '1');
        group.classList.add('link-arriving');
      }
      if (b && length * zoom >= 9) {
        const tip = bypass?.end || end;
        const tangentX = bypass?.tangent.x ?? (end.x - c2.x);
        const tangentY = bypass?.tangent.y ?? (end.y - c2.y);
        const tangent = Math.hypot(tangentX, tangentY);
        const ux = tangentX / (tangent || 1), uy = tangentY / (tangent || 1);
        const size = Math.min(10 / zoom, length * 0.32);
        const midX = tip.x - ux * size, midY = tip.y - uy * size;
        const wing = size * 0.53;
        const arrow = document.createElementNS(svgNS, 'path');
        arrow.classList.add('note-link-arrow');
        arrow.setAttribute('d', ['M', midX - uy * wing, midY + ux * wing,
          'L', tip.x, tip.y, 'L', midX + uy * wing, midY - ux * wing].join(' '));
        group.append(arrow);
      }
      if (label && !moving) {
        const center = bypass?.label || {
          x: (start.x + 3 * c1.x + 3 * c2.x + end.x) / 8,
          y: (start.y + 3 * c1.y + 3 * c2.y + end.y) / 8
        };
        const side = !bypass && reciprocal && Math.abs(dy) > Math.abs(dx) ? Math.sign(offsetX) : 0;
        const direction = bypass || side ? 0 : reciprocal && dx > 0 ? 1 : -1;
        const gap = !bypass && start.dx && end.dx && Math.max(0, Math.abs(b.x - a.x) - (a.width + b.width) / 2);
        const diagonal = !bypass && !reciprocal && start.dy && end.dy && Math.abs(dx) > 48
          ? -Math.sign(dx * dy) : 0;
        const caption = placeCaption(route, label, center, side, direction, gap, diagonal);
        if (caption?.value !== label) {
          const title = document.createElementNS(svgNS, 'title');
          title.textContent = label;
          group.prepend(title);
        }
        if (!caption) return;
        const { x, y, w: pillW, h: pillH, value, stacked } = caption;
        const text = document.createElementNS(svgNS, 'text');
        text.classList.add('note-link-label');
        text.textContent = value;
        if (stacked) {
          text.style.writingMode = 'vertical-rl';
          text.style.dominantBaseline = 'central';
          text.style.fontSize = '12px';
        }
        const pill = document.createElementNS(svgNS, 'rect');
        pill.setAttribute('x', String(x - pillW / 2));
        pill.setAttribute('y', String(y - pillH / 2));
        pill.setAttribute('width', String(pillW));
        pill.setAttribute('height', String(pillH));
        pill.setAttribute('rx', '8');
        text.setAttribute('x', String(x));
        text.setAttribute('y', String(stacked ? y : y + 5));
        group.append(pill, text);
      }
    }
    if (active && sourceId && cursor) append(sourceId, hoverId !== sourceId ? hoverId : null, local(cursor.x, cursor.y));
    if (!active || always) {
      measure.font = '14px ' + getComputedStyle(board).fontFamily;
      const visible = new Map(state.notes.filter(note => boardEls.has(note.id)).map(note => [note.id, note]));
      for (const note of visible.values()) {
        for (const link of note.links || []) {
          if (BoardNavigation.anchor && !BoardNavigation.includesLink(note.id, link.targetId)) continue;
          if (!always && !adjacent(note.id, link.targetId, currentId)) continue;
          const target = visible.get(link.targetId);
          if (!target) continue;
          const reciprocal = target.links?.some(reverse => reverse.targetId === note.id);
          append(note.id, target.id, null, link.label, reciprocal);
        }
      }
    }
    if (layer.childElementCount) {
      if (!active) emphasize(layer, currentId);
      board.prepend(layer);
      if (moving) scheduleCanvasLinks();
    }
  }

  function scheduleCanvasLinks() {
    if (frame) return;
    frame = requestAnimationFrame(() => { frame = 0; drawLinks(); });
  }

  function bindCanvasLinks() {
    const board = $('#board');
    const canvas = $('#canvas');
    actions = bindLinkActions(board, canvas, () => !active && canLinkCanvasNotes(), scheduleCanvasLinks, cueLink);
    creation = bindLinkCreate({
      create(note, kind, point) {
        const linked = createLinkedNote(note, kind, point);
        cueLink(note.id, linked.id, 'add');
      },
      available: canLinkCanvasNotes, linking: () => active, source: () => sourceId,
      begin: startCanvasLink, cancel: stopLinking, pick: pickNote,
      aim(point, id) {
        cursor = point;
        hoverId = id;
        scheduleCanvasLinks();
      }
    });
    $('#btnCanvasLinkExit').onclick = stopLinking;
    $('#btnCanvasLink').onclick = () => { if (active) stopLinking(); else startCanvasLink(); };
    const noteId = event => event.target.closest?.('#board .note')?.dataset.id || null;
    canvas.addEventListener('pointerdown', event => {
      if (!active || event.button !== 0 || spaceDown) return;
      event.preventDefault();
      event.stopImmediatePropagation();
    }, true);
    canvas.addEventListener('click', event => {
      if (!active || event.button !== 0 || spaceDown) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      if (noteId(event)) pickNote(noteId(event));
      else if (sourceId && (event.target === board || event.target === canvas)) {
        creation.open({ x:event.clientX, y:event.clientY });
      }
    }, true);
    canvas.addEventListener('dblclick', event => {
      if (active) event.stopImmediatePropagation();
    }, true);
    board.addEventListener('pointermove', event => {
      const id = noteId(event);
      // Allow crossing the empty gap between a card and its line in hover-only mode.
      if (!active && state.settings.showCanvasLinks === false && hoverId) {
        if (id || event.target.closest?.('#canvasLinks g')) {
          clearTimeout(leaveTimer);
          leaveTimer = null;
          if (!id) return;
        } else {
          leaveTimer ||= setTimeout(() => {
            leaveTimer = null;
            hoverId = null;
            scheduleCanvasLinks();
          }, 350);
          return;
        }
      }
      if (!active && (id === hoverId || document.body.classList.contains('note-dragging'))) return;
      hoverId = id;
      cursor = { x: event.clientX, y: event.clientY };
      if (active || state.settings.showCanvasLinks === false) scheduleCanvasLinks();
      else emphasize($('#canvasLinks'), hoverId || document.activeElement?.closest('#board .note')?.dataset.id);
    });
    board.addEventListener('pointerleave', () => {
      clearTimeout(leaveTimer);
      leaveTimer = null;
      hoverId = null;
      cursor = null;
      if (active || state.settings.showCanvasLinks === false) scheduleCanvasLinks();
      else emphasize($('#canvasLinks'), hoverId || document.activeElement?.closest('#board .note')?.dataset.id);
    });
    // Existing paths move with the board. Only the pointer preview uses viewport coordinates.
    canvas.addEventListener('scroll', () => {
      if (active && sourceId && cursor) scheduleCanvasLinks();
    }, { passive: true });
    canvas.addEventListener('contextmenu', event => {
      if (!active) return;
      event.preventDefault();
      event.stopImmediatePropagation();
    }, true);
    for (const name of ['focusin', 'focusout']) {
      board.addEventListener(name, event => {
        if (event.target !== board) scheduleCanvasLinks();
      });
    }
    document.addEventListener('keydown', event => {
      if (!active || !boardIsAvailable() || event.isComposing) return;
      const id = noteId(event);
      if (event.key === 'Escape' || (event.target.matches?.('#board .note') && (event.key === 'Enter' || event.key === ' '))) {
        event.preventDefault();
        event.stopImmediatePropagation();
        if (event.key === 'Escape') stopLinking();
        else if (sourceId === id && !event.repeat) creation.open();
        else pickNote(id);
      }
    }, true);
  }

  function canvasRelationsFor(id) {
    const notes = new Map(state.notes.map(note => [note.id, note]));
    const result = [];
    for (const source of notes.values()) {
      for (const link of source.links || []) {
        if (source.id !== id && link.targetId !== id) continue;
        const target = notes.get(link.targetId);
        if (linkOrigin?.around && (!boardEls.has(source.id) || !boardEls.has(link.targetId))) continue;
        if (target) result.push({ source, target, link });
      }
    }
    return result;
  }

  function openCanvasRelations(id, trigger) {
    const relations = canvasRelationsFor(id);
    if (!relations.length || dataReadonly || $('#noteRelations')) return;
    const dialog = document.createElement('dialog');
    dialog.id = 'noteRelations';
    dialog.setAttribute('data-modal-overlay', '');
    dialog.setAttribute('aria-labelledby', 'noteRelationsTitle');
    dialog.innerHTML = '<form><h2 id="noteRelationsTitle"></h2><div class="relation-list"></div>' +
      '<footer><button type="button" class="sp-btn ghost"></button><button type="submit" class="sp-btn primary"></button></footer></form>';
    $('#noteRelationsTitle', dialog).textContent = t('canvas_link_manage');
    const cancel = $('footer button[type="button"]', dialog);
    cancel.textContent = t('cancel');
    cancel.onclick = () => dialog.close();
    $('footer button[type="submit"]', dialog).textContent = t('canvas_link_save');
    const displayName = note => note.title?.trim() || t('untitled');
    const drafts = relations.map(({ source, target, link }) => {
      const row = document.createElement('div');
      row.className = 'relation-row';
      const label = document.createElement('label');
      const pair = document.createElement('span');
      pair.className = 'relation-pair';
      pair.textContent = displayName(source) + ' → ' + displayName(target);
      const input = document.createElement('input');
      input.maxLength = 80;
      input.value = link.label;
      input.placeholder = t('canvas_link_label');
      input.setAttribute('aria-label', t('canvas_link_label') + ' · ' + pair.textContent);
      label.append(pair, input);
      const remove = document.createElement('button');
      remove.type = 'button';
      remove.className = 'sp-btn danger';
      remove.textContent = t('canvas_link_remove');
      remove.setAttribute('aria-pressed', 'false');
      const draft = { sourceId: source.id, targetId: target.id, input, removed: false };
      remove.onclick = () => {
        draft.removed = !draft.removed;
        input.disabled = draft.removed;
        remove.setAttribute('aria-pressed', String(draft.removed));
        remove.textContent = t(draft.removed ? 'undo' : 'canvas_link_remove');
      };
      row.append(label, remove);
      $('.relation-list', dialog).append(row);
      return draft;
    });
    $('form', dialog).onsubmit = event => {
      event.preventDefault();
      if (dataReadonly) return dialog.close();
      const fresh = canvasRelationsFor(id);
      const changes = [];
      for (const draft of drafts) {
        const relation = fresh.find(item => item.source.id === draft.sourceId && item.target.id === draft.targetId);
        const label = draft.input.value.trim();
        if (relation && (draft.removed || label !== relation.link.label)) changes.push({ ...relation, label, removed: draft.removed });
      }
      if (changes.length) {
        pushUndo();
        for (const { source, link, label, removed } of changes) {
          if (removed) {
            cueLink(source.id, link.targetId, 'remove');
            source.links = source.links.filter(item => item !== link);
            if (!source.links.length) delete source.links;
          } else link.label = label;
        }
        save();
        syncCanvasLinks();
      }
      dialog.close();
    };
    dialog.addEventListener('close', () => {
      dialog.remove();
      if (trigger instanceof HTMLElement && trigger.isConnected) {
        const focusTarget = trigger.matches('button, input, [contenteditable]') ? trigger :
          trigger.closest('.note, .memo-row')?.querySelector('.t-more');
        focusTarget?.focus();
      }
      scheduleCanvasLinks();
    });
    document.body.append(dialog);
    dialog.showModal();
    drafts[0].input.focus();
  }

  Object.assign(window, { bindCanvasLinks, canLinkCanvasNotes, startCanvasLink, stopCanvasLink: stopLinking, syncCanvasLinks, scheduleCanvasLinks, canvasRelationsFor, openCanvasRelations });
})();

