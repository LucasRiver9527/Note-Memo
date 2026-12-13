(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.NoteMerge = factory();
})(globalThis, function () {
  'use strict';

  const DETACHED_EDIT_FIELDS = ['title', 'content', 'items', 'images', 'files', 'tables', 'color', 'textColor', 'opacity', 'fontSize', 'fontFamily', 'updatedAt', 'contentLocked'];

  function mergeDetachedEdits(baseNote, editedNote) {
    const merged = { ...baseNote };
    for (const field of DETACHED_EDIT_FIELDS) {
      if (field in editedNote) merged[field] = editedNote[field];
    }
    return merged;
  }

  // 结构撤销只能恢复布局、分组等信息。锁定状态由用户显式切换，不能被旧快照改写。
  function preserveContentLock(snapshot, current) {
    if (!current || current.gadget) return snapshot;
    const next = { ...snapshot };
    if (current.contentLocked) {
      for (const key of ['type', 'title', 'content', 'items', 'images', 'files', 'tables', 'ink', 'updatedAt']) {
        next[key] = current[key];
      }
    }
    if ('contentLocked' in current) next.contentLocked = current.contentLocked;
    else delete next.contentLocked;
    return next;
  }

  return { mergeDetachedEdits, preserveContentLock };
});
