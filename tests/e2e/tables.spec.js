const { test, expect } = require('@playwright/test');
const { path, EXPECTED_VERSION, openApp, closeApp } = require('./app-fixture.js');

test('TABLE-01 斜线表头长文本按正确象限布局，不越出单元格/对角线（板+独立窗）', async () => {
  const now = Date.now();
  const cjk = '甲'.repeat(60), ascii = 'B'.repeat(80);
  const tables = [
    { id: 't1', rows: 1, cols: 1, cells: [['']], merges: [], diagonals: [{ r: 0, c: 0, dir: 'tlbr', t1: cjk, t2: ascii, tColor: '#334', tSize: 24 }], borderWidth: 2, borderColor: '#888' },
    { id: 't2', rows: 1, cols: 1, cells: [['']], merges: [], diagonals: [{ r: 0, c: 0, dir: 'trbl', t1: ascii + '\n' + '换行', t2: cjk, tSize: 24 }] }
  ];
  const mkNote = (id, pin) => ({
    id, title: '斜线', content: '[[table:t1]][[table:t2]]', type: 'note', items: [], images: [], files: [], tables,
    color: '#93f1ce', textColor: null, groupId: null, pinned: false, desktopPin: !!pin, reminder: null,
    x: 20, y: 20, positionAll: { x: 20, y: 20 }, w: 260, h: 220, z: 1, createdAt: now, updatedAt: now
  });
  const seed = {
    version: 2, settings: { viewMode: 'board', lastSeenVersion: EXPECTED_VERSION }, groups: [], trash: [],
    notes: [mkNote('diag-main', false), mkNote('diag-pin', true)]
  };
  const ctx = await openApp({ seed });
  try {
    // 逐标签用「矩形四角」相对 TD 归一化判断对角线半平面；象限用几何中点判断；等行高用 gridTemplateRows。
    const check = (page) => page.evaluate(() => {
      const out = [];
      document.querySelectorAll('td.diag').forEach((td) => {
        const t = td.getBoundingClientRect();
        const dir = td.classList.contains('diag-trbl') ? 'trbl' : 'tlbr';
        const gridRows = getComputedStyle(td.querySelector('.diag-box')).gridTemplateRows.split(/\s+/).map(parseFloat).filter((n) => !isNaN(n));
        [['.tbl-t1', 't1'], ['.tbl-t2', 't2']].forEach(([sel, name]) => {
          const el = td.querySelector(sel);
          const r = el.getBoundingClientRect();
          const isT1 = name === 't1';
          const inCell = r.left >= t.left - 0.5 && r.right <= t.right + 0.5 && r.top >= t.top - 0.5 && r.bottom <= t.bottom + 0.5;
          // 四角归一化（相对 TD 宽高），逐角验证在与对角线正确的一侧，容差 0.03
          const corners = [[r.left, r.top], [r.right, r.top], [r.left, r.bottom], [r.right, r.bottom]].map(([x, y]) => [ (x - t.left) / t.width, (y - t.top) / t.height ]);
          const TOL = 0.03;
          // tlbr 对角线 y=x；trbl 对角线 y=1-x。t1 在上侧，t2 在下侧；四角都必须满足。
          const allAbove = corners.every(([x, y]) => (dir === 'tlbr' ? y <= x + TOL : y <= 1 - x + TOL));
          const allBelow = corners.every(([x, y]) => (dir === 'tlbr' ? y >= x - TOL : y >= 1 - x - TOL));
          const sideOK = isT1 ? allAbove : allBelow;
          // 象限：几何中点属于预期半区（t1 上行；tlbr t2 左列 / trbl t2 右列）
          const midX = (r.left + r.right) / 2, midY = (r.top + r.bottom) / 2;
          const topHalf = midY < (t.top + t.bottom) / 2;
          const leftHalf = midX < (t.left + t.right) / 2;
          const expectedLeft = isT1 ? (dir === 'trbl') : (dir === 'tlbr');
          const quadOK = (topHalf === isT1) && (leftHalf === expectedLeft);
          out.push({ dir, name, inCell, quadOK, sideOK, rowsEqual: gridRows.length === 2 && Math.abs(gridRows[0] - gridRows[1]) < 1.5, gridRows });
        });
      });
      return out;
    });

    const main = await check(ctx.win);
    expect(main.length).toBe(4);
    main.forEach((x) => { expect(x.inCell, JSON.stringify(x)).toBe(true); expect(x.quadOK, JSON.stringify(x)).toBe(true); expect(x.sideOK, JSON.stringify(x)).toBe(true); });
    expect(main.every((x) => x.rowsEqual)).toBe(true);
    await ctx.win.screenshot({ path: test.info().outputPath('table01-main.png') });

    // 180 与 360 宽度下仍不越界（真实渲染路径，临时固定容器宽度）
    const atWidth = (page, w) => page.evaluate((width) => {
      const host = document.getElementById('t01-host') || (() => { const d = document.createElement('div'); d.id = 't01-host'; document.body.appendChild(d); return d; })();
      host.style.width = width + 'px';
      host.innerHTML = renderRichContent('[[table:t1]][[table:t2]]', state.notes.find((n) => n.id === 'diag-main'));
      const bad = [];
      document.querySelectorAll('#t01-host td.diag').forEach((td) => {
        const t = td.getBoundingClientRect();
        td.querySelectorAll('.tbl-t1,.tbl-t2').forEach((el) => { const r = el.getBoundingClientRect(); if (r.left < t.left - 0.5 || r.right > t.right + 0.5 || r.top < t.top - 0.5 || r.bottom > t.bottom + 0.5) bad.push(el.textContent.slice(0, 4)); });
      });
      return bad;
    }, w);
    expect(await atWidth(ctx.win, 180)).toEqual([]);
    expect(await atWidth(ctx.win, 360)).toEqual([]);
    await ctx.win.evaluate(() => { const h = document.getElementById('t01-host'); if (h) h.remove(); });

    // 独立窗：同 markup/CSS（钉桌便签）
    await expect.poll(async () => (await ctx.electronApp.windows()).filter((w) => w.url().includes('note.html')).length).toBe(1);
    const noteWin = (await ctx.electronApp.windows()).find((w) => w.url().includes('note.html'));
    await expect.poll(() => noteWin.locator('td.diag').count()).toBe(2);
    const det = await check(noteWin);
    expect(det.length).toBe(4);
    det.forEach((x) => { expect(x.inCell, JSON.stringify(x)).toBe(true); expect(x.quadOK, JSON.stringify(x)).toBe(true); expect(x.sideOK, JSON.stringify(x)).toBe(true); });
    expect(det.every((x) => x.rowsEqual)).toBe(true);
    await noteWin.screenshot({ path: test.info().outputPath('table01-detached.png') });
  } finally { await closeApp(ctx); }
});

test('TABLE-02 对角线工具栏/对话框：始终打开预填、Esc/取消无写入、应用保留、移除仅删斜线', async () => {
  const now = Date.now();
  const tables = [{ id: 't1', rows: 2, cols: 2, cells: [['A', 'B'], ['C', 'D']], merges: [], diagonals: [{ r: 0, c: 0, dir: 'tlbr', t1: '左上文本', t2: '右下文本', tColor: '#445566', tSize: 12 }], borderWidth: 2, borderColor: '#888' }];
  const seed = {
    version: 2, settings: { viewMode: 'board', lastSeenVersion: EXPECTED_VERSION, language: 'en' }, groups: [], trash: [],
    notes: [{ id: 'tbl2', title: '表格', content: '[[table:t1]]', type: 'note', items: [], images: [], files: [], tables,
      color: '#93f1ce', textColor: null, groupId: null, pinned: false, desktopPin: false, reminder: null,
      x: 20, y: 20, positionAll: { x: 20, y: 20 }, w: 300, h: 240, z: 1, createdAt: now, updatedAt: now }]
  };
  const ctx = await openApp({ seed });
  try {
    const snap = () => ctx.win.evaluate(() => JSON.stringify(state.notes[0].tables[0].diagonals));
    const tdOf = (r, c) => ctx.win.locator(`#board td[data-r="${r}"][data-c="${c}"]`).first();

    // 选中已有斜线单元格（普通点击）-> 工具栏按钮英文可见短标签 + 禁用/启用状态
    await tdOf(0, 0).click();
    await expect(ctx.win.locator('.table-toolbar')).toBeVisible();
    const labels = await ctx.win.evaluate(() => Array.from(document.querySelectorAll('.table-toolbar button')).map((b) => b.textContent));
    expect(labels.join('|')).not.toMatch(/[\u4e00-\u9fff]/); // 英文无中文残留
    expect(labels).toContain('+Row');
    await expect(ctx.win.locator('.table-toolbar button[aria-label="Merge cells"]')).toBeDisabled(); // 无框选

    const before = await snap();
    // 点击「斜线」：已有斜线时应打开编辑器（预填），不得直接移除
    await ctx.win.locator('.table-toolbar button[aria-label="Diagonal line"]').click();
    await expect(ctx.win.locator('.diag-editor-modal')).toBeVisible();
    await expect(ctx.win.locator('.diag-editor-modal')).toHaveAttribute('aria-modal', 'true');
    await expect(ctx.win.locator('#diagT1')).toHaveValue('左上文本');
    await expect(ctx.win.locator('#diagT2')).toHaveValue('右下文本');
    expect(await ctx.win.evaluate(() => document.activeElement && document.activeElement.id)).toBe('diagT1'); // 初始焦点
    expect(await snap()).toBe(before); // 打开未写入

    // Esc 取消：无写入，且不触发背景快捷键
    await ctx.win.keyboard.press('Escape');
    await expect(ctx.win.locator('.diag-editor-modal')).toHaveCount(0);
    expect(await snap()).toBe(before);

    // 打开 -> 应用：保留完整文本/方向
    await ctx.win.locator('.table-toolbar button[aria-label="Diagonal line"]').click();
    await ctx.win.locator('#diagT1').fill('改后左上');
    await ctx.win.locator('#diagOk').click();
    await expect(ctx.win.locator('.diag-editor-modal')).toHaveCount(0);
    expect(await ctx.win.evaluate(() => state.notes[0].tables[0].diagonals[0])).toMatchObject({ t1: '改后左上', t2: '右下文本', dir: 'tlbr' });

    // 移除：仅删斜线，保留单元格内容
    await tdOf(0, 0).click();
    await ctx.win.locator('.table-toolbar button[aria-label="Diagonal line"]').click();
    await ctx.win.locator('#diagRemove').click();
    expect(await ctx.win.evaluate(() => state.notes[0].tables[0].diagonals.length)).toBe(0);
    expect(await ctx.win.evaluate(() => state.notes[0].tables[0].cells[0][0])).toBe('A');

    // 无斜线时 Remove 禁用
    await tdOf(0, 1).click();
    await ctx.win.locator('.table-toolbar button[aria-label="Diagonal line"]').click();
    await expect(ctx.win.locator('#diagRemove')).toBeDisabled();
    await ctx.win.locator('#diagCancel').click();

    // 合并单元格（框选 2x2）后：拆分可用、斜线禁用（锚点已合并）
    const b = ctx.win.locator('#board td[data-r="0"][data-c="0"]').first();
    const box = await b.boundingBox();
    await ctx.win.mouse.move(box.x + 4, box.y + 4);
    await ctx.win.mouse.down();
    await ctx.win.mouse.move(box.x + 60, box.y + 40, { steps: 4 });
    await ctx.win.mouse.up();
    await expect(ctx.win.locator('.table-toolbar button[aria-label="Merge cells"]')).toBeEnabled();
    await ctx.win.locator('.table-toolbar button[aria-label="Merge cells"]').click();
    await expect.poll(() => ctx.win.evaluate(() => (state.notes[0].tables[0].merges || []).length)).toBe(1);
    await ctx.win.waitForTimeout(250); // 越过框选后的点击抑制窗口
    await tdOf(0, 0).click();
    await expect(ctx.win.locator('.table-toolbar button[aria-label="Split cell"]')).toBeEnabled();
    await expect(ctx.win.locator('.table-toolbar button[aria-label="Diagonal line"]')).toBeDisabled();

    // Tab 循环停留在对话框内（此时 (0,0) 已合并，(1,0) 被覆盖 -> 用未合并的 (1,1)）
    await tdOf(1, 1).click();
    await ctx.win.locator('.table-toolbar button[aria-label="Diagonal line"]').click();
    for (let i = 0; i < 6; i++) await ctx.win.keyboard.press('Tab');
    expect(await ctx.win.evaluate(() => !!document.activeElement.closest('.diag-editor-modal'))).toBe(true);
    await ctx.win.keyboard.press('Escape');
    await expect(ctx.win.locator('.diag-editor-modal')).toHaveCount(0);
    // 焦点归还给打开者（斜线工具栏按钮）或表格块
    expect(await ctx.win.evaluate(() => {
      const el = document.activeElement;
      return !!(el && (el.closest('.note-table-block') || el.closest('.table-toolbar') || el.classList.contains('table-toolbar')));
    })).toBe(true);
  } finally { await closeApp(ctx); }
});

test('TABLE-02 独立窗对角线对话框：初始焦点/Tab 循环/Esc 无写入/应用与移除', async () => {
  const now = Date.now();
  const tables = [{ id: 't1', rows: 2, cols: 2, cells: [['A', 'B'], ['C', 'D']], merges: [], diagonals: [{ r: 0, c: 0, dir: 'trbl', t1: 'T1原文', t2: 'T2原文', tColor: '#334455', tSize: 14 }], borderWidth: 2, borderColor: '#888' }];
  const seed = {
    version: 2, settings: { viewMode: 'board', lastSeenVersion: EXPECTED_VERSION, language: 'en' }, groups: [], trash: [],
    notes: [{ id: 'tbl2d', title: '表格', content: '[[table:t1]]', type: 'note', items: [], images: [], files: [], tables,
      color: '#93f1ce', textColor: null, groupId: null, pinned: false, desktopPin: true, reminder: null,
      x: 20, y: 20, positionAll: { x: 20, y: 20 }, w: 300, h: 240, z: 1, createdAt: now, updatedAt: now }]
  };
  const ctx = await openApp({ seed });
  try {
    await expect.poll(async () => (await ctx.electronApp.windows()).filter((w) => w.url().includes('note.html')).length).toBe(1);
    const noteWin = (await ctx.electronApp.windows()).find((w) => w.url().includes('note.html'));
    await noteWin.waitForLoadState('domcontentloaded');
    const diag = () => noteWin.evaluate(() => JSON.stringify(note.tables[0].diagonals));

    await noteWin.locator('td[data-r="0"][data-c="0"]').first().click();
    await expect(noteWin.locator('.table-toolbar')).toBeVisible();
    const before = await diag();
    await noteWin.locator('.table-toolbar button[aria-label="Diagonal line"]').click();
    await expect(noteWin.locator('.diag-editor-modal')).toBeVisible();
    await expect(noteWin.locator('#diagT1')).toHaveValue('T1原文');
    expect(await noteWin.evaluate(() => document.activeElement && document.activeElement.id)).toBe('diagT1');
    expect(await diag()).toBe(before);

    for (let i = 0; i < 6; i++) await noteWin.keyboard.press('Tab');
    expect(await noteWin.evaluate(() => !!document.activeElement.closest('.diag-editor-modal'))).toBe(true);
    await noteWin.keyboard.press('Escape');
    await expect(noteWin.locator('.diag-editor-modal')).toHaveCount(0);
    expect(await diag()).toBe(before);

    await noteWin.locator('td[data-r="0"][data-c="0"]').first().click();
    await noteWin.locator('.table-toolbar button[aria-label="Diagonal line"]').click();
    await noteWin.locator('#diagT1').fill('新 T1 文本');
    await noteWin.locator('#diagOk').click();
    expect(await noteWin.evaluate(() => note.tables[0].diagonals[0])).toMatchObject({ t1: '新 T1 文本', dir: 'trbl' });
    await noteWin.locator('td[data-r="0"][data-c="0"]').first().click();
    await noteWin.locator('.table-toolbar button[aria-label="Diagonal line"]').click();
    await noteWin.locator('#diagRemove').click();
    expect(await noteWin.evaluate(() => note.tables[0].diagonals.length)).toBe(0);
    expect(await noteWin.evaluate(() => note.tables[0].cells[0][0])).toBe('A');

    // 打开模态覆盖层时：工具栏按钮中心处 elementFromPoint 不得命中工具栏（不可穿越点击）
    await noteWin.locator('td[data-r="0"][data-c="1"]').first().click();
    await noteWin.locator('.table-toolbar button[aria-label="Diagonal line"]').click();
    await expect(noteWin.locator('.diag-editor-modal')).toBeVisible();
    const hit = await noteWin.evaluate(() => {
      const btn = document.querySelector('.table-toolbar button');
      if (!btn) return 'no-toolbar';
      const r = btn.getBoundingClientRect();
      const el = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      return el ? (el.closest('.table-toolbar') ? 'toolbar' : 'overlay-or-other') : 'none';
    });
    expect(hit).toBe('overlay-or-other');
    await noteWin.keyboard.press('Escape');
    await expect(noteWin.locator('.diag-editor-modal')).toHaveCount(0);

    // 结构变更后按钮可用性立即刷新：2x2 选中格删行 -> 仅剩 1 行 -> 删行禁用；再加行并重选 -> 启用
    await noteWin.locator('td[data-r="0"][data-c="1"]').first().click();
    await expect(noteWin.locator('.table-toolbar button[aria-label="Delete row"]')).toBeEnabled();
    await noteWin.locator('.table-toolbar button[aria-label="Delete row"]').click();
    await expect.poll(() => noteWin.evaluate(() => note.tables[0].rows)).toBe(1);
    await noteWin.locator('td[data-r="0"][data-c="0"]').first().click();
    await expect(noteWin.locator('.table-toolbar button[aria-label="Delete row"]')).toBeDisabled();
    await noteWin.locator('.table-toolbar button[aria-label="Add row"]').click();
    await expect.poll(() => noteWin.evaluate(() => note.tables[0].rows)).toBe(2);
    await noteWin.locator('td[data-r="1"][data-c="0"]').first().click();
    await expect(noteWin.locator('.table-toolbar button[aria-label="Delete row"]')).toBeEnabled();

    // 钉窗默认窄宽：工具栏换行可读、禁用态可见
    await noteWin.screenshot({ path: test.info().outputPath('table02-detached-toolbar.png') });
  } finally { await closeApp(ctx); }
});
