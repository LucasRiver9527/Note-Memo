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

test('整理、连续撤销和重做沿当前可见位置移动，缩放与减少动态效果可中断', async ({}, info) => {
  const data = seed({ boardZoom:1.25 });
  Object.assign(data.notes[0], {positionAll:{x:120,y:275}, content:'上午九点，在北门见。',links:[{targetId:'books',label:'准备'}]});
  data.notes[1].content = '读完第三章，整理摘录。';
  const ctx = await openApp({seed:data, enableMotion:true});
  const {win} = ctx;
  try {
    await win.emulateMedia({reducedMotion:'no-preference'});
    const result = await win.evaluate(() => {
      const point = () => boardEls.get('walk').getBoundingClientRect().top;
      function sample(time) {
        for (const animation of document.getAnimations()) {
          if (animation.animationName !== 'card-shift') continue;
          animation.pause();
          animation.currentTime = time;
        }
        return point();
      }
      const old = point();
      arrangeNotes();
      const start = sample(0), midway = sample(65), end = sample(259);
      sample(65);
      undo();
      const reversed = sample(0), restored = sample(259);
      redo();
      sample(90);
      return {old, start, midway, end, reversed, restored};
    });
    expect(result.start).toBeCloseTo(result.old,0);
    expect(result.midway).toBeLessThan(result.old-1);
    expect(result.midway).toBeGreaterThan(result.end+1);
    expect(result.reversed).toBeCloseTo(result.midway,0);
    expect(result.restored).toBeCloseTo(result.old,0);
    await expect(win.locator('#canvasLinks .note-link-line')).toHaveCount(1);
    await win.screenshot({path:info.outputPath('arrange.png'),scale:'css'});
    await win.evaluate(()=>zoomStep(-1));
    await expect(win.locator('.card-shift,#board.shifting')).toHaveCount(0);
    await expect(win.locator('#canvasLinks text')).toHaveText('准备');
    const label = await win.locator('#canvasLinks text').boundingBox();
    for (const card of await win.locator('#board .note').all()) {
      const box = await card.boundingBox();
      expect(box.x + box.width <= label.x || label.x + label.width <= box.x).toBe(true);
    }
    await win.screenshot({path:info.outputPath('settled.png'),scale:'css'});
    const grab = await win.evaluate(()=>{
      undo();
      for (const a of document.getAnimations()) {
        if (a.animationName === 'card-shift') {a.pause(); a.currentTime=95;}
      }
      const box = boardEls.get('walk').querySelector('.note-grip').getBoundingClientRect();
      return {x:box.x+box.width/2,y:box.y+box.height/2};
    });
    await win.mouse.move(grab.x,grab.y);
    await win.mouse.down();
    await win.mouse.move(grab.x+36,grab.y+30,{steps:3});
    const card=win.locator('#board .note[data-id=walk]');
    await expect(card).toHaveClass(/dragging/);
    await expect.poll(async()=>{
      const box=await card.locator('.note-grip').boundingBox();
      return Math.abs(box.y+box.height/2-grab.y-30);
    }).toBeLessThan(2);
    await win.keyboard.press('Escape');
    await win.mouse.up();
    await expect(card).not.toHaveClass(/dragging/);
    await win.evaluate(()=>redo());
    await expect(win.locator('.card-shift')).toHaveCount(0);
    await win.evaluate(()=>undo());
    await expect(win.locator('.card-shift')).toHaveCount(0);
    await win.emulateMedia({reducedMotion:'reduce'});
    expect(await win.evaluate(()=>{
      redo();
      return document.querySelectorAll('.card-shift,#board.shifting').length;
    })).toBe(0);
  } finally { await closeApp(ctx); }
});

test('详情过渡从来源便签展开，输入立即接管，返回没有重复编辑器', async ({}, info) => {
  const data = seed();
  data.notes[1].content = '把第三章的批注整理成索引。';
  const ctx = await openApp({seed:data, enableMotion:true});
  const {win} = ctx;
  try {
    await win.emulateMedia({reducedMotion:'no-preference'});
    const open = () => win.evaluate(()=>openNoteDetail('books',boardEls.get('books').querySelector('.t-more')));
    const bounds = await win.evaluate(()=>{
      const source=boardEls.get('books');
      const rect=source.getBoundingClientRect();
      openNoteDetail('books',source.querySelector('.t-more'));
      const sheet=document.querySelector('.motion-sheet');
      const animation=sheet.getAnimations()[0];
      animation.pause();
      animation.currentTime=0;
      const box=sheet.getBoundingClientRect();
      for(const a of document.getAnimations()) {
        if (['sheet-travel','reveal-paper'].includes(a.animationName)) { a.pause(); a.currentTime=110; }
      }
      return {error:Math.max(...['left','top','width','height'].map(k=>Math.abs(box[k]-rect[k]))),
        empty:!sheet.childNodes.length,pointer:getComputedStyle(sheet).pointerEvents};
    });
    expect(bounds.error).toBeLessThan(1);
    expect(bounds).toMatchObject({empty:true,pointer:'none'});
    await win.screenshot({path:info.outputPath('detail.png'),scale:'css'});
    expect(await win.locator('.doc-editor').evaluate(el=>Number(getComputedStyle(el).opacity))).toBeGreaterThan(.5);
    await win.locator('#docTitle').focus();
    await win.keyboard.press('End');
    await win.keyboard.insertText('笔记');
    await expect(win.locator('.motion-sheet')).toHaveCount(0);
    const back = await win.evaluate(()=>{
      returnFromNoteDetail();
      return !!document.querySelector('.motion-sheet.returning');
    });
    expect(back).toBe(true);
    await expect(win.locator('[data-id=books] .note-title')).toHaveValue('本周阅读笔记');
    await expect(win.locator('.motion-sheet,.doc-editor')).toHaveCount(0);
    await win.emulateMedia({reducedMotion:'reduce'});
    await open();
    await expect(win.locator('#btnDocBack')).toBeFocused();
    await expect(win.locator('.motion-sheet')).toHaveCount(0);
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
