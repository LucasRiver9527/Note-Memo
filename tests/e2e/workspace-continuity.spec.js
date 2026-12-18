const { test, expect } = require('@playwright/test');
const { EXPECTED_VERSION, openApp, closeApp, quitKeepData, fs, path } = require('./app-fixture.js');

function fixture() {
  const note = (id, groupId, x) => ({
    id, title: id, groupId, content: id === 'B' ? 'line\n'.repeat(180) : '', type: 'note',
    x, y: 20, positionAll: { x, y: 20 }, w: 260, h: 220, createdAt: 10, updatedAt: 10
  });
  return {
    settings: { lastSeenVersion: EXPECTED_VERSION, viewMode: 'board', language: 'zh' },
    groups: ['red', 'blue'].map(id => ({ id, name: id, color: '#9494ef' })), trash: [],
    notes: [
      { ...note('A', 'red', 20), links: [{ targetId: 'B', label: '路线' }] },
      note('B', 'blue', 20), note('C', 'red', 2400), note('D', 'blue', 2500),
    ]
  };
}

test('1.3.5 分组独立记住缩放和位置，文档在完整重启后恢复阅读处', async () => {
  const ctx = await openApp({ seed: fixture() });
  let reopened;
  try {
    const position = await ctx.win.evaluate(() => {
      const canvas = document.querySelector('#canvas');
      setFilter('group', 'red');
      applyBoardZoomRatio(1.2);
      canvas.scrollLeft = 380;
      setFilter('group', 'blue');
      applyBoardZoomRatio(.8);
      setFilter('group', 'red');
      return [boardZoom(), canvas.scrollLeft];
    });
    expect(position).toEqual([1.2, 380]);
    await ctx.win.evaluate(async () => {
      setFilter('group', 'blue');
      setViewMode('doc');
      openNoteDetail('B');
      document.querySelector('#canvas').scrollTop = 440;
      await saveNow();
    });
    await quitKeepData(ctx.electronApp);
    reopened = await openApp({ userDataDir: ctx.userDataDir, expectRecovery: true });
    await expect.poll(() => reopened.win.evaluate(() => [filter.group, docNoteId,
      document.querySelector('#canvas').scrollTop])).toEqual(['blue', 'B', 440]);
    expect(await reopened.win.evaluate(() => {
      returnFromNoteDetail();
      setViewMode('board');
      return boardZoom();
    })).toBe(.8);
  } finally { await closeApp(reopened || ctx); }
});

test('关联菜单忽略打开前排队的滚动，打开后实际滚动画布仍会收起', async () => {
  const ctx = await openApp({ seed: fixture() });
  const { win } = ctx;
  try {
    await win.evaluate(() => setFilter('group', 'red'));
    const badge = win.locator('#board .link-count');
    await expect(badge).toBeVisible();
    const menu = win.locator('#linkNavigator');
    // Scroll and open in the same task. Chromium delivers scroll on the next frame.
    const moved = await badge.evaluate(async button => {
      const canvas = document.querySelector('#canvas');
      const before = canvas.scrollLeft;
      canvas.scrollLeft = before + 12;
      button.click();
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      return canvas.scrollLeft !== before;
    });
    expect(moved).toBe(true);
    await expect(menu).toBeVisible();
    await win.locator('#canvas').evaluate(canvas => { canvas.scrollLeft += 16; });
    await expect(menu).toBeHidden();
  } finally { await closeApp(ctx); }
});

test('1.3.5 关联跨组定位后返回搜索结果，撤销删除保留后续的编辑', async () => {
  const ctx = await openApp({ seed: fixture() });
  const { win } = ctx;
  try {
    await win.evaluate(() => setFilter('group', 'red'));
    await win.locator('#searchInput').fill('A');
    await expect(win.locator('#board .note')).toHaveCount(1);
    await win.locator('.link-count').click();
    await win.locator('#linkNavigator button').filter({ hasText: '路线' }).click();
    await expect(win.locator('.link-destination')).toHaveAttribute('data-id', 'B');
    await win.locator('#btnLinkBack').click();
    await expect(win.locator('#searchInput')).toHaveValue('A');
    expect(await win.evaluate(() => filter.group)).toBe('red');
    await win.evaluate(() => {
      deleteNote('A');
      const other = state.notes.find(n => n.id === 'C');
      other.title = '编辑保留';
      save({ editedNote: other });
    });
    await win.locator('#toast button').click();
    await expect(win.locator('#board .note')).toHaveAttribute('data-id', 'A');
    await win.evaluate(() => saveNow());
    const data = JSON.parse(await fs.readFile(path.join(ctx.userDataDir, 'notes-data.json'), 'utf8'));
    expect(data.notes.find(n => n.id === 'C').title).toBe('编辑保留');
    expect(data.trash).toEqual([]);
    await win.reload();
    await expect(win.locator('#board .note')).toHaveCount(2);
    await expect(win.locator('#searchInput')).toHaveValue('');
  } finally { await closeApp(ctx); }
});

test('1.3.5 临时隐藏保留独立窗、大小、编辑和钉桌状态', async () => {
  const seed = fixture();
  seed.notes[1].desktopPin = true;
  const ctx = await openApp({ seed });
  const { win, electronApp } = ctx;
  try {
    const find = () => electronApp.windows().find(page => page.url().endsWith('/note.html?id=B'));
    await expect.poll(() => !!find()).toBe(true);
    const note = find();
    const status = () => electronApp.evaluate(({ BrowserWindow }) => {
      const w = BrowserWindow.getAllWindows().find(w => w.webContents.getURL().endsWith('/note.html?id=B'));
      return [w.id, w.isVisible(), w.getBounds()];
    });
    await expect(note.locator('#dnTitle')).toHaveValue('B');
    const before = await status();
    expect(before[1]).toBe(true);
    await note.locator('#dnTitle').fill('临时隐藏时也要保存');
    await win.locator('#btnDesktopVisibility').click();
    await expect.poll(async () => (await status())[1]).toBe(false);
    await expect(win.locator('#desktopNotes')).not.toHaveAttribute('open');
    await expect.poll(async () => {
      const data = JSON.parse(await fs.readFile(path.join(ctx.userDataDir, 'notes-data.json'), 'utf8'));
      const n = data.notes.find(n => n.id === 'B');
      return [n.desktopPin, n.title];
    }).toEqual([true, '临时隐藏时也要保存']);
    await win.evaluate(() => window.api.toggleDesktopNotes());
    await expect.poll(status).toEqual(before);
    await win.evaluate(() => window.api.toggleDesktopNotes());
    await win.locator('.link-count').click();
    await win.locator('#linkNavigator button').filter({ hasText: '路线' }).click();
    await expect.poll(status).toEqual(before);
    expect(await win.evaluate(() => window.api.desktopNotesHidden())).toBe(false);
  } finally { await closeApp(ctx); }
});

test('1.3.5 大画布屏外卡片滚到可见后能编辑、筛选和落盘', async () => {
  const seed = fixture();
  seed.notes = Array.from({ length: 220 }, (_, i) => {
    const x = 20 + (i % 4) * 280, y = 20 + Math.floor(i / 4) * 240;
    return { ...seed.notes[2], id: 'card' + i, title: '条目' + i, x, y, positionAll: { x, y } };
  });
  const ctx = await openApp({ seed });
  const { win } = ctx;
  try {
    const card = win.locator('#board .note[data-id="card219"]');
    await expect(win.locator('#board')).toHaveClass(/large-board/);
    await expect(card).not.toBeInViewport();
    await card.scrollIntoViewIfNeeded();
    await expect(card).toBeInViewport();
    await card.locator('.note-title').fill('末尾的便签');
    await win.locator('#searchInput').fill('末尾');
    await expect(win.locator('#board .note')).toHaveCount(1);
    await expect(card.locator('.note-title')).toHaveValue('末尾的便签');
    await win.evaluate(() => saveNow());
    const data = JSON.parse(await fs.readFile(path.join(ctx.userDataDir, 'notes-data.json'), 'utf8'));
    expect(data.notes).toHaveLength(220);
    expect(data.notes.find(n => n.id === 'card219').title).toBe('末尾的便签');
  } finally { await closeApp(ctx); }
});
