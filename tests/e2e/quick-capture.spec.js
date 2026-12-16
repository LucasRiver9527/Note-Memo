const { test, expect } = require('@playwright/test');
const { path, fs, EXPECTED_VERSION, openApp, closeApp } = require('./app-fixture.js');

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
    await expect(quick.locator('#title')).toBeHidden();
    await quick.locator('#toggleTitle').click();
    await expect(quick.locator('#title')).toBeFocused();
    await quick.locator('#title').fill('Capture smoke');
    await quick.locator('#title').press('Enter');
    await expect(quick.locator('#content')).toBeFocused();
    await quick.locator('#content').fill('  First line\nSecond line');
    await quick.locator('#group').selectOption('capture-group');
    await quick.locator('#swatches [data-color="#a0d8ff"]').click();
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
    await expect(quick.locator('#title')).toHaveValue('Capture smoke');
    await expect(quick.locator('#pin')).toHaveAttribute('aria-pressed', 'true');
    await expect(quick.locator('#swatches [data-color="#a0d8ff"]')).toHaveAttribute('aria-pressed','true');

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
      title: 'Capture smoke', content: '  First line\nSecond line', groupId: 'capture-group', desktopPin: true, color: '#a0d8ff'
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
    await closeApp({electronApp, userDataDir});
  }
});

test('138 速记只重试钉桌，不覆盖后续编辑或新建副本，下一次恢复默认色', async ({}, testInfo) => {
  const ctx = await openApp({ seed: { settings: { language: 'zh', appearanceMode: 'light',
    noteColorFollowsTheme: false, noteColor: '#aabbcc', lastSeenVersion: EXPECTED_VERSION }, notes: [], groups: [], trash: [] } });
  const { win, electronApp } = ctx;
  const notes = async () => JSON.parse(await fs.readFile(path.join(ctx.userDataDir, 'notes-data.json'), 'utf8')).notes;
  try {
    await electronApp.evaluate(({ ipcMain }) => {
      const pin = ipcMain._invokeHandlers.get('note:pin');
      let attempts = 0;
      ipcMain.removeHandler('note:pin');
      ipcMain.handle('note:pin', (event, id) => ++attempts < 3 ? false : pin(event, id));
    });
    const opening = electronApp.waitForEvent('window', p => p.url().endsWith('/quick-capture.html'));
    await win.evaluate(() => window.api.openQuickCapture());
    const quick = await opening;
    await expect(quick.locator('#swatches button')).toHaveCount(7);
    expect(await quick.evaluate(() => window.quickCaptureApi.save({retryPin:true,id:'other'}))).toBe('missing');
    await quick.locator('#content').fill('傍晚去湖边，记得带相机。');
    await quick.locator('#customColor').fill('#c1e9f2');
    await quick.locator('#pin').click();
    await quick.screenshot({path:testInfo.outputPath('quick-light.png')});
    await quick.keyboard.press('Control+Enter');
    await expect(quick.locator('#status')).toContainText('便签已保存');
    await expect(quick.locator('#content')).toHaveValue('傍晚去湖边，记得带相机。');
    await expect(quick.locator('#content')).not.toBeEditable();
    await quick.screenshot({path:testInfo.outputPath('quick-retry.png')});
    const [saved] = await notes();
    expect(saved.color).toBe('#c1e9f2');
    await win.evaluate(async () => { state.notes[0].content = '改在周日出发'; await saveNow(); });
    await quick.locator('#save').click();
    await expect(quick.locator('#status')).toContainText('钉到桌面失败');
    await quick.locator('#save').click();
    await expect.poll(async () => (await notes()).map(n => [n.id,n.content,n.desktopPin])).toEqual([[saved.id,'改在周日出发',true]]);
    await expect(quick.locator('#content')).toHaveValue('');
    await win.evaluate(() => window.api.openQuickCapture());
    await expect(quick.locator('#pin')).toHaveAttribute('aria-pressed','false');
    await quick.locator('#content').fill('下次默认色');
    await quick.keyboard.press('Control+Enter');
    await expect.poll(async () => (await notes()).map(n=>n.color)).toEqual(['#c1e9f2','#aabbcc']);
  } finally { await closeApp(ctx); }
});

test('138 速记钉桌失败后原便签被删除，重试不能复活或改钉其他便签', async () => {
  const ctx = await openApp({ seed: { settings: { lastSeenVersion: EXPECTED_VERSION }, groups: [], notes: [], trash: [] } });
  const { win, electronApp } = ctx;
  try {
    await electronApp.evaluate(({ ipcMain }) => {
      ipcMain.removeHandler('note:pin');
      ipcMain.handle('note:pin', () => false);
    });
    const opening = electronApp.waitForEvent('window', p => p.url().endsWith('/quick-capture.html'));
    await win.evaluate(() => window.api.openQuickCapture());
    const quick = await opening;
    await quick.locator('#content').fill('过期的记录');
    await quick.locator('#pin').click();
    await quick.locator('#save').click();
    await expect(quick.locator('#status')).toContainText('钉到桌面失败');
    await win.evaluate(async () => { deleteNote(state.notes[0].id); await saveNow(); });
    await quick.locator('#save').click();
    await expect(quick.locator('#save')).toBeDisabled();
    await expect(quick.locator('#status')).toContainText('原便签已变更');
    await quick.locator('#done').click();
    expect(await win.evaluate(() => [state.notes.length, state.trash.length])).toEqual([0,1]);
  } finally { await closeApp(ctx); }
});
