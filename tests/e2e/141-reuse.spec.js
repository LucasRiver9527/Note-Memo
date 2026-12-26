const {test,expect}=require('@playwright/test');
const {fs,path,openApp,closeApp,quitKeepData,v128Note,EXPECTED_VERSION}=require('./app-fixture');
function fixture(){
 const notes=[
 ['湖畔骑行','周六下午，沿湖慢慢骑。',24,26,'#b6f4dc'],
 ['行前准备','相机、雨衣和水。',332,66,'#ffeaac'],
 ['蓝调时刻','日落后再等十分钟。',651,34,'#cee6ff'],
 ['周日整理','挑出三张照片，写一段手记。',24,382,'#eadbff']
 ].map(([title,content,x,y,color],i)=>({...v128Note('p'+i,x,y,i+1),title,content,color,w:260,h:182+i*14}));
 return {notes,groups:[],trash:[],settings:{lastSeenVersion:EXPECTED_VERSION,viewMode:'board',sortMode:'custom',noteOrder:notes.map(n=>n.id)}};
}
async function shot(w,name){
 await w.evaluate(()=>document.fonts.ready);
 await w.screenshot({path:test.info().outputPath(name+'.png'),animations:'disabled',scale:'css'});
}
async function size(ctx,width=1280,height=800){
 await ctx.electronApp.evaluate(({BrowserWindow},[w,h])=>BrowserWindow.getAllWindows().find(n=>n.webContents.getURL().includes('index.html')).setSize(w,h),[width,height]);
 await expect.poll(()=>ctx.win.evaluate(()=>innerWidth)).toBe(width);
}
async function capture(ctx){
 await ctx.win.evaluate(()=>window.api.openQuickCapture());
 const get=()=>ctx.electronApp.windows().find(w=>w.url().endsWith('quick-capture.html'));
 await expect.poll(()=>!!get()).toBe(true);
 const q=get();await expect(q.locator('#swatches button').first()).toBeVisible();return q;
}
async function batch(w){
 await w.locator('#btnBatchToggle').click();
 for(const id of ['p0','p1','p2'])await w.locator('[data-id='+id+'].note').click();
}
test('141 templates and quick capture',async()=>{
 const ctx=await openApp({seed:fixture()});const w=ctx.win;
 try{
  await size(ctx);await w.locator('#btnTemplates').click();await shot(w,'templates');
  await w.getByRole('button',{name:'会议记录',exact:true}).click();
  await expect(w.locator('#board .note')).toHaveCount(5);
  await w.locator('#searchInput').fill('骑行');
  const q=await capture(ctx);
  await q.locator('#mode').selectOption('t:project');
  await q.locator('#content').fill('周四出第一版。');
  await shot(q,'quick');
  await q.locator('#again').click();
  await expect(q.locator('#content')).toHaveValue('');
  await expect(q.locator('#content')).toBeFocused();
  expect(await w.evaluate(()=>state.notes.at(-1).content)).toMatch(/里程碑[\s\S]*周四/);
  await q.locator('#mode').selectOption('todo');
  await q.locator('#content').fill('带水\n[x] 查天气');
  await q.keyboard.press('Control+Shift+Enter');
  await expect(q.locator('#content')).toHaveValue('');
  expect(await w.evaluate(()=>state.notes.at(-1).items.map(i=>i.done))).toEqual([false,true]);
  await expect(w.locator('#searchInput')).toHaveValue('骑行');
 }finally{await closeApp(ctx)}
});
test('141 layout preview, cancel and undo',async()=>{
 const ctx=await openApp({seed:fixture()});const w=ctx.win;
 try{
   await size(ctx);await batch(w);
   const geometry=()=>w.evaluate(()=>state.notes.map(n=>[n.positionAll.x,n.positionAll.y,n.w,n.h,n.x,n.y]));
   const before=await geometry();
   await w.locator('#btnFine').click();
   await w.locator('#btnFine').click();await expect(w.locator('#finePanel')).toBeHidden();
   await w.locator('#btnFine').click();await w.locator('[data-op=top]').click();
   await expect(w.locator('.note[data-layout=target]')).toHaveCount(2);
   await expect(w.locator('.note[data-layout=anchor]')).toHaveCount(1);
   const tops=await w.locator('.note.selected').evaluateAll(cards=>cards.map(c=>c.getBoundingClientRect().top));
   expect(new Set(tops).size).toBe(1);
   await shot(w,'layout');
   expect(await geometry()).toEqual(before);
   await w.keyboard.press('Escape');await expect(w.locator('[data-layout]')).toHaveCount(0);
   expect(await geometry()).toEqual(before);
   await w.locator('#btnFine').click();
   await w.locator('[data-op=left]').click();
   await expect(w.locator('#applyLayout')).toBeEnabled();
   await expect(w.locator('#finePanel output')).toContainText('已绕开未选便签 (24, 382)');
   await w.locator('[data-op=top]').click();
   await w.locator('#applyLayout').click();
   const after=await geometry();
   expect(after.slice(0,3).map(r=>r[1])).toEqual([26,26,26]);
   expect(after[3]).toEqual(before[3]);
   await w.keyboard.press('Control+z');
   expect(await geometry()).toEqual(before);
 }finally{await closeApp(ctx)}
});
test('141 photo copy, independent editing, template retention and restart',async()=>{
 const seed=fixture();seed.notes=seed.notes.slice(0,1);
 Object.assign(seed.notes[0],{w:320,h:294,reminder:{enabled:true,time:Date.now()+86400000},links:[{targetId:'ghost',label:'skip'}],
   inkLayout:'paper',ink:[{tool:'pen',width:3,color:'#107256',points:[[24,242],[92,240],[116,244],[168,240]]}]});
 let ctx=await openApp({seed});let w=ctx.win;
 try{
   await size(ctx);
   w.setDefaultTimeout(3500);
   const url=await w.evaluate(async()=>{
     const canvas=document.createElement('canvas');canvas.width=640;canvas.height=240;
     const g=canvas.getContext('2d');
     const sky=g.createLinearGradient(0,0,0,190);
     sky.addColorStop(0,'#80b6d2');sky.addColorStop(1,'#ffe2a9');
     g.fillStyle=sky;g.fillRect(0,0,640,240);
     g.fillStyle='#fffbdd';g.beginPath();g.arc(425,91,39,0,Math.PI*2);g.fill();
     for (const [i,c] of ['#6896aa','#386884','#22485e'].entries()){
       g.fillStyle=c;g.beginPath();g.moveTo(0,185);
       for(let j=0;j<=640;j++)g.lineTo(j,91+28*i+32*Math.sin(j/79+i*2)+7*Math.sin(j/21+i));
       g.lineTo(640,195);g.lineTo(0,195);g.fill();
     }
     g.fillStyle='#8ebaba';g.fillRect(0,185,640,60);
     const img=await window.api.saveNoteImage(canvas.toDataURL());
     const n=state.notes[0];
     n.images=[{id:'lake',src:img.url,w:218}];n.boardCover={id:'lake',x:50,y:50,height:43};
     n.content='[[img:lake]]**周六下午**，沿湖慢慢骑。';
     await saveNow();renderAll();return img.url;
   });
   const bytes=await fs.readFile(path.join(ctx.userDataDir,'images',path.basename(url)));
   const original=w.locator('.note[data-id=p0]');
   await original.locator('.note-content').click({button:'right',position:{x:15,y:10}});
   await w.locator('.ctx-menu .cm-disclosure',{hasText:'便签'}).click();
   await shot(w,'submenu');
   await w.locator('.cm-submenu:visible button',{hasText:'存为模板'}).click();
   await w.locator('#pmInput').fill('骑行手记');await w.locator('#pmOk').click();
   await original.locator('.note-title').focus();
   await w.keyboard.press('Control+d');
   await expect(w.locator('.note .board-cover img')).toHaveCount(2);
   const id=await w.evaluate(()=>state.notes.at(-1).id);
   const dup=w.locator('.note[data-id="'+id+'"]');
   await expect(dup.locator('.canvas-ink path')).toHaveCount(1);
   await expect(dup.locator('.board-cover img')).toHaveJSProperty('naturalWidth',640);
   expect(await w.evaluate(()=>{const [a,b]=state.notes;return b.images[0]!==a.images[0]&&b.ink[0]!==a.ink[0]&&a.content===b.content&&!b.desktopPin&&!b.reminder&&!b.links?.length})).toBe(true);
   await w.keyboard.press('Control+z');await expect(dup).toHaveCount(0);
   await w.locator('#btnRedo').click();await expect(dup).toHaveCount(1);
   await dup.locator('.note-title').fill('沿湖的第二天');
   await dup.locator('.note-content').focus();await w.keyboard.press('Control+End');
   await w.keyboard.insertText(' 去看落日。');
   await w.mouse.click(1010,620);
   await expect(original.locator('.note-content')).not.toContainText('去看落日');
   await expect(dup.locator('.note-content')).toContainText('去看落日');
   await shot(w,'independent');
   await w.locator('#btnTemplates').click();await shot(w,'copies');
   await w.getByRole('button',{name:'骑行手记',exact:true}).click();
   await expect(w.locator('.note .board-cover img')).toHaveCount(3);
   const current=w.locator('.note[data-id="'+id+'"]');
   await current.locator('.note-content').focus();
   await current.locator('.inline-img').hover();
   await current.locator('.img-del').click();
   await expect(current.locator('.board-cover')).toHaveCount(0);
   await w.locator('#btnUndo').click();
   await expect(current.locator('.board-cover img')).toHaveJSProperty('naturalWidth',640);
   await w.locator('#btnRedo').click();
   await expect(current.locator('.board-cover')).toHaveCount(0);
   await expect(original.locator('.board-cover img')).toHaveJSProperty('naturalWidth',640);
   await w.evaluate(()=>saveNow());
   await quitKeepData(ctx.electronApp);ctx=await openApp({userDataDir:ctx.userDataDir});w=ctx.win;
   await expect(w.locator('.note .board-cover img')).toHaveCount(2);
   expect(await w.evaluate(()=>state.notes.map(n=>n.content.includes('去看落日')))).toEqual([false,true,false]);
   // Remove each live reference, then rotate the fallback. Only the template still uses this file.
   await w.evaluate(async()=>{for(const n of state.notes)n.content='';await saveNow();state.notes[0].title='rotate';await saveNow();renderAll()});
   expect(await w.evaluate(()=>state.notes.every(n=>!n.images.length))).toBe(true);
   expect(await w.evaluate(()=>window.api.cleanupOrphanMedia())).toMatchObject({ok:true,freedCount:0});
   expect(await fs.readFile(path.join(ctx.userDataDir,'images',path.basename(url)))).toEqual(bytes);
   await w.locator('#btnTemplates').click();
   await w.getByRole('button',{name:'骑行手记',exact:true}).click();
   await expect(w.locator('.note .board-cover img')).toHaveJSProperty('naturalWidth',640);
   const q=await capture(ctx);
   await q.locator('#mode').selectOption({label:'骑行手记'});
   await q.locator('#content').fill('第二次出发');
   await q.keyboard.press('Control+Enter');
   await expect(w.locator('.note .board-cover img')).toHaveCount(2);
   expect(await w.evaluate(()=>state.notes.at(-1).content.endsWith('第二次出发'))).toBe(true);
   await w.locator('#btnTemplates').click();
   await w.locator('#templatePicker .reuse-row button+button').click();
   await w.locator('#cmOk').click();
   await expect.poll(()=>w.evaluate(()=>state.settings.noteTemplates.length)).toBe(0);
   await expect(w.locator('.note .board-cover img')).toHaveCount(2);
 }finally{await closeApp(ctx)}
});
test('141 resize handle, guides, cancel, fit and keyboard',async()=>{
 const ctx=await openApp({seed:fixture()});const w=ctx.win;
 try{
   await size(ctx);
   const card=w.locator('.note[data-id=p0]'), grip=card.locator('.resize-handle');
   const dims=()=>w.evaluate(()=>[state.notes[0].w,state.notes[0].h]);
   await card.hover();await grip.focus();await grip.press('Shift+ArrowRight');
   expect(await dims()).toEqual([270,182]);
   const r=await grip.boundingBox();
   await w.mouse.move(r.x+16,r.y+16);await w.mouse.down();
   await w.mouse.move(r.x+6,r.y+44,{steps:6});
   await expect(w.locator('.size-guides i')).toHaveCount(4);
   await shot(w,'guides');
   await w.keyboard.press('Escape');await w.mouse.up();
   expect(await dims()).toEqual([270,182]);
   await grip.dblclick();expect((await dims())[1]).toBeLessThan(182);
   await w.locator('#btnUndo').click();expect(await dims()).toEqual([270,182]);
   await w.locator('#btnUndo').click();expect(await dims()).toEqual([260,182]);
 }finally{await closeApp(ctx)}
});
test('141 append checks target and refuses stale content',async()=>{
 const ctx=await openApp({seed:fixture()});const w=ctx.win;
 try{
   const q=await capture(ctx);
   await q.locator('#mode').selectOption('append');
   await q.locator('#target').selectOption({index:1});
   await q.locator('#content').fill('顺路买水');
   await shot(q,'append');
   await q.locator('#again').click();await expect(q.locator('#content')).toHaveValue('');
   expect(await w.evaluate(()=>state.notes.filter(n=>n.content.endsWith('顺路买水')).length)).toBe(1);
   await q.locator('#mode').selectOption('append');
   await q.locator('#target').selectOption({index:1});
   await q.locator('#content').fill('冲突草稿');
   await w.evaluate(()=>{const n=state.notes.find(n=>n.content.endsWith('顺路买水'));n.content='来自其他窗口';n.updatedAt++;renderAll()});
   await q.locator('#save').click();
   await expect(q.locator('#status')).toContainText('目标已变更');
   await expect(q.locator('#content')).toHaveValue('冲突草稿');
   expect(await w.evaluate(()=>state.notes.some(n=>n.content==='来自其他窗口'))).toBe(true);
 }finally{await closeApp(ctx)}
});
test('141 append preserves locked and pinned targets, retry is idempotent',async()=>{
 const ctx=await openApp({seed:fixture()});const w=ctx.win;
 try{
  const q=await capture(ctx);
  await q.locator('#mode').selectOption('append');
  await q.locator('#target').selectOption({index:1});
  await q.locator('#content').fill('补充内容');
  await w.evaluate(()=>toggleContentLock(state.notes[0]));
  await q.locator('#save').click();
  await expect(q.locator('#status')).toContainText('目标已变更');
  await expect(q.locator('#content')).toHaveValue('补充内容');
  await expect(q.locator('#target option')).toHaveCount(4);
  await q.locator('#target').selectOption({index:1});
  expect(await w.evaluate(()=>pinNoteToDesktop(state.notes[1]))).toBe(true);
  await q.locator('#save').click();
  await expect(q.locator('#status')).toContainText('目标已变更');
  await expect(q.locator('#target option')).toHaveCount(3);
  expect(await w.evaluate(()=>state.notes.some(n=>n.content.includes('补充内容')))).toBe(false);
  await q.locator('#target').selectOption({index:1});
  await ctx.electronApp.evaluate(({ipcMain})=>{
   globalThis.previousSave=ipcMain._invokeHandlers.get('data:save');
   ipcMain.removeHandler('data:save');ipcMain.handle('data:save',()=>{throw Error('synthetic failure')});
  });
  await q.locator('#save').click();
  await expect(q.locator('#status')).toContainText('保存失败');
  await ctx.electronApp.evaluate(({ipcMain})=>{
   ipcMain.removeHandler('data:save');ipcMain.handle('data:save',globalThis.previousSave);
  });
  await q.locator('#again').click();
  await expect(q.locator('#content')).toHaveValue('');
  const disk=JSON.parse(await fs.readFile(path.join(ctx.userDataDir,'notes-data.json'),'utf8'));
  expect(disk.notes.map(n=>n.content).join('').split('补充内容')).toHaveLength(2);
  await q.keyboard.press('Escape');
  await w.locator('#btnUndo').click();
  expect(await w.evaluate(()=>state.notes.some(n=>n.content.includes('补充内容')))).toBe(false);
 }finally{await closeApp(ctx)}
});
test('141 dark narrow templates, keyboard, task copies and hidden obstacles',async()=>{
 const seed=fixture();
 Object.assign(seed.settings,{appearanceMode:'dark',language:'en',fontSize:17});
 seed.notes[0].type='todo';seed.notes[0].items=[{text:'步行',id:'task',done:true,plannedDay:'2026-12-29'}];
 seed.notes[0].links=[{targetId:'p1',label:'行前'}];
 const ctx=await openApp({seed});const w=ctx.win;
 try{
  await size(ctx,640,480);
  await w.emulateMedia({reducedMotion:'reduce'});
  await w.locator('#btnAdd').press('ArrowDown');
  await expect(w.locator('#templatePicker')).toBeVisible();
  await w.keyboard.press('ArrowDown');
  await expect(w.getByRole('button',{name:'Shopping list'})).toBeFocused();
  await shot(w,'narrow');
  await w.keyboard.press('Escape');
  const source=w.locator('.note[data-id=p0]');
  await w.evaluate(()=>{state.settings.shortcuts={bold:'CommandOrControl+D'}});
  await source.locator('.note-title').press('Control+d');
  await expect(w.locator('#board .note')).toHaveCount(4);
  await w.evaluate(()=>{state.settings.shortcuts={}});
  await source.locator('.note-title').press('Control+d');
  await expect(w.locator('#board .note')).toHaveCount(5);
  expect(await w.evaluate(()=>{const a=state.notes[0],b=state.notes.at(-1);
    return !b.links && a.links.length===1 && b.items[0].id!==a.items[0].id && b.items[0].done && b.items[0].plannedDay===a.items[0].plannedDay;
  })).toBe(true);
  await w.locator('.note').last().locator('.todo-item input[type=checkbox]').click();
  expect(await w.evaluate(()=>state.notes[0].items[0].done && !state.notes.at(-1).items[0].done)).toBe(true);
  await w.evaluate(()=>{const [a,b,c]=state.notes;a.title=b.title='shared';
   b.positionAll={x:340,y:245};c.positionAll={x:340,y:32};renderAll()});
  await w.locator('#searchInput').fill('shared');
  await w.locator('#btnBatchToggle').click();
  await w.locator('#btnBatchSelectAll').click();
  await w.locator('#btnFine').click();
  await w.locator('[data-op=top]').click();
  await expect(w.locator('#applyLayout')).toBeEnabled();
  await expect(w.locator('#finePanel output')).toContainText('hidden note');
  const before=await w.evaluate(()=>state.notes.slice(2).map(n=>JSON.stringify(n)));
  await shot(w,'blocked');
  expect(await w.evaluate(()=>['#finePanel','#batchBar'].every(sel=>{
   const e=$(sel),r=e.getBoundingClientRect();return r.left>=0 && r.right<=innerWidth && r.bottom<=innerHeight && e.scrollWidth<=e.clientWidth+1;
  }))).toBe(true);
  await w.locator('#applyLayout').click();
  expect(await w.evaluate(()=>state.notes.slice(2).map(n=>JSON.stringify(n)))).toEqual(before);
  expect(await w.evaluate(()=>state.notes[1].positionAll.x)).toBeGreaterThanOrEqual(600);
 }finally{await closeApp(ctx)}
});
test('141 template to quick capture, duplicate, edit, align and undo across restart', async()=>{
 const seed=fixture();
 seed.notes=[];seed.settings.noteOrder=[];
 let ctx=await openApp({seed});let w=ctx.win;
 try{
  await size(ctx);
  const q=await capture(ctx);
  await q.locator('#mode').selectOption('t:meeting');
  await q.locator('#content').fill('周五复盘');
  await q.keyboard.press('Control+Enter');
  await expect(w.locator('.note')).toHaveCount(1);
  const original=w.locator('.note').first();
  await original.locator('.note-title').click({button:'right'});
  await w.locator('.ctx-menu .cm-disclosure',{hasText:'便签'}).click();
  await w.locator('.cm-submenu:visible button',{hasText:'复制整张'}).click();
  await expect(w.locator('.note')).toHaveCount(2);
  const copy=w.locator('.note').last();
  await copy.locator('.note-title').fill('执行安排');
  await copy.locator('.resize-handle').press('Shift+ArrowDown');
  await w.locator('#btnBatchToggle').click();await w.locator('#btnBatchSelectAll').click();
  await w.locator('#btnFine').click();await w.locator('[data-op=bottom]').click();
  await w.locator('#applyLayout').click();
  const measure=()=>w.evaluate(()=>state.notes.map(n=>n.positionAll.y+n.h));
  const aligned=await measure();expect(aligned[0]).toBe(aligned[1]);
  await w.locator('#btnUndo').click();
  const restored=await measure();expect(restored[1]-restored[0]).toBe(10);
  await w.evaluate(()=>saveNow());await quitKeepData(ctx.electronApp);
  ctx=await openApp({userDataDir:ctx.userDataDir});w=ctx.win;
  expect(await measure()).toEqual(restored);
  expect(await w.evaluate(()=>state.notes.map(n=>n.title))).toEqual(['会议记录','执行安排']);
 }finally{await closeApp(ctx)}
});
