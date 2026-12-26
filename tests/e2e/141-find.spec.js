const {test,expect}=require('@playwright/test');
const {openApp,closeApp,quitKeepData,v128Note,EXPECTED_VERSION}=require('./app-fixture');
function fixture(){
  const notes=[
    ['湖边手记','18:10 出发，老码头见。',30,35,'#b6f4dc'],
    ['出发前','',386,35,'#ffe9a9'],
    ['湖边手记','沿湖骑行，到木桥看日落。',735,35,'#d6e8ff'],
    ['周六的路线','从公园北门到观景台。',30,308,'#efdffe'],
    ['湖边手记','渡船靠岸，记下蓝调时刻。',1890,280,'#ffd9cd'],
    ['湖边手记','已归档的内容',450,580,'#ffdddd'],
    ['湖边手记','另一分组',380,310,'#ffd5e5']
  ].map(([title,content,x,y,color],i)=>({...v128Note('n'+i,x,y,i+1),title,content,color,groupId:i===6?'work':'lake',w:278,h:202,archived:i===5}));
  // A small sunset in the second hit distinguishes notes with identical titles.
  notes[2].inkLayout='paper';
  notes[2].ink=[
    {color:'#e08a24',points:[[109,124],[111,117],[114,112],[120,108],[128,107],[135,109],[141,113],[144,119],[145,124]]},
    {color:'#345c88',points:[[42,126],[80,126],[100,125],[152,125],[196,126],[227,124]]},
    {color:'#345c88',points:[[99,133],[135,134],[151,133]]},
    {color:'#345c88',points:[[118,141],[136,141]]}
  ].map(stroke=>({...stroke,tool:'pen',width:3}));
  notes[0].links=[{targetId:'n1',label:'准备'},{targetId:'n3',label:'路线'}];
  notes[1].type='todo';notes[1].items=['给相机充电','带上水和雨衣','下载离线地图'].map((text,i)=>({text,done:i===0,id:'t'+i}));
  return {notes,settings:{lastSeenVersion:EXPECTED_VERSION,viewMode:'board',noteOrder:notes.map(n=>n.id),sortMode:'custom'},
    groups:[{id:'lake',name:'周末出行',color:'#00aa80'},{id:'work',name:'灵感',color:'#8877dd'}],trash:[]};
}
async function size(ctx,w=1280,h=800){
  await ctx.electronApp.evaluate(({BrowserWindow},[w,h])=>BrowserWindow.getAllWindows().find(n=>n.webContents.getURL().includes('index.html')).setSize(w,h),[w,h]);
  await expect.poll(()=>ctx.win.evaluate(()=>innerWidth)).toBe(w);
}
async function shot(w,name){
  await w.evaluate(()=>document.fonts.ready);
  await w.screenshot({path:test.info().outputPath(name+'.png'),scale:'css',animations:'disabled'});
}
test('141 search and return',async()=>{
  const ctx=await openApp({seed:fixture()});
  const w=ctx.win, input=w.locator('#searchInput');
  try{
    const errors=[];w.on('pageerror',e=>errors.push(e.message));
    await size(ctx);
    await w.evaluate(()=>setFilter('group','lake'));
    await input.click();
    await shot(w,'focus');
    await input.fill('湖边');
    await shot(w,'inline');
    await expect(w.locator('#findPop')).toBeHidden();
    await expect(w.locator('#findResults')).toContainText('3');
    await input.press('ArrowDown');
    await expect(w.locator('#findList .find-item')).toHaveCount(3);
    await input.press('ArrowDown');
    await expect(w.locator('#findPaper .memo-drawing path')).toHaveCount(4);
    await shot(w,'results');
    await input.press('Control+Enter');
    await expect(w.locator('#docTitle')).toHaveValue('湖边手记');
    await w.locator('#btnDocBack').click();
    await expect(w.locator('#findList [aria-selected=true]')).toHaveAttribute('data-note','n2');
    await input.press('Escape');
    await input.evaluate(el=>el.setSelectionRange(0,1));
    const before=await w.evaluate(()=>[$('#canvas').scrollLeft,$('#canvas').scrollTop,boardZoom()]);
    await w.locator('#findAround').click();
    await expect(w.locator('#board .note')).toHaveCount(5);
    await expect(w.locator('#board [data-id=n5],#board [data-id=n6]')).toHaveCount(0);
    await shot(w,'nearby');
    await w.locator('#board [data-id=n0] .link-count').click();
    await w.locator('#linkNavigator button').first().click();
    await expect(w.locator('.link-destination')).toHaveAttribute('data-id','n1');
    await expect(input).toHaveValue('湖边');
    await w.evaluate(()=>{applyBoardZoomRatio(.65);$('#canvas').scrollLeft=227});
    await w.keyboard.press('Escape');
    await expect(w.locator('#board .note')).toHaveCount(3);
    expect(await w.evaluate(()=>[$('#canvas').scrollLeft,$('#canvas').scrollTop,boardZoom()])).toEqual(before);
    expect(await input.evaluate(el=>[el.selectionStart,el.selectionEnd])).toEqual([0,1]);
    await input.fill('渡船');
    await expect(w.locator('.find-away')).toBeVisible();
    await shot(w,'far');
    await w.locator('.find-away button').click();
    await expect(w.locator('#board [data-id=n4]')).toBeInViewport();
    await input.press('Escape');
    await expect(input).toHaveValue('渡船');
    expect(errors).toEqual([]);
  }finally{await closeApp(ctx);}
});

test('141 smart zoom and named views through restart',async()=>{
  let ctx=await openApp({seed:fixture()});
  try{
    let w=ctx.win;
    await size(ctx,1180,720);
    await w.evaluate(()=>setFilter('group','lake'));
    const coords=()=>w.evaluate(()=>state.notes.map(n=>[n.id,n.w,n.h,n.x,n.y,n.content,n.positionAll]));
    const orig=await coords();
    const zoom=z=>w.evaluate(z=>applyBoardZoomRatio(z),z);
    const preview='#board [data-id=n0] .zoom-preview';
    const edit=w.locator('#board [data-id=n0] .note-content');
    await edit.click();
    await w.keyboard.press('Control+a');
    const range=await w.evaluate(()=>getSelection().toString());
    expect(range.length).toBeGreaterThan(0);
    await zoom(.79);
    await expect(edit).toBeFocused();
    expect(await w.evaluate(()=>getSelection().toString())).toBe(range);
    await w.mouse.click(685,580);
    await expect(w.locator(preview)).toBeVisible();
    for(const ratio of [.8,.79,.8,.65,.5,.49,.35,.25,.24,.17]){
      await zoom(ratio);
      await expect(w.locator('#board')).toHaveAttribute('data-density',ratio>=.8?'':ratio>=.5?'summary':ratio>=.25?'group':'dot');
      if(ratio===.65)await expect(w.locator('#board [data-id=n2] .zoom-preview .memo-drawing')).toBeVisible();
      if([.65,.35,.17].includes(ratio))await shot(w,'zoom-'+Math.round(ratio*100));
    }
    await w.locator(preview).click();
    await expect(w.locator('#zoomLabel')).toHaveText('100%');
    await expect(w.locator('#board [data-id=n0] .note-title')).toBeFocused();
    expect(await coords()).toEqual(orig);
    async function overview(){
      await w.locator('#ctExpand').click();
      await w.locator('#btnOverview').click();
      await expect(w.locator('#boardOverview')).toBeVisible();
    }
    async function nameView(name){
      await w.locator('#markAdd').click();
      await w.locator('#pmInput').fill(name);
      await w.locator('#pmOk').click();
      await expect(w.locator('#markList')).toContainText(name);
    }
    await overview();
    await nameView('出发准备');
    await w.locator('#overviewClose').click();
    await zoom(.72);
    await w.evaluate(()=>$('#canvas').scrollTo(520,0));
    const view=()=>w.evaluate(()=>[boardZoom(),$('#canvas').scrollLeft,$('#canvas').scrollTop]);
    const target=await view();
    expect(target[1]).toBeGreaterThan(200);
    await overview();
    await nameView('渡口');
    await w.locator('#markList>div').last().locator('button').nth(1).click();
    await w.locator('#pmInput').fill('渡口与木桥');
    await w.locator('#pmOk').click();
    await shot(w,'bookmarks');
    await w.locator('#markList>div').first().locator('button').first().click();
    await expect(w.locator('#zoomLabel')).toHaveText('100%');
    await overview();
    await shot(w,'map-full');
    await w.locator('#overviewClose').click();
    await w.evaluate(()=>setFilter('group','all'));
    await overview();
    await expect(w.locator('#markList>div')).toHaveCount(0);
    await w.locator('#overviewClose').click();
    await w.evaluate(()=>{setFilter('group','lake');workspaceMemory.flush();return saveNow()});
    await quitKeepData(ctx.electronApp);
    ctx=await openApp({userDataDir:ctx.userDataDir});w=ctx.win;
    await size(ctx,1180,720);
    await expect(w.locator('#workspaceTitle')).toHaveText('周末出行');
    await overview();
    await w.getByRole('button',{name:/^渡口与木桥/}).click();
    expect(await view()).toEqual(target);
    expect(await coords()).toEqual(orig);
    await overview();
    await w.locator('#markList>div').last().locator('button').last().click();
    await w.locator('#cmCancel').click();
    await expect(w.locator('#markList>div')).toHaveCount(2);
    await w.locator('#markList>div').last().locator('button').last().click();
    await w.locator('#cmOk').click();
    await expect(w.locator('#markList>div')).toHaveCount(1);
  }finally{await closeApp(ctx);}
});

test('141 dark narrow keyboard, recent notes, empty state and IME',async()=>{
  const data=fixture();
  Object.assign(data.settings,{appearanceMode:'dark',language:'en',glass:true});
  const ctx=await openApp({seed:data});
  const w=ctx.win,input=w.locator('#searchInput');
  try{
    await size(ctx,640,420);
    await w.emulateMedia({reducedMotion:'reduce'});
    await w.keyboard.press('Control+k');
    await expect(input).toBeFocused();
    await expect(w.locator('#findPop')).toBeHidden();
    await input.fill('湖边');
    await input.dispatchEvent('compositionstart');
    await input.press('ArrowDown');
    await input.dispatchEvent('keydown',{key:'Enter',isComposing:true});
    await expect(w.locator('#findPop')).toBeHidden();
    await expect(w.locator('#btnLinkBack')).toBeHidden();
    await input.dispatchEvent('compositionend');
    await shot(w,'compact');
    await input.press('ArrowDown');
    await expect(w.locator('#findPaper')).toBeHidden();
    await shot(w,'dark');
    await input.press('ArrowDown');
    await input.press('Enter');
    await expect(w.locator('.link-destination')).toHaveAttribute('data-id','n2');
    await input.press('Escape');
    await w.locator('#btnRecentNotes').click();
    await expect(w.locator('#findPop')).toBeVisible();
    await expect(input).toHaveValue('湖边');
    await input.press('Escape');
    await input.fill('没有这个词');
    await input.press('ArrowDown');
    await expect(w.locator('#findNone')).toBeVisible();
    await input.fill('骑行');
    await expect(w.locator('.find-item')).toHaveCount(1);
    await w.mouse.click(590,394);
    await expect(w.locator('#findPop')).toBeHidden();
    await expect(input).toHaveValue('骑行');
  }finally{await closeApp(ctx);}
});

test('141 neighbours stay inside scope, bulk operations and recent jumps return safely',async()=>{
  const data=fixture();
  data.notes[1].updatedAt=Date.now()+200;
  data.notes[0].links.push({targetId:'n5',label:'归档'},{targetId:'n6',label:'跨组'});
  const ctx=await openApp({seed:data});
  const w=ctx.win, input=w.locator('#searchInput');
  try{
    await size(ctx);
    await w.evaluate(()=>setFilter('group','lake'));
    await input.fill('湖边');
    await w.locator('#btnRecentNotes').click();
    await expect(w.locator('.find-item').first()).toHaveAttribute('data-note','n1');
    await w.locator('#findOpen').click();
    await expect(w.locator('.link-destination')).toHaveAttribute('data-id','n1');
    await expect(input).toHaveValue('');
    await w.keyboard.press('Escape');
    await expect(input).toHaveValue('湖边');
    await w.locator('#findAround').click();
    await expect(w.locator('#board [data-id=n0] .link-count')).toHaveText('2');
    await w.locator('#btnBatchToggle').click();
    await expect(w.locator('#board .note')).toHaveCount(3);
    await w.evaluate(()=>selectAllVisible());
    expect(await w.evaluate(()=>Array.from(selectedNotes).sort())).toEqual(['n0','n2','n4']);
    await w.locator('#btnBatchExit').click();
    await input.fill('灵感');
    await expect(w.locator('#btnFindElsewhere')).toBeVisible();
    await w.locator('#btnFindElsewhere').click();
    await expect(w.locator('#board .note')).toHaveCount(1);
    await expect(input).toHaveValue('灵感');
  }finally{await closeApp(ctx);}
});

test('141 zoom via wheel and toolbar keeps cursor anchor, edits and thumbnail navigation',async()=>{
  const ctx=await openApp({seed:fixture()});
  const w=ctx.win;
  try{
    await size(ctx);
    await w.evaluate(()=>{$('#canvas').scrollLeft=450;});
    const anchor=()=>w.evaluate(()=>(770-$('#board').getBoundingClientRect().left)/boardZoom());
    const start=await anchor();
    await w.mouse.move(770,610);
    await w.keyboard.down('Control');
    try{
      for(const percent of [90,80,70]){
        await w.mouse.wheel(0,116);
        await expect(w.locator('#zoomLabel')).toHaveText(percent+'%');
      }
    }finally{await w.keyboard.up('Control');}
    expect(Math.abs(await anchor()-start)).toBeLessThan(3);
    const card=w.locator('#board .note[data-id=n2]');
    await card.locator('.zoom-preview').click();
    await expect(card.locator('.note-title')).toBeFocused();
    const editor=card.locator('.note-content');
    await editor.fill('湖畔的新计划');
    await w.keyboard.press('Control+a');
    await w.locator('#ctExpand').click();
    for(let i=0;i<3;i++)await w.locator('#btnZoomOut').click();
    await expect(editor).toBeFocused();
    expect(await w.evaluate(()=>getSelection().toString())).toBe('湖畔的新计划');
    await w.locator('#searchInput').focus();
    await expect(card.locator('.zoom-preview')).toContainText('湖畔的新计划');
    await expect(w.locator('#zoomLabel')).toHaveText('70%');
  }finally{await closeApp(ctx);}
});
