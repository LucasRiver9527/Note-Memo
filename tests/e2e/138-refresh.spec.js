const { test, expect } = require('@playwright/test');
const { openApp, closeApp, v128Note, EXPECTED_VERSION, v128GrabPoint, ux01ReadData } = require('./app-fixture');

function seed(notes, viewMode = 'board') {
  return { notes, groups: [], trash: [], settings: { lastSeenVersion: EXPECTED_VERSION, language: 'zh', viewMode } };
}

test('138 长列表只替换变化的行，保留相邻编辑焦点，排序和搜索始终对应当前便签', async () => {
  const notes = Array.from({ length: 210 }, (_, i) => ({
    ...v128Note('n' + i, 20, 20, i + 1), content: '湖边 日落 ' + i
  }));
  const data = seed(notes, 'memo');
  data.groups = [{ id: 'lake', name: '湖边', color: '#2e6475' }];
  notes[5].groupId = 'lake';
  const ctx = await openApp({ seed: data });
  const { win } = ctx;
  const row = id => win.locator('.memo-row[data-id="' + id + '"]');
  try {
    await expect(win.locator('.memo-row')).toHaveCount(210);
    const kept = await win.evaluate(() => {
      const stable = document.querySelector('.memo-row[data-id="n2"]');
      const input = stable.querySelector('input.note-title');
      input.focus();
      input.setSelectionRange(0, 2);
      state.notes.find(n => n.id === 'n1').content = '湖边 **日落**';
      state.groups[0].name = '拍摄';
      renderAll();
      return [stable.isConnected, input === document.activeElement, input.selectionEnd];
    });
    expect(kept).toEqual([true, true, 2]);
    await expect(row('n1').locator('.note-content')).toHaveText('湖边 日落');
    await expect(row('n5').locator('.group-tag')).toHaveText('拍摄');
    const search = win.locator('#searchInput');
    await search.fill('湖边');
    await expect(row('n2').locator('mark')).toHaveText('湖边');
    await search.fill('日落');
    await expect(row('n2').locator('mark')).toHaveText('日落');
    await search.fill('');
    await expect(win.locator('.memo-search')).toHaveCount(0);
    await win.evaluate(() => {
      state.notes = state.notes.filter(n => n.id !== 'n1');
      state.notes = state.notes.map(n => n.id === 'n2' ? { ...n } : n);
      state.notes.find(n => n.id === 'n15').pinned = true;
      renderAll();
    });
    await expect(row('n1')).toHaveCount(0);
    await expect(win.locator('.memo-row').first()).toHaveAttribute('data-id', 'n15');
    await row('n2').locator('.note-title').fill('继续拍摄');
    expect(await win.evaluate(() => state.notes.find(n => n.id === 'n2').title)).toBe('继续拍摄');
    await search.fill('继续拍摄');
    await expect(win.locator('.memo-row')).toHaveCount(1);
    await search.fill('');
    await expect(win.locator('.memo-row')).toHaveCount(209);
    await expect(row('n2').locator('.note-title')).toHaveValue('继续拍摄');
  } finally { await closeApp(ctx); }
});

test('138 批量拖动可取消，松手后两张便签一次撤销并保存位置', async () => {
  const ctx = await openApp({ seed: seed([v128Note('a', 20, 20, 1), v128Note('b', 300, 20, 2)]) });
  const { win } = ctx;
  const positions = () => win.evaluate(() => ['a', 'b'].map(id => effPos(state.notes.find(n => n.id === id)).x));
  const drag = async () => {
    const { x, y } = await v128GrabPoint(win, 'a');
    await win.mouse.move(x, y);
    await win.mouse.down();
    await win.mouse.move(x + 64, y + 24, { steps: 3 });
    await expect(win.locator('.drag-raised')).toHaveCount(2);
  };
  try {
    await win.locator('#btnBatchToggle').click();
    await win.evaluate(() => { toggleSelectNote('a'); toggleSelectNote('b'); });
    await drag();
    await win.keyboard.press('Escape');
    await win.mouse.up();
    await expect(win.locator('.drag-raised')).toHaveCount(0);
    expect(await positions()).toEqual([20, 300]);
    expect(await win.evaluate(() => UndoHistory.stacks().undoStack.length)).toBe(0);
    await drag();
    await win.mouse.up();
    expect(await positions()).toEqual([84, 364]);
    await expect(win.locator('.note.selected')).toHaveCount(2);
    expect(await win.evaluate(() => UndoHistory.stacks().undoStack.length)).toBe(1);
    await win.evaluate(() => saveNow());
    const saved = await ux01ReadData(ctx.userDataDir);
    expect(['a','b'].map(id => saved.notes.find(n => n.id === id).positionAll.x)).toEqual([84, 364]);
    await win.evaluate(() => undo());
    expect(await positions()).toEqual([20, 300]);
  } finally { await closeApp(ctx); }
});

test('138 桌面计时隐藏时停止绘制，恢复后按截止时间追上，暂停后不再刷新', async () => {
  const ctx = await openApp({ seed: seed([{
    ...v128Note('clock', 20, 20, 1), desktopPin: true,
    gadget: {kind:'timer', minutes: 25, remaining: 1500000, endAt: 0}
  }]) });
  const { win, electronApp } = ctx;
  const clockWindow = () => electronApp.windows().find(w => w.url().includes('note.html?id=clock'));
  const visible = () => electronApp.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()
    .find(w => w.webContents.getURL().includes('note.html?id=clock'))?.isVisible());
  try {
    await expect.poll(() => !!clockWindow()).toBe(true);
    const desk = clockWindow();
    const time = desk.locator('.gadget-time');
    await expect(time).toHaveText('25:00');
    await desk.locator('.gadget-start').click();
    await expect(time).toHaveText('24:59');
    await win.evaluate(() => window.api.toggleDesktopNotes());
    await expect.poll(visible).toBe(false);
    const before = await time.textContent();
    await win.waitForTimeout(2100);
    expect(await time.textContent()).toBe(before);
    await win.evaluate(() => window.api.toggleDesktopNotes());
    await expect.poll(visible).toBe(true);
    await expect(time).not.toHaveText(before);
    await expect.poll(async () => (await time.textContent()) === (await win.locator('.gadget-time').textContent())).toBe(true);
    await desk.locator('.gadget-start').click();
    await expect(desk.locator('#note[data-running]')).toHaveCount(0);
    const paused = await time.textContent();
    await win.waitForTimeout(1150);
    expect(await time.textContent()).toBe(paused);
  } finally { await closeApp(ctx); }
});
