// The real layout is final on the first frame. Only the visual offset moves.
// Keep transient animation state out of snapshots, data files and editor DOM.
const WorkspaceMotion = (() => {
  const reduce = matchMedia('(prefers-reduced-motion: reduce)');
  const canvas = document.getElementById('canvas');
  const board = document.getElementById('board');
  let moving = [];
  let sheet = null;
  let travel = 0;
  let themeTransition = null;

  function skipTheme() {
    themeTransition?.skipTransition();
  }

  // Callers commit preferences immediately. Only the paint reads the latest
  // settings on the snapshot frame, so rapid changes cannot restore stale data.
  function theme(trigger) {
    if (themeTransition || reduce.matches || !document.startViewTransition ||
        document.hidden || !trigger?.isConnected) {
      skipTheme();
      applyTheme();
      return;
    }
    const root = document.documentElement;
    const box = trigger.getBoundingClientRect();
    const x = box.left + box.width/2, y = box.top + box.height/2;
    const radius = Math.ceil(Math.hypot(Math.max(x, innerWidth-x), Math.max(y, innerHeight-y)));
    root.style.setProperty('--theme-point', x + 'px ' + y + 'px');
    root.style.setProperty('--theme-reach', radius + 'px');
    root.classList.add('theme-reveal');
    const transition = themeTransition = document.startViewTransition(() => applyTheme());
    // Skipping a snapshot before its first frame rejects ready, but the
    // update still runs. Keep real rendering errors observable.
    transition.ready.catch(error => {
      if (error.name !== 'AbortError') console.warn('Theme transition skipped', error);
    });
    function clear() {
      themeTransition = null;
      root.classList.remove('theme-reveal');
      root.style.removeProperty('--theme-point');
      root.style.removeProperty('--theme-reach');
    }
    transition.finished.then(clear, error => { clear(); console.error('Theme update failed', error); });
  }

  function stopTravel() {
    if (travel) cancelAnimationFrame(travel);
    travel = 0;
  }

  function locate(card) {
    interrupt();
    const rect = card.getBoundingClientRect(), view = canvas.getBoundingClientRect();
    const w = canvas.clientWidth, h = canvas.clientHeight;
    const clamp = (v, max) => Math.max(0, Math.min(v, max));
    const x = clamp(canvas.scrollLeft + rect.left - view.left + (rect.width - w)/2, canvas.scrollWidth - w);
    const y = clamp(canvas.scrollTop + rect.top - view.top + (rect.height - h)/2, canvas.scrollHeight - h);
    const dx = canvas.scrollLeft - x, dy = canvas.scrollTop - y;
    const distance = Math.hypot(dx, dy);
    if (reduce.matches || distance < 3) return canvas.scrollTo(x, y);
    // For a distant result, show only the approach instead of flying across
    // several screens of unrelated notes. A second search takes over here.
    const span = Math.max(Math.abs(dx)/w, Math.abs(dy)/h);
    const scale = span > 1.2 ? .32/span : 1;
    const start = performance.now(), duration = Math.min(280, 175 + distance*scale*.17);
    function tick(now) {
      const fraction = Math.min(1, Math.max(0, (now - start)/duration));
      const remaining = scale * (1 - fraction) ** 3;
      canvas.scrollTo(x + dx*remaining, y + dy*remaining);
      travel = fraction < 1 ? requestAnimationFrame(tick) : 0;
    }
    tick(start);
  }

  function finishLayout() {
    if (!moving.length) return;
    for (const card of moving) {
      card.classList.remove('card-shift');
      card.style.removeProperty('--shift-from');
    }
    moving = [];
    board.classList.remove('shifting');
    scheduleCanvasLinks();
  }

  function captureLayout() {
    // Avoid a geometry pass over large collections or a temporary focus scene.
    if (reduce.matches || !boardEls.size || boardEls.size > 120 ||
        BoardNavigation.anchor || !board.offsetWidth) return;
    const positions = new Map();
    for (const [id, card] of boardEls) positions.set(id, card.getBoundingClientRect());
    return positions;
  }

  function moveCards(before) {
    if (!before || reduce.matches) return;
    const viewport = canvas.getBoundingClientRect();
    const zoom = boardZoom();
    const visible = r => r.right > viewport.left && r.left < viewport.right &&
      r.bottom > viewport.top && r.top < viewport.bottom;
    const changes = [];
    for (const [id, from] of before) {
      const card = boardEls.get(id);
      if (!card) continue;
      const to = card.getBoundingClientRect();
      if (!visible(from) && !visible(to)) continue;
      const dx = (from.left - to.left) / zoom, dy = (from.top - to.top) / zoom;
      if (Math.abs(dx) + Math.abs(dy) < 1) continue;
      changes.push({card, dx, dy});
      if (changes.length > 24) return;
    }
    if (!changes.length) return;
    board.classList.add('shifting');
    const batch = moving = changes.map(({card, dx, dy}) => {
      card.style.setProperty('--shift-from', dx + 'px ' + dy + 'px');
      card.classList.add('card-shift');
      return card;
    });
    const animations = batch.flatMap(card => card.getAnimations().filter(a => a.animationName === 'card-shift'));
    Promise.allSettled(animations.map(a => a.finished)).then(() => {
      if (batch === moving) finishLayout();
    });
  }

  // Only the visible portion becomes the transition surface, even for a long
  // document. No duplicate text, images, hit targets or focusable elements.
  function surface(element) {
    if (!element || reduce.matches) return;
    const box = element.getBoundingClientRect();
    const view = canvas.getBoundingClientRect();
    const left = Math.max(box.left, view.left), top = Math.max(box.top, view.top);
    const width = Math.min(box.right, view.left + canvas.clientWidth) - left;
    const height = Math.min(box.bottom, view.top + canvas.clientHeight) - top;
    if (width < 16 || height < 16) return;
    return {left, top, width, height};
  }

  function clearSheet() {
    sheet?.remove();
    sheet = null;
  }

  function detail(from, element, returning = false) {
    if (!from) return;
    const to = surface(element);
    if (!to) return;
    const host = document.getElementById('workspaceContent');
    const origin = host.getBoundingClientRect();
    const shape = document.createElement('div');
    shape.className = returning ? 'motion-sheet returning' : 'motion-sheet';
    shape.setAttribute('aria-hidden', 'true');
    Object.assign(shape.style, {
      left: to.left - origin.left + 'px', top: to.top - origin.top + 'px',
      width: to.width + 'px', height: to.height + 'px',
      backgroundColor: getComputedStyle(element).getPropertyValue('--note-color').trim() || 'var(--bg)'
    });
    shape.style.setProperty('--sheet-from', 'translate(' + (from.left - to.left) + 'px,' +
      (from.top - to.top) + 'px) scale(' + from.width/to.width + ',' + from.height/to.height + ')');
    sheet = shape;
    host.appendChild(shape);
    const animation = shape.getAnimations()[0];
    if (!animation) return clearSheet();
    const done = () => { if (sheet === shape) clearSheet(); };
    animation.finished.then(done, done);
  }

  function interrupt() {
    stopTravel();
    finishLayout();
    clearSheet();
  }
  // A drag handler must see the currently painted position before we settle.
  canvas.addEventListener('pointerdown', interrupt);
  canvas.addEventListener('pointerdown', stopTravel, true);
  canvas.addEventListener('keydown', stopTravel, true);
  canvas.addEventListener('wheel', interrupt, {capture:true, passive:true});
  canvas.addEventListener('beforeinput', interrupt, true);
  window.addEventListener('resize', interrupt);
  window.addEventListener('resize', skipTheme);
  document.addEventListener('pointerdown', skipTheme, true);
  document.addEventListener('keydown', skipTheme, true);
  reduce.addEventListener('change', skipTheme);
  reduce.addEventListener('change', interrupt);
  return { captureLayout, moveCards, surface, detail, interrupt, locate, stopTravel, theme };
})();
