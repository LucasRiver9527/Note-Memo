const { test, expect } = require('@playwright/test');
const { openApp, closeApp, quitKeepData, v128Note, UX01_PNG_1PX } = require('./app-fixture');

function scene() {
  const group = { id: 'photo', name: '周末摄影', color: '#008568' };
  const note = (id, x, y, z) => ({ ...v128Note(id, x, y, z), groupId: group.id });
  return {
    settings: { viewMode: 'board', language: 'zh', accent:'#008354' }, trash: [],
    groups: [group, { id: 'book', name: '读书笔记', color: '#8c71bd' }],
    notes: [
      { ...note('lake', 30, 28, 1), title: '湖边日落', color: '#c3fae6',
        content: '周六 **17:20** 在北门集合。\n沿着栈道走，等第一盏灯亮起来。',
        links: [{ targetId: 'bag', label: '准备' }],
        ink: [{ tool: 'pen', color: '#008354', width: 2, points: [[14, 63], [54, 66], [82, 62]] }] },
      { ...note('bag', 364, 28, 2), type: 'todo', title: '出发前', color: '#fff3c6', content: '',
        items: [{ id:'a', text:'查天气', done:true }, { id:'b', text:'充电池', done:false }] },
      { ...note('focus', 364, 256, 3), title: '选片', color: '#ffe3e7', w: 262, h: 238,
        gadget: { kind:'timer', minutes:25, remaining:1500000, text:'选出三张喜欢的照片' } },
      { ...note('route', 30, 256, 4), title: '拍摄路线', color: '#ddecff',
        content: '北门 → 松林 → 老码头\n[[img:map]]', images: [{ id:'map', src:UX01_PNG_1PX, w:16 }] }
    ]
  };
}

async function resize(ctx, width, height) {
  await ctx.electronApp.evaluate(({ BrowserWindow }, size) =>
    BrowserWindow.getAllWindows()[0].setSize(...size), [width, height]);
  await expect.poll(() => ctx.win.evaluate(() => innerWidth)).toBe(width);
}

test('切换四视图保持点击位置，搜索与侧栏开关不偏移', async ({}, info) => {
  const ctx = await openApp({seed:scene()});
  const {win} = ctx;
  try {
    const centres = () => win.locator('.view-btn').evaluateAll(items => items.map(el => {
      const r = el.getBoundingClientRect();
      return [r.x + r.width / 2, r.y + r.height / 2];
    }));
    const toggle = win.locator('#btnSidebarToggle');
    for (const compact of [false, true]) {
      for (const w of compact ? [822, 1080, 1122, 1280, 1460, 1680] : [640, 822, 1080, 1200, 1460]) {
        await resize(ctx, w, 800);
        if (!(compact && w >= 1080)) {
          const r = await win.locator('.search-box').boundingBox();
          expect(Math.abs(r.x + r.width / 2 - w / 2), 'search ' + w).toBeLessThan(1);
        }
        const positions = await centres();
        if (compact && w >= 1080) {
          expect(await win.locator('#workspaceTitle').evaluate(el=>el.scrollWidth-el.clientWidth)).toBeLessThanOrEqual(1);
          expect((await win.locator('.tb-center').boundingBox()).width).toBe(68);
          expect(Math.abs((positions[0][0]+positions[3][0])/2-w/2), 'centred '+w).toBeLessThan(1);
          const last = await win.locator('.view-toggle').boundingBox();
          expect((await win.locator('#btnBatchToggle').boundingBox()).x).toBeGreaterThan(last.x + last.width);
          if (w === 1122) {
            await win.evaluate(()=>Promise.all(document.querySelector('.view-toggle').getAnimations({subtree:true}).map(a=>a.finished)));
            await win.screenshot({path:info.outputPath('single-1122.png'),scale:'css'});
          }
        }
        for (const index of [1,2,3,0]) {
          await win.mouse.click(...positions[index]);
          await expect(win.locator('.view-btn').nth(index)).toHaveAttribute('aria-pressed','true');
          expect(await centres(), 'window ' + w + ' tab ' + index).toEqual(positions);
          if (w === 1460 && index === 1) await win.screenshot({path:info.outputPath('memos-' + compact + '.png'),scale:'css'});
        }
      }
      const anchor = await toggle.boundingBox();
      await toggle.click();
      expect(await toggle.boundingBox()).toEqual(anchor);
    }
  } finally { await closeApp(ctx); }
});

test('侧栏临时面板与计时卡备注，旧尺寸和手写内容跨重启保留', async ({}, info) => {
  let ctx = await openApp({seed:scene()});
  try {
    const {win} = ctx;
    await resize(ctx, 1460, 860);
    await win.locator('#btnAdd').click();
    const newCard = win.locator('#board .note:not(.canvas-gadget)').last();
    const ordinary = await newCard.boundingBox();
    await newCard.locator('.note-title').fill('周六傍晚的拍摄计划');
    await newCard.locator('.note-content').fill('18:10 出发，老码头见。');
    await win.locator('#btnSidebarToggle').click();
    await expect(win.locator('.filter-scope .chip:visible')).toHaveCount(1);
    for (const [trigger,panel] of [['Desktop','desktopNotes'],['Groups','railGroups'],['Gadgets','canvasGadgetEntries']]) {
      await win.locator('#btnRail'+trigger).click();
      await expect(win.locator('#'+panel+':popover-open')).toBeVisible();
      await expect(win.locator('#filterbar')).toHaveCSS('width','60px');
      const r = await win.locator('#'+panel).boundingBox();
      expect(r.x).toBeGreaterThanOrEqual(60);
      expect(r.y+r.height).toBeLessThanOrEqual(860);
      await win.screenshot({path:info.outputPath('panel-'+trigger+'.png'),scale:'css'});
      if (trigger !== 'Gadgets') {
        await win.keyboard.press('Escape');
        await expect(win.locator('#'+panel)).toBeHidden();
      }
    }
    await win.locator('[data-gadget=timer]').click();
    await expect(win.locator('#canvasGadgetEntries')).toBeHidden();
    const timer = win.locator('.gadget-timer:not([data-id="focus"])');
    const button = timer.locator('.gadget-note-toggle');
    const text = timer.locator('.gadget-focus-text');
    const size = await timer.boundingBox();
    expect([size.width, size.height]).toEqual([ordinary.width, ordinary.height]);
    expect([size.width, size.height]).toEqual([240, 200]);
    await expect(text).toBeHidden();
    await win.locator('#canvas').click({position:{x:8,y:8}});
    await win.mouse.move(10,10);
    await expect(win.locator('.note-tools:popover-open')).toHaveCount(0);
    await win.screenshot({path:info.outputPath('empty-timer.png'),scale:'css'});
    const first = await newCard.boundingBox();
    await win.screenshot({path:info.outputPath('default-pair.png'),scale:'css',
      clip:{x:first.x-15,y:first.y-14,width:size.x-first.x+size.width+30,height:size.height+34}});
    await button.click();
    await expect(text).toBeFocused();
    await text.press('Escape');
    await expect(text).toBeHidden();
    await button.click();
    await text.fill('日落前看完路线\n检查设备');
    await timer.locator('.gadget-start').click();
    await expect(timer).toHaveAttribute('data-running','');
    await expect(text).toBeVisible();
    expect(await timer.boundingBox()).toEqual(size);
    expect(await timer.locator('.gadget-body').evaluate(el => el.scrollHeight - el.clientHeight)).toBeLessThanOrEqual(1);
    await button.click();
    await expect(text).toBeHidden();
    await button.click();
    await expect(text).toHaveValue('日落前看完路线\n检查设备');
    await win.mouse.move(8,8);
    expect(await timer.locator('.gadget-title').evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
    await win.screenshot({path:info.outputPath('filled-timer.png'),scale:'css'});
    await text.fill('');
    await win.locator('#canvas').click({position:{x:8,y:8}});
    await expect(text).toBeHidden();
    await button.click();
    await text.fill('日落前看完路线\n检查设备');
    await win.evaluate(() => saveNow());
    await quitKeepData(ctx.electronApp);
    ctx = await openApp({userDataDir:ctx.userDataDir});
    await expect(ctx.win.locator('.gadget-timer:not([data-id="focus"]) .gadget-focus-text')).toHaveValue('日落前看完路线\n检查设备');
    const old = ctx.win.locator('[data-id="focus"].gadget-timer');
    await expect(old).toHaveCSS('width','262px');
    await expect(old).toHaveCSS('height','238px');
  } finally { await closeApp(ctx); }
});

test('工作区常用路径与首屏面积', async ({}, info) => {
  const ctx = await openApp({ seed: scene() });
  const { win } = ctx;
  try {
    for (const width of [640, 1080, 1440]) {
      await resize(ctx, width, 760);
      const rect = await win.locator('#canvas').boundingBox();
      expect(rect.height).toBeGreaterThanOrEqual(652);
      await win.screenshot({ path: info.outputPath('workspace-' + width + '.png'), scale: 'css' });
    }
    await win.locator('#searchInput').click();
    await expect(win.locator('#recentNotes')).toBeHidden();
    await expect(win.locator('#findPop')).toBeHidden();
    await win.locator('#searchInput').press('ArrowDown');
    await expect(win.locator('#findPop')).toBeVisible();
    await win.keyboard.press('Escape');
    await win.locator('#viewMemo').click();
    await expect(win.locator('#memoList')).toBeVisible();
    await win.locator('#viewBoard').click();
    const card = win.locator('#board [data-id=lake].note');
    await card.hover();
    await card.locator('.t-desktop').click();
    await expect(win.locator('#desktopNotesCount')).toHaveText('1');
    await win.locator('#btnAdd').click();
    await expect(win.locator('#board .note:not(.canvas-gadget)')).toHaveCount(3);
  } finally { await closeApp(ctx); }
});

test('沉浸单行可切换范围，设置不偏移，缩放与搜索不挡按钮', async ({}, info) => {
  const ctx = await openApp({seed:scene()});
  const {win} = ctx;
  try {
    await resize(ctx,1460,900);
    await win.locator('#btnSidebarToggle').click();
    await expect(win.locator('#titlebar #workspaceHeader')).toBeVisible();
    const rect = sel => win.locator(sel).boundingBox();
    expect((await rect('#canvas')).y).toBeCloseTo(50,0);
    const views = await rect('.view-toggle');
    expect(Math.abs(views.x + views.width/2 - 730)).toBeLessThan(1);
    await expect(win.locator('.view-btn span:visible')).toHaveCount(0);
    await win.locator('#btnWorkspaceScope').click();
    await expect(win.locator('#workspaceScope button[aria-pressed=true]')).toBeFocused();
    await win.keyboard.press('End');
    await win.keyboard.press('Enter');
    await expect(win.locator('#workspaceTitle')).toHaveText('读书笔记');
    await win.locator('#btnWorkspaceScope').click();
    await win.locator('#workspaceScope button').first().click();
    await expect(win.locator('#board .note')).toHaveCount(4);
    await win.locator('#btnSettings').click();
    await expect(win.locator('#workspaceHeader')).toBeHidden();
    expect(Math.abs((await rect('#settingsPanel')).x)).toBeLessThan(2);
    await resize(ctx, 1040,720);
    await expect(win.locator('#workspaceHeader')).toHaveJSProperty('inert',true);
    await win.keyboard.press('Escape');
    await expect(win.locator('#workspaceContent #workspaceHeader')).toBeVisible();
    await resize(ctx,1080,760);
    await win.locator('#searchInput').click();
    await expect(win.locator('#recentNotes')).toBeHidden();
    await expect(win.locator('#findPop')).toBeHidden();
    await win.locator('#searchInput').press('ArrowDown');
    await expect(win.locator('#findPop')).toBeVisible();
    await win.keyboard.press('Escape');
    await win.locator('#searchInput').fill('湖边');
    await win.locator('#ctExpand').click();
    await expect(win.locator('#btnZoomIn')).toBeVisible();
    await win.screenshot({path:info.outputPath('rail-search.png'),scale:'css'});
    for (const w of [1080,1122,1280,1440,1600,1680]) {
      await resize(ctx,w,760);
      const group = await rect('.view-toggle');
      expect(Math.abs(group.x + group.width/2 - w/2), 'expanded '+w).toBeLessThan(1);
      const overlap = await win.evaluate(() => {
        let x = 0;
        return ['#btnSidebarToggle','.workspace-brand','.workspace-context','.tb-center','.view-toggle','#btnBatchToggle','#btnToolbarMore','#btnUndo',
          '#btnRedo','#ctGroup','#ctExpand','#btnPin'].filter(selector => {
          const el = document.querySelector(selector);
          if (!el.offsetWidth || getComputedStyle(el).visibility === 'hidden') return false;
          const box = el.getBoundingClientRect();
          const failed = box.left < x - 1 || box.right > innerWidth - 138 || box.bottom > 50;
          x = box.right;
          return failed;
        });
      });
      expect(overlap, 'window ' + w).toEqual([]);
    }
    await win.locator('#searchClear').click();
    await win.locator('#viewMemo').click();
    await expect(win.locator('#memoList')).toBeVisible();
    await win.locator('#btnSidebarToggle').click();
    await expect(win.locator('#filterbar #btnSettings')).toBeVisible();
    expect((await rect('#canvas')).y).toBeCloseTo(102,0);
  } finally { await closeApp(ctx); }
});

test('侧栏分组置顶、拖动和键盘排序支持撤销与重启，恢复最近顺序不改布局', async ({}, info) => {
  const seed = scene();
  seed.groups.push({id:'travel', name:'旅行', color:'#f28629'});
  let ctx = await openApp({seed});
  const group = id => ctx.win.locator('#groupChips [data-group-id="' + id + '"]');
  const order = () => ctx.win.locator('#groupChips .chip').evaluateAll(els => els.map(el => el.dataset.groupId));
  const action = async (id, label) => {
    await group(id).click({button:'right'});
    await ctx.win.locator('.group-edit-pop').getByRole('button',{name:label, exact:true}).click();
  };
  try {
    await resize(ctx, 1120, 800);
    await action('travel', '置顶分组');
    await expect(group('travel').locator('.group-pin')).toBeVisible();
    await expect(group('travel')).toBeFocused();
    await group('book').click();
    expect(await order()).toEqual(['travel','book','photo']);
    await group('photo').dragTo(group('book'), { targetPosition: { x:24, y:4 } });
    await expect.poll(order).toEqual(['travel','photo','book']);
    await ctx.win.locator('#btnUndo').click();
    await expect.poll(order).toEqual(['travel','book','photo']);
    await ctx.win.locator('#btnRedo').click();
    await expect.poll(order).toEqual(['travel','photo','book']);
    await group('book').press('Alt+ArrowUp');
    await expect(group('book')).toBeFocused();
    expect(await order()).toEqual(['travel','book','photo']);
    await group('book').press('Alt+ArrowUp');
    expect(await order()).toEqual(['travel','book','photo']);
    await group('photo').click();
    expect(await order()).toEqual(['travel','book','photo']);
    await ctx.win.evaluate(() => saveNow());
    await quitKeepData(ctx.electronApp);
    ctx = await openApp({userDataDir:ctx.userDataDir});
    await resize(ctx,1120,800);
    expect(await order()).toEqual(['travel','book','photo']);
    await group('book').click({button:'right'});
    await ctx.win.screenshot({ path:info.outputPath('group-order.png'), scale:'css' });
    await ctx.win.keyboard.press('Escape');
    await action('book','恢复最近使用顺序');
    expect(await order()).toEqual(['travel','photo','book']);
    await action('travel','取消置顶分组');
    expect(await order()).toEqual(['photo','book','travel']);
    expect(await ctx.win.evaluate(() => state.notes.map(n=>[n.id, n.groupId, n.positionAll])))
      .toEqual(seed.notes.map(n=>[n.id,n.groupId,n.positionAll]));
  } finally { await closeApp(ctx); }
});

test('主题标识、收起侧栏、抽屉和搜索对键盘与焦点的处理', async ({}, info) => {
  let ctx = await openApp({ seed: scene(), enableMotion: true });
  try {
    const { win } = ctx;
    await resize(ctx, 1340, 800);
    await win.emulateMedia({ reducedMotion: 'reduce' });
    const mark = win.locator('.workspace-brand');
    await expect(mark).toHaveCSS('color', 'rgb(0, 131, 84)');
    await expect(win.locator('.about-logo')).toHaveCSS('color', 'rgb(56, 115, 79)');
    await expect(win.locator('#board .canvas-ink path')).toHaveCount(1);
    await expect(win.locator('#board .inline-img').first()).toBeVisible();
    const toggle = win.locator('#btnSidebarToggle');
    await toggle.click();
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await expect(win.locator('#filterbar')).toHaveCSS('width', '60px');
    await expect(win.locator('#groupChips').getByRole('button', {name:'周末摄影'})).toBeVisible();
    await expect(win.locator('#btnCanvasDraw')).toHaveAccessibleName('涂鸦');
    await expect(win.locator('#btnAdd')).toHaveAccessibleName('新建');
    expect(await win.evaluate(() => document.querySelector('#canvas').scrollWidth <= document.querySelector('#canvas').clientWidth)).toBe(true);
    await win.locator('#btnRecentNotes').click();
    await expect(win.locator('#findPop')).toBeVisible();
    await win.keyboard.press('Escape');
    await expect(win.locator('#searchInput')).toBeFocused();
    await expect(win.locator('#findPop')).toBeHidden();
    await win.locator('#viewMemo').click();
    await win.evaluate(() => {
      state.settings.shortcuts = { bold: 'CommandOrControl+K' };
      syncCaptureShortcut();
    });
    await win.keyboard.press('Control+k');
    await expect(win.locator('#searchInput')).not.toBeFocused();
    await win.evaluate(() => { state.settings.shortcuts = {}; syncCaptureShortcut(); });
    await win.keyboard.press('Control+k');
    await expect(win.locator('#searchInput')).toBeFocused();
    await win.keyboard.press('ArrowDown');
    await expect(win.locator('.recent-note-list button').first()).toBeFocused();
    await win.keyboard.press('Escape');
    await win.locator('#viewBoard').click();
    await win.evaluate(() => {
      Object.assign(state.settings, { appearanceMode: 'dark', accent:'#ffe06a', language:'en', fontSize:18 });
      applyTheme();
      applyLanguage();
    });
    await expect(toggle).toHaveAccessibleName('Expand sidebar');
    await expect(win.locator('#viewMemo span')).toHaveText('Memos');
    expect(await win.evaluate(() => NoteLogic.contrastRatio(
      document.documentElement.style.getPropertyValue('--workspace-mark'), '#ffffff'))).toBeGreaterThanOrEqual(4.5);
    await expect(win.locator('.preview-bar > svg')).toHaveCSS('color', await mark.evaluate(el => getComputedStyle(el).color));
    await expect(win.locator('.about-logo')).toHaveCSS('color', 'rgb(56, 115, 79)');
    await win.mouse.move(8, 8);
    await win.screenshot({ path:info.outputPath('rail-dark.png'), scale:'css' });
    await resize(ctx, 640, 480);
    await expect(win.locator('#filterbar')).toBeHidden();
    await win.locator('#btnWorkspaceNav').click();
    await expect(win.locator('#filterbar')).toHaveCSS('width', '224px');
    await win.keyboard.press('Escape');
    await win.locator('#ctExpand').click();
    await win.locator('#viewDoc').click();
    await expect(win.locator('#viewDoc')).toHaveAttribute('aria-pressed','true');
    await resize(ctx, 1220, 760);
    await expect(win.locator('#filterbar')).toHaveCSS('width','60px');
    await win.locator('#btnRailDesktop').click();
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await expect(win.locator('#desktopNotesEmpty')).toBeVisible();
    await win.keyboard.press('Escape');
    await expect(win.locator('#desktopNotesEmpty')).toBeHidden();
    await win.locator('#btnSettings').click();
    await win.keyboard.press('Control+k');
    await expect(win.locator('#searchInput')).toBeHidden();
    await win.locator('#btnCloseSettings').click();
    await expect(win.locator('#btnSettings')).toBeFocused();
    await quitKeepData(ctx.electronApp);
    ctx = await openApp({ userDataDir:ctx.userDataDir });
    await expect(ctx.win.locator('#btnSidebarToggle')).toHaveAttribute('aria-expanded','false');
    await expect(ctx.win.locator('#filterbar')).toHaveCSS('width','60px');
  } finally { await closeApp(ctx); }
});

test('大字号英文与壁纸下，四视图、布局、缩放和返回按钮均可用', async ({}, info) => {
  const data = scene();
  const bg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 900 540"><defs><linearGradient id="g" x2="1" y2="1"><stop stop-color="#25314d"/><stop offset="1" stop-color="#984862"/></linearGradient></defs><rect width="900" height="540" fill="url(#g)"/></svg>';
  Object.assign(data.settings, { language:'en', fontSize:20, appearanceMode:'dark', accent:'#83bcff',
    backgroundImage:'data:image/svg+xml;base64,' + Buffer.from(bg).toString('base64'), topBarAcrylic:true, topBarOpacity:58 });
  const ctx = await openApp({seed:data});
  const { win } = ctx;
  try {
    await resize(ctx, 1320, 760);
    await win.locator('#searchInput').fill('日落');
    await win.keyboard.press('Enter');
    await expect(win.locator('#btnLinkBack')).toBeVisible();
    await win.locator('#ctExpand').click();
    for (const width of [1320, 1260, 1140, 1024, 928, 822, 640]) {
      await resize(ctx, width, 708);
      const collisions = await win.evaluate(() => {
        const selectors = ['#btnWorkspaceNav','#btnSidebarToggle','#workspaceTitle','#btnLinkBack','.workspace-heading #btnAdd',
          '.view-toggle','#btnBatchToggle','#btnQuickArrange','#btnToolbarMore','#btnUndo','#btnRedo','#ctGroup','#ctExpand'];
        const edges = [0,0];
        return selectors.filter(sel => {
          const el = document.querySelector(sel);
          if (!el?.offsetWidth) return false;
          const box = el.getBoundingClientRect();
          const row = box.top < 50 ? 0 : 1;
          const overlaps = box.left < edges[row] - 1 || box.right > innerWidth || box.bottom > 106;
          edges[row] = box.right;
          return overlaps;
        });
      });
      expect(collisions, 'width ' + width).toEqual([]);
      if ([1320, 640].includes(width)) await win.screenshot({path:info.outputPath('wallpaper-' + width + '.png'), scale:'css'});
    }
    await win.locator('#btnLinkBack').click();
    await expect(win.locator('#btnLinkBack')).toBeHidden();
    await win.evaluate(() => {
      Object.assign(state.settings, { topBarAcrylic:false, topBarOpacity:0 });
      applyTheme();
    });
    for (const selector of ['#titlebar','#workspaceHeader']) {
      await expect(win.locator(selector)).toHaveCSS('background-color', /^rgba\(\d+, \d+, \d+, 0\)$/);
    }
    await win.screenshot({path:info.outputPath('wallpaper-clear.png'),scale:'css'});
  } finally { await closeApp(ctx); }
});
