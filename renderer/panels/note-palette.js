/* Preview only on the current rendering of a note. Never patch editor HTML,
   the note model, or a stored undo snapshot while comparing colours. */
function bindNotePalette(pop, note, selection) {
  const scope = new AbortController();
  const { signal } = scope;
  const isInline = !note.contentLocked && selection.text && selection.range && selection.id === note.id;
  const editor = docNoteId === note.id ? document.querySelector('.doc-editor') : null;
  const host = editor || document.querySelector(
    ':is(#board .note, .memo-row, .doc-pick-item)[data-id="' + CSS.escape(note.id) + '"]'
  ) || document.body;
  const memo = host.matches('.memo-row');
  const restore = [];
  const trigger = document.activeElement;
  const valid = () => !dataReadonly && state.notes.includes(note) && host.isConnected;
  pop.classList.add('note-palette');
  pop.setAttribute('role', 'group');
  pop.setAttribute('aria-label', t('color'));
  pop.tabIndex = -1;

  function temp(name, value) {
    const old = host.style.getPropertyValue(name);
    host.style.setProperty(name, value);
    restore.push(() => host.style.setProperty(name, old));
  }

  function revert() {
    while (restore.length) restore.pop()();
  }

  function preview(field, color) {
    revert();
    if (!valid() || host === document.body) return;
    const ink = field === 'textColor' ? color : note.textColor || state.settings.noteTextColor || autoTextColor(color);
    if (field === 'textColor' && isInline) {
      // Highlight paints the saved range even when focus moves to a swatch.
      if (CSS.highlights && selection.range.commonAncestorContainer.isConnected) {
        CSS.highlights.set('note-ink-preview', new Highlight(selection.range));
        temp('--preview-ink', color);
        host.classList.add('previewing-ink');
        restore.push(() => {
          host.classList.remove('previewing-ink');
          CSS.highlights.delete('note-ink-preview');
        });
      }
      return;
    }
    if (field === 'color') {
      temp('--note-color', color);
      if (memo) temp('--memo-ink', autoTextColor(color));
      else if (!editor) temp('background-color', color);
    }
    if (memo) {
      if (field === 'textColor') temp('--memo-custom', NoteLogic.contrastRatio(ink, currentBg()) >= 4.5 ? ink : '');
    } else {
      const light = host.classList.contains('note-text-light');
      host.classList.toggle('note-text-light', !isDarkColor(ink));
      restore.push(() => host.classList.toggle('note-text-light', light));
      temp('color', ink);
    }
  }

  function commit(field, color) {
    closePops();
    if (!valid()) return;
    if (field === 'textColor' && isInline && color) {
      applyInlineColor(note, selection.range, color);
      return;
    }
    if (note[field] === color) return;
    pushUndo();
    note[field] = color;
    note.updatedAt = Date.now();
    save();
    renderAll();
  }

  function addPalette(field, name, colors, active) {
    // Each five-column palette takes one Tab stop. Arrows audition
    // neighbours, Enter/Space use native button activation.
    const cells = [];
    const initial = Math.max(0, colors.indexOf(active));
    for (const [index, color] of colors.entries()) {
      const swatch = document.createElement('button');
      swatch.type = 'button';
      swatch.className = 'swatch' + (active === color ? ' active' : '');
      swatch.style.background = color;
      swatch.setAttribute('aria-label', name + ' ' + color);
      swatch.setAttribute('aria-pressed', String(active === color));
      swatch.onpointerenter = e => { if (e.pointerType !== 'touch') preview(field, color); };
      swatch.onpointerleave = revert;
      cells.push(swatch);
      swatch.tabIndex = index === initial ? 0 : -1;
      swatch.onkeydown = event => {
        const step = { ArrowLeft:-1, ArrowRight:1, ArrowUp:-5, ArrowDown:5 }[event.key];
        if (!step || event.altKey || event.ctrlKey || event.metaKey) return;
        event.preventDefault();
        event.stopPropagation();
        cells[(index + step + cells.length) % cells.length].focus();
      };
      swatch.onfocus = () => {
        for (const cell of cells) cell.tabIndex = cell === swatch ? 0 : -1;
        preview(field, color);
      };
      swatch.onblur = revert;
      swatch.onclick = e => { e.stopPropagation(); commit(field, color); };
      pop.appendChild(swatch);
    }
  }

  function label(key) {
    const el = document.createElement('div');
    el.className = 'color-pop-label';
    el.textContent = t(key);
    pop.appendChild(el);
  }

  addPalette('color', t('color'), NOTE_COLORS, note.color);
  label('custom_bg');
  const custom = document.createElement('div');
  custom.className = 'palette-custom';
  const input = document.createElement('input');
  input.type = 'color';
  input.value = note.color || '#000000';
  input.setAttribute('aria-label', t('custom_bg'));
  const apply = document.createElement('button');
  apply.type = 'button';
  apply.textContent = t('palette_apply');
  // A native picker may emit several changes before it closes.
  const previewCustom = () => preview('color', input.value);
  input.oninput = previewCustom;
  custom.onpointerleave = revert;
  custom.onfocusin = previewCustom;
  custom.onfocusout = event => { if (!custom.contains(event.relatedTarget)) revert(); };
  apply.onpointerenter = previewCustom;
  apply.onclick = () => commit('color', input.value);
  custom.append(input, apply);
  pop.appendChild(custom);
  label('text_color');
  addPalette('textColor', t('text_color'), TEXT_COLORS, note.textColor || state.settings.noteTextColor);

  pop.disposePreview = () => { scope.abort(); revert(); };
  window.addEventListener('blur', revert, { signal });
  document.addEventListener('focusin', event => {
    if (!pop.contains(event.target)) closePops();
  }, { signal });
  document.addEventListener('keydown', e => {
    if (e.key !== 'Escape' || e.isComposing) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    closePops();
    if (trigger?.isConnected) trigger.focus({ preventScroll: true });
  }, { capture: true, signal });
  return () => commit('textColor', null);
}
