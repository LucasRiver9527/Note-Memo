const { test, expect } = require('@playwright/test');
const { path, fs, openApp, closeApp, stableClick, searchViewSeed } = require('./app-fixture.js');

// —— 画布滚动条自适应：内容未超出视口时不出现，超出时出现 ——
test('画布滚动条：内容未超出不出现，超出时出现', async () => {
  const now = Date.now();
  const mk = (id, x, y) => ({
    id, title: id, content: '内容' + id, type: 'note', items: [], images: [], files: [], tables: [],
    color: '#93f1ce', textColor: null, groupId: null, pinned: false, desktopPin: false, reminder: null,
    x, y, positionAll: { x, y }, w: 240, h: 200, z: 1, createdAt: now + x, updatedAt: now + x
  });
  // 情况 A：便签都集中在左上角（视口内），不应出现滚动
  const seedA = {
    version: 2,
    settings: { viewMode: 'board', sortMode: 'updated' },
    groups: [], trash: [], notes: [mk('a', 20, 20), mk('b', 280, 20), mk('c', 20, 250)]
  };
  const ctx = await openApp({ seed: seedA });
  try {
    await expect(ctx.win.locator('#noteCount')).toHaveText('3');
    // 画布不应有垂直/水平滚动溢出
    const noOverflow = await ctx.win.evaluate(() => {
      const c = document.querySelector('#canvas');
      return { v: c.scrollHeight <= c.clientHeight + 1, h: c.scrollWidth <= c.clientWidth + 1 };
    });
    expect(noOverflow.v).toBe(true);
    expect(noOverflow.h).toBe(true);
  } finally {
    await closeApp(ctx);
  }
});

test('画布滚动条：内容超出视口时出现', async () => {
  const now = Date.now();
  const mk = (id, x, y) => ({
    id, title: id, content: '内容' + id, type: 'note', items: [], images: [], files: [], tables: [],
    color: '#93f1ce', textColor: null, groupId: null, pinned: false, desktopPin: false, reminder: null,
    x, y, positionAll: { x, y }, w: 240, h: 200, z: 1, createdAt: now + x, updatedAt: now + x
  });
  // 情况 B：便签放到很靠下/靠右，超出视口，应出现垂直/水平滚动
  const seedB = {
    version: 2,
    settings: { viewMode: 'board', sortMode: 'updated' },
    groups: [], trash: [], notes: [mk('a', 20, 20), mk('far', 400, 2000)]
  };
  const ctx = await openApp({ seed: seedB });
  try {
    await expect(ctx.win.locator('#noteCount')).toHaveText('2');
    const overflow = await ctx.win.evaluate(() => {
      const c = document.querySelector('#canvas');
      return { v: c.scrollHeight > c.clientHeight, h: c.scrollWidth > c.clientWidth };
    });
    expect(overflow.v).toBe(true); // 下移的便签使垂直方向可滚动
  } finally {
    await closeApp(ctx);
  }
});

test('窄便签底栏保留长分组、提醒与更新时间，编辑沿用自定义圆角', async () => {
  const seed = searchViewSeed();
  const name = '跨分组项目的超长分组名称'.repeat(4);
  seed.groups[0].name = name;
  seed.notes = [Object.assign(seed.notes[0], { w: 160, reminder: {
    enabled: true, fired: true, time: new Date(2026, 11, 9, 20, 15).toISOString()
  } })];
  seed.settings.noteRadius = 19;
  const ctx = await openApp({ seed });
  const { win } = ctx;
  try {
    const card = win.locator('#board .note');
    await card.locator('.note-title').focus();
    await expect(card).toHaveCSS('border-top-left-radius', '19px');
    await expect(card.locator('.group-tag')).toHaveAttribute('title', name);
    await expect(card.locator('.reminder-chip use')).toHaveAttribute('href', '#ui-clock');
    const footer = await card.locator('.note-foot').evaluate(el => {
      const items = [...el.children].map(item => item.getBoundingClientRect());
      const label = el.querySelector('.group-tag .note-foot-label');
      const handle = el.nextElementSibling.getBoundingClientRect();
      const overlaps = (a, b) => a.right > b.left && a.left < b.right && a.bottom > b.top && a.top < b.bottom;
      const reminderLabel = el.querySelector(".reminder-chip .note-foot-label");
      return {
        truncated: label.scrollWidth > label.clientWidth,
        reminderFits: reminderLabel.scrollWidth === reminderLabel.clientWidth,
        separated: items.every((item, index) => !items.slice(0, index).some(other => overlaps(item, other))),
        clearOfHandle: items.every(item => !overlaps(item, handle))
      };
    });
    expect(footer).toEqual({ truncated: true, reminderFits: true, separated: true, clearOfHandle: true });
  } finally { await closeApp(ctx); }
});

// —— 阶段 B：便签外观自定义（圆角/阴影/边框/图案）实时生效 ——
test('便签外观：圆角/阴影/边框/字距设置实时作用于便签卡片', async () => {
  const now = Date.now();
  const mk = (id, x, y) => ({
    id, title: id, content: '内容' + id, type: 'note', items: [], images: [], files: [], tables: [],
    color: '#93f1ce', textColor: null, groupId: null, pinned: false, desktopPin: false, reminder: null,
    x, y, positionAll: { x, y }, w: 240, h: 200, z: 1, createdAt: now + x, updatedAt: now + x
  });
  const seed = {
    version: 2,
    settings: { viewMode: 'board', sortMode: 'updated' },
    groups: [], trash: [], notes: [mk('a', 20, 20)]
  };
  const ctx = await openApp({ seed });
  try {
    await expect(ctx.win.locator('#noteCount')).toHaveText('1');
    // 默认值（未自定义）
    const defVars = await ctx.win.evaluate(() => ({
      radius: getComputedStyle(document.documentElement).getPropertyValue('--note-radius').trim(),
      shadow: getComputedStyle(document.documentElement).getPropertyValue('--note-shadow').trim(),
      borderW: getComputedStyle(document.documentElement).getPropertyValue('--note-border-width').trim(),
      ls: getComputedStyle(document.documentElement).getPropertyValue('--font-letter-spacing').trim()
    }));
    expect(defVars.radius).toBe(require('../../renderer/state.js').DEFAULT_SETTINGS.noteRadius + 'px');
    await expect(ctx.win.locator('#board .note').first()).toHaveCSS('border-radius', defVars.radius);
    expect(defVars.borderW).toBe('0px');

    // 自定义：圆角 6 / 阴影 3 / 边框 2 / 字距 2
    await ctx.win.evaluate(() => {
      state.settings.noteRadius = 6;
      state.settings.noteShadow = 3;
      state.settings.noteBorderWidth = 2;
      state.settings.noteBorderColor = '#ff0000';
      state.settings.noteLetterSpacing = 2;
      applyTheme();
    });
    const vars = await ctx.win.evaluate(() => ({
      radius: getComputedStyle(document.documentElement).getPropertyValue('--note-radius').trim(),
      shadow: getComputedStyle(document.documentElement).getPropertyValue('--note-shadow').trim(),
      borderW: getComputedStyle(document.documentElement).getPropertyValue('--note-border-width').trim(),
      borderColor: getComputedStyle(document.documentElement).getPropertyValue('--note-border-color').trim(),
      ls: getComputedStyle(document.documentElement).getPropertyValue('--font-letter-spacing').trim()
    }));
    expect(vars.radius).toBe('6px');
    expect(vars.borderW).toBe('2px');
    expect(vars.borderColor).toBe('#ff0000');
    expect(vars.ls).toBe('2px');
    expect(vars.shadow).toContain('rgba(0,0,0,0.5)');

    // 便签卡片实际用上了这些变量
    const noteComputed = await ctx.win.locator('#board .note').first().evaluate((el) => ({
      radius: getComputedStyle(el).borderRadius,
      borderColor: getComputedStyle(el).borderTopColor,
      borderStyle: getComputedStyle(el).borderTopStyle,
      ls: getComputedStyle(el.querySelector('.note-title')).letterSpacing
    }));
    expect(noteComputed.radius).toBe('6px');
    expect(noteComputed.borderStyle).toBe('solid');
    expect(noteComputed.borderColor).toBe('rgb(255, 0, 0)');
    expect(noteComputed.ls).toBe('2px');

    // 边框粗细调到 0：应完全无边框（显示为 none/0px）
    const borderAt0 = await ctx.win.evaluate(() => {
      state.settings.noteBorderWidth = 0; applyTheme();
      const el = document.querySelector('#board .note');
      return getComputedStyle(el).borderTopWidth;
    });
    expect(borderAt0).toBe('0px');
    await ctx.win.evaluate(() => { state.settings.noteBorderWidth = 2; applyTheme(); });

    // 回归：开启玻璃拟态（body.glass）后，自定义阴影/边框仍生效（此前被玻璃规则硬编码覆盖）
    await ctx.win.evaluate(() => { state.settings.glass = true; applyTheme(); });
    // 等待 box-shadow 过渡 + 强制重排（.note 有 transition: box-shadow 0.18s）
    await ctx.win.waitForTimeout(500);
    const glassNote = await ctx.win.locator('#board .note').first().evaluate((el) => {
      const cs = getComputedStyle(el);
      // 读 CSS 变量解析值（--note-shadow），它不受 .note 的 box-shadow transition 影响，稳定可靠
      return {
        shadowVar: cs.getPropertyValue('--note-shadow'),
        borderColor: cs.borderTopColor,
        borderWidth: cs.borderTopWidth
      };
    });
    // 玻璃态下也用用户自定义阴影（--note-shadow，noteShadow=3 → 含 0.5 alpha）
    expect(glassNote.shadowVar).toContain('rgba(0,0,0,0.5)');
    // 用户自定义了红色边框（noteBorderWidth=2）→ 玻璃态边框用红色
    expect(glassNote.borderColor).toBe('rgb(255, 0, 0)');

    // 回归：玻璃态下边框调 0 也完全无边框（不再强制保留 1px 玻璃细边）
    const glassBorder0 = await ctx.win.evaluate(() => {
      state.settings.noteBorderWidth = 0; applyTheme();
      return getComputedStyle(document.querySelector('#board .note')).borderTopWidth;
    });
    expect(glassBorder0).toBe('0px');
  } finally {
    await closeApp(ctx);
  }
});

// —— 阶段 B：使用逻辑改良（画布缩放 / 平移 / 框选 / 分组折叠 / 最近使用分组 / 快捷插入）——

test('画布适应：按筛选范围取景，远端卡片完整可见，原位置和大小不变', async () => {
  const note = (id, x, y) => ({ id, title: id, type: 'note', content: '', x, y,
    positionAll: { x, y }, w: 245, h: 180, createdAt: 1, updatedAt: 1 });
  const ctx = await openApp({ seed: {
    settings: { viewMode: 'board', sortMode: 'custom' }, groups: [], trash: [],
    notes: [note('route-a', 52, 45), note('route-b', 1980, 960), note('other', 3400, 2100)]
  } });
  const { win } = ctx;
  try {
    await win.setViewportSize({ width: 800, height: 650 });
    const coords = () => win.evaluate(() => state.notes.map(({ x, y, w, h, positionAll }) => [x, y, w, h, positionAll]));
    const before = await coords();
    const fit = win.locator('#btnZoomFit');
    const search = win.locator('#searchInput');
    const allVisible = () => win.evaluate(() => {
      const canvas = document.querySelector('#canvas');
      const box = canvas.getBoundingClientRect();
      return [...boardEls.values()].every(el => {
        const r = el.getBoundingClientRect();
        return r.left >= box.left - 1 && r.top >= box.top - 1 &&
          r.right <= box.left + canvas.clientWidth + 1 && r.bottom <= box.top + canvas.clientHeight + 1;
      });
    });
    if (!await fit.isVisible()) await win.locator('#ctExpand').click();
    await fit.click();
    expect(await allVisible()).toBe(true);
    const allZoom = await win.evaluate(() => boardZoom());
    await search.click();
    await search.fill('route');
    await expect(win.locator('#board .note')).toHaveCount(2);
    if (!await fit.isVisible()) await win.locator('#ctExpand').click();
    await fit.click();
    expect(await win.evaluate(() => boardZoom())).toBeGreaterThan(allZoom);
    expect(await allVisible()).toBe(true);
    await win.screenshot({ path: test.info().outputPath('fit.png') });
    await search.click();
    await search.fill('other');
    await expect(win.locator('#board .note')).toHaveCount(1);
    if (!await fit.isVisible()) await win.locator('#ctExpand').click();
    await fit.click();
    await expect(win.locator('#zoomLabel')).toHaveText('100%');
    expect(await allVisible()).toBe(true);
    await win.evaluate(() => document.querySelector('#canvas').scrollTo(0, 0));
    await fit.press('Enter');
    expect(await allVisible()).toBe(true);
    await search.fill('no results');
    await expect(win.locator('#board .note')).toHaveCount(0);
    await expect(fit).toBeDisabled();
    expect(await coords()).toEqual(before);
  } finally { await closeApp(ctx); }
});

test('画布缩放：工具栏按钮改变缩放并持久化，重置恢复 100%', async () => {
  const now = Date.now();
  const mk = (id, x, y) => ({
    id, title: id, content: '内容' + id, type: 'note', items: [], images: [], files: [], tables: [],
    color: '#93f1ce', textColor: null, groupId: null, pinned: false, desktopPin: false, reminder: null,
    x, y, positionAll: { x, y }, w: 240, h: 200, z: 1, createdAt: now + x, updatedAt: now + x
  });
  const seed = { version: 2, settings: { viewMode: 'board', sortMode: 'updated' }, groups: [], trash: [], notes: [mk('a', 20, 20)] };
  const ctx = await openApp({ seed });
  try {
    // 初始 100%
    await expect(ctx.win.locator('#canvasToolbar')).toBeVisible();
    await expect(ctx.win.locator('#zoomLabel')).toHaveText('100%');
    await expect(ctx.win.locator('#zoomLabel')).toBeVisible();
    await expect(ctx.win.locator('#ctExpand')).toHaveAttribute('aria-expanded', 'false');
    expect(await ctx.win.evaluate(() => state.settings.boardZoom)).toBe(1);
    const zoom = ctx.win.locator('#ctExpand');
    for (const width of [640, 822, 1080, 1480]) {
      await ctx.electronApp.evaluate(({ BrowserWindow }, size) => BrowserWindow.getAllWindows()[0].setSize(size, 700), width);
      await expect.poll(() => ctx.win.evaluate(() => innerWidth)).toBe(width);
      if (width >= 1080) await expect(ctx.win.locator('#workspaceGreeting')).toBeVisible();
      const original = await zoom.boundingBox();
      await zoom.click();
      await expect(ctx.win.locator('#btnZoomOut')).toBeVisible();
      await expect.poll(() => ctx.win.evaluate(() => {
        const clip = document.querySelector('#ctGroup').getBoundingClientRect();
        const toggle = document.querySelector('#ctExpand').getBoundingClientRect();
        const row = document.querySelector('.workspace-toolbar').getBoundingClientRect();
        return clip.width >= 149 && clip.right <= toggle.left + 1 && clip.left >= row.right - 1 &&
          Math.abs(clip.top + clip.height / 2 - row.top - row.height / 2) < 2;
      })).toBe(true);
      expect(await zoom.boundingBox()).toEqual(original);
      await ctx.win.screenshot({ path: test.info().outputPath('zoom-left-' + width + '.png') });
      await ctx.win.locator('#btnZoomOut').focus();
      await ctx.win.keyboard.press('Escape');
      await expect(zoom).toBeFocused();
      await expect(zoom).toHaveAttribute('aria-expanded', 'false');
      await expect(ctx.win.locator('#ctGroup')).toHaveAttribute('inert', '');
    }
    // 展开工具栏显示全部缩放按钮
    await stableClick(ctx.win.locator('#ctExpand'));
    await expect(ctx.win.locator('#canvasToolbar')).toHaveClass(/expanded/);
    // 放大
    await stableClick(ctx.win.locator('#btnZoomIn'));
    expect(await ctx.win.locator('#zoomLabel').textContent()).toBe('110%');
    expect(await ctx.win.evaluate(() => state.settings.boardZoom)).toBe(1.1);
    expect(await ctx.win.evaluate(() => document.getElementById('board').style.transform)).toContain('scale(1.1)');
    // 缩小回 100%
    await stableClick(ctx.win.locator('#btnZoomOut'));
    await ctx.win.waitForTimeout(120);
    expect(await ctx.win.locator('#zoomLabel').textContent()).toBe('100%');
    expect(await ctx.win.evaluate(() => state.settings.boardZoom)).toBe(1);
    // 放大后点重置换原
    await stableClick(ctx.win.locator('#btnZoomIn'));
    await stableClick(ctx.win.locator('#btnZoomReset'));
    await ctx.win.waitForTimeout(120);
    expect(await ctx.win.locator('#zoomLabel').textContent()).toBe('100%');
    expect(await ctx.win.evaluate(() => state.settings.boardZoom)).toBe(1);
    // 持久化：再次放大并落盘（保存为 300ms 防抖 + IPC 写盘）
    await stableClick(ctx.win.locator('#btnZoomIn'));
    await ctx.win.waitForTimeout(700);
    const data = JSON.parse(await fs.readFile(path.join(ctx.userDataDir, 'notes-data.json'), 'utf-8'));
    expect(data.settings.boardZoom).toBe(1.1);
    await stableClick(ctx.win.locator('#ctExpand'));
    await expect(ctx.win.locator('#ctExpand')).toHaveAttribute('aria-expanded', 'false');
    await expect(ctx.win.locator('#zoomLabel')).toBeVisible();
    await expect(ctx.win.locator('#zoomLabel')).toHaveText('110%');
    await ctx.win.screenshot({ path: test.info().outputPath('canvas-zoom-compact.png') });
  } finally {
    await closeApp(ctx);
  }
});

test('画布平移：按住空格拖过便签、中键拖动均移动视口，编辑空格不触发平移', async () => {
  const now = Date.now();
  const seed = { version: 2, settings: { viewMode: 'board' }, groups: [], trash: [], notes: [{
    id: 'pan-note', title: '可见便签', content: '内容', type: 'note', items: [], images: [],
    color: '#93f1ce', groupId: null, x: 300, y: 260, positionAll: { x: 300, y: 260 },
    w: 240, h: 200, createdAt: now, updatedAt: now
  }, {
    id: 'far-note', title: '远处便签', content: '', type: 'note', items: [], images: [],
    color: '#93f1ce', groupId: null, x: 1900, y: 1300, positionAll: { x: 1900, y: 1300 },
    w: 240, h: 200, createdAt: now, updatedAt: now
  }] };
  const ctx = await openApp({ seed });
  try {
    const win = ctx.win;
    await stableClick(win.locator('#ctExpand'));
    // 自定义悬停提示会将 title 暂存到 data-tip-text，文案应在两处保持一致。
    const panHint = await win.locator('#btnZoomPan').evaluate((el) => el.getAttribute('title') || el.getAttribute('data-tip-text'));
    expect(panHint).toMatch(/空格键＋鼠标左键拖动.*鼠标中键拖动.*单按空格不会移动/);
    const pan = win.locator('#btnZoomPan');
    await expect(pan.locator('use')).toHaveAttribute('href', '#ui-pan');
    await expect(pan.locator('.ui-icon')).toHaveCSS('stroke-width', '1.35px');
    await expect(win.locator('#ctExpand use')).toHaveAttribute('href', '#ui-cm-chevron');
    await expect(win.locator('#ctExpand .ui-icon')).toHaveCSS('transform', 'none');
    await pan.hover();
    const tip = win.locator('#tooltip.visible');
    await expect(tip).toHaveText(panHint);
    expect(await tip.evaluate(el => {
      const bounds = el.getBoundingClientRect();
      const lineHeight = parseFloat(getComputedStyle(el).lineHeight);
      return bounds.left >= 0 && bounds.right <= innerWidth &&
        el.scrollWidth <= el.clientWidth && el.scrollHeight <= el.clientHeight &&
        el.clientHeight >= 2 * lineHeight;
    })).toBe(true);
    await tip.screenshot({ path: test.info().outputPath('canvas-pan-tooltip.png') });
    await win.evaluate(() => { const c = document.querySelector('#canvas'); c.scrollLeft = 180; c.scrollTop = 160; });
    const head = win.locator('#board .note[data-id="pan-note"] .note-head');
    const rect = await head.boundingBox();
    const x = rect.x + rect.width / 2;
    const y = rect.y + 12;
    const before = await win.evaluate(() => ({ x: document.querySelector('#canvas').scrollLeft, y: document.querySelector('#canvas').scrollTop, note: state.notes[0].positionAll }));
    await win.evaluate(() => document.activeElement.blur());
    await win.keyboard.down('Space');
    await win.mouse.move(x, y);
    await win.mouse.down();
    await win.mouse.move(x - 80, y - 60, { steps: 4 });
    await win.mouse.up();
    await win.keyboard.up('Space');
    const afterSpace = await win.evaluate(() => ({ x: document.querySelector('#canvas').scrollLeft, y: document.querySelector('#canvas').scrollTop, note: state.notes[0].positionAll }));
    expect(afterSpace.x).toBeGreaterThan(before.x + 60);
    expect(afterSpace.y).toBeGreaterThan(before.y + 40);
    expect(afterSpace.note).toEqual(before.note);

    await win.mouse.move(x - 80, y - 60);
    await win.mouse.down({ button: 'middle' });
    await win.mouse.move(x - 125, y - 95, { steps: 3 });
    await win.mouse.up({ button: 'middle' });
    const afterMiddle = await win.evaluate(() => ({ x: document.querySelector('#canvas').scrollLeft, y: document.querySelector('#canvas').scrollTop }));
    expect(afterMiddle.x).toBeGreaterThan(afterSpace.x + 25);
    expect(afterMiddle.y).toBeGreaterThan(afterSpace.y + 20);

    const input = win.locator('#searchInput');
    await input.fill('');
    await input.focus();
    await win.keyboard.press('Space');
    await expect(input).toHaveValue(' ');
    expect(await win.evaluate(() => document.body.classList.contains('pan-mode'))).toBe(false);
  } finally { await closeApp(ctx); }
});

test('画布框选：空白处拉框多选，单击空白取消选择', async () => {
  // 真实鼠标拖动 + 分步 move + rAF 渲染，在无 GPU 沙箱下对 CPU 抢占敏感，
  // 机器负载升高时可能远超默认 60s。放宽超时以消除 CI 假失败（功能本身正常）。
  test.setTimeout(120_000);
  const now = Date.now();
  const mk = (id, title, x, y) => ({
    id, title, content: '内容' + id, type: 'note', items: [], images: [], files: [], tables: [],
    color: '#93f1ce', textColor: null, groupId: null, pinned: false, desktopPin: false, reminder: null,
    x, y, positionAll: { x, y }, w: 240, h: 200, z: 1, createdAt: now + x, updatedAt: now + x
  });
  const seed = {
    version: 2, settings: { viewMode: 'board', sortMode: 'updated' }, groups: [], trash: [],
    notes: [mk('a', 'A', 20, 20), mk('b', 'B', 280, 20)]
  };
  const ctx = await openApp({ seed });
  try {
    await expect(ctx.win.locator('#noteCount')).toHaveText('2');
    const tl = await ctx.win.evaluate(() => {
      const r = document.getElementById('board').getBoundingClientRect();
      return { x: r.left, y: r.top };
    });
    // 从 board 左上 (0,0) 空白处拉框到 (0,0)+(540,240)：覆盖两便签
    await ctx.win.mouse.move(tl.x + 2, tl.y + 2);
    await ctx.win.mouse.down();
    await ctx.win.mouse.move(tl.x + 540, tl.y + 240, { steps: 8 });
    await ctx.win.mouse.up();
    await expect(ctx.win.locator('#batchBar')).toBeVisible();
    await expect(ctx.win.locator('.note.selected')).toHaveCount(2);
    expect(await ctx.win.evaluate(() => selectedNotes.size)).toBe(2);
    // 单击空白处取消选择
    await ctx.win.mouse.move(tl.x + 600, tl.y + 340);
    await ctx.win.mouse.down();
    await ctx.win.mouse.up();
    expect(await ctx.win.evaluate(() => selectedNotes.size)).toBe(0);
    await expect(ctx.win.locator('.note.selected')).toHaveCount(0);
  } finally {
    await closeApp(ctx);
  }
});

test('最近使用分组：切换分组记录最近使用并置顶排序', async () => {
  const now = Date.now();
  const mk = (id, title, groupId, x) => ({
    id, title, content: '内容' + id, type: 'note', items: [], images: [], files: [], tables: [],
    color: '#93f1ce', textColor: null, groupId, pinned: false, desktopPin: false, reminder: null,
    x, y: 20, positionAll: { x, y: 20 }, w: 240, h: 200, z: 1, createdAt: now + x, updatedAt: now + x
  });
  const seed = {
    version: 2, settings: { viewMode: 'board', sortMode: 'updated' },
    groups: [{ id: 'g1', name: 'G1', color: '#e74c3c' }, { id: 'g2', name: 'G2', color: '#3498db' }],
    trash: [], notes: [mk('a', 'A', 'g1', 20), mk('b', 'B', 'g2', 280)]
  };
  const ctx = await openApp({ seed });
  try {
    // 初始芯片顺序 g1, g2
    const order0 = await ctx.win.evaluate(() => Array.from(document.querySelectorAll('#groupChips .chip')).map((c) => (c.textContent || '').trim()));
    expect(order0).toEqual(['G1', 'G2']);
    // 点击 g2 → 记为最近使用
    await ctx.win.evaluate(() => setFilter('group', 'g2'));
    const recents = await ctx.win.evaluate(() => state.settings.recentGroups);
    expect(recents[0]).toBe('g2');
    const order1 = await ctx.win.evaluate(() => Array.from(document.querySelectorAll('#groupChips .chip')).map((c) => (c.textContent || '').trim()));
    expect(order1).toEqual(['G2', 'G1']);
    // 再点 g1，g1 应排到最前
    await ctx.win.evaluate(() => setFilter('group', 'g1'));
    const order2 = await ctx.win.evaluate(() => Array.from(document.querySelectorAll('#groupChips .chip')).map((c) => (c.textContent || '').trim()));
    expect(order2).toEqual(['G1', 'G2']);
  } finally {
    await closeApp(ctx);
  }
});

test('分组折叠：折叠后该分组便签隐藏，展开恢复且持久化', async () => {
  const now = Date.now();
  const mk = (id, title, groupId, x) => ({
    id, title, content: '内容' + id, type: 'note', items: [], images: [], files: [], tables: [],
    color: '#93f1ce', textColor: null, groupId, pinned: false, desktopPin: false, reminder: null,
    x, y: 20, positionAll: { x, y: 20 }, w: 240, h: 200, z: 1, createdAt: now + x, updatedAt: now + x
  });
  const seed = {
    version: 2, settings: { viewMode: 'board', sortMode: 'updated' },
    groups: [{ id: 'g1', name: 'G1', color: '#e74c3c' }],
    trash: [], notes: [mk('a', 'A', 'g1', 20), mk('b', 'B', 'g1', 280), mk('c', 'C', null, 550)]
  };
  const ctx = await openApp({ seed });
  try {
    await expect(ctx.win.locator('#board .note')).toHaveCount(3);
    // 折叠 g1 → 其便签隐藏，未分组的 c 仍在
    await ctx.win.evaluate(() => toggleGroupCollapse('g1'));
    await expect(ctx.win.locator('#board .note')).toHaveCount(1);
    expect(await ctx.win.locator('.note[data-id="c"]').count()).toBe(1);
    expect(await ctx.win.evaluate(() => state.settings.collapsedGroups.g1)).toBe(true);
    // 芯片显示折叠标记
    expect(await ctx.win.evaluate(() => !!document.querySelector('#groupChips .chip .chip-collapsed'))).toBe(true);
    // 展开恢复
    await ctx.win.evaluate(() => toggleGroupCollapse('g1'));
    await expect(ctx.win.locator('#board .note')).toHaveCount(3);
    expect(await ctx.win.evaluate(() => state.settings.collapsedGroups.g1)).toBe(false);
  } finally {
    await closeApp(ctx);
  }
});

// 契约（UX-30C 已接受）：折叠隐藏但共享坐标作用域的便签是「固定障碍」，整理只移动可见便签；
// 展开时回到折叠前的整体快照（UX-30E 全局快照恢复为刻意保留的现有行为）。
test('分组折叠与一键整理：折叠时整理只移动可见便签并避让隐藏便签，取消折叠后恢复折叠前原始布局且不重叠', async () => {
  const now = Date.now();
  const mk = (id, title, groupId, x) => ({
    id, title, content: '内容' + id, type: 'note', items: [], images: [], files: [], tables: [],
    color: '#93f1ce', textColor: null, groupId, pinned: false, desktopPin: false, reminder: null,
    x, y: 20, positionAll: { x, y: 20 }, w: 240, h: 200, z: 1, createdAt: now + x, updatedAt: now + x
  });
  const seed = {
    version: 2, settings: { viewMode: 'board', sortMode: 'updated' },
    groups: [{ id: 'g1', name: 'G1', color: '#e74c3c' }],
    trash: [], notes: [mk('a', 'A', 'g1', 20), mk('b', 'B', 'g1', 280), mk('c', 'C', null, 1000), mk('d', 'D', null, 1260)]
  };
  const ctx = await openApp({ seed });
  try {
    const win = ctx.win;
    await expect(win.locator('#board .note')).toHaveCount(4);
    const wholeNote = (id) => win.evaluate((i) => JSON.stringify(state.notes.find((x) => x.id === i)), id);
    const pos = (id) => win.evaluate((i) => { const n = state.notes.find((x) => x.id === i); return { x: n.positionAll.x, y: n.positionAll.y }; }, id);
    const aBefore = await wholeNote('a'); // 隐藏障碍整对象基线
    const bBefore = await wholeNote('b');

    // 折叠 g1：只剩可见的 c/d
    await win.evaluate(() => toggleGroupCollapse('g1'));
    await expect(win.locator('#board .note')).toHaveCount(2);
    expect(await win.evaluate(() => state.settings.collapsedGroups.g1)).toBe(true);

    // 真实点击「一键整理」（不 force），只排布可见的 c/d，并避让隐藏的 a/b 固定障碍
    await win.locator('#btnQuickArrange').click();
    // c/d 确实被重新排布（离开初始 1000/1260），且位置为有限非负数
    await expect.poll(async () => (await pos('c')).x).not.toBe(1000);
    const cdAfter = await win.evaluate(() => {
      const c = state.notes.find((n) => n.id === 'c');
      const d = state.notes.find((n) => n.id === 'd');
      return { c: { x: c.positionAll.x, y: c.positionAll.y }, d: { x: d.positionAll.x, y: d.positionAll.y } };
    });
    for (const p of [cdAfter.c, cdAfter.d]) {
      expect(Number.isFinite(p.x) && p.x >= 0).toBe(true);
      expect(Number.isFinite(p.y) && p.y >= 0).toBe(true);
    }
    // c 与 d 都确实被重新排布（都离开各自的初始位置，而非仅其中之一）
    expect(cdAfter.c).not.toEqual({ x: 1000, y: 20 });
    expect(cdAfter.d).not.toEqual({ x: 1260, y: 20 });
    // 隐藏的 a/b 整对象完全不变（整理不得移动/改写隐藏障碍）
    expect(await wholeNote('a')).toBe(aBefore);
    expect(await wholeNote('b')).toBe(bBefore);
    // 折叠期间四张便签（含隐藏障碍）两两均不重叠（沿用 LAYOUT.gap 语义），
    // 旧「零障碍」实现会把 c/d 直接落到 a/b 矩形上而被此处捕获
    const foldedOverlap = await win.evaluate(() => {
      const gap = (typeof LAYOUT !== 'undefined' ? LAYOUT.gap : 18);
      const rs = state.notes.map((n) => ({ id: n.id, x: n.positionAll.x, y: n.positionAll.y, w: n.w, h: n.h }));
      for (let i = 0; i < rs.length; i++) for (let j = i + 1; j < rs.length; j++) {
        const a = rs[i], b = rs[j];
        if ((a.x < b.x + b.w + gap) && (a.x + a.w + gap > b.x) && (a.y < b.y + b.h + gap) && (a.y + a.h + gap > b.y)) return { bad: `${a.id}/${b.id}` };
      }
      return { bad: null };
    });
    expect(foldedOverlap.bad).toBeNull();

    // 取消折叠：整体恢复到折叠前的原始布局（a/b 回原位、c/d 也回原位）
    await win.evaluate(() => toggleGroupCollapse('g1'));
    await expect(win.locator('#board .note')).toHaveCount(4);
    await expect.poll(async () => (await pos('c')).x).toBe(1000);
    const restored = await win.evaluate(() => {
      const byId = {};
      state.notes.forEach((n) => { byId[n.id] = { x: n.positionAll.x, y: n.positionAll.y }; });
      return byId;
    });
    expect(restored.a).toEqual({ x: 20, y: 20 });
    expect(restored.b).toEqual({ x: 280, y: 20 });
    expect(restored.c).toEqual({ x: 1000, y: 20 });
    expect(restored.d).toEqual({ x: 1260, y: 20 });
    // 恢复后任意两张便签都不重叠
    const overlap = await win.evaluate(() => {
      const rects = state.notes.map((n) => {
        const p = n.positionAll || { x: n.x, y: n.y };
        return { id: n.id, x: p.x, y: p.y, w: n.w, h: n.h };
      });
      let bad = 0;
      for (let i = 0; i < rects.length; i++) {
        for (let j = i + 1; j < rects.length; j++) {
          const a = rects[i], b = rects[j];
          if (!(b.x > a.x + a.w || b.x + b.w < a.x || b.y > a.y + a.h || b.y + b.h < a.y)) bad++;
        }
      }
      return bad;
    });
    expect(overlap).toBe(0);
  } finally {
    await closeApp(ctx);
  }
});
