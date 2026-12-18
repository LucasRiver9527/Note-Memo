/* A canvas cover references the existing inline image. It never owns a media file. */
const BoardCover = (() => {
  const position = crop => crop.x + '% ' + crop.y + '%';
  const enabled = note => !dataReadonly && !multiSelect && !note.preview && !note.contentLocked;
  const clamp = value => Math.round(Math.max(0, Math.min(100, value)));

  function edit(card, note, item) {
    if (!item) return;
    const id = item.dataset.imgId;
    const source = item.querySelector('img');
    if (!enabled(note) || !source?.naturalWidth || $('#coverEditor')) return;
    const current = note.boardCover?.id === id;
    const crop = current ? { ...note.boardCover } : { id, height:54, x:50, y:50 };
    const dialog = document.createElement('dialog');
    dialog.id = 'coverEditor';
    dialog.setAttribute('data-modal-overlay', '');
    dialog.setAttribute('aria-labelledby', 'coverTitle');
    dialog.innerHTML = '<form><h2 id="coverTitle"></h2><div class="cover-frame" tabindex="0" aria-describedby="coverTip">' +
      '<img draggable="false" alt=""></div><div id="coverTip"></div>' +
      '<label><span></span><input type="range" min="24" max="64"><output></output></label>' +
      '<footer><button type="button" class="sp-btn ghost remove"></button>' +
      '<button type="button" class="sp-btn ghost cancel"></button><button type="submit" class="sp-btn primary"></button></footer></form>';
    $('#coverTitle', dialog).textContent = t('cover_edit');
    $('#coverTip', dialog).textContent = t('cover_hint');
    $('label span', dialog).textContent = t('cover_height');
    const frame = $('.cover-frame', dialog);
    const img = $('img', frame);
    img.src = source.src;
    const height = $('input', dialog);
    height.value = String(crop.height);
    function preview() {
      crop.height = height.valueAsNumber;
      $('output', dialog).textContent = crop.height + '%';
      // Same height limit as the card so a small note retains space for text.
      frame.style.aspectRatio = card.clientWidth + ' / ' + Math.min(card.clientHeight - 124, card.clientHeight * crop.height / 100);
      img.style.objectPosition = position(crop);
    }
    height.oninput = preview;
    frame.onpointerdown = event => {
      if (event.button !== 0 || !event.isPrimary) return;
      frame.setPointerCapture(event.pointerId);
      const scale = Math.max(frame.clientWidth / source.naturalWidth, frame.clientHeight / source.naturalHeight);
      const dx = source.naturalWidth * scale - frame.clientWidth;
      const dy = source.naturalHeight * scale - frame.clientHeight;
      const { x, y } = crop;
      frame.onpointermove = move => {
        if (!frame.hasPointerCapture(move.pointerId)) return;
        if (dx > 1) crop.x = clamp(x - (move.clientX - event.clientX) * 100 / dx);
        if (dy > 1) crop.y = clamp(y - (move.clientY - event.clientY) * 100 / dy);
        preview();
      };
    };
    frame.onlostpointercapture = () => { frame.onpointermove = null; };
    frame.onkeydown = event => {
      if (!['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(event.key)) return;
      event.preventDefault();
      const axis = ['ArrowLeft','ArrowRight'].includes(event.key) ? 'x' : 'y';
      crop[axis] = clamp(crop[axis] + (['ArrowLeft','ArrowUp'].includes(event.key) ? 5 : -5));
      preview();
    };
    const commit = value => {
      dialog.close();
      if (!enabled(note) || !state.notes.includes(note) || !card.isConnected ||
          !note.images.some(im => im.id === id) || !note.content.includes('[[img:' + id + ']]')) return;
      if (JSON.stringify(value) === JSON.stringify(note.boardCover)) return;
      pushUndo();
      if (value) note.boardCover = value;
      else delete note.boardCover;
      save();
      renderAll();
      const next = boardEls.get(note.id);
      next?.querySelector('.cover-edit, .note-title')?.focus({ preventScroll:true });
    };
    const remove = $('.remove', dialog);
    remove.hidden = !current;
    remove.textContent = t('cover_remove');
    remove.onclick = () => commit(undefined);
    $('.cancel', dialog).textContent = t('cancel');
    $('.cancel', dialog).onclick = () => dialog.close();
    $('.primary', dialog).textContent = t('save');
    $('form', dialog).onsubmit = event => { event.preventDefault(); commit(crop); };
    dialog.addEventListener('keydown', event => event.stopPropagation());
    dialog.onclose = () => dialog.remove();
    document.body.append(dialog);
    preview();
    dialog.showModal();
    frame.focus();
  }

  function bind(card, note) {
    const crop = note.boardCover;
    let selected;
    for (const item of card.querySelectorAll('.note-content .inline-img')) {
      if (item.dataset.imgId === crop?.id && !selected) {
        selected = item;
        item.classList.add('cover-source');
      }
      if (note.preview || note.contentLocked || dataReadonly || item.querySelector('.img-cover')) continue;
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'img-cover';
      button.title = item === selected ? t('cover_edit') : t('cover_set');
      button.setAttribute('aria-label', button.title);
      button.innerHTML = '<svg class="ui-icon" aria-hidden="true"><use href="#ui-image"/></svg>';
      button.onmousedown = event => event.preventDefault();
      button.onclick = event => { event.stopPropagation(); edit(card, note, item); };
      item.append(button);
    }
    const previous = card.querySelector('.board-cover');
    const source = selected?.querySelector('img');
    if (!source) { previous?.remove(); return; }
    if (previous) return;
    const cover = document.createElement('div');
    cover.className = 'board-cover';
    cover.style.height = crop.height + '%';
    const img = document.createElement('img');
    img.alt = '';
    img.draggable = false;
    img.style.objectPosition = position(crop);
    img.onerror = () => cover.remove();
    img.src = source.src;
    cover.append(img);
    if (!note.preview && !note.contentLocked && !dataReadonly) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'cover-edit';
      button.textContent = t('cover_edit');
      button.onclick = () => edit(card, note, card.querySelector('.cover-source'));
      cover.append(button);
    }
    card.prepend(cover);
  }
  return { bind };
})();
