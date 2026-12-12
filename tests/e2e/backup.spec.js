const { test, expect } = require('@playwright/test');
const { path, fs, os, ROOT, EXPECTED_VERSION, openApp, stableClick, ux01ReadData } = require('./app-fixture.js');

test('完整备份：设置页导出后迁移到新数据目录，可恢复媒体，坏包保留原数据', async ({}, testInfo) => {
  test.skip(!process.env.WINDIR, 'Uses a Windows font fixture');
  const from = await fs.mkdtemp(path.join(os.tmpdir(), 'mynotes-bundle-from-'));
  const to = await fs.mkdtemp(path.join(os.tmpdir(), 'mynotes-bundle-to-'));
  const bundleFile = testInfo.outputPath('fixture.notememo');
  const damagedFile = testInfo.outputPath('damaged.notememo');
  await fs.mkdir(path.dirname(bundleFile), { recursive: true });
  function silentWave() {
    const wav = Buffer.alloc(44 + 3200);
    wav.write('RIFF', 0);
    wav.writeUInt32LE(wav.length - 8, 4);
    wav.write('WAVEfmt ', 8);
    wav.writeUInt32LE(16, 16);
    wav.writeUInt16LE(1, 20);
    wav.writeUInt16LE(1, 22);
    wav.writeUInt32LE(8000, 24);
    wav.writeUInt32LE(16000, 28);
    wav.writeUInt16LE(2, 32);
    wav.writeUInt16LE(16, 34);
    wav.write('data', 36);
    wav.writeUInt32LE(wav.length - 44, 40);
    return wav;
  }
  const openBackupPage = async (ctx) => {
    await stableClick(ctx.win.locator('#btnSettings'));
    await stableClick(ctx.win.locator('.sp-nav-item[data-tab="backup"]'));
    await expect(ctx.win.locator('#btnExportFullBackup')).toBeVisible();
  };
  const data = {
    settings: {
      language: 'zh', lastSeenVersion: EXPECTED_VERSION, recycleBinDays: 0,
      appearanceMode: 'light', backgroundImage: 'note-bg://local/wall.png',
      reminderSound: true, reminderSoundPath: 'note-sound://local/ping.wav',
      customFonts: [{ id: 'cf-test', name: 'Migration font', family: 'MigrationFont', url: 'note-font://local/type.ttf' }]
    },
    groups: [{ id: 'travel', name: '周末徒步', color: '#00b894' }],
    notes: [{
      id: 'transferred', groupId: 'travel', title: '记得下载离线地图', content: '[[img:photo]]',
      images: [{ id: 'photo', src: 'note-img://local/map.png' }],
      positionAll: { x: 165, y: 190 }, x: 130, y: 140, w: 270, h: 220
    }],
    trash: [{ note: { id: 'bin', title: '已删除的路线' }, deletedAt: Date.now() }]
  };
  for (const dir of ['images', 'backgrounds', 'fonts', 'sounds']) await fs.mkdir(path.join(from, dir));
  const fixturePng = path.join(ROOT, 'assets', 'icon.png');
  await fs.copyFile(fixturePng, path.join(from, 'images', 'map.png'));
  await fs.copyFile(fixturePng, path.join(from, 'backgrounds', 'wall.png'));
  await fs.copyFile(path.join(process.env.WINDIR, 'Fonts', 'arial.ttf'), path.join(from, 'fonts', 'type.ttf'));
  await fs.writeFile(path.join(from, 'sounds', 'ping.wav'), silentWave());

  let ctx;
  try {
    const executablePath = process.env.MYNOTES_FULL_BACKUP_TEST_EXE;
    ctx = await openApp({ userDataDir: from, seed: data, executablePath });
    await ctx.electronApp.evaluate(({ dialog }, destination) => {
      dialog.showSaveDialog = async () => ({ canceled: false, filePath: destination });
    }, bundleFile);
    await openBackupPage(ctx);
    await expect(ctx.win.locator('#fullBackupLastExport')).toHaveText('暂无导出记录');
    await ctx.win.locator('.sp-tab[data-tab="backup"] .sp-group').first().screenshot({
      path: testInfo.outputPath('full-backup-light-zh.png')
    });
    await stableClick(ctx.win.locator('#btnExportFullBackup'));
    await expect.poll(async () => (await fs.stat(bundleFile).catch(() => null))?.size || 0).toBeGreaterThan(1000);
    await expect(ctx.win.locator('#fullBackupLastExport')).toContainText('上次备份');
    const exportedAt = await ctx.win.evaluate(() => window.api.getLastFullBackup());
    expect(Date.now() - exportedAt).toBeLessThan(60000);
    await ctx.win.locator('.full-backup-card').screenshot({ path: testInfo.outputPath('full-backup-recorded-zh.png') });
    await ctx.electronApp.close();
    ctx = null;
    ctx = await openApp({ userDataDir: from, executablePath });
    await openBackupPage(ctx);
    await expect(ctx.win.locator('#fullBackupLastExport')).toContainText('上次备份');
    expect(await ctx.win.evaluate(() => window.api.getLastFullBackup())).toBe(exportedAt);
    await ctx.electronApp.close();
    ctx = null;

    const damaged = await fs.readFile(bundleFile);
    damaged[damaged.length - 1] ^= 1;
    await fs.writeFile(damagedFile, damaged);
    await fs.mkdir(path.join(to, 'images'));
    await fs.writeFile(path.join(to, 'images', 'map.png'), 'existing destination asset');
    ctx = await openApp({
      userDataDir: to, executablePath, seed: {
        settings: { language: 'en', appearanceMode: 'dark', lastSeenVersion: EXPECTED_VERSION },
        notes: [{ id: 'keep', title: 'Keep this before restore' }], groups: [], trash: []
      }
    });
    const choose = (file) => ctx.electronApp.evaluate(({ dialog }, filePath) => {
      dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [filePath] });
    }, file);
    const restore = ctx.win.locator('#btnRestoreFullBackup');
    await ctx.electronApp.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(640, 720));
    await openBackupPage(ctx);
    await expect(ctx.win.locator('#fullBackupLastExport')).toHaveText('No export recorded');
    await ctx.win.locator('.sp-tab[data-tab="backup"] .sp-group').first().screenshot({
      path: testInfo.outputPath('full-backup-dark-en.png')
    });
    await choose(damagedFile);
    await stableClick(restore);
    await expect(restore).toBeEnabled();
    expect((await ux01ReadData(to)).notes[0].title).toBe('Keep this before restore');
    expect(await fs.readdir(path.join(to, 'images'))).toEqual(['map.png']);

    await choose(bundleFile);
    await stableClick(restore);
    await stableClick(ctx.win.locator('#cmCancel'));
    await expect(restore).toBeEnabled();
    expect((await ux01ReadData(to)).notes[0].title).toBe('Keep this before restore');
    expect((await fs.readdir(to)).some(name => name.startsWith('.restore-'))).toBe(false);

    await stableClick(restore);
    await stableClick(ctx.win.locator('#cmOk'));
    await expect(restore).toBeEnabled();
    await expect(ctx.win.locator('#fullBackupLastExport')).toHaveText('暂无导出记录');
    const disk = await ux01ReadData(to);
    expect(disk.notes[0]).toMatchObject({ title: '记得下载离线地图', groupId: 'travel', positionAll: { x: 165, y: 190 } });
    expect(disk.trash[0].note.title).toBe('已删除的路线');
    expect(await fs.readFile(path.join(to, 'images', 'map.png'), 'utf8')).toBe('existing destination asset');
    expect(await ctx.win.evaluate(async () => {
      const media = state.notes[0].images[0].src;
      const wallpaper = state.settings.backgroundImage;
      const customFont = await document.fonts.load('14px MigrationFont');
      const sizes = await Promise.all([media, wallpaper].map(async (src) => {
        const image = new Image();
        image.src = src;
        await image.decode();
        return image.naturalWidth;
      }));
      const audio = new Audio(state.settings.reminderSoundPath);
      audio.muted = true;
      await audio.play();
      const duration = audio.duration;
      audio.pause();
      return { photo: sizes[0] > 0, wallpaper: sizes[1] > 0, font: customFont[0]?.status, duration };
    })).toEqual({ photo: true, wallpaper: true, font: 'loaded', duration: 0.2 });

    await ctx.electronApp.close();
    ctx = null;
    ctx = await openApp({ userDataDir: to, executablePath });
    await expect.poll(() => ctx.win.evaluate(() => state.notes[0]?.title)).toBe('记得下载离线地图');
    expect(await ctx.win.evaluate(async () => {
      const image = new Image();
      image.src = state.notes[0].images[0].src;
      await image.decode();
      return image.naturalWidth > 0;
    })).toBe(true);
  } finally {
    if (ctx) await ctx.electronApp.close();
    await fs.rm(from, { recursive: true, force: true });
    await fs.rm(to, { recursive: true, force: true });
  }
});
