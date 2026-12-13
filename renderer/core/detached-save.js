// 每个独立窗口各持有一个协调器。草稿随输入同步捕获，正式写入按编辑复用。
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory;
  else root['createDetachedSave'] = factory;
}(typeof self !== 'undefined' ? self : this, function createDetachedSave(options) {
  'use strict';
  const { capture, write, report } = options;

  /** @type {{ token: number | false, pending: { closing: boolean, result: Promise<void> } | null } | null} */
  let dirty = null;
  let closeId = 0;

  function changed() {
    dirty = { token: false, pending: null };
    try { dirty.token = capture(); }
    catch (error) { console.error('[note] 恢复草稿写入失败：', error); }
  }

  async function writeEdit(token) {
    try { return await write(token) === true; }
    catch (error) {
      console.error('[note] 保存失败：', error);
      return false;
    }
  }

  function submit(edit, closing) {
    // 主进程合并并发关窗请求。再次收到关窗请求时，上一轮可能已经超时，
    // 允许重试同一编辑，并忽略被替代请求的迟到结果。
    if (!edit.pending || (closing && edit.pending.closing)) {
      const request = {
        closing,
        result: writeEdit(edit.token).then(ok => {
          if (dirty !== edit || edit.pending !== request) return;
          edit.pending = null;
          if (ok) dirty = null;
          report(ok);
        })
      };
      edit.pending = request;
    } else if (closing) {
      edit.pending.closing = true;
    }
    return edit.pending.result;
  }

  async function flush({ closing = false } = {}) {
    const id = closing ? ++closeId : closeId;
    while (dirty) {
      const edit = dirty;
      await submit(edit, closing);
      if (closing && id !== closeId) return false;
      if (dirty === edit) return false;
      // 普通保存保留下一轮输入的防抖，关窗则继续等到最新编辑落盘。
      if (!closing) return !dirty;
    }
    return true;
  }

  return { changed, flush };
}));
