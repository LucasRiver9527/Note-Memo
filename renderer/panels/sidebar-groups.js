/* Sidebar order never changes the groups array, canvas scopes or recent suggestions. */
window.SidebarGroups = (() => {
  'use strict';

  const pinned = group => group.sidebarPinned === true;
  const manual = () => state.groups.some(group => Number.isSafeInteger(group.sidebarRank));
  const rank = group => Number.isSafeInteger(group.sidebarRank) ? group.sidebarRank : Number.MAX_SAFE_INTEGER;

  function ordered() {
    const groups = manual() ? state.groups.slice().sort((a, b) => rank(a) - rank(b))
      : BoardLayout.orderGroupsByRecent(state.groups, state.settings.recentGroups);
    return groups.sort((a, b) => Number(pinned(b)) - Number(pinned(a)));
  }

  function change(group, apply) {
    if (dataReadonly || !state.groups.includes(group)) return;
    pushUndo();
    apply();
    save();
    renderGroupChips();
    const current = Array.from($('#groupChips').children).find(el => el.dataset.groupId === group.id);
    current?.focus();
  }

  function togglePin(group) {
    change(group, () => {
      if (pinned(group)) delete group.sidebarPinned;
      else group.sidebarPinned = true;
    });
  }

  function reset(group) {
    change(group, () => {
      for (const item of state.groups) delete item.sidebarRank;
    });
  }

  function move(group, target, after) {
    if (!group || !target || group === target || pinned(group) !== pinned(target)) return;
    const list = ordered();
    const from = list.indexOf(group);
    if (from < 0 || !list.includes(target)) return;
    list.splice(from, 1);
    const to = list.indexOf(target) + Number(after);
    if (from === to) return;
    list.splice(to, 0, group);
    change(group, () => list.forEach((item, index) => { item.sidebarRank = index; }));
  }

  function bind(list) {
    const chip = event => event.target.closest('button[data-group-id]');
    const find = el => el && state.groups.find(item => item.id === el.dataset.groupId);
    let source = null;
    let indicator = null;
    function clearIndicator() {
      if (indicator) delete indicator.dataset.insert;
      indicator = null;
    }
    function end() {
      source = null;
      clearIndicator();
    }
    list.addEventListener('dragstart', event => {
      source = find(chip(event));
      if (dataReadonly || !source) { end(); event.preventDefault(); return; }
      event.dataTransfer.effectAllowed = 'move';
      event.dataTransfer.setData('application/x-note-memo-group', source.id);
    });
    list.addEventListener('dragover', event => {
      const el = chip(event);
      const target = find(el);
      if (el !== indicator) clearIndicator();
      if (!source || !target || source === target || pinned(source) !== pinned(target) ||
          !event.dataTransfer.types.includes('application/x-note-memo-group')) return;
      event.preventDefault();
      event.dataTransfer.dropEffect = 'move';
      const rect = el.getBoundingClientRect();
      indicator = el;
      el.dataset.insert = event.clientY < rect.top + rect.height / 2 ? 'before' : 'after';
    });
    list.addEventListener('dragleave', event => {
      if (!list.contains(event.relatedTarget)) clearIndicator();
    });
    list.addEventListener('dragend', end);
    list.addEventListener('drop', event => {
      if (source && indicator && chip(event) === indicator &&
          event.dataTransfer.getData('application/x-note-memo-group') === source.id) {
        event.preventDefault();
        move(source, find(indicator), indicator.dataset.insert === 'after');
      }
      end();
    });
    list.addEventListener('keydown', event => {
      if (!event.altKey || event.ctrlKey || event.metaKey || event.shiftKey ||
          !['ArrowUp', 'ArrowDown'].includes(event.key)) return;
      const el = chip(event);
      if (!el) return;
      event.preventDefault();
      const down = event.key === 'ArrowDown';
      move(find(el), find(down ? el.nextElementSibling : el.previousElementSibling), down);
    });
  }

  return { ordered, manual, togglePin, reset, bind };
})();

