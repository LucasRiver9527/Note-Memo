const { test, expect } = require('@playwright/test');
const {openApp, closeApp, v128Note} = require('./app-fixture');

function trip() {
  const card = (id,x,y,z,title,color,content,links=[]) => ({
    ...v128Note(id,x,y,z), title, color, content, links
  });
  return {
    settings: {language:'zh', viewMode:'board', showCanvasLinks:false, boardZoom:1.1}, groups:[],trash:[],
    notes:[
      card('sun',520,380,1,'今天，去看日落','#c3fae6','18:10 出发，老码头见。',[{targetId:'lake', label:'地点'}]),
      card('lake',860,450,2,'老码头','#ddecff','沿湖向西，走到木桥尽头。',[{targetId:'far', label:'明天'}]),
      card('todo',180,300,3,'出门前','#fff3c6','相机充电\n带两杯咖啡\n拿件薄外套',[{targetId:'sun',label:'准备'}]),
      card('journal',680,90,4,'湖边手记','#efe5ff','18:42　日落\n19:08　蓝调时刻'),
      card('far',2200,1320,5,'下一站','#ffe3e7','明早 06:30 看日出')
    ]
  };
}

test('局部聚焦只包含直接可见的双向邻居，编辑和临时缩放不修改原视口或布局', async ({},info) => {
  const ctx=await openApp({seed:trip()});
  const {win}=ctx;
  try {
    await ctx.electronApp.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].setSize(1290,802));
    await expect.poll(()=>win.evaluate(()=>innerWidth)).toBe(1290);
    const canvas=win.locator('#canvas');
    const sun=win.locator('#board .note[data-id=sun]');
    const snapshot=()=>win.evaluate(()=>({
      zoom:state.settings.boardZoom,x:$('#canvas').scrollLeft,y:$('#canvas').scrollTop,
      notes:state.notes.map(n=>[n.id,n.x,n.y,n.positionAll,n.w,n.h])
    }));
    await canvas.evaluate(el=>el.scrollTo(165,212));
    const old=await snapshot();
    await sun.hover();
    await sun.locator('.t-focus').click();
    await expect(win.locator('#focusStrip')).toBeVisible();
    await expect(win.locator('#board .focus-muted')).toHaveCount(4);
    await expect(win.locator('#canvasLinks g')).toHaveCount(0);
    const card=await sun.boundingBox(), viewport=await canvas.boundingBox();
    expect(Math.abs(card.x+card.width/2-viewport.x-viewport.width/2)).toBeLessThan(2);
    await win.mouse.move(12,12);
    await win.screenshot({path:info.outputPath('single.png'),scale:'css'});
    await win.locator('#focusLinked').click();
    await expect(win.locator('#focusCount')).toHaveText('3');
    await expect(win.locator('#canvasLinks g[data-from]')).toHaveCount(2);
    await expect(win.locator('#board .focus-muted')).toHaveCount(2);
    await expect(win.locator('#board .note[data-id=far]')).toHaveAttribute('inert','');
    await win.screenshot({path:info.outputPath('linked.png'),scale:'css'});
    await win.locator('#focusSingle').click();
    const centre = await sun.boundingBox();
    await win.mouse.move(centre.x+30,centre.y+50);
    await win.mouse.down({button:'middle'});
    await win.mouse.move(centre.x+110,centre.y+70,{steps:4});
    await win.mouse.up({button:'middle'});
    expect((await sun.boundingBox()).x-centre.x).toBeCloseTo(80,0);
    await win.locator('#ctExpand').click();
    await win.locator('#btnZoomOut').click();
    await win.locator('#ctExpand').click();
    await sun.locator('.note-title').fill('临时取景，保留编辑');
    const saved = await win.evaluate(async()=>{
      await saveNow();
      workspaceMemory.flush();
      return JSON.parse(localStorage.getItem('note-memo.workspace.v1')).positions.at(-1)[1];
    });
    expect(saved).toEqual({x:old.x,y:old.y,zoom:old.zoom});
    await win.keyboard.press('Escape');
    await expect(win.locator('#focusStrip')).toBeHidden();
    expect(await snapshot()).toEqual(old);
    await expect(sun.locator('.note-title')).toHaveValue('临时取景，保留编辑');
    await expect(win.locator('#board .note[inert]')).toHaveCount(0);
    // The floating strip stays docked while editing a title.
    await canvas.click({position:{x:12,y:12}});
    await sun.hover();
    await sun.locator('.t-focus').click();
    await win.locator('#viewMemo').click();
    await expect(win.locator('#focusStrip')).toBeHidden();
    await win.locator('#viewBoard').click();
    expect(await snapshot()).toEqual(old);
    await win.evaluate(()=>{BoardNavigation.focus('sun');openNoteDetail('sun');});
    await win.locator('#btnDocBack').click();
    expect(await snapshot()).toEqual(old);
    await win.locator('#searchInput').fill('临时取景');
    await win.evaluate(()=>BoardNavigation.focus('sun'));
    await expect(win.locator('#focusLinked')).toBeHidden();
    await win.locator('#searchClear').click();
    await expect(win.locator('#focusStrip')).toBeHidden();
  } finally { await closeApp(ctx); }
});

test('画布概览按需打开，点击、拖动和方向键导航，切换视图收起', async ({},info)=>{
  const ctx=await openApp({seed:trip()});
  const {win}=ctx;
  try {
    const panel=win.locator('#boardOverview'), map=win.locator('#overviewMap');
    await expect(panel).toBeHidden();
    await win.locator('#ctExpand').click();
    await win.locator('#btnOverview').click();
    await expect(map).toBeFocused();
    const viewport=()=>win.locator('#canvas').evaluate(el=>[el.scrollLeft,el.scrollTop]);
    const box=await map.boundingBox();
    await win.mouse.click(box.x+box.width-10,box.y+box.height-8);
    await expect(win.locator('#board .note[data-id=far]')).toBeInViewport();
    const last=await viewport();
    expect(last[0]).toBeGreaterThan(600);
    await win.screenshot({path:info.outputPath('overview.png'),scale:'css'});
    const frame=await win.locator('#overviewFrame').boundingBox();
    await win.mouse.move(frame.x+10,frame.y+10);
    await win.mouse.down();
    await win.mouse.move(box.x+10,box.y+10,{steps:6});
    await win.mouse.up();
    expect((await viewport()).every(v=>v<12)).toBe(true);
    await map.press('ArrowRight');
    expect((await viewport())[0]).toBeGreaterThan(80);
    await map.press('Escape');
    await expect(panel).toBeHidden();
    await win.locator('#canvas').click({position:{x:14,y:15},button:'right'});
    await win.locator('.ctx-menu').getByText('画布概览').click();
    await expect(panel).toBeVisible();
    await win.locator('#overviewFit').click();
    await expect(win.locator('#board .note[data-id=far]')).toBeInViewport();
    await win.locator('#viewDoc').click();
    await expect(panel).toBeHidden();
  } finally {await closeApp(ctx);}
});
