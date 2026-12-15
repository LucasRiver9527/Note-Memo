'use strict';

// 临时显隐只属于这次会话。单独唤起、新钉的窗口不参与下一次批量恢复。
function createDesktopVisibility(detachedWindows, notify) {
  const hidden = new Map();
  // A scene with no members must not cancel "hide all".
  let hiddenInEmptyScene = false;
  const isHidden = () => hiddenInEmptyScene || hidden.size > 0;
  function release(win) {
    const cleanup = hidden.get(win);
    if (!cleanup) return;
    hidden.delete(win);
    win.removeListener('show', cleanup);
    win.removeListener('closed', cleanup);
    if (!isHidden()) notify(false);
  }
  function track(win) {
    if (hidden.has(win)) return;
    const cleanup = () => release(win);
    hidden.set(win, cleanup);
    win.once('show', cleanup);
    win.once('closed', cleanup);
  }
  function switchTo(selected) {
    const hideAll = isHidden();
    hiddenInEmptyScene = hideAll;
    for (const win of [...hidden.keys()]) release(win);
    for (const [id,win] of detachedWindows) {
      if (win.notePinPending || win.isDestroyed()) continue;
      if (selected && !selected.has(id)) win.hide();
      else if (hideAll) { win.hide(); track(win); }
      else { if (win.isMinimized()) win.restore(); win.showInactive(); }
    }
    hiddenInEmptyScene = hideAll && !hidden.size && detachedWindows.size > 0;
    if (hideAll && !isHidden()) notify(false);
  }
  function toggle() {
    if (hiddenInEmptyScene) {
      hiddenInEmptyScene = false;
      notify(false);
      return false;
    }
    if (hidden.size) {
      for (const win of [...hidden.keys()]) {
        try {
          if (!win.isDestroyed()) win.showInactive();
          if (win.isDestroyed() || win.isVisible()) release(win);
        } catch (err) { console.warn('[desktop] restore', err); }
      }
    } else {
      for (const win of detachedWindows.values()) {
        if (win.notePinPending || win.isDestroyed() || !win.isVisible() || win.isMinimized()) continue;
        try {
          win.hide();
          if (win.isDestroyed() || win.isVisible()) continue;
          track(win);
        } catch (err) { console.warn('[desktop] hide', err); }
      }
      if (hidden.size) notify(true);
    }
    return hidden.size > 0;
  }
  return { toggle, switchTo, isHidden };
}

module.exports = { createDesktopVisibility };
