const { test, expect } = require('@playwright/test');
const { openApp, closeApp, quitKeepData, v128Note, EXPECTED_VERSION, ux01ReadData } = require('./app-fixture');

function seed() {
  return { settings: { viewMode: 'board', lastSeenVersion: EXPECTED_VERSION }, groups: [], trash: [],
    notes: [
      { ...v128Note('guide', 15, 12, 1), title: '徒步路线', content: '湖边集合，沿湖边步道前进。' },
      { ...v128Note('todo', 286, 12, 2), type: 'todo', title: '出发前', content: '',
        items: [{ id: 'a', text: '带水', done: false }] }
    ] };
}

async function lock(win, id) {
  const card = win.locator('#board [data-id="' + id + '"]');
  await card.locator('.note-title').blur();
  await card.locator('.t-more').click({ timeout: 3000 });
  await win.locator('.cm-row').filter({ hasText: '锁定内容' }).click();
  await expect(card.locator('.lock-badge')).toBeVisible();
  await expect(card.locator('.note-title')).not.toBeEditable();
}

test('content lock: across views, checklist, undo, document find and explicit unlock', async () => {
  const ctx = await openApp({ seed: seed() });
  const { win } = ctx;
  try {
    await win.setViewportSize({ width: 1080, height: 700 });
    await win.evaluate(() => pushUndo());
    await win.locator('#board [data-id=guide] .note-title').fill('周末徒步路线');
    await lock(win, 'guide');
    await win.evaluate(() => undo());
    await expect(win.locator('#board [data-id=guide] .note-title')).toHaveValue('周末徒步路线');
    await expect(win.locator('#board .note-content')).toHaveAttribute('contenteditable', 'false');
    await lock(win, 'todo');
    await expect(win.locator('#board .todo-item input[type=checkbox]')).toBeDisabled();
    await expect(win.locator('#board .todo-del, #board .todo-add')).toHaveCount(0);
    await win.screenshot({ path: test.info().outputPath('board.png') });
    await win.locator('#btnCanvasDraw').click();
    const card = win.locator('#board [data-id=guide]');
    const box = await card.boundingBox();
    await win.mouse.move(box.x + 30, box.y + 70);
    await win.mouse.down();
    await win.mouse.move(box.x + 95, box.y + 90, { steps: 4 });
    await win.mouse.up();
    await expect(card.locator('.canvas-ink path')).toHaveCount(0);
    await expect(win.locator('#board > .canvas-ink path')).toHaveCount(0);
    await win.keyboard.press('Escape');
    await win.locator('#viewMemo').click();
    await expect(win.locator('#memoList .todo-text')).not.toBeEditable();
    await expect(win.locator('#memoList .lock-badge')).toHaveCount(2);
    await win.locator('#viewTodo').click();
    await expect(win.locator('.todo-line input[type=checkbox]')).toBeDisabled();
    await expect(win.locator('.todo-line .tl-edit, .todo-line .tl-del')).toHaveCount(0);
    await win.locator('.tl-unlock').click();
    await win.locator('.todo-line input[type=checkbox]').check();
    await expect(win.locator('.todo-line.done')).toHaveCount(1);
    await win.locator('#viewDoc').click();
    await win.locator('.doc-pick-item').filter({ hasText: '周末徒步路线' }).first().click();
    await expect(win.locator('#docTitle')).not.toBeEditable();
    await expect(win.locator('#docContent')).toHaveAttribute('contenteditable', 'false');
    await expect(win.locator('#btnDocBold, #btnDocImage, #btnDocTodo')).toHaveCount(0);
    await win.locator('#btnDocFind').click();
    await win.locator('#docFindInput').fill('湖边');
    await expect(win.locator('#docFindCount')).toHaveText('1 / 2');
    await win.keyboard.press('Escape');
    await win.locator('#docContent').selectText();
    expect(await win.evaluate(() => getSelection().toString())).toContain('沿湖边步道');
    await win.locator('#btnDocUnlock').click();
    await expect(win.locator('#docContent')).toBeEditable();
    await win.locator('#btnDocMore').click();
    await win.locator('#btnDocLock').click();
    await expect(win.locator('#docContent')).toHaveAttribute('contenteditable', 'false');
    await win.screenshot({ path: test.info().outputPath('doc.png') });
  } finally { await closeApp(ctx); }
});

test('content lock: prior versions stay readable but restore cannot overwrite a locked note', async () => {
  const ctx = await openApp({ seed: seed() });
  const { win } = ctx;
  try {
    await win.evaluate(() => window.api.configureNoteHistory(true));
    await win.locator('#board [data-id=guide] .note-title').fill('最新路线');
    expect(await win.evaluate(() => saveNow())).toBe(true);
    await lock(win, 'guide');
    await win.locator('#board [data-id=guide] .t-more').press('Enter');
    await win.locator('.cm-row').filter({ hasText: '历史版本' }).click();
    await expect(win.locator('#noteHistory article')).toContainText('徒步路线');
    await expect(win.locator('.history-restore')).toBeDisabled();
    await expect(win.locator('.history-copy')).toBeEnabled();
    const result = await win.evaluate(async () => {
      const model = await window.api.listNoteHistory('guide');
      return window.api.restoreNoteHistory({ id: 'guide', versionId: model.entries[0].id, revision: model.revision });
    });
    expect(result.ok).toBe(false);
    expect((await ux01ReadData(ctx.userDataDir)).notes.find(n => n.id === 'guide').title).toBe('最新路线');
  } finally { await closeApp(ctx); }
});

test('content lock: desktop toggle survives a pending edit, unpin and restart', async () => {
  let ctx = await openApp({ seed: seed() });
  const { userDataDir, win } = ctx;
  try {
    await lock(win, 'guide');
    const opened = ctx.electronApp.waitForEvent('window');
    await win.locator('#board [data-id=guide] .t-desktop').press('Enter');
    const dn = await opened;
    await expect(dn.locator('#dnTitle')).not.toBeEditable();
    await expect(dn.locator('#dnText')).toHaveAttribute('contenteditable', 'false');
    await dn.locator('#dnLock').click();
    await expect.poll(() => win.evaluate(() => state.notes.find(n => n.id === 'guide').contentLocked)).toBe(false);
    await ctx.electronApp.evaluate(({ ipcMain }) => {
      globalThis.originalUpdate = ipcMain._invokeHandlers.get('note:update');
      ipcMain.removeHandler('note:update');
      ipcMain.handle('note:update', () => false);
    });
    await dn.locator('#dnText').fill('桌面上的最新内容');
    await dn.locator('#dnLock').click();
    await expect(dn.locator('#dnText')).toHaveAttribute('contenteditable', 'false');
    const warning = dn.locator('#noteSaveWarning');
    await expect(warning).toBeVisible();
    expect((await ux01ReadData(userDataDir)).notes.find(n => n.id === 'guide').contentLocked).toBe(false);
    await ctx.electronApp.evaluate(({ ipcMain }) => {
      ipcMain.removeHandler('note:update');
      ipcMain.handle('note:update', globalThis.originalUpdate);
    });
    await warning.getByRole('button').click();
    await expect(warning).toBeHidden();
    await expect.poll(() => win.evaluate(() => {
      const n = state.notes.find(n => n.id === 'guide');
      return [n.contentLocked, n.content];
    })).toEqual([true, '桌面上的最新内容']);
    await dn.screenshot({ path: test.info().outputPath('desktop.png') });
    await dn.locator('#dnUnpin').click();
    await expect(win.locator('#board [data-id=guide] .lock-badge')).toBeVisible();
    expect(await win.evaluate(() => saveNow())).toBe(true);
    await quitKeepData(ctx.electronApp);
    ctx = await openApp({ userDataDir });
    const card = ctx.win.locator('#board [data-id=guide]');
    await expect(card.locator('.note-content')).toHaveText('桌面上的最新内容');
    await expect(card.locator('.note-content')).toHaveAttribute('contenteditable', 'false');
    await card.locator('.lock-badge').click();
    await expect(card.locator('.note-content')).toBeEditable();
  } finally { await closeApp(ctx); }
});
