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
test('141 contextual empty states',async()=>{
 const seed=fixture();seed.groups=[{id:'lake',name:'湖边笔记',color:'#199868'}];
 const ctx=await openApp({seed});const w=ctx.win;
 try{
  await size(ctx);
  await w.locator('#searchInput').fill('野外露营');
  await expect(w.locator('#btnClearFilters')).toHaveText('清除搜索');
  await shot(w,'search');
  await w.locator('#btnClearFilters').click();
  await w.locator('#btnArchiveFilter').click();
  await expect(w.locator('#emptyTitle')).toHaveText('归档里还没有便签');
  await shot(w,'archive');
  await w.locator('#btnClearFilters').click();
  await w.evaluate(()=>setFilter('group','lake'));
  await shot(w,'group');
  await w.locator('#searchInput').fill('没有这张便签');
  await w.locator('#btnClearFilters').click();
  await expect(w.locator('#workspaceTitle')).toHaveText('湖边笔记');
  await w.locator('#btnEmptyCreate').click();
  await expect(w.locator('#board .note')).toHaveCount(1);
  expect(await w.evaluate(()=>state.notes.at(-1).groupId)).toBe('lake');
 }finally{await closeApp(ctx)}
});
test('141 layout follows zoom and scroll, no phantom card, Escape restores editor geometry',async()=>{
 const data=fixture();data.notes[3].positionAll={x:1600,y:950};
 const ctx=await openApp({seed:data});const w=ctx.win;
 try{
  await size(ctx);
  await batch(w);
  const snap=()=>w.evaluate(()=>JSON.stringify([state.notes,UndoHistory.stacks().undoStack.length]));
  const before=await snap();
  await w.locator('#btnFine').click();
  await w.locator('[data-op=top]').click();
  await expect(w.locator('.note.selected')).toHaveCount(3);
  await expect(w.locator('[data-layout=target]')).toHaveCount(2);
  const canvas=w.locator('#canvas');
  await w.mouse.move(653,555);
  await w.mouse.wheel(0,100);
  await expect(canvas).toHaveClass(/scroll-moving/);
  await w.keyboard.down('Control');
  try{await w.mouse.wheel(0,115)}finally{await w.keyboard.up('Control')}
  await expect(w.locator('#zoomLabel')).toHaveText('90%');
  await expect(w.locator('#finePanel')).toBeVisible();
  await size(ctx,820,620);
  await canvas.evaluate(c=>c.scrollTo(84,0));
  await expect.poll(()=>w.evaluate(()=>new Set([...document.querySelectorAll('.note.selected')].map(e=>e.getBoundingClientRect().top)).size)).toBe(1);
  expect(await w.evaluate(()=>$('#finePanel').getBoundingClientRect().top>=$('#canvas').getBoundingClientRect().bottom)).toBe(true);
  await shot(w,'zoom-layout');
  await w.keyboard.press('Escape');
  expect(await snap()).toBe(before);
  await expect(w.locator('[data-layout]')).toHaveCount(0);
  await expect(w.locator('.note.selected')).toHaveCount(3);
  const rect=await canvas.boundingBox();
  await w.mouse.move(rect.x+rect.width-7,rect.y+50);
  await expect(canvas).toHaveClass(/scroll-near/);
  await w.mouse.move(50,21);
  await expect(canvas).not.toHaveClass(/scroll-near|scroll-moving/);
 }finally{await closeApp(ctx)}
});