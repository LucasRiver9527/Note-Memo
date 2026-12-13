const { test, expect } = require('@playwright/test');
const { path, fs, EXPECTED_VERSION, openApp, closeApp, stableClick, searchViewSeed, ux01ReadData } = require('./app-fixture.js');

test('钉桌事务：窗口加载或首次初始化失败时保持未钉桌，并保留其他便签编辑', async () => {
  const ctx = await openApp({ seed: {
    settings: { lastSeenVersion: EXPECTED_VERSION }, groups: [], trash: [],
    notes: [{ id: 'pin-failure', title: '待钉桌' }, { id: 'keep-edit', title: '其他便签' }]
  } });
  try {
    await ctx.electronApp.evaluate(({ BrowserWindow }) => {
      const load = BrowserWindow.prototype.loadFile;
      BrowserWindow.prototype.loadFile = function (file, opts) {
        if (opts?.query?.id === 'pin-failure') {
          return new Promise((resolve, reject) => {
            globalThis.failPinLoad = () => {
              BrowserWindow.prototype.loadFile = load;
              reject(new Error('simulated load failure'));
            };
          });
        }
        return load.call(this, file, opts);
      };
    });
    const pending = ctx.win.evaluate(() => window.api.pinToDesktop('pin-failure'));
    await expect.poll(() => ctx.electronApp.evaluate(() => Boolean(globalThis.failPinLoad))).toBe(true);
    expect((await ux01ReadData(ctx.userDataDir)).notes[0].desktopPin).not.toBe(true);
    await ctx.win.evaluate(async () => {
      state.notes.find(note => note.id === 'keep-edit').title = '开窗期间的新编辑';
      await saveNow();
    });
    await ctx.electronApp.evaluate(() => globalThis.failPinLoad());
    expect(await pending).toBe(false);
    expect((await ux01ReadData(ctx.userDataDir)).notes.find(note => note.id === 'keep-edit').title).toBe('开窗期间的新编辑');
    expect(await ctx.electronApp.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length)).toBe(1);

    await ctx.electronApp.evaluate(({ ipcMain }) => {
      const original = ipcMain._invokeHandlers.get('note:get');
      ipcMain.removeHandler('note:get');
      ipcMain.handle('note:get', (event, id) => {
        ipcMain.removeHandler('note:get');
        ipcMain.handle('note:get', original);
        return { note: null, settings: null };
      });
    });
    expect(await ctx.win.evaluate(() => window.api.pinToDesktop('pin-failure'))).toBe(false);
    expect((await ux01ReadData(ctx.userDataDir)).notes[0].desktopPin).not.toBe(true);
    expect(await ctx.electronApp.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length)).toBe(1);
    await ctx.electronApp.evaluate(({ BrowserWindow }) => {
      const show = BrowserWindow.prototype.show;
      BrowserWindow.prototype.show = function (...args) {
        if (this.webContents.getURL().endsWith('/note.html?id=pin-failure')) {
          BrowserWindow.prototype.show = show;
          throw new Error('simulated show failure');
        }
        return show.apply(this, args);
      };
    });
    expect(await ctx.win.evaluate(() => window.api.pinToDesktop('pin-failure'))).toBe(false);
    expect(await ctx.electronApp.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length)).toBe(1);
    expect((await ux01ReadData(ctx.userDataDir)).notes[0].desktopPin).not.toBe(true);
    expect(await ctx.win.evaluate(() => window.api.pinToDesktop('pin-failure'))).toBe(true);
    expect((await ux01ReadData(ctx.userDataDir)).notes[0].desktopPin).toBe(true);
  } finally { await closeApp(ctx); }
});

test('多窗刷盘：首张桌面便签失败仍会保存后续便签并阻止退出', async () => {
  const ctx = await openApp({ seed: {
    settings: { lastSeenVersion: EXPECTED_VERSION }, groups: [], trash: [],
    notes: [{ id: 'first', title: '第一页' }, { id: 'second', title: '第二页' }]
  } });
  try {
    expect(await ctx.win.evaluate(() => window.api.pinToDesktop('first'))).toBe(true);
    expect(await ctx.win.evaluate(() => window.api.pinToDesktop('second'))).toBe(true);
    const second = ctx.electronApp.windows().find(page => page.url().endsWith('/note.html?id=second'));
    await ctx.electronApp.evaluate(({ ipcMain }) => {
      const update = ipcMain._invokeHandlers.get('note:update');
      ipcMain.removeHandler('note:update');
      globalThis.flushAttempts = [];
      ipcMain.handle('note:update', (event, note, opts) => {
        globalThis.flushAttempts.push(note.id);
        return note.id === 'first' ? false : update(event, note, opts);
      });
    });
    const first = ctx.electronApp.windows().find(page => page.url().endsWith('/note.html?id=first'));
    await first.locator('#dnTitle').fill('首窗未提交');
    await first.evaluate(() => { clearTimeout(saveTimer); saveTimer = null; });
    await second.locator('#dnTitle').fill('后续窗口的最新内容');
    await second.evaluate(() => { clearTimeout(saveTimer); saveTimer = null; });
    await ctx.win.evaluate(() => window.api.close());
    await expect(ctx.win.locator('#closeOverlay')).toBeVisible();
    // 等确认框动画结束再点击，确保真正触发退出和两张便签的刷盘。
    await ctx.win.locator('#btnCloseQuit').click();
    await expect(ctx.win.locator('#closeOverlay')).toBeHidden();
    await expect(first.locator('#noteSaveWarning')).toBeVisible();
    await expect.poll(() => ctx.electronApp.evaluate(() => globalThis.flushAttempts)).toEqual(['first', 'second']);
    await expect.poll(async () => (await ux01ReadData(ctx.userDataDir)).notes.find(note => note.id === 'second').title)
      .toBe('后续窗口的最新内容');
    expect(await ctx.electronApp.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length)).toBe(3);
  } finally { await closeApp(ctx); }
});

test('桌面便签走系统关闭时等待保存，超时后可重试，并在丢失置顶时恢复', async () => {
  const id = 'native-close';
  const ctx = await openApp({ seed: {
    settings: { lastSeenVersion: EXPECTED_VERSION }, groups: [], trash: [],
    notes: [{ id, title: '原始标题' }]
  } });
  try {
    expect(await ctx.win.evaluate(id => window.api.pinToDesktop(id), id)).toBe(true);
    const note = ctx.electronApp.windows().find(page => page.url().endsWith('/note.html?id=' + id));
    const isOnTop = () => ctx.electronApp.evaluate(({ BrowserWindow }, id) => (
      BrowserWindow.getAllWindows().find(w => w.webContents.getURL().endsWith('/note.html?id=' + id)).isAlwaysOnTop()
    ), id);
    expect(await isOnTop()).toBe(true);
    await ctx.electronApp.evaluate(({ BrowserWindow }, id) => {
      BrowserWindow.getAllWindows().find(w => w.webContents.getURL().endsWith('/note.html?id=' + id)).setAlwaysOnTop(false);
    }, id);
    await expect.poll(isOnTop).toBe(true);

    await note.locator('#dnTitle').fill('系统关闭前的最后编辑');
    await note.evaluate(() => { clearTimeout(saveTimer); saveTimer = null; });
    await ctx.electronApp.evaluate(({ ipcMain }) => {
      const update = ipcMain._invokeHandlers.get('note:update');
      ipcMain.removeHandler('note:update');
      ipcMain.handle('note:update', (event, note, opts) => {
        if (note.id !== 'native-close') return update(event, note, opts);
        ipcMain.removeHandler('note:update');
        ipcMain.handle('note:update', update);
        globalThis.__finishOldNoteUpdate = null;
        return new Promise(resolve => { globalThis.__finishOldNoteUpdate = resolve; });
      });
    });
    expect(await ctx.win.evaluate(id => window.api.unpinFromDesktop(id), id)).toBe(false);
    expect(note.isClosed()).toBe(false);
    expect(await note.locator('#dnTitle').inputValue()).toBe('系统关闭前的最后编辑');
    expect((await ux01ReadData(ctx.userDataDir)).notes[0].title).toBe('原始标题');

    await ctx.electronApp.evaluate(({ BrowserWindow, ipcMain }, id) => {
      const update = ipcMain._invokeHandlers.get('note:update');
      ipcMain.removeHandler('note:update');
      ipcMain.handle('note:update', async (event, note, opts) => {
        if (note.id !== id) return update(event, note, opts);
        ipcMain.removeHandler('note:update');
        ipcMain.handle('note:update', update);
        const saved = await update(event, note, opts);
        return new Promise(resolve => { globalThis.__finishCurrentNoteUpdate = () => resolve(saved); });
      });
      const win = BrowserWindow.getAllWindows().find(w => w.webContents.getURL().endsWith('/note.html?id=' + id));
      win.close();
      win.close();
    }, id);
    await expect.poll(() => ctx.electronApp.evaluate(() => Boolean(globalThis.__finishCurrentNoteUpdate))).toBe(true);
    await ctx.electronApp.evaluate(() => globalThis.__finishOldNoteUpdate(true));
    await note.locator('#dnTitle').fill('等待关闭期间的新编辑');
    await note.evaluate(() => { clearTimeout(saveTimer); saveTimer = null; });
    const closed = note.waitForEvent('close');
    await ctx.electronApp.evaluate(() => globalThis.__finishCurrentNoteUpdate());
    await closed;
    const disk = await ux01ReadData(ctx.userDataDir);
    expect(disk.notes[0].title).toBe('等待关闭期间的新编辑');
  } finally { await closeApp(ctx); }
});

test('旧备份恢复尚在重开窗口时，新的恢复独占窗口且保留之后的草稿', async () => {
  const data = notes => ({ settings: { lastSeenVersion: EXPECTED_VERSION }, notes, groups: [], trash: [] });
  const ctx = await openApp({ seed: data([{ id: 'before', title: '恢复前' }]) });
  try {
    await ctx.electronApp.evaluate(({ BrowserWindow }) => {
      const loadFile = BrowserWindow.prototype.loadFile;
      BrowserWindow.prototype.loadFile = function (file, options) {
        const loaded = loadFile.call(this, file, options);
        if (options?.query?.id !== 'shared' || globalThis.__resumeOldRestore) return loaded;
        return loaded.then(() => new Promise(resolve => { globalThis.__resumeOldRestore = resolve; }));
      };
    });

    const first = data([
      { id: 'shared', title: '较早的恢复', desktopPin: true },
      { id: 'first-only', title: '只在旧备份中', desktopPin: true }
    ]);
    const latest = data([{ id: 'shared', title: '较新的恢复', desktopPin: true }]);
    await ctx.win.evaluate(data => {
      window.oldRestore = window.api.saveData(data, { replace: true, force: true });
    }, first);
    await expect.poll(() => ctx.electronApp.evaluate(() => Boolean(globalThis.__resumeOldRestore))).toBe(true);
    expect(await ctx.win.evaluate(data => window.api.saveData(data, { replace: true, force: true }), latest)).toBe(true);

    const draft = data([{ id: 'shared', title: '恢复后还在编辑' }]);
    expect(await ctx.win.evaluate(data => window.api.captureDraft(data), draft)).toBeTruthy();
    await ctx.electronApp.evaluate(() => globalThis.__resumeOldRestore());
    expect(await ctx.win.evaluate(() => window.oldRestore)).toBe(true);
    const notePages = ctx.electronApp.windows().filter(page => page.url().includes('/note.html'));
    expect(notePages.map(page => new URL(page.url()).searchParams.get('id'))).toEqual(['shared']);
    await expect(notePages[0].locator('#dnTitle')).toHaveValue('较新的恢复');
    expect((await ux01ReadData(ctx.userDataDir)).notes.map(note => note.title)).toEqual(['较新的恢复']);
    const recovery = JSON.parse(await fs.readFile(path.join(ctx.userDataDir, 'notes-recovery.json'), 'utf8'));
    expect(recovery.main.data.notes[0].title).toBe('恢复后还在编辑');
  } finally { await closeApp(ctx); }
});

test('分组右键菜单色板紧凑并在窗口底部向上展开', async ({}, testInfo) => {
  const seed = searchViewSeed();
  seed.settings.appearanceMode = 'light';
  seed.groups = Array.from({ length: 16 }, (_, i) => ({ id: 'g' + i, name: '分组 ' + (i + 1), color: '#6c5ce7' }));
  const ctx = await openApp({ seed });
  try {
    await ctx.win.setViewportSize({ width: 1000, height: 800 });
    const chips = ctx.win.locator('#groupChips .chip');
    const menu = ctx.win.locator('.group-edit-pop');
    await chips.first().click({ button: 'right' });
    await expect(menu.getByRole('button', { name: '重命名分组' })).toBeVisible();
    const colors = menu.locator('.group-edit-color');
    await expect(colors).toHaveCount(10);
    await expect(colors.first()).toHaveAttribute('aria-pressed', 'true');
    const rows = await colors.evaluateAll(buttons => buttons.map(button => button.getBoundingClientRect().top));
    expect(rows.slice(0, 5).every(top => top === rows[0])).toBe(true);
    expect(rows.slice(5).every(top => top === rows[5])).toBe(true);
    expect(rows[5]).toBeGreaterThan(rows[0]);
    const firstBox = await chips.first().boundingBox();
    const lightBox = await menu.boundingBox();
    expect(lightBox.width).toBeLessThanOrEqual(240);
    expect(lightBox.x).toBeCloseTo(firstBox.x, 0);
    expect(lightBox.y).toBeGreaterThanOrEqual(firstBox.y + firstBox.height);
    await menu.screenshot({ path: testInfo.outputPath('group-menu-light.png'), animations: 'disabled' });
    await ctx.win.keyboard.press('Escape');
    await expect(menu).toHaveCount(0);
    await expect(chips.first()).toBeFocused();

    await ctx.win.setViewportSize({ width: 700, height: 560 });
    await ctx.win.evaluate(() => {
      state.settings.appearanceMode = 'dark';
      state.settings.menuAcrylic = true;
      applyTheme();
    });
    await ctx.win.locator('#btnWorkspaceNav').click();
    await chips.last().scrollIntoViewIfNeeded();
    await chips.last().click({ button: 'right' });
    const lastBox = await chips.last().boundingBox();
    const darkBox = await menu.boundingBox();
    expect(darkBox.y).toBeGreaterThanOrEqual(8);
    expect(darkBox.y + darkBox.height).toBeLessThanOrEqual(lastBox.y);
    await expect(menu.locator('.cm-danger use')).toHaveAttribute('href', '#ui-trash');
    await menu.screenshot({ path: testInfo.outputPath('group-menu-dark.png'), animations: 'disabled' });
    await colors.last().click();
    await expect(menu).toHaveCount(0);
    await chips.last().click({ button: 'right' });
    await expect(colors.last()).toHaveAttribute('aria-pressed', 'true');
    await menu.locator('.cm-row').nth(1).click();
    await chips.last().click({ button: 'right' });
    await expect(menu.locator('.cm-row').nth(1)).toContainText('展开分组');
  } finally { await closeApp(ctx); }
});

test('异步存档等待落盘并按顺序合并多窗编辑，失败后可以重试', async () => {
  const ctx = await openApp({ seed: {
    settings: { lastSeenVersion: EXPECTED_VERSION }, groups: [], trash: [],
    notes: [{ id: 'async-a', title: '初始 A' }, { id: 'async-b', title: '初始 B' }]
  } });
  try {
    for (const id of ['async-a', 'async-b']) {
      expect(await ctx.win.evaluate(id => window.api.pinToDesktop(id), id)).toBe(true);
    }
    const a = ctx.electronApp.windows().find(page => page.url().endsWith('id=async-a'));
    const b = ctx.electronApp.windows().find(page => page.url().endsWith('id=async-b'));
    const blockRename = (fail) => ctx.electronApp.evaluate(({ app }, fail) => {
      const require = process.getBuiltinModule('module').createRequire(app.getAppPath() + '/package.json');
      const fs = require('node:fs/promises');
      const rename = fs.rename;
      const file = require('node:path').join(app.getPath('userData'), 'notes-data.json');
      globalThis.__resumeSave = null;
      const busy = () => Object.assign(new Error('injected rename failure'), { code: 'EBUSY' });
      fs.rename = (tmp, dest) => {
        if (dest !== file) return rename(tmp, dest);
        // 持续占用本次写入的临时文件，覆盖自动重试耗尽后保留草稿的路径。
        fs.rename = fail ? (src, target) => {
          if (src === tmp && target === file) return Promise.reject(busy());
          if (target === file) fs.rename = rename;
          return rename(src, target);
        } : rename;
        return new Promise((resolve, reject) => {
          globalThis.__resumeSave = () => fail
            ? reject(busy())
            : rename(tmp, dest).then(resolve, reject);
        });
      };
    }, fail);
    const waitForRename = () => expect.poll(() => ctx.electronApp.evaluate(() => Boolean(globalThis.__resumeSave))).toBe(true);
    const resumeRename = () => ctx.electronApp.evaluate(() => { globalThis.__resumeSave(); });
    const startSave = (page, title) => page.evaluate(title => {
      note.title = title;
      const draftToken = window.api.captureNoteDraft(note);
      window.testSaved = null;
      window.testSave = window.api.noteUpdate(note, { draftToken }).then(ok => { window.testSaved = ok; return ok; });
    }, title);
    await blockRename(false);
    await startSave(a, '窗口 A');
    await waitForRename();
    await startSave(b, '窗口 B');
    expect(await a.evaluate(() => window.testSaved)).toBeNull();
    expect(await b.evaluate(() => window.testSaved)).toBeNull();
    expect((await ux01ReadData(ctx.userDataDir)).notes.map(note => note.title)).toEqual(['初始 A', '初始 B']);
    await resumeRename();
    expect(await a.evaluate(() => window.testSave)).toBe(true);
    expect(await b.evaluate(() => window.testSave)).toBe(true);

    await blockRename(true);
    await startSave(a, '重试后的 A');
    await waitForRename();
    await resumeRename();
    expect(await a.evaluate(() => window.testSave)).toBe(false);
    expect((await ux01ReadData(ctx.userDataDir)).notes.map(note => note.title)).toEqual(['窗口 A', '窗口 B']);
    const recovery = JSON.parse(await fs.readFile(path.join(ctx.userDataDir, 'notes-recovery.json'), 'utf8'));
    expect(recovery.notes['async-a'].note.title).toBe('重试后的 A');
    expect((await fs.readdir(ctx.userDataDir)).filter(name => name.endsWith('.tmp'))).toEqual([]);
    await startSave(a, '重试后的 A');
    expect(await a.evaluate(() => window.testSave)).toBe(true);
    expect((await ux01ReadData(ctx.userDataDir)).notes.map(note => note.title)).toEqual(['重试后的 A', '窗口 B']);
  } finally { await closeApp(ctx); }
});

test('1.3.5 多窗刷盘只写未提交的编辑，不重复写入干净和已保存的钉窗', async () => {
  const ctx = await openApp({ seed: {
    settings: { lastSeenVersion: EXPECTED_VERSION }, groups: [], trash: [],
    notes: ['clean', 'saved', 'dirty'].map(id => ({ id, title: id, desktopPin: true }))
  } });
  const { electronApp, win } = ctx;
  try {
    const note = id => electronApp.windows().find(page => page.url().endsWith('/note.html?id=' + id));
    for (const id of ['clean', 'saved', 'dirty']) {
      await expect.poll(() => !!note(id)).toBe(true);
      await expect(note(id).locator('#dnTitle')).toHaveValue(id);
    }
    await electronApp.evaluate(({ ipcMain }) => {
      const update = ipcMain._invokeHandlers.get('note:update');
      globalThis.updatedNotes = [];
      ipcMain.removeHandler('note:update');
      ipcMain.handle('note:update', (e, n, opts) => {
        globalThis.updatedNotes.push(n.id);
        return update(e, n, opts);
      });
    });
    await note('saved').locator('#dnTitle').fill('已提交');
    expect(await note('saved').evaluate(() => saveNow())).toBe(true);
    await note('dirty').locator('#dnTitle').fill('关窗前编辑');
    await note('dirty').evaluate(() => { clearTimeout(saveTimer); saveTimer = null; });
    expect(await win.evaluate(() => window.api.closeAllDetached())).toBe(true);
    expect(await electronApp.evaluate(() => globalThis.updatedNotes)).toEqual(['saved', 'dirty']);
    const titles = (await ux01ReadData(ctx.userDataDir)).notes.map(n => n.title);
    expect(titles).toEqual(['clean', '已提交', '关窗前编辑']);
  } finally { await closeApp(ctx); }
});

test('多窗关闭复用在途写入，等待后窗时再次编辑首窗也会落盘', () => closeDuringEdits(false));
test('多窗补写时后窗又有编辑，保留窗口并允许再次关闭', () => closeDuringEdits(true));

async function closeDuringEdits(editAgain) {
  const ctx = await openApp({ seed: {
    settings: { lastSeenVersion: EXPECTED_VERSION }, groups: [], trash: [],
    notes: ['front', 'back'].map(id => ({ id, title: id }))
  } });
  const { electronApp, win } = ctx;
  try {
    for (const id of ['front', 'back']) {
      expect(await win.evaluate(id => window.api.pinToDesktop(id), id)).toBe(true);
    }
    const page = id => electronApp.windows().find(w => w.url().endsWith('/note.html?id=' + id));
    const edit = (id, title) => page(id).evaluate(value => {
      const input = document.querySelector('#dnTitle');
      input.value = value;
      input.dispatchEvent(new Event('input'));
      clearTimeout(saveTimer);
    }, title);
    const writes = () => electronApp.evaluate(() => globalThis.writeIds);
    await electronApp.evaluate(({ ipcMain, BrowserWindow }, editAgain) => {
      const back = BrowserWindow.getAllWindows().find(w => w.webContents.getURL().endsWith('id=back')).webContents;
      const send = back.send.bind(back);
      back.send = (channel, ...args) => {
        if (channel === 'note:flush-request') globalThis.flushingBack = true;
        return send(channel, ...args);
      };
      const update = ipcMain._invokeHandlers.get('note:update');
      globalThis.writeIds = [];
      const gates = {
        back: new Promise(resolve => { globalThis.resumeBack = resolve; }),
        front: editAgain ? new Promise(resolve => { globalThis.resumeFront = resolve; }) : Promise.resolve()
      };
      ipcMain.removeHandler('note:update');
      ipcMain.handle('note:update', async (event, note, opts) => {
        globalThis.writeIds.push(note.id);
        await gates[note.id];
        return update(event, note, opts);
      });
    }, editAgain);
    await page('back').locator('#dnTitle').fill('后窗自动保存');
    await expect.poll(writes).toEqual(['back']);
    await win.evaluate(() => { window.closeResult = window.api.closeAllDetached(); });
    await expect.poll(() => electronApp.evaluate(() => !!globalThis.flushingBack)).toBe(true);
    // 首窗已确认过一次。暂停它的新防抖计时，确保最后一次修改靠关窗流程提交。
    await edit('front', '首窗最后编辑');
    await electronApp.evaluate(() => globalThis.resumeBack());
    if (editAgain) {
      await expect.poll(writes).toEqual(['back', 'front']);
      await edit('back', '补写时的新内容');
      await electronApp.evaluate(() => globalThis.resumeFront());
      expect(await win.evaluate(() => window.closeResult)).toBe(false);
      await expect(page('front').locator('#dnTitle')).toHaveValue('首窗最后编辑');
      await expect(page('back').locator('#dnTitle')).toHaveValue('补写时的新内容');
      expect(await win.evaluate(() => window.api.closeAllDetached())).toBe(true);
    } else {
      expect(await win.evaluate(() => window.closeResult)).toBe(true);
    }
    expect(await writes()).toEqual(editAgain ? ['back', 'front', 'back'] : ['back', 'front']);
    const disk = await ux01ReadData(ctx.userDataDir);
    expect(disk.notes.map(n => n.title)).toEqual(['首窗最后编辑', editAgain ? '补写时的新内容' : '后窗自动保存']);
  } finally { await closeApp(ctx); }
}
