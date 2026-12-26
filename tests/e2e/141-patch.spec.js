const {test,expect}=require('@playwright/test');
const {openApp,closeApp,v128Note,EXPECTED_VERSION,ux01ReadData}=require('./app-fixture');
function seed(dark=false){
 const notes=[
  ['环湖骑行','周六下午，沿湖慢慢骑。',32,92,'#b6f4dc'],
  ['补给清单','带水、相机和雨衣。',353,68,'#ffeaac'],
  ['蓝调时刻','日落前等十分钟。',36,324,'#cee6ff'],
  ['湖边手记','挑出三张照片，写一段手记。',362,352,'#eadbff']
 ].map(([title,content,x,y,color],i)=>({...v128Note('p'+i,x,y,i+1),groupId:'lake',title,content,color,w:214,h:166,positionAll:{x,y}}));
 return {notes,groups:[{id:'lake',name:'周末骑行',color:'#17aa80'}],trash:[],settings:{appearanceMode:dark?'dark':'light',lastSeenVersion:EXPECTED_VERSION,viewMode:'board',sortMode:'custom',noteOrder:notes.map(n=>n.id)}};
}
async function start(data,width=1280,height=800){
 const ctx=await openApp({seed:data,executablePath:process.env.MYNOTES_PATCH_EXE});
 await ctx.electronApp.evaluate(({BrowserWindow},size)=>BrowserWindow.getAllWindows().find(n=>n.webContents.getURL().includes('index.html')).setSize(...size),[width,height]);
 await expect.poll(()=>ctx.win.evaluate(()=>innerWidth)).toBe(width);
 return ctx;
}
async function shot(w,name){
 await w.evaluate(()=>document.fonts.ready);
 await w.screenshot({path:test.info().outputPath(name+'.png'),scale:'css',animations:'disabled'});
}
async function selectAll(w){
 for(const id of ['btnBatchToggle','btnBatchSelectAll','btnFine'])await w.locator('#'+id).click();
}
test('patch: align a two-row selection, cancel and undo',async()=>{
 const ctx=await start(seed()),w=ctx.win;
 try{
  const geom=()=>w.evaluate(()=>state.notes.map(n=>[n.positionAll,n.x,n.y,n.w,n.h,n.content]));
  const original=await geom();
  await selectAll(w);
  await w.locator('[data-op=top]').click();
  await shot(w,'align');
  await expect(w.locator('#finePanel output')).toContainText('错开');
  expect(await geom()).toEqual(original);
  await w.keyboard.press('Escape');
  expect(await geom()).toEqual(original);
  await w.locator('#btnFine').click();
  await w.locator('[data-op=top]').click();
  await w.locator('#applyLayout').click();
  const arranged=await geom();
  const row=arranged.map(r=>r[0]).sort((a,b)=>a.x-b.x);
  expect(row.every((p,i)=>p.y===68 && (!i||p.x>=row[i-1].x+214))).toBe(true);
  await w.keyboard.press('Control+z');
  expect(await geom()).toEqual(original);
  await w.keyboard.press('Control+Shift+z');
  expect(await geom()).toEqual(arranged);
 }finally{await closeApp(ctx)}
});
test('patch: group destination and desktop recall',async()=>{
 const ctx=await start(seed()),w=ctx.win;
 try{
  await w.locator('#groupChips .chip').first().click();
  const note=w.locator('.note[data-id=p0]');
  await note.hover();
  await expect(note.locator('.note-tools')).toHaveAttribute('popover','manual');
  await shot(w,'tools');
  await note.locator('.t-group').click();
  await w.mouse.move(5,4);await shot(w,'group');
  await expect(note).toHaveCount(0);
  await expect(w.locator('#toast')).toContainText('未分组');
  await w.locator('.note[data-id=p2] .note-title').fill('保留这次编辑');
  await w.locator('#toast button').click();
  await expect(note).toHaveCount(1);
  expect(await w.evaluate(()=>state.notes[2].title)).toBe('保留这次编辑');
  await note.hover();
  await note.locator('.t-group').press('Enter');
  await expect(note).toHaveCount(0);
  await w.keyboard.press('Control+z');
  await expect(note).toHaveCount(1);
  await note.hover();await note.locator('.t-group').click();
  const second=w.locator('.note[data-id=p1]');
  await second.hover();await second.locator('.t-desktop').click();
  await expect(second).toHaveCount(0);
  await shot(w,'desktop');
  await expect(w.locator('#toast')).toContainText('桌面便签');
  const desktop=()=>ctx.electronApp.windows().find(page=>page.url().includes('note.html'));
  await expect.poll(()=>!!desktop()).toBe(true);
  await ctx.electronApp.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows().find(b=>b.webContents.getURL().includes('note.html')).hide());
  await w.locator('#toast button').click();
  await expect.poll(()=>ctx.electronApp.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows().find(b=>b.webContents.getURL().includes('note.html')).isVisible())).toBe(true);
  await expect(desktop().locator('#dnTitle')).toHaveValue('补给清单');
  await desktop().locator('#dnTitle').fill('沿湖补给');
  await expect(desktop().locator('#writeStatus')).toHaveText('已保存');
  expect((await ux01ReadData(ctx.userDataDir)).notes.find(n=>n.id==='p1').title).toBe('沿湖补给');
  await shot(desktop(),'pinned');
 }finally{await closeApp(ctx)}
});
test('patch: sparse board and disabled history',async()=>{
 const data=seed(true);data.notes[3].positionAll={x:2240,y:1250};
 const ctx=await start(data,900,650),w=ctx.win;
 try{
  await expect(w.locator('#btnQuickArrange')).toHaveClass(/suggest-compact/);
  expect(await w.evaluate(()=>state.notes[3].positionAll.x)).toBe(2240);
  await shot(w,'compact');
  await w.locator('.note-title').first().click({button:'right'});
  await expect(w.locator('.ctx-menu')).toContainText('未开启');
  await shot(w,'menu');
  await w.locator('.ctx-menu').getByText('历史版本').first().click();
  await expect(w.locator('.history-setting input')).toBeEnabled();await shot(w,'history');
  await expect(w.locator('#historyRecording')).toHaveText('未开启');
  expect((await w.evaluate(()=>window.api.listNoteHistory('p0'))).enabled).toBe(false);
  await w.locator('.history-setting input').click();
  await expect(w.locator('#historyRecording')).toHaveText('已开启');
  expect((await w.evaluate(()=>window.api.listNoteHistory('p0'))).entries).toHaveLength(0);
  await w.locator('.history-close').click();
  await w.locator('#btnQuickArrange').click();
  expect(await w.evaluate(()=>state.notes[3].positionAll.x)).not.toBe(2240);
  await w.keyboard.press('Control+z');
  expect(await w.evaluate(()=>state.notes[3].positionAll.x)).toBe(2240);
  await w.getByRole('button',{name:'新增专注计时'}).click();
  await expect(w.locator('.gadget-timer')).toHaveCount(1);
 }finally{await closeApp(ctx)}
});
test('patch: pending edits wait for their own disk acknowledgement, failures retry',async()=>{
 const ctx=await start(seed()), w=ctx.win, app=ctx.electronApp;
 try{
  await app.evaluate(({ipcMain})=>{
    const handler=ipcMain._invokeHandlers.get('data:save');
    ipcMain.removeHandler('data:save');
    globalThis.gates=[];
    ipcMain.handle('data:save',async(...args)=>{
      const accepted=await new Promise(resolve=>globalThis.gates.push(resolve));
      return accepted && handler(...args);
    });
  });
  const title=w.locator('.note[data-id=p0] .note-title'),status=w.locator('#writeStatus');
  const pending=async count=>expect.poll(()=>app.evaluate(()=>globalThis.gates.length)).toBe(count);
  const release=(i,ok)=>app.evaluate((_,args)=>globalThis.gates[args[0]](args[1]),[i,ok]);
  await title.fill('环湖骑行 · 第一稿');
  await pending(1);
  await expect(status).toHaveText('保存中…');
  await shot(w,'saving');
  await title.fill('环湖骑行 · 第二稿');
  await release(0,true);
  await pending(2);
  await expect(status).toHaveText('保存中…');
  expect((await ux01ReadData(ctx.userDataDir)).notes[0].title).toBe('环湖骑行 · 第一稿');
  await release(1,false);
  await expect(status).toHaveText('保存失败');
  await expect(title).toBeFocused();
  await shot(w,'failed');
  await w.locator('#saveWarning button').click();
  await pending(3);await expect(status).toHaveText('保存中…');
  await release(2,true);
  await expect(status).toHaveText('已保存');
  await expect(w.locator('#saveWarning')).toBeHidden();
  expect((await ux01ReadData(ctx.userDataDir)).notes[0].title).toBe('环湖骑行 · 第二稿');
  await shot(w,'saved');
 }finally{await closeApp(ctx)}
});
test('patch: filtered locked obstacle stays put, changed footprint requires a fresh preview',async()=>{
 const data=seed(true);
 data.notes[0].title=data.notes[1].title='城市漫游';
 data.notes[0].contentLocked=true;
 data.notes[1].positionAll={x:352,y:324};
 data.notes[2].positionAll={x:355,y:92};
 data.notes[2].contentLocked=true;
 const ctx=await start(data,680,540),w=ctx.win;
 try{
  await w.locator('#searchInput').fill('城市漫游');
  await expect(w.locator('.note')).toHaveCount(2);
  await selectAll(w);
  const scroll=()=>w.locator('#canvas').evaluate(el=>[el.scrollLeft,el.scrollTop]);
  const startScroll=await scroll();
  await w.locator('[data-op=top]').click();
  await expect(w.locator('#finePanel output')).toContainText('隐藏便签');
  await expect(w.locator('[data-layout=target]')).toBeInViewport();
  await w.keyboard.press('Escape');
  expect(await scroll()).toEqual(startScroll);
  await w.locator('#btnFine').click();
  await w.locator('[data-op=top]').click();
  await shot(w,'hidden');
  const unchanged=()=>w.evaluate(()=>state.notes.map(n=>[n.positionAll,n.content,n.contentLocked]));
  const first=await unchanged();
  await w.evaluate(()=>state.notes[2].positionAll.x+=50);
  const updated=await unchanged();
  await w.locator('#applyLayout').click();
  await expect(w.locator('#finePanel output')).toContainText('布局已变化');
  expect(await unchanged()).toEqual(updated);
  await w.locator('#applyLayout').click();
  const after=await unchanged();
  expect(after[1][0].x).toBeGreaterThanOrEqual(405+214);
  expect(after[0]).toEqual(first[0]);
  expect(after.slice(2)).toEqual(updated.slice(2));
  await w.keyboard.press('Control+z');
  expect(await unchanged()).toEqual(updated);
 }finally{await closeApp(ctx)}
});
test('patch: narrow English header does not move search or cover the controls',async()=>{
 const data=seed(true);Object.assign(data.settings,{language:'en',fontSize:17});
 const ctx=await start(data,640,480),w=ctx.win;
 try{
  const search=w.locator('#searchInput'),box=await search.boundingBox();
  const editor=w.locator('.note[data-id=p0] .note-content');
  const gear=w.locator('#btnSettings'),tools=await gear.boundingBox();
  await editor.fill('Notes by the lake.');
  await expect(w.locator('#writeStatus')).toHaveText('Saved');
  await shot(w,'narrow');
  expect(await search.boundingBox()).toEqual(box);
  expect(await gear.boundingBox()).toEqual(tools);
  expect(tools.x+tools.width).toBeLessThanOrEqual((await w.locator('#btnRecentNotes').boundingBox()).x);
  expect(await w.evaluate(()=>{
   const r=$('#writeStatus').getBoundingClientRect();
   return [...document.querySelectorAll('#titlebar button,.search-box')].every(b=>{
    const box=b.getBoundingClientRect();return !box.width||box.right<=r.left||box.left>=r.right||box.bottom<=r.top||box.top>=r.bottom;
   });
  })).toBe(true);
  expect((await ux01ReadData(ctx.userDataDir)).notes[0].content).toContain('Notes by the lake.');
 }finally{await closeApp(ctx)}
});
