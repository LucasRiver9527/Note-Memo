const { test, expect } = require('@playwright/test');
const { openApp, closeApp, v128Note, EXPECTED_VERSION } = require('./app-fixture');

function seed(settings = {}) {
  return {
    settings: { lastSeenVersion: EXPECTED_VERSION, ...settings },
    groups: [{ id: 'trip', name: '周末出游', color: '#189370' }],
    notes: [
      { ...v128Note('walk', 24, 20, 1), title: '周六出发', content: '在北门见，带上雨具。', groupId: 'trip' },
      { ...v128Note('books', 312, 20, 2), title: '本周阅读', content: '读完第三章，整理摘录。', color: '#b5eedb' }
    ], trash: []
  };
}

test('card motion is scoped to explicit changes and quick undo never duplicates a card', async () => {
  const ctx = await openApp({ seed: seed(), enableMotion: true });
  const { win } = ctx;
  try {
    await win.emulateMedia({ reducedMotion: 'no-preference' });
    const result = await win.evaluate(() => {
      const names = el => el.getAnimations().map(a => a.animationName);
      const note = createNote();
      const fresh = names(boardEls.get(note.id));
      const existing = names(boardEls.get('walk'));
      deleteNote(note.id);
      const retiring = document.querySelector('.card-retire');
      const exit = retiring && {
        empty: !retiring.childNodes.length && !retiring.dataset.id,
        pointer: getComputedStyle(retiring).pointerEvents,
        names: names(retiring)
      };
      const toastEl = document.querySelector('#toast');
      const animation = toastEl.getAnimations()[0];
      animation.pause();
      const offsets = [0, 80, 159].map(time => {
        animation.currentTime = time;
        const rect = toastEl.getBoundingClientRect();
        return Math.abs(rect.x + rect.width / 2 - innerWidth / 2);
      });
      animation.finish();
      toastEl.querySelector('button').click();
      const restored = names(boardEls.get(note.id));
      const count = document.querySelectorAll('#board .note').length;
      const ghosts = document.querySelectorAll('.card-retire').length;
      toggleGroupCollapse('trip');
      const folded = !boardEls.has('walk') && !!document.querySelector('.chip-collapsed');
      toggleGroupCollapse('trip');
      const expanded = names(boardEls.get('walk'));
      deleteNote('books');
      undo();
      const undone = names(boardEls.get('books'));
      return { fresh, existing, exit, offsets, restored, count, ghosts, folded, expanded, undone };
    });
    for (const key of ['fresh', 'restored', 'expanded', 'undone']) expect(result[key]).toContain('card-appear');
    expect(result.existing).not.toContain('card-appear');
    expect(result.exit).toEqual({ empty: true, pointer: 'none', names: ['card-retire'] });
    expect(Math.max(...result.offsets)).toBeLessThan(1);
    expect(result).toMatchObject({ count: 3, ghosts: 0, folded: true });
    await expect(win.locator('.card-appear,.card-retire')).toHaveCount(0);
    await win.locator('#searchInput').fill('周六');
    await win.locator('#searchInput').fill('');
    await expect(win.locator('#board .note')).toHaveCount(3);
    await expect(win.locator('.card-appear,.card-retire')).toHaveCount(0);
  } finally { await closeApp(ctx); }
});

test('menus, settings and batch controls respect reduced motion without losing keyboard actions', async () => {
  const ctx = await openApp({ seed: seed(), enableMotion: true });
  const { win } = ctx;
  try {
    await win.emulateMedia({ reducedMotion: 'no-preference' });
    const animation = selector => win.locator(selector).evaluate(el => getComputedStyle(el).animationName);
    await win.locator('#groupChips .chip').first().click({ button: 'right' });
    expect(await animation('.group-edit-pop')).toBe('surface-appear');
    await win.screenshot({ path: test.info().outputPath('group.png'), animations: 'disabled' });
    await win.keyboard.press('Escape');
    await expect(win.locator('#groupChips .chip').first()).toBeFocused();
    await win.locator('#btnBatchToggle').press('Enter');
    expect(await animation('#batchBar')).toBe('surface-appear');
    await win.locator('#btnBatchExit').press('Enter');
    await win.locator('#btnSettings').click();
    await win.locator('.sp-nav-item[data-tab="data"]').click();
    expect(await animation('.sp-tab[data-tab="data"]')).toBe('surface-rise');
    await win.screenshot({ path: test.info().outputPath('settings.png'), animations: 'disabled' });
    await win.emulateMedia({ reducedMotion: 'reduce' });
    await win.locator('.sp-nav-item[data-tab="backup"]').press('Enter');
    await expect(win.locator('.sp-tab[data-tab="backup"]')).toBeVisible();
    expect(await animation('.sp-tab[data-tab="backup"]')).toBe('none');
    await win.locator('#btnCloseSettings').click();
    await win.setViewportSize({ width: 760, height: 680 });
    await win.evaluate(() => {
      Object.assign(state.settings, {
        language: 'en', appearanceMode: 'dark', glass: true, topBarAcrylic: true,
        noteOpacity: 85, accent: '#fe5e9a',
        backgroundImage: 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="760" height="680"><defs><linearGradient id="bg"><stop stop-color="#16354d"/><stop offset="1" stop-color="#627f68"/></linearGradient></defs><rect width="760" height="680" fill="url(#bg)"/></svg>')
      });
      applyTheme();
      applyLanguage();
    });
    await win.locator('#btnBatchToggle').press('Enter');
    await expect(win.locator('#batchBar')).toBeVisible();
    expect(await animation('#batchBar')).toBe('none');
    await win.locator('#btnBatchSelectAll').press('Enter');
    await win.screenshot({ path: test.info().outputPath('batch.png') });
    await win.locator('#btnBatchExit').press('Enter');
    await expect(win.locator('#batchBar')).toBeHidden();
    await win.locator('#btnSettings').click();
    await win.locator('.sp-nav-item[data-tab="data"]').click();
    const settings = win.locator('.sp-tab[data-tab="data"]');
    expect(await settings.evaluate(tab => tab.scrollWidth <= tab.clientWidth + 1)).toBe(true);
    await win.screenshot({ path: test.info().outputPath('data-narrow.png') });
    await win.locator('#btnNoteHistory').click();
    await expect(win.locator('#noteHistory .history-clear')).toBeVisible();
    await win.keyboard.press('Escape');
    await expect(settings).toBeVisible();
    await win.locator('#btnCloseSettings').click();
    await win.locator('#board .note .t-more').first().press('Enter');
    expect(await animation('.color-pop.ctx-menu')).toBe('none');
    expect(await win.evaluate(() => {
      closePops();
      const n = createNote();
      deleteNote(n.id);
      return [preferredScrollBehavior(), document.querySelectorAll('.card-appear,.card-retire').length,
        getComputedStyle(document.querySelector('#toast')).animationName];
    })).toEqual(['auto', 0, 'none']);
  } finally { await closeApp(ctx); }
});
