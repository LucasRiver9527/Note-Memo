'use strict';

const { recordHistory } = require('./history-ipc.js');
const { BrowserWindow, Menu, nativeImage } = require('electron');
const { mergeDetachedEdits } = require('../../shared/note-merge.js');
const { applyGadgetAction } = require('../../shared/gadget-actions.js');

function registerNoteIpc({ ipc, store, windows, reminders, desktop, scenes }) {
  const { guardedHandle, guardedOn, classifyRendererSource } = ipc;
  const { readData, writeDataAsync, queueDataWrite, clearRecovery } = store;
  const { detachedWindows, supersededDetached, createDetachedWindow, flushDetachedNote, flushDetachedNotes } = windows;
  // 桌面便签（独立窗口）
  guardedHandle('scenes:action', (_, action) => scenes.dispatch(action), {role:'main'});
  guardedHandle('note:visibility:get', desktop.isHidden, { role: 'main' });
  guardedHandle('note:visibility:toggle', desktop.toggle, { role: 'main' });
  const pendingPins = new Set();
  guardedHandle('note:pin', async (e, id) => {
    if (pendingPins.has(id)) return false;
    const initial = readData();
    const initialNote = initial?.notes?.find(note => note.id === id);
    if (!initialNote) return false;
    const existing = detachedWindows.get(id);
    if (existing && !existing.isDestroyed()) {
      try { await existing.noteLoadPromise; } catch { return false; }
      return !existing.isDestroyed() && detachedWindows.get(id) === existing &&
        !!readData()?.notes?.find(note => note.id === id)?.desktopPin;
    }
    if (existing) detachedWindows.delete(id);
    pendingPins.add(id);
    let win;
    try {
      win = createDetachedWindow(initialNote, initial.settings, { pendingPin: true });
      await win.noteLoadPromise;
      return await queueDataWrite(async () => {
        if (win.isDestroyed() || detachedWindows.get(id) !== win || supersededDetached.has(win.webContents)) return false;
        const data = readData();
        const note = data?.notes?.find(item => item.id === id);
        if (!note) return false;
        win.show();
        if (!win.isVisible() || win.isDestroyed()) throw new Error('Desktop note window did not show');
        note.desktopPin = true;
        if (!(await writeDataAsync(data))) return false;
        win.notePinPending = false;
        try { scenes.pin(id); } catch (err) { console.warn('[scene] pin',err); }
        return true;
      });
    } catch (err) {
      console.error('[note] 钉到桌面失败：', err);
      return false;
    } finally {
      pendingPins.delete(id);
      if (win && !win.isDestroyed() && win.notePinPending) win.destroy();
    }
  });
  guardedOn('note:flush-result', (e, id, saved) => {
    windows.completeDetachedFlush(BrowserWindow.fromWebContents(e.sender), id, saved);
  }, { role: 'note' });
  guardedOn('note:ready', (e, id, ok) => {
    const win = detachedWindows.get(id);
    if (win && !win.isDestroyed() && win.webContents === e.sender) win.finishNoteInit?.(ok === true);
  });
  guardedOn('note:toggle-roll', (e, id) => {
    const win = detachedWindows.get(id);
    if (win && !win.isDestroyed() && win.webContents === e.sender) windows.toggleNoteRoll(id, win);
  }, { role: 'note' });
  guardedHandle('note:get', (e, id) => {
    const data = readData();
    if (data) {
      const note = (data.notes || []).find((n) => n.id === id) || null;
      const win = detachedWindows.get(id);
      const settings = win && win.webContents === e.sender
        ? { ...data.settings, desktopMica: win.noteAcrylicActive }
        : data.settings || null;
      return { note, settings, rolled: !!win && win.webContents === e.sender && windows.isNoteRolled(win) };
    }
    return { note: null, settings: null };
  });
  guardedHandle('note:update', (e, note, opts) => queueDataWrite(async () => {
    // 被导入替换作废的旧窗口迟到写入：拒绝，避免覆盖已落盘的导入内容。
    if (supersededDetached.has(e.sender)) return false;
    // 数据不可用时返回 false，让渲染层知道未落盘，避免「显示已保存但磁盘是空的」
    const data = readData();
    if (!data) return false;
    const index = (data.notes || []).findIndex((item) => item.id === note?.id);
    if (index < 0) return false;
    const current = data.notes[index];
    if (opts?.gadgetAction) {
      if (!current.desktopPin || !applyGadgetAction(current.gadget, opts.gadgetAction)) return false;
      if (!(await writeDataAsync(data))) return false;
      const win = detachedWindows.get(current.id);
      if (win && !win.isDestroyed()) win.webContents.send('note:changed', current);
      if (windows.mainWindow && !windows.mainWindow.isDestroyed()) windows.mainWindow.webContents.send('note:changed', current);
      return true;
    }
    if (current.gadget) return true; // Widgets write by action so a close-time note snapshot cannot replace shared data.
    const savedNote = mergeDetachedEdits(current, note);
    data.notes[index] = savedNote;
    const ok = await writeDataAsync(data);
    if (!ok) return false;
    await recordHistory(store, windows, { notes: [current] }, { noteHistory: data.noteHistory, notes: [savedNote] });
    clearRecovery('note', note.id, opts && opts.draftToken);
    reminders.sync(data.notes);
    if (windows.mainWindow) windows.mainWindow.webContents.send('note:changed', savedNote);
    return ok;
  }), { denyValue: false, noteScoped: true });
  // UX-20A：仅「显示/恢复/聚焦」已钉桌便签，绝不写盘（区别于会写 pin 状态的 note:pin）。
  // 仅主窗可调用；独立窗/伪造来源拒绝。复用与重建统一等待加载后再校验，缺失窗口安全重建。
  guardedHandle('note:show', async (e, id) => {
    const src = classifyRendererSource(e);
    if (!src || src.role !== 'main') return false;
    if (typeof id !== 'string' || id === '') return false;
    const data = readData();
    if (!data || !Array.isArray(data.notes)) return false;
    const note = data.notes.find((n) => n && n.id === id);
    if (!note || note.desktopPin !== true) return false;

    // 清理已销毁但残留的注册项，避免复用已死窗口
    const stale = detachedWindows.get(id);
    if (stale && stale.isDestroyed()) detachedWindows.delete(id);

    let win = detachedWindows.get(id) || null;
    const created = !win;
    if (!win) {
      try { win = createDetachedWindow(note, data.settings); } catch (err) { return false; }
      if (!win) return false;
    }
    // 复用窗可能仍在加载（含并发第二次请求）：统一等待完成后再判定，绝不提前 show/成功。
    try {
      await win.noteLoadPromise;
    } catch (err) {
      console.error('[note] 唤起桌面便签失败：', err);
      if (created && !win.isDestroyed()) { win.notePinFailed = true; win.destroy(); } // 仅销毁本次新建的失败窗
      return false;
    }
    // 统一校验：同一注册窗口、未销毁、未被导入作废、当前存档仍有效钉桌。
    if (win.isDestroyed() || detachedWindows.get(id) !== win || supersededDetached.has(win.webContents)) return false;
    const fresh = readData();
    const freshNote = fresh && Array.isArray(fresh.notes) ? fresh.notes.find((n) => n && n.id === id) : null;
    if (!freshNote || freshNote.desktopPin !== true) {
      if (created && !win.isDestroyed()) { win.notePinFailed = true; win.destroy(); }
      return false; // 复用中的用户窗口即使读取/校验失败也不销毁
    }
    if (win.isMinimized()) win.restore();
    win.show();
    win.focus();
    return true;
  });
  guardedHandle('note:unpin', async (e, id) => {
    const win = detachedWindows.get(id);
    if (!(await flushDetachedNote(win))) return false;
    if (win) windows.closeDetachedNote(win);
    else if (windows.mainWindow) windows.mainWindow.webContents.send('note:unpinned', id);
    return true;
  });
  guardedHandle('note:close-all', async () => {
    if (!(await flushDetachedNotes())) return false;
    detachedWindows.forEach(windows.closeDetachedNote);
    detachedWindows.clear();
    return true;
  });
  guardedHandle('note:delete', async (e, id) => {
    const win = detachedWindows.get(id);
    if (!(await flushDetachedNote(win))) return false;
    return queueDataWrite(async () => {
      const data = readData();
      if (!data) return false;
      const idx = (data.notes || []).findIndex((n) => n.id === id);
      if (idx >= 0) {
        const note = data.notes.splice(idx, 1)[0];
        note.desktopPin = false;
        data.trash = data.trash || [];
        data.trash.push({ note, deletedAt: Date.now() });
        if (!(await writeDataAsync(data))) return false;
        reminders.sync(data.notes);
      }
      windows.closeDetachedNote(win);
      if (windows.mainWindow && !windows.mainWindow.isDestroyed()) windows.mainWindow.webContents.send('note:deleted', id);
      return true;
    });
  });
  guardedHandle('note:show-menu', (e, opts) => {
    const win = BrowserWindow.fromWebContents(e.sender);
    const colorIcon = (hex) => {
      try {
        const h = String(hex || '').replace('#', '');
        if (h.length < 6) return null;
        const r = parseInt(h.slice(0, 2), 16), g = parseInt(h.slice(2, 4), 16), b = parseInt(h.slice(4, 6), 16);
        const size = 16;
        const buf = Buffer.alloc(size * size * 4);
        for (let i = 0; i < size * size; i++) { buf[i * 4] = r; buf[i * 4 + 1] = g; buf[i * 4 + 2] = b; buf[i * 4 + 3] = 255; }
        return nativeImage.createFromBuffer(buf, { width: size, height: size }).resize({ width: 14, height: 14 });
      } catch (err) { return null; }
    };
    return new Promise((resolve) => {
      /** @type {import('electron').MenuItemConstructorOptions[]} */
      const template = [];
      const en = opts.language === 'en';
      template.push({
        label: opts.locked ? (en ? 'Unlock content' : '解锁内容') : (en ? 'Lock content' : '锁定内容'),
        click: () => resolve({ action: 'toggle-lock' })
      });
      template.push({ label: en ? 'Copy' : '复制', click: () => resolve({ action: 'copy' }) });
      if (!opts.locked) template.push({ label: en ? 'Paste' : '粘贴', click: () => resolve({ action: 'paste' }) });
      template.push({ type: 'separator' });
      const textColors = (opts.textColors || []).map((c) => {
        const icon = colorIcon(c);
        return { label: c, icon: icon || undefined, click: () => resolve({ action: 'text-color', color: c }) };
      });
      if (!opts.locked) template.push({ label: en ? 'Text color' : '文字颜色', submenu: textColors });
      const noteColors = (opts.noteColors || []).map((c) => {
        const icon = colorIcon(c);
        return { label: c, icon: icon || undefined, click: () => resolve({ action: 'note-color', color: c }) };
      });
      template.push({ label: en ? 'Note color' : '便签底色', submenu: noteColors });
      // 透明度：预设子菜单（原生菜单不支持拖拽滑块，用预设档位调节），作用于当前便签（单张）
      template.push({ type: 'separator' });
      const curOpacity = (opts.noteOpacity != null) ? Math.round(opts.noteOpacity) : 100;
      const opacities = [100, 85, 70, 55, 40, 25];
      template.push({
        label: en ? 'Opacity' : '透明度',
        submenu: opacities.map((v) => ({
          label: v + '%',
          type: 'radio',
          checked: Math.round(curOpacity) === v,
          click: () => resolve({ action: 'note-opacity', value: v })
        }))
      });
      const menu = Menu.buildFromTemplate(template);
      menu.popup({ window: win, x: Math.round(opts.x || 0), y: Math.round(opts.y || 0), callback: () => resolve({ action: 'cancel' }) });
    });
  });
}

module.exports = { registerNoteIpc };
