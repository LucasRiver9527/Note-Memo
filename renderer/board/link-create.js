/* One fixed-size handle for the current card, regardless of board zoom.
   The board owns link state, preview paths and existing-target selection. */
function bindLinkCreate({ available, linking, source, begin, cancel, pick, create, aim }) {
  const canvas = $('#canvas'), board = $('#board');
  const handle = document.createElement('button');
  handle.id = 'canvasLinkHandle';
  handle.type = 'button';
  handle.hidden = true;
  document.body.append(handle);
  let origin = null;
  let drag = null;
  let menu = null;
  // Keyboard zoom can move a card even without a scroll or a pointer event.
  const changes = new MutationObserver(hide);

  function hide() {
    if (drag || !origin) return;
    changes.disconnect();
    origin = null;
    handle.hidden = true;
  }

  function showFor(card) {
    if (!card || !available() || linking() || spaceDown || BoardNavigation.anchor || canvas.inert ||
        canvas.classList.contains('canvas-drawing') || board.classList.contains('shifting') ||
        document.body.classList.contains('note-dragging') ||
        document.querySelector('.color-pop,dialog[open],#selectionTools:not(.hidden)')) return hide();
    if (origin === card) return;
    hide();
    const box = card.getBoundingClientRect(), view = canvas.getBoundingClientRect();
    const y = box.top + box.height * .46;
    if (y < view.top + 13 || y > view.top + canvas.clientHeight - 13) return;
    for (const [x, sign] of [[box.right, 1], [box.left, -1]]) {
      if (x < view.left + 13 || x > view.left + canvas.clientWidth - 13) continue;
      const other = document.elementFromPoint(x + sign * 12, y);
      if (!other || (other !== canvas && !board.contains(other)) ||
          other.closest('.note,.link-hit,.note-link-label')) continue;
      origin = card;
      changes.observe(board, { attributes:true, attributeFilter:['style', 'class'] });
      changes.observe(canvas, { attributes:true, attributeFilter:['class', 'inert'] });
      handle.setAttribute('aria-label', t('canvas_link_handle'));
      handle.style.left = x + 'px';
      handle.style.top = y + 'px';
      handle.hidden = false;
      return;
    }
  }

  function follow(event) {
    if (drag || handle.contains(event.target)) return;
    if (event.buttons || event.target.closest('.note-tools,.resize-handle')) return hide();
    showFor(event.target.closest('#board .note'));
  }

  function clear() {
    if (drag) {
      const id = drag.pointer;
      drag = null;
      if (handle.hasPointerCapture(id)) handle.releasePointerCapture(id);
    }
    hide();
    if (menu) {
      const old = menu;
      menu = null;
      old.close();
      old.remove();
    }
  }

  function open(point) {
    const id = source(), card = boardEls.get(id);
    if (!available() || !card || menu || drag) return;
    const rect = card.getBoundingClientRect();
    const drop = point || { x:rect.right + 26, y:rect.top + rect.height / 2 };
    const dialog = document.createElement('dialog');
    menu = dialog;
    dialog.className = 'link-create-menu';
    dialog.setAttribute('aria-label', t('canvas_link_create'));
    const title = document.createElement('div');
    title.textContent = t('canvas_link_create');
    dialog.append(title);
    // A menu clamped to the viewport can appear right under the releasing
    // finger. Only a fresh press or a keyboard activation chooses a type.
    let pressed = null;
    const types = [
      ['note', 'doc', 'board_new_note'], ['todo', 'todo', 'board_new_todo'],
      ['calendar', 'calendar', 'gadget_calendar'], ['timer', 'clock', 'gadget_timer']
    ];
    for (const [kind, icon, label] of types) {
      const b = document.createElement('button');
      b.type = 'button';
      b.dataset.kind = kind;
      b.innerHTML = '<svg class="ui-icon" aria-hidden="true"><use href="#ui-' + icon + '"/></svg>';
      b.append(t(label));
      b.onpointerdown = () => { pressed = b; };
      b.onpointercancel = () => { pressed = null; };
      b.onclick = event => {
        if (event.detail && pressed !== b) return;
        const note = state.notes.find(n => n.id === id);
        if (dialog !== menu || !note || !available() || source() !== id || !boardEls.has(id)) return cancel();
        cancel();
        create(note, kind, drop);
      };
      dialog.append(b);
    }
    dialog.oncancel = event => { event.preventDefault(); cancel(); };
    dialog.onpointerdown = event => {
      if (event.target !== dialog) return;
      const box = dialog.getBoundingClientRect();
      if (event.clientX < box.left || event.clientX > box.right ||
          event.clientY < box.top || event.clientY > box.bottom) {
        event.preventDefault();
        cancel();
      }
    };
    dialog.onkeydown = event => {
      if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return;
      event.preventDefault();
      const buttons = Array.from(dialog.querySelectorAll('button'));
      const index = buttons.indexOf(document.activeElement);
      buttons[(index + (event.key === 'ArrowUp' ? -1 : 1) + buttons.length) % buttons.length].focus();
    };
    document.body.append(dialog);
    dialog.showModal();
    const width = dialog.offsetWidth;
    const x = drop.x + width + 20 < innerWidth ? drop.x + 12 : drop.x - width - 12;
    dialog.style.left = Math.max(8, Math.min(x, innerWidth - width - 8)) + 'px';
    dialog.style.top = Math.max(8, Math.min(drop.y - dialog.offsetHeight / 2, innerHeight - dialog.offsetHeight - 8)) + 'px';
    aim(drop, null);
  }

  function at(event) {
    const hit = document.elementFromPoint(event.clientX, event.clientY);
    if (!hit || !canvas.contains(hit)) return null;
    const rect = canvas.getBoundingClientRect();
    if (event.clientX >= rect.left + canvas.clientWidth || event.clientY >= rect.top + canvas.clientHeight) return null;
    return { point:{ x:event.clientX, y:event.clientY }, id:hit.closest('#board .note')?.dataset.id };
  }
  handle.onpointerdown = event => {
    if (!origin || drag || event.button !== 0 || !event.isPrimary || !available()) return;
    event.preventDefault();
    const id = origin.dataset.id;
    if (boardEls.get(id) !== origin || spaceDown || canvas.inert) return hide();
    drag = { pointer:event.pointerId, x:event.clientX, y:event.clientY, moved:false };
    handle.setPointerCapture(event.pointerId);
    begin(id);
  };
  const movedAway = event => Math.hypot(event.clientX - drag.x, event.clientY - drag.y) > 5;
  handle.onpointermove = event => {
    if (drag?.pointer !== event.pointerId) return;
    drag.moved ||= movedAway(event);
    const target = at(event);
    aim(target?.point || null, target?.id || null);
  };
  handle.onpointerup = event => {
    if (drag?.pointer !== event.pointerId) return;
    const moved = drag.moved || movedAway(event);
    // Hit-test while the prompt is still out of the way (bottom-centre drop).
    const target = moved && at(event);
    drag = null;
    hide();
    if (!moved) return; // Tap a second time on the background or another card.
    if (!target || target.id === source()) return cancel();
    if (target.id) pick(target.id);
    else open(target.point);
  };
  handle.onpointercancel = handle.onlostpointercapture = event => { if (event.pointerId === drag?.pointer) cancel(); };
  handle.onclick = event => {
    if (!event.detail && origin && !linking()) {
      begin(origin.dataset.id);
      open();
    }
  };
  $('#btnCanvasLinkCreate').onclick = () => open();
  document.addEventListener('pointerover', follow);
  document.addEventListener('focusin', follow);
  document.addEventListener('pointerdown', event => {
    if (!handle.contains(event.target)) hide();
  }, true);
  canvas.addEventListener('scroll', hide, { passive:true });
  window.addEventListener('resize', () => { if (menu || drag) cancel(); else hide(); });
  window.addEventListener('blur', () => { if (drag) cancel(); else hide(); });
  return { hide, clear, open };
}
