const { test, expect, _electron: electron } = require('@playwright/test');
const { path, fs, os, ROOT, EXPECTED_VERSION, openApp, closeApp, stableClick, searchViewSeed, UX01_PNG_1PX } = require('./app-fixture.js');

// —— P0-04：导入内容渲染注入 + 导航边界 ——
// 恶意但形状合法的种子数据：注入串只用无害标记（pwn-*）与 https 字符串，不发生任何网络/OS 调用。
function p004HostileNote(id, title, desktopPin) {
  const now = Date.now();
  const imgW = '200" ><span id="pwn-img-marker"></span><a id="pwn-img-link" href="https://evil.example/img">x</a><img src="x';
  const bw = '3"><span id="pwn-tbl-marker"></span><a id="pwn-tbl-link" href="https://evil.example/tbl">t</a>';
  const span = '1"><span id="pwn-span-marker"></span>';
  return {
    id, title, content: '正文[[img:i1]][[file:f1]][[table:t1]]', type: 'note',
    items: [],
    files: [{ id: 'f1', path: 'C:/notes/ok <b>escaped</b>.txt', isDir: false }],
    images: [{ id: 'i1', src: 'note-img://local/a.png', w: imgW }],
    tables: [{
      id: 't1', rows: 1, cols: 1, cells: [['单元格']], borderWidth: bw, borderColor: 'rgba(0,0,0,0.7)',
      merges: [{ r: 0, c: 0, rowspan: span, colspan: 1 }], diagonals: []
    }],
    color: '#93f1ce', textColor: null, groupId: 'g1', pinned: false, desktopPin: !!desktopPin, reminder: null,
    x: 40, y: 40, positionAll: { x: 40, y: 40 }, w: 220, h: 160, z: 1, createdAt: now, updatedAt: now
  };
}

const P004_MARKERS = [
  'pwn-img-marker', 'pwn-img-link', 'pwn-tbl-marker', 'pwn-tbl-link', 'pwn-span-marker', 'pwn-group-marker',
  'pwn-id-marker', 'pwn-color-marker', 'pwn-textcolor-marker', 'pwn-fontsize-marker', 'pwn-hl-marker',
  'pwn-theme-bg-marker', 'pwn-theme-accent-marker', 'pwn-theme-mini-marker',
  'pwn-tbl-bcolor-marker', 'pwn-tbl-bwidth-marker', 'pwn-tbl-tcolor-marker', 'pwn-tbl-fsize-marker',
  'pwn-diag-color-marker', 'pwn-diag-size-marker'
];

// 预置真实图片文件，确保媒体引用在渲染后仍保留（不被“图片缺失”替换）。
async function p004UserDataWithImage() {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'mynotes-e2e-'));
  await fs.mkdir(path.join(dir, 'images'), { recursive: true });
  await fs.writeFile(path.join(dir, 'images', 'a.png'), Buffer.from(UX01_PNG_1PX.split(',')[1], 'base64'));
  return dir;
}

async function p004AssertNoInjection(page) {
  const r = await page.evaluate((ids) => ({
    markers: ids.filter((id) => !!document.getElementById(id)),
    hrefs: document.querySelectorAll('a[href]').length,
    handlers: Array.from(document.querySelectorAll('*')).filter((el) => Array.from(el.attributes).some((a) => /^on/i.test(a.name))).length
  }), P004_MARKERS);
  expect(r.markers).toEqual([]);
  expect(r.hrefs).toBe(0);
  expect(r.handlers).toBe(0);
}

// 用真实鼠标点击，避免 Playwright locator 对被 will-navigate 拦截的“挂起导航”等待超时。
// 坐标经 evaluate 计算，绕开 locator 的导航等待。
async function p004MouseClick(page, selector) {
  const box = await page.evaluate((sel) => {
    const el = document.querySelector(sel);
    if (!el) return null;
    const r = el.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  }, selector);
  if (!box) throw new Error('p004MouseClick: element not found: ' + selector);
  await page.mouse.click(box.x, box.y);
}

async function p004WaitForElement(page, selector) {
  await expect.poll(() => page.evaluate((sel) => !!document.querySelector(sel), selector)).toBe(true);
}

test('P0-04 恶意导入字段在各视图/独立窗均不注入标记，合法内容保留', async () => {
  const seed = {
    version: 2, settings: { viewMode: 'board', lastSeenVersion: EXPECTED_VERSION },
    groups: [{ id: 'g1', name: '安全分组', color: '#0f0" ><span id="pwn-group-marker"></span>' }],
    trash: [], notes: [p004HostileNote('p004-hostile', '正常标题', false), p004HostileNote('p004-hostile-pin', '钉桌标题', true)]
  };
  const ctx = await openApp({ seed, userDataDir: await p004UserDataWithImage() });
  try {
    // 便签视图：标题保留，无注入
    await expect(ctx.win.locator('#board .note .note-title').first()).toHaveValue('正常标题');
    await p004AssertNoInjection(ctx.win);
    // 图片宽度回退 200px，src 保留
    await expect(ctx.win.locator('#board .note .inline-img img').first()).toHaveAttribute('style', /width:200px/);

    // 备忘录视图
    await stableClick(ctx.win.locator('#viewMemo'));
    await expect(ctx.win.locator('.memo-row')).toHaveCount(1);
    await p004AssertNoInjection(ctx.win);

    // 文档视图：选择器列表 + 文档编辑器
    await stableClick(ctx.win.locator('#viewDoc'));
    await expect(ctx.win.locator('.doc-pick-item')).toHaveCount(1);
    await p004AssertNoInjection(ctx.win);
    await stableClick(ctx.win.locator('.doc-pick-item').first());
    await expect(ctx.win.locator('#docContent')).toBeVisible();
    await p004AssertNoInjection(ctx.win);

    // 分组 chip（g.color 直接进 style）无注入；再打开「加入分组」弹窗覆盖另一处 sink
    await p004AssertNoInjection(ctx.win);
    await ctx.win.evaluate(() => { const n = state.notes.find((x) => x.id === 'p004-hostile'); openGroupPop(document.body, n); });
    await expect(ctx.win.locator('.color-pop').first()).toBeVisible();
    await p004AssertNoInjection(ctx.win);
    await ctx.win.evaluate(() => closePops());

    // 独立便签窗：标题与内容保留，无注入
    await expect.poll(async () => (await ctx.electronApp.windows()).filter((w) => w.url().includes('note.html')).length).toBe(1);
    const noteWin = (await ctx.electronApp.windows()).find((w) => w.url().includes('note.html'));
    await expect(noteWin.locator('#dnTitle')).toHaveValue('钉桌标题');
    await expect(noteWin.locator('#dnText')).toContainText('单元格');
    await p004AssertNoInjection(noteWin);
  } finally { await closeApp(ctx); }
});

test('P0-04 渲染 sink：id/颜色/字号/主题/表格属性转义，无注入标记', async () => {
  const now = Date.now();
  const mkNote = (id, title, desktopPin, tables) => ({
    id, title, content: '[[table:t1]]', type: 'note', items: [], images: [], files: [],
    tables: tables || [], color: '#93f1ce', textColor: null, groupId: null, pinned: false,
    desktopPin: !!desktopPin, reminder: null, x: 40, y: 40, positionAll: { x: 40, y: 40 }, w: 220, h: 160, z: 1,
    createdAt: now, updatedAt: now
  });
  const hostileTable = () => [{
    id: 't1', rows: 1, cols: 1, cells: [['x']],
    borderColor: '#808080" ><span id="pwn-tbl-bcolor-marker"></span>',
    borderWidth: '3"><span id="pwn-tbl-bwidth-marker"></span>',
    textColor: '#808080" ><span id="pwn-tbl-tcolor-marker"></span>',
    fontSize: '12"><span id="pwn-tbl-fsize-marker"></span>',
    merges: [], diagonals: [{ r: 0, c: 0, dir: 'tlbr', tColor: '#808080" ><span id="pwn-diag-color-marker"></span>', tSize: '12"><span id="pwn-diag-size-marker"></span>' }]
  }];
  const seed = {
    version: 2, settings: { viewMode: 'board', lastSeenVersion: EXPECTED_VERSION, themeId: 'mint', customThemes: [] },
    groups: [], trash: [],
    notes: [
      mkNote('p004-normal', '正常编辑器', false, []),
      mkNote('p004-sink', '填充', false, []),
      mkNote('p004-pin', '钉桌表', true, hostileTable())
    ]
  };
  const ctx = await openApp({ seed });
  try {
    const hostileId = 'p004-sink"><span id="pwn-id-marker"></span>';
    await ctx.win.evaluate((hid) => {
      const n = state.notes.find((x) => x.id === 'p004-sink');
      n.id = hid;
      n.color = '#abc" ><span id="pwn-color-marker"></span>';
      n.textColor = '#def" ><span id="pwn-textcolor-marker"></span>';
      n.fontSize = '14"><span id="pwn-fontsize-marker"></span>';
      state.settings.highlightColor = '#fff59d" ><span id="pwn-hl-marker"></span>';
      state.settings.customThemes = [{
        id: 'ct-hostile', name: '恶意主题', light: false,
        bg: '#111" ><span id="pwn-theme-bg-marker"></span>',
        accent: '#222" ><span id="pwn-theme-accent-marker"></span>',
        mini: ['#333" ><span id="pwn-theme-mini-marker"></span>', '#444']
      }];
      setViewMode('doc');
      renderThemePanel();
    }, hostileId);

    // 文档选择器：data-id 属性安全往返（仍能读到恶意原值），样式被清洗，无注入
    await expect.poll(() => ctx.win.evaluate(() => document.querySelectorAll('.doc-pick-item').length)).toBe(2);
    const dsIds = await ctx.win.evaluate(() => Array.from(document.querySelectorAll('.doc-pick-item')).map((e) => e.dataset.id));
    expect(dsIds).toContain(hostileId);
    const sinkStyle = await ctx.win.evaluate(() => {
      const el = Array.from(document.querySelectorAll('.doc-pick-item')).find((e) => e.dataset.id.indexOf('pwn-id-marker') !== -1);
      return el ? el.getAttribute('style') : null;
    });
    expect(sinkStyle).not.toMatch(/[<>"]/);
    expect(sinkStyle).toContain('#abc');
    await p004AssertNoInjection(ctx.win);

    // 文档编辑器使用正常 id 便签：合法颜色仍显示
    await ctx.win.evaluate(() => { docNoteId = 'p004-normal'; setViewMode('doc'); });
    await expect(ctx.win.locator('#docContent')).toBeVisible();
    const edStyle = await ctx.win.evaluate(() => { const el = document.querySelector('.doc-editor'); return el ? el.getAttribute('style') : null; });
    expect(edStyle).toContain('#93f1ce');
    await p004AssertNoInjection(ctx.win);

    // 自定义主题卡片（bg/mini）与主题编辑器（bg/accent/mini）：合法预设仍显示真实颜色
    await expect(ctx.win.locator('.theme-card.custom')).toHaveCount(1);
    const presetBg = await ctx.win.evaluate(() => {
      const c = document.querySelector('.theme-card:not(.custom):not(.add-card) .preview');
      return c ? getComputedStyle(c).backgroundColor : '';
    });
    expect(presetBg).toMatch(/rgb/);
    await p004AssertNoInjection(ctx.win);
    await ctx.win.evaluate(() => { openThemeEditor((state.settings.customThemes || [])[0]); });
    await expect(ctx.win.locator('#teBg')).toBeVisible();
    const te = await ctx.win.evaluate(() => ({
      bg: document.querySelector('#teBg').getAttribute('value'),
      accent: document.querySelector('#teAccent').getAttribute('value'),
      mini1: document.querySelector('#teMini1').getAttribute('value')
    }));
    [te.bg, te.accent, te.mini1].forEach((v) => expect(v).not.toMatch(/[<>"]/));
    expect(te.bg).toContain('#111');
    expect(te.mini1).toContain('#333');
    await p004AssertNoInjection(ctx.win);
    await ctx.win.evaluate(() => document.querySelectorAll('[data-modal-overlay]').forEach((e) => e.remove()));

    // 独立窗表格属性/斜线弹窗：恶意字段被清洗，合法默认值显示
    await expect.poll(async () => (await ctx.electronApp.windows()).filter((w) => w.url().includes('note.html')).length).toBe(1);
    const noteWin = (await ctx.electronApp.windows()).find((w) => w.url().includes('note.html'));
    await noteWin.waitForLoadState('domcontentloaded');
    await expect(noteWin.locator('#dnTitle')).toHaveValue('钉桌表');
    await noteWin.evaluate(() => { openTableSettingsDialog(note.tables[0]); });
    await expect(noteWin.locator('#tblBWidth')).toBeVisible();
    const tblAttrs = await noteWin.evaluate(() => ({
      bcolor: document.querySelector('#tblBColor').getAttribute('value'),
      bwidth: document.querySelector('#tblBWidth').getAttribute('value'),
      tcolor: document.querySelector('#tblTColor').getAttribute('value'),
      tsize: document.querySelector('#tblTSize').getAttribute('value')
    }));
    expect(tblAttrs.bwidth).toBe('2');
    expect(tblAttrs.tsize).toBe('');
    expect(tblAttrs.bcolor).not.toMatch(/[<>"]/);
    expect(tblAttrs.tcolor).not.toMatch(/[<>"]/);
    await p004AssertNoInjection(noteWin);
    // 关闭表格设置（取消）后打开斜线编辑器
    await noteWin.evaluate(() => { const b = document.querySelector('#tblSetCancel'); if (b) b.click(); });
    await noteWin.evaluate(() => { openDiagonalEditor(note.tables[0], 0, 0); });
    await expect(noteWin.locator('#diagTSize')).toBeVisible();
    const diagAttrs = await noteWin.evaluate(() => ({
      color: document.querySelector('#diagTColor').getAttribute('value'),
      size: document.querySelector('#diagTSize').getAttribute('value')
    }));
    expect(diagAttrs.size).toBe('');
    expect(diagAttrs.color).not.toMatch(/[<>"]/);
    await p004AssertNoInjection(noteWin);
  } finally { await closeApp(ctx); }
});

test('P0-04 主窗/独立窗阻止顶层导航与新窗口，本地重载/query 仍可用', async () => {
  const seed = {
    version: 2, settings: { viewMode: 'board', lastSeenVersion: EXPECTED_VERSION }, groups: [], trash: [],
    notes: [p004HostileNote('p004-hostile', '正常标题', true)]
  };
  const ctx = await openApp({ seed });
  try {
    const fixture = path.join(ctx.userDataDir, 'p004-fixture.html');
    await fs.writeFile(fixture, '<!doctype html><title>FIXTURE</title><p>fixture</p>');
    const fixtureUrl = 'file:///' + fixture.replace(/\\/g, '/');
    const mainUrl = ctx.win.url();

    // 主进程计数：will-navigate 尝试次数 + 新建窗口次数，证明点击确实触发了导航/开窗请求且被拦截
    await ctx.electronApp.evaluate(({ app, BrowserWindow }) => {
      globalThis.__p004Nav = { main: 0, mainFrame: 0, note: 0, noteFrame: 0, created: 0 };
      const attach = (w) => {
        const isNote = /note\.html/.test(w.webContents.getURL());
        w.webContents.on('will-navigate', () => { if (isNote) globalThis.__p004Nav.note++; else globalThis.__p004Nav.main++; });
        w.webContents.on('will-frame-navigate', () => { if (isNote) globalThis.__p004Nav.noteFrame++; else globalThis.__p004Nav.mainFrame++; });
      };
      BrowserWindow.getAllWindows().forEach(attach);
      app.on('browser-window-created', () => { globalThis.__p004Nav.created++; });
    });
    const nav = () => ctx.electronApp.evaluate(() => ({ ...globalThis.__p004Nav }));

    // 主窗：普通锚点点击 -> will-navigate 被观察到，但 URL 不变、API 可用
    await ctx.win.evaluate((href) => {
      const a = document.createElement('a'); a.id = 'p004-nav-main'; a.href = href; a.textContent = 'go';
      a.style.cssText = 'position:fixed;left:4px;bottom:4px;z-index:2147483647;background:#fff;color:#000;padding:6px;font-size:14px;';
      document.body.appendChild(a);
    }, fixtureUrl);
    await p004WaitForElement(ctx.win, '#p004-nav-main');
    await p004MouseClick(ctx.win, '#p004-nav-main');
    await ctx.win.waitForTimeout(300);
    const navAfterMain = await nav();
    expect(navAfterMain.main + navAfterMain.mainFrame).toBeGreaterThanOrEqual(1); // 守卫确实观察到点击发起的导航
    expect(ctx.win.url()).toBe(mainUrl);
    expect(ctx.win.url()).toBe(mainUrl);
    expect(await ctx.win.evaluate(() => typeof window.api)).toBe('object');

    // target=_blank：点击被观察到、不新建窗口、URL 不变
    const wc = (await ctx.electronApp.windows()).length;
    const createdBefore = (await nav()).created;
    await ctx.win.evaluate((href) => {
      const a = document.createElement('a'); a.id = 'p004-blank-main'; a.href = href; a.target = '_blank'; a.textContent = 'go';
      a.style.cssText = 'position:fixed;left:4px;bottom:40px;z-index:2147483647;background:#fff;color:#000;padding:6px;font-size:14px;';
      a.addEventListener('click', () => { window.__p004BlankMain = true; });
      document.body.appendChild(a);
    }, fixtureUrl);
    await p004MouseClick(ctx.win, '#p004-blank-main');
    await ctx.win.waitForTimeout(400);
    expect(await ctx.win.evaluate(() => window.__p004BlankMain === true)).toBe(true);
    expect((await nav()).created).toBe(createdBefore);
    expect((await ctx.electronApp.windows()).length).toBe(wc);
    expect(ctx.win.url()).toBe(mainUrl);

    // window.open：被拒绝（返回空），不新建窗口
    const openMain = await ctx.win.evaluate((href) => (window.open(href) ? 'opened' : 'denied'), fixtureUrl);
    await ctx.win.waitForTimeout(400);
    expect(openMain).toBe('denied');
    expect((await nav()).created).toBe(createdBefore);
    expect((await ctx.electronApp.windows()).length).toBe(wc);
    expect(ctx.win.url()).toBe(mainUrl);

    // 程序化重载不受影响（应用仍可用）
    await ctx.win.reload();
    await ctx.win.waitForLoadState('domcontentloaded');
    await expect(ctx.win.locator('#btnAdd')).toBeVisible();
    await expect.poll(() => ctx.win.evaluate(() => typeof window.api)).toBe('object');

    // 独立窗：query 加载正常；普通锚点 / _blank / window.open 均被拦截
    const noteWin = (await ctx.electronApp.windows()).find((w) => w.url().includes('note.html'));
    expect(noteWin.url()).toContain('note.html?id=');
    await expect(noteWin.locator('#dnTitle')).toHaveValue('正常标题');
    const noteUrl = noteWin.url();
    await noteWin.evaluate((href) => {
      const a = document.createElement('a'); a.id = 'p004-nav-note'; a.href = href; a.textContent = 'go';
      a.style.cssText = 'position:fixed;left:4px;bottom:4px;z-index:2147483647;background:#fff;color:#000;padding:6px;font-size:14px;';
      document.body.appendChild(a);
    }, fixtureUrl);
    await p004WaitForElement(noteWin, '#p004-nav-note');
    await p004MouseClick(noteWin, '#p004-nav-note');
    await noteWin.waitForTimeout(300);
    const navAfterNote = await nav();
    expect(navAfterNote.note + navAfterNote.noteFrame).toBeGreaterThanOrEqual(1); // 独立窗守卫同样观察到导航尝试
    expect(noteWin.url()).toBe(noteUrl);

    const wc2 = (await ctx.electronApp.windows()).length;
    const createdBefore2 = (await nav()).created;
    await noteWin.evaluate((href) => {
      const a = document.createElement('a'); a.id = 'p004-blank-note'; a.href = href; a.target = '_blank'; a.textContent = 'go';
      a.style.cssText = 'position:fixed;left:4px;bottom:40px;z-index:2147483647;background:#fff;color:#000;padding:6px;font-size:14px;';
      a.addEventListener('click', () => { window.__p004BlankNote = true; });
      document.body.appendChild(a);
    }, fixtureUrl);
    await p004MouseClick(noteWin, '#p004-blank-note');
    await noteWin.waitForTimeout(400);
    expect(await noteWin.evaluate(() => window.__p004BlankNote === true)).toBe(true);
    expect((await nav()).created).toBe(createdBefore2);
    expect((await ctx.electronApp.windows()).length).toBe(wc2);
    expect(noteWin.url()).toBe(noteUrl);

    const openNote = await noteWin.evaluate((href) => (window.open(href) ? 'opened' : 'denied'), fixtureUrl);
    await noteWin.waitForTimeout(400);
    expect(openNote).toBe('denied');
    expect((await nav()).created).toBe(createdBefore2);
    expect((await ctx.electronApp.windows()).length).toBe(wc2);
    expect(noteWin.url()).toBe(noteUrl);
    await expect.poll(() => noteWin.evaluate(() => { const el = document.querySelector('#dnTitle'); return el ? el.value : null; })).toBe('正常标题');
  } finally { await closeApp(ctx); }
});

test('P0-04 open-external 仅放行真实 http(s)，openPath 附件仍放行（mock shell）', async () => {
  const seed = searchViewSeed();
  seed.notes[0].id = 'attachment-note';
  seed.notes[0].content = '[[file:attachment-file]]';
  seed.notes[0].files = [{ id: 'attachment-file', path: 'C:/notes/ok.txt', isDir: false }];
  const ctx = await openApp({ seed });
  try {
    await ctx.electronApp.evaluate(({ shell }) => {
      globalThis.__p004RealOpenExternal = shell.openExternal;
      globalThis.__p004RealOpenPath = shell.openPath;
      globalThis.__p004Opened = [];
      globalThis.__p004OpenedPath = [];
      shell.openExternal = async (u) => { globalThis.__p004Opened.push(u); };
      shell.openPath = async (p) => { globalThis.__p004OpenedPath.push(p); return ''; };
    });

    const r = await ctx.win.evaluate(async () => ({
      https: await window.api.openExternal('https://example.com/a'),
      http: await window.api.openExternal('http://host.example/b'),
      mailto: await window.api.openExternal('mailto:a@b.c'),
      file: await window.api.openExternal('file:///C:/Windows/win.ini'),
      js: await window.api.openExternal('javascript:alert(1)'),
      ctrl: await window.api.openExternal('https://evil.example/x\ncalc.exe'),
      nohost: await window.api.openExternal('https://'),
      opened: await window.api.openFilePath('attachment-note', 'attachment-file'),
      unknown: await window.api.openFilePath('attachment-note', 'missing'),
      rawPath: await window.api.openFilePath('C:/notes/ok.txt', false)
    }));
    expect(r.https).toBe(true);
    expect(r.http).toBe(true);
    expect(r.mailto).toBe(false);
    expect(r.file).toBe(false);
    expect(r.js).toBe(false);
    expect(r.ctrl).toBe(false);
    expect(r.nohost).toBe(false);
    expect(r.opened.ok).toBe(true);
    expect(r.unknown.ok).toBe(false);
    expect(r.rawPath.ok).toBe(false);

    const recorded = await ctx.electronApp.evaluate(() => ({ opened: globalThis.__p004Opened, paths: globalThis.__p004OpenedPath }));
    expect(recorded.opened).toEqual(['https://example.com/a', 'http://host.example/b']);
    expect(recorded.paths).toEqual(['C:/notes/ok.txt']);

    // 被 mock 的 openExternal 抛错时返回 false 且不产生未处理拒绝
    await ctx.electronApp.evaluate(({ shell }) => { shell.openExternal = async () => { throw new Error('模拟失败'); }; });
    expect(await ctx.win.evaluate(() => window.api.openExternal('https://example.com/fail'))).toBe(false);
  } finally {
    await ctx.electronApp.evaluate(({ shell }) => {
      if (globalThis.__p004RealOpenExternal) shell.openExternal = globalThis.__p004RealOpenExternal;
      if (globalThis.__p004RealOpenPath) shell.openPath = globalThis.__p004RealOpenPath;
      delete globalThis.__p004RealOpenExternal;
      delete globalThis.__p004RealOpenPath;
      delete globalThis.__p004Opened;
      delete globalThis.__p004OpenedPath;
    }).catch(() => {});
    await closeApp(ctx);
  }
});

test('P0-04 IPC 来源：未注册窗口被拒且无 OS 启动项/shell/写盘/可见性副作用', async () => {
  const ctx = await openApp();
  const dataPath = path.join(ctx.userDataDir, 'notes-data.json');
  const recPath = path.join(ctx.userDataDir, 'notes-recovery.json');
  const readMaybe = async (p) => { try { return await fs.readFile(p, 'utf8'); } catch (e) { return null; } };
  try {
    // mock 外部 OS 副作用：shell 与开机自启动都必须 0 调用
    await ctx.electronApp.evaluate(({ shell, app, BrowserWindow }) => {
      globalThis.__p004Shell = { external: [], path: [] };
      globalThis.__p004Login = { set: 0, get: 0 };
      globalThis.__p004RealExt = shell.openExternal;
      globalThis.__p004RealPath = shell.openPath;
      globalThis.__p004RealSetLogin = app.setLoginItemSettings;
      globalThis.__p004RealGetLogin = app.getLoginItemSettings;
      shell.openExternal = async (u) => { globalThis.__p004Shell.external.push(u); };
      shell.openPath = async (p) => { globalThis.__p004Shell.path.push(p); return ''; };
      app.setLoginItemSettings = () => { globalThis.__p004Login.set++; };
      app.getLoginItemSettings = () => { globalThis.__p004Login.get++; return { openAtLogin: false }; };
      globalThis.__p004MainRef = BrowserWindow.getAllWindows().find((x) => /renderer[\\/]index\.html/.test(x.webContents.getURL()));
    });
    const mainBefore = await ctx.electronApp.evaluate(() => ({
      opacity: globalThis.__p004MainRef.getOpacity(),
      top: globalThis.__p004MainRef.isAlwaysOnTop(),
      visible: globalThis.__p004MainRef.isVisible()
    }));

    // 未注册的隐藏窗口：真实 preload + 应用页面（index.html）
    await ctx.electronApp.evaluate(({ BrowserWindow }, { preload, page }) => {
      const w = new BrowserWindow({ show: false, webPreferences: { preload, contextIsolation: true, nodeIntegration: false } });
      globalThis.__p004RogueWin = w;
      return w.loadFile(page);
    }, { preload: path.join(ROOT, 'preload.js'), page: path.join(ROOT, 'renderer', 'index.html') });

    let rogue = null;
    await expect.poll(async () => {
      rogue = (await ctx.electronApp.windows()).find((p) => p.url().includes('renderer/index.html') && p !== ctx.win) || null;
      return !!rogue;
    }).toBe(true);
    await expect.poll(() => rogue.evaluate(() => typeof (window.api && window.api.loadData))).toBe('function');

    // 先让合法首启保存/窗口状态落定，再对磁盘做快照
    await ctx.win.waitForTimeout(900);
    const diskBefore = { data: await readMaybe(dataPath), recovery: await readMaybe(recPath) };

    const rogueResults = await rogue.evaluate(async () => {
      const out = {};
      out.load = await window.api.loadData().then(() => 'resolved', () => 'rejected');
      out.save = await window.api.saveData({ notes: [] }).then(() => 'resolved', () => 'rejected');
      out.draft = window.api.captureDraft({ settings: {}, groups: [], notes: [], trash: [] });
      out.noteUpdate = await window.api.noteUpdate({ id: 'x' }).then((v) => v, () => 'rejected');
      out.noteDraft = window.api.captureNoteDraft({ id: 'x' });
      out.fileOpen = await window.api.openFilePath('C:/Windows/win.ini', false).then(() => 'resolved', () => 'rejected');
      out.openExternal = await window.api.openExternal('https://example.com/').then((v) => v, () => 'rejected');
      out.fontSize = await window.api.setFontSize(99).then(() => 'resolved', () => 'rejected');
      out.startup = await window.api.setAutoLaunch(true).then(() => 'resolved', () => 'rejected');
      // 代表性命中 send 通道：不得改变主窗状态（含可见性）
      window.api.setAlwaysOnTop(true);
      window.api.setOpacity(0.1);
      window.api.hide();
      return out;
    });
    expect(rogueResults.load).toBe('rejected');
    expect(rogueResults.save).toBe('rejected');
    expect(rogueResults.draft).toBe(false);
    expect(rogueResults.noteUpdate).toBe(false);
    expect(rogueResults.noteDraft).toBe(false);
    expect(rogueResults.fileOpen).toBe('rejected');
    expect(rogueResults.openExternal).toBe('rejected');
    expect(rogueResults.fontSize).toBe('rejected');
    expect(rogueResults.startup).toBe('rejected');

    const external = await ctx.electronApp.evaluate(() => ({
      shell: { external: globalThis.__p004Shell.external.length, path: globalThis.__p004Shell.path.length },
      login: { ...globalThis.__p004Login }
    }));
    expect(external.shell).toEqual({ external: 0, path: 0 });
    expect(external.login).toEqual({ set: 0, get: 0 });
    const mainAfter = await ctx.electronApp.evaluate(() => ({
      opacity: globalThis.__p004MainRef.getOpacity(),
      top: globalThis.__p004MainRef.isAlwaysOnTop(),
      visible: globalThis.__p004MainRef.isVisible()
    }));
    expect(mainAfter).toEqual(mainBefore);

    // 拒绝调用不得写盘：等待屏障后正式存档与恢复草稿内容/缺失状态均不变
    await ctx.win.waitForTimeout(900);
    const diskAfter = { data: await readMaybe(dataPath), recovery: await readMaybe(recPath) };
    expect(diskAfter).toEqual(diskBefore);

    // 缺失 / 销毁 / 受信 sender 但 frame 缺失、null、getter 抛异常的入口（模拟事件）一律失败关闭
    const degenerates = await ctx.electronApp.evaluate(async ({ ipcMain, BrowserWindow }) => {
      const out = {};
      const mainRef = globalThis.__p004MainRef;
      const load = ipcMain._invokeHandlers.get('data:load');
      const update = ipcMain._invokeHandlers.get('note:update');
      const draft = ipcMain.listeners('data:draft')[0];
      const noteDraft = ipcMain.listeners('note:draft')[0];
      try { await load({}); out.noSender = 'resolved'; } catch (e) { out.noSender = 'rejected'; }
      try { await load({ sender: { isDestroyed: () => true } }); out.destroyedObj = 'resolved'; } catch (e) { out.destroyedObj = 'rejected'; }
      try { await load({ sender: mainRef.webContents }); out.missingFrame = 'resolved'; } catch (e) { out.missingFrame = 'rejected'; }
      try { await load({ sender: mainRef.webContents, senderFrame: null }); out.nullFrame = 'resolved'; } catch (e) { out.nullFrame = 'rejected'; }
      const throwEv = { sender: mainRef.webContents };
      Object.defineProperty(throwEv, 'senderFrame', { get() { throw new Error('boom'); } });
      try { await load(throwEv); out.throwFrame = 'resolved'; } catch (e) { out.throwFrame = 'rejected'; }
      const dEv = { sender: mainRef.webContents, senderFrame: null }; draft(dEv, {}); out.nullFrameDraft = dEv.returnValue;
      const dEv2 = { sender: mainRef.webContents }; noteDraft(dEv2, { id: 'x' }); out.missingFrameNoteDraft = dEv2.returnValue;
      // 真实销毁的 WebContents 与其 frame（非 {isDestroyed:true} 伪对象）
      const bt = new BrowserWindow({ show: false });
      await bt.loadURL('about:blank');
      const deadWc = bt.webContents;
      let deadFrame = null; try { deadFrame = deadWc.mainFrame; } catch (e) { /* ignore */ }
      bt.destroy();
      try { await load({ sender: deadWc, senderFrame: deadFrame }); out.deadWc = 'resolved'; } catch (e) { out.deadWc = 'rejected'; }
      try { await load({ sender: mainRef.webContents, senderFrame: deadFrame }); out.deadFrame = 'resolved'; } catch (e) { out.deadFrame = 'rejected'; }
      out.updateNoSender = await update({}, { id: 'x', title: 't' });
      return out;
    });
    expect(degenerates.noSender).toBe('rejected');
    expect(degenerates.destroyedObj).toBe('rejected');
    expect(degenerates.missingFrame).toBe('rejected');
    expect(degenerates.nullFrame).toBe('rejected');
    expect(degenerates.throwFrame).toBe('rejected');
    expect(degenerates.nullFrameDraft).toBe(false);
    expect(degenerates.missingFrameNoteDraft).toBe(false);
    expect(degenerates.deadWc).toBe('rejected');
    expect(degenerates.deadFrame).toBe('rejected');
    expect(degenerates.updateNoSender).toBe(false);
  } finally {
    await ctx.electronApp.evaluate(({ shell, app }) => {
      if (globalThis.__p004RealExt) shell.openExternal = globalThis.__p004RealExt;
      if (globalThis.__p004RealPath) shell.openPath = globalThis.__p004RealPath;
      if (globalThis.__p004RealSetLogin) app.setLoginItemSettings = globalThis.__p004RealSetLogin;
      if (globalThis.__p004RealGetLogin) app.getLoginItemSettings = globalThis.__p004RealGetLogin;
      delete globalThis.__p004RealExt; delete globalThis.__p004RealPath;
      delete globalThis.__p004RealSetLogin; delete globalThis.__p004RealGetLogin;
      if (globalThis.__p004RogueWin && !globalThis.__p004RogueWin.isDestroyed()) globalThis.__p004RogueWin.destroy();
    }).catch(() => {});
    await closeApp(ctx);
  }
});

test('P0-04 IPC 来源：受信窗口被 loadURL 到其它本地页面后拒绝（含同名伪装路径）', async () => {
  const ctx = await openApp();
  try {
    const dir = ctx.userDataDir;
    await fs.mkdir(path.join(dir, 'p004-look'), { recursive: true });
    await fs.writeFile(path.join(dir, 'p004-other.html'), '<!doctype html><title>other</title>');
    await fs.writeFile(path.join(dir, 'p004-look', 'index.html'), '<!doctype html><title>look</title>');
    await fs.writeFile(path.join(dir, 'p004-look', 'index.html.evil'), '<!doctype html><title>evil</title>');
    await ctx.electronApp.evaluate(({ BrowserWindow }) => {
      globalThis.__p004MainRef = BrowserWindow.getAllWindows().find((x) => /renderer[\\/]index\.html/.test(x.webContents.getURL()));
    });

    const tryLoadAndCall = async (filePath) => {
      await ctx.electronApp.evaluate(({ BrowserWindow }, url) => globalThis.__p004MainRef.loadURL(url), 'file:///' + filePath.replace(/\\/g, '/'));
      await expect.poll(() => ctx.win.evaluate(() => typeof (window.api && window.api.loadData))).toBe('function');
      return ctx.win.evaluate(async () => ({
        load: await window.api.loadData().then(() => 'resolved', () => 'rejected'),
        draft: window.api.captureDraft({ settings: {}, groups: {}, notes: [], trash: [] })
      }));
    };

    const files = [
      path.join(dir, 'p004-other.html'),
      path.join(dir, 'p004-look', 'index.html'),       // 同名不同目录
      path.join(dir, 'p004-look', 'index.html.evil')   // 前缀伪装
    ];
    for (const f of files) {
      const r = await tryLoadAndCall(f);
      expect(r.load).toBe('rejected');
      expect(r.draft).toBe(false);
    }
  } finally { await closeApp(ctx); }
});

test('P0-04 IPC 来源：子框架 senderFrame 被拒（真实子框架对象，模拟处理器入口证据）', async () => {
  const ctx = await openApp();
  try {
    const dir = ctx.userDataDir;
    const capPreload = path.join(dir, 'p004-cap-preload.js');
    await fs.writeFile(capPreload, "const { contextBridge, ipcRenderer } = require('electron');\ncontextBridge.exposeInMainWorld('p004cap', { capture: () => ipcRenderer.invoke('p004:capture-frame') });\n");
    await fs.writeFile(path.join(dir, 'p004-parent.html'), '<!doctype html><html><body><iframe id="f" srcdoc="child" style="width:200px;height:80px"></iframe></body></html>');

    await ctx.electronApp.evaluate(({ BrowserWindow, ipcMain }, { preload, parent }) => {
      globalThis.__p004Cap = null;
      ipcMain.handle('p004:capture-frame', (event) => {
        globalThis.__p004Cap = { frame: event.senderFrame, isMain: false, url: '' };
        try { globalThis.__p004Cap.isMain = event.senderFrame === event.sender.mainFrame; } catch (e) { /* ignore */ }
        try { globalThis.__p004Cap.url = event.senderFrame ? event.senderFrame.url : ''; } catch (e) { /* ignore */ }
        return true;
      });
      const w = new BrowserWindow({ show: false, webPreferences: { preload, contextIsolation: true, nodeIntegration: false, nodeIntegrationInSubFrames: true } });
      globalThis.__p004CapWin = w;
      return w.loadFile(parent);
    }, { preload: capPreload, parent: path.join(dir, 'p004-parent.html') });

    let capWin = null;
    await expect.poll(async () => {
      capWin = (await ctx.electronApp.windows()).find((p) => p.url().includes('p004-parent.html')) || null;
      return !!capWin;
    }).toBe(true);
    await expect.poll(() => capWin.evaluate(() => { const f = document.getElementById('f'); return !!(f && f.contentWindow && f.contentWindow.p004cap); })).toBe(true);

    await capWin.evaluate(() => document.getElementById('f').contentWindow.p004cap.capture());
    await expect.poll(() => ctx.electronApp.evaluate(() => !!(globalThis.__p004Cap && globalThis.__p004Cap.frame))).toBe(true);

    const cap = await ctx.electronApp.evaluate(() => ({ isMain: globalThis.__p004Cap.isMain, url: globalThis.__p004Cap.url }));
    expect(cap.isMain).toBe(false);                 // 真实子框架对象（frame !== mainFrame）
    expect(cap.url).toContain('srcdoc');

    // 用真实子框架对象作为受信主窗事件的 senderFrame：处理器入口被拒（模拟入口，非端到端帧暴露）
    const rejected = await ctx.electronApp.evaluate(async ({ BrowserWindow, ipcMain }) => {
      const mainWin = BrowserWindow.getAllWindows().find((x) => /renderer[\\/]index\.html/.test(x.webContents.getURL()));
      const event = { sender: mainWin.webContents, senderFrame: globalThis.__p004Cap.frame };
      try { await ipcMain._invokeHandlers.get('data:load')(event); return 'resolved'; } catch (e) { return 'rejected'; }
    });
    expect(rejected).toBe('rejected');
  } finally {
    await ctx.electronApp.evaluate(({ ipcMain }) => {
      try { ipcMain.removeHandler('p004:capture-frame'); } catch (e) { /* ignore */ }
      if (globalThis.__p004CapWin && !globalThis.__p004CapWin.isDestroyed()) globalThis.__p004CapWin.destroy();
    }).catch(() => {});
    await closeApp(ctx);
  }
});

test('P0-04 IPC 来源：受信独立窗自更新成功、跨 ID 拒绝，主窗与磁盘/草稿不受影响', async () => {
  const now = Date.now();
  const mk = (id, title, pin) => ({
    id, title, content: '正文', type: 'note', items: [], images: [], files: [], tables: [],
    color: '#93f1ce', textColor: null, groupId: null, pinned: false, desktopPin: !!pin, reminder: null,
    x: 40, y: 40, positionAll: { x: 40, y: 40 }, w: 220, h: 160, z: 1, createdAt: now, updatedAt: now
  });
  const seed = {
    version: 2, settings: { viewMode: 'board', lastSeenVersion: EXPECTED_VERSION }, groups: [], trash: [],
    notes: [mk('p004-note-a', 'A 原题', true), mk('p004-note-b', 'B 原题', false)]
  };
  const ctx = await openApp({ seed });
  const dataPath = path.join(ctx.userDataDir, 'notes-data.json');
  const recPath = path.join(ctx.userDataDir, 'notes-recovery.json');
  const readMaybe = async (p) => { try { return await fs.readFile(p, 'utf8'); } catch (e) { return null; } };
  try {
    await expect.poll(async () => (await ctx.electronApp.windows()).filter((w) => w.url().includes('note.html')).length).toBe(1);
    const noteWin = (await ctx.electronApp.windows()).find((w) => w.url().includes('note.html'));

    // 自身 ID：同步草稿 + 更新成功且落盘保留
    const own = await noteWin.evaluate(async () => {
      const api = window.api;
      const note = { id: 'p004-note-a', title: 'A 自更新', content: 'A 正文', type: 'note', items: [], images: [], files: [], tables: [], updatedAt: Date.now() };
      const token = api.captureNoteDraft(note);
      const saved = await api.noteUpdate(note, { draftToken: token });
      return { tokenType: typeof token, saved };
    });
    expect(own.saved).toBe(true);
    expect(own.tokenType).toBe('number');

    // 跨 ID：更新/同步草稿都必须被拒（false），且磁盘与恢复草稿不变
    await ctx.win.waitForTimeout(500);
    const recoveryBeforeCross = await readMaybe(recPath);
    const cross = await noteWin.evaluate(async () => {
      const api = window.api;
      return {
        update: await api.noteUpdate({ id: 'p004-note-b', title: 'B 被篡改' }, {}).then((v) => v, () => 'rejected'),
        draft: api.captureNoteDraft({ id: 'p004-note-b', title: 'B 草稿' })
      };
    });
    expect(cross.update).toBe(false);
    expect(cross.draft).toBe(false);
    await ctx.win.waitForTimeout(500);
    expect(await readMaybe(recPath)).toBe(recoveryBeforeCross);
    const disk = JSON.parse(await readMaybe(dataPath));
    const a = disk.notes.find((n) => n.id === 'p004-note-a');
    const b = disk.notes.find((n) => n.id === 'p004-note-b');
    expect(a.title).toBe('A 自更新');
    expect(b.title).toBe('B 原题');
    expect(JSON.stringify(b)).not.toContain('篡改');

    // 受信独立窗被程序化加载到另一个 note.html?id=：身份受信但 note id 不匹配 -> 仍拒绝
    await ctx.electronApp.evaluate(({ BrowserWindow }, notePage) => {
      const w = BrowserWindow.getAllWindows().find((x) => x.webContents.getURL().includes('note.html'));
      return w.loadFile(notePage, { query: { id: 'p004-note-b' } });
    }, path.join(ROOT, 'renderer', 'note.html'));
    await expect.poll(() => noteWin.evaluate(() => typeof (window.api && window.api.loadData))).toBe('function');
    const mismatch = await noteWin.evaluate(async () => ({
      load: await window.api.loadData().then(() => 'resolved', () => 'rejected'),
      draft: window.api.captureNoteDraft({ id: 'p004-note-a', title: 'A via mismatch' })
    }));
    expect(mismatch.load).toBe('rejected');
    expect(mismatch.draft).toBe(false);

    // 主窗合法来源不受影响
    const mainOk = await ctx.win.evaluate(async () => ({
      load: await window.api.loadData().then((r) => !!(r && 'status' in r), () => false),
      font: await window.api.setFontSize(15).then((v) => v, () => 'rejected')
    }));
    expect(mainOk.load).toBe(true);
    expect(mainOk.font).toBe(15);

    // 恢复为自身 ID 后合法来源再次可用
    await ctx.electronApp.evaluate(({ BrowserWindow }, notePage) => {
      const w = BrowserWindow.getAllWindows().find((x) => x.webContents.getURL().includes('note.html'));
      return w.loadFile(notePage, { query: { id: 'p004-note-a' } });
    }, path.join(ROOT, 'renderer', 'note.html'));
    await expect.poll(() => noteWin.evaluate(() => typeof (window.api && window.api.loadData))).toBe('function');
    const restored = await noteWin.evaluate(async () => ({
      load: await window.api.loadData().then((r) => !!(r && 'status' in r), () => false),
      draft: window.api.captureNoteDraft({ id: 'p004-note-a', title: 'A 恢复草稿' })
    }));
    expect(restored.load).toBe(true);
    expect(typeof restored.draft).toBe('number');
  } finally {
    await closeApp(ctx);
  }
});

test('P0-04 协议：注册的 note-* 协议按目录返回真实字节并支持编码文件名（含渲染加载）', async () => {
  const ctx = await openApp();
  try {
    const png = Buffer.from(UX01_PNG_1PX.split(',')[1], 'base64');
    const put = async (dir, name, buf) => {
      await fs.mkdir(path.join(ctx.userDataDir, dir), { recursive: true });
      await fs.writeFile(path.join(ctx.userDataDir, dir, name), buf);
    };
    await put('images', 'a b.png', png);
    await put('backgrounds', '背景.png', Buffer.from('BG-CN'));
    await put('fonts', 'f test.woff', Buffer.from('FONT-BYTES'));
    await put('sounds', 's test.mp3', Buffer.from('SOUND-BYTES'));

    const results = await ctx.electronApp.evaluate(async ({ net }) => {
      const get = async (u) => {
        try { const r = await net.fetch(u); const buf = Buffer.from(await r.arrayBuffer()); return { status: r.status, hex: buf.toString('hex'), text: buf.toString('utf8') }; }
        catch (e) { return { transport: String((e && e.message) || e) }; }
      };
      return {
        img: await get('note-img://local/a%20b.png'),
        bg: await get('note-bg://local/' + encodeURIComponent('背景.png')),
        font: await get('note-font://local/' + encodeURIComponent('f test.woff')),
        sound: await get('note-sound://local/' + encodeURIComponent('s test.mp3'))
      };
    });
    expect(results.img.status).toBe(200);
    expect(results.img.hex).toBe(png.toString('hex'));
    expect(results.bg.status).toBe(200);
    expect(results.bg.text).toBe('BG-CN');
    expect(results.font.text).toBe('FONT-BYTES');
    expect(results.sound.text).toBe('SOUND-BYTES');

    // 真实渲染加载：背景 CSS 生效 + <img> 从 note-img 解码加载（1x1 png）
    const rendered = await ctx.win.evaluate(async () => {
      state.settings.backgroundImage = 'note-bg://local/' + encodeURIComponent('背景.png');
      applyBackground();
      const bg = getComputedStyle(document.getElementById('bgLayer')).backgroundImage;
      const im = document.createElement('img');
      im.id = 'p004-proto-img';
      const loaded = new Promise((res) => { im.onload = () => res(true); im.onerror = () => res(false); });
      im.src = 'note-img://local/a%20b.png';
      document.body.appendChild(im);
      const ok = await loaded;
      return { bg, ok, w: im.naturalWidth, h: im.naturalHeight };
    });
    expect(rendered.bg).toContain('note-bg');
    expect(rendered.ok).toBe(true);
    expect(rendered.w).toBe(1);
    expect(rendered.h).toBe(1);
  } finally { await closeApp(ctx); }
});

test('P0-04 协议：非法 host/路径/缺失被拒（404 或 Chromium 传输拒绝）', async () => {
  const ctx = await openApp();
  try {
    await fs.mkdir(path.join(ctx.userDataDir, 'images', 'subdir'), { recursive: true });
    await fs.writeFile(path.join(ctx.userDataDir, 'images', 'ok.png'), Buffer.from('OK'));
    await fs.writeFile(path.join(ctx.userDataDir, 'secret.png'), Buffer.from('SECRET'));

    const results = await ctx.electronApp.evaluate(async ({ net }) => {
      const probe = async (u) => {
        try { const r = await net.fetch(u); return { status: r.status, body: Buffer.from(await r.arrayBuffer()).toString('utf8') }; }
        catch (e) { return { transport: 'rejected' }; }
      };
      return {
        ok: await probe('note-img://local/ok.png'),
        wrongHost: await probe('note-img://evil/ok.png'),
        userinfo: await probe('note-img://user@local/ok.png'),
        port: await probe('note-img://local:8080/ok.png'),
        crossScheme: await probe('note-bg://local/ok.png'),
        missing: await probe('note-img://local/missing.png'),
        dir: await probe('note-img://local/subdir'),
        encSlash: await probe('note-img://local/a%2fok.png'),
        encBackslash: await probe('note-img://local/a%5cok.png'),
        dotEnc: await probe('note-img://local/%2e%2e%2fsecret.png'),
        ads: await probe('note-img://local/ok.png%3aads'),
        nul: await probe('note-img://local/ok%00.png')
      };
    });
    expect(results.ok.status).toBe(200);
    expect(results.ok.body).toBe('OK');
    for (const key of ['wrongHost', 'userinfo', 'port', 'crossScheme', 'missing', 'dir', 'encSlash', 'encBackslash', 'dotEnc', 'ads', 'nul']) {
      const r = results[key];
      const rejected = r.transport === 'rejected' || (r.status === 404 && r.body === 'Not Found');
      expect(rejected, key + ' -> ' + JSON.stringify(r)).toBe(true);
    }
  } finally { await closeApp(ctx); }
});

test('P0-04 数值：非法入参不触达原生 setter/广播/落盘（模拟受信事件入口）', async () => {
  const ctx = await openApp();
  const dataPath = path.join(ctx.userDataDir, 'notes-data.json');
  const recPath = path.join(ctx.userDataDir, 'notes-recovery.json');
  const readMaybe = async (p) => { try { return await fs.readFile(p, 'utf8'); } catch (e) { return null; } };
  try {
    await ctx.electronApp.evaluate(({ BrowserWindow }) => {
      globalThis.__p004Opacity = [];
      globalThis.__p004Send = [];
      globalThis.__p004RealSetOpacity = BrowserWindow.prototype.setOpacity;
      BrowserWindow.prototype.setOpacity = function (v) { globalThis.__p004Opacity.push(v); };
      const main = BrowserWindow.getAllWindows().find((x) => /renderer[\\/]index\.html/.test(x.webContents.getURL()));
      globalThis.__p004MainRef = main;
      globalThis.__p004RealSend = main.webContents.send;
      main.webContents.send = function (...a) { globalThis.__p004Send.push(a); };
    });
    await ctx.win.waitForTimeout(900);
    const diskBefore = { data: await readMaybe(dataPath), recovery: await readMaybe(recPath) };

    const out = await ctx.electronApp.evaluate(async ({ ipcMain }) => {
      const main = globalThis.__p004MainRef;
      const ev = { sender: main.webContents, senderFrame: main.webContents.mainFrame };
      const invoke = (ch, ...args) => ipcMain._invokeHandlers.get(ch)(ev, ...args);
      const fire = (ch, ...args) => { const e = { sender: main.webContents, senderFrame: main.webContents.mainFrame }; ipcMain.listeners(ch)[0](e, ...args); return e.returnValue; };
      const bad = [NaN, Infinity, -Infinity, true, false, {}, { toString: null, valueOf: 0 }, [], [1], '', '   ', null, undefined, 'abc'];
      const results = { fontRejected: 0, fontResolved: 0, fireNoThrow: 0, fireFalse: 0, fireOther: 0, threw: 0 };
      for (const v of bad) {
        try { await invoke('settings:set-font-size', v); results.fontResolved++; } catch (e) { results.fontRejected++; }
      }
      for (const ch of ['window:set-opacity', 'window:set-self-opacity', 'window:set-note-opacity', 'note:save-note-opacity']) {
        for (const v of bad) {
          let rv;
          try { rv = fire(ch, v); } catch (e) { results.threw++; continue; }
          results.fireNoThrow++;
          if (rv === false) results.fireFalse++; else results.fireOther++;
        }
      }
      return { ...results, badCount: bad.length };
    });
    expect(out.badCount).toBe(14);
    expect(out.fontRejected).toBe(out.badCount);
    expect(out.fontResolved).toBe(0);
    expect(out.threw).toBe(0);
    expect(out.fireNoThrow).toBe(out.badCount * 4);
    expect(out.fireFalse).toBe(out.badCount * 4); // 非法 send 明确返回 false
    expect(out.fireOther).toBe(0);

    const spies = await ctx.electronApp.evaluate(() => ({ opacity: globalThis.__p004Opacity.length, send: globalThis.__p004Send.length }));
    expect(spies).toEqual({ opacity: 0, send: 0 });

    await ctx.win.waitForTimeout(700);
    expect({ data: await readMaybe(dataPath), recovery: await readMaybe(recPath) }).toEqual(diskBefore);
  } finally {
    await ctx.electronApp.evaluate(({ BrowserWindow }) => {
      if (globalThis.__p004RealSetOpacity) BrowserWindow.prototype.setOpacity = globalThis.__p004RealSetOpacity;
      if (globalThis.__p004MainRef && globalThis.__p004RealSend) globalThis.__p004MainRef.webContents.send = globalThis.__p004RealSend;
      delete globalThis.__p004RealSetOpacity; delete globalThis.__p004RealSend;
    }).catch(() => {});
    await closeApp(ctx);
  }
});

test('P0-04 数值：合法/夹取值经真实 preload 生效、持久化并广播，透明恢复', async () => {
  const now = Date.now();
  const note = {
    id: 'p004-num-note', title: '数值便签', content: 'x', type: 'note', items: [], images: [], files: [], tables: [],
    color: '#93f1ce', textColor: null, groupId: null, pinned: false, desktopPin: true, reminder: null,
    x: 40, y: 40, positionAll: { x: 40, y: 40 }, w: 220, h: 160, z: 1, createdAt: now, updatedAt: now
  };
  const ctx = await openApp({ seed: { version: 2, settings: { viewMode: 'board', lastSeenVersion: EXPECTED_VERSION }, groups: [], trash: [], notes: [note] } });
  const dataPath = path.join(ctx.userDataDir, 'notes-data.json');
  const readFontSize = async () => JSON.parse(await fs.readFile(dataPath, 'utf8')).settings.fontSize;
  const readNoteOpacity = async () => JSON.parse(await fs.readFile(dataPath, 'utf8')).settings.noteOpacity;
  try {
    await ctx.electronApp.evaluate(({ BrowserWindow }) => {
      const main = BrowserWindow.getAllWindows().find((x) => /renderer[\\/]index\.html/.test(x.webContents.getURL()));
      globalThis.__p004MainRef = main;
      globalThis.__p004Send = [];
      BrowserWindow.getAllWindows().forEach((w) => {
        const wc = w.webContents;
        wc.__p004RealSend = wc.send;
        wc.send = function (...a) { globalThis.__p004Send.push(a); return wc.__p004RealSend.apply(wc, a); };
      });
    });

    // 主窗不透明度：合法 + 夹取（0..1）
    await ctx.win.evaluate(() => window.api.setOpacity(0.62));
    await expect.poll(() => ctx.electronApp.evaluate(() => globalThis.__p004MainRef.getOpacity())).toBeCloseTo(0.62, 2);
    await ctx.win.evaluate(() => window.api.setOpacity(5));
    await expect.poll(() => ctx.electronApp.evaluate(() => globalThis.__p004MainRef.getOpacity())).toBeCloseTo(1, 2);
    await ctx.win.evaluate(() => window.api.setOpacity(-3));
    await expect.poll(() => ctx.electronApp.evaluate(() => globalThis.__p004MainRef.getOpacity())).toBeCloseTo(0, 2);
    // self opacity 作用于发送者主窗
    await ctx.win.evaluate(() => window.api.setSelfOpacity(0.5));
    await expect.poll(() => ctx.electronApp.evaluate(() => globalThis.__p004MainRef.getOpacity())).toBeCloseTo(0.5, 2);

    // 字号：合法 + 夹取（11..22），返回并落盘
    const fonts = await ctx.win.evaluate(async () => ({ ok: await window.api.setFontSize(15), hi: await window.api.setFontSize(99), lo: await window.api.setFontSize(-1) }));
    expect(fonts).toEqual({ ok: 15, hi: 22, lo: 11 });
    await expect.poll(readFontSize).toBe(11);

    // noteOpacity：合法 + 夹取（0..100），持久化并广播给主窗
    await ctx.win.evaluate(async () => { await window.api.saveNoteOpacity(55); await window.api.saveNoteOpacity(150); });
    await expect.poll(readNoteOpacity).toBe(100);
    expect(await ctx.electronApp.evaluate(() => globalThis.__p004Send.map((a) => [a[0], a[1]]))).toEqual(expect.arrayContaining([
      ['settings:font-size', 15], ['settings:font-size', 22], ['settings:font-size', 11],
      ['window:note-opacity-setting', 55], ['window:note-opacity-setting', 100]
    ]));

    // setNoteOpacity 转发给独立窗
    await ctx.win.evaluate(() => window.api.setNoteOpacity(70));
    await expect.poll(() => ctx.electronApp.evaluate(() => globalThis.__p004Send.some((a) => a[0] === 'window:note-opacity' && a[1] === 70))).toBe(true);

    expect(await ctx.electronApp.evaluate(() => globalThis.__p004MainRef.isVisible())).toBe(true);
  } finally {
    await ctx.electronApp.evaluate(({ BrowserWindow }) => {
      const main = globalThis.__p004MainRef;
      if (main && !main.isDestroyed()) main.setOpacity(1); // 恢复不透明，避免残留副作用
      BrowserWindow.getAllWindows().forEach((w) => { const wc = w.webContents; if (wc.__p004RealSend) wc.send = wc.__p004RealSend; });
    }).catch(() => {});
    await closeApp(ctx);
  }
});

test('P0-04 图片复制：合法编码图片可复制、别名/非法/非图片一律 false 且不写剪贴板', async () => {
  const ctx = await openApp();
  try {
    // 夹具必须是 nativeImage 可解码的非空位图：用原生位图生成 PNG（避免浏览器可显示、nativeImage 却解码为空的夹具）。
    const png = Buffer.from(await ctx.electronApp.evaluate(({ nativeImage }) => {
      const bmp = Buffer.alloc(4); bmp[0] = 255; bmp[1] = 0; bmp[2] = 0; bmp[3] = 255; // BGRA 不透明红，1x1
      return nativeImage.createFromBitmap(bmp, { width: 1, height: 1 }).toPNG().toString('base64');
    }), 'base64');
    await fs.mkdir(path.join(ctx.userDataDir, 'images', 'sub'), { recursive: true });
    await fs.writeFile(path.join(ctx.userDataDir, 'images', '图 片.png'), png);
    await fs.writeFile(path.join(ctx.userDataDir, 'images', 'not-image.png'), Buffer.from('NOT A PNG'));
    await fs.mkdir(path.join(ctx.userDataDir, 'images', 'dir.png'), { recursive: true });
    // 先断言初始夹具确实被 nativeImage 解码为非空图片，否则测试失去意义
    expect(await ctx.electronApp.evaluate(({ nativeImage }, f) => {
      const im = nativeImage.createFromPath(f);
      const s = im.getSize();
      return { empty: im.isEmpty(), w: s.width, h: s.height };
    }, path.join(ctx.userDataDir, 'images', '图 片.png'))).toEqual({ empty: false, w: 1, h: 1 });

    // 只 mock 最终 clipboard.writeImage（nativeImage 解码仍为真实）；finally 还原。
    await ctx.electronApp.evaluate(({ clipboard }) => {
      globalThis.__p004Clip = [];
      globalThis.__p004RealWriteImage = clipboard.writeImage;
      clipboard.writeImage = (img) => {
        const s = img.getSize();
        globalThis.__p004Clip.push({ empty: img.isEmpty(), w: s.width, h: s.height });
      };
    });

    const enc = encodeURIComponent('图 片.png');
    const results = await ctx.win.evaluate(async (name) => {
      const call = (v) => window.api.copyImage(v).then((r) => r, (e) => 'rejected:' + (e && e.message));
      return {
        valid: await call('note-img://local/' + name),
        query: await call('note-img://local/' + name + '?cache=1#frag'),
        nested: await call('note-img://local/sub/' + name),
        wrongHost: await call('note-img://evil/' + name),
        ads: await call('note-img://local/' + name + '%3aads'),
        missing: await call('note-img://local/nope.png'),
        dir: await call('note-img://local/dir.png'),
        notImage: await call('note-img://local/not-image.png'),
        number: await call(123),
        nul: await call(null),
        obj: await call({})
      };
    }, enc);

    expect(results.valid).toBe(true);
    expect(results.query).toBe(true); // 查询/片段无害
    for (const k of ['nested', 'wrongHost', 'ads', 'missing', 'dir', 'notImage', 'number', 'nul', 'obj']) {
      expect(results[k], k + ' -> ' + JSON.stringify(results[k])).toBe(false);
    }
    const clips = await ctx.electronApp.evaluate(() => globalThis.__p004Clip);
    expect(clips).toHaveLength(2); // 仅两次合法调用写剪贴板
    for (const c of clips) { expect(c.empty).toBe(false); expect(c.w).toBe(1); expect(c.h).toBe(1); }
  } finally {
    await ctx.electronApp.evaluate(({ clipboard }) => {
      if (globalThis.__p004RealWriteImage) clipboard.writeImage = globalThis.__p004RealWriteImage;
      delete globalThis.__p004RealWriteImage;
    }).catch(() => {});
    await closeApp(ctx);
  }
});

test('P0-04 表格导出：超大表格被可见拒绝且不写入文件', async () => {
  const now = Date.now();
  const rows = 201;
  const cells = Array.from({ length: rows }, () => ['x', 'y']);
  const seed = {
    version: 2, settings: { viewMode: 'board', lastSeenVersion: EXPECTED_VERSION }, groups: [], trash: [],
    notes: [{
      id: 'p004-big-table', title: '大表', content: '[[table:t1]]', type: 'note', items: [], images: [], files: [],
      tables: [{ id: 't1', rows, cols: 2, cells, merges: [], diagonals: [] }],
      color: '#93f1ce', textColor: null, groupId: null, pinned: false, desktopPin: false, reminder: null,
      x: 40, y: 40, positionAll: { x: 40, y: 40 }, w: 220, h: 160, z: 1, createdAt: now, updatedAt: now
    }]
  };
  const ctx = await openApp({ seed });
  try {
    await ctx.electronApp.evaluate(({ ipcMain }) => {
      globalThis.__p004ExportCalls = 0;
      globalThis.__p004RealExportMd = ipcMain._invokeHandlers.get('note:export-markdown');
      ipcMain.removeHandler('note:export-markdown');
      ipcMain.handle('note:export-markdown', () => { globalThis.__p004ExportCalls++; return { ok: true, path: 'should-not-happen' }; });
    });
    const r = await ctx.win.evaluate(() => {
      const n = state.notes.find((x) => x.id === 'p004-big-table');
      return exportNoteAsMarkdown(n);
    });
    expect(r.ok).toBe(false);
    expect(r.code).toBe('TABLE_MD_TOO_LARGE');
    expect(String(r.error)).toMatch(/too large to export/);
    // 可见 toast（当前语言=中文）：行 / 列 + 上限
    await expect(ctx.win.locator('#toast')).toContainText('行数');
    await expect(ctx.win.locator('#toast')).toContainText('列数');
    await expect(ctx.win.locator('#toast')).toContainText('200');
    // 同一实例内切换当前语言再次导出：toast 使用英文的 row/col 文案（不新增启动或设置导航）
    const en = await ctx.win.evaluate(() => {
      state.settings.language = 'en';
      applyLanguage();
      return exportNoteAsMarkdown(state.notes.find((x) => x.id === 'p004-big-table'));
    });
    expect(en.ok).toBe(false);
    await expect(ctx.win.locator('#toast')).toContainText('Rows');
    await expect(ctx.win.locator('#toast')).toContainText('Cols');
    await expect(ctx.win.locator('#toast')).toContainText('200');
    // 源数据未被修改
    expect(await ctx.win.evaluate(() => {
      const t = state.notes.find((x) => x.id === 'p004-big-table').tables[0];
      return { rows: t.rows, cells: t.cells.length };
    })).toEqual({ rows: 201, cells: 201 });
    expect(await ctx.electronApp.evaluate(() => globalThis.__p004ExportCalls)).toBe(0);
  } finally {
    await ctx.electronApp.evaluate(({ ipcMain }) => {
      if (globalThis.__p004RealExportMd) {
        ipcMain.removeHandler('note:export-markdown');
        ipcMain.handle('note:export-markdown', globalThis.__p004RealExportMd);
      }
    }).catch(() => {});
    await closeApp(ctx);
  }
});
