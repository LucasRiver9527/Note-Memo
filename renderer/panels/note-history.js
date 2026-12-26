let historyRecording;
'use strict';

window.api.onHistoryWarning(() => toast(t('history_warning'), { tone: 'warning', channel: 'history' }));

function renderVersionPreview(el, value) {
  const title = document.createElement('h3');
  title.textContent = value.title || t('untitled');
  el.replaceChildren(title);
  if (value.type === 'todo') {
    for (const item of value.items) {
      const row = document.createElement('p');
      const done = document.createElement('input');
      done.type = 'checkbox';
      done.checked = !!item.done;
      done.disabled = true;
      row.append(done, document.createTextNode(item.text || ''));
      el.append(row);
    }
  }
  const body = document.createElement('div');
  // Parse into an inert template before attaching. Never load remote files in previews.
  const template = document.createElement('template');
  template.innerHTML = renderRichContent(value.content, value);
  template.content.querySelectorAll('button,.img-resize').forEach(node => node.remove());
  template.content.querySelectorAll('img').forEach(img => {
    if (!/^note-img:\/\/local\//i.test(img.getAttribute('src'))) img.removeAttribute('src');
  });
  template.content.querySelectorAll('a,[contenteditable],[tabindex]').forEach(node => {
    node.removeAttribute('href');
    node.removeAttribute('contenteditable');
    node.removeAttribute('tabindex');
  });
  body.append(template.content);
  body.inert = true;
  el.append(body);
  el.scrollTop = 0;
}

async function openNoteHistory(id = null) {
  if (document.querySelector('#noteHistory')) return;
  const dialog = document.createElement('dialog');
  dialog.id = 'noteHistory';
  dialog.dataset.modalOverlay = '';
  dialog.setAttribute('aria-labelledby', 'historyHeading');
  dialog.innerHTML = `
    <header><h2 id="historyHeading"><svg class="ui-icon" aria-hidden="true"><use href="#ui-history"/></svg>${t('history_title')}</h2>
      <button class="history-close" aria-label="${t('history_close')}"><svg class="ui-icon" aria-hidden="true"><use href="#ui-close"/></svg></button>
    </header>
    <div class="history-body">
      <label class="history-setting"><span>${t('history_on')} <small id="historyRecording"></small></span><input type="checkbox" role="switch" disabled></label>
      <p class="history-info">${t('history_info')}</p>
      <div class="history-reader" hidden>
        <div class="history-date"><select aria-label="${t('history_title')}"></select><span>${t('history_preview')}</span></div>
        <article tabindex="0"></article>
      </div>
      <div class="history-empty" hidden><strong>${t('history_none')}</strong><p></p></div>
      <p class="history-privacy" hidden>${t('history_privacy')}</p>
      <p role="status">${t('history_busy')}</p>
      <footer hidden>
        <button class="history-clear" hidden>${t('history_clear')}</button>
        <button class="history-copy" hidden>${t('history_copy')}</button>
        <button class="history-restore" hidden>${t('history_restore')}</button>
      </footer>
      <div class="history-confirm" hidden>
        <p></p><footer><button class="history-cancel">${t('cancel')}</button><button class="history-accept"></button></footer>
      </div>
    </div>`;
  const get = selector => dialog.querySelector(selector);
  const toggle = get('input');
  const select = get('select');
  const actions = get('footer');
  const copy = get('.history-copy');
  const restore = get('.history-restore');
  const clear = get('.history-clear');
  const confirm = get('.history-confirm');
  const status = get('[role=status]');
  let busy = false;
  let model;
  const selected = () => model.entries[select.selectedIndex];
  function lock(value) {
    busy = value;
    dialog.setAttribute('aria-busy', String(value));
    dialog.querySelectorAll('button,select,input[role=switch]').forEach(button => button.disabled = value);
    restore.disabled = value || !!model?.pinned || !!model?.locked;
    toggle.disabled = value || !model;
  }
  function cancel() {
    confirm.hidden = true;
    actions.hidden = false;
    select.disabled = toggle.disabled = false;
    (id ? restore : clear).focus();
  }
  function ask(message, button, fn) {
    actions.hidden = true;
    confirm.hidden = false;
    toggle.disabled = select.disabled = true;
    get('.history-confirm p').textContent = t(message);
    const accept = get('.history-accept');
    accept.textContent = button.textContent;
    accept.classList.toggle('is-danger', button === clear);
    accept.onclick = () => perform(fn);
    get('.history-cancel').focus();
  }
  async function perform(fn) {
    lock(true);
    status.textContent = '';
    try {
      const result = await fn();
      if (result?.ok === false) status.textContent = t(result.error === 'conflict' ? 'history_conflict' : 'history_failed');
    } catch {
      status.textContent = t('history_failed');
    } finally {
      lock(false);
      if (!confirm.hidden) cancel();
      toggle.checked = !!model?.enabled;
      if (model) {
        historyRecording = !!model.enabled;
        get('#historyRecording').textContent = t(model.enabled ? 'history_enabled' : 'history_disabled');
      }
    }
  }
  dialog.onkeydown = event => event.stopPropagation();
  dialog.oncancel = event => {
    if (busy || !confirm.hidden) event.preventDefault();
    if (!busy && !confirm.hidden) cancel();
  };
  dialog.onclose = () => dialog.remove();
  get('.history-close').onclick = () => dialog.close();
  get('.history-cancel').onclick = cancel;
  document.body.append(dialog);
  dialog.showModal();
  const hint = () => {
    get('.history-empty p').textContent = t(model.enabled ? 'history_hint' : 'history_off');
    get('.history-empty strong').textContent = t(model.enabled ? 'history_none' : 'history_paused');
  };
  toggle.onchange = () => perform(async () => {
    const enabled = toggle.checked;
    const result = await window.api.configureNoteHistory(enabled);
    if (result.ok) { model.enabled = enabled; hint(); }
    return result;
  });
  clear.onclick = () => ask('history_clear_confirm', clear, async () => {
    const result = await window.api.configureNoteHistory('clear');
    if (result.ok) { dialog.close(); toast(t('history_cleared'), { tone: 'success', channel: 'history' }); }
    return result;
  });
  copy.onclick = async () => {
    const value = selected().value;
    dialog.close();
    createNote(null, null, null, value);
    if (await saveNow()) toast(t('history_copied'), { tone: 'success', channel: 'history' });
  };
  restore.onclick = () => ask('history_confirm', restore, async () => {
    const result = await window.api.restoreNoteHistory({ id, versionId: selected().id, revision: model.revision });
    if (!result.ok) return result;
    const note = state.notes.find(n => n.id === id);
    if (!note) return { ok: false, error: 'conflict' };
    pushUndo();
    Object.assign(note, result.value, { updatedAt: result.updatedAt });
    dialog.close();
    renderAll();
    toast(t('history_restored'), { tone: 'success', channel: 'history' });
  });
  await perform(async () => {
    // 仅查看历史管理页时，避免空写轮换 .bak，导致统计前就丢失上一版引用。
    if (!await (id ? saveNow() : flushPendingWorkspaceSave())) return { ok: false, error: 'conflict' };
    const data = await window.api.listNoteHistory(id);
    if (!data.ok) return data;
    model = data;
    if (!id) {
      if (data.images === null) status.textContent = t('history_usage_unavailable');
      if (data.images?.count) {
        const size = data.images.bytes < 1048576 ? Math.ceil(data.images.bytes / 1024) + ' KiB' :
          (data.images.bytes / 1048576).toFixed(1) + ' MiB';
        status.textContent = t('history_images').replace('{count}', data.images.count).replace('{size}', size);
      }
      get('.history-privacy').hidden = actions.hidden = clear.hidden = false;
    } else if (!model.entries.length) {
      get('.history-empty').hidden = false;
      hint();
    } else {
      const dates = new Intl.DateTimeFormat(state.settings.language === 'en' ? 'en' : 'zh-CN',
        { dateStyle: 'medium', timeStyle: 'medium' });
      for (const row of data.entries) select.add(new Option(dates.format(row.at), row.id));
      select.onchange = () => renderVersionPreview(get('article'), selected().value);
      select.onchange();
      get('.history-reader').hidden = actions.hidden = copy.hidden = restore.hidden = false;
      if (model.locked) status.textContent = t('locked_history');
      else if (model.pinned) status.textContent = t('history_pinned');
    }
  });
}
