// The persisted anchor is kept across month-end clamping and a one-time delay.
function setupRepeatEditor(note) {
  const root = $('#repeatEditor');
  const old = note.reminder;
  const recurring = Recurrence.valid(old);
  const choices = ['once', 'daily', 'weekdays', 'weekly', 'monthly', 'interval'];
  root.innerHTML = '<label class="repeat-row">' + t('repeat_label') +
    '<select id="repeatKind">' + choices.map(k=>'<option value="'+k+'">'+t('repeat_'+k)+'</option>').join('') +
    '</select></label><div class="repeat-days"></div><label class="repeat-row" id="repeatInterval">' +
    t('repeat_every')+'<input type="number" min="1" max="365" step="1" required></label><div class="repeat-actions"></div>';
  const select = $('#repeatKind');
  const interval = $('#repeatInterval input');
  const days = $('.repeat-days',root);
  const actions = $('.repeat-actions',root);
  const input = $('#reminderInput');
  const preview = $('#reminderTimePreview');
  select.value = recurring ? old.repeat : 'once';
  interval.value = old?.every || 2;
  let customDays = old?.repeat === 'weekly';
  const dayFormat = new Intl.DateTimeFormat(state.settings.language === 'en'?'en':'zh-CN',{weekday:'narrow'});
  for (let i=1;i<=7;i++) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.dataset.day = String(i%7);
    const date = new Date(2024,0,i);
    btn.textContent = dayFormat.format(date);
    btn.setAttribute('aria-label', date.toLocaleDateString(state.settings.language === 'en'?'en':'zh-CN',{weekday:'long'}));
    btn.setAttribute('aria-pressed',String(old?.repeat==='weekly' ? !!(old.days & 1<<(i%7)) : new Date(input.value).getDay()===i%7));
    btn.onclick = () => { customDays=true; btn.setAttribute('aria-pressed',String(btn.getAttribute('aria-pressed')!=='true')); update(); };
    days.append(btn);
  }
  const initial = input.value;
  function read() {
    const at = +new Date(input.value);
    if (!Number.isFinite(at)) return null;
    const rule = { enabled:true, time:new Date(at).toISOString(), fired:false };
    if (select.value === 'once') return rule;
    rule.repeat = select.value;
    if (rule.repeat === 'interval') rule.every = interval.valueAsNumber;
    if (rule.repeat === 'weekly') rule.days = [...days.querySelectorAll('[aria-pressed=true]')].reduce((mask,b)=>mask|1<<Number(b.dataset.day),0);
    const unchanged = recurring && input.value===initial && rule.repeat===old.repeat &&
      rule.every===old.every && rule.days===old.days;
    if (unchanged && !old.enabled) return {...old};
    rule.anchor = unchanged ? old.anchor : rule.time;
    if (!Recurrence.valid(rule)) return null;
    rule.time = unchanged && +new Date(old.time)>Date.now() ? old.time :
      Recurrence.next(rule,Math.max(at-1,Date.now()));
    return rule.time ? rule : null;
  }
  root.getRule = read;
  function update() {
    if (!customDays) for (const b of days.children) b.setAttribute('aria-pressed',String(+b.dataset.day===new Date(input.value).getDay()));
    days.hidden = select.value !== 'weekly';
    $('#repeatInterval').hidden = select.value !== 'interval';
    const rule = read();
    actions.hidden = !recurring || !rule || select.value !== old.repeat || initial !== input.value ||
      old.days !== rule.days || old.every !== rule.every;
    $('#btnReminderSave').disabled = !rule;
    preview.textContent = !rule ? (input.value ? t('repeat_invalid') : '') :
      !rule.enabled ? t('repeat_paused') :
      (rule.repeat ? t('repeat_next')+' · ' : '') + new Date(rule.time).toLocaleString(
        state.settings.language==='en'?'en':'zh-CN',{dateStyle:'full',timeStyle:'short',hourCycle:'h23'});
  }
  if (recurring) {
    for (const act of old.enabled ? ['skip','delay','pause'] : ['resume']) {
      const button = document.createElement('button');
      button.type='button';
      button.textContent=t('repeat_'+act);
      button.onclick=()=>{
        if (note.reminder !== old || !state.notes.includes(note) || dataReadonly) return closeReminder();
        const at = Math.max(Date.now(),+new Date(old.time));
        const time = act==='skip' ? Recurrence.next(old,at) : act==='delay' ? new Date(at+600000).toISOString() :
          act==='resume' ? Recurrence.next(old,Date.now()) : old.time;
        if (!time) return;
        note.reminder={...old, time, enabled:act!=='pause', fired:false};
        note.updatedAt=Date.now();
        closeReminder();
        save(); renderAll();
        toast(act==='pause' ? t('repeat_paused') : t('repeat_next')+' · '+formatDate(time));
      };
      actions.append(button);
    }
  }
  select.onchange = interval.oninput = input.oninput = update;
  update();
}
function readReminder() {
  return $('#repeatEditor').getRule();
}
