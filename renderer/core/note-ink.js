// Both surfaces use the card's local SVG units, independent of board zoom.
(function (root) {
  const svg = tag => document.createElementNS('http://www.w3.org/2000/svg', tag);
  function append(layer, stroke) {
    const path = svg('path');
    path.setAttribute('stroke', stroke.color === 'auto' ? 'currentColor' : stroke.color);
    path.setAttribute('stroke-width', stroke.width);
    if (stroke.tool === 'marker') path.classList.add('ink-marker');
    const commands = stroke.points.map(p => p.join(' ')).join(' L ');
    path.setAttribute('d', 'M ' + commands + (stroke.points.length === 1 ? ' l .01 0' : ''));
    layer.append(path);
    return path;
  }

  function project(host, note) {
    host.querySelector('.desktop-ink')?.remove();
    if (!note.ink?.length) return;
    const layer = svg('svg');
    layer.classList.add('desktop-ink');
    layer.setAttribute('aria-hidden', 'true');
    const size = (n, fallback) => Number.isFinite(n) && n > 0 ? n : fallback;
    const width = size(note.w, 240), height = size(note.h, 180);
    layer.setAttribute('viewBox', [0, 0, width, height].join(' '));
    layer.setAttribute('preserveAspectRatio', 'xMidYMid meet');
    // Clip strokes at the card edge even when a wider window leaves side margins.
    const card = svg('svg');
    card.setAttribute('width', String(width));
    card.setAttribute('height', String(height));
    card.setAttribute('overflow', 'hidden');
    for (const stroke of note.ink) append(card, stroke);
    layer.append(card);
    host.append(layer);
  }
  root.NoteInk = { append, project };
})(window);
