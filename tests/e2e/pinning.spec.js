const { test, expect } = require('@playwright/test');
const { path, fs, openApp, closeApp, stableClick, pinBoardNote } = require('./app-fixture.js');

test('钉窗(note.html)：钉桌可打开并显示便签标题', async () => {
  const ctx = await openApp();
  try {
    // 创建一个便签并输入标题（saveNow 会立即写盘）
    await ctx.win.locator('#btnAdd').click({ force: true });
    const title = ctx.win.locator('#board .note .note-title').first();
    await title.fill('钉桌便签');
    await expect(ctx.win.locator('#noteCount')).toHaveText('1');

    // 订阅新窗口事件（需在触发动作前），点击「钉到桌面」
    const noteWinPromise = ctx.electronApp.waitForEvent('window');
    await pinBoardNote(ctx.win);
    const noteWin = await noteWinPromise;
    await noteWin.waitForLoadState('domcontentloaded');

    // 钉窗加载 note.html，标题同步展示
    await expect(noteWin.locator('#dnTitle')).toHaveValue('钉桌便签');
    await expect(noteWin.locator('#dnText')).toBeVisible();
  } finally { await closeApp(ctx); }
});

test('钉桌等待慢保存，独立窗口读取最新编辑且重复点击只开一个窗口', async () => {
  const ctx = await openApp();
  try {
    await stableClick(ctx.win.locator('#btnAdd'));
    await expect.poll(async () => {
      const data = JSON.parse(await fs.readFile(path.join(ctx.userDataDir, 'notes-data.json'), 'utf8'));
      return data.notes.length;
    }).toBe(1);
    await ctx.electronApp.evaluate(({ ipcMain }) => {
      ipcMain.removeHandler('data:save');
      ipcMain.handle('data:save', async (e, data) => {
        globalThis.__pinSaveWaiting = true;
        globalThis.__pendingPinData = data;
        if (!globalThis.__pinSaveReleased) {
          await new Promise((resolve) => {
            (globalThis.__pinSaveResolvers ||= []).push(resolve);
          });
        }
        return true;
      });
    });
    await ctx.win.locator('#board .note .note-title').first().fill('慢保存后的新标题');
    await ctx.win.locator('#board .note .note-content').first().fill('慢保存后的新正文');
    await ctx.win.evaluate(() => clearTimeout(saveTimer));
    const pin = ctx.win.locator('#board .note .t-desktop').first();
    await pin.click({ force: true });
    await expect.poll(() => ctx.electronApp.evaluate(() => !!globalThis.__pinSaveWaiting)).toBe(true);
    await pin.click({ force: true });
    expect(await ctx.electronApp.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length)).toBe(1);
    await expect(ctx.win.locator('#board .note')).toHaveCount(1);
    const noteWinPromise = ctx.electronApp.waitForEvent('window');
    const pendingData = await ctx.electronApp.evaluate(() => globalThis.__pendingPinData);
    await fs.writeFile(path.join(ctx.userDataDir, 'notes-data.json'), JSON.stringify(pendingData));
    await ctx.electronApp.evaluate(() => {
      globalThis.__pinSaveReleased = true;
      (globalThis.__pinSaveResolvers || []).forEach((resolve) => resolve());
    });
    const noteWin = await noteWinPromise;
    await expect(noteWin.locator('#dnTitle')).toHaveValue('慢保存后的新标题');
    await expect(noteWin.locator('#dnText')).toContainText('慢保存后的新正文');
    expect(await ctx.electronApp.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length)).toBe(2);
  } finally {
    await ctx.electronApp.evaluate(() => {
      globalThis.__pinSaveReleased = true;
      (globalThis.__pinSaveResolvers || []).forEach((resolve) => resolve());
    }).catch(() => {});
    await closeApp(ctx);
  }
});

for (const entry of ['board', 'doc', 'context']) {
  test(`钉桌保存失败保留原便签与状态：${entry}`, async () => {
    const ctx = await openApp();
    try {
      await stableClick(ctx.win.locator('#btnAdd'));
      await expect.poll(async () => {
        const data = JSON.parse(await fs.readFile(path.join(ctx.userDataDir, 'notes-data.json'), 'utf8'));
        return data.notes.length;
      }).toBe(1);
      if (entry === 'doc') {
        await stableClick(ctx.win.locator('#viewDoc'));
        await stableClick(ctx.win.locator('.doc-pick-item').first());
      } else if (entry === 'context') {
        await ctx.win.evaluate(() => { state.settings.ctxMenuMode = 'full'; });
        await ctx.win.locator('#board .note .note-content').first().click({ button: 'right', force: true });
      }
      await ctx.electronApp.evaluate(({ ipcMain }) => {
        ipcMain.removeHandler('data:save');
        ipcMain.handle('data:save', () => { throw new Error('模拟磁盘写入失败'); });
      });
      if (entry === 'board') await pinBoardNote(ctx.win);
      else if (entry === 'doc') await stableClick(ctx.win.locator('#btnDocDesktop'));
      else await stableClick(ctx.win.locator('.ctx-menu button', { hasText: '钉在桌面' }).first());
      await expect(ctx.win.locator('#toast')).toContainText('保存失败');
      expect(await ctx.electronApp.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length)).toBe(1);
      expect(await ctx.win.evaluate(() => state.notes[0].desktopPin)).toBe(false);
      if (entry === 'doc') await expect(ctx.win.locator('#btnDocDesktop')).toBeVisible();
      else await expect(ctx.win.locator('#board .note')).toHaveCount(1);
      const saved = JSON.parse(await fs.readFile(path.join(ctx.userDataDir, 'notes-data.json'), 'utf8'));
      expect(saved.notes[0].desktopPin).toBe(false);
    } finally {
      await ctx.electronApp.evaluate(({ ipcMain }) => {
        ipcMain.removeHandler('data:save');
        ipcMain.handle('data:save', () => true);
      }).catch(() => {});
      await closeApp(ctx);
    }
  });
}

test('主进程拒绝钉桌时不隐藏便签，也不显示成功提示', async () => {
  const ctx = await openApp();
  try {
    await stableClick(ctx.win.locator('#btnAdd'));
    await ctx.electronApp.evaluate(({ ipcMain }) => {
      ipcMain.removeHandler('note:pin');
      ipcMain.handle('note:pin', () => false);
    });
    await pinBoardNote(ctx.win);
    await expect(ctx.win.locator('#toast')).toContainText('钉到桌面失败');
    await expect(ctx.win.locator('#board .note')).toHaveCount(1);
    expect(await ctx.win.evaluate(() => state.notes[0].desktopPin)).toBe(false);
    expect(await ctx.electronApp.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length)).toBe(1);
  } finally { await closeApp(ctx); }
});

test('钉窗取消置顶前保存最后一次编辑', async () => {
  const ctx = await openApp();
  try {
    await stableClick(ctx.win.locator('#btnAdd'));
    await ctx.win.locator('#board .note .note-title').first().fill('原始标题');
    const noteWinPromise = ctx.electronApp.waitForEvent('window');
    await pinBoardNote(ctx.win);
    const noteWin = await noteWinPromise;
    await expect(noteWin.locator('#dnTitle')).toHaveValue('原始标题');
    // 标题在窗口显示、钉桌事务完成之前就会赋值。等待主窗同步后再交互。
    await expect(ctx.win.locator('#board .note')).toHaveCount(0);
    await noteWin.locator('#dnTitle').fill('取消置顶前的最后编辑');
    // 保持普通防抖尚未触发，验证取消置顶本身会主动保存。
    await noteWin.evaluate(() => { clearTimeout(saveTimer); saveTimer = setTimeout(() => {}, 5000); });
    await noteWin.locator('#dnUnpin').click();
    await expect.poll(() => noteWin.isClosed()).toBe(true);
    await expect.poll(async () => {
      const data = JSON.parse(await fs.readFile(path.join(ctx.userDataDir, 'notes-data.json'), 'utf8'));
      return data.notes[0] && data.notes[0].title;
    }).toBe('取消置顶前的最后编辑');
    await expect(ctx.win.locator('#board .note')).toHaveCount(1);
  } finally { await closeApp(ctx); }
});

test('钉窗保存失败时取消置顶被阻止并显示警告', async () => {
  const ctx = await openApp();
  try {
    await stableClick(ctx.win.locator('#btnAdd'));
    const noteWinPromise = ctx.electronApp.waitForEvent('window');
    await pinBoardNote(ctx.win);
    const noteWin = await noteWinPromise;
    await noteWin.waitForFunction(() => !!document.querySelector('#dnBody').firstElementChild);
    await ctx.electronApp.evaluate(({ ipcMain }) => {
      ipcMain.removeHandler('note:update');
      ipcMain.handle('note:update', () => false);
    });
    await noteWin.locator('#dnTitle').fill('未保存的标题');
    await stableClick(noteWin.locator('#dnUnpin'));
    await expect(noteWin.locator('#dnUnpin use')).toHaveAttribute('href', '#ui-warning');
    await expect(noteWin.locator('#dnTitle')).toHaveValue('未保存的标题');
  } finally { await closeApp(ctx); }
});

test('主窗口发起取消置顶时，独立便签保存失败则不关闭', async () => {
  const ctx = await openApp();
  try {
    await stableClick(ctx.win.locator('#btnAdd'));
    const id = await ctx.win.locator('#board .note').first().getAttribute('data-id');
    const noteWinPromise = ctx.electronApp.waitForEvent('window');
    await pinBoardNote(ctx.win);
    const noteWin = await noteWinPromise;
    await expect(noteWin.locator('#dnTitle')).toBeVisible();
    await ctx.electronApp.evaluate(({ ipcMain }) => {
      ipcMain.removeHandler('note:update');
      ipcMain.handle('note:update', () => false);
    });
    await expect(noteWin.locator('#dnBody > *').first()).toBeVisible();
    await noteWin.locator('#dnTitle').fill('未提交的编辑');
    expect(await ctx.win.evaluate((noteId) => window.api.unpinFromDesktop(noteId), id)).toBe(false);
    await expect(noteWin.locator('#dnUnpin use')).toHaveAttribute('href', '#ui-warning');
  } finally { await closeApp(ctx); }
});
