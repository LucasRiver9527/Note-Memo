const { test, expect } = require('@playwright/test');
const { path, fs, EXPECTED_VERSION, openApp, closeApp } = require('./app-fixture.js');

function v128SelectionNote(id, x, y, extra = {}) {
  return { id, title: 'Hit ' + id, content: 'Selected layout demo ' + id, type: 'note',
    items: [], images: [], files: [], tables: [], color: '#bdebd7', textColor: null, reminder: null,
    groupId: null, pinned: false, desktopPin: false, archived: false, x, y, positionAll: { x, y },
    w: 220, h: 180, z: 1, createdAt: 1, updatedAt: 1, ...extra };
}

async function v128BatchBarFits(win) {
  await expect.poll(() => win.locator('#batchBar').evaluate((bar) => {
    const box = bar.getBoundingClientRect();
    const rects = Array.from(bar.children).filter((e) => !e.hidden && !e.classList.contains('hidden')).map((e) => e.getBoundingClientRect());
    let overlaps = 0;
    for (let i = 0; i < rects.length; i++) for (let j = i + 1; j < rects.length; j++) {
      const a = rects[i], b = rects[j];
      if (a.left < b.right - 1 && a.right > b.left + 1 && a.top < b.bottom - 1 && a.bottom > b.top + 1) overlaps++;
    }
    const iconsCentered = Array.from(bar.querySelectorAll('.batch-btn > .ui-icon')).every((icon) => {
      const button = icon.parentElement;
      if (button.classList.contains('hidden')) return true;
      const centerY = (element) => {
        const rect = element.getBoundingClientRect();
        return rect.top + rect.height / 2;
      };
      return Math.abs(centerY(icon) - centerY(button)) <= 0.5 &&
        Math.abs(centerY(icon) - centerY(button.querySelector('span'))) <= 0.5;
    });
    const feedback = document.querySelector('#toast');
    const toastClear = feedback.classList.contains('hidden') || feedback.getBoundingClientRect().bottom <= box.top - 6;
    const controls = document.querySelector('#canvasToolbar');
    const c = controls.getBoundingClientRect();
    const canvasClear = controls.classList.contains('hidden') || c.width === 0 || c.height === 0 || box.right <= c.left || box.left >= c.right || box.bottom <= c.top || box.top >= c.bottom;
    return { inside: box.left >= 0 && box.right <= innerWidth && box.top >= 0 && box.bottom <= innerHeight,
      childrenInside: rects.every((r) => r.left >= box.left && r.right <= box.right && r.top >= box.top && r.bottom <= box.bottom), overlaps, toastClear, canvasClear, iconsCentered };
  })).toEqual({ inside: true, childrenInside: true, overlaps: 0, toastClear: true, canvasClear: true, iconsCentered: true });
}

test('V128-06 selected arrange uses real batch UI, preserves fixed and hidden notes, saves and undoes once', async ({}, testInfo) => {
  const seed = { version: 2,
    settings: { viewMode: 'board', sortMode: 'custom', lastSeenVersion: EXPECTED_VERSION,
      noteOrder: ['a', 'b', 'fixed', 'hidden', 'folded', 'archived'], collapsedGroups: { fold: true } },
    groups: [{ id: 'fold', name: 'Folded', color: '#9b8bed' }], trash: [],
    notes: [v128SelectionNote('a', 400, 280), v128SelectionNote('b', 740, 280),
      v128SelectionNote('fixed', 20, 20), v128SelectionNote('hidden', 258, 20, { title: 'Unmatched', content: 'No matching word' }),
      v128SelectionNote('folded', 496, 20, { groupId: 'fold' }), v128SelectionNote('archived', 20, 20, { archived: true })] };
  const ctx = await openApp({ seed });
  const win = ctx.win;
  const errors = [];
  win.on('pageerror', (e) => errors.push(String(e.message || e)));
  const notes = () => win.evaluate(() => JSON.parse(JSON.stringify(state.notes)));
  const orderState = () => win.evaluate(() => JSON.parse(JSON.stringify({ mode: state.settings.sortMode, order: state.settings.noteOrder, groups: state.settings.groupOrders, layouts: state.settings.orderLayouts })));
  const history = () => win.evaluate(() => ({ undo: UndoHistory.stacks().undoStack.length, redo: UndoHistory.stacks().redoStack.length }));
  try {
    await ctx.electronApp.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().find((w) => w.webContents.getURL().includes('index.html')).setBounds({ width: 1300, height: 900 }));
    await win.locator('#searchInput').fill('Hit');
    await expect(win.locator('#board .note')).toHaveCount(3);
    await win.locator('#btnBatchToggle').click();
    const arrange = win.locator('#btnBatchArrange');
    await expect(arrange).toBeVisible();
    await expect(arrange).toBeDisabled();
    const before = await notes(), orders = await orderState(), h0 = await history();
    expect(await win.evaluate(() => arrangeSelectedNotes())).toBe(false);
    expect(await notes()).toEqual(before);
    expect(await history()).toEqual(h0);
    for (const id of ['a', 'b']) await win.locator('#board .note[data-id="' + id + '"] .note-content').click();
    await expect(win.locator('#batchCount')).toHaveText('已选 2 项');
    await expect(arrange).toBeEnabled();
    await expect(arrange).toHaveAccessibleName('整理选中');
    await arrange.click();
    const after = await notes();
    const expected = JSON.parse(JSON.stringify(before));
    for (const id of ['a', 'b']) {
      const n = after.find((x) => x.id === id);
      expect(n.positionAll).not.toEqual(before.find((x) => x.id === id).positionAll);
      expected.find((x) => x.id === id).positionAll = n.positionAll;
    }
    expect(after).toEqual(expected);
    expect(await orderState()).toEqual(orders);
    expect(await history()).toEqual({ undo: h0.undo + 1, redo: 0 });
    expect(await win.evaluate(() => Array.from(selectedNotes).sort())).toEqual(['a', 'b']);
    const packing = await win.evaluate(() => {
      const moving = state.notes.filter((n) => selectedNotes.has(n.id));
      const fixed = state.notes.filter((n) => ['fixed', 'hidden', 'folded'].includes(n.id)).map((n) => ({ ...n.positionAll, w: n.w, h: n.h }));
      return { overlaps: moving.some((n) => BoardLayout.overlapsAny(n.positionAll.x, n.positionAll.y, n.w, n.h, fixed)), order: readOrderFromLayout(moving, 'all') };
    });
    expect(packing).toEqual({ overlaps: false, order: ['a', 'b'] });
    await v128BatchBarFits(win);
    await win.screenshot({ path: testInfo.outputPath('selected-arrange-light-wide.png') });
    await win.locator('#btnUndo').click();
    expect(await notes()).toEqual(before);
    expect(await history()).toEqual({ undo: h0.undo, redo: 1 });
    await expect(arrange).toBeDisabled();
    await win.locator('#btnRedo').click();
    expect(await notes()).toEqual(after);
    expect(await history()).toEqual({ undo: h0.undo + 1, redo: 0 });
    expect(await win.evaluate(() => saveNow())).toBe(true);
    const disk = JSON.parse(await fs.readFile(path.join(ctx.userDataDir, 'notes-data.json'), 'utf8'));
    expect(disk.notes).toEqual(after);
    expect(errors).toEqual([]);
  } finally { await closeApp(ctx); }
});

test('V128-06 group selected arrange keeps all-view positions and fits narrow English dark batch bar', async ({}, testInfo) => {
  const seed = { version: 2,
    settings: { viewMode: 'board', language: 'en', appearanceMode: 'dark', glass: true, lastSeenVersion: EXPECTED_VERSION,
      sortMode: 'custom', noteOrder: ['a', 'b', 'fixed', 'other'], groupOrders: { g1: ['b', 'a', 'fixed'] } },
    groups: [{ id: 'g1', name: 'Group One', color: '#8da6ed' }, { id: 'g2', name: 'Group Two', color: '#edaf8d' }], trash: [],
    notes: [v128SelectionNote('a', 320, 260, { groupId: 'g1', color: '#24344d', positionAll: { x: 20, y: 20 } }),
      v128SelectionNote('b', 20, 260, { groupId: 'g1', color: '#24344d', positionAll: { x: 258, y: 20 } }),
      v128SelectionNote('fixed', 20, 20, { groupId: 'g1', color: '#24344d', positionAll: { x: 496, y: 20 } }),
      v128SelectionNote('other', 258, 20, { groupId: 'g2', color: '#24344d' })] };
  const ctx = await openApp({ seed });
  const win = ctx.win;
  const errors = [];
  win.on('pageerror', (e) => errors.push(String(e.message || e)));
  const notes = () => win.evaluate(() => JSON.parse(JSON.stringify(state.notes)));
  try {
    await ctx.electronApp.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().find((w) => w.webContents.getURL().includes('index.html')).setBounds({ width: 640, height: 820 }));
    await expect.poll(() => win.evaluate(() => innerWidth)).toBe(640);
    await win.locator('#btnWorkspaceNav').click();
    await win.locator('#groupChips .chip', { hasText: 'Group One' }).click();
    await expect(win.locator('#board .note')).toHaveCount(3);
    const entryState = await win.evaluate(() => ({ width: innerWidth, compact: matchMedia('(max-width: 1120px)').matches, mode: state.settings.viewMode, moreClass: document.querySelector('#toolbarMoreWrap').className, buttonParent: document.querySelector('#btnBatchToggle').parentElement.id }));
    await testInfo.attach('batch-entry-state', { body: JSON.stringify(entryState), contentType: 'application/json' });
    await win.locator('#btnBatchToggle').click();
    const arrange = win.locator('#btnBatchArrange');
    await expect(arrange).toHaveAccessibleName('Arrange selected');
    await expect(arrange).toBeDisabled();
    await win.locator('#btnBatchSelectAll').click();
    await win.locator('#board .note[data-id="fixed"] .note-content').click();
    await expect(win.locator('#batchCount')).toHaveText('2 selected');
    const before = await notes();
    const settingsBefore = await win.evaluate(() => JSON.stringify({ sortMode: state.settings.sortMode, noteOrder: state.settings.noteOrder, groupOrders: state.settings.groupOrders, orderLayouts: state.settings.orderLayouts }));
    const oldHistory = await win.evaluate(() => UndoHistory.stacks().undoStack.length);
    await arrange.click();
    const after = await notes();
    const expected = JSON.parse(JSON.stringify(before));
    for (const id of ['a', 'b']) {
      const n = after.find((x) => x.id === id);
      expect({ x: n.x, y: n.y }).not.toEqual({ x: before.find((x) => x.id === id).x, y: before.find((x) => x.id === id).y });
      Object.assign(expected.find((x) => x.id === id), { x: n.x, y: n.y });
    }
    expect(after).toEqual(expected);
    expect(await win.evaluate(() => JSON.stringify({ sortMode: state.settings.sortMode, noteOrder: state.settings.noteOrder, groupOrders: state.settings.groupOrders, orderLayouts: state.settings.orderLayouts }))).toBe(settingsBefore);
    expect(await win.evaluate(() => readOrderFromLayout(state.notes.filter((n) => selectedNotes.has(n.id)), filter.group))).toEqual(['b', 'a']);
    expect(await win.evaluate(() => UndoHistory.stacks().undoStack.length)).toBe(oldHistory + 1);
    await v128BatchBarFits(win);
    await win.screenshot({ path: testInfo.outputPath('selected-arrange-dark-narrow-en.png') });
    await win.locator('#btnUndo').click();
    expect(await notes()).toEqual(before);
    await win.locator('#btnRedo').click();
    expect(await notes()).toEqual(after);
    await win.locator('#btnBatchSelectAll').click();
    await win.locator('#viewMemo').click();
    await expect(arrange).toBeHidden();
    await expect(arrange).toBeDisabled();
    const memoNotes = await notes();
    expect(await win.evaluate(() => arrangeSelectedNotes())).toBe(false);
    expect(await notes()).toEqual(memoNotes);
    await win.locator('#viewBoard').click();
    await expect(arrange).toBeVisible();
    await expect(arrange).toBeEnabled();
    await win.locator('#btnBatchClear').click();
    await expect(arrange).toBeDisabled();
    await expect(win.locator('#batchCount')).toHaveText('0 selected');
    await win.locator('#btnBatchExit').click();
    await expect(win.locator('#batchBar')).toBeHidden();
    await win.evaluate(() => toast('Notice'));
    await expect.poll(() => win.locator('#toast').evaluate((el) => getComputedStyle(el).bottom)).toBe('24px');
    expect(await notes()).toEqual(after);
    expect(errors).toEqual([]);
  } finally { await closeApp(ctx); }
});
