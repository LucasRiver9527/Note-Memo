const { test, expect } = require('@playwright/test');
const { openApp, closeApp, fs, path, UX01_PNG_1PX, pinBoardNote, quitKeepData, v128Note, EXPECTED_VERSION, ux01ReadData } = require('./app-fixture');

function seed(settings = {}) {
  return { settings: { lastSeenVersion: EXPECTED_VERSION, ...settings }, groups: [], trash: [],
    notes: [{ ...v128Note('journal', 30, 30, 1), title: '周末徒步', content: '**北门集合**\n带上雨具和水，提前下载地图。' }] };
}

test('history from More: opt in, reopen, preview, restore and save a separate copy', async () => {
  let ctx = await openApp({ seed: seed() });
  const { userDataDir } = ctx;
  try {
    const show = async () => {
      // 重开时 DOM 可能先于原生窗口就绪，过早发送 Enter 不会触发 keydown。
      const main = await ctx.electronApp.browserWindow(ctx.win);
      try {
        await expect.poll(() => main.evaluate(w => w.isVisible() && w.webContents.isFocused())).toBe(true);
      } finally {
        await main.dispose();
      }
      await ctx.win.locator('#board .note .t-more').first().press('Enter');
      await ctx.win.locator('.cm-row').filter({ hasText: '历史版本' }).first().click();
      await expect(ctx.win.locator('#noteHistory [role=switch]')).toBeEnabled();
    };
    await show();
    const toggle = ctx.win.locator('#noteHistory [role=switch]');
    await expect(toggle).not.toBeChecked();
    await toggle.click();
    await expect(toggle).toBeEnabled();
    await expect(toggle).toBeChecked();
    await ctx.win.locator('.history-close').click();
    await ctx.win.locator('#board .note-title').first().fill('改到南门');
    expect(await ctx.win.evaluate(() => saveNow())).toBe(true);
    await quitKeepData(ctx.electronApp);
    ctx = await openApp({ userDataDir });
    const { win } = ctx;
    await show();
    await expect(win.locator('#noteHistory article')).toContainText('周末徒步');
    await expect(win.locator('#noteHistory article [contenteditable=true]')).toHaveCount(0);
    expect(await win.locator('#noteHistory').evaluate(el => getComputedStyle(el).backgroundColor)).toMatch(/^rgb\(/);
    await win.screenshot({ path: test.info().outputPath('preview.png') });
    await win.locator('.history-restore').click();
    await win.locator('.history-accept').click();
    await expect(win.locator('#noteHistory')).toHaveCount(0);
    expect((await ux01ReadData(userDataDir)).notes[0].title).toBe('周末徒步');
    await show();
    await expect(win.locator('#noteHistory article')).toContainText('改到南门');
    await win.locator('.history-copy').click();
    await expect.poll(async () => (await ux01ReadData(userDataDir)).notes.length).toBe(2);
    const [original, copy] = (await ux01ReadData(userDataDir)).notes;
    expect(original.title).toBe('周末徒步');
    expect(copy.title).toBe('改到南门');
    expect(copy.id).not.toBe(original.id);
  } finally { await closeApp(ctx); }
});

test('manage local history: English, narrow dark window, explicit clear and cancel', async () => {
  const ctx = await openApp({ seed: seed({ language: 'en', appearanceMode: 'dark', glass: true, backgroundImage: 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="760" height="620"><rect width="760" height="620" fill="#193046"/></svg>') }) });
  const { win } = ctx;
  try {
    await ctx.electronApp.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(760, 620));
    await win.evaluate(async () => {
      await window.api.configureNoteHistory(true);
      state.notes[0].title = 'Travel';
      await saveNow();
      await openNoteHistory();
    });
    await win.locator('.history-clear').click();
    await expect(win.locator('.history-clear')).toBeHidden();
    await win.screenshot({ path: test.info().outputPath('manage.png') });
    await win.locator('.history-cancel').click();
    expect((await win.evaluate(() => window.api.listNoteHistory('journal'))).entries.length).toBe(1);
    await win.locator('.history-clear').click();
    await win.locator('.history-accept').click();
    await expect(win.locator('#noteHistory')).toHaveCount(0);
    expect((await win.evaluate(() => window.api.listNoteHistory('journal'))).entries.length).toBe(0);
    expect((await ux01ReadData(ctx.userDataDir)).notes[0].title).toBe('Travel');
  } finally { await closeApp(ctx); }
});

test('desktop edits are recorded, stale main save merges and pinned restore is rejected', async () => {
  const ctx = await openApp({ seed: seed() });
  const { win } = ctx;
  try {
    await win.evaluate(() => window.api.configureNoteHistory(true));
    // A queued save can predate the pin acknowledgement. Capture both sides
    // deterministically instead of racing the new window's first paint.
    const beforePin = await win.evaluate(() => AppState.workspaceData());
    expect(beforePin.notes[0].desktopPin).toBe(false);
    const opened = ctx.electronApp.waitForEvent('window');
    await pinBoardNote(win);
    const desktop = await opened;
    await expect(desktop.locator('#dnTitle')).toHaveValue('周末徒步');
    await expect.poll(() => win.evaluate(() => state.notes[0].desktopPin)).toBe(true);
    const stale = await win.evaluate(() => AppState.workspaceData());
    await desktop.locator('#dnTitle').fill('周六出发');
    await expect.poll(async () => (await ux01ReadData(ctx.userDataDir)).notes[0].title).toBe('周六出发');
    for (const snapshot of [stale, beforePin]) {
      await win.evaluate(data => window.api.saveData(data), snapshot);
      expect((await ux01ReadData(ctx.userDataDir)).notes[0]).toMatchObject({ title:'周六出发', desktopPin:true });
    }
    const list = await win.evaluate(() => window.api.listNoteHistory('journal'));
    expect(list.pinned).toBe(true);
    expect(list.entries.map(e => e.value.title)).toEqual(['周末徒步']);
    const result = await win.evaluate(list => window.api.restoreNoteHistory({
      id: 'journal', versionId: list.entries[0].id, revision: list.revision
    }), list);
    expect(result.error).toBe('conflict');
    expect((await ux01ReadData(ctx.userDataDir)).notes[0].title).toBe('周六出发');
    await desktop.locator('#dnUnpin').click();
    await expect.poll(async () => (await ux01ReadData(ctx.userDataDir)).notes[0].desktopPin).toBe(false);
    await expect(win.locator('#board .note-title')).toHaveValue('周六出发');
  } finally { await closeApp(ctx); }
});

test('media cleanup protects historical images and stops for a corrupt index', async () => {
  const data = seed();
  data.notes[0].images = [{ id: 'img', src: 'note-img://local/journal.png' }];
  data.notes[0].content = '[[img:img]]';
  const ctx = await openApp({ seed: data });
  try {
    const dir = path.join(ctx.userDataDir, 'images');
    await fs.mkdir(dir, { recursive: true });
    const bytes = Buffer.from(UX01_PNG_1PX.split(',')[1], 'base64');
    const file = path.join(dir, 'journal.png');
    await fs.writeFile(file, bytes);
    await fs.writeFile(path.join(dir, 'unused.png'), bytes);
    const skipped = await ctx.win.evaluate(async () => {
      const note = { ...state.notes[0], images: [{ id: 'tmp', src: 'note-img://local/unused.png' }], content: '[[img:tmp]]' };
      const token = window.api.captureNoteDraft(note);
      if (!token) throw new Error('missing draft');
      return window.api.cleanupOrphanMedia();
    });
    expect(skipped).toEqual({ ok: false, error: 'draft-pending' });
    expect(await fs.readFile(path.join(dir, 'unused.png'))).toEqual(bytes);
    const result = await ctx.win.evaluate(async () => {
      await window.api.resolveRecovery('discard');
      await window.api.configureNoteHistory(true);
      state.notes[0].content = '';
      await saveNow();
      return window.api.cleanupOrphanMedia();
    });
    expect(result.ok).toBe(true);
    expect(await fs.readdir(dir)).toEqual(['journal.png']);
    // .bak 与历史共同引用时，不计入仅历史占用。再保存一版使 .bak 正常轮换。
    expect((await ctx.win.evaluate(() => window.api.listNoteHistory(null))).images).toEqual({ count: 0, bytes: 0 });
    expect(await ctx.win.evaluate(() => { state.notes[0].title = '新标题'; return saveNow(); })).toBe(true);
    expect((await ctx.win.evaluate(() => window.api.cleanupOrphanMedia())).freedCount).toBe(0);
    const { images } = await ctx.win.evaluate(() => window.api.listNoteHistory(null));
    expect(images).toEqual({ count: 1, bytes: bytes.length });
    await fs.writeFile(path.join(ctx.userDataDir, 'note-history.json'), 'broken');
    expect((await ctx.win.evaluate(() => window.api.cleanupOrphanMedia())).ok).toBe(false);
    expect(await fs.readFile(file)).toEqual(bytes);
    expect((await ctx.win.evaluate(() => window.api.configureNoteHistory('clear'))).ok).toBe(true);
    expect(await fs.readFile(file)).toEqual(bytes);
    expect(await ctx.win.evaluate(() => window.api.cleanupOrphanMedia())).toEqual({
      ok: true, freedCount: 1, freedBytes: bytes.length
    });
  } finally { await closeApp(ctx); }
});

test('document More shows checklist history safely and allows returning to the editor', async () => {
  const data = seed({ viewMode: 'doc' });
  Object.assign(data.notes[0], { type: 'todo', content: '', items: [{ id: 'item', text: '<b>check</b>', done: true }] });
  const ctx = await openApp({ seed: data });
  const { win } = ctx;
  try {
    await win.evaluate(async () => {
      await window.api.configureNoteHistory(true);
      state.notes[0].items[0].text = '集合';
      await saveNow();
      renderAll();
    });
    await win.locator('#docList .doc-pick-item').first().click();
    await win.locator('#btnDocMore').click();
    await win.locator('#btnDocHistory').click();
    await expect(win.locator('#noteHistory article p')).toContainText('<b>check</b>');
    await expect(win.locator('#noteHistory article b')).toHaveCount(0);
    await expect(win.locator('#noteHistory article input')).toBeChecked();
    await win.keyboard.press('Escape');
    await expect(win.locator('#noteHistory')).toHaveCount(0);
    await expect(win.locator('.doc-editor')).toBeVisible();
  } finally { await closeApp(ctx); }
});

test('media cleanup protects the automatic backup and rejects unreadable backup data', async () => {
  const ctx = await openApp({ seed: seed() });
  const { userDataDir, win } = ctx;
  const backup = path.join(userDataDir, 'notes-data.json.bak');
  const run = () => win.evaluate(() => window.api.cleanupOrphanMedia());
  try {
    const previous = seed({
      backgroundImage: 'note-bg://local/bg.png',
      reminderSoundPath: 'note-sound://local/chime.mp3',
      customFonts: [{ url: 'note-font://local/face.ttf' }]
    });
    previous.notes[0].images = [{ src: 'note-img://local/route%20map.png' }];
    previous.trash.push({ note: { images: [{ src: 'note-img://local/trash.png' }] } });
    const files = ['images/route map.png', 'images/trash.png', 'backgrounds/bg.png', 'fonts/face.ttf', 'sounds/chime.mp3'];
    const orphan = 'images/unused.png';
    for (const name of [...files, orphan]) {
      const target = path.join(userDataDir, name);
      await fs.mkdir(path.dirname(target), { recursive: true });
      await fs.writeFile(target, name);
    }
    await fs.writeFile(backup, 'broken');
    expect(await run()).toEqual({ ok: false, error: 'backup-unreadable' });
    expect(await fs.readFile(backup, 'utf8')).toBe('broken');
    expect(await fs.readFile(path.join(userDataDir, orphan), 'utf8')).toBe(orphan);
    const raw = '\uFEFF' + JSON.stringify(previous);
    await fs.writeFile(backup, raw);
    // Wait for a genuine window-state write between the backup and cleanup.
    await ctx.electronApp.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].maximize());
    await expect.poll(async () => (await ux01ReadData(userDataDir)).settings.windowState?.maximized).toBe(true);
    expect(await fs.readFile(backup, 'utf8')).toBe(raw);
    await win.evaluate(() => openNoteHistory());
    await win.locator('.history-close').click();
    expect(await run()).toEqual({ ok: true, freedCount: 1, freedBytes: Buffer.byteLength(orphan) });
    expect(await fs.readFile(backup, 'utf8')).toBe(raw);
    for (const name of files) expect(await fs.readFile(path.join(userDataDir, name), 'utf8')).toBe(name);
    await expect(fs.stat(path.join(userDataDir, orphan))).rejects.toMatchObject({ code: 'ENOENT' });
  } finally { await closeApp(ctx); }
});

test('media cleanup leaves a backup-only image usable after primary data loss', async () => {
  const previous = seed();
  Object.assign(previous.notes[0], {
    title: '仅备份保留的路线图', content: '[[img:route]]',
    images: [{ id: 'route', src: 'note-img://local/route.png' }]
  });
  let ctx = await openApp({ seed: seed() });
  const { userDataDir } = ctx;
  try {
    const dir = path.join(userDataDir, 'images');
    await fs.mkdir(dir, { recursive: true });
    await fs.writeFile(path.join(dir, 'route.png'), Buffer.from(UX01_PNG_1PX.split(',')[1], 'base64'));
    await fs.writeFile(path.join(userDataDir, 'notes-data.json.bak'), JSON.stringify(previous));
    expect(await ctx.win.evaluate(() => window.api.cleanupOrphanMedia())).toEqual({
      ok: true, freedCount: 0, freedBytes: 0
    });
    // 模拟异常停机，避免正常退出时写入窗口位置轮换刚检查的备份。
    await ctx.electronApp.evaluate(() => process.exit(1)).catch(() => {});
    await quitKeepData(ctx.electronApp);
    await fs.rename(path.join(userDataDir, 'notes-data.json'), path.join(userDataDir, 'simulated-loss.json'));
    ctx = await openApp({ userDataDir });
    await expect(ctx.win.locator('#board .note-title')).toHaveValue('仅备份保留的路线图');
    const image = ctx.win.locator('#board .inline-img img');
    await expect.poll(() => image.evaluate(img => img.naturalWidth)).toBe(1);
    expect((await ux01ReadData(userDataDir)).notes[0].title).toBe('仅备份保留的路线图');
  } finally { await closeApp(ctx); }
});
