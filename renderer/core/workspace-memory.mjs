// 只在当前设备记位置。搜索词、便签内容、选区和临时操作模式不写入。
const STORAGE_KEY = 'note-memo.workspace.v1';
const limit = 128;
const coordinate = value => Number.isFinite(value) && value > 0 ? value : 0;

export function createWorkspaceMemory({ canvas, storage, clampZoom }) {
  let group = 'all', reading = null, active = null, zoom = 1, timer;
  const positions = new Map();
  // Like recent positions, named views only belong to this device. Keep
  // deliberate saves independent of best-effort scroll writes and eviction.
  const markKey = 'note-memo.bookmarks.v1';
  let marks = [];
  try {
    const raw = JSON.parse(storage?.getItem(markKey) || '[]');
    if (Array.isArray(raw)) marks = raw.filter(m => m && typeof m.id === 'string' &&
      typeof m.group === 'string' && typeof m.name === 'string' && m.name.trim() &&
      Number.isFinite(m.x) && Number.isFinite(m.y) && Number.isFinite(m.zoom));
  } catch { /* Ignore invalid local geometry. */ }

  function commitMarks(next) {
    try {
      if (!storage) return false;
      storage.setItem(markKey, JSON.stringify(next));
      marks = next;
      return true;
    } catch { return false; }
  }

  function bookmarks(scope) {
    return marks.filter(m => m.group === scope).map(m => ({
      ...m, x:coordinate(m.x), y:coordinate(m.y), zoom:clampZoom(m.zoom)
    }));
  }
  function setBookmark(scope, id, name, view) {
    const index = marks.findIndex(m => m.id === id && m.group === scope);
    if (name === null) return index >= 0 && commitMarks(marks.filter((_,i) => i !== index));
    name = name.trim().slice(0,64);
    if (!name) return false;
    if (index >= 0) return commitMarks(marks.map((m,i) => i === index ? {...m,name} : m));
    if (!view) return false;
    return commitMarks([...marks,{id,group:scope,name,x:coordinate(view.x),y:coordinate(view.y),zoom:clampZoom(view.zoom)}]);
  }
  function pruneMarks(groups) {
    const valid = new Set(['all','ungrouped',...groups.map(g => g.id)]);
    const next = marks.filter(m => valid.has(m.group));
    if (next.length !== marks.length) commitMarks(next);
  }
  try {
    const saved = JSON.parse(storage?.getItem(STORAGE_KEY) || 'null');
    if (typeof saved?.group === 'string') group = saved.group;
    if (typeof saved?.reading === 'string') reading = saved.reading;
    if (Array.isArray(saved?.positions)) {
      for (const entry of saved.positions.slice(-limit)) {
        if (!Array.isArray(entry) || typeof entry[0] !== 'string' || !entry[1]) continue;
        const [key, pos] = entry;
        positions.set(key, { x: coordinate(pos.x), y: coordinate(pos.y), zoom: clampZoom(pos.zoom) });
      }
    }
  } catch { /* 缓存损坏或不可用不影响工作区启动。 */ }

  function capture() {
    if (!active || !canvas.clientWidth || canvas.classList?.contains('is-focusing')) return;
    positions.delete(active);
    positions.set(active, { x: canvas.scrollLeft, y: canvas.scrollTop, zoom });
    if (positions.size > limit) positions.delete(positions.keys().next().value);
  }
  function flush() {
    clearTimeout(timer);
    capture();
    try { storage?.setItem(STORAGE_KEY, JSON.stringify({ group, reading, positions: [...positions] })); }
    catch { /* 存储受限时保留会话内位置。 */ }
  }
  function schedule() {
    clearTimeout(timer);
    timer = setTimeout(flush, 180);
  }
  function initial(state) {
    pruneMarks(state.groups);
    if (group !== 'ungrouped' && !state.groups.some(g => g.id === group)) group = 'all';
    const note = state.notes.find(n => n.id === reading);
    if (state.settings.viewMode !== 'doc' || !note || note.archived || note.desktopPin || note.gadget ||
        state.settings.collapsedGroups?.[note.groupId] ||
        (group !== 'all' && (note.groupId || 'ungrouped') !== group)) reading = null;
    const picker = positions.get(JSON.stringify(['doc', group, null]));
    return { group, reading, left: picker?.x || 0, top: picker?.y || 0 };
  }
  // 在旧视图卸载前记录滚动值，新视图计算完布局再恢复。
  function prepare(settings, filter, mode, docId, transient = false) {
    const temporary = transient || filter.archive || !!filter.query.trim();
    const key = temporary ? null : JSON.stringify([mode, filter.group, mode === 'doc' ? docId : null]);
    if (key === active && !(mode === 'doc' && docId && key)) return;
    capture();
    active = key;
    if (!key) return;
    const saved = positions.get(key);
    group = filter.group;
    reading = settings.viewMode === 'doc' && mode === 'doc' ? docId : null;
    if (mode === 'board') {
      zoom = clampZoom(saved?.zoom ?? (positions.size ? 1 : settings.boardZoom));
      settings.boardZoom = zoom;
    }
    schedule();
    return () => canvas.scrollTo(saved?.x || 0, saved?.y || 0);
  }
  function reset() {
    clearTimeout(timer);
    active = null;
    group = 'all';
    reading = null;
    positions.clear();
    marks = [];
    try { storage?.removeItem(markKey); } catch {}
    try { storage?.removeItem(STORAGE_KEY); } catch {}
  }
  canvas.addEventListener('scroll', schedule, { passive: true });
  return { initial, prepare, reset, flush, bookmarks, setBookmark, pruneMarks, setZoom(value) { zoom = clampZoom(value); schedule(); } };
}
