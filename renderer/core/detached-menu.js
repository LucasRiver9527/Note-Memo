function hideCtx() { $('#ctxMenu').classList.add('hidden'); }

function showCtxMenu(e) {
  e.preventDefault();
  captureSelection();
  savedImageSrc = getSelectedImageSrc();
  const menu = $('#ctxMenu');
  menu.innerHTML = '';

  const addItem = (icon, label, onClick, danger) => {
    const b = document.createElement('button');
    b.className = 'cm-item' + (danger ? ' danger' : '');
    b.innerHTML = `<span>${icon}</span><span>${label}</span>`;
    b.onclick = () => { hideCtx(); onClick(); };
    menu.appendChild(b);
  };

  addItem('📋', tr('copy'), () => {
    const imgSrc = savedImageSrc;
    if (imgSrc) {
      const imgObj = (note.images || []).find((im) => im.src === imgSrc);
      copiedImage = { src: imgSrc, w: (imgObj && imgObj.w) || 200 };
      window.api.copyImage(imgSrc);
    } else {
      copiedImage = null;
      if (savedSelText) window.api.writeClipboard(savedSelText);
      else window.api.writeClipboard(note.type === 'todo' ? (note.items || []).map((i) => i.text).join('\n') : (note.content || ''));
    }
    clearSavedSelection();
  });
  addItem('📥', tr('paste'), async () => {
    if (copiedImage) {
      insertImageReferenceAtCursor(copiedImage.src, copiedImage.w);
      clearSavedSelection();
      return;
    }
    const files = await window.api.readClipboardFiles();
    if (files && files.length) { await insertPastedFilesAtCursor(files); clearSavedSelection(); return; }
    const r = await window.api.readClipboardImage();
    if (r) {
      const saved = await window.api.saveNoteImage(r);
      if (saved.ok) addImageToNote({ id: uid(), src: saved.url, w: 200 });
      else showMediaWarning(saved.error);
      clearSavedSelection();
      return;
    }
    const text = await window.api.readClipboard();
    if (text) {
      const c = $('#dnText');
      TextEditing.insertText(c, text, { range: savedRange, focus: true });
    }
    clearSavedSelection();
  });
  addItem('🎨', tr('text_color'), () => { hideCtx(); showTextColorMenu(); });

  const alignNote = (cmd) => {
    const c = $('#dnText');
    if (c) {
      c.focus();
      if (savedRange) restoreSelection();
      const map = { justifyLeft: 'left', justifyCenter: 'center', justifyRight: 'right' };
      const value = map[cmd] || 'left';
      let block = null;
      const sel = window.getSelection();
      if (sel && sel.rangeCount) {
        let node = sel.getRangeAt(0).startContainer;
        if (node.nodeType === 3) node = node.parentElement;
        block = node && node.closest ? node.closest('.note-align, .dn-content') : null;
      }
      if (!block) block = c;
      const isContainer = block === c || /dn-content/.test(block.className || '');
      if (isContainer) {
        // 整篇对齐：把全部内容包进一个 note-align 块（避免容器 text-align 不持久）
        const wrap = document.createElement('div');
        wrap.className = 'note-align note-align-' + value;
        wrap.style.textAlign = value;
        while (c.firstChild) wrap.appendChild(c.firstChild);
        c.appendChild(wrap);
      } else {
        block.style.textAlign = value;
      }
      c.querySelectorAll('.inline-img').forEach((im) => { im.style.display = ''; im.style.margin = ''; });
      if (sel) sel.removeAllRanges();
      note.content = readRichContent(c);
      note.updatedAt = Date.now();
      save();
    }
    clearSavedSelection();
  };
  addItem('⇤', tr('align_left'), () => alignNote('justifyLeft'));
  addItem('⇹', tr('align_center'), () => alignNote('justifyCenter'));
  addItem('⇥', tr('align_right'), () => alignNote('justifyRight'));

  menu.classList.remove('hidden');
  const x = Math.max(4, Math.min(e.clientX, window.innerWidth - menu.offsetWidth - 4));
  const y = Math.max(4, Math.min(e.clientY, window.innerHeight - menu.offsetHeight - 4));
  menu.style.left = x + 'px';
  menu.style.top = y + 'px';
}

function showTextColorMenu() {
  const menu = $('#ctxMenu');
  menu.innerHTML = '';
  const label = document.createElement('div');
  label.className = 'cm-label';
  label.textContent = tr('text_color');
  menu.appendChild(label);
  const row = document.createElement('div');
  row.style.cssText = 'display:flex;flex-wrap:wrap;gap:6px;padding:4px 10px 10px;';
  TEXT_COLORS.forEach((c) => {
    const s = document.createElement('button');
    s.style.cssText = 'width:26px;height:26px;border-radius:7px;cursor:pointer;border:2px solid ' + ((note.textColor || settings.noteTextColor) === c ? '#fff' : 'transparent') + ';background:' + c + ';';
    s.onclick = () => {
      const r = savedRange;
      if (r) applyInlineColor(r, c);
      else { note.textColor = c; save(); }
      hideCtx();
      clearSavedSelection();
    };
    row.appendChild(s);
  });
  menu.appendChild(row);
  menu.classList.remove('hidden');
}

function applyInlineColor(range, color) {
  if (range) TextEditing.format($('#dnText'), 'foreColor', color, range);
}

async function handleNativeMenuAction(a) {
  if (!a) return;
  const action = a.action;
  if (action === 'toggle-lock') return toggleDesktopLock();
  if (note.contentLocked && (action === 'paste' || action === 'text-color')) return;
  if (action === 'copy') {
    const imgSrc = savedImageSrc;
    if (imgSrc) {
      const imgObj = (note.images || []).find((im) => im.src === imgSrc);
      copiedImage = { src: imgSrc, w: (imgObj && imgObj.w) || 200 };
      window.api.copyImage(imgSrc);
    } else {
      copiedImage = null;
      if (savedSelText) window.api.writeClipboard(savedSelText);
      else window.api.writeClipboard(note.type === 'todo' ? (note.items || []).map((i) => i.text).join('\n') : (note.content || ''));
    }
    clearSavedSelection();
  } else if (action === 'paste') {
    if (copiedImage) {
      insertImageReferenceAtCursor(copiedImage.src, copiedImage.w);
      clearSavedSelection();
      return;
    }
    const files = await window.api.readClipboardFiles();
    if (files && files.length) { await insertPastedFilesAtCursor(files); clearSavedSelection(); return; }
    const r = await window.api.readClipboardImage();
    if (r) {
      const saved = await window.api.saveNoteImage(r);
      if (saved.ok) addImageToNote({ id: uid(), src: saved.url, w: 200 });
      else showMediaWarning(saved.error);
      clearSavedSelection();
      return;
    }
    const text = await window.api.readClipboard();
    if (text) {
      const c = $('#dnText');
      TextEditing.insertText(c, text, { range: savedRange, focus: true });
    }
    clearSavedSelection();
  } else if (action === 'text-color') {
    const r = savedRange;
    if (r && savedSelText) applyInlineColor(r, a.color);
    else { note.textColor = a.color; save(); }
    clearSavedSelection();
  } else if (action === 'note-color') {
    note.color = a.color;
    applyNoteStyle();
    save();
  } else if (action === 'note-opacity') {
    const v = a.value != null ? Number(a.value) : 100;
    note.opacity = v;
    applyOpacity();      // 实时作用于当前钉桌便签（仅这一张）
    save();              // 持久化到该便签（note:update 按 note 存储）
  }
}

function showColorMenu() {
  const menu = $('#ctxMenu');
  menu.innerHTML = '';
  const label = document.createElement('div');
  label.className = 'cm-label';
  label.textContent = tr('color');
  menu.appendChild(label);
  const row = document.createElement('div');
  row.style.cssText = 'display:flex;flex-wrap:wrap;gap:6px;padding:4px 10px 10px;';
  NOTE_COLORS.forEach((c) => {
    const s = document.createElement('button');
    s.style.cssText = 'width:26px;height:26px;border-radius:7px;cursor:pointer;border:2px solid ' + (note.color === c ? '#fff' : 'transparent') + ';background:' + c + ';';
    s.onclick = () => {
      note.color = c;
      applyNoteStyle();
      save();
      hideCtx();
    };
    row.appendChild(s);
  });
  menu.appendChild(row);
  menu.classList.remove('hidden');
}

// 每张便签独立的透明度（只作用于当前钉桌便签窗口，不用全局 noteOpacity）
