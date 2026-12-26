/* bind/batch-bind.js
   承接 bindUI 的「顶部工具条 / 批量选中 / 撤销重做 / 视图切换 / 分组芯片区」切片。
   沿用项目 UMD 惯例：Node 走 module.exports；浏览器挂 root.bindBatch。 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    const fns = factory();
    root.bindBatch = fns;
    Object.keys(fns).forEach((k) => { root[k] = fns[k]; });
  }
}(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

function bindBatch() {
  NoteReuse.bind();
  FineLayout.bind();
  $('#btnAdd').onclick = () => {
    if (state.settings.viewMode === 'todo') {
      const n = createEmptyTodoNote();
      openReminder(n);
      toast(t('toast_todo_created'));
    } else {
      createNote();
    }
  };
  $('#btnQuickArrange').onclick = () => {
    if (arrangeNotes()) toast(t('toast_arranged'));
  };
  $('#btnSaveOrder').onclick = () => saveCurrentOrder();

  $('#btnBatchToggle').onclick = () => toggleMultiSelect();
  $('#btnEmptyCreate').onclick = () => $('#btnAdd').click();
  $('#btnEmptyQuick').onclick = () => window.api.openQuickCapture();
  const moreWrap = $('#toolbarMoreWrap');
  const moreMenu = $('#toolbarMoreMenu');
  const moreButton = $('#btnToolbarMore');
  const entries = () => Array.from(moreMenu.querySelectorAll('button:not(.hidden):not(:disabled)'));
  const closeMore = (restoreFocus = false) => {
    if (moreMenu.classList.contains('hidden')) return;
    moreMenu.classList.add('hidden');
    moreButton.setAttribute('aria-expanded', 'false');
    if (restoreFocus) moreButton.focus();
  };
  const sortMode = $('#sortMode');
  $('#memoSort').addEventListener('change', event => {
    sortMode.value = event.target.value;
    sortMode.dispatchEvent(new Event('change'));
  });
  const sortRules = $('#toolbarSortRules');
  const openMore = () => {
    sortRules.replaceChildren(...Array.from(sortMode.options, (option) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'tb-btn secondary';
      button.setAttribute('role', 'menuitemradio');
      button.setAttribute('aria-checked', String(option.selected));
      button.textContent = option.textContent;
      button.onclick = () => {
        if (sortMode.value === option.value) return;
        sortMode.value = option.value;
        sortMode.dispatchEvent(new Event('change'));
      };
      return button;
    }));
    moreMenu.classList.remove('hidden');
    moreButton.setAttribute('aria-expanded', 'true');
    entries()[0]?.focus();
  };
  moreButton.onclick = () => {
    if (moreMenu.classList.contains('hidden')) openMore();
    else closeMore(true);
  };
  moreButton.addEventListener('keydown', (event) => {
    if (event.key === 'ArrowDown') { event.preventDefault(); openMore(); }
  });
  moreMenu.addEventListener('keydown', (event) => {
    if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return;
    event.preventDefault();
    const items = entries();
    if (!items.length) return;
    const i = items.indexOf(document.activeElement);
    const next = event.key === 'Home' ? 0 : event.key === 'End' ? items.length - 1 :
      (i + (event.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length;
    items[next].focus();
  });
  moreMenu.addEventListener('click', (event) => {
    const action = event.target.closest('button');
    if (action) closeMore(action.id !== 'btnWorkspaceSort');
  });
  moreWrap.addEventListener('focusout', (event) => { if (!moreWrap.contains(event.relatedTarget)) closeMore(); });
  document.addEventListener('pointerdown', (event) => { if (!moreWrap.contains(event.target)) closeMore(); });
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && !moreMenu.classList.contains('hidden')) {
      event.preventDefault();
      closeMore(true);
    }
  });
  // Keep feedback above the batch actions, including when translated buttons wrap.
  const batchBar = $('#batchBar');
  new ResizeObserver(() => {
    const bounds = batchBar.getBoundingClientRect();
    const bottom = bounds.height ? window.innerHeight - bounds.top + 12 : 24;
    document.documentElement.style.setProperty('--toast-bottom', bottom + 'px');
  }).observe(batchBar);
  $('#btnBatchExit').onclick = () => { if (multiSelect) toggleMultiSelect(); };
  $('#btnBatchSelectAll').onclick = selectAllVisible;
  $('#btnBatchClear').onclick = () => { selectedNotes.clear(); syncSelectedVisual(); };
  $('#btnBatchArrange').onclick = () => {
    if (arrangeSelectedNotes()) toast(t('toast_batch_arranged'));
  };
  $('#btnBatchDelete').onclick = batchDeleteSelected;
  $('#btnBatchMove').onclick = batchMoveSelected;

  // 撤销 / 重做按钮
  $('#btnUndo').onclick = undo;
  $('#btnRedo').onclick = redo;

  $('#viewBoard').onclick = () => setViewMode('board');
  $('#viewMemo').onclick = () => setViewMode('memo');
  $('#viewTodo').onclick = () => setViewMode('todo');
  $('#viewDoc').onclick = () => setViewMode('doc');

  $$('#filterbar .chip[data-group]').forEach((c) => {
    c.onclick = () => setFilter('group', c.dataset.group);
  });

  // 归档视图开关：点击切换「只看归档/回到常规视图」
  const archiveChip = $('#btnArchiveFilter');
  if (archiveChip) {
    archiveChip.onclick = () => {
      filter.archive = !filter.archive;
      renderGroupChips();
      renderAll();
    };
  }

  const nav = $('#filterbar');
  // The compact rail only shows colour dots. Reuse its real filters and order.
  function fillScope(scope, includeAdd) {
    const choices = nav.querySelectorAll('.filter-scope .chip, #groupChips .chip' + (includeAdd ? ', #btnAddGroup' : ''));
    scope.replaceChildren(...Array.from(choices, chip => {
      const button = document.createElement('button');
      button.type = 'button';
      const icon = chip.querySelector('.ui-icon, .dot');
      if (icon) button.append(icon.cloneNode(true));
      const label = document.createElement('span');
      label.textContent = chip.id === 'btnAddGroup' ? t('new_group') : chip.textContent.trim();
      button.append(label);
      const active = chip.classList.contains('active');
      if (chip.id !== 'btnAddGroup') button.setAttribute('aria-pressed', String(active));
      button.autofocus = active;
      button.onclick = () => {
        scope.hidePopover();
        if (!active) chip.click();
      };
      return button;
    }));
  }
  function scopeKeys(event) {
    const scope = event.currentTarget;
    if (!['ArrowDown', 'ArrowUp', 'End', 'Home'].includes(event.key)) return;
    event.preventDefault();
    const choices = Array.from(scope.children);
    const index = choices.indexOf(document.activeElement);
    const next = event.key === 'Home' ? 0 : event.key === 'End' ? choices.length - 1 :
      (index + (event.key === 'ArrowUp' ? -1 : 1) + choices.length) % choices.length;
    choices[next]?.focus();
  }
  const scope = $('#workspaceScope');
  scope.addEventListener('beforetoggle', event => {
    if (event.newState !== 'open') return;
    const memoScope = $('#memoScope');
    const inMemo = (event.source || document.activeElement) === memoScope;
    const anchor = (inMemo ? memoScope : $('.workspace-context')).getBoundingClientRect();
    scope.style.left = (inMemo ? Math.min(anchor.left, innerWidth - Math.min(296, innerWidth / 2) - 12) : anchor.left) + 'px';
    scope.style.top = anchor.bottom + 7 + 'px';
    fillScope(scope, false);
  });
  scope.addEventListener('keydown', scopeKeys);
  $('#railGroups').addEventListener('keydown', scopeKeys);
  SidebarGroups.bind($('#groupChips'));
  const navToggle = $('#btnWorkspaceNav');
  const setNav = (open) => {
    nav.classList.toggle('workspace-nav-open', open);
    navToggle.setAttribute('aria-expanded', String(open));
  };
  const narrowNav = window.matchMedia('(max-width: 820px)');
  const fitsSingleRow = window.matchMedia('(min-width: 1080px)');
  const header = $('#workspaceHeader');
  const titlebar = $('#titlebar');
  const content = $('#workspaceContent');
  const gear = $('#btnSettings');
  // Keep one set of controls, including the native shortcuts, menu state and focus.
  function placeHeader(singleRow) {
    const focused = document.activeElement;
    if (singleRow !== (header.parentElement === titlebar)) {
      if (singleRow) titlebar.insertBefore(header, $('.tb-center', titlebar));
      else content.prepend(header);
    }
    placeSettingsButton();
    if (focused instanceof HTMLElement && (header.contains(focused) || focused === gear)) {
      focused.focus({ preventScroll:true });
    }
  }
  const collapse = $('#btnSidebarToggle');
  const desktop = $('#desktopNotes');
  const gadgets = $('#canvasGadgetEntries');
  const railGroups = $('#railGroups');
  const panels = [scope, desktop, gadgets, railGroups];
  function dismissPanels() {
    for (const panel of panels) if (panel.matches(':popover-open')) panel.hidePopover();
  }
  window.addEventListener('resize', dismissPanels);
  nav.querySelector('.workspace-nav-items').addEventListener('scroll', dismissPanels);
  // Reuse the real controls (scene switching, drag creation and keyboard focus).
  // Native popovers escape the scrolling rail without changing its width.
  for (const trigger of nav.querySelectorAll('.rail-shortcut')) {
    const panel = document.getElementById(trigger.getAttribute('popovertarget'));
    panel.addEventListener('beforetoggle', event => {
      if (event.newState !== 'open') return;
      if (panel === railGroups) fillScope(panel, true);
      if (panel === desktop) desktop.open = true;
      const anchor = trigger.getBoundingClientRect();
      panel.style.setProperty('--rail-top', anchor.top + 'px');
    });
  }
  desktop.addEventListener('click', event => {
    if (desktop.matches(':popover-open') && event.target.closest('.dn-row, .dn-repin')) desktop.hidePopover();
  });
  desktop.addEventListener('toggle', () => {
    if (!desktop.open && desktop.matches(':popover-open')) desktop.hidePopover();
  });
  const railKey = 'note-memo.sidebar-compact';
  let compact = false;
  try { compact = localStorage.getItem(railKey) === '1'; } catch {}
  function setCompact(value) {
    compact = value;
    const rail = value && !narrowNav.matches;
    const workspace = $('#workspace');
    const changed = workspace.classList.contains('sidebar-compact') !== rail;
    if (changed) {
      dismissPanels();
      desktop.open = false;
      for (const panel of [desktop, gadgets]) panel.popover = rail ? 'auto' : null;
    }
    workspace.classList.toggle('sidebar-compact', rail);
    placeHeader(rail && fitsSingleRow.matches);
    if (changed && state.settings.viewMode === 'board' && !docPickerReturn) syncBoardSize();
    const key = rail ? 'sidebar_expand' : 'sidebar_collapse';
    collapse.dataset.i18nTitle = collapse.dataset.i18nAriaLabel = key;
    if (collapse.hasAttribute('data-tip-text')) collapse.dataset.tipText = t(key);
    else collapse.title = t(key);
    collapse.setAttribute('aria-label', t(key));
    collapse.setAttribute('aria-expanded', String(!rail));
  }
  collapse.onclick = () => {
    setCompact(!compact);
    try { localStorage.setItem(railKey, compact ? '1' : '0'); } catch {}
  };
  const add = $('#btnAdd');
  const navItems = nav.querySelector('.workspace-nav-items');
  const fixedNav = nav.querySelector('.workspace-nav-fixed');
  const updateNavScrolling = () => {
    if (!navItems.clientHeight) return;
    const style = getComputedStyle(navItems);
    const spacing = parseFloat(style.paddingTop) + parseFloat(style.paddingBottom) + parseFloat(style.rowGap);
    // Keep room for almost three group rows; a shorter sidebar scrolls as one region.
    navItems.classList.toggle('workspace-nav-overflow', navItems.clientHeight - fixedNav.offsetHeight - spacing < 100);
  };
  const navResize = new ResizeObserver(updateNavScrolling);
  navResize.observe(navItems);
  navResize.observe(fixedNav);
  const placeAdd = () => {
    setCompact(compact);
    if (narrowNav.matches) {
      $('.workspace-heading', header).append(add,$('#btnTemplates'));
      return;
    }
    fixedNav.prepend(add,$('#btnTemplates'));
    setNav(false);
  };
  narrowNav.addEventListener('change', placeAdd);
  fitsSingleRow.addEventListener('change', () => setCompact(compact));
  placeAdd();
  navToggle.onclick = () => {
    const open = !nav.classList.contains('workspace-nav-open');
    setNav(open);
    if (open) (nav.querySelector('.chip.active') || nav.querySelector('.chip')).focus();
  };
  document.addEventListener('pointerdown', (event) => {
    if ($('#settingsPanel').classList.contains('hidden') &&
        !nav.contains(event.target) && !navToggle.contains(event.target) &&
        !event.target.closest('.group-edit-pop')) setNav(false);
  });
  document.addEventListener('keydown', (event) => {
    if (!event.defaultPrevented && event.key === 'Escape' && nav.classList.contains('workspace-nav-open') && navToggle.offsetWidth && $('#settingsPanel').classList.contains('hidden')) {
      setNav(false);
      navToggle.focus();
    }
  });
  nav.addEventListener('click', (event) => {
    if (event.composedPath().some((el) => el instanceof Element && el.matches('.filter-scope .chip, #groupChips .chip, #canvasShortcuts .ct-btn, #canvasGadgetEntries .chip'))) {
      if (nav.classList.contains('workspace-nav-open') && navToggle.offsetWidth) navToggle.focus();
      setNav(false);
    }
  }, true);
}

  return { bindBatch };
}));
