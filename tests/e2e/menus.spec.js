const { test, expect } = require('@playwright/test');
const { path, fs, openApp, closeApp, stableClick, searchViewSeed, v128Note } = require('./app-fixture.js');

test('画布右键快捷插入：右键新建便签出现在光标处', async () => {
  const now = Date.now();
  const mk = (id, title, x, y) => ({
    id, title, content: '内容' + id, type: 'note', items: [], images: [], files: [], tables: [],
    color: '#93f1ce', textColor: null, groupId: null, pinned: false, desktopPin: false, reminder: null,
    x, y, positionAll: { x, y }, w: 240, h: 200, z: 1, createdAt: now + x, updatedAt: now + x
  });
  const seed = { version: 2, settings: { viewMode: 'board', sortMode: 'updated' }, groups: [], trash: [], notes: [mk('a', 'A', 20, 20)] };
  const ctx = await openApp({ seed });
  try {
    await expect(ctx.win.locator('#noteCount')).toHaveText('1');
    const tl = await ctx.win.evaluate(() => {
      const r = document.getElementById('board').getBoundingClientRect();
      return { x: r.left, y: r.top };
    });
    // 在空白处 (600, 320) 右键
    await ctx.win.mouse.click(tl.x + 600, tl.y + 320, { button: 'right' });
    const menu = ctx.win.locator('.ctx-menu');
    await expect(menu).toBeVisible();
    // 点击「新建便签」
    await menu.locator('button', { hasText: '新建便签' }).first().click({ force: true });
    await expect(ctx.win.locator('#noteCount')).toHaveText('2');
    const pos = await ctx.win.evaluate(() => {
      const n = state.notes.find((x) => x.title === '');
      return { x: n && n.x, y: n && n.y };
    });
    // 新建便签位置接近光标处（600,320）
    expect(Math.abs(pos.x - 600)).toBeLessThanOrEqual(2);
    expect(Math.abs(pos.y - 320)).toBeLessThanOrEqual(2);
  } finally {
    await closeApp(ctx);
  }
});

// —— 阶段 P2：导出为 Markdown ——
test('便签右键「导出为 Markdown」：菜单项存在、API 可用、noteToMarkdown 输出正确', async () => {
  const now = Date.now();
  const mk = (id, title, x, y) => ({
    id, title, content: '内容' + id, type: 'note', items: [], images: [], files: [], tables: [],
    color: '#93f1ce', textColor: null, groupId: null, pinned: false, desktopPin: false, reminder: null,
    x, y, positionAll: { x, y }, w: 240, h: 200, z: 1, createdAt: now, updatedAt: now
  });
  const seed = { version: 2, settings: { viewMode: 'board', sortMode: 'updated' }, groups: [], trash: [], notes: [mk('a', '标题A', 20, 20)] };
  const ctx = await openApp({ seed });
  try {
    await expect(ctx.win.locator('#noteCount')).toHaveText('1');
    // 右键便签内容区 → 弹出便签上下文菜单
    await ctx.win.locator('#board .note .note-content').first().click({ button: 'right', force: true });
    const menu = ctx.win.locator('.ctx-menu');
    await expect(menu).toBeVisible();
    // 菜单项存在
    expect(await menu.locator('button', { hasText: '导出为 Markdown' }).count()).toBeGreaterThan(0);
    // 导出 API 已暴露
    expect(await ctx.win.evaluate(() => typeof window.api.exportNoteMarkdown)).toBe('function');
    // noteToMarkdown 输出正确
    const md = await ctx.win.evaluate(() => noteToMarkdown(state.notes.find((n) => n.id === 'a')));
    expect(md).toContain('# 标题A');
    expect(md).toContain('内容a');
  } finally {
    await closeApp(ctx);
  }
});

test('文档模式工具栏可导出当前便签为 Markdown', async () => {
  const now = Date.now();
  const seed = { version: 2, settings: { viewMode: 'doc' }, groups: [], trash: [], notes: [{
    id: 'doc-export', title: '文档:示例', content: '**重点** 内容', type: 'note', items: [], images: [],
    color: '#93f1ce', groupId: null, x: 20, y: 20, positionAll: { x: 20, y: 20 },
    w: 240, h: 200, createdAt: now, updatedAt: now
  }] };
  const ctx = await openApp({ seed });
  try {
    await ctx.electronApp.evaluate(({ ipcMain }) => {
      ipcMain.removeHandler('note:export-markdown');
      ipcMain.handle('note:export-markdown', (_event, md, filename) => {
        globalThis.__docExport = { md, filename };
        return { ok: true, path: filename };
      });
    });
    await stableClick(ctx.win.locator('#docList .doc-pick-item[data-id="doc-export"]'));
    const exportBtn = ctx.win.locator('#btnDocExportMd');
    await expect(exportBtn).toHaveAttribute('title', '导出为 Markdown');
    await stableClick(exportBtn);
    await expect.poll(() => ctx.electronApp.evaluate(() => !!globalThis.__docExport)).toBe(true);
    const result = await ctx.electronApp.evaluate(() => globalThis.__docExport);
    expect(result.filename).toBe('文档_示例.md');
    expect(result.md).toContain('# 文档:示例');
    expect(result.md).toContain('**重点** 内容');
  } finally { await closeApp(ctx); }
});

test('右键菜单：默认精简，删除固定一级，开关切换即时生效且不清空选区', async () => {
  const now = Date.now();
  const mk = (id, title, x, y) => ({
    id, title, content: '内容' + id, type: 'note', items: [], images: [], files: [], tables: [],
    color: '#93f1ce', textColor: null, groupId: null, pinned: false, desktopPin: false, reminder: null,
    x, y, positionAll: { x, y }, w: 240, h: 200, z: 1, createdAt: now, updatedAt: now
  });
  const seed = { version: 2, settings: { viewMode: 'board', sortMode: 'updated' }, groups: [], trash: [], notes: [mk('a', '标题A', 20, 20)] };
  const ctx = await openApp({ seed });
  try {
    const openMenu = async () => {
      await ctx.win.locator('#board .note .note-content').first().click({ button: 'right', force: true });
      await expect(ctx.win.locator('.ctx-menu')).toBeVisible();
    };
    const topLabels = () => ctx.win.evaluate(() =>
      Array.from(document.querySelectorAll('.ctx-menu > button')).map((b) => b.textContent.trim()));

    await openMenu();
    // 1) 默认精简
    expect(await ctx.win.evaluate(() => state.settings.ctxMenuMode)).toBe('compact');
    const compact = await topLabels();
    // 2) 删除固定在一级，且为最后一项
    expect(compact.some((s) => s.includes('删除'))).toBe(true);
    expect(compact[compact.length - 1].includes('删除')).toBe(true);
    // 3) 导出 Markdown 保持一级（工具栏没有该入口）
    expect(compact.some((s) => s.includes('Markdown'))).toBe(true);
    // 精简模式一级项明显少于完整模式
    const compactCount = compact.length;

    // 4) 选中一段文字后切换模式：菜单不关闭、选区不清空
    await ctx.win.evaluate(() => {
      const c = document.querySelector('#board .note .note-content');
      const r = document.createRange();
      r.selectNodeContents(c);
      const sel = window.getSelection();
      sel.removeAllRanges(); sel.addRange(r);
    });
    await openMenu();
    const selBefore = await ctx.win.evaluate(() => String(window.getSelection() || ''));

    const sw = ctx.win.locator('.ctx-menu button[role="switch"]');
    await expect(sw).toBeEnabled();
    await sw.click({ force: true });

    // 菜单仍然可见（未关闭）
    await expect(ctx.win.locator('.ctx-menu')).toBeVisible();
    expect(await ctx.win.evaluate(() => state.settings.ctxMenuMode)).toBe('full');
    const full = await topLabels();
    expect(full.length).toBeGreaterThan(compactCount);
    // 完整模式下删除同样在一级且仍在最后
    expect(full.some((s) => s.includes('删除'))).toBe(true);
    expect(full[full.length - 1].includes('删除')).toBe(true);
    // 选区未被清空
    const selAfter = await ctx.win.evaluate(() => String(window.getSelection() || ''));
    expect(selAfter).toBe(selBefore);
    expect(selBefore.length).toBeGreaterThan(0);
  } finally {
    await closeApp(ctx);
  }
});

test('精简菜单：小窗与大字号下一级和侧栏均无需滚动', async () => {
  const ctx = await openApp({ seed: {
    settings: { viewMode: 'board', appearanceMode: 'light' }, groups: [], trash: [],
    notes: [
      { ...v128Note('walk', 20, 20, 1), title: '周末徒步', content: '九点在北门集合', links: [{ targetId: 'pack', label: '准备' }] },
      { ...v128Note('pack', 380, 20, 2), title: '出发前', content: '带水和雨衣' }
    ]
  } });
  const { win } = ctx;
  const menu = win.locator('.ctx-menu');
  const panel = menu.locator('.cm-submenu:visible');
  const fits = async el => {
    const box = await el.boundingBox();
    expect(box.x).toBeGreaterThanOrEqual(6);
    expect(box.y).toBeGreaterThanOrEqual(6);
    expect(box.x + box.width).toBeLessThanOrEqual(win.viewportSize().width - 6);
    expect(box.y + box.height).toBeLessThanOrEqual(win.viewportSize().height - 6);
    expect(await el.evaluate(e => e.scrollHeight <= e.clientHeight && e.scrollWidth <= e.clientWidth)).toBe(true);
    return box;
  };
  try {
    for (const [width, height, language, fontSize] of [[1050, 600, 'zh', 14], [640, 420, 'en', 22]]) {
      await win.setViewportSize({ width, height });
      await win.evaluate(({ language, fontSize }) => {
        Object.assign(state.settings, { language, fontSize, appearanceMode: language === 'zh' ? 'light' : 'dark' });
        applyTheme(); renderAll();
      }, { language, fontSize });
      const content = win.locator('#board .note[data-id="walk"] .note-content');
      const x = language === 'zh' ? 12 : (await content.boundingBox()).width - 10;
      await content.click({ button: 'right', position: { x, y: 12 } });
      await expect(menu.locator(':scope > .cm-mode:first-child + .cm-separator + .cm-clipboard button')).toHaveCount(4);
      const box = await fits(menu);
      await win.screenshot({ path: test.info().outputPath(language + '-main.png') });
      for (const index of [0, 1]) {
        const toggle = menu.locator('.cm-disclosure').nth(index);
        if (index === 0) await toggle.press(language === 'zh' ? 'ArrowRight' : 'ArrowLeft');
        else await toggle.click();
        await expect(panel).toHaveCount(1);
        const sub = await fits(panel);
        expect(sub.x >= box.x + box.width || sub.x + sub.width <= box.x).toBe(true);
        await win.screenshot({ path: test.info().outputPath(language + '-' + index + '.png') });
      }
      await panel.locator('button').first().press('Escape');
      await expect(panel).toHaveCount(0);
      await expect(menu.locator('.cm-danger')).toBeInViewport({ ratio: 1 });
      await win.keyboard.press('Escape');
      await expect(menu).toHaveCount(0);
    }
  } finally { await closeApp(ctx); }
});

test('右键菜单：精简模式展开「格式 ▸」时主菜单宽度不变', async () => {
  const now = Date.now();
  const mk = (id, title, x, y) => ({
    id, title, content: '内容' + id, type: 'note', items: [], images: [], files: [], tables: [],
    color: '#93f1ce', textColor: null, groupId: null, pinned: false, desktopPin: false, reminder: null,
    x, y, positionAll: { x, y }, w: 240, h: 200, z: 1, createdAt: now, updatedAt: now
  });
  const seed = { version: 2, settings: { viewMode: 'board', sortMode: 'updated' }, groups: [], trash: [], notes: [mk('a', '标题A', 20, 20)] };
  const ctx = await openApp({ seed });
  try {
    await ctx.win.locator('#board .note .note-content').first().click({ button: 'right', force: true });
    const pop = ctx.win.locator('.ctx-menu');
    await expect(pop).toBeVisible();
    const widthOf = () => pop.evaluate((el) => Math.round(el.getBoundingClientRect().width));
    const collapsedW = await widthOf();

    // 展开「格式 ▸」（精简模式下第一个二级开关）
    const fmt = pop.locator('button[aria-expanded]').first();
    await expect(fmt).toBeEnabled();
    await fmt.click({ force: true });
    // 对齐项与高亮色板在侧边展开
    await expect(pop.locator('button', { hasText: '左对齐' })).toBeVisible();
    await expect(pop.locator('button', { hasText: '右对齐' })).toBeVisible();
    await expect(pop.getByText('高亮颜色')).toBeVisible();

    expect(await widthOf()).toBe(collapsedW);
    // 从侧栏应用格式仍使用打开菜单时的正文选区。
    const body = ctx.win.locator('#board .note .note-content').first();
    await body.evaluate(el => {
      el.focus();
      getSelection().setBaseAndExtent(el.firstChild, 0, el.firstChild, 2);
      el.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, clientX: 400, clientY: 350 }));
    });
    await pop.locator('.cm-disclosure').first().click();
    await pop.locator('.cm-submenu:visible button', { hasText: '加粗' }).click();
    await expect(pop).toHaveCount(0);
    expect(await ctx.win.evaluate(() => state.notes[0].content)).toBe('**内容**a');
  } finally {
    await closeApp(ctx);
  }
});

test('菜单外观归位：右键菜单不再挂透明度/亚克力页脚，改由设置页控制', async () => {
  const now = Date.now();
  const mk = (id, x, y) => ({
    id, title: id, content: 'c' + id, type: 'note', items: [], images: [], files: [], tables: [],
    color: '#93f1ce', textColor: null, groupId: null, pinned: false, desktopPin: false, reminder: null,
    x, y, positionAll: { x, y }, w: 240, h: 200, z: 1, createdAt: now, updatedAt: now
  });
  const seed = {
    version: 2,
    settings: { viewMode: 'board', sortMode: 'updated', menuOpacity: 70, menuAcrylic: false },
    groups: [], trash: [], notes: [mk('a', 20, 20)]
  };
  const ctx = await openApp({ seed });
  try {
    // 1) 便签右键菜单不含外观页脚
    await ctx.win.locator('#board .note .note-content').first().click({ button: 'right', force: true });
    await expect(ctx.win.locator('.ctx-menu')).toBeVisible();
    const noFooter = await ctx.win.evaluate(() => {
      const pop = document.querySelector('.ctx-menu');
      return {
        row: !!pop.querySelector('.cm-opacity-row'),
        text: pop.textContent.includes('透明度') || pop.textContent.includes('亚克力')
      };
    });
    expect(noFooter.row).toBe(false);
    expect(noFooter.text).toBe(false);
    await ctx.win.keyboard.press('Escape');

    // 2) 设置 → 外观 → 便签模块：存在控件，且初值同步自 settings
    await ctx.win.locator('#btnSettings').click({ force: true });
    await ctx.win.locator('#appearanceModuleSeg [data-app-module="note"]').click({ force: true });
    await expect(ctx.win.locator('#menuOpacity')).toBeVisible();
    expect(await ctx.win.locator('#menuOpacity').inputValue()).toBe('70');
    expect(await ctx.win.locator('#menuAcrylicToggle').isChecked()).toBe(false);

    // 3) 改动实时生效并持久化
    await ctx.win.evaluate(() => {
      const mo = document.querySelector('#menuOpacity');
      mo.value = '45';
      mo.dispatchEvent(new Event('input', { bubbles: true }));
      mo.dispatchEvent(new Event('change', { bubbles: true }));
      const ma = document.querySelector('#menuAcrylicToggle');
      ma.checked = true;
      ma.dispatchEvent(new Event('change', { bubbles: true }));
    });
    await ctx.win.waitForTimeout(600);
    const after = await ctx.win.evaluate(() => ({
      cssVar: getComputedStyle(document.documentElement).getPropertyValue('--ctx-opacity').trim(),
      acrylic: document.body.classList.contains('menu-acrylic')
    }));
    expect(after.cssVar).toBe('45');
    expect(after.acrylic).toBe(true);

    const parsed = JSON.parse(await fs.readFile(path.join(ctx.userDataDir, 'notes-data.json'), 'utf8'));
    expect(parsed.settings.menuOpacity).toBe(45);
    expect(parsed.settings.menuAcrylic).toBe(true);
  } finally {
    await closeApp(ctx);
  }
});

test('右键菜单：精简/完整偏好持久化到下次启动', async () => {
  const now = Date.now();
  const mk = (id, x, y) => ({
    id, title: id, content: 'c' + id, type: 'note', items: [], images: [], files: [], tables: [],
    color: '#93f1ce', textColor: null, groupId: null, pinned: false, desktopPin: false, reminder: null,
    x, y, positionAll: { x, y }, w: 240, h: 200, z: 1, createdAt: now, updatedAt: now
  });
  const seed = { version: 2, settings: { viewMode: 'board', sortMode: 'updated' }, groups: [], trash: [], notes: [mk('a', 20, 20)] };
  // 直接以「完整」偏好启动，验证启动时读取偏好
  const seedFull = { ...seed, settings: { ...seed.settings, ctxMenuMode: 'full' } };
  const ctx = await openApp({ seed: seedFull });
  try {
    expect(await ctx.win.evaluate(() => state.settings.ctxMenuMode)).toBe('full');
    await ctx.win.locator('#board .note .note-content').first().click({ button: 'right', force: true });
    await expect(ctx.win.locator('.ctx-menu')).toBeVisible();
    const full = await ctx.win.evaluate(() =>
      Array.from(document.querySelectorAll('.ctx-menu > button')).map((b) => b.textContent.trim()));
    // 完整模式下平铺出便签级操作（精简时这些在二级里）
    expect(full.some((s) => s.includes('置顶'))).toBe(true);
    // 删除仍在一级且最后
    expect(full[full.length - 1].includes('删除')).toBe(true);
    // 开关显示为「完整」状态
    const sw = ctx.win.locator('.ctx-menu button[role="switch"]');
    expect(await sw.getAttribute('aria-checked')).toBe('true');
  } finally {
    await closeApp(ctx);
  }
});

test('空白分组新建便签后回到全部视图不与其他便签重叠', async () => {
  const now = Date.now();
  const mk = (id, x, y) => ({
    id, title: id, content: 'c' + id, type: 'note', items: [], images: [], files: [], tables: [],
    color: '#93f1ce', textColor: null, groupId: null, pinned: false, desktopPin: false, archived: false, preview: false,
    x, y, positionAll: { x, y }, w: 240, h: 200, z: 1, createdAt: 1000 + x, updatedAt: 1000 + x
  });
  const seed = {
    version: 2,
    settings: { viewMode: 'board', sortMode: 'updated' },
    groups: [{ id: 'g1', name: '空分组', color: '#6c5ce7' }],
    trash: [], notes: [mk('a', 20, 20), mk('b', 300, 20)]
  };
  const ctx = await openApp({ seed });
  try {
    await expect(ctx.win.locator('#noteCount')).toHaveText('2');
    // 切到「空分组」视图并新建便签
    await ctx.win.evaluate(() => { setFilter('group', 'g1'); });
    await ctx.win.evaluate(() => createNote());
    await expect(ctx.win.locator('#board .note')).toHaveCount(1);
    // 回到「全部」视图，任两便签都不重叠
    await ctx.win.evaluate(() => { setFilter('group', 'all'); });
    await expect(ctx.win.locator('#noteCount')).toHaveText('3');
    const overlap = await ctx.win.evaluate(() => {
      const rects = state.notes.map((n) => { const p = n.positionAll; return { id: n.id, x: p.x, y: p.y, w: n.w, h: n.h }; });
      let bad = 0;
      for (let i = 0; i < rects.length; i++) for (let j = i + 1; j < rects.length; j++) {
        const a = rects[i], b = rects[j];
        if (!(b.x > a.x + a.w || b.x + b.w < a.x || b.y > a.y + a.h || b.y + b.h < a.y)) bad++;
      }
      return bad;
    });
    expect(overlap).toBe(0);
  } finally {
    await closeApp(ctx);
  }
});

// —— 阶段 B：小功能池（提醒稍后再响 / 归档置灰 / 标签建议 / Markdown 预览 / 撤销重做）——
test('提醒稍后再响：闹铃弹窗选择稍后再响，提醒重新武装到未来', async () => {
  const now = Date.now();
  const mk = (id, title) => ({
    id, title, content: '内容' + id, type: 'note', items: [], images: [], files: [], tables: [],
    color: '#93f1ce', textColor: null, groupId: null, pinned: false, desktopPin: false, archived: false, preview: false,
    reminder: { enabled: true, time: new Date(now - 1000).toISOString(), fired: true },
    x: 20, y: 20, positionAll: { x: 20, y: 20 }, w: 240, h: 200, z: 1, createdAt: now, updatedAt: now
  });
  const seed = { version: 2, settings: { viewMode: 'board', sortMode: 'updated' }, groups: [], trash: [], notes: [mk('a', 'A')] };
  const ctx = await openApp({ seed });
  try {
    // 手动打开闹铃弹窗（模拟提醒触发）
    await ctx.win.evaluate(() => showAlarmModal(state.notes[0]));
    await expect(ctx.win.locator('#alarmOverlay')).toBeVisible();
    await stableClick(ctx.win.locator('#btnAlarmSnooze10'));
    await ctx.win.waitForTimeout(120);
    const rem = await ctx.win.evaluate(() => state.notes[0].reminder);
    expect(rem.fired).toBe(false);
    expect(rem.enabled).toBe(true);
    expect(new Date(rem.time).getTime()).toBeGreaterThan(Date.now());
    // 弹窗已关闭
    await expect(ctx.win.locator('#alarmOverlay')).toBeHidden();
  } finally {
    await closeApp(ctx);
  }
});

test('便签归档/置灰：归档视图隐藏、取消归档恢复、归档卡降饱和', async () => {
  const now = Date.now();
  const mk = (id, title, x) => ({
    id, title, content: '内容' + id, type: 'note', items: [], images: [], files: [], tables: [],
    color: '#93f1ce', textColor: null, groupId: null, pinned: false, desktopPin: false, archived: false, preview: false,
    x, y: 20, positionAll: { x, y: 20 }, w: 240, h: 200, z: 1, createdAt: now + x, updatedAt: now + x
  });
  const seed = { version: 2, settings: { viewMode: 'board', sortMode: 'updated' }, groups: [], trash: [], notes: [mk('a', 'A', 20), mk('b', 'B', 300)] };
  const ctx = await openApp({ seed });
  try {
    await expect(ctx.win.locator('#board .note')).toHaveCount(2);
    // 归档 a
    await ctx.win.evaluate(() => { state.notes.find((n) => n.id === 'a').archived = true; renderAll(); });
    await expect(ctx.win.locator('#board .note')).toHaveCount(1);
    await expect(ctx.win.locator('.note[data-id="b"]')).toBeVisible();
    // 归档视图：只看归档
    await stableClick(ctx.win.locator('#btnArchiveFilter'));
    await expect(ctx.win.locator('#board .note')).toHaveCount(1);
    await expect(ctx.win.locator('.note[data-id="a"]')).toBeVisible();
    // 归档卡降饱和（grayscale）
    const filterVal = await ctx.win.evaluate(() => getComputedStyle(document.querySelector('.note[data-id="a"]')).filter);
    expect(filterVal).toContain('grayscale');
    // 退出归档视图回到全部（归档 a 仍隐藏）
    await stableClick(ctx.win.locator('#btnArchiveFilter'));
    await expect(ctx.win.locator('#board .note')).toHaveCount(1);
    // 取消归档
    await ctx.win.evaluate(() => { state.notes.find((n) => n.id === 'a').archived = false; renderAll(); });
    await expect(ctx.win.locator('#board .note')).toHaveCount(2);
  } finally {
    await closeApp(ctx);
  }
});

test('标签建议：按笔记文本在分组弹窗顶部推荐分组', async () => {
  const now = Date.now();
  const mk = (id, title, x) => ({
    id, title, content: '工作记录 会议' + id, type: 'note', items: [], images: [], files: [], tables: [],
    color: '#93f1ce', textColor: null, groupId: null, pinned: false, desktopPin: false, archived: false, preview: false,
    x, y: 20, positionAll: { x, y: 20 }, w: 240, h: 200, z: 1, createdAt: now + x, updatedAt: now + x
  });
  const seed = {
    version: 2, settings: { viewMode: 'board', sortMode: 'updated' },
    groups: [{ id: 'gW', name: '工作', color: '#e74c3c' }, { id: 'gG', name: '周末', color: '#3498db' }],
    trash: [], notes: [mk('a', 'A', 20)]
  };
  const ctx = await openApp({ seed });
  try {
    await expect(ctx.win.locator('#board .note')).toHaveCount(1);
    // 打开分组弹窗
    await ctx.win.locator('.note[data-id="a"] .t-group').press('Enter');
    const pop = ctx.win.locator('.color-pop');
    await expect(pop).toBeVisible();
    // 出现「建议分组」标签与「工作」推荐按钮
    await expect(pop.locator('.color-pop-label', { hasText: '建议分组' })).toHaveCount(1);
    await expect(pop.locator('button', { hasText: '工作' }).first()).toBeVisible();
  } finally {
    await closeApp(ctx);
  }
});

test('Markdown 预览：点击预览按钮切换为只读富文本，再点恢复编辑', async () => {
  const now = Date.now();
  const mk = (id, title, x) => ({
    id, title, content: '**加粗** 正文', type: 'note', items: [], images: [], files: [], tables: [],
    color: '#93f1ce', textColor: null, groupId: null, pinned: false, desktopPin: false, archived: false, preview: false,
    x, y: 20, positionAll: { x, y: 20 }, w: 240, h: 200, z: 1, createdAt: now + x, updatedAt: now + x
  });
  const seed = { version: 2, settings: { viewMode: 'board', sortMode: 'updated', noteToolbarCompact: false }, groups: [], trash: [], notes: [mk('a', 'A', 20)] };
  const ctx = await openApp({ seed });
  try {
    // 初始可编辑
    const editable0 = await ctx.win.evaluate(() => document.querySelector('.note[data-id="a"] .note-content').getAttribute('contenteditable'));
    expect(editable0).toBe('true');
    // 进入预览
    await stableClick(ctx.win.locator('.note[data-id="a"] .t-preview'));
    await ctx.win.waitForTimeout(100);
    const editable1 = await ctx.win.evaluate(() => {
      const c = document.querySelector('.note[data-id="a"] .note-content');
      return { editable: c.getAttribute('contenteditable'), cls: c.className, hasBold: !!c.querySelector('b') };
    });
    expect(editable1.editable).toBe('false');
    expect(editable1.cls).toContain('note-preview');
    expect(editable1.hasBold).toBe(true);
    // 退出预览
    await stableClick(ctx.win.locator('.note[data-id="a"] .t-preview'));
    await ctx.win.waitForTimeout(100);
    const editable2 = await ctx.win.evaluate(() => document.querySelector('.note[data-id="a"] .note-content').getAttribute('contenteditable'));
    expect(editable2).toBe('true');
  } finally {
    await closeApp(ctx);
  }
});

test('撤销/重做：新建便签可撤销、重做，删除也可撤销', async () => {
  const ctx = await openApp();
  try {
    await expect(ctx.win.locator('#board .note')).toHaveCount(0);
    // 新建便签
    await stableClick(ctx.win.locator('#btnAdd'));
    await expect(ctx.win.locator('#board .note')).toHaveCount(1);
    // 移出编辑区（失焦），Ctrl+Z 走「应用级」结构撤销
    await ctx.win.evaluate(() => { const ae = document.activeElement; if (ae && ae.blur) ae.blur(); });
    await ctx.win.keyboard.press('Control+z');
    await ctx.win.waitForTimeout(120);
    await expect(ctx.win.locator('#board .note')).toHaveCount(0);
    await ctx.win.evaluate(() => { const ae = document.activeElement; if (ae && ae.blur) ae.blur(); });
    // 重做 → 恢复（Ctrl+Shift+Z）
    await ctx.win.keyboard.press('Control+Shift+z');
    await ctx.win.waitForTimeout(120);
    await expect(ctx.win.locator('#board .note')).toHaveCount(1);
    // 新建第二张 → 删除其中一张 → 撤销（按钮）恢复
    await stableClick(ctx.win.locator('#btnAdd'));
    await expect(ctx.win.locator('#board .note')).toHaveCount(2);
    await ctx.win.evaluate(() => deleteNote(state.notes[0].id));
    await ctx.win.waitForTimeout(120);
    await expect(ctx.win.locator('#board .note')).toHaveCount(1);
    await stableClick(ctx.win.locator('#btnUndo'));
    await ctx.win.waitForTimeout(120);
    await expect(ctx.win.locator('#board .note')).toHaveCount(2);
  } finally {
    await closeApp(ctx);
  }
});

// ---------- 便签工具栏：精简折叠 + 按钮显隐 ----------

test('编辑便签标题时收起卡片工具，退出后恢复', async () => {
  const seed = searchViewSeed();
  seed.notes = seed.notes.slice(0, 1);
  const ctx = await openApp({ seed });
  const { win } = ctx;
  try {
    for (const [view, root, tools] of [
      ['#viewBoard', '#board .note', '.note-tools'],
      ['#viewMemo', '#memoList .memo-row', '.memo-tools']
    ]) {
      await win.locator(view).click();
      const card = win.locator(root).first();
      const title = card.locator('.note-title');
      const toolbar = card.locator(tools);
      await card.hover();
      const floating = await toolbar.evaluate(el => el.matches(':popover-open'));
      const before = await title.boundingBox();
      await title.focus();
      await expect(toolbar).toBeHidden();
      const editing = await title.boundingBox();
      if (floating) expect(editing.width).toBeGreaterThanOrEqual(before.width);
      else expect(editing.width).toBeGreaterThan(before.width);
      await title.press('Tab');
      await expect(toolbar).toBeVisible();
    }
  } finally { await closeApp(ctx); }
});

test('便签工具栏：默认精简显示，次要按钮收进「更多」且可打开操作菜单', async () => {
  const now = Date.now();
  const mk = (id, x) => ({
    id, title: 'T', content: '正文', type: 'note', items: [], images: [], files: [], tables: [],
    color: '#93f1ce', textColor: null, groupId: null, pinned: false, desktopPin: false, archived: false, preview: false,
    x, y: 20, positionAll: { x, y: 20 }, w: 240, h: 200, z: 1, createdAt: now, updatedAt: now
  });
  const ctx = await openApp({ seed: { version: 2, settings: { viewMode: 'board' }, groups: [], trash: [], notes: [mk('a', 20)] } });
  try {
    const note = ctx.win.locator('.note[data-id="a"]');
    // 主要动作内联（含「钉在桌面」，该功能必须保持可见）
    await expect(note.locator('.t-desktop')).toHaveCount(1);
    await expect(note.locator('.t-group')).toHaveCount(1);
    await expect(note.locator('.t-color')).toHaveCount(1);
    await expect(note.locator('.t-pin')).toHaveCount(0);
    await expect(note.locator('.t-desktop use')).toHaveAttribute('href', '#ui-pin');
    await expect(note.locator('.t-del')).toHaveCount(1);
    await expect(note.locator('.t-more')).toHaveCount(1);
    // 次要动作默认折叠
    await expect(note.locator('.t-table')).toHaveCount(0);
    await expect(note.locator('.t-preview')).toHaveCount(0);
    // 「更多」打开便签操作菜单（复用右键菜单）
    await stableClick(note.locator('.t-more'));
    await expect(ctx.win.locator('.ctx-menu')).toBeVisible();
    await expect(ctx.win.locator('.ctx-menu')).toContainText('置顶');
  } finally {
    await closeApp(ctx);
  }
});

test('便签工具栏：设置内可显隐按钮、切换精简/完整，改动即时生效', async () => {
  const ctx = await openApp({ seed: { version: 2, settings: { viewMode: 'board' } } });
  try {
    await ctx.win.locator('#btnAdd').click({ force: true });
    await expect(ctx.win.locator('#board .note .t-del')).toHaveCount(1);
    // 默认精简：表格按钮折叠
    await expect(ctx.win.locator('#board .note .t-table')).toHaveCount(0);

    await ctx.win.locator('#btnSettings').click({ force: true });
    await ctx.win.locator('#appearanceModuleSeg [data-app-module="note"]').click({ force: true });

    // 隐藏「删除」按钮 → 卡片即时移除
    const delBox = ctx.win.locator('#noteToolbarVis input[data-tool="del"]');
    await expect(delBox).toBeVisible();
    await delBox.uncheck({ force: true });
    await expect(ctx.win.locator('#board .note .t-del')).toHaveCount(0);
    expect(await ctx.win.evaluate(() => state.settings.noteToolbarHidden)).toContain('del');

    // 切到完整模式 → 次要按钮重新内联出现
    const compactBox = ctx.win.locator('#noteToolbarCompact');
    await compactBox.uncheck({ force: true });
    await expect(ctx.win.locator('#board .note .t-table')).toHaveCount(1);
    await compactBox.check({ force: true });
    await expect(ctx.win.locator('#board .note .t-table')).toHaveCount(0);

    // 恢复显示删除
    await delBox.check({ force: true });
    await expect(ctx.win.locator('#board .note .t-del')).toHaveCount(1);
  } finally {
    await closeApp(ctx);
  }
});
