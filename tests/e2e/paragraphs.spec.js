const { test, expect } = require('@playwright/test');
const { openApp, closeApp, quitKeepData, ux01ReadData, v128DocSeed, v128Note, pinBoardNote } = require('./app-fixture');

test('多行正文从文档回车、预览、切换视图到钉窗粘贴和重启不丢段落', async () => {
  const raw = '## 出发\n带水\n\n## 日落\n湖边\n## 回程';
  let ctx = await openApp({seed:v128DocSeed([{...v128Note('lake',45,45,1),content:''}])});
  try {
    const {win} = ctx;
    await win.locator('.doc-pick-item').click();
    const editor = win.locator('#docContent');
    await editor.focus();
    for (const [i, line] of raw.split('\n').entries()) {
      if (i) await win.keyboard.press('Enter');
      if (line) await win.keyboard.insertText(line);
    }
    await expect.poll(() => win.evaluate(() => state.notes[0].content)).toBe(raw);
    await win.locator('#btnDocPreview').click();
    await expect(editor.locator('[role=heading]')).toHaveText(['出发','日落','回程']);
    await win.locator('#btnDocPreview').click();
    await win.locator('#btnDocBack').click();
    await win.locator('#viewBoard').click();
    await expect.poll(() => win.locator('#board .note-content').textContent()).toBe(raw);
    await pinBoardNote(win);
    const desk = () => ctx.electronApp.windows().find(p => p.url().endsWith('/note.html?id=lake'));
    await expect.poll(() => !!desk()).toBe(true);
    const body = desk().locator('#dnText');
    await expect.poll(() => body.textContent()).toBe(raw);
    await ctx.electronApp.evaluate(({ipcMain}) => {
      ipcMain.removeHandler('clipboard:read-files');
      ipcMain.handle('clipboard:read-files', () => []);
    });
    const next = '第一行\n第二行\n\n最后一段';
    await body.press('Control+a');
    await body.evaluate((el, text) => {
      const clipboardData = new DataTransfer();
      clipboardData.setData('text/plain', text);
      el.dispatchEvent(new ClipboardEvent('paste', {bubbles:true, cancelable:true, clipboardData}));
    }, next);
    await expect.poll(async () => (await ux01ReadData(ctx.userDataDir)).notes[0].content).toBe(next);
    await quitKeepData(ctx.electronApp);
    ctx = await openApp({userDataDir:ctx.userDataDir});
    await expect.poll(() => !!desk()).toBe(true);
    await expect.poll(() => desk().locator('#dnText').textContent()).toBe(next);
    expect(await ctx.win.evaluate(() => state.notes[0].content)).toBe(next);
  } finally { await closeApp(ctx); }
});
