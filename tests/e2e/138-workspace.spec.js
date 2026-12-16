const { test, expect } = require('@playwright/test');
const { openApp, closeApp, v128Note, EXPECTED_VERSION, ux01ReadData } = require('./app-fixture');

const seed = notes => ({ notes, groups: [], trash: [], settings: {
  lastSeenVersion: EXPECTED_VERSION, language: 'zh', viewMode: 'board', appearanceMode: 'light'
}});

test('138 空画布提供真实速记入口，按快捷键设置提示，已有笔迹不遮挡', async () => {
  const ctx = await openApp({seed:seed([])});
  const {win,electronApp} = ctx;
  try {
    const quick = win.locator('#btnEmptyQuick');
    await expect(quick.locator('kbd')).toHaveText('Ctrl+Shift+N');
    await expect(win.locator('#emptyPinTip')).toBeVisible();
    await win.screenshot({path:test.info().outputPath('empty.png')});
    const opening = electronApp.waitForEvent('window', p => p.url().endsWith('/quick-capture.html'));
    await quick.click();
    const capture = await opening;
    await expect(capture.locator('#content')).toBeFocused();
    await capture.keyboard.press('Escape');
    await win.evaluate(() => {
      state.settings.shortcuts = {createNote:'CommandOrControl+Alt+Y'};
      state.settings.appearanceMode = 'dark';
      state.settings.language = 'en';
      state.settings.backgroundImage = 'data:image/svg+xml;base64,' + btoa('<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32"><rect width="32" height="32" fill="#364862"/></svg>');
      state.settings.topBarAcrylic = true;
      applyLanguage(); applyTheme(); renderAll();
    });
    await expect(quick.locator('kbd')).toHaveText('Ctrl+Alt+Y');
    await electronApp.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()
      .find(w=>w.webContents.getURL().includes('/index.html')).setContentSize(640,420));
    await win.waitForFunction(()=>innerWidth<=650);
    await expect(win.locator('#emptyPinTip')).toBeInViewport({ratio: .99});
    await win.screenshot({path:test.info().outputPath('empty-dark.png')});
    await win.evaluate(() => {
      renderShortcutPanel();
      const mode = document.getElementById('globalCreateMode');
      mode.value = 'workspace';
      mode.dispatchEvent(new Event('change'));
    });
    await expect(quick.locator('kbd')).toBeHidden();
    await expect(win.locator('#btnAdd')).toHaveAttribute('title', 'New note (Ctrl+Alt+Y)');
    await win.evaluate(() => {
      state.settings.boardInk = { [layoutScopeKey()]: [{tool:'pen', color:'auto',width:3,points:[[40,40],[150,65]]}] };
      renderAll();
    });
    await expect(win.locator('#emptyHint')).toBeHidden();
    await win.locator('#board').dblclick({position:{x:75,y:90}});
    await expect(win.locator('#board .note')).toHaveCount(1);
    await win.locator('#searchInput').fill('no-match');
    await expect(win.locator('#btnClearFilters')).toBeVisible();
    await expect(quick).toBeHidden();
  } finally { await closeApp(ctx); }
});

test('138 调整尺寸显示画布实际大小，松开提交，Esc、无位移和失焦不留历史', async () => {
  const ctx = await openApp({seed:seed([v128Note('a',60,50,1)])});
  const {win} = ctx;
  try {
    const hint = win.locator('.resize-readout');
    const handle = win.locator('.resize-handle');
    const size = () => win.evaluate(() => [state.notes[0].w,state.notes[0].h,UndoHistory.stacks().undoStack.length]);
    const drag = async (dx,dy) => {
      const {x,y,width,height}=await handle.boundingBox();
      const x0=Math.round(x+width/2), y0=Math.round(y+height/2);
      await win.mouse.move(x0,y0);
      await win.mouse.down();
      await win.mouse.move(x0+dx,y0+dy,{steps:4});
    };
    await win.evaluate(() => applyBoardZoomRatio(.8));
    await handle.click();
    expect(await size()).toEqual([240,200,0]);
    await drag(80,40);
    await expect(hint).toHaveText('340 × 250');
    expect(await size()).toEqual([240,200,0]);
    await win.screenshot({path:test.info().outputPath('resize.png')});
    await win.keyboard.press('Escape');
    await win.mouse.up();
    await expect(hint).toHaveCount(0);
    expect(await size()).toEqual([240,200,0]);
    await drag(56,24);
    await win.evaluate(() => window.dispatchEvent(new Event('blur')));
    await win.mouse.up();
    await expect(hint).toHaveCount(0);
    expect(await size()).toEqual([240,200,0]);
    await drag(80,40);
    await win.mouse.up();
    await expect(hint).toHaveCount(0);
    expect(await size()).toEqual([340,250,1]);
    await win.evaluate(() => saveNow());
    expect((await ux01ReadData(ctx.userDataDir)).notes[0]).toMatchObject({w:340,h:250});
    await win.evaluate(() => undo());
    expect(await size()).toEqual([240,200,0]);
    await win.evaluate(() => redo());
    expect(await size()).toEqual([340,250,1]);
  } finally { await closeApp(ctx); }
});

test('138 大画布连续搜索复用未改卡片，替换、删除、切换视图与关联不串数据', async () => {
  const notes = Array.from({length:220},(_,i)=>v128Note('n'+i,20+280*(i%4),20+240*Math.floor(i/4),i+1));
  notes[0].links = [{targetId:'n1',label:'准备'}];
  notes[1].content = 'A & B <x> **湖边**';
  notes[2].content = '蓝调时刻';
  notes[3].ink = [{tool:'pen',color:'auto',width:3,points:[[5,5],[70,50]]}];
  const ctx = await openApp({seed:seed(notes)});
  const {win} = ctx;
  try {
    const search = win.locator('#searchInput');
    const card = id => win.locator('#board .note[data-id="'+id+'"]');
    await win.evaluate(()=>{window.originalCard=boardEls.get('n3');});
    await search.fill('蓝调');
    await expect(win.locator('#board .note')).toHaveCount(1);
    await expect(win.locator('#canvasLinks')).toHaveCount(0);
    await win.evaluate(()=>{
      state.notes[0].title='新的标题';
      state.notes[4]={...state.notes[4],content:'替换后的正文'};
      state.notes.splice(5,1);
    });
    await search.fill('湖边');
    await expect(card('n1').locator('mark')).toHaveText('湖边');
    await search.fill('');
    await expect(win.locator('#board .note')).toHaveCount(219);
    expect(await win.evaluate(()=>boardEls.get('n3')===window.originalCard)).toBe(true);
    await expect(card('n0').locator('.note-title')).toHaveValue('新的标题');
    await expect(card('n4').locator('.note-content')).toHaveText('替换后的正文');
    await expect(card('n5')).toHaveCount(0);
    await expect(card('n3').locator('.canvas-ink path')).toHaveCount(1);
    await expect(win.locator('.note-link-line')).toHaveCount(1);
    await expect(win.locator('.link-count')).toHaveCount(2);
    await expect(win.locator('#board .memo-search')).toHaveCount(0);
    await card('n3').locator('.note-title').fill('成功编辑');
    expect(await win.evaluate(()=>state.notes[3].title)).toBe('成功编辑');
    await search.fill('蓝调');
    await win.evaluate(()=>{setViewMode('memo');setViewMode('board');});
    await search.fill('');
    expect(await win.evaluate(()=>boardEls.get('n3')!==window.originalCard)).toBe(true);
    await expect(card('n3').locator('.note-title')).toHaveValue('成功编辑');
  } finally { await closeApp(ctx); }
});
