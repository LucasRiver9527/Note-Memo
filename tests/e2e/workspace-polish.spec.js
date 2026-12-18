const { test, expect } = require('@playwright/test');
const { EXPECTED_VERSION, openApp, closeApp } = require('./app-fixture.js');

function sample() {
  const notes = ['骑行', '出发前', '停车点'].map((title, i) => {
    const x = 20 + i * 255, y = 30;
    return { id: 'n' + i, title, type: 'note', content: '', items: [], x, y, positionAll: { x, y },
      color: '#ffecaa', w: 210, h: 160, createdAt: i + 1, updatedAt: i + 1 };
  });
  return { settings: { lastSeenVersion: EXPECTED_VERSION, viewMode: 'board' }, notes, groups: [], trash: [] };
}

test('1.3.5 画布同排跨卡关联绕行，标签可见，悬停只突出相邻关系', async () => {
  const seed = sample();
  seed.notes[0].links = [{ targetId: 'n1', label: '准备' }, { targetId: 'n2', label: '路线' }];
  const ctx = await openApp({ seed });
  try {
    const page = ctx.win;
    const route = page.locator('#canvasLinks g[data-to="n2"]');
    await expect(route.locator('text')).toHaveText('路线');
    const clear = await route.evaluate(g => {
      const path = g.querySelector('path');
      const m = path.getScreenCTM();
      const b = document.querySelector('#board [data-id="n1"]').getBoundingClientRect();
      const label = g.querySelector('rect').getBoundingClientRect();
      for (let i = 0; i <= 60; i++) {
        const p = path.getPointAtLength(i / 60 * path.getTotalLength()).matrixTransform(m);
        if (p.x >= b.left && p.x <= b.right && p.y >= b.top && p.y <= b.bottom) return false;
      }
      return label.top >= b.bottom || label.bottom <= b.top;
    });
    expect(clear).toBe(true);
    await page.locator('#board .note[data-id="n2"]').hover();
    await expect(route).toHaveClass(/related/);
    await expect(page.locator('#canvasLinks g[data-to="n1"]')).not.toHaveClass(/related/);

    // Wallpaper protection must keep the user's glass material, text and opacity.
    const styles = await page.evaluate(() => {
      Object.assign(state.settings, { glass: true, noteOpacity: 81,
        backgroundImage: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAAC0lEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==' });
      return [false, true, false].map(enabled => {
        state.settings.backgroundReadability = enabled;
        applyTheme();
        const css = getComputedStyle(document.querySelector('#board .note'));
        return [css.backgroundColor, css.backdropFilter, css.opacity, css.color];
      });
    });
    expect(styles[1][0]).not.toBe(styles[0][0]);
    expect(styles[1][1]).toContain('blur');
    expect(styles[1][2]).toBe('0.81');
    expect(styles[1].slice(1)).toEqual(styles[0].slice(1));
    expect(styles[2]).toEqual(styles[0]);
  } finally { await closeApp(ctx); }
});

test('1.3.5 搜索定位钉窗、归档查看并返回，排除回收站', async () => {
  const seed = sample();
  Object.assign(seed.notes[0], { title: '月报 · 桌面', desktopPin: true });
  Object.assign(seed.notes[1], { title: '月报 · 旧稿', archived: true });
  seed.trash = [{ note: { ...seed.notes[2], id: 'gone', title: '月报 · 删除' }, deletedAt: Date.now() }];
  const ctx = await openApp({ seed });
  const { win } = ctx;
  try {
    await win.locator('#searchInput').fill('月报');
    const results = win.locator('#otherMatches .match-row');
    await expect(results).toHaveCount(2);
    await expect(win.locator('#emptyHint')).toBeHidden();
    await win.locator('#btnDesktopVisibility').click();
    await expect(win.locator('#desktopHiddenState')).toBeVisible();
    await results.filter({ hasText: '定位到桌面' }).click();
    await expect.poll(() => ctx.electronApp.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()
      .some(w => w.webContents.getURL().includes('note.html') && w.isVisible()))).toBe(true);
    await expect(win.locator('#desktopNotesCount')).toHaveText('1');
    await results.filter({ hasText: '查看归档便签' }).click();
    await expect(win.locator('#btnDocBack')).toBeVisible();
    await win.locator('#btnDocBack').click();
    await expect(win.locator('#searchInput')).toHaveValue('月报');
    await expect(results.filter({ hasText: '旧稿' })).toBeFocused();
    expect(await win.evaluate(() => state.notes.find(n => n.id === 'n1').archived)).toBe(true);
    await win.locator('#searchClear').click();
    await expect(win.locator('#otherMatches')).toBeHidden();
  } finally { await closeApp(ctx); }
});

test('窄窗搜索位于视图上方，批量未选不可删除，设置英文导航完整', async () => {
  const seed = sample();
  seed.settings.language = 'en';
  const ctx = await openApp({ seed });
  const { win } = ctx;
  try {
    await ctx.electronApp.evaluate(({BrowserWindow}) => BrowserWindow.getAllWindows()[0].setSize(640,420));
    await expect.poll(() => win.evaluate(() => innerWidth)).toBe(640);
    const search = await win.locator('#searchInput').boundingBox();
    const views = await win.locator('.view-toggle').boundingBox();
    expect(search.y + search.height).toBeLessThan(views.y);
    expect(views.y + views.height).toBeLessThanOrEqual(108);
    await win.locator('#btnBatchToggle').click();
    for (const id of ['Move','Delete','Clear','Arrange']) await expect(win.locator('#btnBatch'+id)).toBeDisabled();
    await win.locator('#btnBatchSelectAll').click();
    await expect(win.locator('#btnBatchDelete')).toBeEnabled();
    const bar = await win.locator('#batchBar').boundingBox();
    const canvas = await win.locator('#canvas').boundingBox();
    expect(canvas.y + canvas.height).toBeLessThanOrEqual(bar.y);
    expect(bar.height).toBeLessThan(65);
    await win.locator('#btnBatchExit').click();
    await win.locator('#btnSettings').click();
    await expect(win.locator('.sp-nav')).toBeVisible();
    expect(await win.locator('.sp-nav').evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
  } finally { await closeApp(ctx); }
});

test('1.3.5 待办折叠保留草稿，搜索找回完成项，编辑可取消，保留自定义底色', async () => {
  const seed = sample();
  Object.assign(seed.settings, { viewMode: 'todo', todoItemsColor: '#d4eef1', todoItemsOpacity: 80 });
  Object.assign(seed.notes[0], { type: 'todo', items: [
    { id:'a', text:'确认天气', done:true }, { id:'b', text:'带头盔', done:false }
  ] });
  const ctx = await openApp({ seed });
  const { win } = ctx;
  try {
    await expect(win.locator('.todo-section.items')).toHaveCount(2);
    for (const section of await win.locator('.todo-section.items').all()) {
      await expect(section).toHaveCSS('background-color','rgba(212, 238, 241, 0.8)');
    }
    await win.locator('#todoQuickInput').fill('新任务');
    await win.locator('#toggleCompleted').click();
    await expect(win.locator('#todoQuickInput')).toHaveValue('新任务');
    await expect(win.locator('.todo-line.done')).toHaveCount(0);
    await win.locator('#searchInput').fill('天气');
    await expect(win.locator('.todo-line.done')).toHaveCount(1);
    await win.locator('#searchClear').click();
    const row = win.locator('.todo-line[data-item="b"]');
    await row.hover();
    await row.locator('.tl-edit').click();
    await win.locator('#pmInput').fill('取消这次修改');
    await win.locator('#pmInput').press('Escape');
    await expect(row.locator('.tl-text')).toHaveText('带头盔');
    await row.locator('.tl-edit').click();
    await win.locator('#pmInput').fill('带头盔和水壶');
    await win.locator('#pmOk').click();
    await expect(row.locator('.tl-text')).toHaveText('带头盔和水壶');
  } finally { await closeApp(ctx); }
});
