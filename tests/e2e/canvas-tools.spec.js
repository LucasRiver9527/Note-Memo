const { test, expect } = require('@playwright/test');
const { path, fs, openApp, closeApp, searchViewSeed, v128Note } = require('./app-fixture.js');

test('关联便签数据：回收站、撤销重做、JSON 备份和重启', async () => {
  const seed = searchViewSeed();
  const [source, target] = seed.notes;
  const sourceId = source.id;
  const targetId = target.id;
  const links = [{ targetId, label: '项目参考' }];
  source.links = links;
  const ctx = await openApp({ seed });
  let reopened;
  try {
    const { win } = ctx;
    const readLinks = () => win.evaluate(id => state.notes.find(note => note.id === id)?.links, sourceId);
    await win.evaluate(id => deleteNote(id), targetId);
    expect(await readLinks()).toEqual(links);
    expect(await win.evaluate(id => state.trash.some(entry => entry.note.id === id), targetId)).toBe(true);
    await win.evaluate(() => undo());
    await expect(win.locator('#board .note[data-id="' + targetId + '"]')).toBeVisible();
    await win.evaluate(() => redo());
    await expect(win.locator('#board .note[data-id="' + targetId + '"]')).toHaveCount(0);
    expect(await readLinks()).toEqual(links);
    const backup = await win.evaluate(() => window.api.backupExport(state, null));
    expect(backup.ok).toBe(true);
    await ctx.electronApp.evaluate(({ dialog }, file) => {
      dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [file] });
    }, backup.path);
    const imported = await win.evaluate(async id => {
      const result = await window.api.importData();
      return result.ok ? migrateData(result.data).notes.find(note => note.id === id)?.links : null;
    }, sourceId);
    expect(imported).toEqual(links);
    await win.evaluate(id => restoreTrashItem(id), targetId);
    expect(await readLinks()).toEqual(links);
    expect(await win.evaluate(() => saveNow())).toBe(true);
    await ctx.electronApp.close();
    reopened = await openApp({ userDataDir: ctx.userDataDir });
    const restored = reopened.win;
    expect(await restored.evaluate(id => state.notes.find(note => note.id === id)?.links, sourceId)).toEqual(links);
    await restored.evaluate(id => { deleteNote(id); deleteTrashItem(id); }, targetId);
    expect(await restored.evaluate(id => state.notes.find(note => note.id === id)?.links, sourceId)).toBeUndefined();
  } finally {
    if (reopened) await closeApp(reopened);
    else await closeApp(ctx);
  }
});

test('画布关联：侧栏按需进入、预览吸附、拖动跟随并按筛选隐藏连线', async () => {
  const seed = searchViewSeed();
  seed.notes = seed.notes.slice(0, 2);
  seed.notes[1].x = 385; seed.notes[1].y = 110; seed.notes[1].positionAll = { x: 385, y: 110 };
  const ctx = await openApp({ seed });
  const { win } = ctx;
  try {
    const source = win.locator('.note[data-id="home"]');
    const target = win.locator('.note[data-id="work"]');
    const prompt = win.locator('#canvasLinkPrompt');
    const curve = win.locator('#canvasLinks .note-link-line');
    const begin = async () => {
      await win.locator('#btnCanvasLink').click();
      await expect(prompt).toBeVisible();
    };
    await expect(prompt).toBeHidden();
    await expect(win.locator('#workspaceHeader #zoomLabel')).toHaveText('100%');
    await win.locator('#btnQuickArrange').hover();
    await expect(win.locator('#tooltip.visible')).toHaveText('一键整理');
    await win.screenshot({ path: test.info().outputPath('arrange-plain-tooltip.png') });
    await begin();
    await source.click();
    await expect(prompt).toContainText('选择目标便签');
    await target.hover();
    await expect(win.locator('#canvasLinks .link-preview')).toHaveCount(1);
    await win.screenshot({ path: test.info().outputPath('canvas-link-active.png') });
    await win.keyboard.press('Escape');
    await expect(prompt).toBeHidden();
    await expect(curve).toHaveCount(0);
    await source.locator('.note-title').click({ button: 'right' });
    await win.getByRole('button', { name: '关联便签', exact: true }).click();
    await expect(source).toHaveClass(/link-source/);
    await expect(prompt).toContainText('选择目标便签');
    await target.click();
    await expect(prompt).toBeHidden();
    await expect(curve).toHaveCount(1);
    const before = await curve.getAttribute('d');
    const grip = await target.locator('.note-grip').boundingBox();
    await win.mouse.move(grip.x + grip.width / 2, grip.y + grip.height / 2);
    await win.mouse.down();
    await win.mouse.move(grip.x + 40, grip.y + 43, { steps: 6 });
    await expect(curve).not.toHaveAttribute('d', before);
    await win.mouse.up();
    await win.locator('#searchInput').fill('生活清单');
    await expect(target).toHaveCount(0);
    await source.hover();
    await expect(curve).toHaveCount(0);
    await win.locator('#searchInput').fill('');
    await expect(target).toBeVisible();
    await source.hover();
    await expect(curve).toHaveCount(1);
  } finally { await closeApp(ctx); }
});

test('画布涂鸦：侧栏入口、笔迹归属、撤销、橡皮擦与重启', async () => {
  const seed = searchViewSeed();
  seed.notes = seed.notes.slice(0, 2);
  Object.assign(seed.notes[1], { x: 350, y: 30, positionAll: { x: 350, y: 30 } });
  const ctx = await openApp({ seed });
  const { win } = ctx;
  const host = win.locator('#board');
  const card = host.locator('.note[data-id="home"]');
  const backgroundInk = page => page.locator('#board > .canvas-ink path');
  const noteInk = page => page.locator('#board .note[data-id="home"] > .canvas-ink path');
  const tools = win.locator('#canvasInkTools');
  const draw = async (box, x, y) => {
    await win.mouse.move(box.x + x, box.y + y);
    await win.mouse.down();
    await win.mouse.move(box.x + x + 60, box.y + y, { steps: 8 });
    await win.mouse.up();
  };
  let reopened;
  try {
    await ctx.electronApp.evaluate(({ BrowserWindow }) => {
      BrowserWindow.getAllWindows()[0].setSize(1080, 720);
    });
    await expect(tools).toBeHidden();
    await win.locator('#btnCanvasDraw').click();
    await expect(tools).toBeVisible();
    const boardBox = await host.boundingBox();
    const hitId = await win.evaluate(({ x, y }) => document.elementFromPoint(x + 35, y + 330)?.id, boardBox);
    expect(hitId).toBe('board');
    await draw(boardBox, 35, 330);
    await expect(backgroundInk(win)).toHaveCount(1);

    await tools.getByRole('button', { name: '马克笔' }).click();
    await tools.getByRole('button', { name: '砖红' }).click();
    await draw(await card.boundingBox(), 42, 95);
    await expect(noteInk(win)).toHaveClass('ink-marker');
    await expect(noteInk(win)).toHaveAttribute('stroke', '#b73735');
    await expect(noteInk(win)).toHaveAttribute('stroke-width', '10');
    await win.screenshot({ path: test.info().outputPath('canvas-ink-tools.png') });

    await win.keyboard.press('Escape');
    await expect(tools).toBeHidden();
    await expect(win.locator('#btnCanvasDraw')).toBeFocused();
    const before = await noteInk(win).boundingBox();
    const grip = await card.locator('.note-grip').boundingBox();
    await win.mouse.move(grip.x + grip.width / 2, grip.y + grip.height / 2);
    await win.mouse.down();
    await win.mouse.move(grip.x + 75, grip.y + 14, { steps: 6 });
    await win.mouse.up();
    expect((await noteInk(win).boundingBox()).x).toBeGreaterThan(before.x + 25);

    const strokePath = await noteInk(win).getAttribute('d');
    await win.locator('#ctExpand').click();
    await win.locator('#btnZoomIn').click();
    await expect(win.locator('#zoomLabel')).toHaveText('110%');
    expect((await noteInk(win).boundingBox()).width).toBeGreaterThan(before.width);
    await win.locator('#btnZoomReset').click();
    await win.locator('#btnQuickArrange').click();
    await expect(noteInk(win)).toHaveAttribute('d', strokePath);
    await win.locator('#groupChips').getByRole('button', { name: '家庭' }).click();
    await expect(noteInk(win)).toHaveCount(1);
    await expect(backgroundInk(win)).toHaveCount(0);
    await win.locator('#filterbar [data-group="all"]').click();
    await expect(backgroundInk(win)).toHaveCount(1);

    await win.locator('#btnCanvasDraw').click();
    await tools.getByRole('button', { name: '橡皮擦' }).click();
    const hit = await noteInk(win).boundingBox();
    await win.mouse.click(hit.x + hit.width / 2, hit.y);
    await expect(noteInk(win)).toHaveCount(0);
    await win.keyboard.press('Control+z');
    await expect(noteInk(win)).toHaveCount(1);
    await win.keyboard.press('Control+Shift+z');
    await expect(noteInk(win)).toHaveCount(0);
    await win.keyboard.press('Control+z');

    await win.locator('#btnCanvasLink').click();
    await expect(tools).toBeHidden();
    await expect(win.locator('#canvasLinkPrompt')).toBeVisible();
    await win.keyboard.press('Escape');
    await win.locator('#viewTodo').click();
    await expect(win.locator('#canvasShortcuts')).toBeHidden();
    await win.locator('#viewBoard').click();
    await expect(win.locator('#canvasShortcuts')).toBeVisible();
    await expect(backgroundInk(win)).toHaveCount(1);
    await expect(noteInk(win)).toHaveCount(1);
    await win.evaluate(() => saveNow());

    await ctx.electronApp.close();
    reopened = await openApp({ userDataDir: ctx.userDataDir });
    await expect(backgroundInk(reopened.win)).toHaveAttribute('stroke', 'currentColor');
    await expect(noteInk(reopened.win)).toHaveAttribute('stroke', '#b73735');
    const narrowTools = reopened.win.locator('#canvasInkTools');
    await expect(narrowTools).toBeHidden();
    await reopened.electronApp.evaluate(({ BrowserWindow }) => {
      BrowserWindow.getAllWindows()[0].setSize(640, 680);
    });
    await reopened.win.evaluate(() => {
      state.settings.appearanceMode = 'dark';
      applyTheme();
    });
    await reopened.win.locator('#btnWorkspaceNav').click();
    await reopened.win.locator('#btnCanvasDraw').click();
    await expect(narrowTools).toBeVisible();
    await expect(reopened.win.locator('#filterbar')).toBeHidden();
    await expect(narrowTools.locator('[data-ink-tool="pen"]')).toBeFocused();
    await reopened.win.screenshot({ path: test.info().outputPath('canvas-ink-narrow-dark.png') });
    await reopened.win.keyboard.press('Escape');
    await expect(narrowTools).toBeHidden();
    await expect(reopened.win.locator('#btnWorkspaceNav')).toBeFocused();
  } finally {
    await closeApp(reopened || ctx);
  }
});

test('画布关联线：默认常驻，关闭后按需显示并记住选择', async () => {
  const seed = searchViewSeed();
  seed.notes = seed.notes.slice(0, 2);
  const [source, target] = seed.notes;
  source.links = [{ targetId: target.id, label: '参考' }];
  Object.assign(target, { x: 510, y: 110, positionAll: { x: 510, y: 110 } });
  const ctx = await openApp({ seed });
  const { win } = ctx;
  const line = page => page.locator('#canvasLinks .note-link-line');
  const openToggle = async page => {
    await page.locator('#board').click({ button: 'right', position: { x: 16, y: 335 } });
    return page.getByRole('button', { name: '始终显示关联线', exact: true });
  };
  let reopened;
  try {
    await expect(line(win)).toHaveCount(1);
    await win.locator('#btnSettings').click();
    await expect(line(win)).toHaveCount(0);
    await win.keyboard.press('Escape');
    await expect(line(win)).toHaveCount(1);

    const toggle = await openToggle(win);
    await expect(toggle).toHaveAttribute('aria-pressed', 'true');
    await win.screenshot({ path: test.info().outputPath('canvas-link-toggle.png') });
    await toggle.click();
    await expect(line(win)).toHaveCount(0);
    await win.locator('.note[data-id="home"]').hover();
    await expect(line(win)).toHaveCount(1);
    await win.locator('#board').hover({ position: { x: 16, y: 335 } });
    await expect(line(win)).toHaveCount(0);
    await win.evaluate(() => saveNow());

    await ctx.electronApp.close();
    reopened = await openApp({ userDataDir: ctx.userDataDir });
    const restoredToggle = await openToggle(reopened.win);
    await expect(restoredToggle).toHaveAttribute('aria-pressed', 'false');
    await expect(line(reopened.win)).toHaveCount(0);
    await restoredToggle.click();
    await expect(line(reopened.win)).toHaveCount(1);
  } finally {
    await closeApp(reopened || ctx);
  }
});

test('画布组件：键盘新建计时、拖放日历、提醒跳转和重启恢复', async () => {
  const seed = searchViewSeed();
  seed.notes = seed.notes.slice(0, 1);
  seed.notes[0].reminder = { enabled: true, fired: true, time: new Date().setHours(23, 59, 59, 999) };
  const ctx = await openApp({ seed });
  const { win } = ctx;
  let reopened;
  try {
    await ctx.electronApp.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1080, 780));
    const timerEntry = win.getByRole('button', { name: '专注计时', exact: true });
    await timerEntry.focus();
    await win.keyboard.press('Enter');
    const timer = win.locator('#board .gadget-timer');
    const display = timer.locator('.gadget-time');
    await expect(display).toHaveText('25:00');
    await expect(timer.getByRole('status')).toHaveText('待开始');
    await expect(timer.locator('progress')).toHaveJSProperty('value', 0);
    await timer.getByRole('button', { name: '25 分钟', exact: true }).click();
    const minutes = timer.getByRole('spinbutton', { name: '分钟' });
    await minutes.fill('180');
    await expect(display).toHaveText('3:00:00');
    await expect(timer.getByRole('status')).toHaveText('3 小时');
    const timerBody = timer.locator('.gadget-body');
    const bodyBox = await timerBody.boundingBox();
    const timeBox = await display.boundingBox();
    expect(timeBox.y).toBeGreaterThanOrEqual(bodyBox.y);
    await expect(timerBody).toHaveJSProperty('scrollTop', 0);
    await win.screenshot({ path: test.info().outputPath('timer-duration.png') });
    await minutes.press('Enter');
    await expect(timer.getByRole('button', { name: '3 小时', exact: true })).toBeVisible();
    await timer.getByRole('button', { name: '3 小时', exact: true }).click();
    await minutes.fill('90');
    await expect(display).toHaveText('1:30:00');
    await expect(timer.getByRole('status')).toHaveText('1 小时 30 分钟');
    await minutes.press('Escape');
    await expect(display).toHaveText('3:00:00');
    await timer.getByRole('button', { name: '3 小时', exact: true }).click();
    await minutes.fill('5');
    await timer.getByRole('button', { name: '保存', exact: true }).click();
    await expect(display).toHaveText('05:00');
    const start = timer.getByRole('button', { name: '开始' });
    const totalDuration = timer.getByRole('button', { name: '5 分钟' });
    const [startBox, durationBox, controlsBox] = await Promise.all([
      start.boundingBox(), totalDuration.boundingBox(), timer.locator('.gadget-controls').boundingBox()
    ]);
    expect(Math.abs(startBox.x + startBox.width / 2 - controlsBox.x - controlsBox.width / 2)).toBeLessThan(1);
    expect(durationBox.x).toBeGreaterThan(startBox.x + startBox.width);
    const resetBox = await timer.getByRole('button', { name: '重置' }).boundingBox();
    expect(Math.abs(resetBox.width - durationBox.width)).toBeLessThan(1);
    await start.click();
    await expect(timer.getByRole('button', { name: '暂停' })).toBeVisible();
    await expect(totalDuration).toBeVisible();
    await expect(totalDuration).toBeDisabled();
    await expect(timer.getByRole('status')).toHaveText('专注中');
    await expect.poll(() => timer.locator('progress').evaluate(el => el.value)).toBeGreaterThan(0);
    const focusNote = timer.getByRole('textbox', { name: '专注备注' });
    await expect(focusNote).toBeHidden();
    await timer.locator('.gadget-note-toggle').click();
    await expect(focusNote).toBeFocused();
    await expect(focusNote).toBeInViewport();
    await focusNote.fill('整理这一轮的计划\n写完再检查');
    await expect(timer.getByRole('status')).toHaveText('专注中');
    await win.screenshot({ path: test.info().outputPath('focus-note-workspace.png') });

    const calendarEntry = win.getByRole('button', { name: '日历', exact: true });
    await calendarEntry.hover();
    const boardBounds = await win.locator('#board').boundingBox();
    await win.mouse.down();
    await win.mouse.move(boardBounds.x + 360, boardBounds.y + 294, { steps: 12 });
    await win.mouse.move(boardBounds.x + 360, boardBounds.y + 295);
    await win.mouse.up();
    const calendar = win.locator('#board .gadget-calendar');
    await expect(calendar).toHaveCount(1);
    await expect(calendar).toHaveCSS('left', '360px');
    await expect(win.locator('#workspaceCount')).toHaveText('3 项');
    const handle = calendar.locator('.note-grip');
    await handle.hover();
    const grip = await handle.boundingBox();
    await win.mouse.down();
    await expect(calendar).toHaveClass(/dragging/);
    await win.keyboard.down('Alt');
    try {
      await win.mouse.move(grip.x + 75, grip.y + 12, { steps: 8 });
      await win.mouse.up();
    } finally {
      await win.keyboard.up('Alt');
    }
    await expect(calendar).not.toHaveCSS('left', '360px');
    const today = calendar.locator('[aria-current="date"]');
    await expect(today).toHaveClass('gadget-has-reminders');
    const month = calendar.locator('.gadget-month');
    const initialMonth = await month.textContent();
    await calendar.getByRole('button', { name: '下个月' }).click();
    await expect(month).not.toHaveText(initialMonth);
    await calendar.getByRole('button', { name: '上个月' }).click();
    await today.click();
    const editor = calendar.getByRole('textbox', { name: '当天记录' });
    const mark = calendar.getByRole('button', { name: '标记日期' });
    await editor.fill('整理本周计划');
    await mark.click();
    await expect(mark).toHaveAttribute('aria-pressed', 'true');
    await expect(today).toHaveClass(/gadget-day-marked/);
    const anotherDay = calendar.locator('.gadget-days button:not([aria-current])').first();
    await anotherDay.click();
    await expect(editor).toHaveValue('');
    await editor.fill('准备下次会议');
    await expect(mark).toHaveAttribute('aria-pressed', 'false');
    await today.click();
    await expect(editor).toHaveValue('整理本周计划');

    await ctx.electronApp.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1480, 850));
    const viewToggle = win.locator('#workspaceHeader .view-toggle');
    const actions = win.locator('#workspaceHeader .workspace-actions');
    await expect.poll(async () => {
      const [views, batch] = await Promise.all([viewToggle.boundingBox(), actions.locator('#btnBatchToggle').boundingBox()]);
      return batch.x - views.x - views.width;
    }).toBeLessThan(16);
    await win.screenshot({ path: test.info().outputPath('canvas-widgets.png') });
    await calendar.getByRole('button', { name: '生活清单' }).click();
    await expect(win.locator('#btnDocBack')).toBeVisible();
    await win.locator('#btnDocBack').click();
    await expect(calendar).toBeVisible();
    await win.locator('#viewTodo').click();
    await expect(win.locator('#canvasGadgetEntries')).toBeHidden();
    await expect(win.locator('#todoList')).not.toContainText('专注计时');
    await win.locator('#viewBoard').click();
    await expect(timer.getByRole('button', { name: '暂停' })).toBeVisible();
    await win.locator('#btnBatchToggle').click();
    await win.locator('#board .gadget-timer .gadget-title').click();
    await expect(timer).toHaveClass(/selected/);
    await win.locator('#btnBatchToggle').click();

    await win.evaluate(() => saveNow());
    await ctx.electronApp.close();
    reopened = await openApp({ userDataDir: ctx.userDataDir });
    const restoredTimer = reopened.win.locator('#board .gadget-timer');
    await expect(restoredTimer.getByRole('button', { name: '暂停' })).toBeVisible();
    await restoredTimer.getByRole('button', { name: '暂停' }).click();
    await restoredTimer.getByRole('button', { name: '重置' }).click();
    await expect(restoredTimer.locator('.gadget-time')).toHaveText('05:00');
    await expect(restoredTimer.getByRole('textbox', { name: '专注备注' })).toHaveValue('整理这一轮的计划\n写完再检查');
    const restoredCalendar = reopened.win.locator('#board .gadget-calendar');
    const restoredToday = restoredCalendar.locator('[aria-current="date"]');
    const restoredEditor = restoredCalendar.getByRole('textbox', { name: '当天记录' });
    const restoredMark = restoredCalendar.getByRole('button', { name: '标记日期' });
    await expect(restoredToday).toHaveClass(/gadget-has-reminders/);
    await expect(restoredToday).toHaveClass(/gadget-day-marked/);
    await expect(restoredEditor).toHaveValue('整理本周计划');
    await restoredMark.click();
    await expect(restoredToday).not.toHaveClass(/gadget-day-marked/);
    await expect(restoredEditor).toHaveValue('整理本周计划');
    await restoredCalendar.locator('.gadget-days button:not([aria-current])').first().click();
    await expect(restoredEditor).toHaveValue('准备下次会议');
    await restoredToday.click();
    await reopened.win.evaluate(() => {
      state.settings.appearanceMode = 'dark';
      applyTheme();
    });
    await reopened.win.screenshot({ path: test.info().outputPath('canvas-widgets-dark.png') });
  } finally { await closeApp(reopened || ctx); }
});

test('画布组件验收：磁吸、备份往返与窄窗壁纸', async () => {
  const seed = searchViewSeed();
  const now = new Date();
  const day = [now.getFullYear(), String(now.getMonth() + 1).padStart(2, '0'), String(now.getDate()).padStart(2, '0')].join('-');
  const deadline = Date.now() + 10 * 60000;
  seed.notes = [
    { ...v128Note('focus-widget', 80, 100, 1), w: 262, h: 230, gadget: {
      kind: 'timer', minutes: 25, remaining: 1500000, endAt: deadline, text: '复核本轮文档'
    } },
    v128Note('target', 450, 140, 2),
    { ...v128Note('calendar-widget', 80, 380, 3), w: 262, h: 378, gadget: {
      kind: 'calendar', entries: { [day]: { marked: true, text: '周会记录' } }
    } }
  ];
  const wallpaper = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 840 620"><defs><linearGradient id="b" x2="0.8" y2="1"><stop stop-color="#111c37"/><stop offset="1" stop-color="#b75e52"/></linearGradient></defs><path fill="url(#b)" d="M0 0h840v620H0z"/><circle cx="610" cy="230" r="114" fill="#ffa268"/><path fill="#303954" d="M0 540 200 380 310 465 485 320 670 440 840 340v280H0z"/><path fill="#1a233f" d="m0 530 218-74 188 77 143-85 291 74v98H0z"/></svg>';
  Object.assign(seed.settings, {
    appearanceMode: 'dark', topBarAcrylic: true, topBarOpacity: 55, backgroundReadability: true,
    backgroundImage: 'data:image/svg+xml;base64,' + Buffer.from(wallpaper).toString('base64')
  });
  const ctx = await openApp({ seed });
  const { win, electronApp } = ctx;
  try {
    const timer = win.locator('#board .gadget-timer');
    const calendar = win.locator('#board .gadget-calendar');
    const grip = timer.locator('.note-grip');
    await grip.hover();
    const point = await grip.boundingBox();
    await win.mouse.down();
    await expect(timer).toHaveClass(/dragging/);
    await win.mouse.move(point.x + point.width / 2, point.y + point.height / 2 + 37, { steps: 5 });
    await expect(win.locator('#board .note-align-guide[data-axis="y"]')).toBeVisible();
    await win.mouse.up();
    await expect(timer).toHaveCSS('top', '140px');

    const backup = path.join(ctx.userDataDir, 'canvas-backup.json');
    await electronApp.evaluate(({ dialog }, file) => {
      dialog.showSaveDialog = async () => ({ canceled: false, filePath: file });
      dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [file] });
    }, backup);
    const openBackupSettings = async () => {
      await win.locator('#btnSettings').click();
      await win.locator('.sp-nav-item[data-tab="backup"]').click();
    };
    await openBackupSettings();
    await win.locator('#btnExport').click();
    await expect.poll(() => fs.readFile(backup, 'utf8').then(() => true, () => false)).toBe(true);
    const exported = JSON.parse(await fs.readFile(backup, 'utf8'));
    expect(exported.notes.find(item => item.id === 'focus-widget')).toMatchObject({
      positionAll: { x: 80, y: 140 }, gadget: { endAt: deadline, text: '复核本轮文档' }
    });
    expect(exported.notes.find(item => item.id === 'calendar-widget').gadget.entries[day]).toEqual({ marked: true, text: '周会记录' });
    await win.locator('#btnCloseSettings').click();
    await timer.getByRole('textbox', { name: '专注备注' }).fill('导入前临时修改');
    await calendar.getByRole('textbox', { name: '当天记录' }).fill('临时替换');
    await calendar.getByRole('button', { name: '标记日期' }).click();

    await openBackupSettings();
    await win.locator('#btnImport').click();
    await win.locator('#cmOk').click();
    await expect(win.locator('.sp-nav-item[data-tab="appearance"]')).toHaveClass(/active/);
    await win.locator('#btnCloseSettings').click();
    await expect(timer.getByRole('textbox', { name: '专注备注' })).toHaveValue('复核本轮文档');
    await expect(timer.getByRole('button', { name: '暂停' })).toBeVisible();
    await expect(calendar.getByRole('textbox', { name: '当天记录' })).toHaveValue('周会记录');
    await expect(calendar.getByRole('button', { name: '标记日期' })).toHaveAttribute('aria-pressed', 'true');

    await electronApp.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(640, 790));
    await expect(win.locator('body')).toHaveClass(/workspace-wallpaper/);
    await expect(win.locator('body')).toHaveClass(/topbar-acrylic/);
    await win.locator('#btnWorkspaceNav').click();
    await expect(win.locator('#canvasGadgetEntries').getByRole('button', { name: '日历', exact: true })).toBeVisible();
    await win.screenshot({ path: test.info().outputPath('widgets-wallpaper-sidebar.png') });
    await win.keyboard.press('Escape');
    await expect(win.locator('#filterbar')).toBeHidden();
    await timer.scrollIntoViewIfNeeded();
    await expect(timer.getByRole('textbox', { name: '专注备注' })).toBeInViewport({ ratio: 1 });
    await win.screenshot({ path: test.info().outputPath('widgets-wallpaper-timer.png') });
    await calendar.scrollIntoViewIfNeeded();
    await expect(calendar.getByRole('textbox', { name: '当天记录' })).toBeInViewport({ ratio: 1 });
    await win.screenshot({ path: test.info().outputPath('widgets-wallpaper-calendar.png') });
  } finally { await closeApp(ctx); }
});

test('桌面画布组件：复用卡片工具并双向同步计时与日历', async () => {
  const seed = searchViewSeed();
  seed.notes = seed.notes.slice(0, 1);
  const ctx = await openApp({ seed });
  const { win, electronApp } = ctx;
  const desktopFor = id => electronApp.windows().find(page => page.url().includes('/note.html?id=' + id));
  try {
    await win.locator('[data-gadget="timer"]').click();
    const timer = win.locator('#board .gadget-timer');
    await timer.hover();
    await timer.locator('.t-group').click();
    await win.locator('.color-pop').getByRole('button', { name: '家庭', exact: true }).last().click();
    await expect(win.locator('.color-pop')).toHaveCount(0);
    await expect(timer.locator('.note-foot-label')).toHaveText('家庭');
    await timer.hover();
    await timer.locator('.t-color').click();
    const previousColor = await timer.evaluate(el => el.style.backgroundColor);
    await win.locator('.color-pop .swatch').first().click();
    await expect.poll(() => timer.evaluate(el => el.style.backgroundColor)).not.toBe(previousColor);
    await win.locator('#workspaceHeader').click({ position: { x:4, y:4 } });
    await timer.hover();
    await timer.locator('.t-more').click();
    await expect(win.locator('.ctx-menu').getByRole('button', { name: '归档', exact: true })).toBeVisible();
    await win.locator('.ctx-menu').getByRole('button', { name: '钉在桌面' }).click();
    const timerId = await timer.getAttribute('data-id');
    await expect.poll(() => !!desktopFor(timerId)).toBe(true);
    const timerWindow = desktopFor(timerId);
    await expect(timerWindow.locator('.gadget-time')).toHaveText('25:00');
    await timerWindow.getByRole('button', { name: '25 分钟', exact: true }).click();
    const desktopMinutes = timerWindow.getByRole('spinbutton', { name: '分钟' });
    await desktopMinutes.fill('180');
    await expect(timerWindow.locator('.gadget-time')).toHaveText('3:00:00');
    await timerWindow.screenshot({ path: test.info().outputPath('desktop-duration.png') });
    await desktopMinutes.press('Enter');
    await expect(timer.getByRole('button', { name: '3 小时', exact: true })).toBeVisible();
    await timerWindow.getByRole('button', { name: '开始', exact: true }).click();
    await expect(timer.getByRole('button', { name: '暂停', exact: true })).toBeVisible();
    await expect(timerWindow.getByRole('button', { name: '3 小时', exact: true })).toBeDisabled();
    const boardFocusNote = timer.getByRole('textbox', { name: '专注备注' });
    const desktopFocusNote = timerWindow.getByRole('textbox', { name: '专注备注' });
    await timer.locator('.gadget-note-toggle').click();
    await boardFocusNote.fill('从工作区编辑');
    await expect(desktopFocusNote).toHaveValue('从工作区编辑');
    await timer.locator('.gadget-time').click();
    await desktopFocusNote.fill('从桌面继续编辑');
    await expect(boardFocusNote).toHaveValue('从桌面继续编辑');
    await timerWindow.screenshot({ path: test.info().outputPath('desktop-timer-controls.png') });
    await timer.getByRole('button', { name: '暂停', exact: true }).click();
    await expect(timerWindow.getByRole('button', { name: '继续', exact: true })).toBeVisible();
    await win.screenshot({ path: test.info().outputPath('shared-focus-card.png') });

    await win.locator('[data-gadget="calendar"]').click();
    const calendar = win.locator('#board .gadget-calendar');
    await calendar.hover();
    await calendar.locator('.t-desktop').click();
    const calendarId = await calendar.getAttribute('data-id');
    await expect.poll(() => !!desktopFor(calendarId)).toBe(true);
    const calendarWindow = desktopFor(calendarId);
    await calendarWindow.getByRole('textbox', { name: '当天记录' }).fill('桌面写下的计划');
    await expect(calendar.getByRole('textbox', { name: '当天记录' })).toHaveValue('桌面写下的计划');
    await calendar.getByRole('button', { name: '标记日期' }).click();
    await expect(calendarWindow.getByRole('button', { name: '标记日期' })).toHaveAttribute('aria-pressed', 'true');
    await calendarWindow.locator('#dnUnpin').click();
    await expect.poll(() => !desktopFor(calendarId)).toBe(true);
    await expect(calendar.getByRole('textbox', { name: '当天记录' })).toHaveValue('桌面写下的计划');
  } finally { await closeApp(ctx); }
});

test('画布关联方向：双向曲线分开，缩放后保留方向标识', async () => {
  const seed = searchViewSeed();
  seed.notes = seed.notes.slice(0, 2);
  const [from, to] = seed.notes;
  from.links = [{ targetId: to.id, label: '参考' }];
  to.links = [{ targetId: from.id, label: '补充' }];
  Object.assign(to, { x: 465, y: 95, positionAll: { x: 465, y: 95 } });
  const ctx = await openApp({ seed });
  const { win } = ctx;
  try {
    const curves = win.locator('.note-link-line');
    const arrows = win.locator('.note-link-arrow');
    await expect(curves).toHaveCount(2);
    await expect(arrows).toHaveCount(2);
    const ends = await curves.evaluateAll(paths => paths.map(path => path.getAttribute('d').split(' ').slice(-2)));
    const tips = await arrows.evaluateAll(paths => paths.map(path => path.getAttribute('d').split(' ').slice(4, 6)));
    expect(tips).toEqual(ends);
    const midpoints = await curves.evaluateAll(paths => paths.map(path => {
      const point = path.getPointAtLength(path.getTotalLength() / 2);
      return point.y;
    }));
    expect(Math.abs(midpoints[0] - midpoints[1])).toBeGreaterThan(15);
    const [labelBox, addBox, templateBox, drawBox, linkBox] = await Promise.all([
      win.locator('#btnAdd .ui-icon-label').boundingBox(),
      win.locator('#btnAdd').boundingBox(),
      win.locator('#btnTemplates').boundingBox(),
      win.locator('#btnCanvasDraw').boundingBox(),
      win.locator('#btnCanvasLink').boundingBox()
    ]);
    const offset = labelBox.x + labelBox.width / 2 - (drawBox.x + drawBox.width + linkBox.x) / 2;
    // The right-hand template segment now occupies part of the split button.
    expect(addBox.x + addBox.width / 2).toBeCloseTo((drawBox.x + drawBox.width + linkBox.x) / 2, 0);
    expect(offset).toBeCloseTo(-11, 0);
    expect(labelBox.x + labelBox.width).toBeLessThan(templateBox.x);
    await win.screenshot({ path: test.info().outputPath('canvas-link-directions.png') });
    const beforeZoom = await arrows.first().getAttribute('d');
    await win.locator('#ctExpand').click();
    await win.locator('#btnZoomIn').click();
    await expect(arrows.first()).not.toHaveAttribute('d', beforeZoom);
    await expect(arrows).toHaveCount(2);
  } finally { await closeApp(ctx); }
});

test('画布关联管理：编辑入向关系标签、取消和解除均可撤销', async () => {
  const seed = searchViewSeed();
  seed.notes = seed.notes.slice(0, 2);
  seed.notes[0].links = [{ targetId: seed.notes[1].id, label: "" }];
  seed.notes[1].x = 385; seed.notes[1].y = 110; seed.notes[1].positionAll = { x: 385, y: 110 };
  const ctx = await openApp({ seed });
  const { win } = ctx;
  try {
    const target = win.locator('.note[data-id="work"]');
    const editor = win.getByRole('dialog', { name: '管理关联' });
    const curve = win.locator('#canvasLinks .note-link-line');
    const label = win.locator('#canvasLinks .note-link-label');
    const open = async () => {
      await target.locator('.note-title').click({ button: 'right' });
      await win.getByRole('button', { name: '管理关联', exact: true }).click();
      await expect(editor).toBeVisible();
    };
    await open();
    await expect(editor.locator('.relation-pair')).toHaveText('生活清单 → 工作清单');
    await editor.getByRole('textbox').fill('临时标签');
    await win.keyboard.press('Escape');
    await expect(editor).toBeHidden();
    await open();
    await expect(editor.getByRole('textbox')).toHaveValue('');
    await editor.getByRole('textbox').fill('参考 <资料>');
    await win.screenshot({ path: test.info().outputPath('manage-canvas-links.png') });
    await editor.getByRole('button', { name: '保存关联' }).click();
    await target.hover();
    await expect(label).toHaveText('参考 <资料>');
    await win.screenshot({ path: test.info().outputPath('canvas-link-label.png') });
    await open();
    await editor.getByRole('button', { name: '解除' }).click();
    await expect(editor.getByRole('textbox')).toBeDisabled();
    await editor.getByRole('button', { name: '保存关联' }).click();
    await target.hover();
    await expect(curve).toHaveCount(0);
    await win.evaluate(() => undo());
    await target.hover();
    await expect(label).toHaveText('参考 <资料>');
    await win.evaluate(() => undo());
    await target.hover();
    await expect(curve).toHaveCount(1);
    await expect(label).toHaveCount(0);
  } finally { await closeApp(ctx); }
});
