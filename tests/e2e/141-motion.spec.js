const {test,expect} = require('@playwright/test');
const {openApp,closeApp,v128Note,EXPECTED_VERSION} = require('./app-fixture');

function seed(){
  return {
    settings:{lastSeenVersion:EXPECTED_VERSION,viewMode:'board',language:'zh',appearanceMode:'light'},
    groups:['周末骑行','读书笔记','摄影计划','工作清单'].map((name,i)=>({
      id:'g'+i,name,sidebarRank:i,color:['#168562','#8452bf','#de8540','#2787c6'][i]
    })),
    notes:[
      {...v128Note('lake',24,26,1),groupId:'g0',title:'湖畔骑行',content:'周六下午，沿湖慢慢骑。',color:'#b6f4dc',w:260,h:182},
      {...v128Note('pack',332,66,2),groupId:'g0',title:'行前准备',content:'相机、雨衣和水。',color:'#ffeaac',w:260,h:196}
    ],trash:[]
  };
}

test('141 group insertion uses stable slots and cancels without changing order',async({},info)=>{
  const ctx=await openApp({seed:seed(),enableMotion:true});
  const w=ctx.win;
  try{
    await w.emulateMedia({reducedMotion:'no-preference'});
    await ctx.electronApp.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].setSize(1240,880));
    await expect.poll(()=>w.evaluate(()=>innerWidth)).toBe(1240);
    const group=id=>w.locator('#groupChips [data-group-id="'+id+'"]');
    const transfer=await w.evaluateHandle(()=>new DataTransfer());
    const box=await group('g2').boundingBox();
    const end={dataTransfer:transfer,clientX:box.x+16,clientY:box.y+box.height-3};
    await group('g0').dispatchEvent('dragstart',{dataTransfer:transfer});
    await group('g2').dispatchEvent('dragover',end);
    await expect(group('g0')).toHaveAttribute('data-insert','after');
    await expect.poll(async()=>Math.abs((await group('g1').boundingBox()).y-box.y)).toBeGreaterThan(box.height*1.8);
    // The source now fills the original slot of g2. The same pointer must
    // still represent the same insertion, even though the event target changed.
    await group('g0').dispatchEvent('dragover',end);
    await expect(group('g0')).toHaveAttribute('data-insert','after');
    await w.evaluate(()=>Promise.all(document.querySelector('#groupChips').getAnimations({subtree:true})
      .map(a=>a.finished.catch(()=>{}))));
    await w.screenshot({path:info.outputPath('group-insert.png'),scale:'css'});
    await group('g0').dispatchEvent('dragend',{dataTransfer:transfer});
    await expect(w.locator('#groupChips [data-insert]')).toHaveCount(0);
    expect(await w.evaluate(()=>state.groups.map(g=>g.sidebarRank))).toEqual([0,1,2,3]);
    await expect(w.locator('#btnUndo')).toBeDisabled();
    await w.emulateMedia({reducedMotion:'reduce'});
    await group('g0').dragTo(group('g2'),{targetPosition:{x:16,y:box.height-3}});
    const order=()=>w.locator('#groupChips .chip').evaluateAll(nodes=>nodes.map(n=>n.dataset.groupId));
    expect(await order()).toEqual(['g1','g2','g0','g3']);
    await group('g0').press('Alt+ArrowUp');
    expect(await order()).toEqual(['g1','g0','g2','g3']);
    await expect(group('g0')).toBeFocused();
    expect(await w.evaluate(()=>document.querySelector('#groupChips').getAnimations({subtree:true}).length)).toBe(0);
    await transfer.dispose();
  }finally{await closeApp(ctx)}
});

test('141 card entrance yields to typing and a removal can be undone immediately',async()=>{
  const ctx=await openApp({seed:seed(),enableMotion:true});
  const w=ctx.win;
  try{
    await w.emulateMedia({reducedMotion:'no-preference'});
    const id=await w.evaluate(()=>{
      const n=createNote();
      const card=boardEls.get(n.id);
      const anim=card.getAnimations().find(a=>a.animationName==='card-appear');
      anim.pause();
      return n.id;
    });
    const editor=w.locator('.note[data-id="'+id+'"] .note-content');
    await expect(editor).toBeFocused();
    await w.keyboard.insertText('今天出发');
    await expect(editor).toHaveText('今天出发');
    await expect(w.locator('.card-appear')).toHaveCount(0);
    const removed=await w.evaluate(id=>{
      deleteNote(id);
      const shape=document.querySelector('.card-retire');
      const empty=shape && !shape.childElementCount && !shape.dataset.id && getComputedStyle(shape).pointerEvents==='none';
      document.querySelector('#toast button').click();
      return {empty,retired:document.querySelectorAll('.card-retire').length};
    },id);
    expect(removed).toEqual({empty:true,retired:0});
    await expect(editor).toHaveText('今天出发');
    await w.emulateMedia({reducedMotion:'reduce'});
    await w.evaluate(()=>{deleteNote('lake');createNote()});
    await expect(w.locator('.card-appear,.card-retire')).toHaveCount(0);
  }finally{await closeApp(ctx)}
});
