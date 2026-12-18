'use strict';

const { recordHistory } = require('./history-ipc.js');
const { isDeepStrictEqual } = require('node:util');
const DataIO = require('../../data-io.js');
const { mergeDetachedEdits } = require('../../shared/note-merge.js');

function registerDataIpc({ ipc, store, windows, fullBackup, shortcuts, reminders, tray, openStartupPinned }) {
  const { guardedHandle, guardedOn, classifyRendererSource, unauthorizedError } = ipc;
  const { readData, dataHealth, queueDataWrite, recoveryCandidate, isDataLocked, captureRecovery,
    clearRecovery, writeData, writeDataAsync, writeRecovery } = store;
  const { detachedWindows, supersededDetached, reconcileDetachedAfterReplace } = windows;
  // 返回 { data, status, corruptPath }：
  //   data  —— 数据对象；首次运行或损坏不可读时为 null
  //   status—— 'ok' | 'first-run' | 'recovered' | 'corrupt' | 'draft-pending'
  // 渲染层据此区分「首次运行」与「损坏」，损坏时进入只读并引导导入备份。
  guardedHandle('data:load', () => queueDataWrite(() => {
    const data = readData();
    const health = dataHealth();
    const recovery = recoveryCandidate(data);
    return { data: data || null, status: store.isRecoveryBlocked() ? 'draft-pending' : health.status,
      corruptPath: health.corruptPath, recovery };
  }));

  guardedOn('reminder:ready', () => reminders.ready(), { role: 'main' });
  guardedOn('data:draft', (event, data) => {
    event.returnValue = isDataLocked() ? false : captureRecovery('main', data);
  }, { role: 'main' });
  guardedOn('data:draft-edit', (event, token, note) => {
    event.returnValue = isDataLocked() ? false : store.captureDraftEdit(token, note);
  }, { role: 'main' });
  guardedOn('note:draft', (event, note) => {
    // 即便草稿写入失败，正在进行的多窗关闭也必须知道这里还有编辑。
    windows.markDetachedEdit(event.sender);
    event.returnValue = isDataLocked() || supersededDetached.has(event.sender) ? false : captureRecovery('note', note);
  }, { noteScoped: true });
  guardedHandle('data:recovery:resolve', (event, decision) => queueDataWrite(async () => {
    if (decision !== 'restore' && decision !== 'discard') throw new Error('invalid recovery decision');
    const original = readData();
    const candidate = recoveryCandidate(original);
    if (!candidate) return { ok: false };
    if (decision === 'restore') {
      if (original?.noteHistory) candidate.noteHistory = original.noteHistory;
      else delete candidate.noteHistory;
      if (!writeData(candidate, { force: true })) return { ok: false };
      await recordHistory(store, windows, original, candidate);
    }
    if (!writeRecovery({ version: 1, main: null, notes: {} })) return { ok: false };
    openStartupPinned(decision === 'restore' ? candidate : original);
    return { ok: true, data: decision === 'restore' ? candidate : null };
  }));

  // 只读通道：单独查询数据健康状态（供渲染层随时重查，无需重新读盘）。
  guardedHandle('data:health', () => {
    return dataHealth();
  });

  // opts.force 仅供「导入备份」等自救路径越过损坏锁使用。
  // 校验失败 / 写入被锁时「抛错」而非返回 false：渲染层 save()/saveNow() 只挂了
  // .catch(reportSaveError)，不检查 resolved 值，返回 false 会导致静默失败、用户以为已保存。
  // 独立桌面便签可编辑的字段（note.js noteUpdate 的写入面）。主窗口整份快照里这些字段
  // 可能仍是钉桌前的旧值（主窗防抖保存与独立窗编辑交错时），落盘前以磁盘上独立窗口的
  // 最新版本为准；其余字段（如 reminder.fired、分组、位置）仍采用主窗快照，
  // 避免把主窗侧的非编辑变更一起回退。

  guardedHandle('data:save', async (e, data, opts) => {
    if (!DataIO.isValidDataShape(data)) {
      throw new Error('invalid data shape: 拒绝写入非法数据结构，以保护现有存档');
    }
    // opts.replace：整份显式替换（导入备份），此时不做独立窗口字段合并——否则导入内容会被
    // 磁盘上同 ID 旧便签的编辑字段悄悄顶掉。普通自动保存仍走下面的合并保护。
    const replace = !!(opts && opts.replace);
    const backupToken = opts?.fullBackupToken;
    if (backupToken && (!replace || classifyRendererSource(e)?.role !== 'main')) throw unauthorizedError();
    let reopened;
    await queueDataWrite(async () => {
      // 钉桌前排队的主窗快照也会携带 desktopPin:false。真正取消钉桌时，
      // 独立窗在通知主窗保存前已经从 detachedWindows 移除。
      const disk = replace ? null : readData();
      if (disk?.noteHistory) data.noteHistory = disk.noteHistory;
      else delete data.noteHistory;
      if (disk?.settings?.windowState) {
        data.settings ||= {};
        data.settings.windowState = disk.settings.windowState;
      }
      const diskById = !replace && detachedWindows.size && Array.isArray(disk?.notes)
        ? new Map(disk.notes.filter(Boolean).map(n => [n.id,n])) : null;
      if (diskById && Array.isArray(data.notes)) {
          data.notes = data.notes.map((n) => {
            const win = n && detachedWindows.get(n.id);
            if (!win) return n;
            const diskNote = diskById.get(n.id);
            if (!diskNote) return n;
            if (n.desktopPin === false) {
              if (!diskNote.desktopPin || win.notePinPending || win.suppressUnpin || win.isDestroyed()) return n;
              n = { ...n, desktopPin: true };
            }
            if (n.gadget && diskNote.gadget?.kind === n.gadget.kind) return { ...n, gadget: diskNote.gadget };
            return mergeDetachedEdits(n, diskNote);
          });
      }
      const write = () => writeData(data, opts);
      const ok = backupToken ? fullBackup.commit(e.sender, backupToken, write) :
        replace ? write() : await writeDataAsync(data, opts);
      if (!ok) {
        throw new Error(isDataLocked() ? '数据文件损坏且无可用备份，已锁定写入' : '数据写入失败');
      }
      if (replace) store.history.reset();
      else await recordHistory(store, windows, disk, data);
      clearRecovery('main', null, opts && opts.draftToken, data);
      if (!replace && detachedWindows.size && Array.isArray(data.notes)) {
        for (const note of data.notes) {
          const win = note && detachedWindows.get(note.id);
          if (!win || win.isDestroyed()) continue;
          const prev = diskById?.get(note.id);
          if (note.gadget) win.webContents.send('note:changed', note);
          else if ((prev?.ink?.length || note.ink?.length) &&
              (prev?.w !== note.w || prev?.h !== note.h ||
                !isDeepStrictEqual(prev?.ink, note.ink))) {
            win.webContents.send('note:changed', { id: note.id, ink: note.ink || [], w: note.w, h: note.h });
          }
        }
      }

      reminders.sync(data.notes);
      // 设置变更（含快捷键）后同步全局快捷键；失败仅记录，不阻塞保存
      if (data.settings && typeof data.settings === 'object') {
        tray.setLanguage(data.settings.language);
        const reg = shortcuts.registerGlobalShortcuts(data.settings);
        if (reg.failures.length) console.warn('[shortcuts] 注册失败:', reg.failures.join(','));
      }
      if (replace) reopened = reconcileDetachedAfterReplace(data);
    });
    await reopened;
    if (replace && store.isRecoveryBlocked()) throw new Error('存档已写入，但旧草稿仍被占用，请保留原文件并重试');
    return true;
  });
}

module.exports = { registerDataIpc };
