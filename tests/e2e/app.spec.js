const { test, expect } = require('@playwright/test');
const { path, EXPECTED_VERSION, openApp, closeApp, stableClick, searchViewSeed } = require('./app-fixture.js');

test('应用可启动，preload 注入与版本号来自 package.json', async () => {
  const ctx = await openApp();
  try {
    // 主界面外壳渲染成功
    await expect(ctx.win.locator('#btnAdd')).toBeVisible();

    // contextBridge / logic.js 单一来源均已挂到渲染进程
    const env = await ctx.win.evaluate(() => ({
      hasApi: !!window.api,
      appVersion: window.api && window.api.appVersion,
      isDarkColorType: typeof window.isDarkColor,
      autoTextColorType: typeof window.autoTextColor
    }));
    expect(env.hasApi).toBe(true);
    // 版本号来源统一（#2 修复：不再硬编码）
    expect(env.appVersion).toBe(EXPECTED_VERSION);
    // note.js 也并入了逻辑单一来源
    expect(env.isDarkColorType).toBe('function');
    expect(env.autoTextColorType).toBe('function');
  } finally {
    await closeApp(ctx);
  }
});

test('点击「新建」创建便签并在画布上显示、数量更新', async () => {
  const ctx = await openApp();
  try {
    await ctx.win.locator('#btnAdd').click({ force: true });

    const title = ctx.win.locator('#board .note .note-title').first();
    await expect(title).toBeVisible();
    await title.fill('我的第一条便签');
    await expect(title).toHaveValue('我的第一条便签');

    // 便签数量同步更新
    await expect(ctx.win.locator('#noteCount')).toHaveText('1');
  } finally {
    await closeApp(ctx);
  }
});

test('便签内容可输入并保存（contenteditable）', async () => {
  const ctx = await openApp();
  try {
    await ctx.win.locator('#btnAdd').click({ force: true });
    const content = ctx.win.locator('#board .note .note-content').first();
    await expect(content).toBeVisible();
    await content.click({ force: true });
    await ctx.win.keyboard.type('这里是一段正文内容');
    await expect(content).toContainText('这里是一段正文内容');
  } finally {
    await closeApp(ctx);
  }
});

test('冷启动默认无便签显示空态提示', async () => {
  const ctx = await openApp();
  try {
    await expect(ctx.win.locator('#emptyHint')).toBeVisible();
    await expect(ctx.win.locator('#board .note')).toHaveCount(0);
  } finally {
    await closeApp(ctx);
  }
});

test('空画布可直接创建，未有便签时不展示无效的整理操作', async () => {
  const ctx = await openApp();
  try {
    await expect(ctx.win.locator('#btnEmptyCreate')).toBeVisible();
    await expect(ctx.win.locator('#btnQuickArrange')).toBeHidden();
    await expect(ctx.win.locator('#btnSaveOrder')).toBeHidden();
    await expect(ctx.win.locator('#btnBatchToggle')).toBeHidden();
    await stableClick(ctx.win.locator('#btnEmptyCreate'));
    await expect(ctx.win.locator('#board .note')).toHaveCount(1);
    await expect(ctx.win.locator('#btnEmptyCreate')).toBeHidden();
  } finally { await closeApp(ctx); }
});

test('最小窗口宽度下搜索与新建互不遮挡，次要操作可从菜单使用', async () => {
  const ctx = await openApp();
  try {
    await stableClick(ctx.win.locator('#btnEmptyCreate'));
    await ctx.electronApp.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(640, 600));
    await expect(ctx.win.locator('#btnToolbarMore')).toBeVisible();
    const bounds = await ctx.win.evaluate(() => {
      const search = document.querySelector('#searchInput').getBoundingClientRect();
      const add = document.querySelector('#btnAdd').getBoundingClientRect();
      return { search: { bottom: search.bottom, width: search.width }, add: { top: add.top } };
    });
    expect(bounds.search.bottom).toBeLessThanOrEqual(bounds.add.top);
    expect(bounds.search.width).toBeGreaterThan(200);
    await ctx.win.locator('#searchInput').fill('可用搜索');
    await ctx.win.locator('#searchInput').fill('');
    await expect(ctx.win.locator('#btnQuickArrange')).toBeInViewport();
    await ctx.win.getByRole('button', { name: '一键整理', exact: true }).click();
    await expect(ctx.win.locator('#toolbarMoreMenu')).toBeHidden();
    await stableClick(ctx.win.locator('#btnToolbarMore'));
    await expect(ctx.win.locator('#btnSaveOrder')).toBeVisible();
    await ctx.win.keyboard.press('Escape');
    await stableClick(ctx.win.locator('#btnBatchToggle'));
    await expect(ctx.win.locator('#toolbarMoreMenu')).toBeHidden();
    await expect(ctx.win.locator('body')).toHaveClass(/multi-select/);
    await ctx.electronApp.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1300, 800));
    await expect(ctx.win.locator('#btnToolbarMore')).toBeVisible();
    await expect(ctx.win.locator('#toolbarMoreMenu')).toBeHidden();
  } finally { await closeApp(ctx); }
});

test('待办搜索按任务文字或便签上下文筛选，分组折叠和归档沿用同一可见规则', async () => {
  const ctx = await openApp({ seed: searchViewSeed() });
  try {
    await stableClick(ctx.win.locator('#viewTodo'));
    const rows = ctx.win.locator('#todoList .todo-section.items .todo-line');
    const search = ctx.win.locator('#searchInput');
    await expect(rows).toHaveCount(3);
    await search.fill('牛奶');
    await expect(rows).toHaveCount(1);
    await expect(rows.first()).toContainText('买牛奶');
    await search.fill('生活清单');
    await expect(rows).toHaveCount(2);
    await search.fill('家庭');
    await expect(rows).toHaveCount(2);
    await search.fill('完全不匹配');
    await expect(ctx.win.locator('#emptyHint')).toBeVisible();
    await expect(ctx.win.locator('#todoList')).toBeHidden();
    await stableClick(ctx.win.locator('#btnClearFilters'));
    await expect(rows).toHaveCount(3);
    await expect(search).toHaveValue('');

    await stableClick(ctx.win.locator('#groupChips .chip', { hasText: '家庭' }));
    await expect(rows).toHaveCount(2);
    await ctx.win.evaluate(() => toggleGroupCollapse('family'));
    await expect(ctx.win.locator('#emptyHint')).toBeVisible();
    await stableClick(ctx.win.locator('#btnClearFilters'));
    await expect(rows).toHaveCount(3);
    expect(await ctx.win.evaluate(() => isGroupCollapsed('family'))).toBe(false);
    await stableClick(ctx.win.locator('#btnArchiveFilter'));
    await expect(rows).toHaveCount(1);
    await expect(rows.first()).toContainText('归档材料');
    await stableClick(ctx.win.locator('#btnArchiveFilter'));
    await search.fill('生活清单');
    await ctx.win.locator('#todoQuickInput').fill('临时新增任务');
    await stableClick(ctx.win.locator('#btnQuickAdd'));
    await expect(search).toHaveValue('');
    await expect(rows).toHaveCount(4);
  } finally { await closeApp(ctx); }
});

test('画布、备忘录和文档搜索无结果时有清除入口，真实空数据仍显示新建', async () => {
  const ctx = await openApp({ seed: searchViewSeed() });
  try {
    const search = ctx.win.locator('#searchInput');
    for (const view of ['Board', 'Memo', 'Doc']) {
      await stableClick(ctx.win.locator(`#view${view}`));
      if (view === 'Doc') await stableClick(ctx.win.locator('.doc-pick-item').first());
      await search.fill('绝无匹配');
      await expect(ctx.win.locator('#emptyHint')).toBeVisible();
      await expect(ctx.win.locator('#emptyHint')).toContainText('没有符合条件的内容');
      await expect(ctx.win.locator('#btnEmptyCreate')).toBeHidden();
      if (view === 'Doc') await expect(ctx.win.locator('#docList')).toBeHidden();
      await stableClick(ctx.win.locator('#btnClearFilters'));
      await expect(search).toHaveValue('');
      await expect(ctx.win.locator('#emptyHint')).toBeHidden();
      if (view === 'Board') await expect(ctx.win.locator('#board .note')).toHaveCount(2);
      if (view === 'Memo') await expect(ctx.win.locator('#memoList .memo-row')).toHaveCount(2);
      if (view === 'Doc') await expect(ctx.win.locator('.doc-pick-item')).toHaveCount(2);
    }
    await stableClick(ctx.win.locator('#viewBoard'));
    await search.fill('绝无匹配');
    await stableClick(ctx.win.locator('#btnAdd'));
    await expect(search).toHaveValue('');
    await expect(ctx.win.locator('#board .note')).toHaveCount(3);
  } finally { await closeApp(ctx); }
});

test('工作区双行布局：标题栏可拖动，常用操作与视图同排，宽窗搜索限宽', async () => {
  const ctx = await openApp({ seed: searchViewSeed() });
  try {
    const sizes = [640, 721, 800, 821, 1024, 1080, 1200, 1320, 1600];
    const inputWidths = {};
    for (const width of sizes) {
      await ctx.electronApp.evaluate(({ BrowserWindow }, w) => BrowserWindow.getAllWindows()[0].setSize(w, 700), width);
      await ctx.win.waitForTimeout(120);
      const bounds = await ctx.win.evaluate(() => {
        const search = document.querySelector('.search-box').getBoundingClientRect();
        const input = document.querySelector('#searchInput').getBoundingClientRect();
        const add = document.querySelector('#btnAdd').getBoundingClientRect();
        const title = document.querySelector('#titlebar');
        const controls = document.querySelector('.workspace-actions').getBoundingClientRect();
        const heading = document.querySelector('.workspace-heading').getBoundingClientRect();
        const center = document.querySelector('.tb-center');
        const rightControls = document.querySelector('#btnPin').getBoundingClientRect();
        const recent = document.querySelector('#btnRecentNotes').getBoundingClientRect();
        return {
          width: innerWidth, searchBottom: search.bottom, inputWidth: input.width, searchWidth: search.width,
          draggable: getComputedStyle(title).webkitAppRegion,
          searchRegion: getComputedStyle(center).webkitAppRegion,
          dragGap: rightControls.left - Math.max(recent.right, search.right),
          toolbarY: controls.top + controls.height / 2,
          headingY: heading.top + heading.height / 2,
          addRight: add.right, actionsLeft: controls.left,
          contentTop: document.querySelector('#canvas').getBoundingClientRect().top
        };
      });
      expect(Math.abs(bounds.width - width)).toBeLessThanOrEqual(2);
      inputWidths[width] = bounds.inputWidth;
      expect(bounds.draggable).toBe('drag');
      expect(bounds.searchRegion).toBe('no-drag');
      expect(bounds.dragGap, 'drag space ' + width).toBeGreaterThanOrEqual(10);
      expect(bounds.inputWidth).toBeGreaterThan(110);
      expect(bounds.searchWidth).toBeLessThan(600);
      expect(bounds.searchBottom).toBeLessThan(50);
      expect(bounds.addRight).toBeLessThan(bounds.actionsLeft);
      expect(Math.abs(bounds.toolbarY - bounds.headingY)).toBeLessThan(2);
      expect(bounds.contentTop).toBeGreaterThanOrEqual(96);
      expect(bounds.contentTop).toBeLessThanOrEqual(108);
    }
    expect(inputWidths[1600]).toBeGreaterThan(inputWidths[1320]);
    for (const width of [640, 1080, 1600]) {
      await ctx.electronApp.evaluate(({ BrowserWindow }, w) => BrowserWindow.getAllWindows()[0].setSize(w, 700), width);
      await expect.poll(() => ctx.win.evaluate(() => innerWidth)).toBe(width);
      for (const id of ['viewMemo', 'viewTodo', 'viewDoc']) {
        await ctx.win.locator('#' + id).click();
        const layout = await ctx.win.locator('.workspace-toolbar').evaluate(toolbar => {
          const rect = selector => toolbar.querySelector(selector).getBoundingClientRect();
          const [views, batch, sort, undo, redo] = ['.view-toggle', '#btnBatchToggle', '#btnToolbarMore', '#btnUndo', '#btnRedo'].map(rect);
          const maxGap = Math.max(batch.left - views.right, sort.left - batch.right, undo.left - sort.right, redo.left - undo.right);
          return {
            compact: maxGap <= 10,
            quickArrangeHidden: getComputedStyle(toolbar.querySelector('#btnQuickArrange')).visibility === 'hidden',
            rightAligned: Math.abs(rect('.workspace-actions').right - (toolbar.getBoundingClientRect().right - parseFloat(getComputedStyle(toolbar).paddingRight))) <= 1,
            searchAboveActions: document.querySelector('.search-box').getBoundingClientRect().bottom < views.top,
            viewLabels: rect('#viewMemo span').width > 0,
            sortLabelVisible: rect('.standalone-layout-label').width > 0
          };
        });
        expect(layout).toEqual({ compact: true, quickArrangeHidden: true, rightAligned: true,
          searchAboveActions: true, viewLabels: width === 1600, sortLabelVisible: true });
      }
    }
  } finally { await closeApp(ctx); }
});

// —— 以下回归用例保护「共享渲染函数」重构（B）——
// 直接调用页面全局的渲染函数，断言 Markdown / 颜色 / 表格生成的 HTML 正确。

test('渲染：formatInlineText 生成加粗/高亮/颜色/链接', async () => {
  const ctx = await openApp();
  try {
    const out = await ctx.win.evaluate(() => formatInlineText('普通 **加粗** ==高亮== 和 [[c:#ff0000]]红[[/c]]'));
    expect(out).toContain('<b>加粗</b>');
    expect(out).toContain('<span style="background-color:var(--hl-color)">高亮</span>');
    expect(out).toContain('<span style="color:#ff0000">红</span>');
    const link = await ctx.win.evaluate(() => formatInlineText('go www.example.com'));
    expect(link).toContain('http://www.example.com');
  } finally { await closeApp(ctx); }
});

test('渲染：renderRichContent 组装表格/图片/文件引用', async () => {
  const ctx = await openApp();
  try {
    const html = await ctx.win.evaluate(() => {
      const note = {
        content: '前文[[table:t1]]后文',
        tables: [{ id: 't1', rows: 2, cols: 2, cells: [['A', 'B'], ['C', 'D']] }],
        images: [{ id: 'i1', src: 'note-img://local/a.png', w: 120 }],
        files: [{ id: 'f1', path: 'C:\\\\notes\\\\a.txt', isDir: false }]
      };
      return renderRichContent(note.content, note);
    });
    expect(html).toContain('前文');
    expect(html).toContain('note-table');
    expect(html).toContain('<td');
    expect(html).toContain('后文');
  } finally { await closeApp(ctx); }
});
