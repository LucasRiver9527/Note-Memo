const { test, expect } = require('@playwright/test');
const { path, fs, os, EXPECTED_VERSION, openApp, closeApp, v128Note, ux01ReadData } = require('./app-fixture.js');

const seed = (title, language = 'zh') => ({
  settings: { lastSeenVersion: EXPECTED_VERSION, language }, groups: [], trash: [],
  notes: [{ ...v128Note('demo', 0, 0, 1), title }]
});

for (const retry of [true, false]) {
  test('草稿处理失败后' + (retry ? '直接重试' : '只读查看并保留草稿'), async () => {
    const userDataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'memo-recovery-'));
    const draft = path.join(userDataDir, 'notes-recovery.json');
    await fs.writeFile(draft, JSON.stringify({ version: 1, main: { token: 1, data: seed('最新编辑') }, notes: {} }));
    const ctx = await openApp({ userDataDir, seed: seed('正式存档', retry ? 'zh' : 'en'), expectRecovery: true });
    const { win, electronApp } = ctx;
    try {
      const ok = win.locator('#cmOk');
      await expect(ok).toHaveText(retry ? '恢复草稿' : 'Restore draft');
      await expect(ok).toBeFocused();
      await expect(win.locator('html')).toHaveAttribute('lang', retry ? 'zh-CN' : 'en');
      await electronApp.evaluate(({ ipcMain }) => {
        const channel = 'data:recovery:resolve';
        const original = ipcMain._invokeHandlers.get(channel);
        ipcMain.removeHandler(channel);
        ipcMain.handle(channel, () => {
          ipcMain.removeHandler(channel);
          ipcMain.handle(channel, original);
          return { ok: false };
        });
      });
      await ok.click();
      await expect(ok).toHaveText(retry ? '重试' : 'Retry');
      await win.screenshot({ path: test.info().outputPath('draft.png') });
      if (retry) {
        await ok.click();
        await expect(win.locator('#board .note-title')).toHaveValue('最新编辑');
        expect((await ux01ReadData(userDataDir)).notes[0].title).toBe('最新编辑');
      } else {
        await win.locator('#cmCancel').click();
        await expect(win.locator('#dataAlert')).toContainText('Draft pending');
        expect(await win.evaluate(() => saveNow())).toBe(false);
        expect((await ux01ReadData(userDataDir)).notes[0].title).toBe('正式存档');
        expect(JSON.parse(await fs.readFile(draft, 'utf8')).main.data.notes[0].title).toBe('最新编辑');
      }
    } finally { await closeApp(ctx); }
  });
}

test('附件打开失败在画布、文档和桌面显示提示，重试仍使用原引用', async () => {
  const data = seed('附件示例');
  Object.assign(data.notes[0], { content: '[[file:f1]]', files: [{ id: 'f1', path: 'C:/example/plan.txt', isDir: false }] });
  const ctx = await openApp({ seed: data });
  const { win, electronApp } = ctx;
  try {
    await electronApp.evaluate(({ shell }) => {
      globalThis.paths = [];
      shell.openPath = async file => {
        globalThis.paths.push(file);
        return globalThis.paths.length === 4 ? '' : 'missing';
      };
    });
    await win.locator('#board .file-link').click();
    await expect(win.locator('#toast')).toContainText('附件无法打开');
    await win.locator('#viewDoc').click();
    await win.locator('.doc-pick-item').first().click();
    await win.evaluate(() => document.querySelector('#toast').textContent = '');
    await win.locator('#docContent .file-link').click();
    await expect(win.locator('#toast')).toContainText('附件无法打开');
    expect(await win.evaluate(() => window.api.pinToDesktop('demo'))).toBe(true);
    const dn = electronApp.windows().find(w => w.url().endsWith('id=demo'));
    await dn.locator('.file-link').click();
    await expect(dn.locator('#noteImageWarning')).toContainText('附件无法打开');
    await dn.screenshot({ path: test.info().outputPath('attachment.png') });
    await dn.locator('.file-link').click();
    await expect.poll(() => electronApp.evaluate(() => globalThis.paths)).toEqual(Array(4).fill('C:/example/plan.txt'));
    await expect(dn.locator('#noteImageWarning')).toBeHidden();
  } finally { await closeApp(ctx); }
});
