const { test, expect } = require('@playwright/test');
const { path, fs, EXPECTED_VERSION, openApp, closeApp, ux01ReadData } = require('./app-fixture.js');

test('1.3.4 恢复：有效备份可恢复，损坏备份保持只读且可原样导出', async () => {
  const sample = { settings: { language: 'en', lastSeenVersion: EXPECTED_VERSION },
    groups: [], trash: [], notes: [{ id: 'backup-only', title: 'Recovered note', x: 40, y: 40, positionAll: { x: 40, y: 40 } }] };
  const ctx = await openApp({ seedBak: JSON.stringify(sample), expectRecovery: true });
  const title = ctx.win.locator('#board .note[data-id="backup-only"] .note-title');
  try {
    await expect(title).toHaveValue('Recovered note');
    await expect(ctx.win.locator('#toast')).toContainText('has been recovered from backup');
    await expect(ctx.win.locator('#dataAlert')).toBeHidden();
    await title.fill('Edited after recovery');
    await expect.poll(async () => (await ux01ReadData(ctx.userDataDir))?.notes[0]?.title).toBe('Edited after recovery');
    const backup = JSON.parse(await fs.readFile(path.join(ctx.userDataDir, 'notes-data.json.bak'), 'utf8'));
    expect(backup.notes[0].title).toBe('Recovered note');
  } finally { await closeApp(ctx); }

  const invalid = '{"notes":';
  const broken = await openApp({ seedBak: invalid, expectRecovery: true });
  try {
    await expect(broken.win.locator('#dataAlert')).toBeVisible();
    await expect(broken.win.locator('body')).toHaveClass(/data-readonly/);
    await expect(broken.win.evaluate(() => window.api.saveData({ settings: {}, notes: [], groups: [], trash: [] })))
      .rejects.toThrow();
    await expect(fs.access(path.join(broken.userDataDir, 'notes-data.json'))).rejects.toMatchObject({ code: 'ENOENT' });
    expect(await fs.readFile(path.join(broken.userDataDir, 'notes-data.json.bak'), 'utf8')).toBe(invalid);

    await expect(broken.win.locator('#btnExportFullBackup')).toBeDisabled();
    await expect(broken.win.locator('#btnExport')).toBeDisabled();
    await expect(broken.win.locator('#btnImport')).toBeEnabled();
    await broken.electronApp.evaluate(({ dialog }, target) => {
      dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [target] });
    }, broken.userDataDir);
    await broken.win.locator('#btnExportRecoveryFiles').evaluate(button => button.click());
    await expect(broken.win.locator('#toast')).toContainText('原始存档已复制到');
    const folders = await fs.readdir(broken.userDataDir);
    const exports = folders.filter(name => name.startsWith('Note-Memo-recovery-'));
    expect(exports).toHaveLength(1);
    const copy = await fs.readFile(path.join(broken.userDataDir, exports[0], 'notes-data.json.bak'));
    expect(copy.equals(Buffer.from(invalid))).toBe(true);
    expect((await fs.readFile(path.join(broken.userDataDir, 'notes-data.json.bak'))).equals(copy)).toBe(true);
    await expect(fs.access(path.join(broken.userDataDir, 'notes-data.json'))).rejects.toMatchObject({ code: 'ENOENT' });
  } finally { await closeApp(broken); }
});

test('1.3.4 速记：搜索隐藏只提示一次，不改筛选或盖过钉桌失败', async () => {
  const ctx = await openApp({ seed: {
    settings: { language: 'en', lastSeenVersion: EXPECTED_VERSION },
    groups: [], notes: [], trash: []
  }, expectRecovery: true });
  const { win, electronApp, userDataDir } = ctx;
  const search = win.locator('#searchInput');
  const toast = win.locator('#toast');
  const notice = 'Saved. Hidden by the current filter.';
  const mainAction = (action) => electronApp.evaluate(({ BrowserWindow }, action) => {
    const main = BrowserWindow.getAllWindows().find(w => w.webContents.getURL().endsWith('/index.html'));
    if (action === 'visible') return main.isVisible();
    if (action === 'hide') main.hide();
    else main.show();
  }, action);

  try {
    await search.fill('hiking');
    await win.evaluate(() => window.api.openQuickCapture());
    let quick;
    await expect.poll(() => {
      quick = electronApp.windows().find(page => page.url().endsWith('/quick-capture.html'));
      return Boolean(quick);
    }).toBe(true);
    await expect(quick.locator('h1')).toHaveText('Quick Capture');
    await mainAction('hide');
    await expect.poll(() => win.evaluate(() => window.api.isWorkspaceVisible())).toBe(false);
    await quick.locator('#content').fill('Buy milk');
    await quick.locator('#content').press('Control+Enter');
    await expect.poll(async () => (await ux01ReadData(userDataDir))?.notes[0]?.content).toBe('Buy milk');
    expect(await mainAction('visible')).toBe(false);
    await expect(toast).not.toHaveText(notice);
    await mainAction('show');
    await expect(toast).toHaveText(notice);
    await expect(search).toHaveValue('hiking');
    await expect(win.locator('#board .note')).toHaveCount(0);
    await win.evaluate(() => { document.querySelector('#toast').textContent = ''; });
    await mainAction('hide');
    await mainAction('show');
    await expect(toast).not.toHaveText(notice);

    await win.evaluate(() => window.api.openQuickCapture());
    await expect(quick.locator('#content')).toHaveValue('');
    await quick.locator('#content').fill('hiking map');
    await quick.locator('#content').press('Control+Enter');
    await expect(win.locator('#board .note')).toHaveCount(1);
    await expect(toast).not.toHaveText(notice);

    await electronApp.evaluate(({ ipcMain }) => {
      ipcMain.removeHandler('note:pin');
      ipcMain.handle('note:pin', () => false);
    });
    await win.evaluate(() => window.api.openQuickCapture());
    await quick.locator('#pin').click();
    await quick.locator('#content').fill('Call the dentist');
    await quick.locator('#content').press('Control+Enter');
    await expect(quick.locator('#status')).toHaveText('Note saved. Could not pin it to the desktop.');
    await expect(toast).not.toHaveText(notice);
    await expect(search).toHaveValue('hiking');
  } finally { await closeApp(ctx); }
});

test('1.3.4 钉窗：不同便签各自恢复位置和大小，窗口位置与画布布局独立', async () => {
  const seed = { settings: { lastSeenVersion: EXPECTED_VERSION, desktopSnap: false }, groups: [], trash: [],
    notes: ['one', 'two'].map((id, i) => ({
      id, title: id, desktopPin: true, x: 40 + 20 * i, y: 60, w: 244, h: 181,
      positionAll: { x: 40 + 20 * i, y: 60 }
    })) };
  const ctx = await openApp({ seed, expectRecovery: true });
  let reopened;
  try {
    for (const id of ['one', 'two']) {
      await expect.poll(() => ctx.electronApp.windows().some(page => page.url().endsWith('/note.html?id=' + id))).toBe(true);
      const page = ctx.electronApp.windows().find(page => page.url().endsWith('/note.html?id=' + id));
      await expect(page.locator('#dnTitle')).toHaveValue(id);
    }
    const bounds = await ctx.electronApp.evaluate(({ BrowserWindow, screen }) => {
      const area = screen.getPrimaryDisplay().workArea;
      return ['one', 'two'].map((id, i) => {
        const win = BrowserWindow.getAllWindows().find(w => w.webContents.getURL().endsWith('/note.html?id=' + id));
        win.setBounds({ x: area.x + 55 + 410 * i, y: area.y + 68 + 25 * i, width: 345 + 20 * i, height: 260 + 15 * i });
        return win.getNormalBounds();
      });
    });
    const process = ctx.electronApp.process();
    await ctx.win.evaluate(() => window.api.close());
    await expect(ctx.win.locator('#btnCloseQuit')).toBeVisible();
    await ctx.win.locator('#btnCloseQuit').evaluate(button => button.click()).catch(error => {
      if (!ctx.win.isClosed()) throw error;
    });
    await expect.poll(() => process.exitCode).toBe(0);
    const file = path.join(ctx.userDataDir, 'desktop-window-bounds.json');
    expect(JSON.parse(await fs.readFile(file, 'utf8'))).toMatchObject({ one: bounds[0], two: bounds[1] });
    const persisted = await ux01ReadData(ctx.userDataDir);
    expect(persisted.notes.map(({ w, h, positionAll }) => ({ w, h, positionAll }))).toEqual(
      seed.notes.map(({ w, h, positionAll }) => ({ w, h, positionAll })));
    reopened = await openApp({ userDataDir: ctx.userDataDir, expectRecovery: true });
    await expect.poll(async () => {
      const actual = await reopened.electronApp.evaluate(({ BrowserWindow }) =>
        ['one', 'two'].map(id => BrowserWindow.getAllWindows()
          .find(win => win.webContents.getURL().endsWith('/note.html?id=' + id))?.getNormalBounds()));
      return bounds.every((expected, i) => actual[i] && Object.keys(expected)
        .every(key => Math.abs(expected[key] - actual[i][key]) <= 2));
    }).toBe(true);
  } finally { await closeApp(reopened || ctx); }
});

test('1.4.1 更新说明使用已经保存的应用语言', async () => {
  const ctx = await openApp({ seed: { settings: { language: 'en', lastSeenVersion: '1.4.0' },
    notes: [{ id: 'one', title: 'One', content: 'A', type: 'note' }], groups: [], trash: [] }, expectRecovery: true });
  try {
    const page = ctx.win;
    await expect(page.locator('#changelogOverlay')).toBeVisible();
    await expect(page.locator('#changelogOverlay [data-i18n="changelog_title"]')).toHaveText("What's New");
    await expect(page.locator('#clVersion')).toHaveText('v' + EXPECTED_VERSION);
    await expect(page.locator('#changelogList')).toContainText('Ctrl+K');
    await expect(page.locator('#changelogList')).toContainText('Ctrl+D');
    await expect(page.locator('#changelogList')).toContainText('Ctrl+Shift+Enter');
    await expect(page.locator('#changelogList')).not.toContainText(/[\u4e00-\u9fff]/);
    await page.screenshot({path:test.info().outputPath('whats-new-en.png')});
    await expect(page.locator('#btnChangelogClose')).toHaveText('Got it', { ignoreCase: true });
    await page.locator('#btnChangelogClose').click();
    await expect(page.locator('#workspaceCount')).toHaveText('1 note');
    await page.locator('#viewDoc').click();
    await page.locator('.doc-pick-item').first().click();
    await expect(page.locator('#docChars')).toHaveText('1 character');
  } finally { await closeApp(ctx); }
});
