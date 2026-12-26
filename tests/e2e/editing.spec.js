const { test, expect } = require('@playwright/test');
const { path, fs, os, openApp, closeApp, stableClick, searchViewSeed, ux01ReadData, v128Note } = require('./app-fixture.js');

test('文档列表：键盘打开长列表中的便签并回到原卡片与滚动位置', async () => {
  const seed = searchViewSeed();
  seed.settings.viewMode = 'doc';
  seed.notes = Array.from({ length: 32 }, (_, i) => ({
    ...seed.notes[0], id: 'doc-' + i, title: '项目记录 ' + i, content: '正文 ' + i,
    type: 'note', items: [], groupId: null
  }));
  const ctx = await openApp({ seed });
  const { win } = ctx;
  try {
    for (const [hour, icon, greeting] of [[0, 'moon', '夜深了'], [6, 'sun', '早上好'], [12, 'sun', '下午好'], [18, 'moon', '晚上好']]) {
      await win.evaluate(value => updateWorkspaceGreeting(value), hour);
      await expect(win.locator('#workspaceGreetingIcon')).toHaveAttribute('href', '#ui-' + icon);
      await expect(win.locator('#workspaceGreeting')).toContainText(greeting);
    }
    await win.locator('#searchInput').fill('项目记录');
    const cards = win.locator('.doc-pick-item');
    await expect(cards).toHaveCount(32);
    const id = await cards.nth(24).getAttribute('data-id');
    const card = win.locator('.doc-pick-item[data-id="' + id + '"]');
    await card.scrollIntoViewIfNeeded();
    await card.focus();
    const canvas = win.locator('#canvas');
    const top = await canvas.evaluate(el => el.scrollTop);
    expect(top).toBeGreaterThan(0);
    await win.keyboard.press('Enter');
    await expect(win.locator('#btnDocBack')).toBeFocused();
    await expect.poll(() => canvas.evaluate(el => el.scrollTop)).toBe(0);
    await win.locator('#btnDocBack').click();
    await expect(card).toBeFocused();
    await expect.poll(() => canvas.evaluate(el => el.scrollTop)).toBe(top);
    await expect(win.locator('#searchInput')).toHaveValue('项目记录');
  } finally { await closeApp(ctx); }
});

test('壁纸主题同步，且新建便签可切换跟随主题与记住的自定义色', async () => {
  const seed = searchViewSeed();
  Object.assign(seed.settings, {
    appearanceMode: 'auto', themeId: 'mint', topBarAcrylic: true, topBarOpacity: 55,
    backgroundImage: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAAC0lEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
    noteColor: '#fa8072'
  });
  const ctx = await openApp({ seed });
  const { win } = ctx;
  try {
    const colorOf = (selector, prop) => win.locator(selector).evaluate((el, key) => getComputedStyle(el)[key], prop);
    const before = await colorOf('#titlebar', 'backgroundColor');
    const buttonBefore = await colorOf('#btnAdd', 'backgroundColor');
    const mintNote = await win.evaluate(() => {
      document.getElementById('btnAdd').click();
      return state.notes.find(note => note.color === '#c3fae6')?.id;
    });
    expect(mintNote).toBeTruthy();
    await win.locator('#btnSettings').click();
    await win.locator('#moreThemes summary').click();
    await win.locator('#themeGrid .theme-card', { hasText: '羊皮纸' }).click();
    await win.locator('[data-app-module="note"]').click();
    const follow = win.locator('#noteColorFollowsTheme');
    const color = win.locator('#noteColorInput');
    await expect(follow).toBeChecked();
    await expect(color).toHaveValue('#f7d65a');
    await expect(color).toBeDisabled();
    await follow.uncheck();
    await expect(color).toHaveValue('#fa8072');
    await expect(color).toBeEnabled();
    expect(await colorOf('.preview-notes .preview-note:first-child', 'backgroundColor')).toBe('rgb(250, 128, 114)');
    await win.locator('#btnCloseSettings').click();
    expect(await colorOf('#titlebar', 'backgroundColor')).not.toBe(before);
    expect(await colorOf('#btnAdd', 'backgroundColor')).not.toBe(buttonBefore);
    await win.locator('#btnAdd').click();
    const created = await win.evaluate(() => state.notes.find(note => note.color === '#fa8072')?.id);
    expect(created).toBeTruthy();
    await win.locator('#btnSettings').click();
    await win.locator('[data-app-module="note"]').click();
    await follow.check();
    await expect(color).toHaveValue('#f7d65a');
    await win.locator('#btnCloseSettings').click();
    await win.locator('#btnAdd').click();
    const colors = await win.evaluate(id => ({ previous: state.notes.find(note => note.id === id).color,
      themed: state.notes.some(note => note.color === '#f7d65a'), savedCustom: state.settings.noteColor }), created);
    expect(colors).toEqual({ previous: '#fa8072', themed: true, savedCustom: '#fa8072' });
    expect(await win.evaluate(id => state.notes.find(note => note.id === id)?.color, mintNote)).toBe('#c3fae6');
    await win.evaluate(() => saveNow());
    expect((await ux01ReadData(ctx.userDataDir)).settings.noteColorFollowsTheme).toBe(true);
  } finally { await closeApp(ctx); }
});

test('跨视图详情：画布、备忘录和待办返回原视图与筛选', async () => {
  const seed = searchViewSeed();
  seed.notes[0].y = 850;
  seed.notes[0].positionAll.y = 850;
  const ctx = await openApp({ seed });
  const { win } = ctx;
  try {
    await win.locator('#filterbar').getByText('家庭', { exact: true }).click();
    await win.locator('#searchInput').fill('生活清单');
    const canvas = win.locator('#canvas');
    for (const [mode, tab, selector] of [
      ['board', '#viewBoard', '#board .note[data-id="home"]'],
      ['memo', '#viewMemo', '#memoList .memo-row[data-id="home"]'],
      ['todo', '#viewTodo', '#todoList .todo-line[data-item="home-1"]'],
    ]) {
      await stableClick(win.locator(tab));
      const row = win.locator(selector);
      await row.scrollIntoViewIfNeeded();
      if (mode === 'todo') await row.locator('[data-goto]').focus();
      else await row.locator('.note-title').click({ button: 'right' });
      const top = await canvas.evaluate(el => el.scrollTop);
      if (mode === 'board') expect(top).toBeGreaterThan(0);
      if (mode === 'todo') await win.keyboard.press('Enter');
      else await win.locator('.ctx-menu').getByRole('button', { name: '打开详情' }).click();
      await expect(win.locator('#docTitle')).toHaveValue('生活清单');
      await expect(win.locator('#btnDocBack')).toBeFocused();
      expect(await win.evaluate(() => state.settings.viewMode)).toBe(mode);
      await win.keyboard.press('Enter');
      await expect(row.locator(mode === 'todo' ? '[data-goto]' : '.note-title')).toBeFocused();
      await expect(win.locator('#searchInput')).toHaveValue('生活清单');
      await expect(win.locator('#workspaceTitle')).toHaveText('家庭');
      await expect.poll(() => canvas.evaluate(el => el.scrollTop)).toBe(top);
    }
    await win.locator('#todoList .todo-line[data-item="home-1"] [data-goto]').click();
    await expect(win.locator('#btnDocBack')).toBeFocused();
    await win.evaluate(() => deleteNote('home'));
    await expect(win.locator('#btnDocBack')).toHaveCount(0);
    await expect(win.locator('#viewTodo')).toHaveAttribute('aria-pressed', 'true');
    await expect(win.locator('#searchInput')).toBeFocused();
  } finally { await closeApp(ctx); }
});

test('保存失败可重试：主窗与桌面便签保留编辑并写入正式存档', async () => {
  const ctx = await openApp();
  try {
    await stableClick(ctx.win.locator('#btnAdd'));
    const win = ctx.win;
    const title = win.locator('#board .note .note-title').first();
    const fakeWrite = async (channel, reject) => ctx.electronApp.evaluate(({ ipcMain }, args) => {
      globalThis.__originalWrite = ipcMain._invokeHandlers.get(args.channel);
      ipcMain.removeHandler(args.channel);
      ipcMain.handle(args.channel, () => {
        if (args.reject) throw new Error('simulated disk error');
        return false;
      });
    }, { channel, reject });
    const restoreWrite = async channel => ctx.electronApp.evaluate(({ ipcMain }, key) => {
      ipcMain.removeHandler(key);
      ipcMain.handle(key, globalThis.__originalWrite);
    }, channel);
    const diskTitle = async () => JSON.parse(await fs.readFile(path.join(ctx.userDataDir, 'notes-data.json'), 'utf8')).notes[0]?.title;

    await fakeWrite('data:save', true);
    await title.fill('主窗重试后的标题');
    const warning = win.locator('#saveWarning');
    await expect(warning).toBeVisible();
    await expect(title).toHaveValue('主窗重试后的标题');
    await restoreWrite('data:save');
    await warning.getByRole('button').click();
    await expect(warning).toBeHidden();
    await expect.poll(diskTitle).toBe('主窗重试后的标题');

    const pending = ctx.electronApp.waitForEvent('window');
    await win.locator('#board .note .t-desktop').first().evaluate(button => button.click());
    const noteWin = await pending;
    const desktopTitle = noteWin.locator('#dnTitle');
    await expect(desktopTitle).toHaveValue('主窗重试后的标题');
    await fakeWrite('note:update', false);
    await desktopTitle.fill('桌面便签重试后的标题');
    const desktopWarning = noteWin.locator('#noteSaveWarning');
    await expect(desktopWarning).toBeVisible();
    await expect(desktopTitle).toHaveValue('桌面便签重试后的标题');
    await restoreWrite('note:update');
    await desktopWarning.getByRole('button').click();
    await expect(desktopWarning).toBeHidden();
    await expect.poll(diskTitle).toBe('桌面便签重试后的标题');
  } finally { await closeApp(ctx); }
});

test('最近编辑：按时间排序，在分组内键盘打开并返回搜索框', async () => {
  const seed = searchViewSeed();
  seed.notes[0].updatedAt = 100;
  seed.notes.push({ ...seed.notes[0], id: 'recent', title: '最近编辑的便签', updatedAt: Date.now() });
  const ctx = await openApp({ seed });
  const { win } = ctx;
  try {
    await win.locator('#filterbar').getByText('家庭', { exact: true }).click();
    const search = win.locator('#searchInput');
    const panel = win.locator('#findPop');
    await search.click();
    await expect(panel).toBeHidden();
    await search.press('ArrowDown');
    await expect(panel.getByRole('option')).toHaveCount(2);
    await expect(panel.getByRole('option').first()).toContainText('最近编辑的便签');
    await expect(panel.getByRole('option').first()).toHaveAttribute('aria-selected','true');
    await expect(search).toBeFocused();
    await win.keyboard.press('Enter');
    await expect(win.locator('#docTitle')).toHaveValue('最近编辑的便签');
    await expect(panel).toBeHidden();
    await win.locator('#btnDocBack').click();
    await expect(search).toBeFocused();
    await expect(panel.getByRole('option').first()).toHaveAttribute('aria-selected','true');
    await expect(win.locator('#workspaceTitle')).toHaveText('家庭');
    await search.press('Escape');
    await expect(panel).toBeHidden();
    await search.fill('生活清单');
    await expect(panel).toBeHidden();
  } finally { await closeApp(ctx); }
});

test('手动列宽：窄便签中调整含合并格的表格，重启保留并可恢复自动布局', async () => {
  const seed = searchViewSeed();
  const n = seed.notes[0];
  n.type = 'note';
  seed.notes = [n];
  n.content = '[[table:widths]]';
  n.tables = [{ id: 'widths', rows: 2, cols: 2, cells: [['合并标题', ''], ['https://example.test/' + 'x'.repeat(100), '内容']], merges: [{r:0,c:0,rowspan:1,colspan:2}], diagonals: [] }];
  const ctx = await openApp({ seed });
  let reopened;
  try {
    const table = ctx.win.locator('#board .note[data-id="home"] .note-table');
    await expect(table.locator('td[colspan="2"]')).toHaveText('合并标题');
    const cell = table.locator('td[data-r="1"][data-c="0"]');
    await cell.scrollIntoViewIfNeeded();
    await cell.evaluate(el => {
      const scroller = el.closest('.note-table-block');
      scroller.scrollLeft += el.getBoundingClientRect().right - scroller.getBoundingClientRect().right + 16;
    });
    const box = await cell.boundingBox();
    expect(await cell.evaluate((el, point) => document.elementFromPoint(point.x, point.y)?.closest('td') === el,
      {x: box.x + box.width - 4, y: box.y + 8})).toBe(true);
    await ctx.win.mouse.move(box.x + box.width - 4, box.y + 8);
    await ctx.win.mouse.down();
    await ctx.win.mouse.move(box.x + box.width + 75, box.y + 8, { steps: 8 });
    await ctx.win.mouse.up();
    await expect.poll(() => table.evaluate(el => el.style.tableLayout)).toBe('fixed');
    await expect.poll(async () => JSON.parse(await fs.readFile(path.join(ctx.userDataDir, 'notes-data.json'),'utf8')).notes[0].tables[0].columnWidths?.length).toBe(2);
    const persisted = JSON.parse(await fs.readFile(path.join(ctx.userDataDir, 'notes-data.json'),'utf8'));
    reopened = await openApp({seed:persisted});
    const restored = reopened.win.locator('#board .note[data-id="home"] .note-table');
    await expect.poll(() => restored.evaluate(el => el.style.tableLayout)).toBe('fixed');
    await restored.locator('td').first().click({ button:'right', position:{x:15,y:10} });
    await reopened.win.getByRole('button',{name:'恢复自动列宽'}).click();
    await expect.poll(() => restored.evaluate(el => el.style.tableLayout)).toBe('');
  } finally {
    if (reopened) await closeApp(reopened);
    await closeApp(ctx);
  }
});

test('一键整理撤销：分组和批量整理均可一步复原，保留自定义尺寸', async () => {
  const seed = searchViewSeed();
  seed.notes = [
    { ...v128Note('a', 380, 250, 1), groupId:'family', w:310, h:175 },
    { ...v128Note('b', 230, 470, 2), groupId:'family', w:260, h:201 },
    { ...v128Note('c', 20, 20, 3), groupId:'family', w:190, h:110 },
    { ...v128Note('other', 580, 60, 4), w:170, h:90 },
  ];
  const ctx = await openApp({ seed });
  const { win } = ctx;
  try {
    await win.locator('#filterbar').getByText('家庭', { exact: true }).click();
    const snapshot = () => win.evaluate(() => Object.fromEntries(state.notes.map(
      ({id,x,y,w,h,positionAll}) => [id,{x,y,w,h,positionAll}]
    )));
    const before = await snapshot();
    await win.locator('#btnQuickArrange').click();
    const arranged = await snapshot();
    expect(arranged.a).not.toEqual(before.a);
    expect(arranged.other).toEqual(before.other);
    for (const id of Object.keys(before)) {
      expect(arranged[id]).toMatchObject({w:before[id].w,h:before[id].h,positionAll:before[id].positionAll});
    }
    await win.locator('#btnUndo').click();
    expect(await snapshot()).toEqual(before);
    await win.locator('#btnRedo').click();
    expect(await snapshot()).toEqual(arranged);
    await win.locator('#btnUndo').click();

    await win.locator('#btnBatchToggle').click();
    await win.locator('#board .note[data-id="a"]').click({position:{x:20,y:80}});
    await win.locator('#board .note[data-id="b"]').click({position:{x:20,y:80}});
    await win.locator('#btnBatchArrange').click();
    const selected = await snapshot();
    expect(selected.a).not.toEqual(before.a);
    expect(selected.c).toEqual(before.c);
    expect(selected.other).toEqual(before.other);
    await win.locator('#btnUndo').click();
    expect(await snapshot()).toEqual(before);
    await expect(win.locator('#workspaceTitle')).toHaveText('家庭');
  } finally { await closeApp(ctx); }
});

test('草稿合并保留主窗位置和分组、独立窗正文及回收站', async () => {
  const seed = searchViewSeed();
  const userDataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'mynotes-e2e-'));
  let ctx;
  try {
    const original = seed.notes[0];
    const deleted = seed.notes[1];
    const mainNote = { ...original, groupId: null, x: 420, positionAll: { x: 530, y: 80 } };
    const draft = { version: 1,
      main: { token: 1, data: { ...seed, notes: [mainNote], trash: [{ note: deleted, deletedAt: Date.now() }] } },
      notes: {
        [original.id]: { token: 2, note: { ...original, content: '桌面窗最后正文' } },
        [deleted.id]: { token: 3, note: { ...deleted, content: '删除前的草稿' } }
      }
    };
    await fs.writeFile(path.join(userDataDir, 'notes-recovery.json'), JSON.stringify(draft));
    ctx = await openApp({ seed, userDataDir, expectRecovery: true });
    await expect(ctx.win.locator('#cmOk')).toBeVisible();
    const result = await ctx.win.evaluate(() => window.api.resolveRecovery('restore'));
    expect(result.ok).toBe(true);
    const disk = JSON.parse(await fs.readFile(path.join(ctx.userDataDir, 'notes-data.json'), 'utf8'));
    expect(disk.notes).toHaveLength(1);
    expect(disk.notes[0]).toMatchObject({ groupId: null, x: 420, positionAll: { x: 530, y: 80 }, content: '桌面窗最后正文' });
    expect(disk.trash[0].note.id).toBe(deleted.id);
  } finally { if (ctx) await closeApp(ctx); }
});

test('桌面便签列宽拖动与恢复自动均写入存档', async () => {
  const seed = searchViewSeed();
  seed.notes = [{ ...seed.notes[0], type: 'note', desktopPin: true, content: '[[table:t]]',
    tables: [{ id: 't', rows: 1, cols: 2, cells: [['甲', '乙']], merges: [], diagonals: [] }] }];
  const ctx = await openApp({ seed });
  try {
    await expect.poll(() => ctx.electronApp.windows().some(w => w.url().includes('note.html'))).toBe(true);
    const win = ctx.electronApp.windows().find(w => w.url().includes('note.html'));
    const cell = win.locator('.note-table td').first();
    await expect(cell).toBeVisible();
    const box = await cell.boundingBox();
    const x = box.x + box.width - 4, y = box.y + 8;
    await win.mouse.move(x, y);
    await win.mouse.down();
    await win.mouse.move(x + 38, y, { steps: 5 });
    await win.mouse.up();
    const widths = async () => JSON.parse(await fs.readFile(path.join(ctx.userDataDir, 'notes-data.json'), 'utf8')).notes[0].tables[0].columnWidths;
    await expect.poll(async () => (await widths())?.length).toBe(2);
    await cell.click({ button: 'right', position: { x: 15, y: 8 } });
    await win.getByRole('button', { name: '恢复自动列宽' }).click();
    await expect.poll(widths).toBeUndefined();
    const first = await win.locator('.note-table td').nth(0).boundingBox();
    const second = await win.locator('.note-table td').nth(1).boundingBox();
    await win.mouse.move(first.x + first.width / 2, first.y + first.height / 2);
    await win.mouse.down();
    await win.mouse.move(second.x + second.width / 2, second.y + second.height / 2, { steps: 4 });
    await win.mouse.up();
    await expect(win.locator('.note-table td.box-selected')).toHaveCount(2);
  } finally { await closeApp(ctx); }
});
