'use strict';

const { resolveWindowBounds } = require('../../window-bounds.js');
const { SNAP_INSET, sameBounds } = require('../../desktop-snap.js');

const ROLL_HEIGHT = 44;
const NOTE_WIDTH = 220;
const NOTE_HEIGHT = 150;

// The saved rectangle always carries the *expanded* dimensions. Its origin
// belongs to the visible window, including a strip dragged to another display.
function noteFrame(screen, layout, rolled, defaultHeight = 240) {
  const wasRolled = layout?.rolled === true;
  const options = { defaultWidth: 300, defaultHeight, minWidth: NOTE_WIDTH, minHeight: NOTE_HEIGHT };
  const full = resolveWindowBounds(screen, layout, { ...options, matchHeight: wasRolled ? ROLL_HEIGHT : undefined });
  const strip = resolveWindowBounds(screen, { ...layout, height: ROLL_HEIGHT }, {
    ...options, minHeight: ROLL_HEIGHT, matchHeight: wasRolled ? ROLL_HEIGHT : full.height
  });
  const visible = rolled ? strip : full;
  if (wasRolled !== rolled) {
    // Keep a bottom snap anchored. Else keep the title in place, moving it
    // up only as much as needed to fit the expanded paper on the same display.
    const from = wasRolled ? strip : full;
    const area = screen.getDisplayMatching(from).workArea;
    const bottom = area.y + area.height;
    const onBottom = Math.abs(bottom - from.y - from.height - SNAP_INSET) <= 1;
    // Windows can enforce a taller native minimum than the CSS header.
    // If unfolding would cross the work area, keep the normal edge margin.
    if (onBottom || (wasRolled && strip.y + full.height > bottom)) {
      visible.y = Math.max(area.y, bottom - SNAP_INSET - visible.height);
    }
  }
  return { visible, saved: rolled ? { ...full, x: strip.x, y: strip.y, rolled: true } : full };
}

function createNoteRoll(screen) {
  const frames = new WeakMap();
  const rolled = win => frames.get(win)?.saved.rolled === true;

  function capture(win, toggling = false) {
    const prior = frames.get(win);
    const bounds = win.getNormalBounds();
    if (!prior && !toggling) return bounds;
    // At fractional DPI Electron encloses both endpoints when converting a
    // native rect back to DIP. Don't feed this rounding back into setBounds
    // on each cycle. A drag changes only the origin, not the paper size.
    const content = win.getContentBounds();
    for (const key of ['x', 'y']) {
      if (prior && bounds[key] === prior.reported[key]) bounds[key] = prior.saved[key];
    }
    for (const key of ['width', 'height']) {
      bounds[key] = prior && (prior.saved.rolled || content[key] === prior.content[key])
        ? prior.saved[key] : content[key];
    }
    return rolled(win) ? { ...bounds, rolled: true } : bounds;
  }

  function apply(win, frame, notify, previous = null) {
    const wasRolled = rolled(win);
    const next = frame.saved.rolled === true;
    // On Windows a fixed-size window pins its current min/max. Unlock first,
    // including when switching between two rolled scenes of different widths.
    if (wasRolled) win.setResizable(true);
    if (wasRolled || next) win.setMinimumSize(NOTE_WIDTH, next ? ROLL_HEIGHT : NOTE_HEIGHT);
    win.setBounds(frame.visible);
    if (next) win.setResizable(false);
    frames.set(win, { saved: frame.saved, previous, reported: win.getNormalBounds(), content: win.getContentBounds() });
    if (notify && wasRolled !== next) win.webContents.send('note:rolled', next);
  }

  function restore(win, layout) {
    apply(win, noteFrame(screen, layout, layout?.rolled === true), true);
  }

  function toggle(win) {
    if (win.isDestroyed() || win.isMinimized() || win.isMaximized() || win.suppressUnpin) return;
    const current = capture(win, true);
    const prior = frames.get(win);
    // A second click should undo only the fold, including the exact origin of
    // a bottom strip. Moving/resizing or switching scenes invalidates the pair.
    const target = prior?.previous && sameBounds(current, prior.saved) ? prior.previous : current;
    apply(win, noteFrame(screen, target, !rolled(win)), true, current);
  }

  return { rolled, capture, restore, apply, toggle };
}

module.exports = { createNoteRoll, noteFrame, ROLL_HEIGHT };
