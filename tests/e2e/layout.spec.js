const { test, expect } = require('@playwright/test');
const { EXPECTED_VERSION, openApp, closeApp, stableClick, clickLayoutAction } = require('./app-fixture.js');

// —— 排序/整理联动：保存当前排序在「全部」视图不弹回、顺序与画面一致 ——
test('保存排序在「全部」视图生效：拖动后保存不弹回，顺序与画面一致', async () => {
  const now = Date.now();
  const mk = (id, title, x, y) => ({
    id, title, content: '内容' + id, type: 'note', items: [], images: [], files: [], tables: [],
    color: '#93f1ce', textColor: null, groupId: null, pinned: false, desktopPin: false, reminder: null,
    x, y, positionAll: { x, y }, w: 240, h: 200, z: 1, createdAt: now, updatedAt: now
  });
  // a 未分组位置 (20,20)，b 未分组位置 (280,20)；「全部」初始位置相同
  const seed = {
    version: 2,
    settings: { viewMode: 'board', sortMode: 'updated' },
    groups: [], trash: [],
    notes: [mk('a', 'A', 20, 20), mk('b', 'B', 280, 20)]
  };
  const ctx = await openApp({ seed });
  try {
    await expect(ctx.win.locator('#noteCount')).toHaveText('2');
    // 模拟把便签 a 拖到便签 b 右侧（「全部」视图写入 positionAll，与 b 重叠）
    await ctx.win.evaluate(() => {
      const a = state.notes.find((n) => n.id === 'a');
      setEffPos(a, 500, 20);
    });
    // 保存当前排序
    await clickLayoutAction(ctx.win, 'btnSaveOrder');
    const res = await ctx.win.evaluate(() => {
      const a = state.notes.find((n) => n.id === 'a');
      const b = state.notes.find((n) => n.id === 'b');
      return { a: a.positionAll, b: b.positionAll, order: state.settings.noteOrder };
    });
    // 位置不被 ensureAllLayout 弹回
    expect(res.a.x).toBe(500);
    expect(res.a.y).toBe(20);
    expect(res.b.x).toBe(280);
    expect(res.b.y).toBe(20);
    // 顺序按「全部」画面（b 在左、a 在右），而非未分组旧位置（a 在左、b 在右）
    expect(res.order.indexOf('b')).toBeLessThan(res.order.indexOf('a'));
  } finally {
    await closeApp(ctx);
  }
});

test('切换分组再切回「全部」不改变已保存的布局', async () => {
  const now = Date.now();
  const mk = (id, title, groupId, x, y, paX, paY) => ({
    id, title, content: '内容' + id, type: 'note', items: [], images: [], files: [], tables: [],
    color: '#93f1ce', textColor: null, groupId, pinned: false, desktopPin: false, reminder: null,
    x, y, positionAll: { x: paX, y: paY }, w: 240, h: 200, z: 1, createdAt: now, updatedAt: now
  });
  // a 属于分组 g1（其「全部」位置 500,20），b 未分组（「全部」位置 280,20），二者在「全部」里重叠
  const seed = {
    version: 2,
    settings: { viewMode: 'board', sortMode: 'updated' },
    groups: [{ id: 'g1', name: '分组1', color: '#6c5ce7' }],
    trash: [],
    notes: [mk('a', 'A', 'g1', 20, 20, 500, 20), mk('b', 'B', null, 280, 20, 280, 20)]
  };
  const ctx = await openApp({ seed });
  try {
    await expect(ctx.win.locator('#noteCount')).toHaveText('2');
    // 保存当前排序（记录「全部」布局）
    await clickLayoutAction(ctx.win, 'btnSaveOrder');
    // 切到分组 g1，再切回「全部」
    await stableClick(ctx.win.locator('#groupChips .chip').first());
    await stableClick(ctx.win.locator('#filterbar .chip[data-group="all"]'));
    const res = await ctx.win.evaluate(() => {
      const a = state.notes.find((n) => n.id === 'a');
      const b = state.notes.find((n) => n.id === 'b');
      return { a: a.positionAll, b: b.positionAll };
    });
    // 切回后「全部」布局不被 ensureAllLayout 重新排开
    expect(res.a.x).toBe(500);
    expect(res.a.y).toBe(20);
    expect(res.b.x).toBe(280);
    expect(res.b.y).toBe(20);
  } finally {
    await closeApp(ctx);
  }
});

// —— 排序：保存当前排序只在便签视图；保存后备忘录列表保持顺序并跨视图一致 ——
test('保存当前排序后备忘录列表保持顺序且跨视图一致', async () => {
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
    notes: [mk('a', 'A', 20, 20), mk('b', 'B', 280, 20), mk('c', 'C', 540, 20)]
  };
  const ctx = await openApp({ seed });
  try {
    await expect(ctx.win.locator('#noteCount')).toHaveText('3');
    const noteOrder = () => ctx.win.evaluate(() => state.settings.noteOrder.slice());
    const memoDom = () => ctx.win.evaluate(() => Array.from(document.querySelectorAll('#memoList .memo-row')).map((r) => r.dataset.id));
    // 便签视图：保存按钮可见，点击后按画布位置记录顺序 a,b,c
    await expect(ctx.win.locator('#btnToolbarMore')).toBeVisible();
    await clickLayoutAction(ctx.win, 'btnSaveOrder');
    expect(await noteOrder()).toEqual(['a', 'b', 'c']);
    // 切备忘录：按保存后的顺序显示（而非按 updatedAt）
    await stableClick(ctx.win.locator('#viewMemo'));
    expect(await memoDom()).toEqual(['a', 'b', 'c']);
    // 模拟用户拖动重排后的自定义顺序
    await ctx.win.evaluate(() => {
      state.settings.sortMode = 'custom';
      state.settings.noteOrder = ['c', 'a', 'b'];
    });
    // 跨视图：便签 → 备忘录，顺序保持
    await stableClick(ctx.win.locator('#viewBoard'));
    await stableClick(ctx.win.locator('#viewMemo'));
    expect(await memoDom()).toEqual(['c', 'a', 'b']);
  } finally {
    await closeApp(ctx);
  }
});

// —— 排序：保存排序 ↔ 一键整理（恢复保存的快照布局，并对重叠便签轻移去重叠） ——
test('UX-30B arrange follows changed custom order despite old saved layout (no implicit restore)', async () => {
  const mk = (id, x, y) => ({
    id, title: id, content: 'c' + id, type: 'note', items: [], images: [], files: [], tables: [],
    color: '#93f1ce', textColor: null, groupId: null, pinned: false, desktopPin: false, reminder: null,
    x, y, positionAll: { x, y }, w: 240, h: 200, z: 1, createdAt: 1000 + x, updatedAt: 1000 + x
  });
  const seed = {
    version: 2,
    settings: { viewMode: 'board', sortMode: 'updated' },
    groups: [], trash: [],
    notes: [mk('a', 20, 20), mk('b', 300, 20), mk('c', 600, 20)]
  };
  const ctx = await openApp({ seed });
  try {
    // 普通种子（无钉桌）→ 只有一个主窗口；显式断言初始化完成
    const win = ctx.win;
    await expect(win.locator('#noteCount')).toHaveText('3');
    const pos = (id) => win.evaluate((i) => { const n = state.notes.find((x) => x.id === i); return { x: n.positionAll.x, y: n.positionAll.y }; }, id);

    // 保存当前排序与布局（记录快照 a/b/c）
    await clickLayoutAction(win, 'btnSaveOrder');
    const savedA = await pos('a');
    const snapBefore = await win.evaluate(() => JSON.stringify(state.settings.orderLayouts));

    // 改为新自定义顺序 c,b,a（快照仍是 a/b/c）并打乱位置
    await win.evaluate(() => { state.settings.sortMode = 'custom'; state.settings.noteOrder = ['c', 'b', 'a']; setEffPos(state.notes.find((n) => n.id === 'a'), 900, 500); });
    // 一键整理：必须按当前顺序 c,b,a 紧凑打包，而不是恢复旧快照 a/b/c
    await win.locator('#btnQuickArrange').click();
    const order = await win.evaluate(() => getSortedNotes(visibleNotes()).map((n) => n.id));
    expect(order).toEqual(['c', 'b', 'a']);
    const rel = await win.evaluate(() => {
      const p = (i) => state.notes.find((n) => n.id === i).positionAll;
      const a = p('a'), b = p('b'), c = p('c');
      const before = (u, v) => (u.y < v.y) || (u.y === v.y && u.x < v.x);
      return { cBeforeB: before(c, b), bBeforeA: before(b, a) };
    });
    expect(rel).toEqual({ cBeforeB: true, bBeforeA: true });
    // arrange 不覆盖旧快照，不切换模式/顺序
    expect(await win.evaluate(() => JSON.stringify(state.settings.orderLayouts))).toBe(snapBefore);
    expect(await win.evaluate(() => state.settings.sortMode)).toBe('custom');
    expect(await win.evaluate(() => state.settings.noteOrder)).toEqual(['c', 'b', 'a']);
    // 与旧快照不同（证明没有隐式恢复）
    expect(await pos('a')).not.toEqual(savedA);
  } finally {
    await closeApp(ctx);
  }
});

test('UX-30B explicit restore recovers saved positions independent of sortMode, preserving unsaved/hidden notes', async () => {
  const mk = (id, x, y, extra) => Object.assign({
    id, title: id, content: 'c' + id, type: 'note', items: [], images: [], files: [], tables: [],
    color: '#93f1ce', textColor: null, groupId: null, pinned: false, desktopPin: false, reminder: null,
    x, y, positionAll: { x, y }, w: 240, h: 200, z: 1, createdAt: 1000 + x, updatedAt: 1000 + x
  }, extra || {});
  const seed = {
    version: 2,
    settings: { viewMode: 'board', sortMode: 'updated' },
    groups: [{ id: 'g1', name: 'G1' }], trash: [],
    notes: [mk('a', 20, 20), mk('b', 300, 20), mk('c', 600, 20, { groupId: 'g1' })]
  };
  const ctx = await openApp({ seed });
  try {
    const win = ctx.win;
    await expect(win.locator('#noteCount')).toHaveText('3');
    const pos = (id) => win.evaluate((i) => { const n = state.notes.find((x) => x.id === i); return { x: n.positionAll.x, y: n.positionAll.y }; }, id);

    // 保存布局（快照 a/b/c 在「全部」作用域）
    await clickLayoutAction(win, 'btnSaveOrder');
    // 打乱并加一个未保存的可见新便签
    await win.evaluate(() => {
      setEffPos(state.notes.find((n) => n.id === 'a'), 900, 500);
      setEffPos(state.notes.find((n) => n.id === 'b'), 950, 520);
      state.notes.push({ id: 'new1', title: 'new1', content: '', type: 'note', items: [], images: [], files: [], tables: [], color: '#93f1ce', textColor: null, groupId: null, pinned: false, desktopPin: false, reminder: null, x: 60, y: 900, positionAll: { x: 60, y: 900 }, w: 240, h: 200, z: 9, createdAt: 5, updatedAt: 5 });
      renderAll();
    });
    const newBefore = await pos('new1');
    // c 在保存之后移离保存位置（保存位置为 600,20），随后折叠 g1 使其隐藏（隐藏项不得被恢复）
    await win.evaluate(() => { setEffPos(state.notes.find((n) => n.id === 'c'), 700, 333); state.settings.collapsedGroups = { g1: true }; renderAll(); });
    const cMoved = await pos('c');
    expect(cMoved).not.toEqual({ x: 600, y: 20 });
    // 非 custom 模式：恢复按钮应可用
    await win.evaluate(() => { state.settings.sortMode = 'updated'; renderAll(); });
    await expect(win.locator('#btnRestoreLayout')).toBeEnabled();
    // 打开设置 → 数据/组织区（普通点击），显式恢复
    await win.locator('#btnSettings').click();
    await win.locator('.sp-nav-item[data-tab="data"]').click();
    await win.locator('#btnRestoreLayout').click();
    // a/b 回到保存位置；未保存新便签与隐藏项 c 均保持原位
    expect(await pos('a')).toEqual({ x: 20, y: 20 });
    expect(await pos('b')).toEqual({ x: 300, y: 20 });
    expect(await pos('new1')).toEqual(newBefore);
    expect(await pos('c')).toEqual(cMoved);
    expect(await win.evaluate(() => state.settings.sortMode)).toBe('updated');
    // 关闭设置，普通按钮切换备忘录/便签视图：已恢复位置保持（跨视图覆盖）
    await win.locator('#btnCloseSettings').click();
    await win.locator('#viewMemo').click();
    await win.locator('#viewBoard').click();
    expect(await pos('a')).toEqual({ x: 20, y: 20 });
    expect(await pos('b')).toEqual({ x: 300, y: 20 });
  } finally {
    await closeApp(ctx);
  }
});

test('UX-30C query-subset arrange reserves hidden same-scope notes; clearing search adds no overlap', async () => {
  const mk = (id, title, x, y) => ({
    id, title, content: 'c' + id, type: 'note', items: [], images: [], files: [], tables: [],
    color: '#93f1ce', textColor: null, groupId: null, pinned: false, desktopPin: false, reminder: null,
    x, y, positionAll: { x, y }, w: 240, h: 200, z: 1, createdAt: 1000 + x, updatedAt: 1000 + x
  });
  // 可见 Alpha 初始 600,400；隐藏 Beta 20,20 / Gamma 20,260（旧 arrange 会把 Alpha 落到 Beta 上）
  const seed = {
    version: 2,
    settings: { viewMode: 'board', sortMode: 'updated', lastSeenVersion: EXPECTED_VERSION },
    groups: [], trash: [],
    notes: [mk('a', 'Alpha', 600, 400), mk('b', 'Beta', 20, 20), mk('c', 'Gamma', 20, 260)]
  };
  const ctx = await openApp({ seed });
  try {
    const win = ctx.win;
    await expect(win.locator('#noteCount')).toHaveText('3');
    const wholeNote = (id) => win.evaluate((i) => JSON.stringify(state.notes.find((x) => x.id === i)), id);
    const pos = (id) => win.evaluate((i) => { const n = state.notes.find((x) => x.id === i); return { x: n.positionAll.x, y: n.positionAll.y }; }, id);
    const betaBefore = await wholeNote('b'); // 隐藏项整对象基线
    const gammaBefore = await wholeNote('c');
    await win.locator('#searchInput').fill('Alpha');
    await expect(win.locator('#board .note')).toHaveCount(1);
    await win.locator('#btnQuickArrange').click();
    // 隐藏两项整对象完全不变（坐标/尺寸/updatedAt）
    expect(await wholeNote('b')).toBe(betaBefore);
    expect(await wholeNote('c')).toBe(gammaBefore);
    // Alpha 必须移动到不与隐藏障碍重叠的位置（旧行为会停在 600,400 与 Beta 无关；此断言要求其避让 Beta/Gamma）
    const a = await pos('a');
    const noHit = await win.evaluate(() => {
      const A = state.notes.find((n) => n.id === 'a');
      return ['b', 'c'].every((id) => {
        const o = state.notes.find((n) => n.id === id);
        return !((A.positionAll.x < o.positionAll.x + o.w + 18) && (A.positionAll.x + A.w + 18 > o.positionAll.x) && (A.positionAll.y < o.positionAll.y + o.h + 18) && (A.positionAll.y + A.h + 18 > o.positionAll.y));
      });
    });
    expect(noHit).toBe(true);
    expect(a).not.toEqual({ x: 600, y: 400 }); // 确实发生了重新排布
    // 清空搜索：三张便签两两不重叠
    await win.locator('#searchInput').fill('');
    await expect(win.locator('#board .note')).toHaveCount(3);
    const anyOverlap = await win.evaluate(() => {
      const rs = state.notes.map((n) => ({ ...n.positionAll, w: n.w, h: n.h }));
      for (let i = 0; i < rs.length; i++) for (let j = i + 1; j < rs.length; j++) {
        const a = rs[i], b = rs[j];
        if ((a.x < b.x + b.w + 18) && (a.x + a.w + 18 > b.x) && (a.y < b.y + b.h + 18) && (a.y + a.h + 18 > b.y)) return true;
      }
      return false;
    });
    expect(anyOverlap).toBe(false);
  } finally { await closeApp(ctx); }
});

test('UX-30C explicit restore keeps exact coords even when oversized, warns visibly, then arrange handles current sizes', async () => {
  const mk = (id, x, y, w, h) => ({
    id, title: id, content: 'c' + id, type: 'note', items: [], images: [], files: [], tables: [],
    color: '#93f1ce', textColor: null, groupId: null, pinned: false, desktopPin: false, reminder: null,
    x, y, positionAll: { x, y }, w, h, z: 1, createdAt: 1000 + x, updatedAt: 1000 + x
  });
  const seed = {
    version: 2,
    settings: { viewMode: 'board', sortMode: 'updated', lastSeenVersion: EXPECTED_VERSION },
    groups: [], trash: [],
    notes: [mk('a', 20, 20, 240, 200), mk('b', 300, 20, 240, 200)]
  };
  const ctx = await openApp({ seed });
  try {
    const win = ctx.win;
    await expect(win.locator('#noteCount')).toHaveText('2');
    const pos = (id) => win.evaluate((i) => { const n = state.notes.find((x) => x.id === i); return { x: n.positionAll.x, y: n.positionAll.y }; }, id);
    await clickLayoutAction(win, 'btnSaveOrder'); // 保存布局（a 20,20 / b 300,20）
    const snapBefore = await win.evaluate(() => JSON.stringify(state.settings.orderLayouts));
    // 缩窄主窗到 640（minWidth 可能钳制），等待渲染后按「实际画布宽」定义超大宽度
    await ctx.electronApp.evaluate(({ BrowserWindow }) => { const w = BrowserWindow.getAllWindows().find((x) => x.webContents.getURL().includes('renderer/index.html')); w.setBounds({ width: 640, height: 700 }); });
    await win.waitForTimeout(250);
    const oversizeInfo = await win.evaluate(() => {
      const maxX = canvasMaxX();
      const margin = (typeof LAYOUT !== 'undefined' ? LAYOUT.margin : 20);
      return { maxX, margin, avail: Math.max(0, maxX - margin * 2) };
    });
    const oversizedWidth = await win.evaluate(() => canvasMaxX() + 100);
    // 前置条件：确实超出可用宽（不是靠猜测常量）
    expect(oversizedWidth).toBeGreaterThan(oversizeInfo.avail);
    // 保存后：a 设为「实际超大宽度」，并把 a/b 移离保存位置
    await win.evaluate((ow) => {
      state.notes.find((n) => n.id === 'a').w = ow;
      setEffPos(state.notes.find((n) => n.id === 'a'), 500, 700);
      setEffPos(state.notes.find((n) => n.id === 'b'), 520, 720);
      applyTheme(); renderAll();
    }, oversizedWidth);
    // 普通显式恢复
    await win.locator('#btnSettings').click();
    await win.locator('.sp-nav-item[data-tab="data"]').click();
    await win.locator('#btnRestoreLayout').click();
    // 精确还原保存坐标、尺寸不变（= 实际超大宽度）
    expect(await pos('a')).toEqual({ x: 20, y: 20 });
    expect(await pos('b')).toEqual({ x: 300, y: 20 });
    expect(await win.evaluate(() => state.notes.find((n) => n.id === 'a').w)).toBe(oversizedWidth);
    // 可见冲突提示（本地化，含「一键整理」）
    await expect(win.locator('#toast')).toContainText('一键整理');
    // 原快照保持未变
    expect(await win.evaluate(() => JSON.stringify(state.settings.orderLayouts))).toBe(snapBefore);
    // 一键整理：按当前尺寸处理（设置组织区的 #btnArrange 在窄窗仍可见；顶栏 #btnQuickArrange 在 640 以图标直达）
    await win.locator('#btnArrange').click();
    await win.locator('#btnCloseSettings').click();
    await win.waitForTimeout(150);
    const r = await win.evaluate(() => {
      const maxX = canvasMaxX();
      const margin = (typeof LAYOUT !== 'undefined' ? LAYOUT.margin : 20);
      const gap = (typeof LAYOUT !== 'undefined' ? LAYOUT.gap : 18);
      const a = state.notes.find((n) => n.id === 'a'), b = state.notes.find((n) => n.id === 'b');
      return {
        maxX, margin, gap,
        a: { x: a.positionAll.x, y: a.positionAll.y, w: a.w, h: a.h },
        b: { x: b.positionAll.x, y: b.positionAll.y, w: b.w, h: b.h }
      };
    });
    // 普通卡 b 在可用宽内；超大 a 在左边界且位于普通卡下方（间距为实际 LAYOUT.gap）；尺寸不变
    expect(r.b.x + r.b.w).toBeLessThanOrEqual(r.maxX - r.margin + 1);
    expect(r.a.x).toBe(r.margin);
    expect(r.a.y).toBeGreaterThanOrEqual(r.b.y + r.b.h + r.gap);
    expect({ a: r.a.w, b: r.b.w }).toEqual({ a: oversizedWidth, b: 240 });
    // 无重叠
    expect((r.a.x < r.b.x + r.b.w) && (r.a.x + r.a.w > r.b.x) && (r.a.y < r.b.y + r.b.h) && (r.a.y + r.a.h > r.b.y)).toBe(false);
  } finally { await closeApp(ctx); }
});

test('UX-30D undo/redo layout chain: save changes mode+snapshot, undo restores, redo exact, arrange/restore undoable', async () => {
  const mk = (id, x, y) => ({
    id, title: id, content: 'c' + id, type: 'note', items: [], images: [], files: [], tables: [],
    color: '#93f1ce', textColor: null, groupId: null, pinned: false, desktopPin: false, reminder: null,
    x, y, positionAll: { x, y }, w: 240, h: 200, z: 1, createdAt: 1000 + x, updatedAt: 1000 + x
  });
  const seed = {
    version: 2,
    settings: { viewMode: 'board', sortMode: 'updated', lastSeenVersion: EXPECTED_VERSION, orderLayouts: { _all: { a: { x: 33, y: 44 } } } },
    groups: [], trash: [],
    notes: [mk('a', 200, 200), mk('b', 700, 100)]
  };
  const ctx = await openApp({ seed });
  try {
    const win = ctx.win;
    await ctx.electronApp.evaluate(({ BrowserWindow }) => { const w = BrowserWindow.getAllWindows().find((x) => x.webContents.getURL().includes('renderer/index.html')); w.setBounds({ width: 1300, height: 780 }); });
    await win.waitForTimeout(200);
    await expect(win.locator('#noteCount')).toHaveText('2');
    const hist = () => win.evaluate(() => ({ u: UndoHistory.stacks().undoStack.length, r: UndoHistory.stacks().redoStack.length }));
    const mode = () => win.evaluate(() => state.settings.sortMode);
    const sortModeUi = () => win.locator('#sortMode').inputValue();
    const layouts = () => win.evaluate(() => JSON.stringify(state.settings.orderLayouts));
    const pos = (id) => win.evaluate((i) => ({ ...state.notes.find((n) => n.id === i).positionAll }), id);
    const otherBefore = await win.evaluate(() => ({ theme: state.settings.themeId, zoom: state.settings.boardZoom }));

    // 1) 保存排序（updated -> custom，含快照）
    const layoutsBefore = await layouts();
    const h0 = await hist();
    await clickLayoutAction(win, 'btnSaveOrder');
    expect(await mode()).toBe('custom');
    const layoutsCustom = await layouts();
    expect(layoutsCustom).not.toBe(layoutsBefore);
    expect(await hist()).toEqual({ u: h0.u + 1, r: 0 });
    // 撤销：恢复 updated 模式、**精确旧布局 map**、并同步排序设置 UI；redo 有项
    await win.locator('#btnUndo').click();
    expect(await mode()).toBe('updated');
    expect(await layouts()).toBe(layoutsBefore);
    expect(await hist()).toEqual({ u: h0.u, r: 1 });
    // 重做：恢复 custom 与精确快照
    await win.locator('#btnRedo').click();
    expect(await mode()).toBe('custom');
    expect(await layouts()).toBe(layoutsCustom);
    expect(await hist()).toEqual({ u: h0.u + 1, r: 0 });

    // 2) 整理：坐标改变 + 一个历史项；撤销恢复旧坐标、重做精确
    const before = { a: await pos('a'), b: await pos('b') };
    const hArrange = await hist();
    await win.locator('#btnQuickArrange').click();
    const arranged = { a: await pos('a'), b: await pos('b') };
    expect(await hist()).toEqual({ u: hArrange.u + 1, r: 0 });
    await win.locator('#btnUndo').click();
    expect({ a: await pos('a'), b: await pos('b') }).toEqual(before);
    await win.locator('#btnRedo').click();
    expect({ a: await pos('a'), b: await pos('b') }).toEqual(arranged);

    // 3) 重复无变化：当前已就位，保存一次「已 arranged 的布局快照」后撤销该保存（坐标仍 arranged，redo 含该保存）
    await clickLayoutAction(win, 'btnSaveOrder');
    const savedArrangedLayouts = await layouts();
    await win.locator('#btnUndo').click();
    // 坐标依旧 arranged（保存不改坐标）；redo 可重放该保存
    expect({ a: await pos('a'), b: await pos('b') }).toEqual(arranged);
    const hNoop = await hist();
    expect(hNoop.r).toBeGreaterThanOrEqual(1);
    // 现在重复整理（真正无变化）→ 历史/redo 不变
    await win.locator('#btnQuickArrange').click();
    expect(await hist()).toEqual(hNoop);
    // redo 该保存 → 快照 map 恢复为 arranged 保存值
    await win.locator('#btnRedo').click();
    expect(await layouts()).toBe(savedArrangedLayouts);

    // 4) 显式恢复：移动后恢复保存坐标，可撤销/重做；重复（无变化）不入栈
    await clickLayoutAction(win, 'btnSaveOrder');
    const saved = { a: await pos('a'), b: await pos('b') };
    await win.evaluate(() => { setEffPos(state.notes.find((n) => n.id === 'a'), 900, 900); renderAll(); });
    const moved = await pos('a');
    await win.locator('#btnSettings').click();
    await win.locator('.sp-nav-item[data-tab="data"]').click();
    const hRestore = await hist();
    await win.locator('#btnRestoreLayout').click();
    expect(await pos('a')).toEqual(saved.a);
    expect(await hist()).toEqual({ u: hRestore.u + 1, r: 0 });
    await win.locator('#btnCloseSettings').click();
    await win.locator('#btnUndo').click();
    expect(await pos('a')).toEqual(moved);
    await win.locator('#btnRedo').click();
    expect(await pos('a')).toEqual(saved.a);
    // 重复显式恢复（位置已等于保存值）→ 无历史增长
    await win.locator('#btnSettings').click();
    await win.locator('.sp-nav-item[data-tab="data"]').click();
    const hRepeatRestore = await hist();
    await win.locator('#btnRestoreLayout').click();
    expect(await hist()).toEqual(hRepeatRestore);
    await win.locator('#btnCloseSettings').click();
    // 排序设置 UI 与真实模式一致 + 无关设置未被快照改回
    expect(await sortModeUi()).toBe(await mode());
    expect(await win.evaluate(() => ({ theme: state.settings.themeId, zoom: state.settings.boardZoom }))).toEqual(otherBefore);
  } finally { await closeApp(ctx); }
});

test('UX-30D group scope: arrange/save x,y vs positionAll independent; zero query/no-target does not grow history', async () => {
  const mk = (id, groupId, x, y) => ({
    id, title: id, content: 'c' + id, type: 'note', items: [], images: [], files: [], tables: [],
    color: '#93f1ce', textColor: null, groupId, pinned: false, desktopPin: false, reminder: null,
    x, y, positionAll: { x, y }, w: 240, h: 200, z: 1, createdAt: 1000 + x, updatedAt: 1000 + x
  });
  const seed = {
    version: 2,
    settings: { viewMode: 'board', sortMode: 'updated', lastSeenVersion: EXPECTED_VERSION },
    groups: [{ id: 'g1', name: 'G1' }], trash: [],
    notes: [mk('a', 'g1', 40, 40), mk('b', 'g1', 300, 40), mk('c', null, 600, 40)]
  };
  const ctx = await openApp({ seed });
  try {
    const win = ctx.win;
    await ctx.electronApp.evaluate(({ BrowserWindow }) => { const w = BrowserWindow.getAllWindows().find((x) => x.webContents.getURL().includes('renderer/index.html')); w.setBounds({ width: 1300, height: 780 }); });
    await win.waitForTimeout(200);
    await expect(win.locator('#noteCount')).toHaveText('3');
    const paOf = (id) => win.evaluate((i) => ({ ...state.notes.find((n) => n.id === i).positionAll }), id);
    const xyOf = (id) => win.evaluate((i) => { const n = state.notes.find((x) => x.id === i); return { x: n.x, y: n.y }; }, id);
    const hist = () => win.evaluate(() => ({ u: UndoHistory.stacks().undoStack.length, r: UndoHistory.stacks().redoStack.length }));
    const base = { a: await paOf('a'), b: await paOf('b'), c: await paOf('c'), aXY: await xyOf('a'), bXY: await xyOf('b') };
    // 通过真实分组 chip 进入 g1
    await win.locator('#groupChips .chip', { hasText: 'G1' }).click();
    await expect(win.locator('#board .note')).toHaveCount(2);
    // 整理：只改分组作用域 x/y；位置(positionAll)全部自基准不变
    const h0 = await hist();
    await win.locator('#btnQuickArrange').click();
    expect(await hist()).toEqual({ u: h0.u + 1, r: 0 });
    expect(await paOf('a')).toEqual(base.a);
    expect(await paOf('b')).toEqual(base.b);
    expect(await paOf('c')).toEqual(base.c);
    // a/b 的 x/y 确实被整理改变
    const arrangedXY = { a: await xyOf('a'), b: await xyOf('b') };
    expect(arrangedXY).not.toEqual({ a: base.aXY, b: base.bXY });
    // 撤销恢复分组 x/y；重做重放
    await win.locator('#btnUndo').click();
    expect(await xyOf('a')).toEqual(base.aXY);
    expect(await xyOf('b')).toEqual(base.bXY);
    await win.locator('#btnRedo').click();
    expect(await xyOf('a')).toEqual(arrangedXY.a);
    expect(await xyOf('b')).toEqual(arrangedXY.b);
    // 保存（分组作用域）：仅动组内顺序/快照作用域；撤销后 positionAll 仍自基准不变
    await clickLayoutAction(win, 'btnSaveOrder');
    await win.locator('#btnUndo').click();
    expect(await paOf('a')).toEqual(base.a);
    expect(await paOf('b')).toEqual(base.b);
    expect(await paOf('c')).toEqual(base.c);
    // 零结果：普通点击 btnQuickArrange / btnSaveOrder，历史(含 redo)完全不变
    await win.locator('#searchInput').fill('zzz-nothing');
    await expect(win.locator('#board .note')).toHaveCount(0);
    const hZero = await hist();
    await win.locator('#btnQuickArrange').click();
    await clickLayoutAction(win, 'btnSaveOrder');
    await win.waitForTimeout(150);
    expect(await hist()).toEqual(hZero);
    // 清空查询、无作用域快照 -> 恢复按钮禁用；内部 restore 返回 false 且历史不变
    await win.locator('#searchInput').fill('');
    await win.evaluate(() => { state.settings.orderLayouts = {}; renderAll(); });
    await win.locator('#btnSettings').click();
    await win.locator('.sp-nav-item[data-tab="data"]').click();
    await expect(win.locator('#btnRestoreLayout')).toBeDisabled();
    const hNoTarget = await hist();
    expect(await win.evaluate(() => restoreSavedLayout())).toBe(false);
    expect(await hist()).toEqual(hNoTarget);
    await win.locator('#btnCloseSettings').click();
  } finally { await closeApp(ctx); }
});

// —— 指针拖拽重排：备忘录 / 文档视图用 pointer 事件（支持边拖边滚，替代原生 HTML5 DnD）——
test('备忘录视图：拖动把手(指针)重排便签顺序', async () => {
  test.setTimeout(120_000);   // 真实鼠标拖动，无 GPU 沙箱下易超时（详见批量拖动用例注释）
  const now = Date.now();
  const mk = (id, title, x, y) => ({
    id, title, content: '内容' + id, type: 'note', items: [], images: [], files: [], tables: [],
    color: '#93f1ce', textColor: null, groupId: null, pinned: false, desktopPin: false, reminder: null,
    x, y, positionAll: { x, y }, w: 240, h: 200, z: 1, createdAt: 1000 + x, updatedAt: 1000 + x
  });
  const seed = {
    version: 2,
    settings: { viewMode: 'board', sortMode: 'custom', noteOrder: ['a', 'b', 'c'] },
    groups: [], trash: [],
    notes: [mk('a', 'A', 20, 20), mk('b', 'B', 280, 20), mk('c', 'C', 540, 20)]
  };
  const ctx = await openApp({ seed });
  try {
    await expect(ctx.win.locator('#noteCount')).toHaveText('3');
    await ctx.win.locator('#viewMemo').click({ force: true });
    const memoDom = () => ctx.win.evaluate(() => Array.from(document.querySelectorAll('#memoList .memo-row')).map((r) => r.dataset.id));
    await expect.poll(memoDom).toEqual(['a', 'b', 'c']);
    // 把 a 的把手拖到 c 的底部（插入到末尾）
    const grip = ctx.win.locator('.memo-row[data-id="a"] .memo-grip');
    const cBox = await ctx.win.locator('.memo-row[data-id="c"]').boundingBox();
    const g = await grip.boundingBox();
    await ctx.win.mouse.move(g.x + g.width / 2, g.y + g.height / 2);
    await ctx.win.mouse.down();
    await ctx.win.mouse.move(g.x + g.width / 2, cBox.y + cBox.height - 4, { steps: 10 });
    await ctx.win.mouse.up();
    await expect.poll(memoDom).toEqual(['b', 'c', 'a']);
  } finally {
    await closeApp(ctx);
  }
});

test('文档视图：拖动选择项(指针)重排便签顺序', async () => {
  test.setTimeout(120_000);   // 真实鼠标拖动，无 GPU 沙箱下易超时（详见批量拖动用例注释）
  const now = Date.now();
  const mk = (id, title, x, y) => ({
    id, title, content: '内容' + id, type: 'note', items: [], images: [], files: [], tables: [],
    color: '#93f1ce', textColor: null, groupId: null, pinned: false, desktopPin: false, reminder: null,
    x, y, positionAll: { x, y }, w: 240, h: 200, z: 1, createdAt: 1000 + x, updatedAt: 1000 + x
  });
  const seed = {
    version: 2,
    settings: { viewMode: 'board', sortMode: 'custom', noteOrder: ['a', 'b', 'c'] },
    groups: [], trash: [],
    notes: [mk('a', 'A', 20, 20), mk('b', 'B', 280, 20), mk('c', 'C', 540, 20)]
  };
  const ctx = await openApp({ seed });
  try {
    await expect(ctx.win.locator('#noteCount')).toHaveText('3');
    await stableClick(ctx.win.locator('#viewDoc'));
    const docDom = () => ctx.win.evaluate(() => Array.from(document.querySelectorAll('.doc-pick-item')).map((r) => r.dataset.id));
    await expect.poll(docDom).toEqual(['a', 'b', 'c']);
    // 把 a 拖到 c 的底部（插入到末尾）
    const first = ctx.win.locator('.doc-pick-item[data-id="a"]');
    const cItem = ctx.win.locator('.doc-pick-item[data-id="c"]');
    const fb = await first.boundingBox();
    const cBox = await cItem.boundingBox();
    await ctx.win.mouse.move(fb.x + fb.width / 2, fb.y + fb.height / 2);
    await ctx.win.mouse.down();
    await ctx.win.mouse.move(fb.x + fb.width / 2, cBox.y + cBox.height - 4, { steps: 10 });
    await ctx.win.mouse.up();
    await expect.poll(docDom).toEqual(['b', 'c', 'a']);
  } finally {
    await closeApp(ctx);
  }
});
