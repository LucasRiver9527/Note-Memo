'use strict';

const { randomUUID } = require('node:crypto');
const { revision } = require('../storage/note-history.js');

// A history failure must never turn a successful workspace save into a failed one.
async function recordHistory(store, windows, before, after) {
  if (!after.noteHistory?.scope || !before) return;
  try { await store.history.record(before, after); }
  catch {
    console.warn('[history] Unable to update local versions');
    const win = windows.mainWindow;
    try { if (win && !win.isDestroyed()) win.webContents.send('history:warning'); }
    catch { /* Window closed after a successful save. */ }
  }
}

function registerHistoryIpc({ ipc, store, windows }) {
  const { guardedHandle } = ipc;
  const { history, queueDataWrite, readData, writeData } = store;
  const conflict = { ok: false, error: 'conflict' };
  const failed = { ok: false, error: 'write' };

  guardedHandle('history:list', (_, id) => queueDataWrite(async () => {
    const data = readData();
    const config = data?.noteHistory;
    const note = data?.notes?.find(n => n?.id === id);
    if (store.isDataLocked() || (id != null && (!note || note.gadget))) return conflict;
    const enabled = config?.enabled === true;
    const entries = note && config?.scope ? await history.list(config.scope, id) : [];
    // The management page must still allow explicit clearing of an unreadable index.
    const images = id == null && data ? await history.exclusiveImages(data).catch(() => null) : undefined;
    return { ok: true, enabled, images, revision: note ? revision(config?.scope, note) : null,
      locked: !!note?.contentLocked,
      pinned: !!note && (note.desktopPin || windows.detachedWindows.has(id)),
      entries: entries.map(({ id, at, value }) => ({ id, at, value })).sort((a, b) => b.at - a.at) };
  }), { role: 'main' });

  guardedHandle('history:configure', (_, action) => queueDataWrite(async () => {
    if (action === 'clear') {
      await history.clear();
      return { ok: true };
    }
    if (typeof action !== 'boolean') return failed;
    const data = readData();
    if (!data || store.isDataLocked()) return failed;
    data.noteHistory = { scope: data.noteHistory?.scope || randomUUID(), enabled: action };
    if (!writeData(data)) return failed;
    history.reset();
    return { ok: true };
  }), { role: 'main' });

  guardedHandle('history:restore', (_, request) => queueDataWrite(async () => {
    const { id, versionId, revision: expected } = request || {};
    const data = readData();
    const scope = data?.noteHistory?.scope;
    const note = data?.notes?.find(n => n?.id === id);
    const busy = () => windows.detachedWindows.has(id) || store.hasPendingDraft(id);
    if (!scope || !note || note.gadget || note.contentLocked || note.desktopPin || busy() || expected !== revision(scope, note)) return conflict;
    const value = await history.protect(scope, note, versionId);
    // Synchronous draft IPC can interrupt the asynchronous protection write.
    if (!value || busy()) return conflict;
    const updatedAt = Date.now();
    Object.assign(note, value, { updatedAt });
    if (!writeData(data)) return failed;
    return { ok: true, value, updatedAt };
  }), { role: 'main' });
}

module.exports = { registerHistoryIpc, recordHistory };
