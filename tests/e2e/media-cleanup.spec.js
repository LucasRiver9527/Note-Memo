const { test, expect } = require('@playwright/test');
const { openApp, closeApp, fs, path, UX01_PNG_1PX, v128Note, EXPECTED_VERSION } = require('./app-fixture');

test('newly imported image survives cleanup before draft and becomes eligible after release', async () => {
  const ctx = await openApp({ seed: {
    settings: { lastSeenVersion: EXPECTED_VERSION }, groups: [], trash: [],
    notes: [{ ...v128Note('photo', 0, 0, 1), title: '相册', content: '' }]
  } });
  const { win, userDataDir } = ctx;
  try {
    const clean = () => win.evaluate(() => window.api.cleanupOrphanMedia());
    const image = await win.evaluate(src => window.api.saveNoteImage(src), UX01_PNG_1PX);
    expect(image.ok).toBe(true);
    const file = path.join(userDataDir, 'images', path.basename(image.url));
    const bytes = await fs.readFile(file);
    // 模拟图片已写完、编辑器还没生成草稿。其他便签的保存不能提前解除保护。
    expect(await win.evaluate(() => saveNow())).toBe(true);
    expect(await clean()).toMatchObject({ ok: true, freedCount: 0 });
    expect(await fs.readFile(file)).toEqual(bytes);
    expect(await win.evaluate(url => {
      const n = state.notes[0];
      n.images = [{ id: 'pic', src: url }];
      n.content = '[[img:pic]]';
      return saveNow();
    }, image.url)).toBe(true);
    expect(await clean()).toMatchObject({ ok: true, freedCount: 0 });
    expect(await win.evaluate(() => { state.notes[0].content = ''; return saveNow(); })).toBe(true);
    expect(await clean()).toMatchObject({ ok: true, freedCount: 0 }); // .bak 仍然引用
    expect(await win.evaluate(() => { state.notes[0].title = '空相册'; return saveNow(); })).toBe(true);
    expect(await clean()).toEqual({ ok: true, freedCount: 1, freedBytes: bytes.length });
  } finally { await closeApp(ctx); }
});

test('cleanup skips open image files and releases failed imports', async () => {
  const ctx = await openApp({ seed: { settings: { lastSeenVersion: EXPECTED_VERSION }, notes: [], groups: [], trash: [] } });
  const { win, electronApp, userDataDir } = ctx;
  try {
    await electronApp.evaluate(() => {
      const files = process.getBuiltinModule('fs').promises;
      const open = files.open;
      files.open = async (...args) => {
        const file = await open.apply(files, args);
        if (args[1] === 'wx' && /img-.*\.png$/.test(args[0])) {
          files.open = open;
          await new Promise(resolve => { globalThis.finishImage = resolve; });
          file.writeFile = async () => { throw new Error('test write failure'); };
        }
        return file;
      };
    });
    await win.evaluate(src => { window.pendingPhoto = window.api.saveNoteImage(src); }, UX01_PNG_1PX);
    await expect.poll(() => electronApp.evaluate(() => !!globalThis.finishImage)).toBe(true);
    const folder = path.join(userDataDir, 'images');
    const [name] = await fs.readdir(folder);
    expect(await win.evaluate(() => window.api.cleanupOrphanMedia())).toMatchObject({ ok: true, freedCount: 0 });
    await electronApp.evaluate(() => globalThis.finishImage());
    expect((await win.evaluate(() => window.pendingPhoto)).ok).toBe(false);
    expect(await fs.readdir(folder)).toEqual([]);
    await fs.writeFile(path.join(folder, name), 'orphan');
    expect(await win.evaluate(() => window.api.cleanupOrphanMedia())).toMatchObject({ ok: true, freedCount: 1 });
  } finally { await closeApp(ctx); }
});
