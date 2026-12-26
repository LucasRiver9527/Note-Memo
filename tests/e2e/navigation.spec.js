const { test, expect } = require('@playwright/test');
const { path, fs, EXPECTED_VERSION, openApp, closeApp, stableClick, pinBoardNote, ux01ReadData } = require('./app-fixture.js');

test('UX-19A 文档工具栏：可访问命名分组、键盘预览焦点、宽窄与主题布局', async () => {
  const ctx = await openApp();
  try {
    const wideShot = test.info().outputPath('ux19a-doc-wide.png');
    const narrowShot = test.info().outputPath('ux19a-doc-narrow.png');
    const geometry = () => {
      const tb = document.querySelector('.doc-toolbar');
      const tr = tb.getBoundingClientRect();
      const els = Array.from(tb.querySelectorAll('button, input')).filter((el) => el.offsetParent !== null);
      const rects = els.map((el) => el.getBoundingClientRect());
      let outOfBounds = 0;
      rects.forEach((r) => { if (r.left < tr.left - 1 || r.right > tr.right + 1 || r.top < tr.top - 1 || r.bottom > tr.bottom + 1) outOfBounds++; });
      let overlaps = 0;
      for (let i = 0; i < rects.length; i++) for (let j = i + 1; j < rects.length; j++) {
        const a = rects[i], b = rects[j];
        if (a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1) overlaps++;
      }
      return { count: els.length, outOfBounds, overlaps, over: tb.scrollWidth - tb.clientWidth };
    };

    await stableClick(ctx.win.locator('#btnAdd'));
    await ctx.win.locator('#board .note .note-title').first().fill('文档工具栏');
    await stableClick(ctx.win.locator('#viewDoc'));
    await stableClick(ctx.win.locator('.doc-pick-item').first());
    await expect(ctx.win.locator('.doc-toolbar')).toBeVisible();

    // 可访问命名分组（不绑定精确数量/顺序）
    const groups = await ctx.win.evaluate(() => Array.from(document.querySelectorAll('.doc-toolbar [role="group"]')).map((g) => ({ role: g.getAttribute('role'), name: (g.getAttribute('aria-label') || '').trim() })));
    expect(groups.length).toBeGreaterThanOrEqual(4);
    expect(groups.every((g) => g.role === 'group' && g.name.length > 0)).toBe(true);

    for (const id of ['Back', 'Preview', 'Bold', 'Highlight', 'HlColor', 'Align', 'Image', 'Table', 'Desktop', 'Find', 'ExportMd', 'More']) {
      await expect(ctx.win.locator('#btnDoc' + id)).toBeVisible();
    }
    for (const [trigger, items] of [['Align', ['AlignLeft', 'AlignCenter', 'AlignRight']], ['More', ['Todo', 'Group', 'Remind', 'Color', 'Pin', 'Del']]]) {
      const button = ctx.win.locator('#btnDoc' + trigger);
      await button.press('Enter');
      for (const item of items) await expect(ctx.win.locator('#btnDoc' + item)).toBeInViewport();
      await ctx.win.keyboard.press('Escape');
      await expect(ctx.win.locator('#btnDoc' + items[0])).toBeHidden();
    }

    // 键盘预览：Enter 进入、Space 退出；重建后焦点保留；contenteditable 同步；不触发全局空白/平移
    await ctx.win.locator('#btnDocPreview').focus();
    await ctx.win.keyboard.press('Enter');
    await expect(ctx.win.locator('#btnDocPreview .doc-btn-label')).toHaveText('退出预览');
    await expect(ctx.win.locator('#btnDocPreview')).toHaveAttribute('aria-pressed', 'true');
    await expect(ctx.win.locator('#docContent')).toHaveAttribute('contenteditable', 'false');
    expect(await ctx.win.evaluate(() => document.activeElement && document.activeElement.id)).toBe('btnDocPreview');

    await expect(ctx.win.locator('#btnDocBold, #btnDocTable, #btnDocAlign')).toHaveCount(0);
    await expect(ctx.win.locator('#btnDocFind')).toBeVisible();
    await ctx.win.keyboard.press('Space');
    await expect(ctx.win.locator('#btnDocPreview .doc-btn-label')).toHaveText('预览');
    await expect(ctx.win.locator('#btnDocPreview')).toHaveAttribute('aria-pressed', 'false');
    await expect(ctx.win.locator('#docContent')).toHaveAttribute('contenteditable', 'true');
    expect(await ctx.win.evaluate(() => document.activeElement && document.activeElement.id)).toBe('btnDocPreview');
    expect(await ctx.win.evaluate(() => document.body.classList.contains('pan-mode'))).toBe(false);

    // 焦点保留后下一次 Tab 到达有效控件
    await ctx.win.keyboard.press('Tab');
    expect(await ctx.win.evaluate(() => { const el = document.activeElement; return !!el && el !== document.body && (el.tagName === 'BUTTON' || el.tagName === 'INPUT' || el.tagName === 'SELECT' || el.tagName === 'TEXTAREA'); })).toBe(true);

    // 浅色非玻璃宽窗（经现有外观应用路径；不注入背景）
    await ctx.win.evaluate(() => { state.settings.appearanceMode = 'light'; state.settings.glass = false; state.settings.backgroundImage = null; applyTheme(); });
    await ctx.electronApp.evaluate(({ BrowserWindow }) => { const w = BrowserWindow.getAllWindows().find((x) => x.webContents.getURL().includes('renderer/index.html')); w.setBounds({ width: 1080, height: 760 }); });
    await ctx.win.waitForTimeout(250);
    const wide = await ctx.win.evaluate(geometry);
    expect(wide.count).toBeGreaterThanOrEqual(10);
    expect(wide.outOfBounds).toBe(0);
    expect(wide.overlaps).toBe(0);
    expect(wide.over).toBeLessThanOrEqual(1);
    await ctx.win.screenshot({ path: wideShot });

    // 深色 + 玻璃 + 受控本地背景（data URI 仅作视觉夹具）窄窗 640，并切换英文后复检边界
    await ctx.win.evaluate(() => {
      state.settings.appearanceMode = 'dark';
      state.settings.glass = true;
      state.settings.backgroundImage = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAAC0lEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
      state.settings.language = 'en';
      applyTheme();
      applyLanguage();
      renderAll();
    });
    // 确认视觉状态确实生效（不是“因为没改所以看起来没坏”）
    const visual = await ctx.win.evaluate(() => ({
      glass: document.body.classList.contains('glass'),
      light: document.body.classList.contains('light-mode'),
      toolbarBlur: getComputedStyle(document.querySelector('.doc-toolbar')).backdropFilter || getComputedStyle(document.querySelector('.doc-toolbar')).webkitBackdropFilter || ''
    }));
    expect(visual.glass).toBe(true);
    expect(visual.light).toBe(false);
    expect(visual.toolbarBlur).toContain('blur');

    await ctx.electronApp.evaluate(({ BrowserWindow }) => { const w = BrowserWindow.getAllWindows().find((x) => x.webContents.getURL().includes('renderer/index.html')); w.setBounds({ width: 640, height: 700 }); });
    await ctx.win.waitForTimeout(250);
    const narrowEn = await ctx.win.evaluate(geometry);
    expect(narrowEn.outOfBounds).toBe(0);
    expect(narrowEn.overlaps).toBe(0);
    expect(narrowEn.over).toBeLessThanOrEqual(1);
    expect(await ctx.win.locator('#btnDocPreview .doc-btn-label')).toHaveText('Preview');
    await ctx.win.screenshot({ path: narrowShot });
    await stableClick(ctx.win.locator('#btnDocMore'));
    await expect(ctx.win.locator('#btnDocDel')).toBeInViewport({ ratio: 1 });
    await ctx.win.keyboard.press('Escape');

    // 待办文档变体：不得含格式/预览按钮，导出与删除仍在
    const todo = await ctx.win.evaluate(() => {
      const n = state.notes.find((x) => x.id === docNoteId);
      n.type = 'todo'; n.items = []; renderAll();
      return {
        format: !!document.querySelector('.doc-group-format'),
        preview: !!document.querySelector('#btnDocPreview'),
        export: !!document.querySelector('#btnDocExportMd'),
        del: !!document.querySelector('#btnDocDel')
      };
    });
    expect(todo).toEqual({ format: false, preview: false, export: true, del: true });
    await expect(ctx.win.locator("#btnDocRemind use")).toHaveAttribute("href", "#ui-clock");
    await stableClick(ctx.win.locator("#viewTodo"));
    await expect(ctx.win.locator("#todoList .todo-empty")).toHaveText("No tasks yet. Type a task above and press Enter.");
    await expect(ctx.win.locator("#todoQuickInput")).toBeVisible();
  } finally { await closeApp(ctx); }
});

test('UX-20A 桌面便签摘要：计数/只读标题/普通与键盘唤起同一窗、编辑刷新、窄窗主题与重启保留', async () => {
  const ctx = await openApp();
  let second;
  try {
    const wideShot = test.info().outputPath('ux20a-desktop-wide.png');
    const narrowShot = test.info().outputPath('ux20a-desktop-narrow.png');
    const ids = () => ctx.electronApp.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().filter((w) => w.webContents.getURL().includes('note.html')).map((w) => w.webContents.id));

    await stableClick(ctx.win.locator('#btnAdd'));
    await ctx.win.locator('#board .note .note-title').first().fill('桌面一');
    const noteWinPromise = ctx.electronApp.waitForEvent('window');
    await pinBoardNote(ctx.win);
    const noteWin = await noteWinPromise;
    await noteWin.waitForLoadState('domcontentloaded');
    await expect(noteWin.locator('#dnTitle')).toHaveValue('桌面一');
    const noteId = await ctx.win.evaluate(() => (state.notes.find((n) => n.desktopPin) || {}).id);

    // 普通视图排除钉桌便签；摘要计数/标题正确且只读
    await expect(ctx.win.locator('#board .note')).toHaveCount(0);
    await expect(ctx.win.locator('#desktopNotesCount')).toHaveText('1');
    await expect(ctx.win.locator('.dn-row')).toHaveCount(1);
    await expect(ctx.win.locator('.dn-row')).toHaveText('桌面一');
    expect(await ctx.win.evaluate(() => document.querySelectorAll('#desktopNotes input, #desktopNotes textarea, #desktopNotes [contenteditable]').length)).toBe(0);
    await expect(ctx.win.locator('#desktopNotesSummary')).toContainText('桌面便签');

    // 普通鼠标点击（无 force）：展开 -> 点击行唤起 -> 收起按钮折叠并归还焦点
    await ctx.win.locator('#desktopNotesSummary').click();
    await expect(ctx.win.locator('#desktopNotes')).toHaveAttribute('open', '');
    await ctx.win.locator('.dn-row').first().click();
    await expect(ctx.win.locator('#desktopNotes')).toHaveAttribute('open', '');
    await ctx.win.locator('#desktopNotesSummary').click();
    await expect(ctx.win.locator('#desktopNotes')).not.toHaveAttribute('open', '');
    await expect(ctx.win.locator('#desktopNotesSummary')).toBeFocused();

    // 键盘：Enter 展开；行 Enter 唤起两次同一 WC；Esc 折叠并归还焦点
    await ctx.win.locator('#desktopNotesSummary').focus();
    await ctx.win.keyboard.press('Enter');
    await expect(ctx.win.locator('#desktopNotes')).toHaveAttribute('open', '');
    const before = await ids();
    await ctx.win.locator('.dn-row').first().focus();
    await ctx.win.keyboard.press('Enter');
    await ctx.win.keyboard.press('Enter');
    await ctx.win.waitForTimeout(250);
    expect(await ids()).toEqual(before);
    await ctx.win.keyboard.press('Escape');
    await expect(ctx.win.locator('#desktopNotes')).not.toHaveAttribute('open', '');
    await expect(ctx.win.locator('#desktopNotesSummary')).toBeFocused();
    await ctx.win.locator('#desktopNotesSummary').focus();
    await ctx.win.keyboard.press('Enter');

    // 独立窗编辑保存 -> 摘要标题经 onNoteChanged 刷新
    await noteWin.locator('#dnTitle').fill('桌面一改');
    await expect.poll(async () => (await ux01ReadData(ctx.userDataDir)).notes.find((x) => x.id === noteId).title).toBe('桌面一改');
    await expect(ctx.win.locator('.dn-row').first()).toHaveText('桌面一改');

    // 最小化后键盘唤起 -> 恢复/可见
    await ctx.electronApp.evaluate(({ BrowserWindow }) => {
      const w = BrowserWindow.getAllWindows().find((x) => x.webContents.getURL().includes('note.html'));
      w.minimize();
    });
    await ctx.win.locator('.dn-row').first().focus();
    await ctx.win.keyboard.press('Enter');
    await expect.poll(() => ctx.electronApp.evaluate(({ BrowserWindow }) => {
      const w = BrowserWindow.getAllWindows().find((x) => x.webContents.getURL().includes('note.html'));
      return !!w && !w.isMinimized() && w.isVisible();
    })).toBe(true);

    // 宽窗截图（浅色默认）
    await ctx.electronApp.evaluate(({ BrowserWindow }) => { const w = BrowserWindow.getAllWindows().find((x) => x.webContents.getURL().includes('renderer/index.html')); w.setBounds({ width: 1080, height: 760 }); });
    await ctx.win.waitForTimeout(200);
    await ctx.win.screenshot({ path: wideShot });

    // 窄窗 640 + 深色玻璃背景 + 英文：普通点击仍可用、几何不越界/不重叠/不横向溢出
    await ctx.win.evaluate(() => {
      state.settings.appearanceMode = 'dark';
      state.settings.glass = true;
      state.settings.backgroundImage = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAAC0lEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
      state.settings.language = 'en';
      applyTheme(); applyLanguage(); renderAll();
    });
    await ctx.electronApp.evaluate(({ BrowserWindow }) => { const w = BrowserWindow.getAllWindows().find((x) => x.webContents.getURL().includes('renderer/index.html')); w.setBounds({ width: 640, height: 700 }); });
    await ctx.win.waitForTimeout(250);
    await expect(ctx.win.locator('#desktopNotesSummary')).toContainText('Desktop notes');
    await ctx.win.locator('#btnWorkspaceNav').click();
    // 展开后普通点击行（窄窗玻璃背景）
    if ((await ctx.win.locator('#desktopNotes').getAttribute('open')) === null) await ctx.win.locator('#desktopNotesSummary').click();
    await expect(ctx.win.locator('.dn-row').first()).toHaveAccessibleName(/Show on desktop/);
    await ctx.win.locator('.dn-row').first().click();
    const geom = await ctx.win.evaluate(() => {
      const box = document.querySelector('#desktopNotes');
      const br = box.getBoundingClientRect();
      const els = [box.querySelector('.dn-summary'), ...box.querySelectorAll('.dn-row')].filter(Boolean);
      const bad = els.filter((el) => { const r = el.getBoundingClientRect(); return r.left < br.left - 1 || r.right > br.right + 1; });
      return { over: box.scrollWidth - box.clientWidth, bad: bad.length };
    });
    expect(geom.over).toBeLessThanOrEqual(1);
    expect(geom.bad).toBe(0);
    await ctx.win.screenshot({ path: narrowShot });

    // 强制结束后重启：磁盘内容与摘要计数保留
    await ctx.electronApp.evaluate(() => process.exit(1)).catch(() => {});
    second = await openApp({ userDataDir: ctx.userDataDir });
    await expect.poll(async () => (await ux01ReadData(ctx.userDataDir)).notes.find((x) => x.id === noteId).title).toBe('桌面一改');
    await expect(second.win.locator('#desktopNotesCount')).toHaveText('1');
    await expect.poll(async () => (await second.electronApp.windows()).filter((w) => w.url().includes('note.html')).length).toBe(1);
  } finally {
    // 若第二个实例尚未接管/创建，则必须关闭本次拥有的实例，绝不遗留运行中的应用
    if (second) await closeApp(second);
    else await closeApp(ctx);
  }
});

test('UX-20A 唤起缺失窗口安全重建；非钉桌/未知 id 与独立窗来源拒绝；不干扰失败中的保存', async () => {
  const ctx = await openApp();
  try {
    await stableClick(ctx.win.locator('#btnAdd'));
    await ctx.win.locator('#board .note .note-title').first().fill('重建标题');
    const p = ctx.electronApp.waitForEvent('window');
    await pinBoardNote(ctx.win);
    const w1 = await p;
    await w1.waitForLoadState('domcontentloaded');
    await expect(w1.locator('#dnTitle')).toHaveValue('重建标题');
    const noteId = await ctx.win.evaluate(() => (state.notes.find((n) => n.desktopPin) || {}).id);

    // 模拟窗口丢失但保存的 pin 不变
    await ctx.electronApp.evaluate(({ BrowserWindow }) => {
      const w = BrowserWindow.getAllWindows().find((x) => x.webContents.getURL().includes('note.html'));
      w.suppressUnpin = true;
      w.destroy();
    });
    await expect.poll(() => ctx.electronApp.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().filter((x) => x.webContents.getURL().includes('note.html')).length)).toBe(0);
    expect((await ux01ReadData(ctx.userDataDir)).notes.find((n) => n.id === noteId).desktopPin).toBe(true);

    await ctx.win.waitForTimeout(700); // 让启动/窗口状态写入落定后再快照
    const dataPath = path.join(ctx.userDataDir, 'notes-data.json');
    const diskBefore = await fs.readFile(dataPath, 'utf8');
    const ids = () => ctx.electronApp.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().filter((x) => x.webContents.getURL().includes('note.html')).map((w) => w.webContents.id));

    // 并发挂起加载：两个请求共享同一窗口；加载完成前都不得报告成功，release 后均成功
    await ctx.electronApp.evaluate(({ BrowserWindow }) => {
      globalThis.__ux20Gate = { release: null };
      const gate = new Promise((res) => { globalThis.__ux20Gate.release = res; });
      const BWP = BrowserWindow.prototype;
      globalThis.__ux20RealLoadFile = BWP.loadFile;
      BWP.loadFile = function (...a) { return gate.then(() => globalThis.__ux20RealLoadFile.apply(this, a)); };
    });
    const winCounts = () => ctx.electronApp.evaluate(({ BrowserWindow }) => ({
      total: BrowserWindow.getAllWindows().length,
      note: BrowserWindow.getAllWindows().filter((w) => w.webContents.getURL().includes('note.html')).length
    }));
    // 分别跟踪每个请求的完成标志与结果：仅 Promise.all 挂起不足以证明“没有提前返回单个 true”。
    await ctx.win.evaluate((id) => {
      window.__ux20Done = [false, false];
      window.__ux20Results = [null, null];
      window.__ux20Both = Promise.all([0, 1].map((i) => window.api.showDesktopNote(id).then((v) => {
        window.__ux20Done[i] = true;
        window.__ux20Results[i] = v;
        return v;
      })));
    }, noteId);
    await ctx.win.waitForTimeout(400);
    expect(await ctx.win.evaluate(() => window.__ux20Done)).toEqual([false, false]); // 两个请求都未提前返回
    expect(await winCounts()).toEqual({ total: 2, note: 0 }); // 加载中：仅主窗 + 1 个新建（未完成加载）的独立窗
    await ctx.electronApp.evaluate(() => globalThis.__ux20Gate.release());
    expect(await ctx.win.evaluate(() => window.__ux20Both)).toEqual([true, true]);
    expect(await ctx.win.evaluate(() => window.__ux20Results)).toEqual([true, true]);
    expect(await ctx.win.evaluate(() => window.__ux20Done)).toEqual([true, true]);
    expect(await winCounts()).toEqual({ total: 2, note: 1 });
    await ctx.electronApp.evaluate(({ BrowserWindow }) => { if (globalThis.__ux20RealLoadFile) BrowserWindow.prototype.loadFile = globalThis.__ux20RealLoadFile; delete globalThis.__ux20RealLoadFile; });

    await expect.poll(async () => (await ids()).length).toBe(1);
    const w2id = (await ids())[0];
    const w2 = (await ctx.electronApp.windows()).find((w) => w.url().includes('note.html'));
    await expect(w2.locator('#dnTitle')).toHaveValue('重建标题');
    // 重复唤起同一窗口；不写盘
    expect(await ctx.win.evaluate((id) => window.api.showDesktopNote(id), noteId)).toBe(true);
    expect(await ids()).toEqual([w2id]);
    expect(await fs.readFile(dataPath, 'utf8')).toBe(diskBefore);

    // 非钉桌 / 未知 / 空 id 拒绝，且不新建窗口、不写盘
    const nonpinned = await ctx.win.evaluate(() => {
      const n = { id: 'np1', title: 'x', type: 'note', items: [], images: [], files: [], tables: [], desktopPin: false, x: 1, y: 1 };
      state.notes.push(n); return n.id;
    });
    expect(await ctx.win.evaluate((id) => window.api.showDesktopNote(id), nonpinned)).toBe(false);
    expect(await ctx.win.evaluate(() => window.api.showDesktopNote('no-such-id'))).toBe(false);
    expect(await ctx.win.evaluate(() => window.api.showDesktopNote(''))).toBe(false);
    expect(await ids()).toEqual([w2id]);
    expect(await fs.readFile(dataPath, 'utf8')).toBe(diskBefore);

    // 受信独立窗也不能唤起（仅主窗）
    expect(await w2.evaluate((id) => window.api.showDesktopNote(id), noteId)).toBe(false);

    // 独立窗保存失败时唤起不得 flush/清编辑/关窗
    await ctx.electronApp.evaluate(({ ipcMain }) => {
      globalThis.__ux20RealUpdate = ipcMain._invokeHandlers.get('note:update');
      ipcMain.removeHandler('note:update');
      ipcMain.handle('note:update', () => { throw new Error('模拟保存失败'); });
    });
    await w2.locator('#dnTitle').fill('失败中的编辑');
    await expect(w2.locator('#dnUnpin use')).toHaveAttribute('href', '#ui-warning');
    await ctx.win.evaluate((id) => window.api.showDesktopNote(id), noteId);
    await ctx.win.waitForTimeout(300);
    expect(await ids()).toEqual([w2id]);
    await expect(w2.locator('#dnTitle')).toHaveValue('失败中的编辑');
  } finally {
    await ctx.electronApp.evaluate(({ ipcMain, BrowserWindow }) => {
      if (globalThis.__ux20RealUpdate) { try { ipcMain.removeHandler('note:update'); } catch (e) { /* ignore */ } ipcMain.handle('note:update', globalThis.__ux20RealUpdate); delete globalThis.__ux20RealUpdate; }
      if (globalThis.__ux20RealLoadFile) { BrowserWindow.prototype.loadFile = globalThis.__ux20RealLoadFile; delete globalThis.__ux20RealLoadFile; }
    }).catch(() => {});
    await closeApp(ctx);
  }

  // 损坏且无可用备份（隔离临时数据）：只读下唤起同样拒绝、无新窗口、无空写
  const bad = await openApp({ seedRaw: '{broken-primary', seedBak: '{broken-backup' });
  try {
    await expect(bad.win.locator('body')).toHaveClass(/data-readonly/);
    expect(await bad.win.evaluate(() => window.api.showDesktopNote('any-id'))).toBe(false);
    expect(await bad.electronApp.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().filter((w) => w.webContents.getURL().includes('note.html')).length)).toBe(0);
    expect(await fs.readFile(path.join(bad.userDataDir, 'notes-data.json'), 'utf8')).toBe('{broken-primary');
  } finally { await closeApp(bad); }
});

test('UX-20A 摘要随取消钉桌/删除/成功导入刷新，陈旧行 API 拒绝', async () => {
  const ctx = await openApp();
  try {
    // 展开摘要区（键盘），以便断言空态可见
    await ctx.win.locator('#desktopNotesSummary').focus();
    await ctx.win.keyboard.press('Enter');
    await expect(ctx.win.locator('#desktopNotes')).toHaveAttribute('open', '');

    for (const title of ['钉一', '钉二']) {
      await stableClick(ctx.win.locator('#btnAdd'));
      await ctx.win.locator('#board .note .note-title').last().fill(title);
      const p = ctx.electronApp.waitForEvent('window');
      await pinBoardNote(ctx.win);
      const w = await p;
      await w.waitForLoadState('domcontentloaded');
    }
    await expect(ctx.win.locator('#desktopNotesCount')).toHaveText('2');
    await expect(ctx.win.locator('.dn-row')).toHaveCount(2);

    // 取消一个钉桌（独立窗）
    const w1 = (await ctx.electronApp.windows()).find((w) => w.url().includes('note.html'));
    await w1.locator('#dnUnpin').click();
    await expect.poll(async () => ctx.win.locator('.dn-row').count()).toBe(1);
    await expect(ctx.win.locator('#desktopNotesCount')).toHaveText('1');
    await expect(ctx.win.locator('#recentUnpinned')).toBeVisible();

    // 删除剩余钉桌便签 -> 空态 + 计数 0；陈旧 id 拒绝
    const remainingId = await ctx.win.evaluate(() => (state.notes.find((n) => n.desktopPin) || {}).id);
    await ctx.win.evaluate((id) => deleteNote(id), remainingId);
    await expect.poll(async () => ctx.win.locator('.dn-row').count()).toBe(0);
    await expect(ctx.win.locator('#desktopNotesCount')).toHaveText('0');
    await expect(ctx.win.locator('#desktopNotesEmpty')).toBeVisible();
    // 等磁盘反映删除（渲染层 save 有防抖），再验证陈旧 id 拒绝
    await expect.poll(async () => (await ux01ReadData(ctx.userDataDir)).notes.some((n) => n.id === remainingId)).toBe(false);
    expect(await ctx.win.evaluate((id) => window.api.showDesktopNote(id), remainingId)).toBe(false);

    // 成功导入替换：备份含 1 个钉桌便签（新 id/标题）-> 摘要 1/新标题/独立窗；旧 id 拒绝
    const importedId = 'imp-pin-1';
    const importedTitle = '导入钉桌';
    await ctx.electronApp.evaluate(({ ipcMain }, data) => {
      globalThis.__ux20RealImport = ipcMain._invokeHandlers.get('data:import');
      ipcMain.removeHandler('data:import');
      ipcMain.handle('data:import', () => ({ ok: true, data }));
    }, {
      version: 2, settings: { viewMode: 'board', lastSeenVersion: EXPECTED_VERSION }, groups: [], trash: [],
      notes: [{ id: importedId, title: importedTitle, content: '', type: 'note', items: [], images: [], files: [], tables: [], color: '#93f1ce', textColor: null, groupId: null, pinned: false, desktopPin: true, x: 40, y: 40, positionAll: { x: 40, y: 40 }, w: 220, h: 160, z: 1, createdAt: 1, updatedAt: 1 }]
    });
    await stableClick(ctx.win.locator('#btnSettings'));
    await stableClick(ctx.win.locator('.sp-nav-item[data-tab="backup"]'));
    await stableClick(ctx.win.locator('#btnImport'));
    await expect(ctx.win.locator('#cmOk')).toBeVisible();
    await stableClick(ctx.win.locator('#cmOk'));
    await expect.poll(async () => ctx.win.locator('#desktopNotesCount').textContent()).toBe('1');
    await expect(ctx.win.locator('.dn-row')).toHaveCount(1);
    await expect(ctx.win.locator('.dn-row')).toHaveText(importedTitle);
    await expect(ctx.win.locator('#recentUnpinned')).toBeHidden();
    expect(await ctx.win.evaluate(() => localStorage.getItem('note-memo.recent-unpinned.v1'))).toBeNull();
    // 导入的钉桌便签窗口由成功替换路径重开
    await expect.poll(async () => (await ctx.electronApp.windows()).filter((w) => w.url().includes('note.html')).length).toBe(1);
    // 旧（已删除）id 拒绝；导入的新钉桌 id 可安全唤起（复用窗口、不写盘）
    expect(await ctx.win.evaluate((id) => window.api.showDesktopNote(id), remainingId)).toBe(false);
    expect(await ctx.win.evaluate((id) => window.api.showDesktopNote(id), importedId)).toBe(true);
  } finally {
    await ctx.electronApp.evaluate(({ ipcMain }) => {
      if (globalThis.__ux20RealImport) { try { ipcMain.removeHandler('data:import'); } catch (e) { /* ignore */ } ipcMain.handle('data:import', globalThis.__ux20RealImport); delete globalThis.__ux20RealImport; }
    }).catch(() => {});
    await closeApp(ctx);
  }
});

test('UX-22A 条件行：分组/搜索/归档/折叠逐个移除与全部清除、结果单位、安全长文本、键盘与窄窗', async () => {
  const groupId = 'g" ><img src=x onerror=alert(1)>';
  const longEn = 'Very long english group name that should truncate with ellipsis safely 1234567890';
  const seed = {
    version: 2, settings: { viewMode: 'board', lastSeenVersion: EXPECTED_VERSION },
    groups: [
      { id: groupId, name: 'A" ><b id="fs-pwn"></b>', color: '#93f1ce' },
      { id: 'g2', name: longEn, color: '#f7d65a' }
    ],
    trash: [],
    notes: [
      { id: 'a1', title: 'Alpha', content: '', type: 'note', items: [], images: [], files: [], tables: [], color: '#93f1ce', textColor: null, groupId, pinned: false, desktopPin: false, archived: false, x: 10, y: 10, positionAll: { x: 10, y: 10 }, w: 200, h: 140, z: 1, createdAt: 1, updatedAt: 1 },
      { id: 'b1', title: 'Beta', content: '', type: 'note', items: [], images: [], files: [], tables: [], color: '#93f1ce', textColor: null, groupId: 'g2', pinned: false, desktopPin: false, archived: false, x: 10, y: 10, positionAll: { x: 10, y: 10 }, w: 200, h: 140, z: 2, createdAt: 2, updatedAt: 2 },
      { id: 'c1', title: 'Archived One', content: '', type: 'note', items: [], images: [], files: [], tables: [], color: '#93f1ce', textColor: null, groupId: null, pinned: false, desktopPin: false, archived: true, x: 10, y: 10, positionAll: { x: 10, y: 10 }, w: 200, h: 140, z: 3, createdAt: 3, updatedAt: 3 },
      { id: 't1', title: 'Todo One', content: '', type: 'todo', items: [{ id: 'i1', text: 'task', done: false }], images: [], files: [], tables: [], color: '#93f1ce', textColor: null, groupId, pinned: false, desktopPin: false, archived: false, reminder: { enabled: true, time: new Date(Date.now() + 3600e3).toISOString(), fired: false }, x: 10, y: 10, positionAll: { x: 10, y: 10 }, w: 200, h: 140, z: 4, createdAt: 4, updatedAt: 4 }
    ]
  };
  const ctx = await openApp({ seed });
  try {
    const wideShot = test.info().outputPath('ux22a-status-wide.png');
    const narrowShot = test.info().outputPath('ux22a-status-narrow.png');

    // 无条件下：条件行隐藏（有可见结果时不显示任何条件/状态）
    await expect(ctx.win.locator('#filterStatus')).toHaveClass(/hidden/);

    // 分组条件（带恶意名）：普通点击 + 安全文本，无注入元素
    await ctx.win.evaluate((id) => setFilter('group', id), groupId);
    await expect(ctx.win.locator('#filterStatus')).toHaveClass(/hidden/);
    await expect(ctx.win.locator('#workspaceCount')).toHaveText('2 条便签');
    await expect(ctx.win.locator('#workspaceTitle')).toContainText('A" ><b id="fs-pwn"></b>');
    expect(await ctx.win.evaluate(() => !!document.getElementById('fs-pwn'))).toBe(false);

    // 搜索条件（键盘输入），行内显示安全查询
    await ctx.win.locator('#searchInput').fill('Alpha');
    await expect.poll(() => ctx.win.locator('#filterStatus .fs-tag').count()).toBe(2);
    await expect(ctx.win.locator('#filterStatus')).toContainText('搜索: Alpha');
    await expect(ctx.win.locator('.fs-count')).toHaveText('1 条便签');

    // 移除搜索条件：其它状态（分组）保留，焦点回到搜索框
    await expect(ctx.win.locator('#findResults')).toBeVisible();
    await expect(ctx.win.locator('#findResults')).toContainText('1 条结果');
    await ctx.win.locator('#findEnd').click();
    await expect(ctx.win.locator('#filterStatus')).toHaveClass(/hidden/);
    await expect(ctx.win.locator('#workspaceCount')).toHaveText('2 条便签');
    await expect(ctx.win.locator('#searchInput')).toBeFocused();
    expect(await ctx.win.evaluate(() => filter.group)).toBe(groupId);

    // 折叠条件：显示折叠分组；可单独移除
    await ctx.win.evaluate(() => toggleGroupCollapse('g2'));
    await expect(ctx.win.locator('#filterStatus')).toContainText('已折叠');
    await ctx.win.locator('#filterStatus .fs-tag', { hasText: '已折叠' }).locator('.fs-tag-x').click();
    await expect(ctx.win.locator('#filterStatus')).not.toContainText('已折叠');
    expect(await ctx.win.evaluate(() => state.settings.collapsedGroups.g2)).toBeFalsy();

    // 折叠便签视图计数单位（任务与提醒项）
    await stableClick(ctx.win.locator('#viewTodo'));
    await ctx.win.evaluate((id) => setFilter('group', id), groupId);
    // The note's reminder is attached to its task instead of duplicating the row.
    await expect(ctx.win.locator('#workspaceCount')).toHaveText('1 个任务与提醒项');
    await expect(ctx.win.locator('.todo-line[data-item="i1"] .tl-rule')).toBeVisible();
    await stableClick(ctx.win.locator('#viewBoard'));

    // 归档：忽略底层分组，不显示为活动分组标签；有忽略说明；归档条件可移除
    await stableClick(ctx.win.locator('#btnArchiveFilter'));
    await expect(ctx.win.locator('#filterStatus')).toContainText('归档');
    expect(await ctx.win.evaluate(() => document.querySelectorAll('#filterStatus .fs-tag').length)).toBe(1);
    await expect(ctx.win.locator('#filterStatus')).toContainText('忽略分组');
    await ctx.win.locator('#filterStatus .fs-tag-x').first().click();
    await expect(ctx.win.locator('#filterStatus')).not.toContainText('归档');
    expect(await ctx.win.evaluate(() => filter.group)).toBe(groupId); // 底层分组保留

    // 长英文分组名：文本保留、省略号不溢出
    await ctx.win.evaluate(() => setFilter('group', 'g2'));
    await ctx.win.locator('#searchInput').fill('Beta');
    await expect(ctx.win.locator('#filterStatus .fs-tag')).toHaveCount(2);
    const ell = await ctx.win.evaluate(() => {
      const lab = document.querySelector('#filterStatus .fs-tag:nth-of-type(2) .fs-tag-label');
      const x = document.querySelector('#filterStatus .fs-tag:nth-of-type(2) .fs-tag-x');
      return {
        text: lab.textContent,
        clipped: lab.scrollWidth > lab.clientWidth + 1,
        // 项目 tooltip 体系会把 title 转成 data-tip-text（title 被清空），完整文本仍在
        full: lab.getAttribute('data-tip-text') || lab.title,
        xAria: x.getAttribute('aria-label') || x.title
      };
    });
    expect(ell.text).toContain('分组: ' + longEn);
    expect(ell.full).toContain('分组: ' + longEn);
    expect(ell.xAria).toContain(longEn);

    // 键盘到达标签并移除（不强制点击）
    await ctx.win.locator('#filterStatus .fs-tag', { hasText: '分组' }).locator('.fs-tag-x').focus();
    await ctx.win.keyboard.press('Enter');
    await expect(ctx.win.locator('#filterStatus .fs-tag')).toHaveCount(1);
    await expect(ctx.win.locator('#filterStatus')).toContainText('搜索: Beta');
    await ctx.win.locator('#searchInput').fill('');
    await expect(ctx.win.locator('#filterStatus')).toHaveClass(/hidden/);

    // 未分组条件行本地化（中文 -> 未分组；不是原始英文 ID）
    await ctx.win.evaluate(() => setFilter('group', 'ungrouped'));
    await expect(ctx.win.locator('#workspaceTitle')).toHaveText('未分组');
    await expect(ctx.win.locator('#filterStatus')).toHaveClass(/hidden/);
    await ctx.win.screenshot({ path: test.info().outputPath('compact-workspace-heading.png') });

    // 备忘录/文档视图：查询 + 分组下正确计数（Alpha 属于恶意分组 groupId）
    await ctx.win.evaluate((id) => setFilter('group', id), groupId);
    await ctx.win.locator('#searchInput').fill('Alpha');
    await stableClick(ctx.win.locator('#viewMemo'));
    await expect.poll(() => ctx.win.evaluate(() => (filter.query || '').trim())).toBe('Alpha');
    await expect(ctx.win.locator('.fs-count')).toHaveText('1 条便签');
    await stableClick(ctx.win.locator('#viewDoc'));
    await expect(ctx.win.locator('.fs-count')).toHaveText('1 条便签');

    // 清除分组后保留非空查询
    await ctx.win.locator('#filterStatus .fs-tag', { hasText: '分组' }).locator('.fs-tag-x').click();
    expect(await ctx.win.evaluate(() => ({ q: filter.query, g: filter.group }))).toEqual({ q: 'Alpha', g: 'all' });
    await expect(ctx.win.locator('#filterStatus .fs-tag')).toHaveCount(1);
    // 恢复分组，进入折叠多条件场景
    await ctx.win.evaluate(() => setFilter('group', 'g2'));

    // 折叠两组：清除其一保留另一个与快照，再全部清除复位
    await ctx.win.evaluate(() => { toggleGroupCollapse('g2'); toggleGroupCollapse('g1'); });
    await expect(ctx.win.locator('#filterStatus .fs-tag', { hasText: '已折叠' })).toHaveCount(2);
    await ctx.win.locator('#filterStatus .fs-tag', { hasText: '已折叠' }).first().locator('.fs-tag-x').click();
    const oneFold = await ctx.win.evaluate(() => ({
      folded: document.querySelectorAll('#filterStatus .fs-tag').length &&
        Array.from(document.querySelectorAll('#filterStatus .fs-tag')).filter((t) => /已折叠/.test(t.textContent)).length,
      cg2: !!state.settings.collapsedGroups.g2, cg1: !!state.settings.collapsedGroups.g1,
      snap: Object.keys(state.settings.collapseSnapshot || {}).length
    }));
    expect(oneFold.folded).toBe(1);            // 仅剩一个折叠标签
    expect(oneFold.cg2 !== oneFold.cg1).toBe(true); // 其一保留
    expect(oneFold.snap).toBeGreaterThanOrEqual(1);  // 保留的快照仍在
    await ctx.win.evaluate(() => { if (state.settings.collapsedGroups.g1) toggleGroupCollapse('g1'); if (state.settings.collapsedGroups.g2) toggleGroupCollapse('g2'); });

    // 多条件 + 长文本：1080 浅色截图与几何，搜索焦点跨窗口尺寸保持
    await ctx.win.locator('#searchInput').fill('Alpha <b>x</b> 很长的搜索条件内容内容内容内容内容内容内容内容');
    await ctx.win.evaluate(() => { toggleGroupCollapse('g2'); });
    await ctx.electronApp.evaluate(({ BrowserWindow }) => { const w = BrowserWindow.getAllWindows().find((x) => x.webContents.getURL().includes('renderer/index.html')); w.setBounds({ width: 1080, height: 760 }); });
    await ctx.win.waitForTimeout(200);
    await ctx.win.locator('#searchInput').focus();
    const g1 = await ctx.win.evaluate(() => {
      const row = document.querySelector('#filterStatus');
      const rr = row.getBoundingClientRect();
      const bad = Array.from(row.children).filter((el) => { const r = el.getBoundingClientRect(); return r.left < rr.left - 1 || r.right > rr.right + 1; }).length;
      return { hidden: row.classList.contains('hidden'), bad, over: row.scrollWidth - row.clientWidth };
    });
    expect(g1.hidden).toBe(false);
    expect(g1.bad).toBe(0);
    expect(g1.over).toBeLessThanOrEqual(1);
    expect(await ctx.win.locator('#searchInput')).toBeFocused();
    await ctx.win.screenshot({ path: wideShot });

    // 640 深色玻璃 + 英文 + 长条件：无溢出/重叠、搜索焦点保持
    await ctx.win.evaluate(() => {
      state.settings.appearanceMode = 'dark';
      state.settings.glass = true;
      state.settings.language = 'en';
      applyTheme(); applyLanguage(); renderAll();
    });
    await ctx.electronApp.evaluate(({ BrowserWindow }) => { const w = BrowserWindow.getAllWindows().find((x) => x.webContents.getURL().includes('renderer/index.html')); w.setBounds({ width: 640, height: 700 }); });
    await ctx.win.waitForTimeout(250);
    await ctx.win.locator('#searchInput').focus();
    const g2 = await ctx.win.evaluate(() => {
      const row = document.querySelector('#filterStatus');
      const rr = row.getBoundingClientRect();
      const els = Array.from(row.children).map((el) => el.getBoundingClientRect());
      let overlap = 0;
      for (let i = 0; i < els.length; i++) for (let j = i + 1; j < els.length; j++) {
        const a = els[i], b = els[j];
        if (a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1) overlap++;
      }
      const bad = Array.from(row.children).filter((el) => { const r = el.getBoundingClientRect(); return r.left < rr.left - 1 || r.right > rr.right + 1; }).length;
      return { bad, overlap, over: row.scrollWidth - row.clientWidth };
    });
    expect(g2.bad).toBe(0);
    expect(g2.overlap).toBe(0);
    expect(g2.over).toBeLessThanOrEqual(1);
    expect(await ctx.win.locator('#searchInput')).toBeFocused();
    await ctx.win.screenshot({ path: narrowShot });

    // 1000 字符连续/无分词组名在 640 下不得撑破条件行；折叠标签过多时可滚动且全部可达
    await ctx.win.evaluate(() => {
      for (let i = 0; i < 10; i++) state.groups.push({ id: 'xg' + i, name: 'X'.repeat(1000), color: '#888' });
      for (let i = 0; i < 10; i++) state.settings.collapsedGroups['xg' + i] = true;
      renderAll();
    });
    const narrow2 = await ctx.win.evaluate(() => {
      const row = document.querySelector('#filterStatus');
      const note = row.querySelector('.fs-note');
      const noteFits = note ? (note.getBoundingClientRect().right <= row.getBoundingClientRect().right + 1) : true;
      row.scrollTop = row.scrollHeight; // 滚动到底，验证仍可到达底部控件
      const last = row.lastElementChild;
      const reach = last ? (last.getBoundingClientRect().bottom <= row.getBoundingClientRect().bottom + 1) : true;
      return { over: row.scrollWidth - row.clientWidth, noteFits, capped: row.scrollHeight > row.clientHeight, reach };
    });
    expect(narrow2.over).toBeLessThanOrEqual(1);
    expect(narrow2.noteFits).toBe(true);
    expect(narrow2.capped).toBe(true); // 垂直受限滚动，不再撑满整窗
    expect(narrow2.reach).toBe(true);
    await ctx.win.evaluate(() => { state.groups = state.groups.filter((g) => !/^xg/.test(g.id)); renderAll(); });

    // 全部清除（已有实现）：条件行隐藏、分组/搜索/归档/折叠复位、搜索聚焦
    await ctx.win.locator('.fs-clear').click();
    await expect(ctx.win.locator('#filterStatus')).toHaveClass(/hidden/);
    expect(await ctx.win.evaluate(() => ({ q: filter.query, g: filter.group, a: filter.archive, c: state.settings.collapsedGroups.g2 }))).toEqual({ q: '', g: 'all', a: false, c: false });
    await expect(ctx.win.locator('#searchInput')).toBeFocused();

    // 顶部语义分组（不重构导航）：筛选范围 / 视图 可访问名称
    expect(await ctx.win.evaluate(() => document.querySelector('.filter-scope').getAttribute('aria-label'))).toBe('Filter scope');
    expect(await ctx.win.evaluate(() => document.querySelector('.view-toggle').getAttribute('aria-label'))).toBe('Views');
    expect(await ctx.win.evaluate(() => document.querySelector('.view-toggle').getAttribute('role'))).toBe('group');
  } finally { await closeApp(ctx); }
});

test('UX-22A 条件行：真正空数据与无匹配时的条件行状态', async () => {
  const empty = await openApp({ seed: { version: 2, settings: { viewMode: 'board', lastSeenVersion: EXPECTED_VERSION }, groups: [], trash: [], notes: [] } });
  try {
    // 无任何条件：条件行始终隐藏；真正空数据由既有 emptyHint 展示新建入口
    await expect(empty.win.locator('#filterStatus')).toHaveClass(/hidden/);
    await expect(empty.win.locator('#filterStatus .fs-tag')).toHaveCount(0);
    await expect(empty.win.locator('#emptyHint')).toBeVisible();
    await expect(empty.win.locator('#btnEmptyCreate')).toBeVisible();
  } finally { await closeApp(empty); }

  const ctx = await openApp({ seed: { version: 2, settings: { viewMode: 'board', lastSeenVersion: EXPECTED_VERSION }, groups: [], trash: [], notes: [{ id: 'n1', title: 'One', content: '', type: 'note', items: [], images: [], files: [], tables: [], color: '#93f1ce', textColor: null, groupId: null, pinned: false, desktopPin: false, archived: false, x: 10, y: 10, positionAll: { x: 10, y: 10 }, w: 200, h: 140, z: 1, createdAt: 1, updatedAt: 1 }] } });
  try {
    await ctx.win.locator('#searchInput').fill('zzz-no-match');
    await expect(ctx.win.locator('#filterStatus')).toContainText('无匹配结果');
    await expect(ctx.win.locator('#filterStatus .fs-tag')).toHaveCount(1); // 搜索条件标签
    await expect(ctx.win.locator('.fs-count')).toHaveText('0 条便签');
    await expect(ctx.win.locator('#emptyHint')).toBeVisible();            // 既有 no-match emptyHint 保留
    await ctx.win.locator('#filterStatus .fs-tag-x').first().click();
    await expect(ctx.win.locator('#filterStatus')).toHaveClass(/hidden/); // 无条件后隐藏
  } finally { await closeApp(ctx); }
});
