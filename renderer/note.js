const $ = (s, root = document) => root.querySelector(s);
const $$ = (s, root = document) => Array.from(root.querySelectorAll(s));

const NOTE_COLORS = ['#000000', '#1e1e28', '#2d2f38', '#24344d', '#3a2a4d', '#1f3d33', '#4d2a2a', '#f7d65a', '#ffb3c1', '#a8e6cf', '#a0d8ff', '#d0b3ff', '#ffd8a8', '#f5a97f', '#e6c9ff'];
const TEXT_COLORS = ['#2d2f38', '#000000', '#444444', '#ffffff', '#c0392b', '#b8860b', '#1e5a8a', '#1e7d5a', '#5b2d8f', '#7f8c8d'];

function uid() { return RichContent.uid('i'); }
// 复用 logic.js 的 isDarkColor，避免两窗口各自实现同一算法
const isDark = isDarkColor;

const noteId = new URLSearchParams(location.search).get('id');
let note = null;
let settings = {};
let saveTimer = null;
let lang = 'zh';
let savedRange = null;
let savedSelText = '';
let savedImageSrc = null;
let copiedImage = null;

const t = key => tr(key);

function tr(key) {
  return T(key, lang, I18N_MERGED);
}

function markdownOn() { return settings.markdown !== false; }
function highlightColor() { return settings.highlightColor || '#fff59d'; }

function captureSelection() {
  const sel = window.getSelection();
  if (sel && sel.rangeCount) {
    savedRange = sel.getRangeAt(0).cloneRange();
    savedSelText = sel.toString();
  } else {
    savedRange = null;
    savedSelText = '';
  }
}

function restoreSelection() {
  if (!savedRange) return false;
  const sel = window.getSelection();
  sel.removeAllRanges();
  sel.addRange(savedRange);
  return true;
}

function clearSavedSelection() {
  savedRange = null;
  savedSelText = '';
  savedImageSrc = null;
}

/* ============ 加粗 / 高亮 切换 ============ */
function toggleBold(contentEl) {
  return TextEditing.format(contentEl, 'bold');
}

function toggleHighlight(contentEl) {
  return TextEditing.toggleHighlight(contentEl, highlightColor());
}

function getSelectedImageSrc() {
  const sel = window.getSelection();
  if (sel && sel.rangeCount && !sel.isCollapsed) {
    const frag = sel.getRangeAt(0).cloneContents();
    const img = frag.querySelector('.inline-img img');
    if (img) return img.getAttribute('src');
  }
  const el = document.querySelector('.inline-img.selected img');
  if (el) return el.getAttribute('src');
  return null;
}

const showNoteWrite = createWriteStatus(key => tr(key));
const noteSaves = createDetachedSave({
  capture() {
    showNoteWrite('saving_edit');
    cleanupRefs();
    const token = window.api.captureNoteDraft(note);
    if (!token) console.error('[note] 恢复草稿写入失败');
    return token;
  },
  write(draftToken) {
    showNoteWrite('saving_edit');
    clearTimeout(saveTimer);
    saveTimer = null;
    return window.api.noteUpdate(note, { draftToken });
  },
  report: showSaveResult
});

function save() {
  noteSaves.changed();
  clearTimeout(saveTimer);
  saveTimer = setTimeout(saveNow, 300);
}

function saveNow() {
  return noteSaves.flush();
}

function showSaveResult(ok) {
  showNoteWrite(ok ? 'saved_edit' : 'failed_edit');
  const warning = $('#noteSaveWarning');
  warning.classList.toggle('hidden', ok);
  warning.querySelector('span').textContent = tr('save_pending');
  const retry = warning.querySelector('button');
  retry.textContent = tr('save_retry');
  retry.onclick = () => saveNow();
  const unpinBtn = $('#dnUnpin');
  if (unpinBtn) {
    $('use', unpinBtn).setAttribute('href', ok ? '#ui-pin' : '#ui-warning');
    unpinBtn.title = ok ? tr('unpin') : tr('toast_save_failed');
    unpinBtn.setAttribute('aria-label', unpinBtn.title);
  }
}

window.api.onNoteFlush(() => noteSaves.flush({ closing: true }));

// 富文本/表格 HTML 构建已统一到 logic.js（单一来源），此处由 logic.js 全局提供；
// 仅在此注入本窗口翻译器与 Markdown 开关。
setRenderLocale({ tr, mdOn: markdownOn });

// 复用 logic.js 的同名纯逻辑（单一来源），仅绑定到当前 note 全局变量
function refIdsOf() { return NoteLogic.refIdsOf(note); }
function cleanupRefs() { if (note) NoteLogic.cleanupRefs(note); }

function toggleDesktopLock() {
  if (!note || note.gadget) return;
  clearSavedSelection();
  note.contentLocked = !note.contentLocked;
  renderBody();
  noteSaves.changed();
  saveNow();
}

function renderBody() {
  const locked = !!note.contentLocked;
  const lock = $('#dnLock');
  lock.classList.remove('hidden');
  lock.title = tr(locked ? 'unlock_content' : 'lock_content');
  lock.setAttribute('aria-label', lock.title);
  $('use', lock).setAttribute('href', locked ? '#ui-lock' : '#ui-unlock');
  lock.onclick = toggleDesktopLock;
  $('#dnTitle').readOnly = locked;
  $('#note').classList.toggle('content-locked', locked);
  deselectTable();
  const body = $('#dnBody');
  if (note.type === 'todo') {
    body.innerHTML = NoteLogic.checklistHtml(note.items || [], tr, locked);
    if (!locked) wireTodo();
  } else {
    body.innerHTML = `<div id="dnText" class="dn-content" contenteditable="${!locked}" spellcheck="false" data-placeholder="${tr('note_content')}">${renderRichContent(note.content || '', note)}</div>`;
    const content = $('#dnText');
    content.addEventListener('click', (e) => {
      const link = e.target.closest('a.note-link');
      if (link) {
        const url = link.getAttribute('data-url');
        if (url) window.api.openExternal(url);
        return;
      }
      const fl = e.target.closest('.file-link');
      if (fl) {
        e.stopPropagation();
        const fileId = fl.dataset.fileId;
        saveNow().then(async saved => {
          if (!saved) return;
          if ($('#noteImageWarning').textContent === tr('attachment_failed')) $('#noteImageWarning').classList.add('hidden');
          try {
            if ((await window.api.openFilePath(note.id, fileId))?.ok) return;
          } catch (err) { console.error('[attachment]', err); }
          showMediaWarning(tr('attachment_failed'));
        });
        return;
      }
      const ii = e.target.closest('.inline-img');
      if (ii && !e.target.closest('.img-resize') && !e.target.closest('.img-del')) {
        $$('.inline-img').forEach((x) => x.classList.remove('selected'));
        ii.classList.add('selected');
      }
    });
    if (locked) return;
    content.addEventListener('input', () => { note.content = readRichContent(content); save(); });
    content.addEventListener('paste', async (e) => {
      const cd = e.clipboardData || window.clipboardData;
      const text = cd ? cd.getData('text/plain') : '';
      const pasteRange = TextEditing.selectionWithin(content);
      const items = (cd && cd.items) ? Array.from(cd.items) : [];
      const hasImage = items.some((it) => it.type && it.type.indexOf('image') === 0);
      if (copiedImage) { e.preventDefault(); insertImageReferenceAtCursor(copiedImage.src, copiedImage.w); return; }
      e.preventDefault();
      const files = await window.api.readClipboardFiles();
      if (files && files.length) { await insertPastedFilesAtCursor(files); return; }
      if (hasImage) { await handleImagePaste(cd); return; }
      if (text && pasteRange) TextEditing.insertText(content, text, { range: pasteRange });
    });
    content.addEventListener('drop', async (e) => {
      e.preventDefault();
      e.stopPropagation();
      const paths = await window.api.getDroppedFilePaths();
      if (paths.length) {
        content.focus();
        await insertPastedFilesAtCursor(paths);
      }
    });
    content.addEventListener('blur', (e) => {
      note.content = readRichContent(content);
      const rt = e.relatedTarget;
      const inTable = rt && rt.closest && rt.closest('.note-table-block');
      if (!savedRange && !inTable) content.innerHTML = renderRichContent(note.content, note);
      save();
    });
    content.addEventListener('wheel', (e) => {
      if (!e.ctrlKey) return;
      e.preventDefault();
      adjustFontSize(e.deltaY < 0 ? 1 : -1);
    }, { passive: false });
    content.addEventListener('keydown', (e) => {
      if (e.target !== content || TextEditing.isComposing(e)) return;
      const sc = whichShortcut(e, settings, 'editor');
      if (sc === 'bold') { e.preventDefault(); toggleBold(content); }
      else if (sc === 'highlight') { e.preventDefault(); toggleHighlight(content); }
      else if (sc === 'copyImage') {
        const imgSrc = getSelectedImageSrc();
        if (imgSrc) {
          e.preventDefault();
          const imgObj = (note.images || []).find((im) => im.src === imgSrc);
          copiedImage = { src: imgSrc, w: (imgObj && imgObj.w) || 200 };
          window.api.copyImage(imgSrc);
        } else {
          copiedImage = null;
        }
      }
    });
    wireImages();
    wireTables();
  }
}

function adjustFontSize(delta) {
  const cur = note.fontSize || settings.fontSize || 14;
  const next = Math.min(22, Math.max(11, cur + delta));
  if (next === cur) return;
  note.fontSize = next;
  const wrap = $('#note');
  if (wrap) wrap.style.setProperty('--note-font-size', next + 'px');
  save();
}

function wireTodo() {
  $$('.todo-text').forEach((inp) => {
    inp.addEventListener('input', () => {
      const idx = Number(inp.closest('.todo-item').dataset.idx);
      note.items[idx].text = inp.value;
      inp.previousElementSibling.setAttribute('aria-label', inp.value || tr('empty_item'));
      save();
    });
  });
  $$('.todo-item input[type="checkbox"]').forEach((cb) => {
    cb.addEventListener('change', () => {
      const idx = Number(cb.closest('.todo-item').dataset.idx);
      note.items[idx].done = cb.checked;
      cb.closest('.todo-item').classList.toggle('done', cb.checked);
      save();
    });
  });
  $$('.todo-del').forEach((b) => {
    b.onclick = () => {
      const idx = Number(b.closest('.todo-item').dataset.idx);
      note.items.splice(idx, 1);
      save();
      renderBody();
    };
  });
  const addBtn = $('.todo-add');
  if (addBtn) {
    addBtn.onclick = () => {
      note.items = note.items || [];
      note.items.push({ id: uid(), text: '', done: false });
      save();
      renderBody();
      const last = $$('.todo-text').pop();
      if (last) last.focus();
    };
  }
}

// The compact header shares the mounted timer's deadline and wake-ups. A
// duration being edited is only a preview, never the rolled countdown.
function updateRollClock(value, running, paused) {
  const badge = $('#dnStatus');
  const text = $('span', badge);
  if (text.textContent !== value) text.textContent = value;
  const icon = running ? '#ui-play' : paused ? '#ui-pause' : '#ui-clock';
  const use = $('use', badge);
  if (use.getAttribute('href') !== icon) use.setAttribute('href', icon);
}

function wireRoll(wrap, initial) {
  const button = $('#dnRoll');
  const badge = $('#dnStatus');
  const header = $('.dn-head');
  const toggle = () => window.api.toggleNoteRoll(noteId);
  button.onclick = toggle;
  header.addEventListener('dblclick', event => {
    if (!button.disabled && !event.target.closest('button, input')) toggle();
  });
  if (note.gadget?.kind === 'timer') {
    badge.classList.remove('hidden');
    badge.setAttribute('role', 'timer');
  }
  function show(rolled) {
    if (rolled) {
      if ($('#dnBody').contains(document.activeElement) || document.activeElement === $('#dnTitle')) {
        button.focus({ preventScroll: true });
      }
      $('#dnRollTitle').textContent = note.gadget ? tr('gadget_' + note.gadget.kind) : note.title?.trim() || tr('untitled');
      if (note.type === 'todo' && !note.gadget) {
        const items = note.items || [];
        $('span', badge).textContent = items.filter(item => item.done).length + ' / ' + items.length;
        badge.classList.remove('hidden');
      }
    }
    wrap.classList.toggle('rolled', !!rolled);
    button.title = tr(rolled ? 'expand_note' : 'roll_up_note');
    button.setAttribute('aria-label', button.title);
    button.setAttribute('aria-expanded', String(!rolled));
    if (rolled && button.disabled) toggle();
  }
  // Never leave a failed write or its retry button behind a collapsed header.
  const warning = $('#noteSaveWarning');
  new MutationObserver(() => {
    button.disabled = !warning.classList.contains('hidden');
    if (button.disabled && wrap.classList.contains('rolled')) toggle();
  }).observe(warning, { attributes: true, attributeFilter: ['class'] });
  window.api.onNoteRolled(show);
  show(initial);
}

async function init() {
  const r = await window.api.noteGet(noteId);
  note = r.note;
  settings = r.settings || {};

  if (!note) { document.body.textContent = tr('notfound'); return; }

  // A3：数据迁移集中到 state.js（migrateNote：补齐数组字段 + 旧图片补标记）
  migrateNote(note, uid);

  lang = (settings.language === 'en') ? 'en' : 'zh';
  const wrap = $('#note');
  applyNoteStyle();
  NoteInk.project(wrap, note);
  window.api.onNoteChanged(updated => {
    if (updated.id !== noteId || !('ink' in updated)) return;
    note.ink = normalizeInk(updated.ink);
    note.w = updated.w;
    note.h = updated.h;
    NoteInk.project(wrap, note);
  });
  if (note.fontSize) wrap.style.setProperty('--note-font-size', note.fontSize + 'px');
  applyOpacity();
  const applyFx = (fx) => {
    if (fx && typeof fx.desktopMica !== 'undefined') {
      settings.desktopMica = !!fx.desktopMica;
      applyNoteStyle();
    }
    if (fx && fx.highlightColor) {
      settings.highlightColor = fx.highlightColor;
      document.documentElement.style.setProperty('--hl-color', fx.highlightColor);
      document.documentElement.style.setProperty('--hl-fg', isDark(fx.highlightColor) ? '#ffffff' : '#2d2f38');
    }
  };
  applyFx(settings);
  window.api.onEffects(applyFx);

  document.documentElement.style.setProperty('--font-size', (settings.fontSize || 14) + 'px');
  document.documentElement.style.setProperty('--font-letter-spacing', (settings.noteLetterSpacing != null ? settings.noteLetterSpacing : 0) + 'px');
  let fam;
  if (note.fontFamily && note.fontFamily !== 'system') fam = note.fontFamily;
  else if (settings.fontFamily && settings.fontFamily !== 'system') fam = settings.fontFamily;
  else fam = '-apple-system, "Segoe UI", "Microsoft YaHei", sans-serif';
  document.documentElement.style.setProperty('--font', fam);
  const accent = settings.accent || '#6c5ce7';
  document.documentElement.style.setProperty('--accent', accent);
  document.documentElement.style.setProperty('--accent-ink', NoteLogic.accentInk(accent));
  const hl = settings.highlightColor || '#fff59d';
  document.documentElement.style.setProperty('--hl-color', hl);
  document.documentElement.style.setProperty('--hl-fg', isDark(hl) ? '#ffffff' : '#2d2f38');

  window.api.onFontSize((v) => {
    if (v) {
      settings.fontSize = v;
      document.documentElement.style.setProperty('--font-size', v + 'px');
    }
  });

  wireRoll(wrap, r.rolled);
  const title = $('#dnTitle');
  if (note.gadget) {
    wrap.classList.add('desktop-gadget');
    const label = document.createElement('span');
    label.className = 'gadget-title';
    label.textContent = tr('gadget_' + note.gadget.kind);
    title.replaceWith(label);
    const unpin = $('#dnUnpin');
    unpin.title = tr('unpin');
    unpin.setAttribute('aria-label', unpin.title);
    unpin.onclick = () => window.api.unpinFromDesktop(noteId);
    mountGadgetContent(wrap, $('#dnBody'), note, {
      canEdit: () => true,
      dispatch: action => sendGadgetAction(noteId, action),
      notes: () => [],
      onClock: updateRollClock,
      language: lang
    });
    window.api.onNoteChanged(updated => {
      if (updated.id !== noteId || updated.gadget?.kind !== note.gadget.kind) return;
      note.color = updated.color;
      note.textColor = updated.textColor;
      Object.assign(note.gadget, updated.gadget);
      applyNoteStyle();
      wrap.__refreshGadget();
    });
    return;
  }
  title.value = note.title || '';
  title.placeholder = tr('note_title');
  title.addEventListener('input', () => { if (note.contentLocked) return; note.title = title.value; save(); });

  renderBody();

  const unpinBtn = $('#dnUnpin');
  unpinBtn.title = tr('unpin');
  unpinBtn.setAttribute('aria-label', unpinBtn.title);
  unpinBtn.onclick = () => window.api.unpinFromDesktop(noteId);

  document.addEventListener('contextmenu', (e) => {
    e.preventDefault();
    if (!note.contentLocked && e.target.closest('.note-table-block')) return;
    captureSelection();
    savedImageSrc = getSelectedImageSrc();
    const action = window.api.showNativeMenu({ locked: !!note.contentLocked, language: lang, x: e.clientX, y: e.clientY, textColors: TEXT_COLORS, noteColors: NOTE_COLORS, noteOpacity: noteOpacityValue() });
    action.then((a) => handleNativeMenuAction(a));
  });
  window.addEventListener('dragover', (e) => { e.preventDefault(); });
  window.addEventListener('drop', (e) => { e.preventDefault(); });
  document.addEventListener('mousedown', (e) => {
    if (!e.target.closest('#ctxMenu')) { hideCtx(); clearSavedSelection(); }
    if (activeTableEl && !activeTableEl.contains(e.target) && !(activeTableToolbar && activeTableToolbar.contains(e.target))) {
      deselectTable();
    }
  });

}

init().then(() => window.api.reportNoteReady(noteId, !!note), (err) => {
  console.error('[note] 初始化失败：', err);
  window.api.reportNoteReady(noteId, false);
});
