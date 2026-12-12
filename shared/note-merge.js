(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.NoteMerge = factory();
})(globalThis, function () {
  'use strict';

  const DETACHED_EDIT_FIELDS = ['title', 'content', 'items', 'images', 'files', 'tables', 'color', 'textColor', 'opacity', 'fontSize', 'fontFamily', 'updatedAt'];

  function mergeDetachedEdits(baseNote, editedNote) {
    const merged = { ...baseNote };
    for (const field of DETACHED_EDIT_FIELDS) {
      if (field in editedNote) merged[field] = editedNote[field];
    }
    return merged;
  }

  return { mergeDetachedEdits };
});
