const path = require('path');
const DataIO = require('./data-io.js');
const { createNoteHistory } = require('./main/storage/note-history.js');
const { createRecovery } = require('./main/storage/recovery.js');

function createNoteStore(getUserDataPath) {
  const dataPath = () => path.join(getUserDataPath(), 'notes-data.json');
  const recovery = createRecovery(getUserDataPath);
  // 导入开始到正式存档接管之间，清理不能把文件当作孤儿。
  // 中途放弃插入的图片保留至本次运行结束，下次启动按正常引用规则清理。
  const importingImages = new Set();

  // 数据健康状态：'ok' | 'first-run' | 'recovered' | 'corrupt'（null 表示尚未读取过）
  // 一旦判定为 corrupt 就锁定写入，直到成功落盘一次才解除（data:save 可带 force 主动解锁）。
  // 缓存状态同时避免了 readData 被 17 处反复调用时重复生成留证文件、重复打日志。
  let _dataStatus = null;
  let _corruptPath = null;

  function dataHealth() {
    return { status: _dataStatus || 'unknown', corruptPath: _corruptPath };
  }

  function isDataLocked() {
    return _dataStatus === 'corrupt' || recovery.isRecoveryBlocked();
  }

  function readData() {
    // 已判定损坏：直接返回 null，不再读盘，避免每次调用都新增一份留证
    if (_dataStatus === 'corrupt') return null;
    const r = DataIO.safeRead(dataPath());
    _dataStatus = r.status;
    _corruptPath = r.corruptPath || null;
    if (r.status === 'recovered') {
      console.warn('[data] 数据文件缺失或损坏，已从 .bak 自动恢复', r.corruptPath || '');
    }
    return r.data;
  }

  let pendingWrite = Promise.resolve();
  function queueDataWrite(task) {
    const result = pendingWrite.then(task);
    pendingWrite = result.then(() => undefined, () => undefined);
    return result;
  }

  async function waitForDataWrites() {
    let tail;
    do {
      tail = pendingWrite;
      await tail;
    } while (tail !== pendingWrite);
  }

  // 返回 true 表示已落盘。data 损坏锁定时拒绝写入（force 可越过锁，供「导入备份」自救）。
  function writeData(data, opts) {
    const force = !!(opts && opts.force);
    if (isDataLocked() && !force) {
      console.error('[data] 存档或草稿无法读取，拒绝覆盖以保护用户数据');
      return false;
    }
    return recordWrite(DataIO.atomicWrite(dataPath(), data), data);
  }

  // Backup policy is internal. Never take it from the renderer's save options.
  async function writeDataAsync(data, opts, policy) {
    if (isDataLocked() && !opts?.force) return false;
    return recordWrite(await DataIO.atomicWriteAsync(dataPath(), data, undefined, policy), data);
  }

  function recordWrite(ok, data) {
    if (ok) {
      if (importingImages.size) {
        for (const note of data.notes || []) {
          for (const image of note.images || []) importingImages.delete(image.src);
          if (!importingImages.size) break;
        }
      }
      // 成功落盘说明磁盘上已是合法 JSON，解除锁定
      _dataStatus = 'ok';
      _corruptPath = null;
    }
    return ok;
  }

  return { importingImages, history: createNoteHistory(getUserDataPath), dataPath, dataHealth, isDataLocked, readData, writeData, writeDataAsync, queueDataWrite, waitForDataWrites, ...recovery };
}

module.exports = { createNoteStore };
