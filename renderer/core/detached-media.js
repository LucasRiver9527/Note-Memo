function wireImages() {
  $$('.inline-img').forEach((item) => {
    const id = item.dataset.imgId;
    const img = $('img', item);
    const del = $('.img-del', item);
    const handle = $('.img-resize', item);

    if (img) {
      const markMissing = () => {
        item.classList.add('img-missing');
        if (handle) handle.remove();
        const label = document.createElement('div');
        label.className = 'img-missing-label';
        label.textContent = tr('img_missing');
        img.replaceWith(label);
      };
      img.addEventListener('error', markMissing);
      if (img.complete && img.naturalWidth === 0) markMissing();
    }

    const removeImage = () => {
      note.images = (note.images || []).filter((x) => x.id !== id);
      note.content = (note.content || '').replace(new RegExp('\\[\\[img:' + id + '\\]\\]', 'g'), '');
      save();
      renderBody();
    };

    if (del) del.onclick = (e) => { e.stopPropagation(); removeImage(); };
    item.setAttribute('tabindex', '0');
    item.addEventListener('keydown', (e) => {
      if (e.key === 'Backspace' || e.key === 'Delete') {
        e.preventDefault();
        e.stopPropagation();
        removeImage();
      }
    });

    if (handle) handle.addEventListener('mousedown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      const imgObj = (note.images || []).find((x) => x.id === id);
      if (!imgObj) return;
      const startX = e.clientX;
      const startW = imgObj.w || 200;
      const onMove = (ev) => {
        const w = Math.max(60, Math.round(startW + (ev.clientX - startX)));
        imgObj.w = w;
        img.style.width = w + 'px';
      };
      const onUp = () => {
        document.removeEventListener('mousemove', onMove);
        document.removeEventListener('mouseup', onUp);
        save();
      };
      document.addEventListener('mousemove', onMove);
      document.addEventListener('mouseup', onUp);
    });
  });
}

function insertMarkerAtCursor(marker) {
  const content = $('#dnText');
  const isFocused = content?.contains(document.activeElement);
  if (TextEditing.insertText(content, marker) ||
      (!isFocused && savedRange && TextEditing.insertText(content, marker, { range: savedRange, focus: true }))) {
    note.content = readRichContent(content);
  } else {
    note.content = ((note.content || '').trim() ? note.content + '\n' : '') + marker;
  }
  clearSavedSelection();
}

function addImageToNote(img) {
  if (note.contentLocked) return;
  note.images = note.images || [];
  note.images.push(img);
  insertMarkerAtCursor('[[img:' + img.id + ']]');
  cleanupRefs();
  save();
  renderBody();
}

function insertImageReferenceAtCursor(src, w) {
  addImageToNote({ id: uid(), src, w: w || 200 });
}

function addFileToNote(path, isDir) {
  if (note.contentLocked) return;
  const id = uid();
  note.files = note.files || [];
  note.files.push({ id, path, isDir });
  insertMarkerAtCursor('[[file:' + id + ']]');
  cleanupRefs();
  save();
  renderBody();
}

let imageWarningTimer;
function showMediaWarning(error) {
  const warning = $('#noteImageWarning');
  warning.textContent = error;
  warning.classList.remove('hidden');
  clearTimeout(imageWarningTimer);
  imageWarningTimer = setTimeout(() => warning.classList.add('hidden'), 4000);
}

async function insertPastedFilesAtCursor(paths) {
  for (const p of paths) {
    const lower = p.toLowerCase();
    const imageExts = ['.png', '.jpg', '.jpeg', '.gif', '.webp', '.bmp'];
    if (imageExts.some((e) => lower.endsWith(e))) {
      const r = await window.api.addImageFile(p);
      if (r.ok) addImageToNote({ id: uid(), src: r.url, w: 200 });
      else showMediaWarning(r.error);
    } else {
      const st = await window.api.statPath(p);
      if (st && st.exists) addFileToNote(p, !!st.isDirectory);
    }
  }
}

async function handleImagePaste(cd) {
  const items = Array.from(cd.items || []);
  for (const it of items) {
    if (it.type && it.type.indexOf('image') === 0) {
      const blob = it.getAsFile();
      if (!blob) continue;
      const dataUrl = await new Promise((res) => {
        const r = new FileReader();
        r.onload = () => res(r.result);
        r.readAsDataURL(blob);
      });
      const r = await window.api.saveNoteImage(dataUrl);
      if (r.ok) addImageToNote({ id: uid(), src: r.url, w: 200 });
      else showMediaWarning(r.error);
      return;
    }
  }
}
