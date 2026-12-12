'use strict';

const { app } = require('electron');
// 开发环境和关闭更新检测时，启动不加载更新器及其网络依赖。
const getUpdater = () => require('electron-updater').autoUpdater;

// 稳定版不接受预发布更新：防止发布流程误把 `x.y.z-preview` 包发成正式版（releases/latest 返回预发布），
// 把稳定用户也推到预发布版本。返回 true 表示该更新信息可接受。
function acceptUpdateInfo(info) {
  if (!info || !info.version) return false;
  const isPre = (v) => /-/.test(String(v || ''));
  return !(isPre(app.getVersion()) === false && isPre(info.version));
}

function createUpdater({ windows, tray }) {
  const { detachedWindows, flushDetachedNotes } = windows;

  function registerIpc(guardedHandle) {
    guardedHandle('update:check', async () => {
      if (!app.isPackaged) return { ok: false, error: 'dev' };
      try {
        const result = await getUpdater().checkForUpdates();
        const isUpdateAvailable = !!(result && result.isUpdateAvailable) && acceptUpdateInfo(result.updateInfo);
        return { ok: true, isUpdateAvailable };
      } catch (e) { return { ok: false, error: (e && e.message) || String(e) }; }
    });
    guardedHandle('update:download', async () => {
      try { await getUpdater().downloadUpdate(); return { ok: true }; }
      catch (e) { return { ok: false, error: (e && e.message) || String(e) }; }
    });
    guardedHandle('update:install', async () => {
      try {
        // 独立便签各自持有尚未写盘的编辑态；任何一个保存失败都不能销毁窗口。
        if (!(await flushDetachedNotes())) return { ok: false, error: '独立便签保存失败，请检查后重试' };
        await windows.prepareToQuit();
        for (const win of detachedWindows.values()) {
          if (!win.isDestroyed()) win.destroy();
        }
        detachedWindows.clear();
        if (windows.mainWindow && !windows.mainWindow.isDestroyed()) windows.mainWindow.destroy();
        tray.dispose();
        getUpdater().quitAndInstall();
        return { ok: true };
      } catch (e) { return { ok: false, error: (e && e.message) || String(e) }; }
    });
  }

  function setupAutoUpdate() {
    if (!app.isPackaged) return;
    if (process.env.MYNOTES_DISABLE_AUTOUPDATE === '1') return;
    try {
      const autoUpdater = getUpdater();
      autoUpdater.autoDownload = false;
      autoUpdater.autoInstallOnAppQuit = true;
      // 固定走稳定通道：若版本号带 -preview 等预发布段，electron-updater 会自动 allowPrerelease=true
      // 并把预发布段（如 preview）当作更新通道，导致永远收不到稳定版更新（v1.2.5 发布时踩到）。
      // 显式锁定稳定通道：预发布构建也能升级到稳定版，不再被卡在 preview 通道。
      autoUpdater.allowPrerelease = false;
      autoUpdater.channel = 'latest';
      autoUpdater.on('error', (e) => { console.error('[update] error:', e && e.message); });
      autoUpdater.on('update-available', (info) => {
        if (!acceptUpdateInfo(info)) return;
        if (windows.mainWindow && !windows.mainWindow.isDestroyed()) windows.mainWindow.webContents.send('update:available', info);
      });
      autoUpdater.on('update-downloaded', (info) => {
        if (windows.mainWindow && !windows.mainWindow.isDestroyed()) windows.mainWindow.webContents.send('update:downloaded', info);
      });
      if (process.env.MYNOTES_UPDATE_URL) autoUpdater.setFeedURL({ provider: 'generic', url: process.env.MYNOTES_UPDATE_URL });
      autoUpdater.checkForUpdates().catch((e) => console.error('[update] check failed:', e && e.message));
    } catch (e) {
      console.error('[update] init failed:', e);
    }
  }
  return { registerIpc, start: setupAutoUpdate };
}

module.exports = { createUpdater, acceptUpdateInfo };
