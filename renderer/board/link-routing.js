// Board coordinates only. Keep ordinary curves unless another card crosses the path.
function createLinkRouter(cards, width, height) {
  const cells = new Map();
  const pitch = 320;
  const all = Array.from(cards);
  const large = [];
  function visit(left, top, right, bottom, fn) {
    // Large imported coordinates must not cause millions of empty cell probes.
    if ((1 + Math.ceil((right - left) / pitch)) * (1 + Math.ceil((bottom - top) / pitch)) > 4096) return false;
    for (let x = Math.floor(left / pitch); x <= Math.floor(right / pitch); x++) {
      for (let y = Math.floor(top / pitch); y <= Math.floor(bottom / pitch); y++) fn(x + ':' + y);
    }
    return true;
  }
  for (const card of all) {
    const w = card.width / 2, h = card.height / 2;
    const indexed = visit(card.x - w, card.y - h, card.x + w, card.y + h, key => {
      if (!cells.has(key)) cells.set(key, []);
      cells.get(key).push(card);
    });
    if (!indexed) large.push(card);
  }

  function obstacles(a, b, x1, y1, x2, y2, pad) {
    const found = new Set();
    const left = Math.min(x1, x2) - pad, top = Math.min(y1, y2) - pad;
    const right = Math.max(x1, x2) + pad, bottom = Math.max(y1, y2) + pad;
    const check = c => {
      if (c !== a && c !== b && c.x + c.width / 2 > left && c.x - c.width / 2 < right &&
          c.y + c.height / 2 > top && c.y - c.height / 2 < bottom) found.add(c);
    };
    const indexed = visit(left, top, right, bottom, key => {
      cells.get(key)?.forEach(check);
    });
    (indexed ? large : all).forEach(check);
    return [...found];
  }

  // Look for a clear lane on either side. Try the short detour before going around a second row.
  function detour(a, b, horizontal, side, shift) {
    const [u, v, w, h, limit] = horizontal ? ['x', 'y', 'width', 'height', height] : ['y', 'x', 'height', 'width', width];
    const pos = (x, y) => horizontal ? { x, y } : { x: y, y: x };
    const distance = b[u] - a[u];
    if (Math.abs(distance) < 36) return null;
    const anchor = card => card[u] + Math.max(-card[w] / 3, Math.min(card[w] / 3, shift));
    const x1 = anchor(a), x2 = anchor(b);
    const y1 = a[v] + side * a[h] / 2, y2 = b[v] + side * b[h] / 2;
    const hits = (x, y, xx, yy, pad) => {
      const p = pos(x, y), q = pos(xx, yy);
      return obstacles(a, b, p.x, p.y, q.x, q.y, pad);
    };
    let lane = side * (Math.max(side * y1, side * y2) + 14);
    for (let i = 0; i < 6; i++) {
      if (lane < 10 || lane > limit - 10) return null;
      if (hits(x1, y1, x1, lane, 4).length || hits(x2, y2, x2, lane, 4).length) return null;
      const blockers = hits(x1, lane, x2, lane, 7);
      if (blockers.length) {
        for (const c of blockers) lane = side * Math.max(side * lane, side * c[v] + c[h] / 2 + 12);
        continue;
      }
      const r = Math.min(16, Math.abs(lane - y1), Math.abs(lane - y2), Math.abs(x2 - x1) / 3);
      const turn = Math.sign(distance) * r;
      const xy = (x, y) => { const p = pos(x, y); return p.x + ' ' + p.y; };
      return {
        d: ['M', xy(x1, y1), 'L', xy(x1, lane - side * r), 'Q', xy(x1, lane), xy(x1 + turn, lane),
          'L', xy(x2 - turn, lane), 'Q', xy(x2, lane), xy(x2, lane - side * r), 'L', xy(x2, y2)].join(' '),
        end: pos(x2, y2), tangent: pos(0, -side), label: pos((x1 + x2) / 2, lane),
        length: Math.abs(x2 - x1) + Math.abs(lane - y1) + Math.abs(lane - y2)
      };
    }
    return null;
  }

  function route(a, b, start, c1, c2, end, reciprocal, shift) {
    const nearby = obstacles(a, b, start.x, start.y, end.x, end.y, 22);
    if (!nearby.length) return null;
    let blocked = false;
    const steps = Math.max(8, Math.min(128, Math.ceil(Math.hypot(end.x - start.x, end.y - start.y) / 32)));
    for (let i = 0; i <= steps && !blocked; i++) {
      const t = i / steps, s = 1 - t;
      const at = k => s ** 3 * start[k] + 3 * s * s * t * c1[k] + 3 * s * t * t * c2[k] + t ** 3 * end[k];
      const x = at('x'), y = at('y');
      blocked = nearby.some(c => Math.abs(c.x - x) < c.width / 2 + 4 && Math.abs(c.y - y) < c.height / 2 + 4);
    }
    if (!blocked) return null;
    const horizontal = Math.abs(b.x - a.x) >= Math.abs(b.y - a.y);
    const side = b[horizontal ? 'x' : 'y'] > a[horizontal ? 'x' : 'y'] ? -1 : 1;
    const first = detour(a, b, horizontal, side, shift);
    if (first && reciprocal) return first;
    const other = detour(a, b, horizontal, -side, shift);
    if (!other || (first && first.length <= other.length)) return first;
    return other;
  }

  // Captions must also avoid the two endpoints. Keep them out of the path index
  // so that editing a title never changes the geometry of subsequent arrows.
  const labels = new Map();
  route.reserveLabel = (x, y, w, h) => {
    const left = x - w / 2 - 1, right = x + w / 2 + 1;
    const top = y - h / 2 - 1, bottom = y + h / 2 + 1;
    if (left < 0 || top < 0 || right > width || bottom > height ||
        obstacles(null, null, left, top, right, bottom, 0).length) return false;
    const keys = [];
    if (!visit(left, top, right, bottom, key => keys.push(key))) return false;
    if (keys.some(key => labels.get(key)?.some(r =>
      left < r.right && right > r.left && top < r.bottom && bottom > r.top))) return false;
    const rect = { left, top, right, bottom };
    for (const key of keys) {
      if (!labels.has(key)) labels.set(key, []);
      labels.get(key).push(rect);
    }
    return true;
  };
  return route;
}

if (typeof module === 'object' && module.exports) module.exports = { createLinkRouter };
