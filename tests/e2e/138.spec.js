const { test, expect } = require('@playwright/test');
const { openApp, closeApp, quitKeepData, v128Note, EXPECTED_VERSION } = require('./app-fixture');

function fixture() {
  const notes = [20, 475, 2450].map((x, i) => ({
    ...v128Note('n' + i, x, 45, i + 1), title: '湖边 ' + i, groupId: 'lake',
  }));
  notes[0].links = [{ targetId: 'n1', label: '准备' }];
  return { notes, settings: { viewMode: 'board', lastSeenVersion: EXPECTED_VERSION,
    noteOrder: notes.map(n => n.id), sortMode: 'custom' },
    groups: [{ id: 'lake', name: '出行', color: '#12bba9' }], trash: [] };
}

test('138 桌面场景摘要、临时隐藏、取消钉桌后重启找回及失败重试', async () => {
  const seed = fixture();
  for (const note of seed.notes) note.desktopPin = true;
  let ctx = await openApp({seed});
  try {
    let { win } = ctx;
    const summary = '#desktopNotesSummary';
    const count = '#desktopNotesCount';
    const recent = '#recentUnpinned';
    const scene = '周末出行 · 湖边摄影';
    await expect(win.locator(count)).toHaveText('3');
    await win.evaluate(() => window.api.desktopScene({type:'save', name:'周末出行 · 湖边摄影', ids:['n0','n2']}));
    await expect(win.locator(count)).toHaveText('2/3');
    await expect(win.locator('#desktopSceneName')).toHaveText(scene);
    await win.locator('#btnDesktopVisibility').click();
    await expect(win.locator('#desktopHiddenState')).toBeVisible();
    await win.screenshot({path:test.info().outputPath('scene-closed.png')});
    await win.locator('#btnDesktopVisibility').click();
    await win.locator(summary).click();
    await expect(win.locator('.dn-row.outside-scene')).toHaveText('湖边 1');
    await expect(win.locator('.dn-section')).toHaveText(['当前场景','其他已钉便签']);
    const desk = ctx.electronApp.windows().find(p => p.url().includes('note.html?id=n0'));
    await desk.locator('#dnUnpin').click();
    await expect(win.locator(count)).toHaveText('1/2');
    await expect(win.locator(recent)).toBeVisible();
    await win.locator(recent + ' summary').click();
    await expect(win.locator('.dn-repin')).toHaveText('湖边 0');
    expect(await win.evaluate(() => localStorage.getItem('note-memo.recent-unpinned.v1'))).toBe('["n0"]');
    await win.screenshot({path:test.info().outputPath('scene-recent.png')});
    await win.evaluate(() => saveNow());
    await quitKeepData(ctx.electronApp);
    ctx = await openApp({userDataDir:ctx.userDataDir});
    win = ctx.win;
    await win.locator(summary).click();
    await win.locator(recent + ' summary').click();
    await expect(win.locator('.dn-repin')).toHaveCount(1);
    await ctx.electronApp.evaluate(({ ipcMain }) => {
      let attempts = 0;
      const pin = ipcMain._invokeHandlers.get('note:pin');
      ipcMain.removeHandler('note:pin');
      ipcMain.handle('note:pin', (event, id) => ++attempts === 1 ? false : pin(event,id));
    });
    await win.locator('.dn-repin').click();
    await expect(win.locator('.dn-repin')).toBeEnabled();
    await expect(win.locator(count)).toHaveText('1/2');
    await win.locator('.dn-repin').click();
    await expect(win.locator(count)).toHaveText('2/3');
    await expect(win.locator(recent)).toBeHidden();
    await expect(win.locator('.dn-row[data-id=n0]')).toBeVisible();
    expect(await win.evaluate(() => state.notes.length)).toBe(3);
    expect(await win.evaluate(() => localStorage.getItem('note-memo.recent-unpinned.v1'))).toBeNull();
  } finally { await closeApp(ctx); }
});

const label = win => win.locator('#canvasLinks .note-link-label').first();
const lines = win => win.locator('#canvasLinks .note-link-line');
async function point(win, off = 0) {
  return lines(win).first().evaluate((el, dy) => {
    const p = el.getPointAtLength(el.getTotalLength() * .3).matrixTransform(el.getScreenCTM());
    return [p.x, p.y + dy];
  }, off);
}

test('138 编辑、反转、快捷删除和撤销重做，重启仍保留标签与方向', async () => {
  let ctx = await openApp({ seed: fixture() });
  try {
    const { win } = ctx;
    await label(win).dblclick();
    await expect(win.locator('#pmInput')).toHaveValue('准备');
    await win.locator('#pmInput').fill('傍晚 <相机>');
    await win.keyboard.press('Enter');
    await expect(label(win)).toHaveText('傍晚 <相机>');
    await label(win).click({ button: 'right' });
    await expect(win.locator('#linkActions')).toBeVisible();
    await win.screenshot({ path: test.info().outputPath('actions.png') });
    await win.locator('#linkActions [data-action=reverse]').click();
    await expect(win.locator('#canvasLinks g[data-from=n1] text')).toHaveText('傍晚 <相机>');
    await win.evaluate(() => applyBoardZoomRatio(.8));
    await win.mouse.click(...await point(win, 5));
    await expect(win.locator('.link-selected')).toHaveCount(1);
    await win.keyboard.press('Delete');
    await expect(lines(win)).toHaveCount(0);
    await expect(win.locator('.link-count')).toHaveCount(0);
    await expect(win.locator('#board .note')).toHaveCount(3);
    await win.keyboard.press('Control+z');
    await expect(lines(win)).toHaveCount(1);
    await win.keyboard.press('Control+Shift+z');
    await expect(lines(win)).toHaveCount(0);
    await win.keyboard.press('Control+z');
    await expect(lines(win)).toHaveCount(1);
    await win.evaluate(() => saveNow());
    await quitKeepData(ctx.electronApp);
    ctx = await openApp({ userDataDir: ctx.userDataDir });
    await expect(ctx.win.locator('#canvasLinks g[data-from=n1] text')).toHaveText('傍晚 <相机>');
  } finally { await closeApp(ctx); }
});

test('138 反向冲突不覆盖、编辑与涂鸦不误删，支持按需显示与右键解除', async () => {
  const seed = fixture();
  seed.notes[1].links = [{ targetId: 'n0', label: '参考' }];
  const ctx = await openApp({ seed });
  const { win } = ctx;
  try {
    await label(win).click({ button: 'right' });
    await win.locator('#linkActions [data-action=reverse]').click();
    await expect(win.locator('#toast')).toContainText('已有此关联');
    await expect(lines(win)).toHaveCount(2);
    await label(win).click();
    await win.locator('.note[data-id=n0] .note-title').focus();
    await win.keyboard.press('Delete');
    await expect(lines(win)).toHaveCount(2);
    const [x,y] = await point(win);
    await win.locator('#btnCanvasDraw').click();
    await win.mouse.move(x,y);
    await win.mouse.down();
    await win.mouse.move(x+35,y+24,{steps:5});
    await win.mouse.up();
    await win.keyboard.press('Escape');
    await expect(win.locator('#board > .canvas-ink path')).toHaveCount(1);
    await expect(lines(win)).toHaveCount(2);
    await win.evaluate(() => {state.settings.showCanvasLinks = false; renderAll();});
    await win.locator('.note[data-id=n0]').hover();
    await label(win).click({button:'right'});
    await win.locator('#linkActions [data-action=remove]').click();
    expect(await win.evaluate(() => state.notes.flatMap(n => n.links || []).map(l=>l.label))).toEqual(['参考']);
  } finally { await closeApp(ctx); }
});

test('138 搜索定位支持输入法、连续查找及恢复原分组、搜索词、缩放和滚动', async () => {
  const ctx = await openApp({ seed: fixture() });
  const { win } = ctx;
  try {
    const input = win.locator('#searchInput');
    await win.evaluate(() => setFilter('group', 'lake'));
    const initialHeight = await win.locator('.search-box').evaluate(el => el.offsetHeight);
    await input.fill('湖边');
    expect(await win.locator('.search-box').evaluate(el => el.offsetHeight)).toBe(initialHeight);
    await win.evaluate(() => {
      applyBoardZoomRatio(1.2);
      document.querySelector('#canvas').scrollLeft = 366;
    });
    await input.dispatchEvent('keydown', { key:'Enter', isComposing:true, bubbles:true });
    await expect(win.locator('#btnLinkBack')).toBeHidden();
    await input.press('Shift+Enter');
    await expect(win.locator('.link-destination')).toHaveAttribute('data-id','n2');
    await expect(win.locator('.link-destination')).toBeInViewport();
    await expect(input).toBeFocused();
    await win.locator('#searchLocate').click();
    await expect(win.locator('.link-destination')).toHaveAttribute('data-id','n0');
    await win.locator('#board [data-id=n0] .link-count').click();
    await win.locator('#linkNavigator button').first().click();
    await expect(win.locator('.link-destination')).toHaveAttribute('data-id','n1');
    await expect(input).toHaveValue('');
    await win.evaluate(() => applyBoardZoomRatio(.9));
    await win.screenshot({path:test.info().outputPath('locate.png')});
    await win.locator('#btnLinkBack').click();
    expect(await win.evaluate(() => [filter.group,filter.query,boardZoom(),document.querySelector('#canvas').scrollLeft])).toEqual(['lake','湖边',1.2,366]);
    await expect(input).toBeFocused();
    await win.locator('#board [data-id=n0] .memo-search-locate').click();
    await expect(win.locator('#board [data-id=n0] .note-title')).toBeFocused();
    await expect(win.locator('.link-destination')).toHaveAttribute('data-id','n0');
    await win.locator('#btnLinkBack').click();
    await input.press('Enter');
    await input.fill('找不到的词');
    await expect(win.locator('#searchLocate')).toBeHidden();
    await expect(win.locator('#btnLinkBack')).toBeHidden();
  } finally { await closeApp(ctx); }
});

test('138 窄窗深色组件连线，无标签双击编辑、Esc 取消与批量模式隔离', async () => {
  const seed = fixture();
  seed.notes.pop();
  seed.notes[0].gadget = { kind: 'timer', minutes: 25, remaining: 1500000, text: '湖边' };
  seed.notes[0].links[0].label = '';
  seed.notes[1].gadget = { kind: 'calendar', entries: {} };
  Object.assign(seed.settings, { language: 'en', appearanceMode: 'dark', topBarAcrylic: true,
    topBarOpacity: 55, backgroundImage: 'data:image/svg+xml;base64,' +
      Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32"><rect width="32" height="32" fill="#233243"/></svg>').toString('base64') });
  const ctx = await openApp({ seed });
  const { win } = ctx;
  try {
    await ctx.electronApp.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()
      .find(w => w.webContents.getURL().includes('index.html')).setContentSize(680, 560));
    await win.evaluate(() => applyBoardZoomRatio(.8));
    await expect(lines(win)).toHaveCount(1);
    await win.waitForFunction(() => window.innerWidth < 820);
    await win.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    const coords = await point(win);
    expect(await win.evaluate(([x,y]) => document.elementFromPoint(x,y)?.getAttribute('class'), coords)).toBe('link-hit');
    await win.mouse.dblclick(...coords);
    await expect(win.locator('#pmInput')).toBeVisible({timeout: 2000});
    await win.locator('#pmInput').fill('Focus');
    await win.keyboard.press('Enter');
    await label(win).click({button: 'right'});
    const menu = win.locator('#linkActions');
    await expect(menu).toBeInViewport({ratio: .99});
    await expect(menu).toContainText('Reverse direction');
    await win.screenshot({path:test.info().outputPath('narrow.png')});
    await menu.locator('[data-action=edit]').click();
    await win.locator('#pmInput').fill('Cancel');
    await win.keyboard.press('Escape');
    await expect(label(win)).toHaveText('Focus');
    await label(win).click();
    await win.keyboard.press('Escape');
    await win.keyboard.press('Delete');
    await expect(lines(win)).toHaveCount(1);
    await win.evaluate(() => toggleMultiSelect());
    await expect(win.locator('#canvasLinks .link-hit')).toHaveCount(0);
    await win.evaluate(() => toggleMultiSelect());
    await label(win).click({button: 'right'});
    await menu.locator('[data-action=reverse]').click();
    await expect(win.locator('#canvasLinks g[data-from=n1] text')).toHaveText('Focus');
    await expect(win.locator('.gadget-timer')).not.toHaveAttribute('data-running', /.*/);
    await win.locator('#searchInput').fill('湖边');
    await win.locator('#searchInput').press('Enter');
    await expect(win.locator('#btnLinkBack')).toBeVisible();
    await win.screenshot({path:test.info().outputPath('narrow-search.png')});
    await label(win).click({button:'right'});
    await win.keyboard.press('Delete');
    await expect(lines(win)).toHaveCount(0);
    await expect(win.locator('.canvas-gadget')).toHaveCount(2);
  } finally { await closeApp(ctx); }
});
