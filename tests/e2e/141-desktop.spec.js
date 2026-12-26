const { test, expect } = require('@playwright/test');
const { openApp, closeApp, EXPECTED_VERSION, v128Note, fs, path, ux01ReadData } = require('./app-fixture');

const list = () => ({
  ...v128Note('list', 45, 60, 1), type: 'todo', title: '周六 · 沿江骑行', content: '', color: '#baf2d9',
  items: ['确认集合时间', '检查轮胎和车灯', '带上水和雨衣'].map((text,i)=>({id:'row'+i,text,done:i===0})),
  ink: [{tool:'pen',width:2,color:'#15806b',points:[[22,162],[78,162],[93,145],[119,162],[133,153],[157,162],[215,162]]}]
});
const timer = () => ({
  ...v128Note('timer', 350, 60, 2), title:'', content:'', color:'#23394b',
  gadget:{kind:'timer',minutes:25,remaining:1500000,endAt:null,text:'整理周末的照片'}
});
const seed = (...notes) => ({ version:2, settings:{viewMode:'board',lastSeenVersion:EXPECTED_VERSION,desktopSnap:true,accent:"#008865",desktopMica:false}, notes, trash:[], groups:[] });

async function desk(ctx, id) {
  const find = () => ctx.electronApp.windows().find(p=>p.url().endsWith('note.html?id='+id));
  await expect.poll(()=>!!find()).toBe(true);
  await expect(find().locator('#dnUnpin')).toBeVisible();
  return find();
}
async function bounds(ctx, id, next, content=false) {
  return ctx.electronApp.evaluate(({BrowserWindow},{id,next,content})=>{
    const win=BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().endsWith('note.html?id='+id));
    if (next) win.setBounds(next);
    return content ? win.getContentBounds() : win.getNormalBounds();
  },{id,next,content});
}
function expectNear(actual, expected, tolerance=1) {
  for (const [key, value] of Object.entries(expected)) {
    expect(Math.abs(actual[key]-value),key+' '+JSON.stringify(actual)+' vs '+JSON.stringify(expected)).toBeLessThanOrEqual(tolerance);
  }
}
async function quit(ctx) {
  const proc=ctx.electronApp.process();
  await ctx.win.evaluate(()=>window.api.close());
  await expect(ctx.win.locator('#btnCloseQuit')).toBeVisible();
  await ctx.win.locator('#btnCloseQuit').evaluate(button=>button.click()).catch(error=>{if(!ctx.win.isClosed()) throw error;});
  await expect.poll(()=>proc.exitCode).toBe(0);
}
async function shot(p,name) {
  await p.evaluate(()=>Promise.allSettled(document.getAnimations().filter(a=>a.effect.getTiming().iterations!==Infinity).map(a=>a.finished)));
  await p.screenshot({path:test.info().outputPath(name+'.png'),omitBackground:true});
}

test('141 roll checklist and live timer through restart', async()=>{
  let ctx=await openApp({seed:seed(list(),timer())});
  try {
    for (const id of ['list','timer']) expect(await ctx.win.evaluate(id=>window.api.pinToDesktop(id),id)).toBe(true);
    let tasks=await desk(ctx,'list'), clock=await desk(ctx,'timer');
    const size=await bounds(ctx,'list',{x:154,y:136,width:348,height:256});
    const paperSize=await bounds(ctx,'list',null,true);
    await bounds(ctx,'timer',{x:556,y:136,width:310,height:242});
    await expect(tasks.locator('.todo-item input[type=checkbox]')).toHaveCount(3);
    await shot(tasks,'list-open');
    await shot(clock,'timer-open');
    const paths=p=>p.locator('svg.desktop-ink path').evaluateAll(paths=>paths.map(n=>n.getAttribute('d')));
    const original=await paths(tasks);
    expect(original.length).toBeGreaterThan(0);
    await clock.locator('.gadget-start').click();
    await expect(clock.locator('#note')).toHaveAttribute('data-running','');
    await clock.locator('#dnRoll').click();
    await expect(clock.locator('#dnStatus')).toBeVisible();
    const first=await clock.locator('#dnStatus').innerText();
    await tasks.locator('.todo-item input[type=checkbox]').nth(1).click();
    await tasks.locator('#dnRoll').click();
    await expect(tasks.locator('#dnStatus')).toHaveText('2 / 3');
    await expect(tasks.locator('.desktop-ink')).toBeHidden();
    const rolled=await bounds(ctx,'list');
    expectNear(rolled,{...size,height:44});
    await tasks.mouse.move(8,12);
    await shot(tasks,'list-roll');
    await expect(clock.locator('#dnStatus')).not.toHaveText(first);
    await clock.mouse.move(8,12);
    await shot(clock,'timer-roll');
    const moved=await bounds(ctx,'list',{...rolled,x:218,y:264});
    expectNear(moved,{...rolled,x:218,y:264});
    const deadline=(await ux01ReadData(ctx.userDataDir)).notes.find(n=>n.id==='timer').gadget.endAt;
    expect(deadline).toBeGreaterThan(Date.now());
    await quit(ctx);
    const layouts=JSON.parse(await fs.readFile(path.join(ctx.userDataDir,'desktop-window-bounds.json'),'utf8'));
    expect(layouts.list).toMatchObject({rolled:true,height:paperSize.height,width:paperSize.width});
    ctx=await openApp({userDataDir:ctx.userDataDir});
    tasks=await desk(ctx,'list'); clock=await desk(ctx,'timer');
    await expect(tasks.locator('#dnRoll')).toHaveAttribute('aria-expanded','false');
    await expect(tasks.locator('#dnStatus')).toHaveText('2 / 3');
    expectNear(await bounds(ctx,'list'),moved);
    await expect(clock.locator('#dnStatus')).toBeVisible();
    const after=await clock.locator('#dnStatus').innerText();
    const [minutes, seconds]=after.split(':').map(Number);
    expect(Math.abs(minutes*60+seconds-Math.ceil((deadline-Date.now())/1000))).toBeLessThanOrEqual(1);
    await tasks.locator('#dnRoll').press('Enter');
    await expect(tasks.locator('.desktop-ink')).toBeVisible();
    expect(await paths(tasks)).toEqual(original);
    await expect(tasks.locator('.todo-item input[type=checkbox]').nth(1)).toBeChecked();
    const expanded=await bounds(ctx,'list');
    expectNear(expanded,{...moved,height:size.height});
    await tasks.mouse.move(8,86);
    await shot(tasks,'list-restored');
    await clock.locator('#dnRoll').press('Space');
    await expect(clock.locator('.gadget-time')).toBeVisible();
    await clock.locator('.gadget-start').click();
    await expect(clock.locator('#note')).not.toHaveAttribute('data-running','');
    await clock.locator('#dnRoll').click();
    await expect(clock.locator('#dnStatus use')).toHaveAttribute('href','#ui-pause');
    await quit(ctx);
    ctx=await openApp({userDataDir:ctx.userDataDir});
    tasks=await desk(ctx,'list');
    await expect(tasks.locator('#dnBody')).toBeVisible();
    expectNear(await bounds(ctx,'list'),expanded);
    expect(await paths(tasks)).toEqual(original);
    const notes=(await ux01ReadData(ctx.userDataDir)).notes;
    expect(notes.find(n=>n.id==='list')).toMatchObject({w:240,h:200,ink:list().ink,items:[{done:true},{done:true},{done:false}]});
    expect(notes.find(n=>n.id==='timer').gadget.endAt).toBeFalsy();
  } finally { await closeApp(ctx); }
});

// Dispatch only to this test's HWND. The app keeps its native hooks, uses its
// actual work area, and positions both HWNDs with the production Win32 adapter.
async function trackDesktop(ctx) {
  await ctx.electronApp.evaluate(({app, BrowserWindow, screen})=>{
    const local = process.getBuiltinModule('module').createRequire(app.getAppPath()+'/package.json');
    const native = local('./desktop-snap-native.js')();
    const note=BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().endsWith('note.html?id=list'));
    const area=screen.getPrimaryDisplay().workArea;
    screen.getCursorScreenPoint=()=>({x:area.x+180,y:area.y+160});
    const handle=note.getNativeWindowHandle();
    const hwnd=handle.length===8 ? handle.readBigUInt64LE() : BigInt(handle.readUInt32LE());
    const post=local('koffi').load('user32.dll').func('bool __stdcall PostMessageW(void *h, uint32_t msg, uintptr_t wp, intptr_t lp)');
    const message=async(id,wp=0)=>{
      if (!post(hwnd,id,wp,0)) throw Error('PostMessageW');
      await new Promise(resolve=>setTimeout(resolve,35));
    };
    const send=local('koffi').load('user32.dll').func('intptr_t __stdcall SendMessageW(void *h, uint32_t msg, uintptr_t wp, intptr_t lp)');
    global.__hitTest = ({x,y})=> new Promise((resolve,reject)=>{
      const rect=native.physicalBounds(note);
      const scale=screen.getPrimaryDisplay().scaleFactor;
      const px=rect.x+Math.round(x*scale),py=rect.y+Math.round(y*scale);
      send.async(hwnd,0x84,0,(px&0xffff)|((py&0xffff)<<16),(err,val)=>err?reject(err):resolve(Number(val)));
    });
    const origin=screen.dipToScreenPoint({x:area.x+123,y:area.y+156});
    const move=async p=>{await native.moveToPhysical(note,p);note.emit('move');};
    const preview=()=>BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().endsWith('snap-preview.html'));
    global.__testDesk=async(action)=>{
      if (action==='double') await message(0xa3,2);
      if (action==='begin') {
        await move(origin);
        await message(0x231);
        note.emit('will-move');
      }
      if (action==='away') await move({x:origin.x+21,y:origin.y+18});
      if (action==='cancel') await move(origin);
      if (action==='cancel'||action==='release') await message(0x232);
      if (action.startsWith('to-')) {
        const b=native.logicalBounds(note,screen);
        const x=action.includes('left') ? 16 : action.includes('right') ? area.width-b.width-16 : 148;
        const y=action.includes('top') ? 16 : action.includes('bottom') ? area.height-b.height-16 : 197;
        await move(screen.dipToScreenPoint({x:area.x+x,y:area.y+y}));
      }
      const p=preview();
      return {area, scale:screen.getPrimaryDisplay().scaleFactor, bounds:native.physicalBounds(note), preview:p?.isVisible() ? native.physicalBounds(p) : null, focused:p?.isFocused()};
    };
  });
  return action=>ctx.electronApp.evaluate((_,a)=>global.__testDesk(a),action);
}

test('141 real snap overlay follows four edges, four corners and rolled bottom after restart',async()=>{
  test.skip(process.platform!=='win32','Windows native integration');
  let ctx=await openApp({seed:seed({...list(),desktopPin:true})});
  try {
    let p=await desk(ctx,'list');
    const size=await bounds(ctx,'list',{x:160,y:130,width:348,height:256});
    const drive=await trackDesktop(ctx);
    const hit=async selector=>{
      const rect=await p.locator(selector).boundingBox();
      return ctx.electronApp.evaluate((_,pt)=>global.__hitTest(pt),{x:rect.x+rect.width/2,y:rect.y+rect.height/2});
    };
    // WM_NCHITTEST must report HTCAPTION for dragging and HTCLIENT for the button.
    await expect.poll(()=>hit('.dn-grip')).toBe(2);
    expect(await hit('#dnRoll')).toBe(1);
    const start=await drive('begin');
    const waitTarget=async side=>{
      await drive('to-'+side);
      await expect.poll(async()=>!!(await drive('read')).preview).toBe(true);
      const preview=ctx.electronApp.windows().find(w=>w.url().endsWith('snap-preview.html'));
      for (const edge of side.split('-')) await expect(preview.locator('#outline')).toHaveClass(new RegExp(edge));
      return preview;
    };
    const firstPreview=await waitTarget('left');
    await firstPreview.emulateMedia({reducedMotion:'reduce'});
    await firstPreview.evaluate(()=>{
      const element=document.getElementById('outline');
      const animate=element.animate.bind(element);
      window.entries=0;
      element.animate=(...args)=>{window.entries++;return animate(...args);};
    });
    await drive('away');
    await expect.poll(async()=>(await drive('read')).preview).toBeNull();
    await waitTarget('right');
    expect(await firstPreview.evaluate(()=>window.entries)).toBe(0);
    await firstPreview.emulateMedia({reducedMotion:'no-preference'});
    const cancel=await drive('cancel');
    expect(cancel.preview).toBeNull();
    expect(cancel.bounds).toEqual(start.bounds);
    const paper=await p.locator('#note').evaluate(el=>getComputedStyle(el).backgroundColor);
    let strip;
    for (const side of ['left','top','right','bottom','top-left','bottom-left','top-right','bottom-right']) {
      if (side==='top-right') {
        await drive('double');
        await expect(p.locator('#dnBody')).toBeHidden();
        await expect.poll(()=>hit('#dnRollTitle')).toBe(2);
        expect(await hit('#dnRoll')).toBe(1);
        strip=(await drive('read')).bounds;
        expectNear(await bounds(ctx,'list',null,true),{height:44});
        await ctx.win.evaluate(()=>{state.settings.appearanceMode='dark';applyTheme();});
      }
      await drive('begin');
      const preview=await waitTarget(side);
      const advertised=await drive('read');
      expect(advertised.focused).toBe(false);
      if (['top-left','bottom-right'].includes(side)) {
        if (side==='bottom-right') await expect(preview.locator('#outline')).toHaveClass(/dark/);
        await shot(preview,'preview-'+side);
        await shot(p,'note-'+side);
        console.log('placement '+side+' '+JSON.stringify(advertised));
      }
      await drive('release');
      await expect.poll(async()=>(await drive('read')).bounds).toEqual(advertised.preview);
      expect((await drive('read')).preview).toBeNull();
      await expect(p.locator('#note')).toHaveCSS('background-color',paper);
    }
    expect(await firstPreview.evaluate(()=>window.entries)).toBe(8);
    const end=await bounds(ctx,'list');
    const landed=await drive('read');
    expect(landed.bounds.height).toBe(strip.height);
    expect(landed.bounds.width).toBe(start.bounds.width);
    await quit(ctx);
    ctx=await openApp({userDataDir:ctx.userDataDir});
    p=await desk(ctx,'list');
    await expect(p.locator('#dnStatus')).toBeVisible();
    expectNear(await bounds(ctx,'list'),end);
    const again=await trackDesktop(ctx);
    const reloaded=await again('read');
    expectNear(reloaded.bounds,landed.bounds,Math.ceil(start.scale));
    await again('double');
    await expect(p.locator('#dnBody')).toBeVisible();
    const full=await bounds(ctx,'list');
    expectNear(full,{...size,x:end.x,y:Math.round((landed.bounds.y+landed.bounds.height-start.bounds.height)/start.scale)},2);
    expect(full.y+full.height).toBeLessThanOrEqual(start.area.y+start.area.height);
    await expect(p.locator('svg.desktop-ink path')).toBeVisible();
    const opened=(await again('read')).bounds;
    expectNear(opened,{width:start.bounds.width,height:start.bounds.height});
    expectNear({bottom:opened.y+opened.height},{bottom:landed.bounds.y+landed.bounds.height},Math.ceil(start.scale));
    for (let i=0;i<4;i++) {
      await p.locator('#dnRoll').click();
      await expect(p.locator('#dnBody')).toBeHidden();
      expect((await again('read')).bounds).toEqual(reloaded.bounds);
      await p.locator('#dnRoll').click();
      await expect(p.locator('#dnBody')).toBeVisible();
    }
    expect((await again('read')).bounds).toEqual(opened);
  } finally {await closeApp(ctx);}
});

test('141 two scene sizes, keyboard, narrow header and retained calendar', async()=>{
  const data=seed({...list(),title:'Tuesday · Pack for a long ride along the river',desktopPin:true,contentLocked:true},
    {...v128Note('calendar',380,30,2),desktopPin:true,gadget:{kind:'calendar',entries:{}}});
  Object.assign(data.settings,{language:'en',fontSize:22,desktopMica:true,noteRadius:0});
  const ctx=await openApp({seed:data});
  try {
    const p=await desk(ctx,'list'), cal=await desk(ctx,'calendar');
    const button=p.getByRole('button',{name:'Roll up desktop note'});
    const scene=action=>ctx.win.evaluate(action=>window.api.desktopScene(action),action);
    const base=await bounds(ctx,'list',{x:120,y:100,width:220,height:230});
    await p.emulateMedia({reducedMotion:'reduce'});
    await button.press('Space');
    await expect(p.locator('#dnStatus')).toHaveText('1 / 3');
    await expect(p.locator('#dnRoll')).toBeFocused();
    await expect(p.locator('#dnLock')).toBeVisible();
    expect(await p.locator('.dn-head').evaluate(el=>el.scrollWidth<=el.clientWidth)).toBe(true);
    await shot(p,'narrow-locked');
    const state=await scene({type:'save',name:'Writing',ids:['list']});
    await p.getByRole('button',{name:'Expand desktop note'}).press('Enter');
    await expect(p.locator('#dnBody')).toBeVisible();
    const alt=await bounds(ctx,'list',{x:240,y:170,width:370,height:280});
    await scene({type:'select',id:''});
    await expect(p.locator('#dnBody')).toBeHidden();
    expectNear(await bounds(ctx,'list'),{...base,height:44});
    await scene({type:'select',id:state.active});
    await expect(p.locator('#dnBody')).toBeVisible();
    expectNear(await bounds(ctx,'list'),alt);
    await button.click();
    await expect(p.locator('#dnBody')).toBeHidden();
    await scene({type:'select',id:''});
    await expect.poll(async()=> (await bounds(ctx,'list')).width).toBe(base.width);
    await p.locator('#dnRoll').press('Enter');
    await expect(p.locator('#dnBody')).toBeVisible();
    expectNear(await bounds(ctx,'list'),base);
    const calSize=await bounds(ctx,'calendar');
    await cal.locator('.gadget-next').click();
    const month=await cal.locator('.gadget-month').innerText();
    await cal.locator('#dnRoll').click();
    await expect(cal.locator('#dnRollTitle')).toHaveText('Calendar');
    await cal.locator('#dnRoll').press('Space');
    await expect(cal.locator('.gadget-month')).toHaveText(month);
    expectNear(await bounds(ctx,'calendar'),calSize,2);
  } finally {await closeApp(ctx);}
});

test('141 a failed write reopens the note for retry and another window cannot roll it', async()=>{
  const ctx=await openApp({seed:seed({...list(),desktopPin:true},{...timer(),desktopPin:true})});
  try {
    const p=await desk(ctx,'list'), clock=await desk(ctx,'timer');
    await clock.evaluate(()=>window.api.toggleNoteRoll('list'));
    await clock.locator('#dnRoll').click();
    await expect(clock.locator('#dnBody')).toBeHidden();
    await expect(p.locator('#dnBody')).toBeVisible();
    await ctx.electronApp.evaluate(({ipcMain})=>{
      const update=ipcMain._invokeHandlers.get('note:update');
      ipcMain.removeHandler('note:update');
      ipcMain.handle('note:update',()=>{
        ipcMain.removeHandler('note:update');
        ipcMain.handle('note:update',update);
        return false;
      });
    });
    await p.locator('.todo-item input[type=checkbox]').last().check();
    await p.evaluate(()=>clearTimeout(saveTimer));
    await p.locator('#dnRoll').click();
    await expect(p.locator('#dnBody')).toBeHidden();
    await p.evaluate(()=>saveNow());
    await expect(p.locator('#noteSaveWarning')).toBeVisible();
    await expect(p.locator('#dnBody')).toBeVisible();
    await expect(p.locator('#dnRoll')).toBeDisabled();
    await p.locator('#noteSaveWarning button').click();
    await expect(p.locator('#dnRoll')).toBeEnabled();
    await p.locator('#dnRoll').click();
    await expect(p.locator('#dnStatus')).toHaveText('2 / 3');
    expect((await ux01ReadData(ctx.userDataDir)).notes.find(n=>n.id==='list').items[2].done).toBe(true);
  } finally {await closeApp(ctx);}
});

test('141 folded timer finishes, resets from the board, and ink changes while the body is hidden',async()=>{
  const focus=timer();
  focus.gadget.remaining=1800;
  const ctx=await openApp({seed:seed({...list(),desktopPin:true},{...focus,desktopPin:true})});
  try {
    const tasks=await desk(ctx,'list'), clock=await desk(ctx,'timer');
    await tasks.locator('#dnRoll').click();
    await expect(tasks.locator('#dnBody')).toBeHidden();
    await ctx.win.evaluate(()=>{
      state.notes.find(n=>n.id==='list').ink.push({tool:'marker',color:'#ffa048',width:8,points:[[25,145],[120,145]]});
      return saveNow();
    });
    await expect(tasks.locator('.desktop-ink path')).toHaveCount(2);
    await expect(tasks.locator('.desktop-ink')).toBeHidden();
    await tasks.locator('#dnRoll').click();
    // A horizontal SVG path has zero geometric height even with an 8px stroke.
    await expect(tasks.locator('.desktop-ink')).toBeVisible();
    await expect(tasks.locator('.ink-marker')).toHaveAttribute('d','M 25 145 L 120 145');
    await shot(tasks,'updated-ink');

    await bounds(ctx,'timer',{x:114,y:88,width:220,height:216});
    await clock.locator('#dnRoll').click();
    await expect(clock.locator('#dnStatus')).toHaveText('00:02');
    const board=ctx.win.locator('#board .gadget-timer');
    await board.locator('.gadget-start').click();
    await expect(clock.locator('#dnStatus use')).toHaveAttribute('href','#ui-play');
    await expect(clock.locator('#dnStatus')).toHaveText('00:00');
    await board.locator('.gadget-reset').click();
    await expect(clock.locator('#dnStatus')).toHaveText('25:00');
    await board.locator('.gadget-duration-toggle').click();
    await board.locator('input[type=number]').fill('180');
    await board.locator('input[type=number]').press('Enter');
    await expect(clock.locator('#dnStatus')).toHaveText('3:00:00');
    await shot(clock,'timer-3h');
    await clock.locator('#dnRoll').click();
    await expect(clock.locator('.gadget-time')).toHaveText('3:00:00');
  } finally {await closeApp(ctx);}
});
