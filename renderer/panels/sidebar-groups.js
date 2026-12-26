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
    const transfer = 'application/x-note-memo-group';
    const reduced = matchMedia('(prefers-reduced-motion: reduce)');
    let drag = null;

    // Hit-test the original slots. A chip can move a whole row beneath a
    // stationary pointer without changing the intended insertion index.
    const offset = () => list.getBoundingClientRect().top - list.scrollTop;
    function resetPreview() {
      if (!drag || drag.to === drag.from) return;
      for (const {el} of drag.rows) {
        delete el.dataset.insert;
        el.style.removeProperty('--group-slide');
      }
      drag.to = drag.from;
    }
    function end() {
      resetPreview();
      drag = null;
      list.classList.remove('group-sorting');
    }
    list.addEventListener('dragstart', event => {
      const el = chip(event), source = find(el);
      if (dataReadonly || !source) { end(); event.preventDefault(); return; }
      event.dataTransfer.effectAllowed = 'move';
      event.dataTransfer.setData(transfer, source.id);
      const origin = offset();
      const rows = Array.from(list.children, node => {
        const box = node.getBoundingClientRect();
        return {el:node, top:box.top-origin, center:box.top-origin+box.height/2};
      });
      const from = rows.findIndex(row => row.el === el);
      drag = {source, rows, from, to:from};
    });
    list.addEventListener('dragover', event => {
      if (!drag || !event.dataTransfer.types.includes(transfer)) return;
      const {rows,from,source} = drag;
      if (!rows[from].el.isConnected || dataReadonly) return end();
      const y = event.clientY-offset();
      let to = rows.findIndex(row => y < row.center);
      if (to === -1) to = rows.length;
      if (to > from) to--;
      // Only neighbours in the same pinned section are valid destinations.
      const target = find(rows[to].el);
      if (!target || pinned(target) !== pinned(source)) {
        event.dataTransfer.dropEffect = 'none';
        resetPreview();
        return;
      }
      event.preventDefault();
      event.dataTransfer.dropEffect = 'move';
      if (to === drag.to) return;
      resetPreview();
      if (to === from) return;
      drag.to = to;
      list.classList.add('group-sorting');
      const direction = Math.sign(to-from);
      rows[from].el.dataset.insert = direction > 0 ? 'after' : 'before';
      for (let i=from; i!==to+direction; i+=direction) {
        const destination = i===from ? to : i-direction;
        rows[i].el.style.setProperty('--group-slide', (rows[destination].top-rows[i].top)+'px');
      }
    });
    list.addEventListener('dragleave', event => {
      if (!list.contains(event.relatedTarget)) resetPreview();
    });
    list.addEventListener('dragend', end);
    window.addEventListener('blur', end);
    window.addEventListener('resize', end);
    list.addEventListener('drop', event => {
      if (!drag) return;
      const {rows,source,to,from} = drag;
      end();
      if (!rows[from].el.isConnected || event.dataTransfer.getData(transfer) !== source.id) return;
      event.preventDefault();
      move(source, find(rows[to].el), to>from);
    });
    list.addEventListener('keydown', event => {
      if (!event.altKey || event.ctrlKey || event.metaKey || event.shiftKey ||
          !['ArrowUp', 'ArrowDown'].includes(event.key)) return;
      const el = chip(event);
      if (!el) return;
      event.preventDefault();
      const down = event.key === 'ArrowDown';
      const target = down ? el.nextElementSibling : el.previousElementSibling;
      if (!target) return;
      const delta = target.offsetTop - el.offsetTop;
      const current = el.dataset.groupId;
      move(find(el), find(target), down);
      if (el.isConnected || reduced.matches) return;
      for (const row of list.children) {
        if (row.dataset.groupId !== current && row.dataset.groupId !== target.dataset.groupId) continue;
        const shift = row.dataset.groupId === current ? -delta : delta;
        row.animate([{translate:'0 '+shift+'px'}, {translate:'0 0'}], {duration:120,easing:'ease-out'});
      }
    });
  }

  return { ordered, manual, togglePin, reset, bind };
})();

