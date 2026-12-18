// Keep selection on the board: the SVG itself is replaced when zooming or moving cards.
function bindLinkActions(board, canvas, available, redraw, cueLink) {
  const menu = document.createElement('div');
  menu.id = 'linkActions';
  menu.setAttribute('popover', 'auto');
  menu.setAttribute('role', 'group');
  document.body.append(menu);
  menu.addEventListener('toggle', () => {
    if (menu.matches(':popover-open')) return;
    menu.className = '';
    menu.replaceChildren();
  });
  let selected = null;
  const canAct = () => available() && !canvas.classList.contains('canvas-drawing');
  const groupOf = event => event.target.closest?.('#canvasLinks g[data-from]');
  const marked = (from, to) => selected?.from === from && selected.to === to;
  function clear() {
    if (!selected) return;
    selected = null;
    menu.hidePopover();
    board.querySelector('#canvasLinks .link-selected')?.classList.remove('link-selected');
    if (state.settings.showCanvasLinks === false) redraw();
  }
  function resolve(pair) {
    if (!pair || !canAct() || !boardEls.has(pair.from) || !boardEls.has(pair.to)) return;
    const source = state.notes.find(n => n.id === pair.from);
    const target = state.notes.find(n => n.id === pair.to);
    const link = source?.links?.find(l => l.targetId === pair.to);
    if (target && link) return { source, target, link };
  }
  function sync() {
    if (selected && resolve(selected)?.link !== selected.link) clear();
  }
  function select(group) {
    const { from, to } = group.dataset;
    const relation = resolve({ from, to });
    if (!relation) return;
    board.querySelector('#canvasLinks .link-selected')?.classList.remove('link-selected');
    selected = { from, to, link: relation.link };
    group.classList.add('link-selected');
    board.focus({ preventScroll: true });
  }
  async function apply(action) {
    const pair = selected;
    const current = resolve(pair);
    if (!current || current.link !== pair.link) return clear();
    menu.hidePopover();
    const { source, target, link } = current;
    if (action === 'edit') {
      const answer = promptModal(t('canvas_link_edit'), '', link.label);
      $('#pmInput').maxLength = 80;
      const value = await answer;
      if (value === null || value.trim() === link.label || resolve(pair)?.link !== link) return;
      pushUndo();
      link.label = value.trim();
    } else {
      if (action === 'reverse' && target.links?.some(item => item.targetId === source.id)) {
        toast(t('canvas_link_duplicate'));
        return;
      }
      pushUndo();
      source.links = source.links.filter(item => item !== link);
      if (!source.links.length) delete source.links;
      if (action === 'reverse') {
        (target.links ||= []).push({ ...link, targetId: source.id });
        cueLink(target.id, source.id, 'add');
      } else cueLink(source.id, target.id, 'remove');
    }
    clear();
    save();
    syncCanvasLinks();
  }

  function showMenu(event) {
    closePops();
    menu.className = 'color-pop ctx-menu';
    menu.replaceChildren();
    menu.setAttribute('aria-label', t('canvas_link_manage'));
    const add = (action, icon, key) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.dataset.action = action;
      button.className = 'cm-row' + (action === 'remove' ? ' cm-danger' : '');
      button.innerHTML = '<svg class="ui-icon cm-icon" aria-hidden="true"><use href="#ui-' + icon + '"/></svg><span class="cm-label"></span>';
      button.lastChild.textContent = t(key);
      if (action === 'remove') {
        const shortcut = document.createElement('span');
        shortcut.className = 'cm-key';
        shortcut.textContent = 'Del';
        button.append(shortcut);
      }
      button.onclick = () => apply(action);
      menu.append(button);
    };
    add('edit', 'pen', 'canvas_link_edit');
    add('reverse', 'reverse', 'canvas_link_reverse');
    add('remove', 'unlink', 'canvas_link_unlink');
    menu.showPopover();
    const pill = event.target.matches('rect,text') ? groupOf(event).querySelector('rect').getBoundingClientRect() : null;
    const below = Math.max(event.clientY + 8, (pill?.bottom || 0) + 8);
    const above = Math.min(event.clientY, pill?.top ?? event.clientY) - menu.offsetHeight - 8;
    menu.style.left = Math.max(8, Math.min(event.clientX, innerWidth - menu.offsetWidth - 8)) + 'px';
    menu.style.top = Math.max(8, below + menu.offsetHeight + 8 <= innerHeight ? below : above) + 'px';
    menu.firstChild.focus({ preventScroll: true });
  }
  board.tabIndex = -1;
  document.addEventListener('pointerdown', event => {
    if (!menu.contains(event.target) && !groupOf(event)) clear();
  }, true);
  document.addEventListener('focusin', event => {
    if (event.target !== board && !menu.contains(event.target)) clear();
  });
  canvas.addEventListener('scroll', () => menu.hidePopover(), { passive: true });
  window.addEventListener('resize', () => menu.hidePopover());
  for (const type of ['click', 'dblclick', 'contextmenu']) {
    board.addEventListener(type, event => {
      const group = groupOf(event);
      if (!group || !canAct() || spaceDown) return;
      event.preventDefault();
      event.stopPropagation();
      select(group);
      if (type === 'contextmenu') showMenu(event);
      if (type === 'dblclick') apply('edit');
    });
  }
  function onKey(event) {
    if (!selected || event.isComposing || event.defaultPrevented ||
        event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return;
    if (event.target !== board && !(menu.contains(event.target) && event.key === 'Delete')) return;
    if (!['Escape', 'Delete', 'Enter'].includes(event.key)) return;
    event.preventDefault();
    event.stopPropagation();
    if (event.key === 'Escape') clear();
    else if (!event.repeat) apply(event.key === 'Delete' ? 'remove' : 'edit');
  }
  menu.addEventListener('keydown', onKey);
  board.addEventListener('keydown', onKey);
  return { sync, marked, source: () => selected?.from };
}
