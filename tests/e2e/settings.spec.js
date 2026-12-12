const { test, expect } = require('@playwright/test');
const { path, fs, os, EXPECTED_VERSION, openApp, closeApp, stableClick, searchViewSeed, quitKeepData } = require('./app-fixture.js');

// ---------- UX-15：纯图标控件的可访问名称与状态 ----------

// 种一张便签并展开便签工具栏（非精简），以便同一用例覆盖主/次按钮
function ux15Seed(extraSettings) {
  const now = Date.now();
  return {
    version: 2,
    settings: Object.assign(
      { viewMode: 'board', sortMode: 'updated', noteToolbarCompact: false, lastSeenVersion: EXPECTED_VERSION },
      extraSettings || {}
    ),
    groups: [], trash: [],
    notes: [{
      id: 'a', title: '卡片', content: '', type: 'note', items: [], images: [], files: [], tables: [],
      color: '#93f1ce', textColor: null, groupId: null, pinned: false, preview: false, desktopPin: false, reminder: null,
      x: 30, y: 30, positionAll: { x: 30, y: 30 }, w: 240, h: 200, z: 1, createdAt: now, updatedAt: now
    }]
  };
}

// ---------- 数据安全：损坏 / 回退 / 写失败三态 ----------

test('合法 JSON 但便签结构错误：只读且不覆盖原文件', async () => {
  const raw = JSON.stringify({ settings: { viewMode: 'board' }, groups: [], trash: [], notes: [null] });
  const ctx = await openApp({ seedRaw: raw });
  try {
    await expect(ctx.win.locator('#dataAlert')).toBeVisible();
    await expect(ctx.win.locator('#board .note')).toHaveCount(0);
    expect(await fs.readFile(path.join(ctx.userDataDir, 'notes-data.json'), 'utf8')).toBe(raw);
    const files = await fs.readdir(ctx.userDataDir);
    expect(files.some((name) => name.includes('.corrupt-'))).toBe(true);
  } finally {
    await closeApp(ctx);
  }
});

test('合法 JSON 但便签结构错误：从有效 .bak 恢复并允许保存', async () => {
  const good = { settings: { viewMode: 'board' }, groups: [], trash: [], notes: [{ id: 'n1', title: '备份便签', x: 40, y: 40, w: 220, h: 180 }] };
  const ctx = await openApp({ seedRaw: JSON.stringify({ notes: [null] }), seedBak: JSON.stringify(good) });
  try {
    await expect(ctx.win.locator('#dataAlert')).toBeHidden();
    await expect(ctx.win.locator('#board .note')).toHaveCount(1);
    await expect.poll(async () => {
      const data = JSON.parse(await fs.readFile(path.join(ctx.userDataDir, 'notes-data.json'), 'utf8'));
      return data.notes[0] && data.notes[0].id;
    }).toBe('n1');
  } finally {
    await closeApp(ctx);
  }
});

test('数据损坏且无备份：进入只读，弹出损坏警告条，写入被拦截', async () => {
  // 故意写入非法 JSON（seed 走 JSON.stringify 永远是合法的，故用 seedRaw）
  const ctx = await openApp({ seedRaw: '{ this is not valid json' });
  try {
    // 常驻警告条可见（走 enterDataReadonly → #dataAlert）
    await expect(ctx.win.locator('#dataAlert')).toBeVisible();
    // 只读标记落在 body 上
    const readonly = await ctx.win.evaluate(() => document.body.classList.contains('data-readonly'));
    expect(readonly).toBe(true);
    // 加载后不应凭空出现便签（数据不可读 → 按空处理，绝不回写空数组覆盖）
    await expect(ctx.win.locator('#board .note')).toHaveCount(0);
    // 尝试触发保存：save() 在只读态直接早退，主进程侧也不应产生合法数据文件
    await ctx.win.evaluate(() => { try { saveNow(); } catch (_) {} });
    await ctx.win.waitForTimeout(400);
    const raw = await fs.readFile(path.join(ctx.userDataDir, 'notes-data.json'), 'utf8');
    // 原坏文件必须未被覆盖成合法 JSON（未被静默修复/清空）
    expect(raw).toBe('{ this is not valid json');
  } finally {
    await closeApp(ctx);
  }
});

test('数据损坏但有 .bak 备份：自动回退，提示已恢复，可正常读写', async () => {
  const good = { settings: { viewMode: 'board' }, groups: [], trash: [], notes: [
    { id: 'n1', text: '从备份恢复的便签', x: 40, y: 40, w: 220, h: 180 }
  ] };
  const ctx = await openApp({
    seedRaw: '{ corrupted beyond repair',
    seedBak: JSON.stringify(good)
  });
  try {
    // 不应进入只读（有备份可回退 → status 为 recovered）
    await expect(ctx.win.locator('#dataAlert')).toBeHidden();
    const readonly = await ctx.win.evaluate(() => document.body.classList.contains('data-readonly'));
    expect(readonly).toBe(false);
    // 备份内容被恢复出来（这是「回退成功」最本质的观察点）
    await expect(ctx.win.locator('#board .note')).toHaveCount(1);
    // 恢复后磁盘上主文件已是合法 JSON（说明回退结果已写回）
    const raw = await fs.readFile(path.join(ctx.userDataDir, 'notes-data.json'), 'utf8');
    const parsed = JSON.parse(raw);
    expect(parsed.notes.length).toBe(1);
    // 注：dataHealth().status 此刻可能已从 recovered 被后续保存重置为 ok，故不断言该瞬时值，
    // 改以「留证文件存在」证明本次确实发生了损坏-回退（corrupt 留证在 safeRead 时落盘）
    const files = await fs.readdir(ctx.userDataDir);
    expect(files.some((f) => f.includes('.corrupt-'))).toBe(true);
  } finally {
    await closeApp(ctx);
  }
});

test('数据合法：正常启动，无警告条，可创建便签并落盘', async () => {
  const ctx = await openApp({ seed: { settings: { viewMode: 'board' }, groups: [], trash: [], notes: [] } });
  try {
    await expect(ctx.win.locator('#dataAlert')).toBeHidden();
    const readonly = await ctx.win.evaluate(() => document.body.classList.contains('data-readonly'));
    expect(readonly).toBe(false);
    // 正常创建便签 → 应触发保存并成功落盘
    await stableClick(ctx.win.locator('#btnAdd'));
    await expect(ctx.win.locator('#board .note')).toHaveCount(1);
    // 保存是防抖的，固定 sleep 在负载高时不够 → 轮询等待落盘（避免假失败）
    const file = path.join(ctx.userDataDir, 'notes-data.json');
    await expect.poll(async () => {
      const raw = await fs.readFile(file, 'utf8').catch(() => '');
      try { return (JSON.parse(raw).notes || []).length; } catch (e) { return -1; }
    }, { timeout: 10_000 }).toBe(1);
    const parsed = JSON.parse(await fs.readFile(file, 'utf8'));
    expect(Array.isArray(parsed.notes)).toBe(true);
    expect(parsed.notes.length).toBe(1);
  } finally {
    await closeApp(ctx);
  }
});

test('设置页：返回后恢复分组、搜索、画布位置与打开者焦点', async () => {
  const seed = searchViewSeed();
  seed.notes[0].x = 1900;
  seed.notes[0].y = 1100;
  seed.notes[0].positionAll = { x: 1900, y: 1100 };
  const ctx = await openApp({ seed });
  const { win } = ctx;
  const panel = win.locator('#settingsPanel');
  const gear = win.locator('#btnSettings');
  try {
    await win.locator('#groupChips .chip').first().click();
    await win.locator('#searchInput').fill('生活清单');
    await expect(win.locator('#board .note')).toHaveCount(1);
    const read = () => win.evaluate(() => {
      const canvas = document.querySelector('#canvas');
      return { group: filter.group, query: filter.query, zoom: state.settings.boardZoom,
        left: canvas.scrollLeft, top: canvas.scrollTop };
    });
    await win.locator('#canvas').evaluate(el => el.scrollTo(300, 200));
    const before = await read();
    expect(before.left).toBeGreaterThan(0);
    expect(before.top).toBeGreaterThan(0);
    for (const close of [() => win.keyboard.press('Escape'), () => gear.click(),
      () => win.locator('#btnCloseSettings').click()]) {
      await gear.click();
      await expect(panel).toBeFocused();
      await expect(panel).toHaveRole('region');
      await expect(win.locator('#canvas')).toBeHidden();
      expect(await win.locator('#searchInput').evaluate(el => Boolean(el.closest('[inert]')))).toBe(true);
      await win.keyboard.press('Tab');
      await expect(win.locator('#btnCloseSettings')).toBeFocused();
      await close();
      await expect(panel).toBeHidden();
      await expect(gear).toBeFocused();
      expect(await read()).toEqual(before);
    }
  } finally { await closeApp(ctx); }
});

test('UX-14 设置页：更上层确认框默认聚焦安全取消项，Escape 不关闭下层设置，回车取消后焦点归还', async () => {
  const ctx = await openApp();
  const win = ctx.win;
  try {
    if (await win.locator('#btnWorkspaceNav').isVisible()) await win.locator('#btnWorkspaceNav').click();
    await win.locator('#btnWorkspaceTrash').click();
    await expect(win.locator('#settingsTitle')).toContainText('回收站');
    await expect(win.locator('#settingsPanel .sp-nav')).toBeHidden();
    await win.locator('#btnEmptyTrash').click();

    const modal = win.locator('body > [data-modal-overlay]');
    await expect(modal).toBeVisible();

    // 危险确认框打开时应聚焦安全项「取消」，而不是停留在下层触发按钮
    await expect(win.locator('#cmCancel')).toBeFocused();
    // Escape 不入确认框语义，不得关闭下层设置，确认框也仍在
    await win.keyboard.press('Escape');
    await expect(win.locator('#settingsPanel')).toBeVisible();
    await expect(modal).toBeVisible();

    // 键盘取消：回车（不强制鼠标点击）→ 确认框关闭、焦点回到触发按钮、设置仍开；此时 Escape 才关闭设置
    await win.keyboard.press('Enter');
    await expect(modal).toHaveCount(0);
    await expect(win.locator('#btnEmptyTrash')).toBeFocused();
    await expect(win.locator('#settingsPanel')).toBeVisible();
    await win.keyboard.press('Escape');
    await expect(win.locator('#settingsPanel')).toBeHidden();
  } finally {
    await closeApp(ctx);
  }
});

test('UX-14 设置页：关于页更新说明嵌套打开/关闭，焦点归还且不误关设置', async () => {
  const ctx = await openApp();
  const win = ctx.win;
  try {
    await win.locator('#btnSettings').click();
    await win.locator('.sp-nav-item[data-tab="about"]').click();
    await win.locator('#btnChangelog').click();
    await expect(win.locator('#changelogOverlay')).toBeVisible();
    expect(await win.evaluate(() => document.activeElement && document.activeElement.id)).toBe('btnChangelogClose');

    // 更新说明在设置之上：Escape 不得关闭下层设置
    await win.keyboard.press('Escape');
    await expect(win.locator('#settingsPanel')).toBeVisible();
    await expect(win.locator('#changelogOverlay')).toBeVisible();

    // 关闭更新说明 → 焦点回到设置内的按钮，设置保持打开
    await win.locator('#btnChangelogClose').click();
    await expect(win.locator('#changelogOverlay')).toBeHidden();
    await expect(win.locator('#settingsPanel')).toBeVisible();
    expect(await win.evaluate(() => document.activeElement && document.activeElement.id)).toBe('btnChangelog');
  } finally {
    await closeApp(ctx);
  }
});

test('UX-14 设置页：640/1080 宽度与亮/暗主题下顶栏开关/Tab 行为不变', async () => {
  const ctx = await openApp();
  const win = ctx.win;
  const overlay = win.locator('#settingsPanel');
  try {
    for (const combo of [{ w: 640, mode: 'light' }, { w: 1080, mode: 'dark' }]) {
      await win.locator('#btnSettings').click();
      await expect(overlay).toBeVisible();
      await ctx.electronApp.evaluate(({ BrowserWindow }, width) => BrowserWindow.getAllWindows()[0].setSize(width, 700), combo.w);
      await win.locator('#modeSeg [data-mode="' + combo.mode + '"]').click({ force: true });
      await expect(overlay).toBeVisible();

      await expect(win.locator('#modeSeg')).toBeVisible();
      expect(await win.locator('#searchInput').evaluate((el) => !!el.closest('[inert]'))).toBe(true);
      await win.keyboard.press('Tab');
      expect(await win.evaluate(() => !!document.activeElement.closest('#settingsPanel'))).toBe(true);

      await win.locator('#btnSettings').click();
      await expect(overlay).toBeHidden();
      expect(await win.locator('#app').evaluate((el) => el.inert)).toBe(false);
      expect(await win.evaluate(() => document.activeElement && document.activeElement.id)).toBe('btnSettings');
    }
  } finally {
    await closeApp(ctx);
  }
});

test('UX-14 设置页：打开前已有的 inert 状态在关闭后保留', async () => {
  const ctx = await openApp();
  const win = ctx.win;
  try {
    // 模拟外部逻辑已让 #app inert：用程序化点击打开设置，关闭后不应擅自解除
    await win.evaluate(() => {
      document.getElementById('app').inert = true;
      document.getElementById('btnSettings').click();
    });
    await expect(win.locator('#settingsPanel')).toBeVisible();
    await win.keyboard.press('Escape');
    await expect(win.locator('#settingsPanel')).toBeHidden();
    expect(await win.locator('#app').evaluate((el) => el.inert)).toBe(true);
    await win.evaluate(() => { document.getElementById('app').inert = false; });
  } finally {
    await closeApp(ctx);
  }
});

test('UX-14 设置页：快捷键录制中 Escape 只取消录制，设置保持打开，再次 Escape 才关闭', async () => {
  const ctx = await openApp();
  const win = ctx.win;
  const overlay = win.locator('#settingsPanel');
  try {
    await win.locator('#btnSettings').click();
    await win.locator('.sp-nav-item[data-tab="shortcuts"]').click();

    const shortcutsBefore = await win.evaluate(() => JSON.stringify(state.settings.shortcuts || {}));
    const keyBtn = win.locator('.sc-key').first();
    await keyBtn.click();
    await expect(keyBtn).toHaveClass(/recording/);

    // 录制中按 Escape：录制器在捕获阶段消费该键，只取消录制；不写快捷键，也不关闭设置
    await win.keyboard.press('Escape');
    await expect(keyBtn).not.toHaveClass(/recording/);
    await expect(overlay).toBeVisible();
    expect(await win.evaluate(() => JSON.stringify(state.settings.shortcuts || {}))).toBe(shortcutsBefore);

    // 录制已退出，此时 Escape 才关闭设置
    await win.keyboard.press('Escape');
    await expect(overlay).toBeHidden();
  } finally {
    await closeApp(ctx);
  }
});

test('UX-15 可访问名称：四个视图切换与便签工具在中英文下均为本地化名称', async () => {
  const ctx = await openApp({ seed: ux15Seed() });
  const win = ctx.win;
  try {
    // 中文：视图切换 + 顶部工具栏纯图标按钮 + 便签工具
    await expect(win.locator('#viewBoard')).toHaveAccessibleName('便签视图');
    await expect(win.locator('#viewMemo')).toHaveAccessibleName('备忘录视图');
    await expect(win.locator('#viewTodo')).toHaveAccessibleName('待办区');
    await expect(win.locator('#viewDoc')).toHaveAccessibleName('文档模式');
    await expect(win.locator('#btnSettings')).toHaveAccessibleName('全局设置');
    await expect(win.locator('#btnUndo')).toHaveAccessibleName('撤销');
    await expect(win.locator('#btnRedo')).toHaveAccessibleName('重做');

    const card = win.locator('#board .note[data-id="a"]');
    await expect(card.locator('.t-desktop').first()).toHaveAccessibleName('钉在桌面');
    await expect(card.locator('.t-pin')).toHaveAccessibleName('置顶');
    await expect(card.locator('.t-todo')).toHaveAccessibleName('待办模式');
    await expect(card.locator('.t-preview')).toHaveAccessibleName('预览');
    await expect(card.locator('.t-color')).toHaveAccessibleName('颜色');
    await expect(card.locator('.t-del')).toHaveAccessibleName('删除');
    await expect(card.locator('.t-image')).toHaveAccessibleName('插入图片');

    // 切到英文：既有控件无需重启即刷新名称
    await stableClick(win.locator('#btnSettings'));
    await stableClick(win.locator('.sp-nav-item[data-tab="data"]'));
    await win.locator('#languageSelect').selectOption('en');
    await stableClick(win.locator('#btnCloseSettings'));

    await expect(win.locator('#viewBoard')).toHaveAccessibleName('Board view');
    await expect(win.locator('#viewMemo')).toHaveAccessibleName('List view');
    await expect(win.locator('#viewTodo')).toHaveAccessibleName('Todo view');
    await expect(win.locator('#viewDoc')).toHaveAccessibleName('Document view');
    await expect(win.locator('#btnSettings')).toHaveAccessibleName('Global Settings');
    await expect(win.locator('#btnUndo')).toHaveAccessibleName('Undo');

    const cardEn = win.locator('#board .note[data-id="a"]');
    await expect(cardEn.locator('.t-desktop').first()).toHaveAccessibleName('Pin to desktop');
    await expect(cardEn.locator('.t-pin')).toHaveAccessibleName('Pin');
    await expect(cardEn.locator('.t-todo')).toHaveAccessibleName('Todo mode');
    await expect(cardEn.locator('.t-preview')).toHaveAccessibleName('Preview');
    await expect(cardEn.locator('.t-del')).toHaveAccessibleName('Delete');
  } finally {
    await closeApp(ctx);
  }
});

test('UX-15 精简便签工具：默认「更多」与备忘录共享工具栏在中英文下均为本地化名称', async () => {
  const ctx = await openApp({ seed: ux15Seed({ viewMode: 'memo', noteToolbarCompact: true }) });
  const win = ctx.win;
  const row = () => win.locator('#memoList .memo-row[data-id="a"]');
  try {
    // 精简模式默认出现「⋯ 更多」，此前只有符号、无可访问名称
    await expect(row().locator('.t-more')).toHaveAccessibleName('更多');
    // 备忘录行复用同一共享工具栏（既有 UX-15 用例只覆盖画布卡片）
    await expect(row().locator('.t-desktop').first()).toHaveAccessibleName('钉在桌面');
    await expect(row().locator('.t-pin')).toHaveAccessibleName('置顶');
    await expect(row().locator('.t-del')).toHaveAccessibleName('删除');

    // 切英文：共享工具栏与「更多」即时刷新为英文名称
    await stableClick(win.locator('#btnSettings'));
    await stableClick(win.locator('.sp-nav-item[data-tab="data"]'));
    await win.locator('#languageSelect').selectOption('en');
    await stableClick(win.locator('#btnCloseSettings'));

    await expect(row().locator('.t-more')).toHaveAccessibleName('More');
    await expect(row().locator('.t-desktop').first()).toHaveAccessibleName('Pin to desktop');
    await expect(row().locator('.t-pin')).toHaveAccessibleName('Pin');
    await expect(row().locator('.t-del')).toHaveAccessibleName('Delete');
  } finally {
    await closeApp(ctx);
  }
});

test('UX-15 视图选中态：初始持久化视图、点击切换与重开后恰好一个 pressed', async () => {
  const userDataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'mynotes-ux15-'));
  await fs.writeFile(path.join(userDataDir, 'notes-data.json'), JSON.stringify(ux15Seed({ viewMode: 'doc' })));
  let ctx = await openApp({ userDataDir });
  const pressed = () => ctx.win.evaluate(() => {
    const o = {};
    ['viewBoard', 'viewMemo', 'viewTodo', 'viewDoc'].forEach((id) => { o[id] = document.getElementById(id).getAttribute('aria-pressed'); });
    return o;
  });
  try {
    // 初始即为持久化的文档视图
    expect(await pressed()).toEqual({ viewBoard: 'false', viewMemo: 'false', viewTodo: 'false', viewDoc: 'true' });

    // 真实点击切换 → 恰好一个按下，且视觉 active 与 aria 同源
    await stableClick(ctx.win.locator('#viewMemo'));
    const afterClick = await pressed();
    expect(afterClick).toEqual({ viewBoard: 'false', viewMemo: 'true', viewTodo: 'false', viewDoc: 'false' });
    expect(await ctx.win.locator('#viewMemo').getAttribute('class')).toContain('active');
    expect(await ctx.win.locator('#memoList').isVisible()).toBe(true);

    // 落盘后退出，复用同一 userData 重开：读取已持久化的视图
    await ctx.win.evaluate(() => saveNow());
    await quitKeepData(ctx.electronApp);
    ctx = await openApp({ userDataDir });
    expect(await pressed()).toEqual({ viewBoard: 'false', viewMemo: 'true', viewTodo: 'false', viewDoc: 'false' });
  } finally {
    await closeApp(ctx);
  }
});

test('UX-15 便签工具状态：置顶/预览/待办按真实切换更新 aria-pressed，动作按钮不伪装开关', async () => {
  const ctx = await openApp({ seed: ux15Seed() });
  const win = ctx.win;
  const card = () => win.locator('#board .note[data-id="a"]');
  try {
    // 动作类按钮不得带 aria-pressed（避免被读成开关）
    for (const sel of ['.t-image', '.t-del', '.t-color', '.t-desktop', '.t-group', '.t-table', '.t-remind']) {
      expect(await card().locator(sel).first().getAttribute('aria-pressed')).toBeNull();
    }
    await expect(card().locator('.t-pin')).toHaveAttribute('aria-pressed', 'false');
    await expect(card().locator('.t-preview')).toHaveAttribute('aria-pressed', 'false');
    await expect(card().locator('.t-todo')).toHaveAttribute('aria-pressed', 'false');

    await stableClick(card().locator('.t-pin'));
    await expect(card().locator('.t-pin')).toHaveAttribute('aria-pressed', 'true');
    await expect(card().locator('.t-pin')).toHaveAccessibleName('置顶');

    await stableClick(card().locator('.t-preview'));
    await expect(card().locator('.t-preview')).toHaveAttribute('aria-pressed', 'true');
    // 预览态下按钮名反映「退出预览」动作
    await expect(card().locator('.t-preview')).toHaveAccessibleName('退出预览');

    await stableClick(card().locator('.t-todo'));
    await expect(card().locator('.t-todo')).toHaveAttribute('aria-pressed', 'true');
    // 转待办后预览按钮不再出现（沿用既有行为）
    await expect(card().locator('.t-preview')).toHaveCount(0);
  } finally {
    await closeApp(ctx);
  }
});

test('UX-15 键盘：Tab 聚焦视图切换有可见焦点指示，Enter 激活对应视图', async () => {
  const ctx = await openApp({ seed: ux15Seed() });
  const win = ctx.win;
  try {
    const tabTo = async (id) => {
      for (let i = 0; i < 60; i++) {
        await win.keyboard.press('Tab');
        if (await win.evaluate((x) => document.activeElement && document.activeElement.id === x, id)) return true;
      }
      return false;
    };
    expect(await tabTo('viewMemo')).toBe(true);

    const focus = await win.evaluate(() => {
      const el = document.activeElement;
      const cs = getComputedStyle(el);
      return { fv: el.matches(':focus-visible'), style: cs.outlineStyle, width: parseFloat(cs.outlineWidth) || 0 };
    });
    expect(focus.fv).toBe(true);
    expect(focus.style).not.toBe('none');
    expect(focus.width).toBeGreaterThan(0);

    await win.keyboard.press('Enter');
    await expect(win.locator('#viewMemo')).toHaveAttribute('aria-pressed', 'true');
    await expect(win.locator('#memoList')).toBeVisible();
    await expect(win.locator('#board')).toBeHidden();
  } finally {
    await closeApp(ctx);
  }
});

test('UX-15 键盘：共享便签工具栏按钮聚焦仍有可见焦点指示', async () => {
  const ctx = await openApp({ seed: ux15Seed() });
  const win = ctx.win;
  try {
    const card = win.locator('#board .note[data-id="a"]');
    await card.locator('.note-title').focus();
    await win.keyboard.press('Tab');
    await expect(card.locator('.note-tools button').first()).toBeFocused();

    const focus = await win.evaluate(() => {
      const el = document.activeElement;
      const cs = getComputedStyle(el);
      return { fv: el.matches(':focus-visible'), style: cs.outlineStyle, width: parseFloat(cs.outlineWidth) || 0 };
    });
    expect(focus.fv).toBe(true);
    expect(focus.style).not.toBe('none');
    expect(focus.width).toBeGreaterThan(0);
  } finally {
    await closeApp(ctx);
  }
});
