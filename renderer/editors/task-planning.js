/* One pointer session per mounted agenda. Only the caller commits a date.
   A drag targets a period, never an insertion index or a reminder timestamp. */
function bindTaskPlanning(list, entries, commit, preview) {
  const canvas = $('#canvas');
  const rows = $$('.todo-line', list);
  const scope = new AbortController();
  const { signal } = scope;
  const keys = { today:'today', tomorrow:'agenda_tomorrow', undated:'agenda_undated', pick:'plan_choose' };
  const day = (key, now) => key === 'undated' ? '' : key === 'today' || key === 'tomorrow'
    ? TaskAgenda.dayKey(now, key === 'tomorrow' ? 1 : 0) : key;
  const label = key => keys[key] ? t(keys[key]) : key;
  let session, dialog, frame;

  function closePicker() {
    if (!dialog) return;
    dialog.close();
    dialog.remove();
    dialog = null;
  }

  function pick(row, entry, custom) {
    closePicker();
    const trigger = $('.tl-plan', row);
    const box = trigger.getBoundingClientRect();
    const picker = document.createElement('dialog');
    picker.className = 'plan-picker';
    picker.setAttribute('aria-label', t('plan_move'));
    picker.innerHTML = '<strong></strong><div class="plan-days"></div>' +
      '<form><input type="date" required><button type="submit"></button></form><p></p>';
    $('strong', picker).textContent = t('plan_move');
    $('p', picker).textContent = t('plan_hint');
    const input = $('input', picker);
    input.value = TaskAgenda.plan(entry.item);
    input.setAttribute('aria-label', t('agenda_plan'));
    $('form button', picker).textContent = t('plan_apply');
    function finish(value) {
      closePicker();
      trigger.focus({preventScroll:true});
      if (value !== undefined && row.isConnected) commit(entry.note, entry.item, value);
    }
    for (const key of ['today','tomorrow','undated']) {
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = label(key);
      const planned = TaskAgenda.plan(entry.item);
      b.setAttribute('aria-pressed', String(day(key,Date.now()) === planned));
      b.onclick = () => finish(day(key, Date.now()));
      $('.plan-days', picker).append(b);
    }
    $('form',picker).onsubmit = e => { e.preventDefault(); if (input.validity.valid) finish(input.value); };
    picker.oncancel = e => { e.preventDefault(); finish(); };
    picker.onpointerdown = e => {
      if (e.target !== picker) return;
      const r = picker.getBoundingClientRect();
      if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) {
        e.preventDefault();
        finish();
      }
    };
    dialog = picker;
    document.body.append(picker);
    picker.showModal();
    const {offsetWidth:w, offsetHeight:h} = picker;
    picker.style.left = Math.max(8, Math.min(innerWidth-w-8, box.right-w))+'px';
    const ceiling = canvas.getBoundingClientRect().top+5;
    const y = box.bottom+6+h < innerHeight-8 ? box.bottom+6 : box.top-h-6;
    picker.style.top = Math.max(8, Math.min(innerHeight-h-8, Math.max(ceiling,y)))+'px';
    if (custom) input.focus();
  }

  function stop() {
    const s = session;
    session = null;
    if (!s) return;
    cancelAnimationFrame(frame);
    s.target?.classList.remove('plan-target');
    s.row.classList.remove('plan-moving');
    list.classList.remove('plan-replaces-input');
    s.restorePreview?.();
    s.bar?.remove();
    s.ghost?.remove();
    if (s.row.hasPointerCapture(s.id)) s.row.releasePointerCapture(s.id);
    // Suppress only the synthesized click for this drag, including Esc.
    if (s.bar) {
      const block = event => {
        if (event.detail && event.pointerId === s.id) {
          event.preventDefault();
          event.stopImmediatePropagation();
        }
      };
      s.row.addEventListener('click',block,true);
      setTimeout(() => s.row.removeEventListener('click',block,true),0);
    }
  }

  function start(s) {
    const bar = document.createElement('div');
    bar.className = 'plan-drops';
    bar.setAttribute('aria-hidden','true');
    for (const key of Object.keys(keys)) {
      const zone = document.createElement('div');
      zone.dataset.plan = key;
      zone.textContent = label(key);
      if (key === 'today' || key === 'tomorrow') {
        const date = document.createElement('small');
        date.textContent = day(key,s.now).slice(5).replace('-','/');
        zone.append(date);
      }
      bar.append(zone);
    }
    const ghost = document.createElement('div');
    ghost.className = 'plan-ghost';
    ghost.setAttribute('aria-hidden','true');
    const text = document.createElement('span');
    text.textContent = s.entry.item.text || t('empty_item');
    ghost.append(text, document.createElement('strong'));
    const view = canvas.getBoundingClientRect();
    const main = $('.agenda-main', list).getBoundingClientRect();
    bar.style.left = Math.round(main.left + main.width / 2) + 'px';
    bar.style.maxWidth = Math.max(260, main.width+12) + 'px';
    document.body.append(bar, ghost);
    const input = $('.todo-add-box',list).getBoundingClientRect();
    const fits = input.top >= view.top+4 && input.bottom <= view.bottom-4;
    list.classList.toggle('plan-replaces-input', fits);
    const edge = s.y < view.top + view.height/2 ? view.bottom - bar.offsetHeight - 12 : view.top + 12;
    bar.style.top = Math.round(fits ? input.top + (input.height - bar.offsetHeight)/2 : edge) + 'px';
    s.restorePreview = preview(s.index);
    s.bar = bar;
    s.ghost = ghost;
    s.row.classList.add('plan-moving');
    s.row.setPointerCapture(s.id);
  }

  function targetAt(s, x, y) {
    const hit = document.elementFromPoint(x,y);
    if (!hit) return;
    const zone = hit.closest('.plan-drops [data-plan]');
    if (zone && s.bar.contains(zone)) return {target:zone, key:zone.dataset.plan};
    const section = hit.closest('.task-period');
    if (!section || !list.contains(section) || hit.closest('#taskContext')) return;
    const key = section.dataset.period;
    if (keys[key]) return {target:section,key};
    if (key === 'later' || key === 'late') {
      const line = hit.closest('.todo-line[data-day]');
      return line ? {target:line,key:line.dataset.day} : {target:section,key:'pick'};
    }
  }

  function aim(s,x,y) {
    const {target,key} = targetAt(s,x,y) || {};
    if (s.target !== target) {
      s.target?.classList.remove('plan-target');
      target?.classList.add('plan-target');
      s.target = target;
      for (const zone of s.bar.children) zone.classList.toggle('plan-match', zone.dataset.plan === key);
    }
    const dest = day(key,s.now);
    const hint = key ? label(key) + (key === 'today' || key === 'tomorrow' ? ' · '+dest.slice(5).replace('-','/') : '') : '';
    if (s.ghost.lastChild.textContent !== hint) s.ghost.lastChild.textContent = hint;
    const w = s.ghost.offsetWidth, h = s.ghost.offsetHeight;
    const top = y > h+20 ? y-h-14 : y+16;
    s.ghost.style.transform = 'translate('+Math.max(8,Math.min(x+14,innerWidth-w-8))+'px,'+top+'px)';
    return dest;
  }

  function move(e) {
    const s = session;
    if (!s || e.pointerId !== s.id) return;
    if (!e.buttons) return stop();
    if (!s.bar) {
      if (Math.hypot(e.clientX-s.x,e.clientY-s.y) < 6) return;
      start(s);
    }
    aim(s,e.clientX,e.clientY);
    cancelAnimationFrame(frame);
    const r = canvas.getBoundingClientRect();
    const scroll = e.clientY < r.top + 26 ? -9 : e.clientY > r.bottom-26 ? 9 : 0;
    if (!scroll || e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) return;
    function step() {
      if (session !== s) return;
      const before = canvas.scrollTop;
      canvas.scrollTop += scroll;
      if (canvas.scrollTop !== before) {
        aim(s,e.clientX,e.clientY);
        frame = requestAnimationFrame(step);
      }
    }
    frame = requestAnimationFrame(step);
  }

  function end(e) {
    const s = session;
    if (!s || e.pointerId !== s.id) return;
    const value = s.bar && aim(s,e.clientX,e.clientY);
    const dragged = !!s.bar;
    stop();
    if (!dragged) return;
    if (value === undefined || !s.row.isConnected) return;
    if (TaskAgenda.dayKey(s.now) !== TaskAgenda.dayKey(Date.now())) {
      toast(t('plan_expired'));
      return;
    }
    if (value === 'pick') pick(s.row,s.entry,true);
    else commit(s.entry.note,s.entry.item,value);
  }

  rows.forEach((row,i) => {
    const button = $('.tl-plan',row);
    if (!button) return;
    const entry = entries[i];
    button.onclick = () => pick(row,entry,false);
    row.addEventListener('pointerdown', e => {
      if (session || e.button !== 0 || !e.isPrimary || dataReadonly || multiSelect ||
          e.target.closest('input,.tl-meta,.tl-rule,.tl-preview,.tl-actions button:not(.tl-plan)') ||
          (e.pointerType === 'touch' && !button.contains(e.target))) return;
      session = {row,entry,index:i,id:e.pointerId,x:e.clientX,y:e.clientY,now:Date.now()};
    });
  });
  document.addEventListener('pointermove',move,{signal});
  document.addEventListener('pointerup',end,{signal});
  document.addEventListener('pointercancel',stop,{signal});
  list.addEventListener('lostpointercapture',e => {
    if (session?.row === e.target && session.bar) stop();
  },{signal});
  document.addEventListener('keydown',e => {
    if (session && e.key === 'Escape') { e.preventDefault(); stop(); }
  },{capture:true,signal});
  window.addEventListener('blur',stop,{signal});
  window.addEventListener('resize',stop,{signal});
  return () => { scope.abort(); stop(); closePicker(); };
}
