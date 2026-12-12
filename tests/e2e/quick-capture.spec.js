const { test, expect } = require('@playwright/test');
const { path, fs, EXPECTED_VERSION, openApp } = require('./app-fixture.js');

test('全局速记：隐藏工作区时输入、失败重试、按分组保存并钉桌', async ({}, testInfo) => {
  const { electronApp, win, userDataDir } = await openApp({
    seed: { settings: { language: 'en', appearanceMode: 'dark', lastSeenVersion: EXPECTED_VERSION },
      notes: [], groups: [{ id: 'capture-group', name: 'Capture group', color: '#00b894' }], trash: [] }
  });
  const findCapture = () => electronApp.windows().find(page => page.url().endsWith('/quick-capture.html'));
  try {
    await electronApp.evaluate(({ globalShortcut }) => {
      const register = globalShortcut.register.bind(globalShortcut);
      globalShortcut.register = (key, callback) => {
        if (key === 'CommandOrControl+Shift+N') globalThis.captureShortcut = callback;
        return register(key, callback);
      };
    });
    const shortcutSettings = await win.evaluate(() => window.api.setShortcuts({}));
    expect(shortcutSettings.ok).toBe(true);
    await win.evaluate(() => window.api.hide());
    await electronApp.evaluate(() => globalThis.captureShortcut());
    await expect.poll(() => Boolean(findCapture())).toBe(true);
    const quick = findCapture();
    await expect(quick.locator('h1')).toHaveText('Quick Capture');
    await expect(quick.locator(':root')).toHaveAttribute('data-dark', '');
    expect(await quick.evaluate(() => typeof window.api)).toBe('undefined');
    await expect(electronApp.evaluate(({ BrowserWindow, ipcMain }) => {
      const sender = BrowserWindow.getAllWindows().find(w => w.webContents.getURL().endsWith('/quick-capture.html')).webContents;
      return ipcMain._invokeHandlers.get('data:load')({ sender, senderFrame: sender.mainFrame });
    })).rejects.toThrow('unauthorized ipc source');
    await expect(quick.locator('#content')).toBeFocused();
    await quick.locator('#title').fill('Capture smoke');
    await quick.locator('#content').fill('  First line\nSecond line');
    await quick.locator('#group').selectOption('capture-group');
    await quick.locator('#pin').click();
    await quick.screenshot({ path: testInfo.outputPath('quick-capture-dark-en.png') });
    await quick.keyboard.press('Escape');
    const isVisible = () => electronApp.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()
      .find(w => w.webContents.getURL().endsWith('/quick-capture.html')).isVisible());
    await expect.poll(isVisible).toBe(false);
    await win.evaluate(() => window.api.openQuickCapture());
    await expect.poll(isVisible).toBe(true);
    await expect(quick.locator('#content')).toHaveValue('  First line\nSecond line');
    await expect(quick.locator('#group')).toHaveValue('capture-group');
    await expect(quick.locator('#pin')).toHaveAttribute('aria-pressed', 'true');

    await electronApp.evaluate(({ ipcMain }) => {
      globalThis.savedCaptureHandler = ipcMain._invokeHandlers.get('data:save');
      ipcMain.removeHandler('data:save');
      ipcMain.handle('data:save', () => { throw new Error('save failure test'); });
    });
    await quick.locator('#content').press('Control+Enter');
    await expect(quick.locator('#status')).toContainText('Save failed');
    await expect(quick.locator('#content')).toHaveValue('  First line\nSecond line');

    await electronApp.evaluate(({ ipcMain }) => {
      ipcMain.removeHandler('data:save');
      ipcMain.handle('data:save', globalThis.savedCaptureHandler);
    });
    await quick.locator('#content').press('Control+Enter');
    await expect.poll(isVisible).toBe(false);
    const disk = JSON.parse(await fs.readFile(path.join(userDataDir, 'notes-data.json'), 'utf8'));
    expect(disk.notes).toHaveLength(1);
    expect(disk.notes[0]).toMatchObject({
      title: 'Capture smoke', content: '  First line\nSecond line', groupId: 'capture-group', desktopPin: true
    });
    await expect.poll(() => electronApp.windows().some(page => /\/note\.html\?/.test(page.url()))).toBe(true);
    expect(await electronApp.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()
      .find(w => w.webContents.getURL().endsWith('/index.html')).isVisible())).toBe(false);

    await win.evaluate(async () => {
      const mode = document.querySelector('#globalCreateMode');
      renderShortcutPanel();
      mode.value = 'workspace';
      mode.dispatchEvent(new Event('change'));
    });
    await expect.poll(async () => JSON.parse(await fs.readFile(path.join(userDataDir, 'notes-data.json'), 'utf8'))
      .settings.globalCreateMode).toBe('workspace');
    await electronApp.evaluate(() => globalThis.captureShortcut());
    await expect.poll(async () => JSON.parse(await fs.readFile(path.join(userDataDir, 'notes-data.json'), 'utf8'))
      .notes.length).toBe(2);
    await expect.poll(isVisible).toBe(false);
  } finally {
    await electronApp.close();
  }
});
