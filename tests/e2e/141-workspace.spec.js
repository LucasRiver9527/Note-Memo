const { test, expect } = require('@playwright/test');
const { openApp, closeApp, quitKeepData, searchViewSeed, v128Note, ux01ReadData } = require('./app-fixture.js');

function oneCard() {
  const seed = searchViewSeed();
  seed.groups[0].name = '周末计划';
  seed.notes = [{
    ...v128Note('home', 50, 92, 1), title: '去湖边走走', groupId: 'family',
    content: '周六 09:00 北门集合\n沿湖慢慢走，记得带上相机。', color: '#bdf5e1', w: 284
  }];
  return seed;
}

const home = '#board .note[data-id="home"]';
const rows = '#board .note';
const prompt = '#canvasLinkPrompt';
const menu = '.link-create-menu';
const handle = '#canvasLinkHandle';
const paths = '#canvasLinks .note-link-line';

async function blank(win) {
  const box = await win.locator('#canvas').boundingBox();
  return [box.x + Math.min(535, box.width - 45), box.y + Math.min(250, box.height / 2)];
}

async function pull(win, to, source = home) {
  await win.locator(source).hover();
  const grip = win.locator(handle);
  await expect(grip).toBeVisible();
  await grip.hover();
  await win.mouse.down();
  await win.mouse.move(...to, { steps: 8 });
  await expect(win.locator('#canvasLinks .link-preview')).toHaveCount(1);
}

test('从唯一一张便签拉线，取消无残留，确认后整步撤销、重做和重启', async ({}, info) => {
  let ctx = await openApp({ seed: oneCard(), enableMotion:true });
  try {
    const { win } = ctx;
    const to = await blank(win);
    await pull(win, to);
    await win.keyboard.press('Escape');
    await win.mouse.up();
    await expect(win.locator(prompt)).toBeHidden();
    await expect(win.locator(menu)).toHaveCount(0);
    await pull(win, to);
    await win.mouse.up();
    await expect(win.locator(menu)).toBeVisible();
    await win.keyboard.press('Escape');
    await expect(win.locator(rows)).toHaveCount(1);
    await expect(win.locator('#btnUndo')).toBeDisabled();
    await pull(win, to);
    await win.mouse.up();
    await win.screenshot({ path:info.outputPath('link.png') });
    await win.locator(menu + ' [data-kind=note]').click();
    const created = win.locator(rows + ':not([data-id="home"])');
    await expect(created.locator('.note-content')).toBeFocused();
    await expect(win.locator(paths)).toHaveCount(1);
    const id = await created.getAttribute('data-id');
    await win.locator('#btnUndo').click();
    await expect(win.locator(rows)).toHaveCount(1);
    expect(await win.evaluate(() => state.notes[0].links || [])).toEqual([]);
    await win.locator('#btnRedo').click();
    await expect(win.locator(paths)).toHaveCount(1);
    await created.locator('.note-content').fill('带上一卷胶片');
    await expect.poll(async () => (await ux01ReadData(ctx.userDataDir)).notes.find(n => n.id === id)?.content).toContain('带上一卷胶片');
    await quitKeepData(ctx.electronApp);
    ctx = await openApp({ userDataDir:ctx.userDataDir });
    await expect(ctx.win.locator(paths)).toHaveCount(1);
    const notes = await ctx.win.evaluate(() => state.notes);
    expect(notes.find(n => n.id === id).groupId).toBe('family');
    expect(notes.find(n => n.id === 'home').links).toEqual([{ targetId:id, label:'' }]);
    const target = await ctx.win.locator(home).boundingBox();
    await pull(ctx.win, [target.x + 70, target.y + 70], rows + ':not([data-id="home"])');
    await ctx.win.mouse.up();
    await expect(ctx.win.locator(prompt)).toBeHidden();
    expect(await ctx.win.evaluate(id => state.notes.find(n => n.id === id).links, id)).toEqual([{ targetId:'home', label:'' }]);
    await expect(ctx.win.locator(rows)).toHaveCount(2);
  } finally { await closeApp(ctx); }
});

test('免拖动关联支持待办、日历、计时，搜索下创建保留筛选', async ({}, info) => {
  const ctx = await openApp({ seed:oneCard() });
  try {
    const { win } = ctx;
    await win.locator('#btnCanvasLink').click();
    await win.keyboard.press('Enter');
    await expect(win.locator('#btnCanvasLinkCreate')).toBeVisible();
    await win.keyboard.press('Enter');
    await win.keyboard.press('ArrowDown');
    await win.keyboard.press('Enter');
    await expect(win.locator(rows + ' .todo-text')).toBeFocused();
    await win.locator(rows + ' .todo-text').fill('给相机充电');
    await win.locator(rows + ' .todo-text').blur();
    await expect(win.locator('#board .todo-text')).toHaveValue('给相机充电');
    await win.locator(home).hover();
    await win.screenshot({ path:info.outputPath('board.png') });
    await win.locator('#btnUndo').click();
    await expect(win.locator(rows)).toHaveCount(1);
    await win.locator(home).hover();
    await win.locator(handle).click();
    await win.mouse.click(...await blank(win));
    await win.locator(menu + ' [data-kind=calendar]').click();
    await expect(win.locator(rows + ' .gadget-days button:focus')).toHaveCount(1);
    await win.locator('#btnUndo').click();
    await win.locator('#searchInput').fill('北门');
    await win.locator('#btnCanvasLink').click();
    await win.locator(home).click();
    await win.locator('#btnCanvasLinkCreate').click();
    await win.locator(menu + ' [data-kind=timer]').click();
    await expect(win.locator('#searchInput')).toHaveValue('北门');
    await expect(win.locator('#toast')).toContainText('当前筛选下不可见');
    await expect(win.locator(rows)).toHaveCount(1);
    await win.locator('#searchInput').fill('');
    await expect(win.locator('.gadget-start')).toBeVisible();
    await expect(win.locator(paths)).toHaveCount(1);
  } finally { await closeApp(ctx); }
});

test('原位试色不写存档、修改时间或撤销栈，自定义色须明确确认', async ({}, info) => {
  const seed = oneCard();
  const ctx = await openApp({ seed });
  try {
    const { win } = ctx;
    const card = win.locator(home);
    const palette = win.locator('.color-pop.note-palette');
    const open = async () => {
      await card.hover();
      await card.locator('.t-color').click();
      await expect(palette).toBeVisible();
    };
    const rendered = () => card.evaluate(el => el.style.getPropertyValue('--note-color'));
    const snapshot = () => win.evaluate(() => [state.notes[0].color, state.notes[0].updatedAt, UndoHistory.stacks().undoStack.length]);
    const before = await snapshot();
    await open();
    const dark = palette.locator('.swatch').first();
    await dark.hover();
    expect(await rendered()).toBe('#000000');
    expect(await snapshot()).toEqual(before);
    await win.mouse.move(...await blank(win));
    expect(await rendered()).toBe(before[0]);
    await win.keyboard.press('Escape');
    await card.hover();
    await card.locator('.t-color').press('Enter');
    await win.keyboard.press('Tab');
    await expect(dark).toBeFocused();
    expect(await rendered()).toBe('#000000');
    await win.keyboard.press('ArrowDown');
    expect(await rendered()).toBe('#1f3d33');
    await win.screenshot({ path:info.outputPath('palette.png') });
    await win.keyboard.press('Escape');
    await expect(palette).toHaveCount(0);
    expect(await rendered()).toBe(before[0]);
    await open();
    const custom = palette.locator('input[type=color]');
    const change = () => custom.evaluate(el => {
      el.value = '#348963';
      el.dispatchEvent(new Event('input', { bubbles:true }));
    });
    await change();
    expect(await rendered()).toBe('#348963');
    await win.mouse.click(...await blank(win));
    await expect(palette).toHaveCount(0);
    expect(await rendered()).toBe(before[0]);
    expect(await snapshot()).toEqual(before);
    expect((await ux01ReadData(ctx.userDataDir)).notes[0]).toMatchObject({ color:before[0], updatedAt:before[1] });
    await open();
    await change();
    await palette.locator('.palette-custom button').click();
    await expect.poll(async () => (await ux01ReadData(ctx.userDataDir)).notes[0].color).toBe('#348963');
    expect((await snapshot())[2]).toBe(before[2] + 1);
    await win.locator('#btnUndo').click();
    expect(await rendered()).toBe(before[0]);
    await open();
    await dark.press('Enter');
    expect((await snapshot())[0]).toBe('#000000');
  } finally { await closeApp(ctx); }
});

test('深色窄窗连续切换、减少动效、缩放和涂鸦时的关联入口', async ({}, info) => {
  const seed = oneCard();
  Object.assign(seed.settings, { appearanceMode:'dark', language:'en', topBarAcrylic:true, accent:'#9c8dff' });
  const ctx = await openApp({ seed, enableMotion:true });
  const { win } = ctx;
  try {
    const resize = async width => {
      await ctx.electronApp.evaluate(({ BrowserWindow }, w) => BrowserWindow.getAllWindows()[0].setSize(w, 560), width);
      await expect.poll(() => win.evaluate(() => innerWidth)).toBe(width);
    };
    await resize(1122);
    const rail = win.locator('.view-toggle');
    const indicator = property => rail.evaluate((el, prop) => getComputedStyle(el, '::before')[prop], property);
    const checkSwitch = async () => {
      const positions = () => rail.locator('.view-btn').evaluateAll(buttons =>
        buttons.map(b => Math.round(b.getBoundingClientRect().left)));
      const before = await positions();
      for (const id of ['viewTodo', 'viewMemo', 'viewDoc', 'viewBoard']) {
        await win.locator('#' + id).click();
        await expect(win.locator('#' + id)).toHaveAttribute('aria-pressed', 'true');
        expect(await positions()).toEqual(before);
      }
      await expect.poll(() => indicator('transform')).toBe('matrix(1, 0, 0, 1, 0, 0)');
    };
    expect(await indicator('transitionDuration')).not.toBe('0s');
    await checkSwitch();
    await win.locator('#btnSidebarToggle').click();
    await expect(win.locator('#titlebar .view-toggle')).toBeVisible();
    await win.emulateMedia({ reducedMotion:'reduce' });
    await expect.poll(() => indicator('transitionDuration')).toBe('0s');
    await checkSwitch();
    await win.locator('#btnSidebarToggle').click();
    await resize(740);
    const card = win.locator(home);
    await card.hover();
    await expect(win.locator(handle)).toBeVisible();
    await win.mouse.move(10, 10);
    await card.locator('.note-title').focus();
    await expect(win.locator(handle)).toBeVisible();
    await win.evaluate(() => applyBoardZoomRatio(.75, { mode:'reset' }));
    await expect(win.locator(handle)).toBeHidden();
    await card.locator('.note-title').blur();
    await card.hover();
    await expect(win.locator(handle)).toBeVisible();
    await win.screenshot({ path:info.outputPath('dark.png'), scale:'css' });
    const board = await win.locator('#canvas').boundingBox();
    const to = [board.x + board.width - 26, board.y + board.height - 28];
    await pull(win, to);
    await win.mouse.up();
    await expect(win.locator(menu)).toBeVisible();
    const box = await win.locator(menu).boundingBox();
    expect(box.x + box.width).toBeLessThan(740);
    expect(box.y + box.height).toBeLessThan(560);
    await win.screenshot({ path:info.outputPath('dark-create.png'), scale:'css' });
    await win.locator(menu + ' [data-kind=timer]').click();
    await expect(win.locator('.gadget-start')).toBeFocused();
    await expect(win.locator(paths)).toHaveCount(1);
    await win.locator('#btnWorkspaceNav').click();
    await win.locator('#btnCanvasDraw').click();
    await card.hover();
    await expect(win.locator(handle)).toBeHidden();
  } finally { await closeApp(ctx); }
});

test('文字试色只覆盖选区，取消不改富文本，确认不改整张便签的文字颜色', async ({}, info) => {
  const seed = oneCard();
  seed.settings.ctxMenuMode = 'full';
  const ctx = await openApp({ seed });
  try {
    const { win } = ctx;
    const editor = win.locator(home + ' .note-content');
    const before = await editor.innerHTML();
    const swatch = win.locator('.note-palette .swatch[aria-label$="#c0392b"]');
    const open = async () => {
      await editor.evaluate(el => {
        el.focus();
        getSelection().setBaseAndExtent(el.firstChild, 0, el.firstChild, 2);
        const { x, y } = el.getBoundingClientRect();
        el.dispatchEvent(new MouseEvent('contextmenu', { bubbles:true, cancelable:true, clientX:x + 10, clientY:y + 10 }));
      });
      await win.locator('.ctx-menu button:has(use[href="#ui-color"])').click();
      await swatch.hover();
      expect(await win.evaluate(() => CSS.highlights.has('note-ink-preview'))).toBe(true);
      expect(await editor.evaluate(el => getComputedStyle(el, '::selection').color)).toBe('rgb(192, 57, 43)');
      expect(await editor.innerHTML()).toBe(before);
    };
    await open();
    await win.screenshot({path:info.outputPath('inline.png'),scale:'css'});
    await win.keyboard.press('Escape');
    expect(await win.evaluate(() => CSS.highlights.has('note-ink-preview'))).toBe(false);
    expect(await editor.innerHTML()).toBe(before);
    await open();
    await swatch.click();
    await expect.poll(() => editor.innerHTML()).not.toBe(before);
    expect(await win.evaluate(() => state.notes[0].textColor)).toBeFalsy();
    expect(await win.evaluate(() => CSS.highlights.has('note-ink-preview'))).toBe(false);
    await editor.press('Control+z');
    await expect.poll(() => editor.innerHTML()).toBe(before);
  } finally { await closeApp(ctx); }
});

test('连续拉线保留分组坐标，松到画布以外不新建', async () => {
  const seed = oneCard();
  seed.notes[0].positionAll = { x:365, y:230 };
  const ctx = await openApp({seed});
  try {
    const {win} = ctx;
    await win.locator('#filterbar').getByText('周末计划', {exact:true}).click();
    const to = await blank(win);
    await pull(win,to);
    await win.mouse.move(45,50);
    await win.mouse.up();
    await expect(win.locator(prompt)).toBeHidden();
    await expect(win.locator('#btnUndo')).toBeDisabled();
    await pull(win,to);
    await win.mouse.up();
    await win.locator(menu + ' [data-kind=note]').click();
    const second = rows + ':not([data-id="home"])';
    const box = await win.locator('#canvas').boundingBox();
    // This is where the keyboard prompt normally sits. It must not intercept the drag.
    await pull(win, [box.x + box.width/2, box.y + box.height - 60], second);
    await win.mouse.up();
    await win.locator(menu + ' [data-kind=todo]').click();
    await expect(win.locator(rows)).toHaveCount(3);
    await expect(win.locator(paths)).toHaveCount(2);
    const snapshot = await win.evaluate(() => state.notes);
    const root = snapshot.find(n => n.id === 'home');
    const child = snapshot.find(n => n.id === root.links[0].targetId);
    expect(snapshot.find(n => n.id === child.links[0].targetId).type).toBe('todo');
    expect(child.x).toBeGreaterThan(350);
    expect(snapshot.every(n => n.groupId === 'family')).toBe(true);
    for (const all of [false,true]) {
      const placed = [];
      for (const note of snapshot) {
        const {x,y} = all ? note.positionAll : note;
        expect(placed.every(n => x >= n.x+n.w || x+note.w <= n.x || y >= n.y+n.h || y+note.h <= n.y)).toBe(true);
        placed.push({x,y,w:note.w,h:note.h});
      }
    }
    await win.locator('#btnUndo').click();
    await expect(win.locator(rows)).toHaveCount(2);
    await expect(win.locator(paths)).toHaveCount(1);
  } finally { await closeApp(ctx); }
});
