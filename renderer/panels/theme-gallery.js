/* Theme samples are drawings, not user notes. Don't load a user's canvas in a thumbnail. */
const ThemeGallery = (() => {
  const featured = new Set(['mint', 'paper-white', 'carbon', 'dusk', 'sea-salt', 'system']);
  const check = '<svg class="ui-icon" aria-hidden="true"><use href="#ui-check"/></svg>';
  const color = (value, fallback) => /^#[0-9a-f]{6}$/i.test(value) ? value : fallback;

  function sample(p) {
    const preview = document.createElement('span');
    preview.className = 'preview';
    preview.setAttribute('aria-hidden', 'true');
    const mint = p.id === 'mint' || p.id === 'system';
    const sheet = color(p.mini?.[1], '#c3fae6');
    preview.style.backgroundColor = color(p.bg, '#faf9f7');
    preview.style.setProperty('--front', sheet);
    preview.style.setProperty('--back', mint ? '#fff1b7' : color(p.mini?.[0], '#ffe9ac'));
    const ink = color(p.accent, '#008354');
    preview.style.color = NoteLogic.contrastRatio(sheet, ink) >= 3 ? ink : NoteLogic.autoTextColor(sheet);
    preview.innerHTML = '<span class="sheet-back"></span><span class="sheet-front"><svg><use href="#ui-theme-sketch"/></svg></span>';
    return preview;
  }

  function apply(p, trigger) {
    // A deliberate theme choice uses the palette's own light/dark mode.
    // Loading settings or receiving a system event never rewrites overrides.
    Object.assign(state.settings, { themeId:p.id, accent:p.accent, canvasColor:null, appearanceMode:'auto' });
    syncSettingsInputs();
    WorkspaceMotion.theme(trigger);
    renderThemePanel();
    save();
  }

  function card(p, custom) {
    const item = document.createElement('div');
    const active = state.settings.themeId === p.id;
    item.className = 'theme-card' + (active ? ' active' : '') + (custom ? ' custom' : '');
    item.dataset.themeId = p.id;
    const button = document.createElement('button');
    button.className = 'theme-choice';
    button.setAttribute('aria-pressed', String(active));
    const name = document.createElement('span');
    name.className = 'tname';
    name.textContent = name.title = themeName(p);
    const tile = sample(p);
    const mark = document.createElement('span');
    mark.className = 'theme-check';
    mark.innerHTML = check;
    tile.append(mark);
    button.append(tile, name);
    button.onclick = () => apply(p, button);
    item.append(button);
    if (custom) {
      for (const [label, icon, action] of [
        ['edit_theme', 'pen', () => openThemeEditor(p)],
        ['delete', 'trash', () => deleteCustomTheme(p.id)]
      ]) {
        const control = document.createElement('button');
        control.className = 'theme-action';
        control.setAttribute('aria-label', t(label) + ' · ' + name.textContent);
        control.title = t(label);
        control.innerHTML = '<svg class="ui-icon" aria-hidden="true"><use href="#ui-' + icon + '"/></svg>';
        control.onclick = action;
        item.append(control);
      }
    }
    return item;
  }

  function render() {
    const gallery = $('#featuredThemes');
    if (!gallery) return;
    const library = $('#classicThemes');
    const chips = $('#accentSwatches');
    const focus = document.activeElement;
    const restoreButton = focus.closest?.('.theme-choice, .swatch');
    const id = restoreButton?.parentElement?.dataset.themeId;
    const accent = state.settings.accent || getTheme().accent;
    let next;
    gallery.replaceChildren();
    library.replaceChildren();
    $('#extraThemeName').textContent = '';
    const custom = Array.isArray(state.settings.customThemes) ? state.settings.customThemes : [];
    for (const p of [...PRESETS, ...custom]) {
      if (!p || typeof p.id !== 'string') continue;
      const item = card(p, !PRESETS.includes(p));
      const main = featured.has(p.id);
      (main ? gallery : library).append(item);
      if (!main && p.id === state.settings.themeId) $('#extraThemeName').textContent = themeName(p);
      if (id === p.id) next = item.firstElementChild;
    }
    chips.replaceChildren();
    const palette = [DEFAULT_SETTINGS.accent, ...ACCENTS];
    for (const value of palette) {
      const chip = document.createElement('button');
      chip.className = 'swatch';
      chip.setAttribute('aria-label', t('accent') + ' ' + value);
      chip.setAttribute('aria-pressed', String(value === accent));
      chip.style.backgroundColor = value;
      chip.style.color = NoteLogic.accentInk(value);
      if (value === accent) chip.innerHTML = check;
      chip.onclick = () => {
        state.settings.accent = value;
        applyTheme();
        renderThemePanel();
        save();
      };
      if (restoreButton?.classList.contains('swatch') && value === accent) next = chip;
      chips.append(chip);
    }
    const picker = $('#customAccent');
    picker.value = accent;
    picker.parentElement.classList.toggle('custom-active', !palette.includes(accent));
    next?.focus({ preventScroll:true });
  }

  return { render, apply, sample };
})();
