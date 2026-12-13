const { test, expect } = require('@playwright/test');
const { path, fs, EXPECTED_VERSION, openApp, closeApp, stableClick, pinBoardNote, UX01_PNG_1PX, ux01ReadData } = require('./app-fixture.js');

async function ux01PinFirstCard(ctx) {
  const noteWinPromise = ctx.electronApp.waitForEvent('window');
  await pinBoardNote(ctx.win);
  const noteWin = await noteWinPromise;
  await noteWin.waitForLoadState('domcontentloaded');
  return noteWin;
}

test('UX-01 主窗保存的表格/图片/提醒钉桌后独立窗可见，独立窗编辑回写并在重启后保持', async () => {
  const ctx = await openApp();
  let second;
  try {
    await stableClick(ctx.win.locator('#btnAdd'));
    await expect(ctx.win.locator('#board .note')).toHaveCount(1);
    // 新建后编辑区可能持有焦点；先失焦，避免后续以空 DOM 回写刚写入状态的富文本
    await ctx.win.evaluate(() => { if (document.activeElement && document.activeElement.blur) document.activeElement.blur(); });
    const noteId = await ctx.win.locator('#board .note').first().getAttribute('data-id');
    // 在主窗写入富文本协议（表格 + 图片引用 + 提醒）并经主窗保存路径落盘
    await ctx.win.evaluate((png) => {
      const n = state.notes[0];
      n.title = '富文本原题';
      n.content = '前文[[table:t1]][[img:i1]]后文';
      n.tables = [{ id: 't1', rows: 1, cols: 1, cells: [['单元格A']] }];
      n.images = [{ id: 'i1', src: png, w: 80 }];
      n.reminder = { enabled: true, time: new Date(Date.now() + 3600 * 1000).toISOString(), fired: false };
    }, UX01_PNG_1PX);
    expect(await ctx.win.evaluate(() => saveNow())).toBe(true);
    const onDisk = (await ux01ReadData(ctx.userDataDir)).notes.find((n) => n.id === noteId);
    expect(onDisk.content).toBe('前文[[table:t1]][[img:i1]]后文');
    expect(onDisk.tables[0].cells[0][0]).toBe('单元格A');
    expect(onDisk.images[0].src).toBe(UX01_PNG_1PX);

    // 钉桌：独立窗读取主窗已保存的富文本
    const noteWin = await ux01PinFirstCard(ctx);
    await expect(noteWin.locator('#dnTitle')).toHaveValue('富文本原题');
    await expect(noteWin.locator('#dnText .note-table')).toContainText('单元格A');
    await expect(noteWin.locator('#dnText img')).toHaveAttribute('src', UX01_PNG_1PX);

    // 独立窗改标题与正文（追加文字，保留表格/图片引用）
    await noteWin.locator('#dnTitle').fill('独立窗改过的标题');
    await noteWin.evaluate(() => {
      const el = document.querySelector('#dnText');
      el.appendChild(document.createTextNode(' 独立窗追加'));
      el.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await expect.poll(async () => {
      const n = (await ux01ReadData(ctx.userDataDir)).notes.find((x) => x.id === noteId);
      return n && n.title;
    }).toBe('独立窗改过的标题');
    // 便签仍隐藏（desktopPin），但主窗状态已同步到最新
    await expect(ctx.win.locator('#board .note')).toHaveCount(0);
    await expect.poll(() => ctx.win.evaluate((id) => {
      const n = state.notes.find((x) => x.id === id);
      return n && { title: n.title, content: n.content, desktopPin: n.desktopPin };
    }, noteId)).toEqual({ title: '独立窗改过的标题', content: '前文[[table:t1]][[img:i1]]后文 独立窗追加', desktopPin: true });

    // 取消钉住：回主窗显示最新值
    await stableClick(noteWin.locator('#dnUnpin'));
    await expect(ctx.win.locator('#board .note .note-title').first()).toHaveValue('独立窗改过的标题');
    await expect.poll(async () => (await ux01ReadData(ctx.userDataDir)).notes.find((n) => n.id === noteId).desktopPin).toBe(false);
    const afterUnpin = (await ux01ReadData(ctx.userDataDir)).notes.find((n) => n.id === noteId);
    expect(afterUnpin.desktopPin).toBe(false);
    expect(afterUnpin.content).toContain('[[table:t1]]');
    expect(afterUnpin.content).toContain('[[img:i1]]');
    expect(afterUnpin.content).toContain('独立窗追加');
    expect(afterUnpin.tables[0].cells[0][0]).toBe('单元格A');
    expect(afterUnpin.images[0].src).toBe(UX01_PNG_1PX);
    expect(afterUnpin.reminder.enabled).toBe(true);

    // 重启后富文本、媒体与提醒引用保持
    await ctx.electronApp.evaluate(() => process.exit(0)).catch(() => {});
    second = await openApp({ userDataDir: ctx.userDataDir });
    await expect(second.win.locator('#board .note .note-title').first()).toHaveValue('独立窗改过的标题');
    await expect(second.win.locator('#board .note .note-content .note-table')).toContainText('单元格A');
    await expect(second.win.locator('#board .note .note-content img')).toHaveAttribute('src', UX01_PNG_1PX);
    await expect(second.win.locator('#board .note .note-content')).toContainText('独立窗追加');
  } finally {
    if (second) await closeApp(second);
    else {
      await ctx.electronApp.close().catch(() => {});
      await fs.rm(ctx.userDataDir, { recursive: true, force: true }).catch(() => {});
    }
  }
});

test('UX-01 待办便签钉桌后独立窗勾选/改文本同步主窗与磁盘', async () => {
  const now = Date.now();
  const seed = {
    version: 2, settings: { viewMode: 'board', lastSeenVersion: EXPECTED_VERSION }, groups: [], trash: [],
    notes: [{
      id: 'ux01-todo', title: '待办原题', content: '', type: 'todo',
      items: [{ id: 'ux01-1', text: '第一项', done: false }, { id: 'ux01-2', text: '第二项', done: false }],
      images: [], files: [], tables: [], color: '#ffef9c', textColor: null, groupId: null,
      pinned: false, desktopPin: false, reminder: null,
      x: 40, y: 40, positionAll: { x: 40, y: 40 }, w: 240, h: 200, z: 1, createdAt: now, updatedAt: now
    }]
  };
  const ctx = await openApp({ seed });
  try {
    const noteWin = await ux01PinFirstCard(ctx);
    const items = noteWin.locator('.todo-item');
    await expect(items).toHaveCount(2);
    await items.nth(0).locator('input[type="checkbox"]').check({ force: true });
    await items.nth(1).locator('.todo-text').fill('第二项已改');
    await expect.poll(async () => {
      const n = (await ux01ReadData(ctx.userDataDir)).notes.find((x) => x.id === 'ux01-todo');
      return n && n.items.map((i) => `${i.done ? 'x' : 'o'}:${i.text}`).join('|');
    }).toBe('x:第一项|o:第二项已改');
    await expect.poll(() => ctx.win.evaluate(() => {
      const n = state.notes.find((x) => x.id === 'ux01-todo');
      return n && n.items.map((i) => `${i.done ? 'x' : 'o'}:${i.text}`).join('|');
    })).toBe('x:第一项|o:第二项已改');

    await stableClick(noteWin.locator('#dnUnpin'));
    const row = ctx.win.locator('#board .note').first();
    await expect(row.locator('.todo-item').nth(0).locator('input[type="checkbox"]')).toBeChecked();
    await expect(row.locator('.todo-item').nth(1).locator('.todo-text')).toHaveValue('第二项已改');
  } finally { await closeApp(ctx); }
});

test('UX-01 主窗保存其他便签的旧快照不会覆盖独立窗编辑，重启后两者都在', async () => {
  const now = Date.now();
  const mk = (id, title, desktopPin) => ({
    id, title, content: id + '正文', type: 'note', items: [], images: [], files: [], tables: [],
    color: '#93f1ce', textColor: null, groupId: null, pinned: false, desktopPin, reminder: null,
    x: 40, y: 40, positionAll: { x: 40, y: 40 }, w: 220, h: 160, z: 1, createdAt: now, updatedAt: now
  });
  const seed = {
    version: 2, settings: { viewMode: 'board', lastSeenVersion: EXPECTED_VERSION }, groups: [], trash: [],
    notes: [mk('ux01-other', '其他便签', false), mk('ux01-pinned', '独立便签', false)]
  };
  const ctx = await openApp({ seed });
  let second;
  try {
    // 钉桌第二张便签（订阅事件后再触发，避免与启动时序竞态）
    const noteWinPromise = ctx.electronApp.waitForEvent('window');
    await ctx.win.locator('#board .note[data-id="ux01-pinned"] .t-desktop').evaluate(button => button.click());
    const noteWin = await noteWinPromise;
    await noteWin.waitForLoadState('domcontentloaded');
    await expect(noteWin.locator('#dnTitle')).toHaveValue('独立便签');

    // 拦截 data:save：记录主窗快照但不落盘（模拟该次保存尚未写入）。之后用真实处理器重放这张旧快照。
    await ctx.electronApp.evaluate(({ ipcMain }) => {
      globalThis.__ux01RealSave = ipcMain._invokeHandlers.get('data:save');
      ipcMain.removeHandler('data:save');
      ipcMain.handle('data:save', (e, data) => {
        globalThis.__ux01HeldSnapshot = data;
        return true;
      });
    });
    // 主窗编辑其他便签并强制保存 → 抓取到「其他便签新、独立便签旧」的快照
    await ctx.win.locator('#board .note[data-id="ux01-other"] .note-title').fill('其他便签已改');
    await ctx.win.evaluate(() => { saveNow(); });
    await expect.poll(() => ctx.electronApp.evaluate(() => {
      const d = globalThis.__ux01HeldSnapshot;
      if (!d) return null;
      return d.notes.find((n) => n.id === 'ux01-other').title;
    })).toBe('其他便签已改');

    // 独立窗编辑自己 → note:update 立即写盘
    await noteWin.locator('#dnTitle').fill('独立便签已改');
    await expect.poll(async () => {
      const n = (await ux01ReadData(ctx.userDataDir)).notes.find((x) => x.id === 'ux01-pinned');
      return n && n.title;
    }).toBe('独立便签已改');

    // 恢复真实 data:save，并重放主窗那张旧快照（应为被延迟/交错落盘的保存）
    await ctx.electronApp.evaluate(({ ipcMain }) => {
      ipcMain.removeHandler('data:save');
      ipcMain.handle('data:save', globalThis.__ux01RealSave);
    });
    const heldSnapshot = await ctx.electronApp.evaluate(() => globalThis.__ux01HeldSnapshot);
    await ctx.win.evaluate((snapshot) => window.api.saveData(snapshot), heldSnapshot);

    const saved = await ux01ReadData(ctx.userDataDir);
    expect(saved.notes.find((n) => n.id === 'ux01-other').title).toBe('其他便签已改');
    expect(saved.notes.find((n) => n.id === 'ux01-pinned').title).toBe('独立便签已改');

    // 重启后两者都在：其他便签回到画布；仍钉桌的独立便签以最新标题重新开窗
    await ctx.electronApp.evaluate(() => process.exit(0)).catch(() => {});
    second = await openApp({ userDataDir: ctx.userDataDir, expectRecovery: true });
    if (await second.win.locator('#cmOk').count()) await stableClick(second.win.locator('#cmOk'));
    await expect(second.win.locator('#board .note[data-id="ux01-other"] .note-title')).toHaveValue('其他便签已改');
    await expect.poll(async () => {
      const wins = await second.electronApp.windows();
      const nw = wins.find((w) => w.url().includes('note.html'));
      return nw ? nw.locator('#dnTitle').inputValue() : null;
    }).toBe('独立便签已改');
  } finally {
    if (second) await closeApp(second);
    else {
      await ctx.electronApp.evaluate(({ ipcMain }) => {
        if (globalThis.__ux01RealSave) {
          ipcMain.removeHandler('data:save');
          ipcMain.handle('data:save', globalThis.__ux01RealSave);
        }
      }).catch(() => {});
      await closeApp(ctx);
    }
  }
});

test('UX-01 独立便签保存抛错时可见警告保留脏内容，恢复后重试落盘并清除警告', async () => {
  const ctx = await openApp();
  try {
    await stableClick(ctx.win.locator('#btnAdd'));
    await ctx.win.locator('#board .note .note-title').first().fill('重试前标题');
    const noteWin = await ux01PinFirstCard(ctx);
    await expect(noteWin.locator('#dnTitle')).toHaveValue('重试前标题');
    await expect(ctx.win.locator('#board .note')).toHaveCount(0);

    // note:update 抛错（拒绝/异常分支），保留真实处理器用于稍后恢复
    await ctx.electronApp.evaluate(({ ipcMain }) => {
      globalThis.__ux01RealNoteUpdate = ipcMain._invokeHandlers.get('note:update');
      globalThis.__ux01FlushResults = [];
      ipcMain.on('note:flush-result', (_event, _id, saved) => globalThis.__ux01FlushResults.push(saved));
      ipcMain.removeHandler('note:update');
      ipcMain.handle('note:update', () => { throw new Error('模拟后端拒绝'); });
    });
    await noteWin.locator('#dnTitle').fill('重试后标题');
    const flushResults = () => ctx.electronApp.evaluate(() => globalThis.__ux01FlushResults);
    await noteWin.locator('#dnUnpin').click();
    // 自动保存也能点亮警告，先确认第一次关窗确实收到失败回执。
    await expect.poll(flushResults).toEqual([false]);
    await expect(noteWin.locator('#dnUnpin use')).toHaveAttribute('href', '#ui-warning');
    await expect(noteWin.locator('#dnUnpin')).toHaveAttribute('title', '保存失败，请检查磁盘/权限');
    await expect(noteWin.locator('#dnTitle')).toHaveValue('重试后标题');
    expect(await ctx.electronApp.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length)).toBe(2);
    expect((await ux01ReadData(ctx.userDataDir)).notes[0].title).toBe('重试前标题');

    // 后端恢复：重挂真实处理器，再点取消钉住重试
    await ctx.electronApp.evaluate(({ ipcMain }) => {
      ipcMain.removeHandler('note:update');
      ipcMain.handle('note:update', globalThis.__ux01RealNoteUpdate);
    });
    await noteWin.locator('#dnUnpin').click();
    await expect.poll(flushResults).toEqual([false, true]);
    await expect.poll(async () => (await ux01ReadData(ctx.userDataDir)).notes[0].title).toBe('重试后标题');
    await expect.poll(async () => ctx.electronApp.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows().length)).toBe(1);
    await expect(ctx.win.locator('#board .note .note-title').first()).toHaveValue('重试后标题');
  } finally { await closeApp(ctx); }
});

test('UX-01 确认导入同 ID 钉桌便签后以导入内容落盘，旧独立窗被作废不再覆盖', async () => {
  const now = Date.now();
  // desktopPin:true → 启动即打开独立窗，持有「导入前」内容；导入备份会用同 ID、同 desktopPin
  // 但标题/正文不同来替换它（不把 desktopPin 改成 false 来回避问题）。
  const mk = (title, content) => ({
    id: 'ux01-import', title, content, type: 'note', items: [], images: [], files: [], tables: [],
    color: '#93f1ce', textColor: null, groupId: null, pinned: false, desktopPin: true, reminder: null,
    x: 40, y: 40, positionAll: { x: 40, y: 40 }, w: 220, h: 160, z: 1, createdAt: now, updatedAt: now
  });
  const seed = {
    version: 2, settings: { viewMode: 'board', lastSeenVersion: EXPECTED_VERSION }, groups: [], trash: [],
    notes: [mk('导入前标题', '导入前正文')]
  };
  const ctx = await openApp({ seed });
  try {
    // 旧的独立窗（同 ID、旧内容）
    let oldWin = null;
    await expect.poll(async () => {
      const wins = await ctx.electronApp.windows();
      oldWin = wins.find((w) => w.url().includes('note.html')) || null;
      return !!oldWin;
    }).toBe(true);
    await oldWin.waitForLoadState('domcontentloaded');
    await expect(oldWin.locator('#dnTitle')).toHaveValue('导入前标题');
    await ctx.electronApp.evaluate(({ BrowserWindow }) => {
      globalThis.__ux01OldSender = BrowserWindow.getAllWindows().find((w) => w.webContents.getURL().includes('note.html')).webContents;
    });
    await ctx.win.evaluate(() => {
      const originalToast = toast;
      globalThis.__ux01Toasts = [];
      toast = (message) => { __ux01Toasts.push(message); originalToast(message); };
      window.api.captureDraft({ settings: state.settings, groups: state.groups, notes: state.notes, trash: state.trash });
    });

    // 仅替换 data:import 处理器（不弹真实文件对话框），模拟用户选中同 ID 的备份文件
    const imported = {
      version: 2, settings: { viewMode: 'board', lastSeenVersion: EXPECTED_VERSION }, groups: [], trash: [],
      notes: [mk('导入后标题', '导入后正文')]
    };
    await ctx.electronApp.evaluate(({ ipcMain }, data) => {
      globalThis.__ux01RealImport = ipcMain._invokeHandlers.get('data:import');
      ipcMain.removeHandler('data:import');
      ipcMain.handle('data:import', () => ({ ok: true, data }));
      const realSave = ipcMain._invokeHandlers.get('data:save');
      ipcMain.removeHandler('data:save');
      ipcMain.handle('data:save', async (event, snapshot, opts) => {
        if (opts && opts.replace) {
          globalThis.__ux01ReplaceStarted = true;
          await new Promise((resolve) => { globalThis.__ux01ReleaseImport = resolve; });
        }
        return realSave(event, snapshot, opts);
      });
    }, imported);

    // 走真实 btnImport + 确认框：用户确认导入
    await stableClick(ctx.win.locator('#btnSettings'));
    await stableClick(ctx.win.locator('.sp-nav-item[data-tab="backup"]'));
    await stableClick(ctx.win.locator('#btnImport'));
    await expect(ctx.win.locator('#cmOk')).toBeVisible();
    await stableClick(ctx.win.locator('#cmOk'));

    await expect.poll(() => ctx.electronApp.evaluate(() => !!globalThis.__ux01ReplaceStarted)).toBe(true);
    expect(await ctx.win.evaluate(() => __ux01Toasts.includes(t('toast_imported')))).toBe(false);
    expect((await ux01ReadData(ctx.userDataDir)).notes[0].title).toBe('导入前标题');
    // 保存交错不应取消已发出的显式替换请求。
    await ctx.win.evaluate(() => saveNow());
    await ctx.electronApp.evaluate(() => globalThis.__ux01ReleaseImport());
    await expect.poll(() => ctx.win.evaluate(() => __ux01Toasts.includes(t('toast_imported')))).toBe(true);

    // 用户确认后导入内容必须落盘（合并未被 replace 区分时这里会停在被顶掉的「导入前标题」）
    await expect.poll(async () => {
      const n = (await ux01ReadData(ctx.userDataDir)).notes.find((x) => x.id === 'ux01-import');
      return n && { title: n.title, content: n.content, desktopPin: n.desktopPin };
    }).toEqual({ title: '导入后标题', content: '导入后正文', desktopPin: true });

    // 旧独立窗被作废关闭；仍钉桌的便签按导入内容重开，且只剩一扇
    await expect.poll(async () => {
      const wins = await ctx.electronApp.windows();
      return wins.filter((w) => w.url().includes('note.html')).length;
    }).toBe(1);
    const wins = await ctx.electronApp.windows();
    const reopened = wins.find((w) => w.url().includes('note.html'));
    await expect(reopened.locator('#dnTitle')).toHaveValue('导入后标题');
    await expect(reopened.locator('#dnText')).toContainText('导入后正文');

    // 旧窗已关闭，不能再写回；等待超过防抖/交错窗口后磁盘仍是导入内容
    await ctx.win.waitForTimeout(700);
    const still = (await ux01ReadData(ctx.userDataDir)).notes.find((x) => x.id === 'ux01-import');
    expect(still.title).toBe('导入后标题');
    expect(still.content).toBe('导入后正文');
    // 同 ID 新窗口已创建后，真实旧 sender 的迟到正式保存和恢复草稿仍应被拒绝。
    const rejected = await ctx.electronApp.evaluate(async ({ ipcMain }, staleNote) => {
      const event = { sender: globalThis.__ux01OldSender };
      ipcMain.listeners('note:draft')[0](event, staleNote);
      const update = await ipcMain._invokeHandlers.get('note:update')(event, staleNote);
      return { draft: event.returnValue, update };
    }, { ...still, title: '旧窗口迟到标题' });
    expect(rejected).toEqual({ draft: false, update: false });
    expect((await ux01ReadData(ctx.userDataDir)).notes[0].title).toBe('导入后标题');
    const recovery = await fs.readFile(path.join(ctx.userDataDir, 'notes-recovery.json'), 'utf8').catch((err) => {
      if (err.code === 'ENOENT') return '{}';
      throw err;
    });
    expect(recovery).not.toContain('旧窗口迟到标题');
    await reopened.locator('#dnTitle').fill('新窗口继续编辑');
    await expect.poll(async () => (await ux01ReadData(ctx.userDataDir)).notes[0].title).toBe('新窗口继续编辑');
  } finally {
    await ctx.electronApp.evaluate(({ ipcMain }) => {
      if (globalThis.__ux01RealImport) {
        ipcMain.removeHandler('data:import');
        ipcMain.handle('data:import', globalThis.__ux01RealImport);
        delete globalThis.__ux01RealImport;
      }
    }).catch(() => {});
    await closeApp(ctx);
  }
});

test('UX-01 坏档导入失败保持只读，重试成功落盘后才解除保护', async () => {
  const bad = '{broken-import-fixture';
  const ctx = await openApp({ seedRaw: bad });
  try {
    await expect(ctx.win.locator('body')).toHaveClass(/data-readonly/);
    const imported = { version: 2, settings: { lastSeenVersion: EXPECTED_VERSION }, groups: [], trash: [],
      notes: [{ id: 'import-recovery', title: '备份恢复标题', content: '备份恢复正文', type: 'note', items: [] }] };
    await ctx.electronApp.evaluate(({ ipcMain }, data) => {
      globalThis.__ux01RecoverySave = ipcMain._invokeHandlers.get('data:save');
      ipcMain.removeHandler('data:import');
      ipcMain.handle('data:import', () => ({ ok: true, data }));
      ipcMain.removeHandler('data:save');
      ipcMain.handle('data:save', () => { throw new Error('模拟恢复写入失败'); });
    }, imported);
    await expect(ctx.win.locator('#btnDataRecovery')).toHaveAccessibleName('导入备份…');
    await ctx.win.locator('#btnDataRecovery').focus();
    await ctx.win.keyboard.press('Enter');
    await expect(ctx.win.locator('#settingsPanel')).toBeVisible();
    await expect(ctx.win.locator('#btnImport')).toBeVisible();
    await stableClick(ctx.win.locator('#btnImport'));
    await stableClick(ctx.win.locator('#cmOk'));
    await expect(ctx.win.locator('#toast')).toContainText('保存失败');
    await expect(ctx.win.locator('body')).toHaveClass(/data-readonly/);
    expect(await fs.readFile(path.join(ctx.userDataDir, 'notes-data.json'), 'utf8')).toBe(bad);
    expect(await ctx.win.evaluate(() => state.notes.length)).toBe(0);
    await ctx.electronApp.evaluate(({ ipcMain }) => {
      ipcMain.removeHandler('data:save');
      ipcMain.handle('data:save', globalThis.__ux01RecoverySave);
    });
    await stableClick(ctx.win.locator('#btnImport'));
    await stableClick(ctx.win.locator('#cmOk'));
    await expect(ctx.win.locator('#toast')).toContainText('导入成功');
    await expect(ctx.win.locator('body')).not.toHaveClass(/data-readonly/);
    expect((await ux01ReadData(ctx.userDataDir)).notes[0].title).toBe('备份恢复标题');
    expect(await ctx.win.evaluate(() => state.notes[0].title)).toBe('备份恢复标题');
  } finally {
    await ctx.electronApp.evaluate(({ ipcMain }) => {
      if (globalThis.__ux01RecoverySave) {
        ipcMain.removeHandler('data:save');
        ipcMain.handle('data:save', globalThis.__ux01RecoverySave);
      }
    }).catch(() => {});
    await closeApp(ctx);
  }
});

// 取消/失败导入不得关闭独立窗或丢弃待保存编辑：只有确认后成功落盘才允许作废旧窗口。
test('UX-01 取消导入时保留独立窗与磁盘存档不变', async () => {
  const now = Date.now();
  const mk = (title, content) => ({
    id: 'ux01-cancel', title, content, type: 'note', items: [], images: [], files: [], tables: [],
    color: '#93f1ce', textColor: null, groupId: null, pinned: false, desktopPin: true, reminder: null,
    x: 40, y: 40, positionAll: { x: 40, y: 40 }, w: 220, h: 160, z: 1, createdAt: now, updatedAt: now
  });
  const seed = {
    version: 2, settings: { viewMode: 'board', lastSeenVersion: EXPECTED_VERSION }, groups: [], trash: [],
    notes: [mk('取消前标题', '取消前正文')]
  };
  const ctx = await openApp({ seed });
  try {
    await expect.poll(async () => {
      const wins = await ctx.electronApp.windows();
      return wins.filter((w) => w.url().includes('note.html')).length;
    }).toBe(1);
    const imported = {
      version: 2, settings: { viewMode: 'board', lastSeenVersion: EXPECTED_VERSION }, groups: [], trash: [],
      notes: [mk('取消后标题', '取消后正文')]
    };
    await ctx.electronApp.evaluate(({ ipcMain }, data) => {
      globalThis.__ux01CancelRealImport = ipcMain._invokeHandlers.get('data:import');
      ipcMain.removeHandler('data:import');
      ipcMain.handle('data:import', () => ({ ok: true, data }));
    }, imported);

    await stableClick(ctx.win.locator('#btnSettings'));
    await stableClick(ctx.win.locator('.sp-nav-item[data-tab="backup"]'));
    await stableClick(ctx.win.locator('#btnImport'));
    await expect(ctx.win.locator('#cmCancel')).toBeVisible();
    await stableClick(ctx.win.locator('#cmCancel'));

    await ctx.win.waitForTimeout(700);
    const onDisk = (await ux01ReadData(ctx.userDataDir)).notes.find((x) => x.id === 'ux01-cancel');
    expect(onDisk.title).toBe('取消前标题');
    const wins = await ctx.electronApp.windows();
    const noteWins = wins.filter((w) => w.url().includes('note.html'));
    expect(noteWins.length).toBe(1);
    await expect(noteWins[0].locator('#dnTitle')).toHaveValue('取消前标题');
  } finally {
    await ctx.electronApp.evaluate(({ ipcMain }) => {
      if (globalThis.__ux01CancelRealImport) {
        ipcMain.removeHandler('data:import');
        ipcMain.handle('data:import', globalThis.__ux01CancelRealImport);
        delete globalThis.__ux01CancelRealImport;
      }
    }).catch(() => {});
    await closeApp(ctx);
  }
});

test('UX-01 导入落盘失败时保留独立窗/存档，且不覆盖合法恢复草稿', async () => {
  const now = Date.now();
  const mk = (title, content) => ({
    id: 'ux01-fail', title, content, type: 'note', items: [], images: [], files: [], tables: [],
    color: '#93f1ce', textColor: null, groupId: null, pinned: false, desktopPin: true, reminder: null,
    x: 40, y: 40, positionAll: { x: 40, y: 40 }, w: 220, h: 160, z: 1, createdAt: now, updatedAt: now
  });
  const seed = {
    version: 2, settings: { viewMode: 'board', lastSeenVersion: EXPECTED_VERSION }, groups: [], trash: [],
    notes: [mk('失败前标题', '失败前正文')]
  };
  const ctx = await openApp({ seed });
  const readRecovery = async () => {
    try { return JSON.parse(await fs.readFile(path.join(ctx.userDataDir, 'notes-recovery.json'), 'utf8')); }
    catch (err) { if (err.code === 'ENOENT') return null; throw err; }
  };
  try {
    await ctx.win.evaluate(() => {
      const originalToast = toast;
      globalThis.__ux01Toasts = [];
      toast = (message) => { __ux01Toasts.push(message); originalToast(message); };
    });
    await expect.poll(async () => {
      const wins = await ctx.electronApp.windows();
      return wins.filter((w) => w.url().includes('note.html')).length;
    }).toBe(1);
    // 启动完成后再写入「合法恢复草稿」（不触发启动恢复弹窗），用于验证失败导入不会把它顶掉。
    await ctx.win.evaluate(() => {
      const snapshot = JSON.parse(JSON.stringify({ settings: state.settings, groups: state.groups, notes: state.notes, trash: state.trash }));
      snapshot.notes[0].title = '合法草稿标题';
      snapshot.notes[0].content = '合法草稿正文';
      globalThis.__ux01LegitToken = window.api.captureDraft(snapshot);
    });
    const legit = await readRecovery();
    expect(legit.main.data.notes[0].title).toBe('合法草稿标题');
    // 备份与当前便签同 ID、不同标题/正文，且故意省略 positionAll（导入时需被就地补全）。
    const imported = {
      version: 2, settings: { viewMode: 'board', lastSeenVersion: EXPECTED_VERSION }, groups: [], trash: [],
      notes: [mk('失败后标题', '失败后正文')]
    };
    delete imported.notes[0].positionAll;
    await ctx.electronApp.evaluate(({ ipcMain }, data) => {
      globalThis.__ux01FailRealImport = ipcMain._invokeHandlers.get('data:import');
      globalThis.__ux01FailRealSave = ipcMain._invokeHandlers.get('data:save');
      ipcMain.removeHandler('data:import');
      ipcMain.handle('data:import', () => ({ ok: true, data }));
    }, imported);

    await stableClick(ctx.win.locator('#btnSettings'));
    await stableClick(ctx.win.locator('.sp-nav-item[data-tab="backup"]'));
    // 让确认后的 replace 保存失败（写盘被拒），验证不会作废独立窗、不清合法草稿、不留下未提交替换草稿
    await ctx.electronApp.evaluate(({ ipcMain }) => {
      ipcMain.removeHandler('data:save');
      ipcMain.handle('data:save', () => { throw new Error('模拟写入失败'); });
    });
    await stableClick(ctx.win.locator('#btnImport'));
    await expect(ctx.win.locator('#cmOk')).toBeVisible();
    await stableClick(ctx.win.locator('#cmOk'));

    await ctx.win.waitForTimeout(700);
    // 原始内存/磁盘/独立窗均不变
    const onDisk = (await ux01ReadData(ctx.userDataDir)).notes.find((x) => x.id === 'ux01-fail');
    expect(onDisk.title).toBe('失败前标题');
    const wins = await ctx.electronApp.windows();
    const noteWins = wins.filter((w) => w.url().includes('note.html'));
    expect(noteWins.length).toBe(1);
    await expect(noteWins[0].locator('#dnTitle')).toHaveValue('失败前标题');
    expect(await ctx.win.evaluate(() => state.notes[0].title)).toBe('失败前标题');
    expect(await ctx.win.evaluate(() => __ux01Toasts.includes(t('toast_imported')))).toBe(false);
    await expect(ctx.win.locator('#toast')).toContainText('保存失败');
    // 合法恢复草稿原样保留，且不含任何导入内容（initAllLayout 不得在 replace 提交前 captureDraft）
    const afterFail = await readRecovery();
    expect(afterFail.main.data.notes[0].title).toBe('合法草稿标题');
    expect(afterFail.main.data.notes[0].content).toBe('合法草稿正文');
    expect(Object.keys(afterFail.notes).length).toBe(0);
    expect(JSON.stringify(afterFail)).not.toContain('失败后标题');
    expect(JSON.stringify(afterFail)).not.toContain('失败后正文');

    // 恢复真实 data:save 后重试导入：旧备份（缺 positionAll）应成功补位落盘，恢复草稿不再回放导入前内容
    await ctx.electronApp.evaluate(({ ipcMain }) => {
      ipcMain.removeHandler('data:save');
      ipcMain.handle('data:save', globalThis.__ux01FailRealSave);
    });
    await stableClick(ctx.win.locator('#btnImport'));
    await expect(ctx.win.locator('#cmOk')).toBeVisible();
    await stableClick(ctx.win.locator('#cmOk'));
    await expect.poll(() => ctx.win.evaluate(() => __ux01Toasts.includes(t('toast_imported')))).toBe(true);
    await expect.poll(async () => {
      const n = (await ux01ReadData(ctx.userDataDir)).notes.find((x) => x.id === 'ux01-fail');
      return n && { title: n.title, content: n.content, hasPositionAll: !!n.positionAll && typeof n.positionAll.x === 'number' && typeof n.positionAll.y === 'number' };
    }).toEqual({ title: '失败后标题', content: '失败后正文', hasPositionAll: true });
    await expect.poll(() => ctx.win.evaluate(async () => (await window.api.loadData()).recovery)).toBe(null);
  } finally {
    await ctx.electronApp.evaluate(({ ipcMain }) => {
      if (globalThis.__ux01FailRealImport) {
        ipcMain.removeHandler('data:import');
        ipcMain.handle('data:import', globalThis.__ux01FailRealImport);
        delete globalThis.__ux01FailRealImport;
      }
      if (globalThis.__ux01FailRealSave) {
        ipcMain.removeHandler('data:save');
        ipcMain.handle('data:save', globalThis.__ux01FailRealSave);
        delete globalThis.__ux01FailRealSave;
      }
    }).catch(() => {});
    await closeApp(ctx);
  }
});
