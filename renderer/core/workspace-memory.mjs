// 只在当前设备记位置。搜索词、便签内容、选区和临时操作模式不写入。
const STORAGE_KEY = 'note-memo.workspace.v1';
const limit = 128;
const coordinate = value => Number.isFinite(value) && value > 0 ? value : 0;

export function createWorkspaceMemory({ canvas, storage, clampZoom }) {
  let group = 'all', reading = null, active = null, zoom = 1, timer;
  const positions = new Map();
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
    try { storage?.removeItem(STORAGE_KEY); } catch {}
  }
  canvas.addEventListener('scroll', schedule, { passive: true });
  return { initial, prepare, reset, flush, setZoom(value) { zoom = clampZoom(value); schedule(); } };
}
