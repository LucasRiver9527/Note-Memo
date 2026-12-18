const {test,expect} = require('@playwright/test');
const {openApp,closeApp,v128Note,EXPECTED_VERSION} = require('./app-fixture');

async function scene() {
  const seed = {
    settings:{viewMode:'board',language:'zh',lastSeenVersion:EXPECTED_VERSION,accent:'#008354'},
    notes:[
      {...v128Note('lake',56,94,1),color:'#bff4de',title:'湖畔拍摄',content:'周六 17:20 北门集合。\n沿着栈道走，等第一盏灯。'},
      {...v128Note('bag',507,194,2),color:'#ffefb7',title:'湖畔 · 出发前',type:'todo',items:[
        {id:'camera',text:'给相机充电',done:false},{id:'weather',text:'确认天气',done:true}]},
      {...v128Note('pier',1980,1080,3),color:'#d4e7ff',title:'湖畔 · 老码头',content:'18:40 等灯亮，记得带三脚架。'}
    ],groups:[],trash:[]
  };
  const ctx = await openApp({seed,enableMotion:true});
  await ctx.win.emulateMedia({reducedMotion:'no-preference'});
  return ctx;
}

// Freeze the real CSS animation, including the browser's theme transition.
async function sample(win, name, time) {
  await win.evaluate(({name,time})=>{
    window.captureMotion = event=>{
      if (event.animationName !== name) return;
      const animation = document.getAnimations().find(a=>a.animationName===name);
      if (!animation) return;
      animation.pause();
      animation.currentTime = time;
      document.removeEventListener('animationstart', window.captureMotion);
    };
    document.addEventListener('animationstart',window.captureMotion);
  },{name,time});
}
async function frame(win,info,name) {
  await expect.poll(()=>win.evaluate(()=>document.getAnimations().some(a=>a.playState==='paused'))).toBe(true);
  await win.screenshot({path:info.outputPath(name+'.png'),scale:'css'});
  await win.evaluate(()=>document.getAnimations().filter(a=>a.playState==='paused').forEach(a=>a.finish()));
}

test('关联沿起点绘入，解除仅留下不可点击的短暂笔画，撤销和缩放不重播',async ({},info)=>{
  const ctx = await scene();
  const {win} = ctx;
  try {
    await win.locator('#btnCanvasLink').click();
    await win.locator('.note[data-id=lake]').click();
    await sample(win,'draw-link',48);
    await win.locator('.note[data-id=bag]').click();
    await frame(win,info,'connect');
    await win.evaluate(()=>zoomStep(-1));
    await expect(win.locator('#canvasLinks .link-arriving')).toHaveCount(0);
    await win.locator('#canvasLinks .link-hit').evaluate(path=>path.dispatchEvent(new MouseEvent('click',{bubbles:true})));
    await sample(win,'retract-link',72);
    await win.keyboard.press('Delete');
    await expect(win.locator('#canvasLinks .link-hit')).toHaveCount(0);
    await expect(win.locator('.retiring-links')).toHaveCSS('pointer-events','none');
    await frame(win,info,'disconnect');
    await expect(win.locator('.retiring-links')).toHaveCount(0);
    await win.evaluate(()=>undo());
    await expect(win.locator('#canvasLinks .link-hit')).toHaveCount(1);
    await expect(win.locator('.link-arriving')).toHaveCount(0);
    await win.emulateMedia({reducedMotion:'reduce'});
    await win.evaluate(()=>redo());
    await expect(win.locator('#canvasLinks .link-hit,.retiring-links')).toHaveCount(0);
    await win.locator('#btnCanvasLink').click();
    await win.locator('.note[data-id=lake]').click();
    await win.locator('.note[data-id=bag]').click();
    await expect(win.locator('#canvasLinks .note-link-line')).toHaveCount(1);
    await expect(win.locator('.link-arriving')).toHaveCount(0);
  } finally {await closeApp(ctx);}
});

test('勾选只反馈当前行，保留草稿和键盘焦点，隐藏完成项时反馈计数',async ({},info)=>{
  const ctx = await scene();
  const {win} = ctx;
  try {
    const box = win.locator('.todo-line[data-item=camera] input');
    const cardBox = win.locator('#board [data-id=bag] .todo-item input[type=checkbox]').first();
    const toggled = await cardBox.evaluate(el=>{
      el.click();
      const mark = getComputedStyle(el,'::after');
      return [el.checked,mark.transitionDuration,el.closest('.todo-item').classList.contains('done')];
    });
    expect(toggled).toEqual([true,expect.stringContaining('0.165s'),true]);
    await win.locator('#viewMemo').click();
    const memo = win.locator('#memoList [data-id=bag] .todo-item input[type=checkbox]').first();
    await expect(memo).toBeChecked();
    await memo.uncheck();
    await win.locator('#viewTodo').click();
    await win.locator('#todoQuickInput').fill('没写完的计划');
    await sample(win,'task-check',90);
    await box.press('Space');
    await expect(box).toBeChecked();
    await expect(box).toBeFocused();
    await expect(win.locator('.todo-line.just-toggled')).toHaveCount(1);
    await frame(win,info,'checked');
    await box.press('Space');
    await win.locator('#toggleCompleted').click();
    await sample(win,'task-check-count',60);
    await box.press('Space');
    await expect(box).toHaveCount(0);
    await expect(win.locator('#toggleCompleted')).toBeFocused();
    await expect(win.locator('#todoQuickInput')).toHaveValue('没写完的计划');
    await frame(win,info,'collapsed');
    await win.emulateMedia({reducedMotion:'reduce'});
    await win.locator('#toggleCompleted').click();
    await box.press('Space');
    await expect(win.locator('.just-toggled')).toHaveCount(0);
  } finally {await closeApp(ctx);}
});

test('连续定位只标出最后一张，返回原视口，减少动效时立即定位',async ({},info)=>{
  const ctx=await scene();
  const {win}=ctx;
  try {
    const input=win.locator('#searchInput');
    await input.fill('湖畔');
    const scroll = ()=>win.locator('#canvas').evaluate(c=>[c.scrollLeft,c.scrollTop]);
    await win.evaluate(()=>document.getElementById('canvas').scrollTo(86,43));
    // Windows fractional scale rounds CSS scroll positions to device pixels.
    const initial = await scroll();
    expect(initial[1]).toBeGreaterThan(40);
    await input.press('Enter');
    await input.press('Enter');
    await input.press('Enter');
    const target=win.locator('.link-destination');
    await expect(target).toHaveCount(1);
    await expect(target).toHaveAttribute('data-id','pier');
    await expect(target).toBeInViewport({ratio:1});
    await expect(input).toBeFocused();
    await win.screenshot({path:info.outputPath('locate.png'),scale:'css'});
    await input.press('Enter');
    await win.locator('#btnLinkBack').click();
    await expect(target).toHaveCount(0);
    expect(await scroll()).toEqual(initial);
    await win.emulateMedia({reducedMotion:'reduce'});
    await input.press('Shift+Enter');
    await expect(target).toBeInViewport({ratio:1});
    await expect(target).toHaveCSS('animation-name','none');
    await expect(target).toHaveCSS('outline-style','solid');
    await input.fill('老码头');
    await expect(target).toHaveCount(0);
  } finally {await closeApp(ctx);}
});

test('预设从点击位置展开，快速切换以最后一次为准，减少动效时直接更换',async ({},info)=>{
  const ctx=await scene();
  const {win}=ctx;
  try {
    await win.locator('#btnSettings').click();
    const errors=[];
    win.on('pageerror',err=>errors.push(err.message));
    await sample(win,'theme-open',74);
    await win.locator('#moreThemes summary').click();
    await win.locator('#themeGrid .theme-card').filter({hasText:'午夜蓝'}).click();
    await frame(win,info,'theme');
    await expect(win.locator('html')).not.toHaveClass(/theme-reveal/);
    await expect(win.locator('body')).not.toHaveClass(/light-mode/);
    await win.evaluate(()=>{
      for(const mode of ['light','dark','light']) document.querySelector('#modeSeg [data-mode='+mode+']').click();
    });
    await expect(win.locator('html')).not.toHaveClass(/theme-reveal/);
    await expect(win.locator('body')).toHaveClass(/light-mode/);
    await win.emulateMedia({reducedMotion:'reduce'});
    await win.locator('#modeSeg [data-mode=dark]').click();
    await expect(win.locator('body')).not.toHaveClass(/light-mode/);
    await expect(win.locator('html')).not.toHaveClass(/theme-reveal/);
    expect(errors).toEqual([]);
  } finally {await closeApp(ctx);}
});
