const { test, expect } = require('@playwright/test');
const { openApp, closeApp, quitKeepData, EXPECTED_VERSION, ux01ReadData, v128Note } = require('./app-fixture');

test('138 工作流：速记、涂鸦、关联专注、切换场景、重启后找回并返回搜索', async () => {
  const data = {
    settings: { viewMode: 'board', lastSeenVersion: EXPECTED_VERSION, language: 'zh' },
    groups: [{id:'lake', name:'湖边', color:'#488076'}], trash: [],
    notes: [{ ...v128Note('home', 20, 20, 1), desktopPin:true }]
  };
  let ctx = await openApp({seed: data});
  const visible = id => ctx.electronApp.evaluate(({BrowserWindow}, key) =>
    BrowserWindow.getAllWindows().find(w => w.webContents.getURL().includes('note.html?id=' + key))?.isVisible(), id);
  const paths = page => page.locator('svg.desktop-ink path, .note > .canvas-ink path')
    .evaluateAll(els => els.map(el => el.getAttribute('d')));
  try {
    const { win, electronApp } = ctx;
    // Exercise the registered callback without sending a system-wide key.
    await electronApp.evaluate(({ globalShortcut }) => {
      const register = globalShortcut.register.bind(globalShortcut);
      globalShortcut.register = (key, callback) => {
        if (key === 'CommandOrControl+Shift+N') globalThis.captureShortcut = callback;
        return register(key, callback);
      };
    });
    await win.evaluate(() => window.api.setShortcuts({}));
    const opening = electronApp.waitForEvent('window', p => p.url().endsWith('/quick-capture.html'));
    await electronApp.evaluate(() => globalThis.captureShortcut());
    const quick = await opening;
    await quick.locator('#content').fill('傍晚去湖边拍照');
    await quick.locator('#group').selectOption('lake');
    await quick.locator('#content').press('Control+Enter');
    const note = win.locator('#board .note:not(.canvas-gadget)');
    await expect(note.locator('.note-content')).toHaveText('傍晚去湖边拍照');
    const id = await note.getAttribute('data-id');
    await win.locator('#btnCanvasDraw').click();
    const rect = await note.boundingBox();
    await win.mouse.move(rect.x+30, rect.y+90);
    await win.mouse.down();
    await win.mouse.move(rect.x+135, rect.y+105, {steps: 6});
    await win.mouse.up();
    await win.keyboard.press('Escape');
    const ink = await paths(win);
    expect(ink).toHaveLength(1);
    await win.locator('#canvasGadgetEntries [data-gadget=timer]').click();
    const timer = win.locator('#board .gadget-timer');
    await expect(timer).toBeVisible();
    const timerId = await timer.getAttribute('data-id');
    await win.locator('#btnCanvasLink').click();
    for (const card of [note, timer]) {
      const r = await card.boundingBox();
      await win.mouse.click(r.x + r.width/2, r.y + r.height/2);
    }
    await expect(win.locator('#canvasLinks .note-link-line')).toHaveCount(1);
    await note.locator('.t-desktop').press('Enter');
    await expect.poll(() => visible(id)).toBe(true);
    const desk = () => ctx.electronApp.windows().find(w => w.url().includes('note.html?id=' + id));
    await expect.poll(() => paths(desk())).toEqual(ink);
    await desk().locator('#dnTitle').fill('湖边日落');
    await win.locator('#desktopNotesSummary').click();
    await win.locator('#sceneNew').click();
    await win.locator('.scene-dialog form > input').fill('摄影');
    await win.locator('.scene-dialog input[value=home]').uncheck();
    await win.locator('.scene-dialog button[type=submit]').click();
    await expect.poll(() => visible('home')).toBe(false);
    await win.locator('#sceneSelect').selectOption('');
    await expect.poll(() => visible('home')).toBe(true);
    await win.locator('#sceneSelect').selectOption({label:'摄影'});
    await expect.poll(() => visible('home')).toBe(false);
    await expect.poll(async () => (await ux01ReadData(ctx.userDataDir)).notes.find(n => n.id === id).title).toBe('湖边日落');
    await quitKeepData(electronApp);
    ctx = await openApp({userDataDir:ctx.userDataDir});
    const page = ctx.win;
    await expect.poll(() => visible('home')).toBe(false);
    await expect.poll(() => visible(id)).toBe(true);
    await expect.poll(() => paths(desk())).toEqual(ink);
    await expect(desk().locator('#dnTitle')).toHaveValue('湖边日落');
    await desk().locator('#dnUnpin').click();
    await expect.poll(() => paths(page)).toEqual(ink);
    await page.evaluate(() => { setFilter('group', 'lake'); applyBoardZoomRatio(1.2); });
    const input = page.locator('#searchInput');
    await input.fill('日落');
    await input.press('Enter');
    await expect(page.locator('.link-destination')).toHaveAttribute('data-id', id);
    await page.locator('#board .link-count').click();
    await page.locator('#linkNavigator button').first().click();
    await expect(page.locator('.link-destination')).toHaveAttribute('data-id', timerId);
    await page.locator('#btnLinkBack').click();
    await expect(input).toHaveValue('日落');
    await expect(input).toBeFocused();
    expect(await page.evaluate(() => [filter.group,boardZoom()])).toEqual(['lake',1.2]);
    expect(await paths(page)).toEqual(ink);
  } finally { await closeApp(ctx); }
});
