// Build the footer counts in one pass, including incoming links from other groups.
export function linkCounts(notes) {
  const ids = new Set(notes.map(n => n.id));
  const counts = new Map();
  const increment = id => counts.set(id, (counts.get(id) || 0) + 1);
  for (const source of notes) {
    for (const { targetId } of source.links || []) {
      if (source.id === targetId || !ids.has(targetId)) continue;
      increment(source.id);
      increment(targetId);
    }
  }
  return counts;
}

export function createLinkNavigator({ canvas, back, getRelations, openManager, navigate, t }) {
  const menu = document.createElement('div');
  menu.id = 'linkNavigator';
  menu.setAttribute('popover', 'auto');
  menu.setAttribute('role', 'group');
  document.body.append(menu);
  const dismiss = () => menu.hidePopover();
  let openedLeft, openedTop;
  canvas.addEventListener('scroll', () => {
    // A scroll from locating the note can arrive after the popover has opened.
    if (menu.matches(':popover-open') &&
        (canvas.scrollLeft !== openedLeft || canvas.scrollTop !== openedTop)) dismiss();
  }, { passive: true });
  window.addEventListener('resize', dismiss);

  function show(anchor, id, keyboard) {
    menu.replaceChildren();
    menu.setAttribute('aria-label', t('linked_notes'));
    const add = (title, label, action) => {
      const button = document.createElement('button');
      button.type = 'button';
      const name = document.createElement('span');
      name.textContent = title;
      button.append(name);
      if (label) {
        const meta = document.createElement('small');
        meta.textContent = label;
        button.append(meta);
      }
      button.onclick = () => { dismiss(); action(); };
      menu.append(button);
    };
    for (const { source, target, link } of getRelations(id)) {
      const outgoing = source.id === id;
      const note = outgoing ? target : source;
      const direction = t(outgoing ? 'link_to' : 'link_from');
      const meta = [direction, link.label, note.desktopPin && t('desktop_notes')].filter(Boolean).join(' · ');
      add(note.title?.trim() || t('untitled'), meta, () => navigate(note.id, anchor));
    }
    add(t('canvas_link_manage'), '', () => openManager(id, anchor));
    const rect = anchor.getBoundingClientRect();
    openedLeft = canvas.scrollLeft;
    openedTop = canvas.scrollTop;
    menu.showPopover();
    const x = Math.min(rect.left, window.innerWidth - menu.offsetWidth - 10);
    const y = rect.bottom + menu.offsetHeight + 14 > window.innerHeight ?
      rect.top - menu.offsetHeight - 6 : rect.bottom + 6;
    menu.style.left = Math.max(10, x) + 'px';
    menu.style.top = Math.max(10, y) + 'px';
    if (keyboard) menu.querySelector('button')?.focus({ preventScroll: true });
  }
  canvas.addEventListener('click', event => {
    const button = event.target.closest('.link-count');
    if (!button) return;
    event.stopPropagation();
    show(button, button.closest('.note').dataset.id, event.detail === 0);
  });

  let badges = new Map();
  function sync(notes, cards, disabled) {
    dismiss();
    const next = new Map();
    if (!disabled && cards.size) {
      for (const [id, count] of linkCounts(notes)) {
        const card = cards.get(id);
        if (!card) continue;
        let button = badges.get(id);
        if (!button || !card.contains(button)) {
          button = document.createElement('button');
          button.type = 'button';
          button.className = 'link-count';
          button.innerHTML = '<svg class="ui-icon" aria-hidden="true"><use href="#ui-link"/></svg><span></span>';
          card.querySelector('.note-foot .group-tag')?.after(button);
        }
        button.lastChild.textContent = String(count);
        button.setAttribute('aria-label', button.title = t('linked_notes') + ' · ' + count);
        next.set(id, button);
      }
    }
    for (const [id, button] of badges) if (next.get(id) !== button) button.remove();
    badges = next;
  }
  return { sync, back };
}
