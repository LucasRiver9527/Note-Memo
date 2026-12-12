'use strict';

// 临时显隐只属于这次会话。单独唤起、新钉的窗口不参与下一次批量恢复。
function createDesktopVisibility(detachedWindows, notify) {
  const hidden = new Map();
  function release(win) {
    const cleanup = hidden.get(win);
    if (!cleanup) return;
    hidden.delete(win);
    win.removeListener('show', cleanup);
    win.removeListener('closed', cleanup);
    if (!hidden.size) notify(false);
  }
  function toggle() {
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
          const cleanup = () => release(win);
          hidden.set(win, cleanup);
          win.once('show', cleanup);
          win.once('closed', cleanup);
        } catch (err) { console.warn('[desktop] hide', err); }
      }
      if (hidden.size) notify(true);
    }
    return hidden.size > 0;
  }
  return { toggle, isHidden: () => hidden.size > 0 };
}

module.exports = { createDesktopVisibility };
