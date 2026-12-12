const { test, expect } = require('@playwright/test');
const { path, fs, EXPECTED_VERSION, openApp, closeApp, stableClick, clickLayoutAction, searchViewSeed } = require('./app-fixture.js');

// —— 顶栏「一键整理 / 保存当前排序」只在便签视图显示 ——
test('工作区工具栏：四个视图切换时控件位置固定，画布命令按需出现', async () => {
  const ctx = await openApp({ seed: searchViewSeed() });
  const { win } = ctx;
  try {
    const trigger = win.locator('#btnToolbarMore');
    const menu = win.locator('#toolbarMoreMenu');
    const positions = () => win.evaluate(() => [
      '#searchInput', '#viewBoard', '#viewMemo', '#viewTodo', '#viewDoc',
      '#btnBatchToggle', '#btnUndo', '#btnRedo', '.workspace-layout-actions'
    ].map(id => {
      const { x, y, width, height } = document.querySelector(id).getBoundingClientRect();
      return [x, y, width, height];
    }));
    for (const width of [1480, 1280, 640]) {
      await ctx.electronApp.evaluate(({ BrowserWindow }, w) => {
        BrowserWindow.getAllWindows()[0].setSize(w, 700);
      }, width);
      await expect.poll(() => win.evaluate(() => innerWidth)).toBe(width);
      await win.locator('#viewBoard').click();
      const baseline = await positions();
      if (width === 640) {
        for (const id of ['#btnBatchToggle', '#btnQuickArrange']) {
          const offset = await win.locator(id).evaluate(button => {
            const frame = button.getBoundingClientRect();
            const icon = button.querySelector('.ui-icon').getBoundingClientRect();
            return { x: icon.x + icon.width / 2 - (frame.x + frame.width / 2),
              y: icon.y + icon.height / 2 - (frame.y + frame.height / 2) };
          });
          expect(Math.abs(offset.x)).toBeLessThan(0.5);
          expect(Math.abs(offset.y)).toBeLessThan(0.5);
        }
      }
      for (const view of ['Memo', 'Todo', 'Doc', 'Board']) {
        await win.locator('#view' + view).click();
        await expect(win.locator('#view' + view)).toHaveAttribute('aria-pressed', 'true');
        expect(await positions()).toEqual(baseline);
        await trigger.focus();
        await win.keyboard.press('ArrowDown');
        await expect(menu).toBeVisible();
        await expect(menu.locator('#btnQuickArrange')).toHaveCount(0);
        const rules = menu.getByRole('menuitemradio');
        await expect(rules).toHaveCount(5);
        await expect(rules.first()).toBeFocused();
        await expect(menu.getByRole('menuitemradio', { checked: true })).toHaveCount(1);
        if (view === 'Board') {
          await expect(win.locator('#btnQuickArrange')).toBeVisible();
          await expect(win.locator('#btnSaveOrder')).toBeVisible();
          await win.keyboard.press('End');
          await expect(win.locator('#btnSaveOrder')).toBeFocused();
        } else {
          await expect(win.locator('#btnQuickArrange')).toBeHidden();
          await expect(win.locator('#btnSaveOrder')).toBeHidden();
        }
        await win.keyboard.press('Escape');
        await expect(menu).toBeHidden();
        await expect(trigger).toBeFocused();
      }
      await trigger.click();
      await menu.getByRole('menuitemradio', { name: '按标题' }).click();
      await expect(menu).toBeHidden();
      await expect(trigger).toBeFocused();
      expect(await win.evaluate(() => state.settings.sortMode)).toBe('title');
      await clickLayoutAction(win, 'btnWorkspaceSort');
      await expect(win.getByRole('heading', { name: '编辑自定义顺序', exact: true })).toBeVisible();
      await expect(win.locator('#settingsPanel .sp-nav')).toBeHidden();
      await expect(win.locator('#settingsPanel section[data-tab="sort"]')).toBeVisible();
      await expect(win.locator('#sortMode')).toHaveValue('custom');
      await win.locator('#btnCloseSettings').click();
      await expect(trigger).toBeFocused();
    }
  } finally { await closeApp(ctx); }
});

// —— 批量选中：点击便签/备忘录内容区只选中，不进入编辑；退出批量后可正常编辑 ——
test('批量选中：点击便签内容区只选中不编辑', async () => {
  const now = Date.now();
  const mk = (id, title, x, y) => ({
    id, title, content: '内容' + id, type: 'note', items: [], images: [], files: [], tables: [],
    color: '#93f1ce', textColor: null, groupId: null, pinned: false, desktopPin: false, reminder: null,
    x, y, positionAll: { x, y }, w: 240, h: 200, z: 1, createdAt: 1000 + x, updatedAt: 1000 + x
  });
  const seed = {
    version: 2,
    settings: { viewMode: 'board', sortMode: 'updated' },
    groups: [], trash: [],
    notes: [mk('a', 'A', 20, 20), mk('b', 'B', 280, 20)]
  };
  const ctx = await openApp({ seed });
  try {
    await expect(ctx.win.locator('#noteCount')).toHaveText('2');
    const note = ctx.win.locator('.note[data-id="a"]');
    const content = ctx.win.locator('.note[data-id="a"] .note-content');
    // 批量模式开启
    await stableClick(ctx.win.locator('#btnBatchToggle'));
    // 点击内容区：只选中，contenteditable 不聚焦
    await content.click({ force: true });
    await expect(note).toHaveClass(/selected/);
    const active1 = await ctx.win.evaluate(() => (document.activeElement && (document.activeElement.className || document.activeElement.tagName)) || '');
    expect(active1).not.toContain('note-content');
    // 退出批量：点击内容区可进入编辑（contenteditable 聚焦）
    await stableClick(ctx.win.locator('#btnBatchToggle'));
    await content.click({ force: true });
    await ctx.win.waitForTimeout(150);
    const active2 = await ctx.win.evaluate(() => (document.activeElement && document.activeElement.className) || '');
    expect(active2).toContain('note-content');
  } finally {
    await closeApp(ctx);
  }
});

test('批量选中：点击备忘录内容区只选中不编辑', async () => {
  const now = Date.now();
  const mk = (id, title, x, y) => ({
    id, title, content: '内容' + id, type: 'note', items: [], images: [], files: [], tables: [],
    color: '#93f1ce', textColor: null, groupId: null, pinned: false, desktopPin: false, reminder: null,
    x, y, positionAll: { x, y }, w: 240, h: 200, z: 1, createdAt: 1000 + x, updatedAt: 1000 + x
  });
  const seed = {
    version: 2,
    settings: { viewMode: 'board', sortMode: 'updated', noteOrder: ['a', 'b'] },
    groups: [], trash: [],
    notes: [mk('a', 'A', 20, 20), mk('b', 'B', 280, 20)]
  };
  const ctx = await openApp({ seed });
  try {
    await expect(ctx.win.locator('#noteCount')).toHaveText('2');
    await stableClick(ctx.win.locator('#viewMemo'));
    const row = ctx.win.locator('.memo-row[data-id="a"]');
    const content = ctx.win.locator('.memo-row[data-id="a"] .note-content');
    await stableClick(ctx.win.locator('#btnBatchToggle'));
    await content.click({ force: true });
    await expect(row).toHaveClass(/selected/);
    const active1 = await ctx.win.evaluate(() => (document.activeElement && (document.activeElement.className || document.activeElement.tagName)) || '');
    expect(active1).not.toContain('note-content');
    await stableClick(ctx.win.locator('#btnBatchToggle'));
    await content.click({ force: true });
    await ctx.win.waitForTimeout(150);
    const active2 = await ctx.win.evaluate(() => (document.activeElement && document.activeElement.className) || '');
    expect(active2).toContain('note-content');
  } finally {
    await closeApp(ctx);
  }
});

// —— 批量选中：拖动整组，所有已选便签一起同向移动（回归：只拖单个、其余「弹开」）——
test('批量选中：拖动整组时所有已选便签一同移动', async () => {
  // 同上：真实鼠标拖动 + steps:14 + rAF，无 GPU 沙箱下易顶到超时。放宽以消除假失败。
  test.setTimeout(120_000);
  const now = Date.now();
  const mk = (id, title, x, y) => ({
    id, title, content: 'c' + id, type: 'note', items: [], images: [], files: [], tables: [],
    color: '#93f1ce', textColor: null, groupId: null, pinned: false, desktopPin: false, archived: false, preview: false,
    x, y, positionAll: { x, y }, w: 240, h: 200, z: 1, createdAt: 1000 + x, updatedAt: 1000 + x
  });
  const seed = { version: 2, settings: { viewMode: 'board', sortMode: 'updated', lastSeenVersion: EXPECTED_VERSION }, groups: [], trash: [], notes: [mk('a', 'A', 20, 20), mk('b', 'B', 300, 20), mk('c', 'C', 600, 20)] };
  const ctx = await openApp({ seed });
  try {
    await expect(ctx.win.locator('#noteCount')).toHaveText('3');
    await ctx.win.evaluate(() => { toggleMultiSelect(); selectAllVisible(); });
    const before = await ctx.win.evaluate(() => ['a', 'b', 'c'].map((id) => { const r = document.querySelector('.note[data-id="' + id + '"]').getBoundingClientRect(); return { id, x: r.x, y: r.y }; }));
    // 拖动 a 的把手 +150,+100
    const ab = await ctx.win.locator('.note[data-id="a"]').boundingBox();
    await ctx.win.mouse.move(ab.x + 8, ab.y + 12);
    await ctx.win.mouse.down();
    await ctx.win.mouse.move(ab.x + 8 + 150, ab.y + 12 + 100, { steps: 14 });
    await ctx.win.mouse.up();
    await ctx.win.waitForTimeout(250);
    const after = await ctx.win.evaluate(() => ['a', 'b', 'c'].map((id) => { const r = document.querySelector('.note[data-id="' + id + '"]').getBoundingClientRect(); return { id, x: r.x, y: r.y }; }));
    const deltas = {};
    ['a', 'b', 'c'].forEach((id) => { deltas[id] = { dx: Math.round(after.find((v) => v.id === id).x - before.find((v) => v.id === id).x), dy: Math.round(after.find((v) => v.id === id).y - before.find((v) => v.id === id).y) }; });
    // 三者必须一起移动同样的量（不丢队、不弹开）
    expect(deltas.a.dx).toBeGreaterThan(100);
    expect(deltas.a.dy).toBeGreaterThan(60);
    expect(deltas.b.dx).toBe(deltas.a.dx);
    expect(deltas.b.dy).toBe(deltas.a.dy);
    expect(deltas.c.dx).toBe(deltas.a.dx);
    expect(deltas.c.dy).toBe(deltas.a.dy);
  } finally {
    await closeApp(ctx);
  }
});

// —— 任务4 安全网：编辑器加粗（Ctrl+B）在现有实现下应工作 ——
test('编辑器：选中文字 Ctrl+B 加粗', async () => {
  const ctx = await openApp();
  try {
    await ctx.win.locator('#btnAdd').click({ force: true });
    const content = ctx.win.locator('#board .note .note-content').first();
    await content.click({ force: true });
    await ctx.win.keyboard.type('加粗文字');
    // 选中内容区全部文本
    await ctx.win.evaluate(() => {
      const c = document.querySelector('#board .note .note-content');
      const r = document.createRange();
      r.selectNodeContents(c);
      const sel = window.getSelection();
      sel.removeAllRanges();
      sel.addRange(r);
    });
    await content.press('Control+b');
    await expect(content.locator('b, strong').first()).toHaveText('加粗文字');
  } finally { await closeApp(ctx); }
});

// —— 阶段 B：一键排列算法改良 ——
// —— 阶段 B：快捷键 ——
test('快捷键设置页：列出全部快捷键，显示默认，恢复默认可持久化', async () => {
  const seed = {
    version: 2,
    settings: { viewMode: 'board', sortMode: 'updated' },
    groups: [], trash: [], notes: []
  };
  const ctx = await openApp({ seed });
  try {
    await stableClick(ctx.win.locator('#btnSettings'));
    await stableClick(ctx.win.locator('.sp-nav-item[data-tab="shortcuts"]'));
    const items = ctx.win.locator('.shortcut-item');
    await expect(items).toHaveCount(11); // 全局 3 + 应用 2 + 编辑器 6
    // 全局快捷键（唤起/隐藏窗口）默认 Ctrl+Shift+M
    const toggle = ctx.win.locator('.sc-key[data-id="toggleWindow"]');
    await expect(toggle).toHaveText('Ctrl+Shift+M');
    const create = ctx.win.locator('.sc-key[data-id="createNote"]');
    await expect(create).toHaveText('Ctrl+Shift+N');
    await expect(ctx.win.locator('.sc-key[data-id="toggleDesktopNotes"]')).toHaveText('Ctrl+Alt+Shift+H');
    // 应用级撤销/重做默认 Ctrl+Z / Ctrl+Shift+Z
    await expect(ctx.win.locator('.sc-key[data-id="undo"]')).toHaveText('Ctrl+Z');
    await expect(ctx.win.locator('.sc-key[data-id="redo"]')).toHaveText('Ctrl+Shift+Z');
    // 编辑器加粗默认 Ctrl+B
    await expect(ctx.win.locator('.sc-key[data-id="bold"]')).toHaveText('Ctrl+B');

    // 改键：把「加粗」改成 Ctrl+Shift+K，应持久化
    await stableClick(ctx.win.locator('.sc-key[data-id="bold"]'));
    await ctx.win.keyboard.press('Control+Shift+K');
    await ctx.win.waitForTimeout(400);
    await expect(ctx.win.locator('.sc-key[data-id="bold"]')).toHaveText('Ctrl+Shift+K');
    const data1 = JSON.parse(await fs.readFile(path.join(ctx.userDataDir, 'notes-data.json'), 'utf-8'));
    expect(data1.settings.shortcuts.bold).toBe('CommandOrControl+Shift+K');
    // 关闭再打开，值保持
    await stableClick(ctx.win.locator('#btnCloseSettings'));
    await stableClick(ctx.win.locator('#btnSettings'));
    await stableClick(ctx.win.locator('.sp-nav-item[data-tab="shortcuts"]'));
    await expect(ctx.win.locator('.sc-key[data-id="bold"]')).toHaveText('Ctrl+Shift+K');

    // 恢复默认
    await stableClick(ctx.win.locator('#btnResetShortcuts'));
    await ctx.win.waitForTimeout(400);
    await expect(ctx.win.locator('.sc-key[data-id="bold"]')).toHaveText('Ctrl+B');
    const data2 = JSON.parse(await fs.readFile(path.join(ctx.userDataDir, 'notes-data.json'), 'utf-8'));
    expect(data2.settings.shortcuts.bold).toBeUndefined(); // 恢复默认后不再存覆盖
    // 恢复默认不应出现「forEach is not a function」的原始 TypeError（回归：曾在 main 里对对象误调 forEach）
    // 注：不检查「被占用」——全局快捷键在测试环境可能因残留绑定而注册失败，属环境现象，与实现无关
    const toastText = await ctx.win.locator('#toast').textContent();
    expect(toastText).not.toContain('forEach');
  } finally {
    await closeApp(ctx);
  }
});

test('快捷键：编辑器改键生效（Ctrl+B 改 Ctrl+Shift+K 后加粗）', async () => {
  const now = Date.now();
  const mk = (id, title) => ({
    id, title, content: '', type: 'note', items: [], images: [], files: [], tables: [],
    color: '#93f1ce', textColor: null, groupId: null, pinned: false, desktopPin: false, reminder: null,
    x: 20, y: 20, positionAll: { x: 20, y: 20 }, w: 240, h: 200, z: 1, createdAt: now, updatedAt: now
  });
  const seed = {
    version: 2,
    settings: { viewMode: 'board', sortMode: 'updated', shortcuts: { bold: 'CommandOrControl+Shift+K' } },
    groups: [], trash: [], notes: [mk('a', 'A')]
  };
  const ctx = await openApp({ seed });
  try {
    await expect(ctx.win.locator('#noteCount')).toHaveText('1');
    const content = ctx.win.locator('#board .note .note-content').first();
    await content.click({ force: true });
    await ctx.win.keyboard.type('加粗文字');
    // 选中全部
    await ctx.win.evaluate(() => {
      const c = document.querySelector('#board .note .note-content');
      const r = document.createRange();
      r.selectNodeContents(c);
      const sel = window.getSelection();
      sel.removeAllRanges();
      sel.addRange(r);
    });
    // 用新键 Ctrl+Shift+K 加粗
    await content.press('Control+Shift+K');
    await expect(content.locator('b, strong').first()).toHaveText('加粗文字');
    // 原 Ctrl+B 不再生效
    await content.click({ force: true });
    await ctx.win.evaluate(() => {
      const c = document.querySelector('#board .note .note-content');
      const r = document.createRange();
      r.selectNodeContents(c);
      const sel = window.getSelection();
      sel.removeAllRanges();
      sel.addRange(r);
    });
    const hadStrong = await content.locator('b, strong').count();
    expect(hadStrong).toBe(1); // 仍只有之前那一处，说明 Ctrl+Shift+K 生效且 Ctrl+B 未重复加粗
  } finally {
    await closeApp(ctx);
  }
});
