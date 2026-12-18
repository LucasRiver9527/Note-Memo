const {test, expect} = require('@playwright/test');
const {openApp,closeApp,quitKeepData,EXPECTED_VERSION,pinBoardNote,v128Note} = require('./app-fixture');
const seed = notes => ({version:2, settings:{viewMode:'board',lastSeenVersion:EXPECTED_VERSION}, notes, trash:[], groups:[]});
async function detached(ctx) {
  const get = () => ctx.electronApp.windows().find(p=>p.url().includes('note.html?'));
  await expect.poll(()=>!!get()).toBe(true);
  return get();
}
test('137 ink survives pin, scaling, editing, reopen and unpin',async()=>{
  const n=v128Note('sun',20,20,1);
  n.ink=[{tool:'marker',width:10,color:'#ffaa33',points:[[20,90],[190,90]]}];
  let ctx=await openApp({seed:seed([n])});
  try {
    const {win}=ctx;
    await win.locator('#btnCanvasDraw').click();
    const rect=await win.locator('#board .note').boundingBox();
    await win.mouse.move(rect.x+30,rect.y+123);
    await win.mouse.down();
    await win.mouse.move(rect.x+145,rect.y+147,{steps:8});
    await win.mouse.up();
    await win.keyboard.press('Escape');
    const paths = page => page.locator('svg.desktop-ink path, .note > .canvas-ink path').evaluateAll(els=>els.map(p=>p.getAttribute('d')));
    const expected=await paths(win);
    expect(expected.length).toBe(2);
    await pinBoardNote(win);
    const desk=await detached(ctx);
    await expect.poll(()=>paths(desk)).toEqual(expected);
    await desk.locator('#dnTitle').fill('夕阳');
    await desk.screenshot({path:'local-performance-private/137ink.png'});
    await ctx.electronApp.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().includes('note.html?')).setSize(430,300));
    await expect.poll(()=>desk.locator('.desktop-ink').evaluate(el=>el.getBoundingClientRect().width)).toBeGreaterThan(410);
    await expect(desk.locator('.desktop-ink')).toHaveAttribute('viewBox','0 0 240 200');
    await expect.poll(()=>win.evaluate(()=>state.notes[0].title)).toBe('夕阳');
    await win.evaluate(()=>{state.notes[0].ink.shift();return saveNow()});
    await expect.poll(()=>paths(desk)).toEqual(expected.slice(1));
    await quitKeepData(ctx.electronApp);
    ctx=await openApp({userDataDir:ctx.userDataDir});
    const reopened=await detached(ctx);
    await expect.poll(()=>paths(reopened)).toEqual(expected.slice(1));
    await expect(reopened.locator('#dnTitle')).toHaveValue('夕阳');
    await reopened.locator('#dnUnpin').click();
    await expect.poll(()=>paths(ctx.win)).toEqual(expected.slice(1));
  }finally{await closeApp(ctx)}
});
test('137 recurrence editor, time filters, task timer and component link',async()=>{
  const n={...v128Note('work',20,20,1),type:'todo',title:'周末徒步',items:[{id:'a',text:'查询路线',done:false},{id:'b',text:'准备水',done:true}]};
  const ctx=await openApp({seed:seed([n])});
  const {win}=ctx;
  const errors=[];
  win.on('pageerror',e=>errors.push(String(e)));
  try {
    await win.evaluate(()=>openReminder(state.notes[0]));
    await win.locator('#reminderTomorrow').click();
    await win.locator('#repeatKind').selectOption('weekly');
    await win.locator('.repeat-days button').first().click();
    if (!await win.locator('.repeat-days [aria-pressed=true]').count()) await win.locator('.repeat-days button').last().click();
    await win.screenshot({path:'local-performance-private/137repeat.png'});
    await win.locator('#btnReminderSave').click();
    await win.locator('#viewTodo').click();
    await win.locator('.tl-rule').click();
    expect(errors).toEqual([]);
    expect(await win.evaluate(()=>state.notes[0].reminder.repeat)).toBe('weekly');
    await expect(win.locator('.repeat-actions button')).toHaveCount(3,{timeout:1500});
    await win.locator('.repeat-actions button').last().click();
    await expect.poll(()=>win.evaluate(()=>state.notes[0].reminder.enabled)).toBe(false);
    await win.locator('.tl-rule').click();
    await win.locator('.repeat-actions button').first().click();
    await win.locator('#taskWhen').selectOption('done');
    await expect(win.locator('.todo-line')).toHaveCount(1);
    await win.locator('#taskWhen').selectOption('future');
    await expect(win.locator('.todo-line')).toHaveCount(1);
    await win.screenshot({path:'local-performance-private/137todo.png'});
    await win.locator('.todo-line').hover();
    await win.locator('.tl-focus').click();
    await expect(win.locator('.gadget-timer[data-running]')).toHaveCount(1);
    await expect(win.locator('#canvasLinks g[data-to=work]')).toHaveCount(1);
    await win.locator('[data-gadget=calendar]').first().click();
    await win.locator('#btnCanvasLink').click();
    await win.locator('.gadget-calendar').click();
    await win.locator('.gadget-timer').click();
    await expect(win.locator('#canvasLinks g[data-to]')).toHaveCount(2);
    await win.screenshot({path:'local-performance-private/137links.png'});
    expect(errors).toEqual([]);
  }finally { await closeApp(ctx); }
});
test('137 scenes keep drafts, per-scene sizes, global hiding and membership across restarts',async()=>{
  const data=seed(['work','home'].map((id,i)=>({...v128Note(id,20+i*270,20,i+1),desktopPin:true})));
  let ctx=await openApp({seed:data});
  const status=()=>ctx.electronApp.evaluate(({BrowserWindow})=>Object.fromEntries(BrowserWindow.getAllWindows()
    .filter(w=>w.webContents.getURL().includes('note.html?')).map(w=>[new URL(w.webContents.getURL()).searchParams.get('id'),[w.isVisible(),Math.round(w.getBounds().width/5)*5]])));
  const resize=width=>ctx.electronApp.evaluate(({BrowserWindow},w)=>BrowserWindow.getAllWindows().find(n=>n.webContents.getURL().includes('id=work')).setSize(w,240),width);
  try {
    const {win}=ctx;
    await win.locator('#desktopNotesSummary').click();
    await expect.poll(status).toMatchObject({work:[true,300],home:[true,300]});
    await win.locator('#sceneNew').click();
    await win.locator('.scene-dialog form > input').fill('工作');
    await win.locator('.scene-dialog input[value=home]').uncheck();
    await win.screenshot({path:'local-performance-private/137scene.png'});
    await win.locator('.scene-dialog button[type=submit]').click();
    await expect.poll(status).toMatchObject({work:[true,300],home:[false,300]});
    await resize(420);
    const desk=ctx.electronApp.windows().find(p=>p.url().includes('id=work'));
    await desk.locator('#dnTitle').fill('工作草稿');
    await win.locator('#btnDesktopVisibility').click();
    await win.locator('#sceneSelect').selectOption('');
    await expect.poll(status).toMatchObject({work:[false,300],home:[false,300]});
    await win.locator('#btnDesktopVisibility').click();
    await expect.poll(status).toMatchObject({work:[true,300],home:[true,300]});
    await win.locator('#sceneSelect').selectOption({label:'工作'});
    await expect.poll(status).toMatchObject({work:[true,420],home:[false,300]});
    await win.screenshot({path:'local-performance-private/137side.png'});
    await expect(desk.locator('#dnTitle')).toHaveValue('工作草稿');
    await expect.poll(()=>win.evaluate(()=>state.notes.find(n=>n.id==='work').title)).toBe('工作草稿');
    await quitKeepData(ctx.electronApp);
    ctx=await openApp({userDataDir:ctx.userDataDir});
    await expect.poll(status).toMatchObject({work:[true,420],home:[false,300]});
    await ctx.win.locator('#desktopNotesSummary').click();
    await expect.poll(()=>ctx.win.evaluate(()=>state.notes.find(n=>n.id==='work').title)).toBe('工作草稿');
    await ctx.win.locator('#sceneEdit').click();
    await ctx.win.locator('.scene-dialog form > input').fill('工作项目');
    await ctx.win.locator('.scene-dialog button[type=submit]').click();
    await expect(ctx.win.locator('#sceneSelect option:checked')).toHaveText('工作项目');
    await ctx.win.locator('#sceneEdit').click();
    await ctx.win.locator('.scene-dialog .remove').click();
    await ctx.win.locator('#cmOk').click();
    await expect.poll(status).toMatchObject({work:[true,300],home:[true,300]});
  }finally {await closeApp(ctx)}
});
test('137 due together, dismiss then snooze, recover missed cycles once on resume',async()=>{
  const ctx=await openApp({seed:seed([v128Note('a',20,20,1),v128Note('b',280,20,2)])});
  const {win,electronApp}=ctx;
  try {
    await electronApp.evaluate(({Notification})=>{
      globalThis.fired=[];
      Notification.isSupported=()=>true;
      Notification.prototype.show=function(){globalThis.fired.push(this.title)};
    });
    await win.evaluate(()=>{
      const time=new Date(Date.now()+900).toISOString();
      for(const n of state.notes)n.reminder={time,anchor:time,enabled:true,repeat:'daily'};
      return saveNow();
    });
    await expect.poll(()=>electronApp.evaluate(()=>globalThis.fired)).toHaveLength(2);
    await expect(win.locator('#alarmTitle')).toHaveText('A');
    await win.locator('#btnAlarmDismiss').click();
    await expect(win.locator('#alarmTitle')).toHaveText('B');
    await win.locator('#btnAlarmSnooze5').click();
    const delay=await win.evaluate(()=>state.notes.map(n=>[n.reminder.repeat, Math.round((Date.parse(n.reminder.time)-Date.now())/60000)]));
    expect(delay[0][0]).toBe('daily');
    expect(delay[0][1]).toBeGreaterThan(1300);
    expect(delay[1]).toEqual(['daily',5]);
    await win.evaluate(()=>{
      const r=state.notes[0].reminder;
      r.anchor=r.time=new Date(Date.now()-86400000*7).toISOString();
      return saveNow();
    });
    await electronApp.evaluate(({powerMonitor})=>powerMonitor.emit('resume'));
    await expect(win.locator('#alarmTitle')).toHaveText('A');
    await win.locator('#btnAlarmDismiss').click();
    await win.evaluate(()=>saveNow());
    await electronApp.evaluate(({powerMonitor})=>powerMonitor.emit('resume'));
    expect(await electronApp.evaluate(()=>globalThis.fired)).toEqual(['A','B','A']);
    expect(await win.evaluate(()=>Date.parse(state.notes[0].reminder.time)>Date.now())).toBe(true);
  } finally {await closeApp(ctx)}
});

test('137 narrow dark English layout and editable weekly schedule',async()=>{
  const data=seed([{...v128Note('route',20,20,1),type:'todo',items:[{id:'task',text:'Pick up the camera and check the sunset route',done:false}]}]);
  Object.assign(data.settings,{language:'en',appearanceMode:'dark',glass:true,accent:'#f76398'});
  const ctx=await openApp({seed:data});
  const {win}=ctx;
  try {
    await win.setViewportSize({width:740,height:570});
    await win.evaluate(()=>openReminder(state.notes[0]));
    await win.locator('#repeatKind').selectOption('interval');
    await win.locator('#repeatInterval input').fill('3');
    await win.locator('#btnReminderSave').click();
    await win.locator('#viewTodo').click();
    await win.screenshot({path:'local-performance-private/137dark.png'});
    await win.locator('.tl-rule').click();
    await expect(win.locator('#repeatInterval input')).toHaveValue('3');
    await win.locator('.repeat-actions button').first().click();
    await win.locator('.tl-rule').click();
    await win.screenshot({path:'local-performance-private/137darkrule.png'});
    expect(await win.locator('#reminderModal').evaluate(el=>el.scrollWidth<=el.clientWidth)).toBe(true);
    await win.locator('#repeatKind').selectOption('weekly');
    await win.locator('#btnReminderSave').click();
    expect(await win.evaluate(()=>state.notes[0].reminder.repeat)).toBe('weekly');
  }finally {await closeApp(ctx)}
});
test('137 sunset sketch stays round on a wide desktop note, blank board ink stays behind',async()=>{
  const note={...v128Note('sunset',28,30,1),title:'今天，去看日落',content:'18:10 出发，老码头见。',color:'#b5eed6',w:280,h:204};
  const ctx=await openApp({seed:seed([note])});
  const {win}=ctx;
  try {
    await win.locator('#btnCanvasDraw').click();
    const rect=await win.locator('#board .note').boundingBox();
    const draw=async pts=>{
      let i=0;
      for (const [x,y] of pts) {
        await win.mouse.move(rect.x+x,rect.y+y);
        if (!i++) await win.mouse.down();
      }
      await win.mouse.up();
    };
    await win.locator('[data-ink-color="#00796d"]').click();
    await draw([[28,141],[65,119],[84,127],[112,105],[173,141],[201,123],[214,127],[248,108]]);
    await draw([[28,141],[248,141]]);
    await draw([[57,153],[106,153]]);
    await draw([[80,161],[99,161]]);
    await draw([[90,92],[95,90],[101,95],[107,90],[112,91]]);
    await draw([[314,90],[364,135]]);
    await win.locator('[data-ink-color="#dfa31a"]').click();
    await draw(Array.from({length:41},(_,i)=>[169+17*Math.cos(Math.PI*i/20),106+17*Math.sin(Math.PI*i/20)]));
    await draw([[156,149],[184,149]]);
    await draw([[162,156],[176,156]]);
    await win.keyboard.press('Escape');
    await expect(win.locator('#board > .canvas-ink path')).toHaveCount(1);
    await win.mouse.move(5,5);
    await win.locator('#board .note').screenshot({path:'local-performance-private/137sunboard.png'});
    await pinBoardNote(win);
    const desk=await detached(ctx);
    await expect(desk.locator('.desktop-ink path')).toHaveCount(8);
    await desk.screenshot({path:'local-performance-private/137sun.png'});
    await ctx.electronApp.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().includes('note.html?')).setSize(480,230));
    await expect.poll(()=>desk.evaluate(()=>innerWidth)).toBeGreaterThan(470);
    const sun=await desk.locator('.desktop-ink path').nth(5).boundingBox();
    expect(Math.abs(sun.width-sun.height)).toBeLessThan(1);
    await desk.screenshot({path:'local-performance-private/137sunwide.png'});
    await desk.locator('#dnUnpin').click();
    await expect(win.locator('.note .canvas-ink path')).toHaveCount(8);
  }finally {await closeApp(ctx)}
});

test('137 skip once, delay ten minutes and confirm removing the series', async () => {
  const time=new Date(Date.now()+3600000).toISOString();
  const note={...v128Note('series',20,20,1),reminder:{enabled:true,time,anchor:time,repeat:'daily'}};
  const ctx=await openApp({seed:seed([note])});
  const {win}=ctx;
  try {
    await expect(win.locator('#board .reminder-chip')).toHaveCount(1);
    await win.evaluate(()=>openReminder(state.notes[0]));
    await win.locator('.repeat-actions button').last().click();
    await expect(win.locator('#board .reminder-chip')).toHaveCount(0);
    await win.evaluate(()=>openReminder(state.notes[0]));
    await win.locator('.repeat-actions button').first().click();
    await expect(win.locator('#board .reminder-chip')).toHaveCount(1);
    await win.locator('#viewTodo').click();
    const rule=win.locator('.tl-rule');
    await rule.click();
    await win.locator('.repeat-actions button').first().click();
    const tomorrow = new Date(time);
    tomorrow.setDate(tomorrow.getDate()+1);
    const due=()=>win.evaluate(()=>state.notes[0].reminder?.time);
    await expect.poll(due).toBe(tomorrow.toISOString());
    await rule.click();
    await win.locator('.repeat-actions button').nth(1).click();
    const delayed=new Date(+tomorrow+600000).toISOString();
    await expect.poll(due).toBe(delayed);
    const clear=win.locator('[data-remind-clear]');
    await rule.hover();
    await clear.click();
    await win.locator('#cmCancel').click();
    expect(await due()).toBe(delayed);
    await rule.hover();
    await clear.click();
    await win.locator('#cmOk').click();
    await expect(rule).toHaveCount(0);
    expect(await due()).toBeUndefined();
  } finally { await closeApp(ctx); }
});

test('137 layout undo after a reminder fires must not repeat the notification',async()=>{
  const ctx=await openApp({seed:seed([v128Note('repeat',20,20,1)])});
  const {win,electronApp}=ctx;
  try {
    await electronApp.evaluate(({Notification})=>{
      globalThis.count137=0;
      Notification.isSupported=()=>true;
      Notification.prototype.show=function(){globalThis.count137++};
    });
    await win.evaluate(()=>{
      const time=new Date(Date.now()+800).toISOString();
      state.notes[0].reminder={time,anchor:time,enabled:true,repeat:'daily'};
      pushUndo();
      state.notes[0].x+=100;
      return saveNow();
    });
    await expect(win.locator('#btnAlarmDismiss')).toBeVisible();
    await win.locator('#btnAlarmDismiss').click();
    const result=await win.evaluate(async()=>{
      const next=state.notes[0].reminder.time;
      undo();
      const actual=state.notes[0].reminder.time;
      await saveNow();
      return {actual,next};
    });
    expect(result.actual).toBe(result.next);
    expect(await electronApp.evaluate(()=>globalThis.count137)).toBe(1);
  } finally {await closeApp(ctx)}
});

test('137 only two gadgets: sidebar links date to timer, menus manage both directions across restart', async () => {
  let ctx = await openApp({seed:seed([])});
  try {
    const {win} = ctx;
    await win.locator('#canvasGadgetEntries [data-gadget=calendar]').click();
    await win.locator('#canvasGadgetEntries [data-gadget=timer]').click();
    const calendar = win.locator('#board .gadget-calendar');
    const timer = win.locator('#board .gadget-timer');
    const day = calendar.locator('.gadget-days button[aria-pressed=false]').first();
    const before = await calendar.locator('.gadget-days [aria-pressed=true]').textContent();
    // Click the visible position, including while the link overlay owns hit testing.
    const point = async locator => {
      const {x,y,width,height} = await locator.boundingBox();
      await win.mouse.click(x + width/2, y + height/2);
    };
    await win.locator('#btnCanvasLink').click();
    await point(day);
    await expect(calendar).toHaveClass(/link-source/);
    await point(timer.locator('.gadget-start'));
    await expect(timer).not.toHaveAttribute('data-running', /.*/);
    await expect(calendar.locator('.gadget-days [aria-pressed=true]')).toHaveText(before);
    await expect(win.locator('#canvasLinks .note-link-line')).toHaveCount(1);
    await expect(timer.locator('.link-count')).toHaveText('1');
    await timer.hover();
    await timer.locator('.t-more').click();
    const menu = win.locator('.ctx-menu');
    const create = menu.getByRole('button',{name:'关联便签',exact:true});
    const manage = menu.getByRole('button',{name:'管理关联',exact:true});
    await win.screenshot({path:'local-performance-private/137-gadget-menu.png'});
    await expect(create).toBeVisible();
    await expect(manage).toBeVisible();
    await create.click();
    await expect(timer).toHaveClass(/link-source/);
    await point(day);
    await expect(win.locator('#canvasLinks .note-link-line')).toHaveCount(2);
    await day.click({button:'right'});
    await expect(create).toBeVisible();
    await manage.click();
    await expect(win.locator('#noteRelations .relation-row')).toHaveCount(2);
    await win.locator('#noteRelations input').first().fill('写周报');
    await win.locator('#noteRelations button[type=submit]').click();
    await expect(calendar.locator('.link-count')).toHaveText('2');
    await win.evaluate(()=>saveNow());
    await quitKeepData(ctx.electronApp);
    ctx=await openApp({userDataDir:ctx.userDataDir});
    await expect(ctx.win.locator('#canvasLinks .note-link-line')).toHaveCount(2);
    await ctx.win.locator('.gadget-calendar .link-count').click();
    await ctx.win.locator('#linkNavigator').getByText('管理关联').click();
    await expect(ctx.win.locator('#noteRelations input').first()).toHaveValue('写周报');
  } finally { await closeApp(ctx); }
});

test('137 gadget context menu starts a first link and targets a regular note without starting the timer', async () => {
  const ctx = await openApp({seed:seed([v128Note('plain',20,20,1)])});
  try {
    const {win} = ctx;
    await win.locator('#canvasGadgetEntries [data-gadget=timer]').click();
    const timer = win.locator('#board .gadget-timer');
    await timer.locator('.gadget-start').click({button:'right'});
    const menu = win.locator('.ctx-menu');
    await expect(menu.getByText('管理关联')).toHaveCount(0);
    await menu.getByRole('button',{name:'关联便签',exact:true}).click();
    await expect(timer).toHaveClass(/link-source/);
    await win.locator('#board .note[data-id=plain]').click();
    await expect(win.locator('#canvasLinks g[data-to=plain]')).toHaveCount(1);
    await expect(timer).not.toHaveAttribute('data-running', /.*/);
    await timer.locator('.gadget-start').click();
    await expect(timer).toHaveAttribute('data-running','');
    await timer.locator('.link-count').click();
    await win.locator('#linkNavigator button').first().click();
    await expect(win.locator('#board .note[data-id=plain]')).toHaveClass(/link-destination/);
  } finally { await closeApp(ctx); }
});

test('137 resume delivers distinct deadlines crossed during sleep once each, without replaying older one-time reminders',async()=>{
 const ctx=await openApp({seed:seed(['first','second','third','historical'].map((id,i)=>v128Note(id,i*240,20,1+i)))});
 const {win,electronApp}=ctx;
 try {
   await electronApp.evaluate(({Notification})=>{
     globalThis.alerts137=[];
     Notification.isSupported=()=>true;
     Notification.prototype.show=function(){globalThis.alerts137.push(this.title)};
   });
   await win.evaluate(async()=>{
     const now=Date.now();
     state.notes.forEach((n,i)=>{
       const time=new Date(now+[1,2,3,-10][i]*60000).toISOString();
       n.reminder={enabled:true,time,...(i===0||i===2?{anchor:time,repeat:'daily'}:{})};
     });
     await saveNow();
   });
   await electronApp.evaluate(({powerMonitor})=>powerMonitor.emit('suspend'));
   await win.evaluate(()=>{const clock=Date.now;Date.now=()=>clock()+300000});
   await electronApp.evaluate(({powerMonitor})=>{
      const clock=Date.now;
      Date.now=()=>clock()+300000;
      powerMonitor.emit('resume');
   });
   const received=()=>electronApp.evaluate(()=>globalThis.alerts137);
   await expect.poll(received,{timeout:5000}).toEqual(['FIRST','SECOND','THIRD']);
   await win.locator('#btnAlarmDismiss').click();
   await expect(win.locator('#alarmTitle')).toHaveText('SECOND');
   await win.locator('#btnAlarmDismiss').click();
   await expect(win.locator('#alarmTitle')).toHaveText('THIRD');
   await win.locator('#btnAlarmDismiss').click();
   await win.evaluate(()=>saveNow());
   await electronApp.evaluate(({powerMonitor})=>powerMonitor.emit('resume'));
   await win.evaluate(()=>saveNow());
   expect(await received()).toEqual(['FIRST','SECOND','THIRD']);
   expect(await win.evaluate(()=>state.notes[1].reminder.fired)).toBe(true);
 } finally {await closeApp(ctx)}
});
