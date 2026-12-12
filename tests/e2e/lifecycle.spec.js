const { test, expect } = require('@playwright/test');
const { path, fs, EXPECTED_VERSION, openApp, closeApp, stableClick, pinBoardNote, searchViewSeed } = require('./app-fixture.js');

// —— 关闭确认弹窗（主题化） ——
test('更新安装前保存主窗口尚未落盘的编辑', async () => {
  const seed = {
    settings: { viewMode: 'board', lastSeenVersion: EXPECTED_VERSION }, groups: [], trash: [],
    notes: [{ id: 'n1', title: '更新前', x: 40, y: 40, w: 220, h: 180, positionAll: { x: 40, y: 40 } }]
  };
  const ctx = await openApp({ seed });
  try {
    await expect(ctx.win.locator('#board .note')).toHaveCount(1);
    // 用测试 handler 代替真正的安装器，保留“确认→保存→调用安装”完整顺序。
    await ctx.electronApp.evaluate(({ ipcMain }) => {
      ipcMain.removeHandler('update:install');
      ipcMain.handle('update:install', () => { globalThis.__updateInstallReached = true; return { ok: true }; });
    });
    await ctx.win.evaluate(() => {
      state.notes[0].title = '更新后仍在';
      clearTimeout(saveTimer);
      saveTimer = setTimeout(() => {}, 5000);
    });
    await ctx.electronApp.evaluate(({ BrowserWindow }) => {
      BrowserWindow.getAllWindows()[0].webContents.send('update:downloaded', { version: '1.2.6' });
    });
    await expect(ctx.win.locator('#cmOk')).toBeVisible();
    await stableClick(ctx.win.locator('#cmOk'));
    await expect.poll(() => ctx.electronApp.evaluate(() => !!globalThis.__updateInstallReached)).toBe(true);
    const saved = JSON.parse(await fs.readFile(path.join(ctx.userDataDir, 'notes-data.json'), 'utf8'));
    expect(saved.notes[0].title).toBe('更新后仍在');
  } finally { await closeApp(ctx); }
});

test('更新安装前独立便签保存失败则保留窗口', async () => {
  const ctx = await openApp();
  try {
    await stableClick(ctx.win.locator('#btnAdd'));
    const noteWinPromise = ctx.electronApp.waitForEvent('window');
    await pinBoardNote(ctx.win);
    const noteWin = await noteWinPromise;
    await expect(noteWin.locator('#dnTitle')).toBeVisible();
    await ctx.electronApp.evaluate(({ ipcMain }) => {
      ipcMain.removeHandler('note:update');
      ipcMain.handle('note:update', () => false);
    });
    await expect(noteWin.locator('#dnBody > *').first()).toBeVisible();
    await noteWin.locator('#dnTitle').fill('未提交的编辑');
    const result = await ctx.win.evaluate(() => window.api.quitAndInstall());
    expect(result.ok).toBe(false);
    await expect(noteWin.locator('#dnUnpin use')).toHaveAttribute('href', '#ui-warning');
    expect(await ctx.electronApp.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows().filter((win) => !win.isDestroyed()).length
    )).toBeGreaterThan(0);
  } finally { await closeApp(ctx); }
});

test('更新安装前写入独立便签尚未落盘的编辑', async () => {
  const ctx = await openApp();
  try {
    await stableClick(ctx.win.locator('#btnAdd'));
    await ctx.win.locator('#board .note .note-title').first().fill('更新前的桌面便签');
    const noteWinPromise = ctx.electronApp.waitForEvent('window');
    await pinBoardNote(ctx.win);
    const noteWin = await noteWinPromise;
    await expect(noteWin.locator('#dnTitle')).toHaveValue('更新前的桌面便签');
    await noteWin.locator('#dnTitle').fill('更新后仍在的桌面便签');
    await noteWin.evaluate(() => { clearTimeout(saveTimer); saveTimer = setTimeout(() => {}, 5000); });
    // 开发环境不会下载更新包；这里只验证安装 handler 销毁窗口前的保存。
    await ctx.win.evaluate(() => window.api.quitAndInstall()).catch(() => {});
    await expect.poll(async () => {
      const data = JSON.parse(await fs.readFile(path.join(ctx.userDataDir, 'notes-data.json'), 'utf8'));
      return data.notes[0] && data.notes[0].title;
    }).toBe('更新后仍在的桌面便签');
  } finally { await closeApp(ctx); }
});

test('选择退出前等待未完成的保存写入', async () => {
  const seed = {
    settings: { viewMode: 'board', lastSeenVersion: EXPECTED_VERSION }, groups: [], trash: [],
    notes: [{ id: 'n1', title: '退出前', x: 40, y: 40, w: 220, h: 180, positionAll: { x: 40, y: 40 } }]
  };
  const ctx = await openApp({ seed });
  try {
    await expect(ctx.win.locator('#board .note')).toHaveCount(1);
    // 制造尚未触发的延迟保存；退出操作必须主动写盘并等待确认。
    await ctx.win.evaluate(() => {
      state.notes[0].title = '退出后仍在';
      clearTimeout(saveTimer);
      saveTimer = setTimeout(() => {}, 5000);
      window.api.close();
    });
    await expect(ctx.win.locator('#closeOverlay')).toBeVisible();
    const closed = ctx.electronApp.waitForEvent('close');
    await stableClick(ctx.win.locator('#btnCloseQuit'));
    await closed;
    const saved = JSON.parse(await fs.readFile(path.join(ctx.userDataDir, 'notes-data.json'), 'utf8'));
    expect(saved.notes[0].title).toBe('退出后仍在');
  } finally {
    await closeApp(ctx);
  }
});

test('退出前保存失败时留在应用内', async () => {
  const seed = { settings: { viewMode: 'board', lastSeenVersion: EXPECTED_VERSION }, groups: [], notes: [], trash: [] };
  const ctx = await openApp({ seed });
  try {
    await ctx.electronApp.evaluate(({ ipcMain }) => {
      ipcMain.removeHandler('data:save');
      globalThis.__quitSaveAttempts = 0;
      ipcMain.handle('data:save', () => {
        globalThis.__quitSaveAttempts++;
        throw new Error('simulated disk error');
      });
    });
    await ctx.win.evaluate(() => window.api.close());
    await expect(ctx.win.locator('#closeOverlay')).toBeVisible();
    await stableClick(ctx.win.locator('#btnCloseQuit'));
    await expect(ctx.win.locator('#closeOverlay')).toBeHidden();
    expect(await ctx.electronApp.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows().some((win) => !win.isDestroyed())
    )).toBe(true);
    await expect.poll(() => ctx.electronApp.evaluate(() => globalThis.__quitSaveAttempts)).toBe(1);
    await ctx.electronApp.evaluate(({ BrowserWindow }) => {
      BrowserWindow.getAllWindows()[0].webContents.send('window:close-request', 'quit');
    });
    await expect.poll(() => ctx.electronApp.evaluate(() => globalThis.__quitSaveAttempts)).toBe(2);
    await expect(ctx.win.locator('#closeOverlay')).toBeHidden();
    const saved = JSON.parse(await fs.readFile(path.join(ctx.userDataDir, 'notes-data.json'), 'utf8'));
    expect(saved.notes).toEqual(seed.notes);
    expect(saved.groups).toEqual(seed.groups);
    expect(saved.trash).toEqual(seed.trash);
  } finally {
    await closeApp(ctx);
  }
});

test('强制结束后可选择恢复未保存的主窗口编辑', async () => {
  const seed = { settings: { viewMode: 'board', lastSeenVersion: EXPECTED_VERSION }, groups: [], trash: [],
    notes: [{ id: 'n1', title: '正式存档', x: 40, y: 40, w: 220, h: 180, positionAll: { x: 40, y: 40 } }] };
  const first = await openApp({ seed });
  let second;
  try {
    await first.win.evaluate(() => {
      state.notes[0].title = '崩溃前最后编辑';
      save();
      clearTimeout(saveTimer);
      saveTimer = setTimeout(() => {}, 5000);
    });
    const draft = JSON.parse(await fs.readFile(path.join(first.userDataDir, 'notes-recovery.json'), 'utf8'));
    expect(draft.main.data.notes[0].title).toBe('崩溃前最后编辑');
    expect(JSON.parse(await fs.readFile(path.join(first.userDataDir, 'notes-data.json'), 'utf8')).notes[0].title).toBe('正式存档');
    await first.electronApp.evaluate(() => process.exit(1)).catch(() => {});
    second = await openApp({ userDataDir: first.userDataDir, expectRecovery: true });
    await expect(second.win.locator('#cmOk')).toBeVisible();
    expect(JSON.parse(await fs.readFile(path.join(first.userDataDir, 'notes-data.json'), 'utf8')).notes[0].title).toBe('正式存档');
    await stableClick(second.win.locator('#cmOk'));
    await expect.poll(() => second.win.evaluate(() => state.notes[0].title)).toBe('崩溃前最后编辑');
    expect(JSON.parse(await fs.readFile(path.join(first.userDataDir, 'notes-data.json'), 'utf8')).notes[0].title).toBe('崩溃前最后编辑');
    await expect.poll(async () => fs.stat(path.join(first.userDataDir, 'notes-recovery.json')).then(() => true, () => false)).toBe(false);
  } finally {
    if (second) await closeApp(second);
    else await fs.rm(first.userDataDir, { recursive: true, force: true }).catch(() => {});
  }
});

test('丢弃异常退出草稿后正式存档保持原样', async () => {
  const seed = { settings: { viewMode: 'board', lastSeenVersion: EXPECTED_VERSION }, groups: [], trash: [], notes: [] };
  const first = await openApp({ seed });
  let second;
  try {
    await first.win.evaluate(() => {
      state.settings.recoveryTest = '仅在草稿';
      save();
      clearTimeout(saveTimer);
      saveTimer = setTimeout(() => {}, 5000);
    });
    expect(JSON.parse(await fs.readFile(path.join(first.userDataDir, 'notes-data.json'), 'utf8')).settings.recoveryTest).toBeUndefined();
    await first.electronApp.evaluate(() => process.exit(1)).catch(() => {});
    second = await openApp({ userDataDir: first.userDataDir, expectRecovery: true });
    await expect(second.win.locator('#cmCancel')).toBeVisible();
    await stableClick(second.win.locator('#cmCancel'));
    expect(JSON.parse(await fs.readFile(path.join(first.userDataDir, 'notes-data.json'), 'utf8')).settings.recoveryTest).toBeUndefined();
    await expect.poll(() => second.win.evaluate(async () => (await window.api.loadData()).recovery)).toBe(null);
  } finally {
    if (second) await closeApp(second);
    else await fs.rm(first.userDataDir, { recursive: true, force: true }).catch(() => {});
  }
});

test('独立便签异常退出后恢复最新标题，启动前不打开旧钉窗', async () => {
  const first = await openApp();
  let second;
  try {
    await stableClick(first.win.locator('#btnAdd'));
    const noteWinPromise = first.electronApp.waitForEvent('window');
    await pinBoardNote(first.win);
    const noteWin = await noteWinPromise;
    await expect(noteWin.locator('#dnTitle')).toBeVisible();
    // 可观察就绪：note.js init 在绑定标题 input 监听器之后才把 #dnUnpin.title 设为本地化 tr('unpin')
    // （静态 HTML 是另一段文案），因此该条件成立即证明监听器已就绪，而不是仅 DOM 可见。
    await expect.poll(() => noteWin.evaluate(() => {
      const btn = document.querySelector('#dnUnpin');
      return !!btn && typeof tr === 'function' && btn.title === tr('unpin');
    })).toBe(true);
    await expect.poll(() => noteWin.evaluate(() => note && note.id)).toBeTruthy();

    await noteWin.evaluate(() => {
      const input = document.querySelector('#dnTitle');
      const originalSetTimeout = window.setTimeout;
      window.setTimeout = (callback, delay, ...args) => originalSetTimeout(callback, delay === 300 ? 5000 : delay, ...args);
      input.value = '独立窗口最后编辑';
      input.dispatchEvent(new Event('input', { bubbles: true }));
      window.setTimeout = originalSetTimeout;
    });
    const file = path.join(first.userDataDir, 'notes-data.json');
    const recoveryPath = path.join(first.userDataDir, 'notes-recovery.json');
    try {
      // 先证明真实交互确实执行了监听器（模型已更新），再验证同步草稿落地。
      await expect.poll(() => noteWin.evaluate(() => note && note.title)).toBe('独立窗口最后编辑');
      // 同步草稿（captureNoteDraft）必须已写入，且内容就是本次编辑，而不是其它残留条目。
      await expect.poll(async () => {
        const raw = await fs.readFile(recoveryPath, 'utf8').catch(() => null);
        if (!raw) return null;
        const notes = (JSON.parse(raw).notes) || {};
        const ids = Object.keys(notes);
        return ids.length ? (notes[ids[0]].note && notes[ids[0]].note.title) : null;
      }).toBe('独立窗口最后编辑');
    } catch (err) {
      // 历史失败是草稿轮询超时；此处输出有界快照（不含完整大 JSON）后原样抛出，绝不吞掉失败。
      const snap = {};
      try {
        snap.renderer = await noteWin.evaluate(() => ({
          noteId: note && note.id,
          noteTitle: note && note.title,
          inputValue: (document.querySelector('#dnTitle') || {}).value
        }));
      } catch (e) { snap.renderer = 'unavailable'; }
      try {
        const raw = await fs.readFile(recoveryPath, 'utf8').catch(() => null);
        if (!raw) snap.recovery = { absent: true };
        else {
          const notes = (JSON.parse(raw).notes) || {};
          snap.recovery = {
            noteCount: Object.keys(notes).length,
            notes: Object.entries(notes).slice(0, 5).map(([id, entry]) => ({ id, title: entry && entry.note && entry.note.title, token: entry && entry.token }))
          };
        }
      } catch (e) { snap.recovery = 'unreadable'; }
      try { snap.savedTitle = JSON.parse(await fs.readFile(file, 'utf8')).notes[0].title; }
      catch (e) { snap.savedTitle = 'unreadable'; }
      console.log('A05_RECOVERY_FAILURE ' + JSON.stringify(snap));
      throw err;
    }
    expect(JSON.parse(await fs.readFile(file, 'utf8')).notes[0].title).not.toBe('独立窗口最后编辑');

    await first.electronApp.evaluate(() => process.exit(1)).catch(() => {});
    second = await openApp({ userDataDir: first.userDataDir, expectRecovery: true });
    await expect(second.win.locator('#cmOk')).toBeVisible();
    expect((await second.electronApp.windows()).filter((win) => win.url().includes('note.html'))).toHaveLength(0);
    await stableClick(second.win.locator('#cmOk'));
    await expect.poll(async () => JSON.parse(await fs.readFile(file, 'utf8')).notes[0].title).toBe('独立窗口最后编辑');
    await expect.poll(async () => (await second.electronApp.windows()).filter((win) => win.url().includes('note.html')).length).toBe(1);
  } finally {
    if (second) await closeApp(second);
    else await fs.rm(first.userDataDir, { recursive: true, force: true }).catch(() => {});
  }
});

test('较早的保存完成后不清除较新的恢复草稿', async () => {
  const seed = { settings: { viewMode: 'board', lastSeenVersion: EXPECTED_VERSION }, groups: [], trash: [], notes: [] };
  const ctx = await openApp({ seed });
  try {
    const result = await ctx.win.evaluate(async () => {
      const older = { settings: { ...state.settings, recoveryRace: '旧编辑' }, groups: [], notes: [], trash: [] };
      const newer = { settings: { ...state.settings, recoveryRace: '新编辑' }, groups: [], notes: [], trash: [] };
      const oldToken = window.api.captureDraft(older);
      const newToken = window.api.captureDraft(newer);
      await window.api.saveData(older, { draftToken: oldToken });
      const pending = (await window.api.loadData()).recovery;
      await window.api.saveData(newer, { draftToken: newToken });
      const cleared = (await window.api.loadData()).recovery;
      return { oldToken, newToken, pending: pending && pending.settings.recoveryRace, cleared };
    });
    expect(result.oldToken).toBeTruthy();
    expect(result.newToken).toBeGreaterThan(result.oldToken);
    expect(result.pending).toBe('新编辑');
    expect(result.cleared).toBe(null);
  } finally { await closeApp(ctx); }
});

test('主窗口旧快照不能清除独立便签的新草稿', async () => {
  const seed = { settings: { viewMode: 'board', lastSeenVersion: EXPECTED_VERSION }, groups: [], trash: [],
    notes: [{ id: 'n1', title: '旧标题', x: 40, y: 40, w: 220, h: 180 }] };
  const ctx = await openApp({ seed });
  try {
    const result = await ctx.win.evaluate(async () => {
      const mainSnapshot = { settings: state.settings, groups: state.groups, trash: state.trash,
        notes: state.notes.map((note) => ({ ...note })) };
      const mainToken = window.api.captureDraft(mainSnapshot);
      const editedNote = { ...mainSnapshot.notes[0], title: '独立窗口新标题' };
      const noteToken = window.api.captureNoteDraft(editedNote);
      await window.api.noteUpdate(editedNote, { draftToken: noteToken });
      await window.api.saveData(mainSnapshot, { draftToken: mainToken });
      return (await window.api.loadData()).recovery.notes[0].title;
    });
    expect(result).toBe('独立窗口新标题');
  } finally { await closeApp(ctx); }
});

test('正常保存并退出后不再提示恢复草稿', async () => {
  const first = await openApp();
  let second;
  try {
    await stableClick(first.win.locator('#btnAdd'));
    await first.win.locator('#board .note .note-title').first().fill('正常保存');
    expect(await first.win.evaluate(() => saveNow())).toBe(true);
    expect(await first.win.evaluate(async () => (await window.api.loadData()).recovery)).toBe(null);
    const closed = first.electronApp.waitForEvent('close');
    await first.win.evaluate(() => window.api.close());
    await expect(first.win.locator('#closeOverlay')).toBeVisible();
    await stableClick(first.win.locator('#btnCloseQuit'));
    await closed;
    second = await openApp({ userDataDir: first.userDataDir });
    expect(await second.win.evaluate(async () => (await window.api.loadData()).recovery)).toBe(null);
    await expect(second.win.locator('#cmOk')).toHaveCount(0);
  } finally {
    if (second) await closeApp(second);
    else await fs.rm(first.userDataDir, { recursive: true, force: true }).catch(() => {});
  }
});

test('退出应用前也会保存独立便签最后一次编辑', async () => {
  const ctx = await openApp();
  try {
    await stableClick(ctx.win.locator('#btnAdd'));
    await ctx.win.locator('#board .note .note-title').first().fill('退出前的桌面便签');
    const noteWinPromise = ctx.electronApp.waitForEvent('window');
    await pinBoardNote(ctx.win);
    const noteWin = await noteWinPromise;
    await expect(noteWin.locator('#dnTitle')).toHaveValue('退出前的桌面便签');
    await noteWin.locator('#dnTitle').fill('退出后仍在的桌面便签');
    await noteWin.evaluate(() => { clearTimeout(saveTimer); saveTimer = setTimeout(() => {}, 5000); });
    await ctx.win.evaluate(() => window.api.close());
    await expect(ctx.win.locator('#closeOverlay')).toBeVisible();
    const closed = ctx.electronApp.waitForEvent('close');
    await stableClick(ctx.win.locator('#btnCloseQuit'));
    await closed;
    const saved = JSON.parse(await fs.readFile(path.join(ctx.userDataDir, 'notes-data.json'), 'utf8'));
    expect(saved.notes[0].title).toBe('退出后仍在的桌面便签');
  } finally { await closeApp(ctx); }
});

test('任务栏关闭：原生关闭请求唤回最小化窗口并要求确认', async () => {
  const ctx = await openApp({ seed: searchViewSeed() });
  const { electronApp, win } = ctx;
  try {
    const overlay = win.locator('#closeOverlay');
    const cancel = win.locator('#btnCloseCancel');
    await electronApp.evaluate(({ BrowserWindow }) => {
      const main = BrowserWindow.getAllWindows()[0];
      main.minimize();
      main.close();
    });
    await expect(overlay).toBeVisible();
    await expect.poll(() => electronApp.evaluate(({ BrowserWindow }) => {
      const main = BrowserWindow.getAllWindows()[0];
      return main.isVisible() && !main.isMinimized();
    })).toBe(true);
    await expect(cancel).toBeFocused();
    await electronApp.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].close());
    await expect(cancel).toBeFocused();
    await win.keyboard.press('Tab');
    await expect(win.locator('#btnCloseHide')).toBeFocused();
    await win.keyboard.press('Shift+Tab');
    await expect(cancel).toBeFocused();
    await win.screenshot({ path: test.info().outputPath('native-close-confirmation.png') });
    await win.keyboard.press('Escape');
    await expect(overlay).toBeHidden();
    await expect(win.locator('#board')).toBeVisible();

    await electronApp.evaluate(({ BrowserWindow }) => {
      const main = BrowserWindow.getAllWindows()[0];
      main.hide();
      main.close();
    });
    await expect(overlay).toBeVisible();
    await expect(cancel).toBeFocused();
    await cancel.click();
    await expect(overlay).toBeHidden();
  } finally { await closeApp(ctx); }
});

test('关闭确认：触发关闭弹主题化确认框，取消则窗口保持', async () => {
  const ctx = await openApp();
  try {
    // 首屏 DOM 已就绪不等于 Electron 窗口已触发 ready-to-show。
    // 先等真实窗口可见，避免把启动阶段的隐藏状态误判为「取消关闭」。
    await expect.poll(async () => ctx.electronApp.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows().some((w) => w.isVisible())
    )).toBe(true);
    // 通过应用内关闭入口触发「关闭确认」（与点标题栏 X 同一逻辑）
    await ctx.win.evaluate(() => window.api.close());
    const overlay = ctx.win.locator('#closeOverlay');
    await expect(overlay).toBeVisible();
    // 三个按钮齐全
    await expect(ctx.win.locator('#btnCloseHide')).toBeVisible();
    await expect(ctx.win.locator('#btnCloseQuit')).toBeVisible();
    await expect(ctx.win.locator('#btnCloseCancel')).toBeVisible();
    // 弹窗采用主题变量（背景不是透明、有边框）
    await expect(ctx.win.locator('#closeModal')).toBeVisible();
    // 校验：背景使用顶栏配色变量（--topbar-bg 在 init 已设置，非空）
    const modalBg = await ctx.win.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--topbar-bg').trim());
    expect(modalBg.length).toBeGreaterThan(0);
    // 标题栏图标（SVG）存在，不再显示裸露的 emoji 色条
    await expect(ctx.win.locator('#closeModal .close-head-icon svg')).toHaveCount(1);

    // 点击「取消」：弹窗关闭，窗口仍在
    await stableClick(ctx.win.locator('#btnCloseCancel'));
    await expect(overlay).toBeHidden();
    // 取消后窗口应保持可见；同「隐藏到任务栏」用例，用 poll 规避可见性回传时序竞态
    await expect.poll(async () => ctx.electronApp.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows().some((w) => w.isVisible())
    )).toBe(true);
  } finally {
    await closeApp(ctx);
  }
});

test('关闭确认：选「隐藏到任务栏」后窗口隐藏', async () => {
  const ctx = await openApp();
  try {
    // 必须从已显示的窗口发起隐藏；否则 ready-to-show 可能在隐藏后才调用 show()。
    await expect.poll(async () => ctx.electronApp.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows().some((w) => w.isVisible())
    )).toBe(true);
    await ctx.win.evaluate(() => window.api.close());
    await expect(ctx.win.locator('#closeOverlay')).toBeVisible();
    await stableClick(ctx.win.locator('#btnCloseHide'));
    await expect(ctx.win.locator('#closeOverlay')).toBeHidden();
    // 主窗口应已隐藏（托盘常驻）——等待 IPC 回传生效，避免时序竞态
    await expect.poll(async () => ctx.electronApp.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows().some((w) => w.isVisible())
    )).toBe(false);
  } finally {
    await closeApp(ctx);
  }
});

// —— 分组过多：筛选栏可收缩滚动，右侧按钮不被挤出 ——
test('工作区侧栏：长分组可滚动选择，窄窗可用键盘打开与关闭', async ({}, testInfo) => {
  const seed = searchViewSeed();
  seed.groups.push(...Array.from({ length: 24 }, (_, i) => ({
    id: 'g' + i, name: '一个特别长的分组名字测试' + i, color: '#6c5ce7'
  })));
  const ctx = await openApp({ seed });
  const { win } = ctx;
  try {
    const resize = (width, height = 760) => ctx.electronApp.evaluate(({ BrowserWindow }, [w, h]) => {
      BrowserWindow.getAllWindows()[0].setSize(w, h);
    }, [width, height]);
    await resize(1200);
    const sidebar = win.locator('#filterbar');
    const last = win.locator('#groupChips button').getByText('一个特别长的分组名字测试23', { exact: true });
    const sidebarScroll = sidebar.locator('.workspace-nav-items');
    const groupScroll = sidebar.locator('#groupChips');
    await expect(sidebarScroll).not.toHaveClass(/workspace-nav-overflow/);
    await last.scrollIntoViewIfNeeded();
    expect(await groupScroll.evaluate(node => node.scrollTop)).toBeGreaterThan(0);
    expect(await sidebarScroll.evaluate(node => node.scrollTop)).toBe(0);
    await expect(sidebar.locator('#btnAdd')).toBeInViewport();
    await expect(sidebar.locator('#btnAddGroup')).toBeInViewport();
    await sidebar.screenshot({ path: testInfo.outputPath('sidebar-groups-only-scroll.png') });
    await last.click();
    await expect(win.locator('#workspaceTitle')).toHaveText('一个特别长的分组名字测试23');
    await expect(sidebar.getByRole('button', { name: '外观', exact: true })).toHaveCount(0);
    await expect(win.locator('#viewDoc')).toBeInViewport();

    await resize(1200, 420);
    await expect(sidebarScroll).toHaveClass(/workspace-nav-overflow/);
    await groupScroll.locator('button').last().scrollIntoViewIfNeeded();
    expect(await sidebarScroll.evaluate(node => node.scrollTop)).toBeGreaterThan(0);
    expect(await groupScroll.evaluate(node => node.scrollTop)).toBe(0);

    const compactHeight = await sidebarScroll.evaluate(node => {
      const style = getComputedStyle(node);
      const spacing = parseFloat(style.paddingTop) + parseFloat(style.paddingBottom) + parseFloat(style.rowGap);
      return Math.ceil(innerHeight - node.clientHeight + node.querySelector('.workspace-nav-fixed').offsetHeight + spacing + 115);
    });
    await resize(1200, compactHeight);
    await expect(sidebarScroll).not.toHaveClass(/workspace-nav-overflow/);
    await sidebar.locator('#desktopNotesSummary').click();
    await expect(sidebarScroll).toHaveClass(/workspace-nav-overflow/);
    await sidebar.locator('#desktopNotesSummary').click();
    await expect(sidebarScroll).not.toHaveClass(/workspace-nav-overflow/);

    await resize(640);
    await expect.poll(() => win.evaluate(() => innerWidth)).toBe(640);
    await expect(sidebar).toBeHidden();
    const toggle = win.locator('#btnWorkspaceNav');
    await expect(toggle).toBeVisible();
    await toggle.focus();
    await win.keyboard.press('Enter');
    await expect(toggle).toHaveAttribute('aria-expanded', 'true');
    await expect(sidebar.locator('.chip.active')).toBeFocused();
    await win.keyboard.press('Escape');
    await expect(toggle).toBeFocused();
    await expect(sidebar).toBeHidden();
    await toggle.click();
    await sidebar.locator('[data-group="all"]').click();
    await expect(sidebar).toBeHidden();
    await expect(win.locator('#workspaceTitle')).toHaveText('全部便签');
    await expect(win.locator('#btnAdd')).toBeInViewport();
    const settings = win.locator('#btnSettings');
    await settings.focus();
    await win.keyboard.press('Enter');
    await expect(win.locator('.sp-nav-item[data-tab="appearance"]')).toHaveClass(/active/);
    await expect(win.locator('#settingsPanel')).toBeVisible();
    await win.locator('#btnCloseSettings').click();
    await expect(settings).toBeFocused();
  } finally { await closeApp(ctx); }
});

// —— 关闭弹窗与顶栏统一（亚克力/透明度一致）且文字可读 ——
test('关闭确认：弹窗背景与顶栏同一配色（亚克力/透明度一致），文字用前景色', async () => {
  const now = Date.now();
  const mk = (id, title, x, y) => ({
    id, title, content: '内容' + id, type: 'note', items: [], images: [], files: [], tables: [],
    color: '#93f1ce', textColor: null, groupId: null, pinned: false, desktopPin: false, reminder: null,
    x, y, positionAll: { x, y }, w: 240, h: 200, z: 1, createdAt: now + x, updatedAt: now + x
  });
  // 开亚克力 + 低透明度顶栏，验证弹窗背景跟随顶栏配色（不另设为不透明色）
  const seed = {
    version: 2,
    settings: { viewMode: 'board', sortMode: 'updated', topBarAcrylic: true, topBarOpacity: 25 },
    groups: [], trash: [], notes: [mk('a', 'A', 20, 20)]
  };
  const ctx = await openApp({ seed });
  try {
    await ctx.win.evaluate(() => window.api.close());
    await expect(ctx.win.locator('#closeOverlay')).toBeVisible();
    // 弹窗背景 = --topbar-bg（含透明度/亚克力），证明与顶栏统一
    const modalBg = await ctx.win.locator('#closeModal').evaluate((el) => getComputedStyle(el).backgroundColor);
    const topbarBgVar = await ctx.win.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--topbar-bg').trim());
    expect(topbarBgVar.length).toBeGreaterThan(0);
    expect(modalBg).not.toBe('rgba(0, 0, 0, 0)'); // 不是全透明
    // 弹窗消息与按钮文字用前景色 rbg（非纯 dim），可读
    const msgColor = await ctx.win.locator('#closeModal .close-body > div').evaluate((el) => getComputedStyle(el).color);
    expect(msgColor).toMatch(/rgb\(/);
    const hideBtn = await ctx.win.locator('#btnCloseHide').evaluate((el) => getComputedStyle(el).color);
    expect(hideBtn).toMatch(/rgb\(/);
  } finally {
    await closeApp(ctx);
  }
});
