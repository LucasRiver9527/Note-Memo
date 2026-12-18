const { test, expect } = require('@playwright/test');
const { path, fs, openApp, closeApp, stableClick, pinBoardNote } = require('./app-fixture.js');

test('窗口置顶按钮：点击激活高亮、再次点击还原', async () => {
  const ctx = await openApp();
  try {
    const pin = ctx.win.locator('#btnPin');
    await expect(pin.locator('use')).toHaveAttribute('href','#ui-window-top');
    await expect(pin).not.toHaveClass(/\bactive\b/);
    await pin.click({ force: true });
    await expect(pin).toHaveClass(/\bactive\b/);
    await expect(pin).toHaveAttribute('aria-pressed','true');
    await pin.click({ force: true });
    await expect(pin).not.toHaveClass(/\bactive\b/);
    await expect(pin).toHaveAttribute('aria-pressed','false');
  } finally { await closeApp(ctx); }
});

test('启用便签玻璃拟态后 body 添加 glass 类', async () => {
  const ctx = await openApp();
  try {
    await ctx.win.locator('#btnSettings').click({ force: true });
    await ctx.win.locator('#appearanceModuleSeg [data-app-module="note"]').click({ force: true });
    const toggle = ctx.win.locator('#glassToggle');
    // 时序加固：切换外观模块有过渡，直接 check/uncheck 会因元素未稳定而超时（间歇性 flake）
    await expect(toggle).toBeVisible();
    await toggle.check({ force: true });
    await expect(ctx.win.locator('body')).toHaveClass(/\bglass\b/);
    await expect(toggle).toBeVisible();
    await toggle.uncheck({ force: true });
    await expect(ctx.win.locator('body')).not.toHaveClass(/\bglass\b/);
  } finally { await closeApp(ctx); }
});

test('P4 缓存：跨视图重渲染后便签内容仍正确（renderRichCached）', async () => {
  const ctx = await openApp();
  try {
    await ctx.win.locator('#btnAdd').click({ force: true });
    const content = ctx.win.locator('#board .note .note-content').first();
    await content.click({ force: true });
    await ctx.win.keyboard.type('一段正文文本');

    // 切到备忘录再切回画布，触发 renderAll 走缓存路径，内容不应丢失或失真
    await ctx.win.locator('#viewMemo').click({ force: true });
    await ctx.win.waitForTimeout(200);
    await ctx.win.locator('#viewBoard').click({ force: true });
    await expect(ctx.win.locator('#board .note .note-content').first()).toContainText('一段正文文本');
  } finally { await closeApp(ctx); }
});

test('全局设置：数据页含「开机自启动」开关（默认可见）', async () => {
  const ctx = await openApp();
  try {
    await ctx.win.locator('#btnSettings').click({ force: true });
    await ctx.win.locator('.sp-nav-item[data-tab="data"]').click({ force: true });
    await expect(ctx.win.locator('#autoStartToggle')).toBeVisible();
    // 该开关为系统级设置，此处只校验 UI 存在，不触发真实写注册表
  } finally { await closeApp(ctx); }
});

// —— 任务3：补齐 e2e 覆盖 ——
test('英文语言：切换到 en 后关键 UI 文案为英文', async () => {
  const ctx = await openApp();
  try {
    await ctx.win.locator('#btnSettings').click({ force: true });
    await ctx.win.locator('.sp-nav-item[data-tab="data"]').click({ force: true });
    await ctx.win.locator('#languageSelect').selectOption('en');
    await ctx.win.locator('#btnCloseSettings').click({ force: true });

    await expect(ctx.win.locator('#btnAdd')).toHaveText(/New/);       // new_note: ＋ New
    await expect(ctx.win.locator('#searchInput')).toHaveAttribute('placeholder', /Search notes/);
  } finally { await closeApp(ctx); }
});

test('待办计数明确区分未完成和全部任务，勾选及语言切换后同步更新', async () => {
  const now = Date.now();
  const seed = { version: 2, settings: { viewMode: 'todo' }, groups: [], trash: [], notes: [{
    id: 'count-note', title: '计数', type: 'todo', content: '', groupId: null,
    items: [{ id: 'open', text: '未完成', done: false }, { id: 'done1', text: '已完成一', done: true }, { id: 'done2', text: '已完成二', done: true }],
    x: 20, y: 20, positionAll: { x: 20, y: 20 }, w: 240, h: 200, createdAt: now, updatedAt: now
  }] };
  const ctx = await openApp({ seed });
  try {
    const win = ctx.win;
    const badge = win.locator('#todoList .todo-panel-head .count');
    const items = win.locator('#todoList .todo-line[data-item]');
    await expect(badge).toHaveText('未完成 1');
    await expect(items).toHaveCount(3);
    await expect(badge).toHaveAttribute('title','全部任务（3）');
    await win.locator('#todoList .todo-line[data-item="open"] input[type="checkbox"]').check({ force: true });
    await expect(badge).toHaveText('未完成 0');
    await win.locator('#todoList .todo-line[data-item="done1"] input[type="checkbox"]').uncheck({ force: true });
    await expect(badge).toHaveText('未完成 1');
    await win.locator('#todoList .todo-line[data-item="done2"] input[type="checkbox"]').uncheck({ force: true });
    await expect(badge).toHaveText('未完成 2');
    await expect(items).toHaveCount(3);
    await expect(badge).toHaveAttribute('title','全部任务（3）');

    await stableClick(win.locator('#btnSettings'));
    await stableClick(win.locator('.sp-nav-item[data-tab="data"]'));
    await win.locator('#languageSelect').selectOption('en');
    await expect(badge).toHaveText('Open 2');
    await expect(badge).toHaveAttribute('title','All tasks (3)');
  } finally { await closeApp(ctx); }
});

test('语言与 Markdown 开关立即刷新已有画布卡片和内容', async () => {
  const now = Date.now();
  const seed = { version: 2, settings: { viewMode: 'board' }, groups: [], trash: [], notes: [{
    id: 'localized', title: '已有便签', content: '**重点**', type: 'note', items: [], images: [],
    color: '#93f1ce', groupId: null, x: 30, y: 30, positionAll: { x: 30, y: 30 },
    w: 240, h: 200, createdAt: now, updatedAt: now
  }] };
  const ctx = await openApp({ seed });
  try {
    const win = ctx.win;
    const card = win.locator('#board .note[data-id="localized"]');
    await expect(card.locator('.t-desktop')).toHaveAttribute('title', '钉在桌面');
    await expect(card.locator('.note-content b')).toHaveText('重点');

    await stableClick(win.locator('#btnSettings'));
    await stableClick(win.locator('.sp-nav-item[data-tab="data"]'));
    await win.locator('#languageSelect').selectOption('en');
    await expect(card.locator('.t-desktop')).toHaveAttribute('title', 'Pin to desktop');
    await stableClick(win.locator('.sp-nav-item[data-tab="appearance"]'));
    await stableClick(win.locator('#appearanceModuleSeg [data-app-module="note"]'));
    await win.locator('#markdownToggle').uncheck({ force: true });
    await expect(card.locator('.note-content b')).toHaveCount(0);
    await expect(card.locator('.note-content')).toContainText('**重点**');
    await win.locator('#markdownToggle').check({ force: true });
    await expect(card.locator('.note-content b')).toHaveText('重点');
    await stableClick(win.locator('#btnCloseSettings'));

    await stableClick(win.locator('#viewMemo'));
    await expect(win.locator('#memoList .note-content b')).toHaveText('重点');
    await stableClick(win.locator('#viewDoc'));
    await stableClick(win.locator('#docList .doc-pick-item[data-id="localized"]'));
    await expect(win.locator('#docContent b')).toHaveText('重点');
    await expect(win.locator('#btnDocDesktop')).toHaveAttribute('title', 'Pin to desktop');
  } finally { await closeApp(ctx); }
});

test('钉窗深度编辑：改标题同步持久化到数据', async () => {
  const ctx = await openApp();
  try {
    await ctx.win.locator('#btnAdd').click({ force: true });
    await ctx.win.locator('#board .note .note-title').first().fill('钉窗原始标题');

    const noteWinPromise = ctx.electronApp.waitForEvent('window');
    await pinBoardNote(ctx.win);
    const noteWin = await noteWinPromise;
    await noteWin.waitForLoadState('domcontentloaded');
    await expect(noteWin.locator('#dnTitle')).toHaveValue('钉窗原始标题');

    // 在钉窗改标题 → noteUpdate → 主进程数据 + 防抖落盘
    await noteWin.locator('#dnTitle').fill('钉窗新标题');
    await ctx.win.waitForTimeout(700);

    // 校验数据层：持久化的 notes-data.json 中该便签标题已更新
    const data = JSON.parse(await fs.readFile(path.join(ctx.userDataDir, 'notes-data.json'), 'utf-8'));
    const note = (data.notes || []).find((n) => n.id && n.title === '钉窗新标题');
    expect(note).toBeTruthy();
  } finally { await closeApp(ctx); }
});

test('多便签：预置 80 张便签可完整渲染并可编辑', async () => {
  const notes = [];
  const now = Date.now();
  for (let i = 1; i <= 80; i++) {
    notes.push({
      id: 'perf-n' + i, title: '性能便签' + i, content: '第' + i + '张内容', type: 'note',
      color: i % 2 ? '#93f1ce' : '#a0d8ff', textColor: null,
      x: 40 + (i % 5) * 12, y: 40 + Math.floor(i / 5) * 16, w: 220, h: 130, z: i,
      updatedAt: now, createdAt: now
    });
  }
  const seed = { version: 1, settings: { viewMode: 'board' }, groups: [], trash: [], notes };
  const ctx = await openApp({ seed });
  try {
    await expect(ctx.win.locator('#noteCount')).toHaveText('80');
    // 至少首张便签可见且可编辑（验证批量渲染后事件仍正常）
    const firstCard = ctx.win.locator('#board .note').first();
    await expect(firstCard).toBeVisible();
    await firstCard.locator('.note-title').fill('修改后的标题');
    await expect(firstCard.locator('.note-title')).toHaveValue('修改后的标题');
  } finally { await closeApp(ctx); }
});

// —— 任务6：外观可读性兜底 ——
test('外观可读性：亮底色自动启用 bright-bg，关闭开关后取消', async () => {
  const seed = {
    version: 1,
    settings: { canvasColor: '#ffffff', backgroundReadability: true },
    groups: [], notes: [], trash: []
  };
  const ctx = await openApp({ seed });
  try {
    // 白色亮底 + 开启可读性 → 自动压暗/提对比
    await expect(ctx.win.locator('body')).toHaveClass(/\bbright-bg\b/);
    // 关闭开关后取消
    await ctx.win.locator('#btnSettings').click({ force: true });
    // 时序加固：设置面板有打开过渡，等开关可见再操作（否则 uncheck 会因元素未稳定而超时）
    const toggle = ctx.win.locator('#bgReadabilityToggle');
    await expect(toggle).toBeVisible();
    await toggle.uncheck({ force: true });
    await expect(ctx.win.locator('body')).not.toHaveClass(/\bbright-bg\b/);
  } finally { await closeApp(ctx); }
});

test('外观可读性：设背景图自动 bright-bg，清除后取消', async () => {
  const seed = {
    version: 1,
    settings: { backgroundImage: 'note-bg://local/x.png', backgroundReadability: true },
    groups: [], notes: [], trash: []
  };
  const ctx = await openApp({ seed });
  try {
    // 有背景图 → 自动压暗/提对比
    await expect(ctx.win.locator('body')).toHaveClass(/\bbright-bg\b/);
    // 清除背景图 → 取消
    await ctx.win.locator('#btnSettings').click({ force: true });
    await ctx.win.locator('#btnClearImage').click({ force: true });
    await expect(ctx.win.locator('body')).not.toHaveClass(/\bbright-bg\b/);
  } finally { await closeApp(ctx); }
});

// —— P5 增量渲染：画布内只更新变化卡片，其余保留 ——
test('P5 增量渲染：画布内切换置顶后其余便签内容保留', async () => {
  const ctx = await openApp({ seed: { version: 2, settings: { noteToolbarCompact: false } } });
  try {
    // 建两张便签并各输入内容
    for (let i = 1; i <= 2; i++) {
      await ctx.win.locator('#btnAdd').click({ force: true });
      await ctx.win.locator('#board .note .note-title').last().fill('便签' + i);
      const c = ctx.win.locator('#board .note .note-content').last();
      await c.click({ force: true });
      await ctx.win.keyboard.type('内容' + i);
    }
    await expect(ctx.win.locator('#noteCount')).toHaveText('2');

    // 先刷新刚编辑过的两张卡片，再独立检验置顶引起的更新。
    await ctx.win.evaluate(() => renderAll());
    const unchangedCard = await ctx.win.locator('#board .note').nth(1).elementHandle();
    // 触发画布重排：给第一张切置顶
    await ctx.win.locator('#board .note .t-pin').first().click({ force: true });

    await expect(ctx.win.locator('#board .note').first()).toHaveClass(/\bpinned\b/);
    expect(await unchangedCard.evaluate((card) => card.isConnected)).toBe(true);
    // 两张便签内容都保留（未变化卡片被复用、未丢失）
    await expect(ctx.win.locator('#board .note .note-content').nth(0)).toContainText('内容1');
    await expect(ctx.win.locator('#board .note .note-content').nth(1)).toContainText('内容2');
    await expect(ctx.win.locator('#noteCount')).toHaveText('2');
  } finally { await closeApp(ctx); }
});
