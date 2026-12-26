const { test, expect } = require('@playwright/test');
const { openApp, quitKeepData, closeApp, ux01ReadData, v128Note } = require('./app-fixture');

function dayTrip() {
  const groupId = 'photo';
  const stroke = points => ({ color: '#13796b', width: 2, tool:'pen', points });
  return {
    settings: { viewMode:'board', accent:'#008354', language:'zh' },
    groups: [{ id:groupId, name:'周末摄影', color:'#008568' }, { id:'read', name:'读书笔记', color:'#9674ce' }],
    trash: [],
    notes: [
      { ...v128Note('lake',32,32,1), groupId, w:286, h:244, title:'去湖边看日落', color:'#c4f6e5',
        content:'周六 17:20 在北门集合。\n沿着栈道走，等第一盏灯亮起来。',
        links:[{targetId:'bag',label:'准备'}, {targetId:'map',label:'地点'}],
        ink:[stroke([[65,155],[113,154],[139,156],[180,154],[213,155]]),
          stroke([[109,153],[111,144],[116,136],[125,129],[134,126],[145,126],[156,130],[164,137],[169,146],[170,154]]),
          stroke([[139,109],[139,116]]),stroke([[104,116],[110,122]]),stroke([[174,116],[169,122]]),
          stroke([[89,135],[98,138]]),stroke([[182,138],[192,135]]),
          stroke([[112,164],[163,164]]),stroke([[126,172],[148,171]])] },
      { ...v128Note('bag',418,32,2), groupId, w:250, h:210, title:'出发前', color:'#fff1be', type:'todo', content:'',
        items:['确认天气','给相机充电','带上三脚架'].map((text,i)=>({id:String(i),text,done:i===0})) },
      { ...v128Note('map',32,354,3), groupId, w:286, title:'老码头', color:'#d8eaff', content:'北门 → 松林 → 湖畔栈道\n\n蓝调时刻，拍一张远处的灯。', contentLocked:true },
      { ...v128Note('list',418,316,4), w:250, title:'取景清单', color:'#eae2ff', content:'01   桥下的倒影\n02   归来的船\n03   亮起的路灯',links:[{targetId:'focus',label:'选片'}] },
      { ...v128Note('focus',762,316,5), title:'选片', groupId, color:'#ffdfe4', w:272, h:238,
        gadget:{ kind:'timer', minutes:25, remaining:1500000, text:'挑出最喜欢的三张照片。' } },
      { ...v128Note('read',762,32,6), title:'明暗之间', groupId:'read', color:'#f6dfcd', w:272, h:210,
        content:'等太阳落下去，再多留十分钟。\n\n试试在同一处，拍下两种光。' }
    ]
  };
}

test('单行顶栏缩放收放过程中保持中线，聚焦后看得到关联与手写内容', async ({}, info) => {
  const ctx = await openApp({seed:dayTrip(), enableMotion:true});
  const {win} = ctx;
  try {
    await ctx.electronApp.evaluate(({BrowserWindow}) => BrowserWindow.getAllWindows()[0].setSize(1122,760));
    await expect.poll(()=>win.evaluate(()=>innerWidth)).toBe(1122);
    await win.locator('#btnSidebarToggle').click();
    await expect(win.locator('#titlebar .view-toggle')).toBeVisible();
    await win.mouse.move(10,10);
    const settle = () => win.evaluate(()=>Promise.all(document.getAnimations()
      .filter(a=>a.effect.getTiming().iterations===1).map(a=>a.finished.catch(()=>{}))));
    await settle();
    await win.screenshot({path:info.outputPath('centered.png'),scale:'css'});
    for (const expanded of [true,false]) {
      await win.locator('#ctExpand').click();
      const stable = await win.evaluate(async () => {
        const group = document.querySelector('#ctGroup');
        const controls = document.querySelectorAll('#ctGroup,#btnBatchToggle,.workspace-layout-actions,#btnUndo,#btnRedo');
        do {
          const tabs = document.querySelector('.view-toggle').getBoundingClientRect();
          if (Math.abs(tabs.left + tabs.width/2 - innerWidth/2) >= 1) return false;
          for (const el of controls) {
            if (el.offsetWidth && getComputedStyle(el).visibility === 'visible' &&
                el.getBoundingClientRect().left < tabs.right) return false;
          }
          await new Promise(requestAnimationFrame);
        } while (group.getAnimations().length);
        return true;
      });
      expect(stable).toBe(true);
      await expect(win.locator('#btnBatchToggle')).toBeVisible({visible:!expanded});
    }
    const lake = win.locator('#board .note[data-id=lake]');
    // The link labels occupy the free space both below and right of this card.
    await lake.locator('.note-content').click({button:'right',position:{x:10,y:12}});
    await win.locator('.ctx-menu .cm-disclosure',{hasText:'便签'}).click();
    await win.locator('.cm-submenu:visible button',{hasText:'聚焦便签'}).click();
    await win.locator('#focusLinked').click();
    await expect(win.locator('#canvasLinks g[data-from]')).toHaveCount(2);
    await expect(lake.locator('.canvas-ink path').first()).toBeVisible();
    await win.mouse.move(10,10);
    await settle();
    await win.screenshot({path:info.outputPath('related.png'),scale:'css'});
    await win.locator('#focusExit').click();
    await expect(win.locator('#focusStrip')).toBeHidden();
  } finally { await closeApp(ctx); }
});

test('新建后正文保留焦点，浮动工具条离开不回跳到标题栏', async ({},info) => {
  const ctx = await openApp({seed:{settings:{viewMode:'board'}, notes:[], groups:[], trash:[]},enableMotion:true});
  const {win} = ctx;
  try {
    await win.mouse.move(10,10);
    await win.evaluate(()=>createNote(220,180));
    const card = win.locator('#board .note');
    const editor = card.locator('.note-content');
    const tools = card.locator('.note-tools');
    const quick = tools.locator('.compact-quick-tools');
    const more = tools.locator('.t-more');
    const idle = async () => {
      await expect(editor).toBeFocused();
      await expect(tools).not.toHaveAttribute('popover','manual');
      await expect(quick).toHaveCSS('opacity','0',{timeout:1500});
      await expect(more).toHaveCSS('opacity','0',{timeout:1500});
    };
    await idle();
    await win.keyboard.insertText('周六去看日落');
    await card.hover();
    await expect(tools).toHaveAttribute('data-side','above');
    await tools.locator('.t-del').hover();
    await expect(quick).toHaveCSS('opacity','1');
    await tools.evaluate(el=>Promise.all(el.getAnimations({subtree:true}).map(a=>a.finished)));
    await win.screenshot({path:info.outputPath('hover.png'),scale:'css'});
    await editor.hover();
    await win.mouse.move(10,10);
    await idle();
    await win.screenshot({path:info.outputPath('leave.png'),scale:'css'});
    await editor.click();
    await expect(quick).toHaveCSS('opacity','0');
    await win.keyboard.insertText('。');
    await expect(editor).toContainText('周六去看日落');
    await win.mouse.move(10,10);
    await idle();
    await card.hover();
    await expect(tools).toHaveAttribute('data-side','above');
    await win.keyboard.press('Escape');
    await expect(tools).not.toHaveAttribute('popover','manual');
    await expect(quick).toHaveCSS('opacity','0');
  } finally { await closeApp(ctx); }
});

test('浮动工具条避开相邻卡片，拥挤时退回卡内，缩放与滚动后不悬空', async ({}, info) => {
  const seed = dayTrip();
  seed.notes = [[330,240],[330,22],[330,458],[588,240],[72,240]].map(([x,y], i) => ({
    ...v128Note('card'+i,x,y,i+1), w:240, h:200, title:i ? '相邻便签 '+i : '周六傍晚的拍摄计划', content:'18:10 出发，老码头见。'
  }));
  const ctx = await openApp({seed});
  const {win} = ctx;
  try {
    await ctx.electronApp.evaluate(({BrowserWindow}) => BrowserWindow.getAllWindows()[0].setSize(1340,880));
    const card = win.locator('#board .note[data-id=card0]');
    const tools = card.locator('.note-tools');
    const overlap = (target = tools) => target.evaluate(el => {
      const r = el.getBoundingClientRect();
      const canvas = document.querySelector('#canvas').getBoundingClientRect();
      return r.top < canvas.top || r.left < canvas.left || r.right > canvas.right || r.bottom > canvas.bottom ||
        Array.from(document.querySelectorAll('#board .note')).some(other => {
          if (other.dataset.id === 'card0') return false;
          const b = other.getBoundingClientRect();
          return b.left < r.right && b.right > r.left && b.top < r.bottom && b.bottom > r.top;
        });
    });
    for (const [id,side] of [[0,null],[4,'left'],[3,'right'],[2,'below'],[1,'above']]) {
      await win.mouse.move(10,10);
      if (id === 4) await expect(tools.locator('.compact-quick-tools')).toHaveCSS('opacity','0');
      if (id) await win.evaluate(id => {
        state.notes = state.notes.filter(n => n.id !== 'card'+id);
        renderAll();
      }, id);
      await card.hover();
      if (side) await expect(tools).toHaveAttribute('data-side',side);
      else {
        await expect(tools).not.toHaveAttribute('popover','manual');
        await expect(tools.locator('.compact-quick-tools')).toHaveCSS('opacity','1');
      }
      expect(await overlap()).toBe(false);
      await win.screenshot({path:info.outputPath((side || 'docked')+'.png'),scale:'css'});
      if (!side) {
        const editor = card.locator('.note-content');
        await editor.evaluate(el => {
          el.focus();
          getSelection().setBaseAndExtent(el.firstChild, 0, el.firstChild, 5);
        });
        const selection = win.locator('#selectionTools');
        await expect(selection).toBeVisible();
        expect(await overlap(selection)).toBe(false);
        await editor.press('Escape');
        await editor.blur();
      }
    }
    const box = await tools.boundingBox();
    await win.mouse.move(box.x+34, box.y+18, {steps:12});
    await expect(tools).toHaveAttribute('data-side','above');
    await card.locator('.t-color').click();
    await expect(win.locator('.color-pop')).toBeVisible();
    await expect(tools).not.toHaveAttribute('popover','manual');
    await win.mouse.click(215,135);
    await expect(win.locator('.color-pop')).toBeHidden();
    for (const zoom of [.65,.8,1.35]) {
      await win.mouse.move(12,12);
      await win.evaluate(z => applyBoardZoomRatio(z,{mode:'reset'}), zoom);
      await card.hover();
      await win.screenshot({path:info.outputPath('zoom'+zoom+'.png'),scale:'css'});
      if (zoom<.8) {
        // In summary mode hover must keep the zoom button, not open an editor toolbar.
        await expect(card.locator('.zoom-preview')).toBeVisible();
        await expect(tools).not.toHaveAttribute('popover','manual');
        continue;
      }
      await expect(tools).toHaveAttribute('popover','manual');
      expect(await overlap()).toBe(false);
      expect((await tools.boundingBox()).width).toBeCloseTo(box.width,0);
    }
    await win.evaluate(() => { document.querySelector('#canvas').scrollBy(0, 64); });
    await expect(tools).not.toHaveAttribute('popover','manual');
  } finally { await closeApp(ctx); }
});

test('画布阅读、悬停、键盘与时间常驻设置，进入编辑不改变笔迹或正文位置', async ({}, info) => {
  let ctx = await openApp({ seed:dayTrip() });
  try {
    const {win} = ctx;
    await ctx.electronApp.evaluate(({BrowserWindow}) => BrowserWindow.getAllWindows()[0].setSize(1340,740));
    await expect.poll(() => win.evaluate(()=>innerWidth)).toBe(1340);
    await win.mouse.move(8,8);
    const card = win.locator('#board .note[data-id=lake]');
    const geometry = () => card.evaluate(el=> ({
      top:el.querySelector('.note-content').getBoundingClientRect().top,
      left:el.querySelector('.note-content').getBoundingClientRect().left,
      ink:el.querySelector('.canvas-ink path').getAttribute('d')
    }));
    const initial = await geometry();
    for (const selector of ['.note-grip','.t-more','.resize-handle','.date']) {
      await expect(card.locator(selector)).toHaveCSS('opacity','0');
    }
    await expect(win.locator('#board .lock-badge')).toBeVisible();
    await expect(card.locator('.link-count')).toHaveText('2');
    await win.screenshot({path:info.outputPath('reading.png'),scale:'css'});
    await card.hover();
    for (const selector of ['.note-grip','.t-more','.resize-handle','.date']) {
      await expect(card.locator(selector)).not.toHaveCSS('opacity','0');
    }
    expect(await geometry()).toEqual(initial);
    await win.mouse.move(8,8);
    await card.locator('.note-title').focus();
    await win.keyboard.press('Tab');
    await expect(card.locator('.t-desktop')).toBeFocused();
    await expect(card.locator('.t-more')).not.toHaveCSS('opacity','0');
    expect(await geometry()).toEqual(initial);
    await win.locator('#btnSettings').click();
    await win.locator('#appearanceModuleSeg [data-app-module="note"]').click();
    await win.locator('#boardShowUpdated').check();
    await win.locator('#btnCloseSettings').click();
    await expect(card.locator('.date')).not.toHaveCSS('opacity','0');
    await win.evaluate(()=>saveNow());
    await quitKeepData(ctx.electronApp);
    ctx = await openApp({userDataDir:ctx.userDataDir});
    await expect(ctx.win.locator('body')).toHaveClass(/board-show-updated/);
    await expect(ctx.win.locator('#board .note[data-id=lake] .canvas-ink path').first()).toHaveAttribute('d',initial.ink);
  } finally { await closeApp(ctx); }
});

test('图片作画布封面可取景、取消、撤销和重启，其他视图与桌面仍用原图', async ({}, info) => {
  const picture = 'data:image/svg+xml;base64,' + Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="600" height="200"><rect width="600" height="200" fill="#6499ab"/><circle cx="290" cy="90" r="45" fill="#ffe288"/></svg>').toString('base64');
  const images = [{id:'sun',src:picture,w:280}];
  const content = '老码头见。\n[[img:sun]]';
  const data = dayTrip();
  data.notes = [{...v128Note('image',60,60,1),w:336,h:320,title:'老码头',content,images}];
  let ctx = await openApp({seed:data});
  const card = () => ctx.win.locator('#board .note[data-id=image]');
  const source = () => card().locator('.inline-img');
  const open = async () => { await source().hover(); await source().locator('.img-cover').click(); };
  try {
    const {win} = ctx;
    await card().locator('.note-content').focus();
    await win.locator('#workspaceTitle').evaluate(el => document.activeElement.blur());
    await open();
    await win.keyboard.press('Escape');
    await expect(card().locator('.board-cover')).toHaveCount(0);
    await open();
    await win.locator('#coverEditor input').fill('60');
    await win.locator('.cover-frame').press('ArrowLeft');
    await win.locator('#coverEditor .primary').click();
    await expect(card().locator('.board-cover img')).toHaveCSS('object-position','55% 50%');
    await expect(source()).toBeHidden();
    await win.locator('#btnUndo').click();
    await expect(source()).toBeVisible();
    await win.locator('#btnRedo').click();
    await expect(card().locator('.board-cover')).toBeVisible();
    await win.evaluate(() => applyBoardZoomRatio(1.25));
    await expect(card().locator('.board-cover img')).toHaveCSS('object-fit','cover');
    await win.locator('#viewMemo').click();
    await expect(win.locator('#memoList .inline-img img')).toHaveAttribute('src',picture);
    await win.locator('#viewDoc').click();
    await win.locator('.doc-pick-item').first().click();
    await expect(win.locator('.doc-content .inline-img img')).toHaveAttribute('src',picture);
    await win.locator('#viewBoard').click();
    await card().locator('.note-content').focus();
    await expect(source()).toBeVisible();
    await card().locator('.note-title').focus();
    await win.evaluate(()=>saveNow());
    const saved = (await ux01ReadData(ctx.userDataDir)).notes[0];
    expect(saved.content).toBe(content);
    expect(saved.images).toEqual(images);
    expect(saved.boardCover).toEqual({id:'sun',height:60,x:55,y:50});
    await quitKeepData(ctx.electronApp);
    ctx = await openApp({userDataDir:ctx.userDataDir});
    await expect(card().locator('.board-cover img')).toHaveCSS('object-position','55% 50%');
    await card().locator('.board-cover').hover();
    await card().locator('.cover-edit').click();
    await ctx.win.locator('#coverEditor .remove').click();
    await expect(source()).toBeVisible();
    await expect(card().locator('.board-cover')).toHaveCount(0);
    await ctx.win.locator('#btnUndo').click();
    await expect(card().locator('.board-cover')).toBeVisible();
    const opening = ctx.electronApp.waitForEvent('window', page => page.url().includes('note.html?id=image'));
    await card().locator('.t-desktop').press('Enter');
    const desk = await opening;
    await expect(desk.locator('.inline-img img')).toHaveAttribute('src',picture);
    await expect(desk.locator('.board-cover')).toHaveCount(0);
  } finally { await closeApp(ctx); }
});

test('同一张便签切换封面与调高时保留两张原图和卡片坐标上的涂鸦', async () => {
  const picture = fill => 'data:image/svg+xml;base64,' + Buffer.from(
    '<svg xmlns="http://www.w3.org/2000/svg" width="300" height="120"><rect width="300" height="120" fill="' + fill + '"/></svg>'
  ).toString('base64');
  const images = [{id:'a',src:picture('orange'),w:100},{id:'b',src:picture('teal'),w:100}];
  const content = '[[img:a]][[img:b]]';
  const seed = dayTrip();
  seed.notes = [{...v128Note('both',40,34,1), w:344,h:330,images,content,boardCover:{id:'a',height:40,x:50,y:50}}];
  const ctx = await openApp({seed});
  const {win} = ctx;
  try {
    const card = win.locator('#board .note[data-id=both]');
    const cover = card.locator('.board-cover');
    await expect(cover.locator('img')).toHaveAttribute('src',images[0].src);
    const start = await cover.boundingBox();
    await win.locator('#btnCanvasDraw').click();
    await win.mouse.move(start.x+40,start.y+60);
    await win.mouse.down();
    await win.mouse.move(start.x+160,start.y+65,{steps:8});
    await win.mouse.up();
    await win.keyboard.press('Escape');
    const path = card.locator('.canvas-ink path');
    const d = await path.getAttribute('d');
    const second = card.locator('.inline-img[data-img-id=b]');
    await second.hover();
    await second.locator('.img-cover').click();
    await win.locator('#coverEditor input').fill('61');
    await win.locator('#coverEditor .primary').click();
    await expect(cover.locator('img')).toHaveAttribute('src',images[1].src);
    expect((await cover.boundingBox()).height).toBeGreaterThan(start.height);
    await expect(path).toHaveAttribute('d',d);
    await win.locator('#btnUndo').click();
    await expect(cover.locator('img')).toHaveAttribute('src',images[0].src);
    await expect(path).toHaveAttribute('d',d);
    await win.evaluate(()=>saveNow());
    const saved = (await ux01ReadData(ctx.userDataDir)).notes[0];
    expect(saved.content).toEqual(content);
    expect(saved.images).toEqual(images);
    expect(saved.ink).toHaveLength(1);
  } finally { await closeApp(ctx); }
});

test('旧涂鸦沿用原排版，新笔迹和字号跨重启保留，暂停计时无需滚动', async () => {
  const data=dayTrip();
  data.notes=[{...data.notes[0],w:350,h:280},{...data.notes[2],x:450,y:40,positionAll:{x:450,y:40},contentLocked:false,w:350,h:280},
    {...data.notes[4],x:32,y:345,positionAll:{x:32,y:345},w:390,h:222,gadget:{kind:'timer',minutes:25,remaining:1476000}}];
  let ctx = await openApp({seed:data});
  const body = id => ctx.win.locator('#board [data-id='+id+'] .note-content');
  try {
    const {win}=ctx;
    await ctx.electronApp.evaluate(({BrowserWindow}) => BrowserWindow.getAllWindows()[0].setSize(1340,780));
    await expect(body('lake')).toHaveCSS('font-size','14px');
    const font = () => body('map').evaluate(el => getComputedStyle(el).fontSize);
    const original = await font();
    expect(parseFloat(original)).toBeGreaterThan(14);
    const timer=win.locator('.gadget-timer .gadget-body');
    expect(await timer.evaluate(el=>el.scrollHeight-el.clientHeight)).toBeLessThanOrEqual(1);
    await win.locator('#btnCanvasDraw').click();
    const rect=await body('map').boundingBox();
    await win.mouse.move(rect.x,rect.y+35);
    await win.mouse.down();
    await win.mouse.move(rect.x+80,rect.y+35,{steps:6});
    await win.mouse.up();
    await win.keyboard.press('Escape');
    await win.evaluate(()=>saveNow());
    await quitKeepData(ctx.electronApp);
    ctx = await openApp({userDataDir:ctx.userDataDir});
    await expect(body('lake')).toHaveCSS('font-size','14px');
    await expect(ctx.win.locator('[data-id=map] .canvas-ink path')).toHaveCount(1);
    expect(await font()).toBe(original);
    await body('map').evaluate(el=>el.dispatchEvent(new WheelEvent('wheel',{deltaY:-10,ctrlKey:true,bubbles:true,cancelable:true})));
    expect(parseFloat(await font())).toBe(Math.round(parseFloat(original))+1);
  } finally { await closeApp(ctx); }
});

test('深色窄窗：空清单保留添加入口，划选不挡正文，滚动及关闭 Markdown 后收起', async ({}, info) => {
  const seed = dayTrip();
  seed.notes[0].positionAll.y = seed.notes[0].y = 6;
  seed.notes[1].items = [];
  Object.assign(seed.settings, {appearanceMode:'dark',language:'en',noteRadius:0,accent:'#9c8dff'});
  const ctx = await openApp({seed,enableMotion:true});
  const {win} = ctx;
  try {
    await win.emulateMedia({reducedMotion:'reduce'});
    await ctx.electronApp.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].setSize(740,560));
    await expect.poll(()=>win.evaluate(()=>innerWidth)).toBe(740);
    await win.mouse.move(10,10);
    await expect(win.locator('#board .todo-add')).not.toHaveCSS('opacity','0');
    const editor = win.locator('#board [data-id=lake] .note-content');
    const tools = win.locator('#selectionTools');
    const points = await editor.evaluate(el=>{
      const range = document.createRange();
      range.setStart(el.firstChild,0);
      range.setEnd(el.firstChild,8);
      const { left, top, right, bottom } = range.getBoundingClientRect();
      return {left, right, y:(top+bottom)/2, bottom};
    });
    await win.mouse.move(points.left + 1,points.y);
    await win.mouse.down();
    await win.mouse.move(points.right-1,points.y,{steps:8});
    await expect(tools).toBeHidden();
    await win.mouse.up();
    await expect(tools).toBeVisible();
    const box = await tools.boundingBox();
    const card = await win.locator('#board [data-id=lake]').boundingBox();
    expect(box.x).toBeGreaterThan(card.x + card.width);
    expect(box.x + box.width).toBeLessThan((await win.locator('#board [data-id=bag]').boundingBox()).x);
    await expect(tools.locator('[data-format=bold]')).toHaveAccessibleName('Bold');
    await win.screenshot({path:info.outputPath('selection-dark.png'),scale:'css'});
    await win.mouse.wheel(0,110);
    await expect(tools).toBeHidden();
    await win.evaluate(()=>{state.settings.markdown=false;renderAll();});
    await editor.press('Control+a');
    await win.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
    await expect(tools).toBeHidden();
  } finally { await closeApp(ctx); }
});

test('画布选区工具复用原生撤销，输入法组词和锁定时收起', async ({}, info) => {
  const seed = dayTrip();
  seed.settings.boardZoom = 1.1;
  seed.notes[0].updatedAt = 1000000;
  const ctx = await openApp({seed});
  const {win} = ctx;
  try {
    const editor = win.locator('#board [data-id=lake] .note-content');
    const tools = win.locator('#selectionTools');
    const select = () => editor.evaluate(el => {
      el.focus();
      getSelection().setBaseAndExtent(el.firstChild, 3, el.firstChild, 8);
    });
    await editor.focus();
    await expect(tools).toBeHidden();
    await editor.blur();
    expect(await win.evaluate(()=>state.notes.find(n=>n.id==='lake').updatedAt)).toBe(1000000);
    await select();
    await expect(tools).toBeVisible();
    await expect.poll(()=>win.evaluate(()=>getSelection().toString())).toBe('17:20');
    const rect = await tools.boundingBox();
    const line = await editor.evaluate(()=>getSelection().getRangeAt(0).getBoundingClientRect().top);
    expect(rect.y+rect.height).toBeLessThan(line);
    const head = await win.locator('#board [data-id=lake] .note-head').boundingBox();
    expect(rect.y + rect.height).toBeLessThanOrEqual(head.y);
    await win.mouse.move(12,12);
    await win.screenshot({path:info.outputPath('editing.png'),scale:'css'});
    await tools.locator('[data-format=bold]').click();
    await expect(editor).toBeFocused();
    await expect(editor.locator('b,strong')).toHaveText('17:20');
    await tools.locator('[data-format=highlight]').click();
    await expect(editor).toBeFocused();
    await expect(editor.locator('[style*="background"]')).toHaveText('17:20');
    await win.keyboard.press('Control+z');
    await expect(editor.locator('[style*="background"]')).toHaveCount(0);
    await expect(editor.locator('b,strong')).toHaveText('17:20');
    await win.keyboard.press('Control+z');
    await expect(editor.locator('b,strong')).toHaveCount(0);
    await editor.press('Control+a');
    await expect(tools).toBeVisible();
    await editor.dispatchEvent('compositionstart', {data:'输入'});
    await expect(tools).toBeHidden();
    await editor.dispatchEvent('compositionend');
    await editor.press('End');
    await editor.press('Control+a');
    await expect(tools).toBeVisible();
    await editor.press('Escape');
    await expect(tools).toBeHidden();
    await editor.blur();
    await win.evaluate(()=>saveNow());
    const data = await ux01ReadData(ctx.userDataDir);
    expect(data.notes.find(n=>n.id==='lake').content).toBe(seed.notes[0].content);
    await win.locator('#board [data-id=map] .note-content').evaluate(el => getSelection().selectAllChildren(el));
    await expect(tools).toBeHidden();
  } finally { await closeApp(ctx); }
});

test('批量选中只突出相邻连线，非常驻模式保留选中卡片的关联', async () => {
  const ctx = await openApp({seed:dayTrip()});
  const {win} = ctx;
  try {
    await win.locator('#btnBatchToggle').click();
    await win.locator('#board [data-id=bag] .note-head').click({position:{x:5,y:13}});
    await win.mouse.move(20,20);
    await expect(win.locator('#canvasLinks g.related')).toHaveCount(1);
    await expect(win.locator('#canvasLinks g.related')).toHaveAttribute('data-to','bag');
    await win.evaluate(()=>{state.settings.showCanvasLinks=false;syncCanvasLinks();});
    await expect(win.locator('#canvasLinks g[data-from]')).toHaveCount(1);
    await win.locator('#btnBatchClear').click();
    await expect(win.locator('#canvasLinks g[data-from]')).toHaveCount(0);
  } finally { await closeApp(ctx); }
});
