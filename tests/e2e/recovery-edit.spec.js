const { test, expect } = require('@playwright/test');
const { path, fs, os, EXPECTED_VERSION, openApp, closeApp, ux01ReadData, v128Note } = require('./app-fixture.js');
const { createRecovery, EDIT_FILE } = require('../../main/storage/recovery.js');

const seed = () => ({
  settings: { lastSeenVersion: EXPECTED_VERSION, viewMode: 'board', language: 'zh' },
  groups: [], trash: [],
  notes: Array.from({length: 100}, (_, i) => v128Note('n' + i, 20 + (i % 10) * 260, 20 + Math.floor(i / 10) * 230, i + 1))
});

// Block only the final debounced save, leaving the real synchronous draft path intact.
async function editTitle(win) {
  await win.evaluate(() => {
    const title = boardEls.get('n0').querySelector('.note-title');
    for (const text of ['第一笔', '第二笔', '最后一笔']) {
      title.value = text;
      title.dispatchEvent(new Event('input', { bubbles: true }));
    }
    clearTimeout(saveTimer);
    saveTimer = null;
  });
}

test('138 主窗连续输入和独立窗编辑在强制退出后一起恢复', async () => {
  const data = seed();
  data.notes[1].desktopPin = true;
  const first = await openApp({ seed: data });
  const dir = first.userDataDir;
  const edit = path.join(dir, EDIT_FILE);
  let active = first;
  try {
    const desk = () => first.electronApp.windows().find(w => w.url().includes('note.html?id=n1'));
    await expect.poll(() => !!desk()).toBe(true);
    await expect(desk().locator('#dnTitle')).toHaveValue('N1');
    await desk().evaluate(() => {
      const input = document.querySelector('#dnTitle');
      input.value = '钉窗未保存';
      input.dispatchEvent(new Event('input', { bubbles: true }));
      clearTimeout(saveTimer);
    });
    await editTitle(first.win);
    expect(JSON.parse(await fs.readFile(edit, 'utf8')).note.title).toBe('最后一笔');
    expect((await ux01ReadData(dir)).notes[0].title).toBe('N0');
    await first.electronApp.evaluate(() => process.exit(1)).catch(() => {});
    active = await openApp({ userDataDir: dir, expectRecovery: true });
    await expect(active.win.locator('#cmOk')).toHaveText('恢复草稿');
    expect(active.electronApp.windows().some(w => w.url().includes('note.html?id=n1'))).toBe(false);
    await active.win.locator('#cmOk').click();
    await expect(active.win.locator('.note[data-id="n0"] .note-title')).toHaveValue('最后一笔');
    const saved = await ux01ReadData(dir);
    expect(saved.notes.slice(0,2).map(n => n.title)).toEqual(['最后一笔','钉窗未保存']);
    await expect(fs.access(edit)).rejects.toMatchObject({ code: 'ENOENT' });
  } finally { await closeApp(active); }
});

test('138 单张草稿落盘失败时自动回退完整快照，不回退到旧内容', async () => {
  const ctx = await openApp({seed: seed()});
  try {
    await ctx.electronApp.evaluate(({app}, name) => {
      const fs = process.getBuiltinModule('fs');
      const target = process.getBuiltinModule('path').join(app.getPath('userData'), name);
      const original = fs.renameSync;
      let count = 0;
      fs.renameSync = function(from, to) {
        if (to === target && ++count === 2) {
          fs.renameSync = original;
          throw new Error('test: edit commit failed');
        }
        return original.apply(this, arguments);
      };
    }, EDIT_FILE);
    await editTitle(ctx.win);
    const raw = JSON.parse(await fs.readFile(path.join(ctx.userDataDir, 'notes-recovery.json'), 'utf8'));
    expect(raw.main.data.notes[0].title).toBe('最后一笔');
    await expect(fs.access(path.join(ctx.userDataDir, EDIT_FILE))).rejects.toMatchObject({code:'ENOENT'});
    expect(await ctx.win.evaluate(() => saveNow())).toBe(true);
    expect((await ux01ReadData(ctx.userDataDir)).notes[0].title).toBe('最后一笔');
  } finally { await closeApp(ctx); }
});

test('138 损坏的单张草稿触发只读保护，仍能原样导出完整草稿和编辑副本', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'memo-recovery-'));
  const recovery = createRecovery(() => dir);
  const data = seed();
  const token = recovery.captureRecovery('main', data);
  expect(recovery.captureDraftEdit(token, { ...data.notes[0], title: '最后一笔' })).toBeTruthy();
  await fs.writeFile(path.join(dir, EDIT_FILE), '{"broken":');
  const ctx = await openApp({userDataDir:dir,seed:data,expectRecovery:true});
  try {
    await expect(ctx.win.locator('body')).toHaveClass(/data-readonly/);
    await expect(ctx.win.locator('#dataAlert')).toContainText('草稿');
    await expect(ctx.win.evaluate(() => window.api.saveData({notes:[]}))).rejects.toThrow();
    await ctx.electronApp.evaluate(({dialog}, target) => {
      dialog.showOpenDialog = async () => ({canceled:false,filePaths:[target]});
    }, dir);
    const result = await ctx.win.evaluate(() => window.api.exportRecoveryFiles());
    expect(result).toMatchObject({ok:true,partial:false});
    for (const name of ['notes-data.json','notes-recovery.json',EDIT_FILE]) {
      expect(await fs.readFile(path.join(result.path,name))).toEqual(await fs.readFile(path.join(dir,name)));
    }
    expect(await fs.readFile(path.join(dir,EDIT_FILE),'utf8')).toBe('{"broken":');
    // A successful explicit import retires the damaged pair. It must not
    // poison the first draft after recovery, even with identical note IDs.
    const oldBase = await fs.readFile(path.join(dir, 'notes-recovery.json'));
    expect(await ctx.win.evaluate(d => window.api.saveData(d, {replace:true,force:true}), data)).toBe(true);
    const retained = (await fs.readdir(dir)).find(name => name.startsWith(EDIT_FILE + '.unreadable-'));
    expect(retained).toBeTruthy();
    expect(await fs.readFile(path.join(dir,retained),'utf8')).toBe('{"broken":');
    expect(await fs.readFile(path.join(dir,'notes-recovery.json' + retained.slice(EDIT_FILE.length)))).toEqual(oldBase);
    expect(await ctx.win.evaluate(d => window.api.captureDraft(d), data)).toBeTruthy();
    expect(createRecovery(() => dir).recoveryCandidate(data).notes[0].title).toBe('N0');
  } finally { await closeApp(ctx); }
});
