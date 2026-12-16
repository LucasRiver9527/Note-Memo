const { app, BrowserWindow, globalShortcut, protocol, net, powerMonitor } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const { pathToFileURL } = require('node:url');
const { createNoteStore } = require('./note-store.js');
const { registerFileIpc } = require('./file-ipc.js');
const { createBackupIpc } = require('./backup-ipc.js');
const MediaProtocol = require('./media-protocol.js');
const { createWindowManager } = require('./window-manager.js');
const { registerWindowIpc } = require('./window-ipc.js');
const { createGlobalShortcuts } = require('./global-shortcuts.js');
const { createQuickCapture } = require('./quick-capture.js');
const { createIpcGuard, isExpectedAppUrl } = require('./main/ipc/security.js');
const { registerHistoryIpc } = require('./main/ipc/history-ipc.js');
const { registerDataIpc } = require('./main/ipc/data-ipc.js');
const { registerNoteIpc } = require('./main/ipc/note-ipc.js');
const { registerSystemIpc } = require('./main/ipc/system-ipc.js');
const { createUpdater } = require('./main/services/updater.js');
const { createReminders } = require('./main/services/reminders.js');
const { createDesktopVisibility } = require('./main/windows/desktop-visibility.js');
const { createTrayController } = require('./main/app/tray.js');

const isDev = !app.isPackaged;

// 安装版沿用快捷方式的 ID，开发版使用独立标识，避免固定到任务栏时互相替代。
const taskbarDetails = process.platform === 'win32' ? {
  appId: isDev ? 'com.mynotes.app.Development' : 'com.mynotes.app',
  relaunchDisplayName: 'Note-Memo',
  relaunchCommand: '"' + process.execPath + '"' + (isDev ? ' "' + __dirname + '"' : ''),
  appIconPath: isDev ? path.join(__dirname, 'assets', 'icon.ico') : process.execPath
} : null;
if (taskbarDetails) app.setAppUserModelId(taskbarDetails.appId);

// dev 下启动即校验 IPC 契约：renderer 用到的 channel 在 main 是否都有实现，缺一直接抛错，避免静默失效。
// ipc-contract.js 是开发专用模块，不随安装包分发（build files 不含它），故只在 dev / 显式开启时 require，避免打包后找不到模块。
if (isDev || process.env.MYNOTES_CHECK_IPC === '1') {
  const { checkIpcContract } = require('./ipc-contract.js');
  const contract = checkIpcContract(__dirname);
  if (!contract.ok) {
    const detail = [
      contract.missingHandlers.length ? '缺 handler: ' + contract.missingHandlers.join(', ') : '',
      contract.missingSenders.length ? '缺 sender: ' + contract.missingSenders.join(', ') : ''
    ].filter(Boolean).join('; ');
    console.error('[ipc-contract] 校验失败：', detail);
    throw new Error('IPC contract check failed: ' + detail);
  }
}

// 保留 1.3.3 以内部包名解析出的目录，显示名不参与存档路径计算。
app.setPath('userData', process.env.MYNOTES_USER_DATA || app.getPath('userData'));
app.setPath('sessionData', process.env.MYNOTES_USER_DATA || app.getPath('sessionData'));
app.setName('Note-Memo');

const APP_MAIN_PAGE = path.join(__dirname, 'renderer', 'index.html');
const APP_NOTE_PAGE = path.join(__dirname, 'renderer', 'note.html');
const store = createNoteStore(() => app.getPath('userData'));
const { dataPath, readData, writeDataAsync, queueDataWrite, waitForDataWrites, writeRecovery } = store;
const windows = createWindowManager({
  mainPage: APP_MAIN_PAGE,
  notePage: APP_NOTE_PAGE,
  taskbarDetails,
  readData,
  writeData: writeDataAsync,
  queueDataWrite,
  waitForDataWrites,
  clearRecoveryAfterReplace: () => writeRecovery({ version: 1, main: null, notes: {} })
});
const { createWindow, createDetachedWindow, flushDetachedNotes } = windows;
const fullBackup = createBackupIpc({ readData, queueDataWrite, flushDetachedNotes, getMainWindow: () => windows.mainWindow });

function openStartupPinned(data) {
  if (!data || !Array.isArray(data.notes)) return;
  reminders.sync(data.notes);
  data.notes.forEach((note) => { if (note.desktopPin) createDetachedWindow(note, data.settings); });
}

function showWindow() {
  if (!windows.mainWindow) return;
  // 之前是最小化：先 restore，恢复最大化/原尺寸状态，再显示
  if (windows.mainWindow.isMinimized()) windows.mainWindow.restore();
  windows.mainWindow.show();
  windows.mainWindow.focus();
}

function toggleWindow() {
  if (!windows.mainWindow) return;
  if (windows.mainWindow.isVisible() && windows.mainWindow.isFocused()) {
    windows.mainWindow.hide();
  } else {
    showWindow();
  }
}

const desktop = createDesktopVisibility(windows.detachedWindows, hidden => {
  const win = windows.mainWindow;
  if (win && !win.isDestroyed() && !win.webContents.isDestroyed()) win.webContents.send('note:visibility', hidden);
  tray.refresh();
});
const scenes = require('./main/windows/desktop-scenes').createScenes({
  file: () => path.join(app.getPath('userData'), 'desktop-scenes.json'), windows, desktop,
  changed: state => {
    tray.refresh();
    windows.mainWindow?.webContents.send('scenes:changed', state);
  }
});
const tray = createTrayController({ windows, showWindow, toggleWindow, desktop, scenes });
const updater = createUpdater({ windows, tray });
const reminders = createReminders({ readData, windows, showWindow });
const quickCapture = createQuickCapture({
  getMainContents: () => {
    const win = windows.mainWindow;
    if (!win || win.isDestroyed()) return null;
    const contents = win.webContents;
    return isExpectedAppUrl(contents.mainFrame.url, APP_MAIN_PAGE) ? contents : null;
  }
});

const shortcuts = createGlobalShortcuts({
  readData, writeData: writeDataAsync, queueDataWrite, toggleWindow, toggleDesktopNotes: desktop.toggle,
  createNote: () => {
    if (readData()?.settings?.globalCreateMode !== 'workspace') {
      quickCapture.show();
      return;
    }
    showWindow();
    if (windows.mainWindow && !windows.mainWindow.isDestroyed()) windows.mainWindow.webContents.send('note:create');
  }
});

function setupIpc() {
  const ipc = createIpcGuard({ windows, quickCapture, mainPage: APP_MAIN_PAGE, notePage: APP_NOTE_PAGE });
  const { guardedHandle, guardedOn } = ipc;
  registerDataIpc({ ipc, store, windows, fullBackup, shortcuts, reminders, tray, openStartupPinned });
  registerNoteIpc({ ipc, store, windows, reminders, desktop, scenes });
  registerHistoryIpc({ ipc, store, windows });
  registerSystemIpc({ guardedHandle, readData, importingImages: store.importingImages, hasPendingDraft: store.hasPendingDraft, isDataLocked: store.isDataLocked, history: store.history, queueDataWrite });
  registerFileIpc({ guardedHandle, importingImages: store.importingImages, getMainWindow: () => windows.mainWindow, readData });
  fullBackup.registerIpc(guardedHandle);
  shortcuts.registerIpc(guardedHandle);
  quickCapture.registerIpc(guardedHandle, guardedOn);
  updater.registerIpc(guardedHandle);
  registerWindowIpc({ guardedHandle, guardedOn, windows, readData, writeData: writeDataAsync, queueDataWrite, toggleWindow });
}

// ---- App lifecycle ----
const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    showWindow();
  });

  app.whenReady().then(() => {
    const dataDir = path.dirname(dataPath());
    if (!fs.existsSync(dataDir)) fs.mkdirSync(dataDir, { recursive: true });

    // P0-04 phase2b：四个 note-* 媒体协议统一走 media-protocol 解析（host/编码/目录/文件/realpath 校验）。
    for (const scheme of MediaProtocol.SCHEMES) {
      protocol.handle(scheme, MediaProtocol.createMediaProtocolHandler(scheme, {
        userDataDir: app.getPath('userData'),
        net,
        toFileURL: pathToFileURL
      }));
    }

    scenes.load();
    const layout = scenes.get();
    windows.switchScene(layout.active,layout.scenes.find(s=>s.id===layout.active)?.ids,desktop);
    powerMonitor.on('resume',reminders.resume);
    setupIpc();
    const initial = readData();
    const pendingDraft = store.hasPendingDraft();
    createWindow(initial);
    if (initial && !store.isDataLocked()) {
      queueDataWrite(store.history.prune).catch(() => console.warn('[history] Local history cleanup skipped'));
    }
    tray.start(initial?.settings?.language);
    updater.start();
    if (!pendingDraft) openStartupPinned(initial);

    // 从持久化设置注册全局快捷键（缺省用 shortcuts.js 默认，避免与系统默认冲突）
    const reg = shortcuts.registerGlobalShortcuts(initial ? (initial.settings || {}) : {});
    if (reg.failures.length) console.warn('[shortcuts] 启动注册失败:', reg.failures.join(','));

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow();
      else showWindow();
    });
  });

  app.on('window-all-closed', () => {
    // 常驻托盘，不退出
  });

  app.on('before-quit', (event) => {
    if (!windows.isReadyToQuit()) {
      event.preventDefault();
      windows.prepareToQuit().then(() => app.quit());
      return;
    }
    quickCapture.dispose();
    fullBackup.dispose();
    powerMonitor.removeListener('resume',reminders.resume);
    reminders.dispose();
    tray.dispose();
    windows.dispose();
    globalShortcut.unregisterAll();
  });
}
