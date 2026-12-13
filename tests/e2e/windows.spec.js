const { test, expect } = require('@playwright/test');
const { path, fs, ROOT, openApp, closeApp, stableClick, searchViewSeed, v128Note, v128GrabPoint } = require('./app-fixture.js');

test('窗口最大化状态在便签保存与退出后仍能恢复', async () => {
  const ctx = await openApp({ seed: searchViewSeed() });
  let reopened;
  try {
    await ctx.electronApp.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].maximize());
    const diskState = async () => JSON.parse(await fs.readFile(path.join(ctx.userDataDir, 'notes-data.json'), 'utf8')).settings.windowState;
    await expect.poll(async () => (await diskState())?.maximized).toBe(true);
    await ctx.win.evaluate(async () => {
      delete state.settings.windowState;
      state.notes[0].title = '最大化时编辑';
      await saveNow();
    });
    expect((await diskState()).maximized).toBe(true);
    await ctx.win.evaluate(() => window.api.close());
    await expect(ctx.win.locator('#closeOverlay')).toBeVisible();
    const closed = ctx.electronApp.waitForEvent('close');
    await ctx.win.locator('#btnCloseQuit').click();
    await closed;
    expect((await diskState()).maximized).toBe(true);
    reopened = await openApp({ userDataDir: ctx.userDataDir });
    await expect.poll(() => reopened.electronApp.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows()[0].isMaximized())).toBe(true);
  } finally { await closeApp(reopened || ctx); }
});

test('英文文件对话框标题与筛选、提醒快捷日期', async () => {
  const seed = searchViewSeed();
  seed.settings.language = 'en';
  const ctx = await openApp({ seed });
  try {
    await ctx.electronApp.evaluate(({ dialog }) => {
      dialog.showOpenDialog = async (parent, options) => {
        globalThis.__dialogOptions = options;
        return { canceled: true, filePaths: [] };
      };
    });
    await ctx.win.evaluate(() => window.api.pickImage());
    expect(await ctx.electronApp.evaluate(() => globalThis.__dialogOptions)).toMatchObject({
      title: 'Choose a background image', filters: [{name:'Images'}]
    });
    await ctx.win.evaluate(() => openReminder(state.notes[0]));
    const win = ctx.win;
    await win.locator('#reminderTomorrow').click();
    await expect(win.locator('#reminderInput')).toHaveValue(/T09:00$/);
    await expect(win.locator('#reminderTimePreview')).toContainText('09:00');
    await win.locator('#btnReminderSave').click();
    expect(await win.evaluate(() => new Date(state.notes[0].reminder.time).getHours())).toBe(9);
  } finally { await closeApp(ctx); }
});

test('备份目录只接受默认目录、已保存目录或本次选择的目录', async () => {
  const ctx = await openApp();
  try {
    const chosen = path.join(ctx.userDataDir, 'chosen');
    const saveAs = path.join(ctx.userDataDir, 'save-as.json');
    await fs.writeFile(saveAs, '{ "previous": true }');
    const saved = path.join(ctx.userDataDir, 'saved');
    const denied = path.join(ctx.userDataDir, 'unapproved');
    await ctx.electronApp.evaluate(({ dialog, shell }, { chosen, saveAs }) => {
      dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [chosen] });
      dialog.showSaveDialog = async () => ({ canceled: false, filePath: saveAs });
      shell.openPath = async () => '';
    }, { chosen, saveAs });
    const dataFile = path.join(ctx.userDataDir, 'notes-data.json');
    const disk = JSON.parse(await fs.readFile(dataFile, 'utf8'));
    disk.settings.backupDir = saved;
    await fs.writeFile(dataFile, JSON.stringify(disk));
    const result = await ctx.win.evaluate(async ({ denied, saved }) => {
      const payload = { notes: [] };
      const deniedOpen = await window.api.openPath(denied);
      const deniedWrite = await window.api.backupExport(payload, denied);
      const defaultWrite = await window.api.backupExport(payload, null);
      const savedOpen = await window.api.openPath(saved);
      const selection = await window.api.chooseDirectory();
      const chosenWrite = await window.api.backupExport(payload, selection.path);
      const nextWrite = await window.api.backupExport({ notes: [], settings: { language: 'en' } }, selection.path);
      const manualWrite = await window.api.exportData(payload);
      return { deniedOpen, deniedWrite, defaultWrite, savedOpen, chosenWrite, nextWrite, manualWrite };
    }, { denied, saved });
    expect(result.deniedOpen.ok).toBe(false);
    expect(result.deniedWrite.ok).toBe(false);
    await expect(fs.stat(denied)).rejects.toMatchObject({ code: 'ENOENT' });
    expect(result.savedOpen.ok).toBe(true);
    expect(path.dirname(result.defaultWrite.path)).toBe(path.join(ctx.userDataDir, 'backups'));
    expect(path.dirname(result.chosenWrite.path)).toBe(chosen);
    expect(JSON.parse(await fs.readFile(result.chosenWrite.path, 'utf8'))).toEqual({ notes: [] });
    expect(result.nextWrite.path).not.toBe(result.chosenWrite.path);
    expect(result.manualWrite.ok).toBe(true);
    expect(await fs.readdir(chosen)).toHaveLength(2);
    expect(JSON.parse(await fs.readFile(saveAs, 'utf8'))).toEqual({ notes: [] });

    await ctx.electronApp.evaluate(({ app }, file) => {
      const require = process.getBuiltinModule('module').createRequire(app.getAppPath() + '/package.json');
      const fs = require('node:fs');
      const realRename = fs.renameSync;
      fs.renameSync = (source, target) => {
        if (target !== file) return realRename(source, target);
        fs.renameSync = realRename;
        throw Object.assign(new Error('locked export'), { code: 'EBUSY' });
      };
    }, saveAs);
    const failed = await ctx.win.evaluate(() => window.api.exportData({ notes: [{ title: 'Different content' }] }));
    expect(failed.ok).toBe(false);
    expect(JSON.parse(await fs.readFile(saveAs, 'utf8'))).toEqual({ notes: [] });
    expect((await fs.readdir(ctx.userDataDir)).filter(name => name.startsWith('save-as.json.'))).toEqual([]);
  } finally { await closeApp(ctx); }
});

test('只授权系统拖放和剪贴板路径，并校验导入图片', async () => {
  const ctx = await openApp();
  try {
    const image = path.join(ctx.userDataDir, 'drop.PNG');
    const fake = path.join(ctx.userDataDir, 'fake.png');
    const big = path.join(ctx.userDataDir, 'big.png');
    const documentPath = path.join(ctx.userDataDir, 'clipboard.txt');
    await fs.copyFile(path.join(ROOT, 'assets', 'icon.png'), image);
    await fs.writeFile(fake, 'not an image');
    const largeFile = await fs.open(big, 'w');
    try { await largeFile.truncate(32 * 1024 * 1024 + 1); } finally { await largeFile.close(); }
    await fs.writeFile(documentPath, 'clipboard attachment');
    await ctx.electronApp.evaluate(({ clipboard, dialog }, { documentPath, fake }) => {
      clipboard.readBuffer = (format) => format === 'FileNameW'
        ? Buffer.from(documentPath + '\0', 'utf16le') : Buffer.alloc(0);
      dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [fake] });
    }, { documentPath, fake });
    const beforeDrop = await ctx.win.evaluate(async ({ image, documentPath }) => {
      window.addEventListener('dragover', (event) => event.preventDefault());
      window.addEventListener('drop', (event) => {
        event.preventDefault();
        window.testDrop = window.api.getDroppedFilePaths();
      });
      const transfer = new DataTransfer();
      transfer.items.add(new File(['fake'], image, { type: 'image/png' }));
      document.elementFromPoint(30, 100).dispatchEvent(new DragEvent('drop', {
        bubbles: true, cancelable: true, dataTransfer: transfer
      }));
      return {
        initialStat: await window.api.statPath(documentPath),
        initialImport: await window.api.addImageFile(image),
        synthetic: await window.testDrop
      };
    }, { image, documentPath });
    expect(beforeDrop.initialStat).toEqual({ exists: false });
    expect(beforeDrop.initialImport.ok).toBe(false);
    expect(beforeDrop.synthetic).toEqual([]);

    const cdp = await ctx.win.context().newCDPSession(ctx.win);
    try {
      const data = { items: [], files: [image, fake, big], dragOperationsMask: 1 };
      for (const type of ['dragEnter', 'dragOver', 'drop']) {
        await cdp.send('Input.dispatchDragEvent', { type, x: 30, y: 100, data });
      }
    } finally { await cdp.detach(); }
    const results = await ctx.win.evaluate(async () => {
      const paths = await window.testDrop;
      const imported = await Promise.all(paths.map(p => window.api.addImageFile(p)));
      const clipboardFiles = await window.api.readClipboardFiles();
      return { paths, imported, clipboardFiles, clipboardStat: await window.api.statPath(clipboardFiles[0]),
        pickerRejected: await window.api.pickNoteImage(),
        pastedRejected: await window.api.saveNoteImage('data:image/png;base64,bm90IGFuIGltYWdl'),
        expired: await window.api.getDroppedFilePaths() };
    });
    expect(results.paths).toEqual([image, fake, big]);
    expect(results.imported.map(item => item.ok)).toEqual([true, false, false]);
    expect(results.imported[2].error).toContain('32 MB');
    const importedName = decodeURIComponent(new URL(results.imported[0].url).pathname.slice(1));
    expect(await fs.readFile(path.join(ctx.userDataDir, 'images', importedName))).toEqual(await fs.readFile(image));
    expect(await fs.readdir(path.join(ctx.userDataDir, 'images'))).toEqual([importedName]);
    expect(results.clipboardFiles).toEqual([documentPath]);
    expect(results.clipboardStat).toMatchObject({ exists: true, isFile: true });
    expect(results.pickerRejected.ok).toBe(false);
    expect(results.pastedRejected.ok).toBe(false);
    expect(results.expired).toEqual([]);
  } finally { await closeApp(ctx); }
});

test('画布、文档和桌面便签都能插入系统拖放的文件', async () => {
  const seed = searchViewSeed();
  const [first] = seed.notes;
  const id = first.id;
  seed.notes = [{ ...first, type: 'note', items: [] }];
  const ctx = await openApp({ seed });
  try {
    const files = ['canvas.txt', 'document.txt', 'desktop.txt'];
    await Promise.all(files.map(name => fs.writeFile(path.join(ctx.userDataDir, name), name)));

    async function dropFile(page, editor, name) {
      await expect(editor).toBeVisible();
      const box = await editor.boundingBox();
      const cdp = await page.context().newCDPSession(page);
      try {
        const data = { items: [], files: [path.join(ctx.userDataDir, name)], dragOperationsMask: 1 };
        for (const type of ['dragEnter', 'dragOver', 'drop']) {
          await cdp.send('Input.dispatchDragEvent', { type, x: box.x + 12, y: box.y + 8, data });
        }
      } finally { await cdp.detach(); }
    }

    async function expectAttachment(page, editor, name) {
      await dropFile(page, editor, name);
      await expect(editor.locator('.file-link').filter({ hasText: name })).toBeVisible();
    }

    const card = ctx.win.locator('#board .note[data-id="' + id + '"] .note-content');
    await expectAttachment(ctx.win, card, files[0]);
    await stableClick(ctx.win.locator('#viewDoc'));
    await stableClick(ctx.win.locator('.doc-pick-item[data-id="' + id + '"]'));
    const doc = ctx.win.locator('#docContent');
    await expectAttachment(ctx.win, doc, files[1]);
    await ctx.win.evaluate(() => window.saveNow());
    expect(await ctx.win.evaluate(id => window.api.pinToDesktop(id), id)).toBe(true);
    const detached = ctx.electronApp.windows().find(page => page.url().includes('note.html'));
    await expectAttachment(detached, detached.locator('.dn-content'), files[2]);
    await fs.writeFile(path.join(ctx.userDataDir, 'wrong.png'), 'not a png');
    await dropFile(detached, detached.locator('.dn-content'), 'wrong.png');
    await expect(detached.locator('#noteImageWarning')).toContainText('PNG');
  } finally { await closeApp(ctx); }
});

test('Windows 主窗口和独立便签运行在沙箱内并保留附件与剪贴板能力', async () => {
  test.skip(process.platform !== 'win32', '仅验证 Windows 进程隔离');
  const seed = searchViewSeed();
  seed.notes = [
    { ...seed.notes[0], id: 'sandbox-detached', type: 'note', desktopPin: true, content: '[[file:own]]',
      files: [{ id: 'own', path: 'C:/notes/own.txt', isDir: false }] },
    { ...seed.notes[0], id: 'sandbox-main', type: 'note', content: '[[file:other]]',
      files: [{ id: 'other', path: 'C:/notes/other.txt', isDir: false }] }
  ];
  const ctx = await openApp({ seed, extraArgs: [] });
  try {
    const pageFor = (name) => ctx.electronApp.windows().find((page) => new URL(page.url()).pathname.endsWith('/' + name));
    await expect.poll(() => !!pageFor('note.html')).toBe(true);
    const detached = pageFor('note.html');
    await expect(detached.locator('#dnTitle')).toHaveValue(seed.notes[0].title);

    await expect.poll(() => ctx.electronApp.evaluate(({ app, BrowserWindow }) => {
      const metrics = app.getAppMetrics();
      return Object.fromEntries(BrowserWindow.getAllWindows().map(({ webContents }) => {
        const page = new URL(webContents.getURL()).pathname.split('/').pop();
        const metric = metrics.find(({ pid }) => pid === webContents.getOSProcessId());
        return [page, metric?.sandboxed];
      }));
    })).toMatchObject({ 'index.html': true, 'note.html': true });

    await ctx.electronApp.evaluate(({ clipboard, shell }) => {
      clipboard.readText = () => 'sandbox clipboard';
      shell.openPath = async () => '';
    });
    const result = await detached.evaluate(async () => ({
      own: await window.api.openFilePath('sandbox-detached', 'own'),
      otherRejected: await window.api.openFilePath('sandbox-main', 'other').then(() => false, () => true),
      clipboard: await window.api.readClipboard()
    }));
    expect(result.own.ok).toBe(true);
    expect(result.otherRejected).toBe(true);
    expect(result.clipboard).toBe('sandbox clipboard');
  } finally { await closeApp(ctx); }
});

test('画布对齐辅助线：吸附、Alt 自由拖动以及缩放和多选', async () => {
  const seed = searchViewSeed();
  seed.notes = [v128Note('move', 80, 100, 1), v128Note('target', 365, 140, 2), v128Note('group', 80, 330, 3)];
  const ctx = await openApp({ seed });
  const win = ctx.win;
  const line = win.locator('#board .note-align-guide[data-axis="y"]');
  const position = (id) => win.evaluate((key) => effPos(state.notes.find((note) => note.id === key)).y, id);
  const grab = async () => {
    const point = await v128GrabPoint(win, 'move');
    await win.mouse.move(point.x, point.y);
    await win.mouse.down();
    await expect(win.locator('body')).toHaveClass(/note-dragging/);
    return point;
  };
  try {
    let point = await grab();
    await win.mouse.move(point.x, point.y + 37);
    await expect(line).toBeVisible();
    await win.mouse.up();
    await expect(line).toHaveCount(0);
    expect(await position('move')).toBe(140);
    expect(await position('target')).toBe(140);

    point = await grab();
    await win.keyboard.down('Alt');
    await win.mouse.move(point.x, point.y - 4);
    await expect(line).toBeHidden();
    await win.mouse.up();
    await win.keyboard.up('Alt');
    expect(await position('move')).toBe(136);

    await stableClick(win.locator('#btnBatchToggle'));
    await win.evaluate(() => {
      toggleSelectNote('move');
      toggleSelectNote('group');
      applyBoardZoomRatio(0.75);
    });
    const groupY = await position('group');
    point = await grab();
    await win.mouse.move(point.x, point.y + 1);
    await expect(line).toBeVisible();
    await win.mouse.up();
    await expect(line).toHaveCount(0);
    expect(await position('move')).toBe(140);
    expect(await position('group')).toBe(groupY + 4);
  } finally { await closeApp(ctx); }
});

test('独立便签保存过期快照时保留主窗已保存和待保存的布局字段', async () => {
  const seed = searchViewSeed();
  Object.assign(seed.notes[0], { type: 'note', items: [], desktopPin: true });
  const ctx = await openApp({ seed });
  try {
    const detachedPage = () => ctx.electronApp.windows().find((page) => page.url().includes('note.html'));
    await expect.poll(() => !!detachedPage()).toBe(true);
    const detached = detachedPage();
    await expect(detached.locator('#dnTitle')).toHaveValue(seed.notes[0].title);
    expect(await ctx.win.evaluate(async () => {
      const item = state.notes.find((entry) => entry.id === 'home');
      item.groupId = null;
      item.x = 420;
      item.positionAll = { x: 530, y: 80 };
      const saved = await saveNow();
      item.positionAll = { x: 710, y: 90 };
      window.api.captureDraft({ settings: state.settings, groups: state.groups, notes: state.notes, trash: state.trash });
      return saved;
    })).toBe(true);
    await detached.locator('#dnText').fill('独立窗口最后正文');
    expect(await detached.evaluate(() => saveNow())).toBe(true);

    const disk = JSON.parse(await fs.readFile(path.join(ctx.userDataDir, 'notes-data.json'), 'utf8'));
    expect(disk.notes.find((item) => item.id === 'home')).toMatchObject({
      content: '独立窗口最后正文', groupId: null, x: 420, positionAll: { x: 530, y: 80 }
    });
    await expect.poll(() => ctx.win.evaluate(() => state.notes.find((item) => item.id === 'home'))).toMatchObject({
      content: '独立窗口最后正文', groupId: null, x: 420, positionAll: { x: 710, y: 90 }
    });
    expect(await ctx.win.evaluate(() => saveNow())).toBe(true);
    expect(await ctx.win.evaluate(async () => (await window.api.loadData()).recovery)).toBeNull();
  } finally { await closeApp(ctx); }
});

test('提醒快捷项可设 15 分钟后与今天 18:00，到点只隐藏当天选项', async () => {
  const ctx = await openApp({ seed: searchViewSeed() });
  const { win } = ctx;
  try {
    const beforeCutoff = await win.evaluate(() => new Date(2026, 10, 15, 17, 58).getTime());
    await win.clock.install({ time: new Date(beforeCutoff) });
    await win.evaluate(() => openReminder(state.notes[0]));
    const input = win.locator('#reminderInput');
    const evening = win.getByRole('button', { name: '今天 18:00' });
    await win.getByRole('button', { name: '15 分钟后' }).click();
    await expect(input).toHaveValue('2026-11-15T18:13');
    await evening.click();
    await expect(input).toHaveValue('2026-11-15T18:00');
    await expect(win.locator('#reminderTimePreview')).toContainText('18:00');

    await win.clock.fastForward(125_000);
    await expect(evening).toBeHidden();
    await expect(win.locator('#reminderInFifteen')).toBeVisible();
    await expect(win.locator('#reminderInHour')).toBeVisible();
    await win.locator('#reminderTomorrow').click();
    await expect(input).toHaveValue('2026-11-16T09:00');
    await win.locator('#btnReminderCancel').click();
    await win.evaluate(() => openReminder(state.notes[0]));
    await expect(win.locator('#reminderTodayEvening')).toBeHidden();
  } finally { await closeApp(ctx); }
});

test('备忘录长标题与更新时间在窄窗保持独立，完整工具仍可从更多打开', async () => {
  const seed = searchViewSeed();
  seed.settings.viewMode = 'memo';
  seed.settings.noteToolbarCompact = false;
  const longTitle = '这是一条用来检查窄窗口布局的很长很长的备忘录标题'.repeat(3);
  seed.notes[0].title = longTitle;
  seed.notes[0].reminder = { enabled: true, time: '2030-01-01T06:00:00.000Z', fired: false };
  const ctx = await openApp({ seed });
  try {
    const { win } = ctx;
    await ctx.electronApp.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(640, 620));
    await expect.poll(() => win.evaluate(() => innerWidth)).toBe(640);
    const row = win.locator('#memoList .memo-row[data-id="home"]');
    const title = row.locator('.memo-head .note-title');
    const more = row.locator('.memo-head .t-more');
    await expect(title).toHaveValue(longTitle);
    await expect(row.locator('.memo-foot .date')).toBeVisible();
    await expect(row.locator('.memo-foot .reminder-chip')).toBeVisible();
    await expect(row.locator('.memo-foot .reminder-chip use')).toHaveAttribute('href', '#ui-clock');
    await expect(row.locator('.memo-full-tools')).toBeHidden();
    const [titleBox, moreBox] = await Promise.all([title.boundingBox(), more.boundingBox()]);
    expect(Math.abs(titleBox.y + titleBox.height / 2 - moreBox.y - moreBox.height / 2)).toBeLessThan(2);
    expect(titleBox.x + titleBox.width).toBeLessThanOrEqual(moreBox.x);
    await row.screenshot({ path: test.info().outputPath('memo-narrow-title.png') });
    await more.press('Enter');
    await expect(win.locator('.ctx-menu')).toBeVisible();
    await win.keyboard.press('Escape');
    await title.focus();
    await expect(more).toBeHidden();
    await expect(title).toHaveValue(longTitle);
  } finally { await closeApp(ctx); }
});

test('系统提醒截短长标题、概括未完成任务，点击打开对应便签', async () => {
  const seed = searchViewSeed();
  const fullTitle = '很长的提醒标题'.repeat(10);
  seed.notes[0].title = fullTitle;
  seed.notes[0].items = [
    { id: 'done', text: '已经完成', done: true },
    { id: 'one', text: '**买牛奶**', done: false },
    { id: 'two', text: '寄快递 [[file:attachment]]', done: false },
    { id: 'three', text: '准备晚饭', done: false }
  ];
  const ctx = await openApp({ seed });
  try {
    await ctx.electronApp.evaluate(({ Notification }) => {
      Notification.isSupported = () => true;
      Notification.prototype.show = function () {
        globalThis.capturedReminder = this;
      };
    });
    expect(await ctx.win.evaluate(() => {
      state.notes[0].reminder = { enabled: true, fired: false, time: new Date(Date.now() + 1250).toISOString() };
      return saveNow();
    })).toBe(true);
    await expect(ctx.win.locator('#alarmOverlay')).toBeVisible();
    const notification = await ctx.electronApp.evaluate(() => ({
      title: globalThis.capturedReminder.title,
      body: globalThis.capturedReminder.body
    }));
    expect(notification.title).toBe(fullTitle.slice(0, 32) + '…');
    expect(notification.body).toBe('买牛奶\n寄快递 · 另有 1 项');
    await ctx.electronApp.evaluate(() => globalThis.capturedReminder.emit('click'));
    await expect(ctx.win.locator('#alarmOverlay')).toBeHidden();
    await expect(ctx.win.locator('#docTitle')).toHaveValue(fullTitle);
    await expect(ctx.win.locator('#btnDocBack')).toBeFocused();
  } finally { await closeApp(ctx); }
});
