'use strict';

const { ipcMain } = require('electron');
const { fileURLToPath } = require('node:url');
const path = require('node:path');

function isExpectedAppUrl(rawUrl, expectedPath) {
  if (typeof rawUrl !== 'string' || rawUrl === '') return false;
  let u;
  try { u = new URL(rawUrl); } catch (e) { return false; }
  if (u.protocol !== 'file:') return false;
  let file;
  try { file = fileURLToPath(u); } catch (e) { return false; }
  return path.normalize(file).toLowerCase() === path.normalize(expectedPath).toLowerCase();
}

function createIpcGuard({ windows, quickCapture, mainPage, notePage }) {
  const { detachedWindows, supersededDetached } = windows;
  // ---- P0-04 IPC 来源（provenance）校验 ----
  // 每个渲染层 → 主进程的 ipcMain.handle/on 都必须先通过来源校验再进入正文：
  //   - sender 必须是当前主窗、当前注册的独立便签窗或速记窗，销毁/未注册/被导入作废的一律拒绝；
  //   - 必须是该 sender 的顶层 frame（拒绝子框架）；
  //   - frame URL 必须精确等于对应的应用页面文件路径，用 fileURLToPath + path 相等比较，
  //     而非前缀/子串匹配，因此 loadURL 到任意本地/远端/devtools 页面都会被拒绝；
  //   - 独立窗 URL 的 ?id= 必须等于其注册的便签 id；
  //   - 任一 getter 缺失/抛异常/已释放 → 失败关闭（拒绝）。
  // 速记窗只允许调用显式标记 role: 'quick' 的专用通道。
  function classifyRendererSource(event) {
    let sender = null;
    try { sender = event && event.sender; } catch (e) { return null; }
    if (!sender) return null;
    try { if (typeof sender.isDestroyed !== 'function' || sender.isDestroyed()) return null; } catch (e) { return null; }

    let role = null, expectedPage = null, noteId = null;
    try {
      if (windows.mainWindow && !windows.mainWindow.isDestroyed() && sender === windows.mainWindow.webContents) { role = 'main'; expectedPage = mainPage; }
    } catch (e) { /* fall through to detached */ }
    if (!role) {
      try {
        for (const [id, win] of detachedWindows) {
          if (win && !win.isDestroyed() && sender === win.webContents) { role = 'note'; expectedPage = notePage; noteId = id; break; }
        }
      } catch (e) { return null; }
    }
    if (!role && quickCapture.owns(sender)) { role = 'quick'; expectedPage = quickCapture.page; }
    if (!role) return null;
    try { if (supersededDetached.has(sender)) return null; } catch (e) { return null; }

    let frame = null;
    try { frame = event.senderFrame; } catch (e) { return null; }
    if (!frame) return null;
    let topFrame = null;
    try { topFrame = sender.mainFrame; } catch (e) { return null; }
    if (!topFrame || frame !== topFrame) return null;

    let frameUrl = null;
    try { frameUrl = frame.url; } catch (e) { return null; }
    if (!isExpectedAppUrl(frameUrl, expectedPage)) return null;
    if (role === 'note') {
      let qid = null;
      try { qid = new URL(frameUrl).searchParams.get('id'); } catch (e) { return null; }
      if (qid !== noteId) return null;
    }
    return { role, noteId, sender };
  }

  function unauthorizedError() {
    return new Error('unauthorized ipc source');
  }

  const RAW_HANDLE = ipcMain.handle.bind(ipcMain);
  const RAW_ON = ipcMain.on.bind(ipcMain);

  // invoke 通道：默认拒绝时抛通用错误（不泄露路径/数据）；显式 denyValue 的旧行为（如 note:update 的 false）保持不变。
  // opts.noteScoped：来自独立窗时，首个参数对象的 id 必须等于该窗口注册的便签 id。
  function guardedHandle(channel, handler, opts) {
    RAW_HANDLE(channel, async (event, ...args) => {
      const src = classifyRendererSource(event);
      if (!src || (opts?.role ? src.role !== opts.role : src.role === 'quick')) {
        if (opts && Object.prototype.hasOwnProperty.call(opts, 'denyValue')) return opts.denyValue;
        throw unauthorizedError();
      }
      if (opts && opts.noteScoped) {
        const target = args[0];
        const id = target && typeof target === 'object' ? target.id : null;
        if (src.role === 'note' && id !== src.noteId) {
          if (Object.prototype.hasOwnProperty.call(opts, 'denyValue')) return opts.denyValue;
          throw unauthorizedError();
        }
      }
      return handler(event, ...args);
    });
  }

  // send / sendSync 通道：拒绝时一律 event.returnValue = false 并返回，绝不让同步调用方阻塞；异步 send 会忽略该值。
  function guardedOn(channel, handler, opts) {
    RAW_ON(channel, (event, ...args) => {
      const src = classifyRendererSource(event);
      if (!src || (opts?.role ? src.role !== opts.role : src.role === 'quick')) { event.returnValue = false; return; }
      if (opts && opts.noteScoped) {
        const target = args[0];
        const id = target && typeof target === 'object' ? target.id : null;
        if (src.role === 'note' && id !== src.noteId) { event.returnValue = false; return; }
      }
      return handler(event, ...args);
    });
  }

  return { guardedHandle, guardedOn, classifyRendererSource, unauthorizedError };
}

module.exports = { createIpcGuard, isExpectedAppUrl };
