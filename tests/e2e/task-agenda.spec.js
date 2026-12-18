const {test, expect} = require('@playwright/test');
const {openApp, closeApp, quitKeepData, v128Note} = require('./app-fixture');
const {dayKey} = require('../../renderer/editors/task-agenda');

test('待办空状态区分尚未添加和筛选无结果，按回车可添加', async ({}, info) => {
  const ctx = await openApp({seed:{settings:{viewMode:'todo',language:'zh'},notes:[],groups:[],trash:[]}});
  const {win} = ctx;
  try {
    const hint = win.locator('#todoList .todo-empty');
    await expect(hint).toHaveText('暂无待办。在上方输入任务，按回车添加。');
    await win.screenshot({path:info.outputPath('empty-zh.png'),scale:'css'});
    await win.locator('#taskWhen').selectOption('done');
    await expect(hint).toContainText('没有符合条件的事项');
    await win.locator('#clearAgenda').click();
    await win.evaluate(() => { state.settings.language = 'en'; applyLanguage(); renderAll(); });
    await win.setViewportSize({width:640,height:700});
    await expect(hint).toHaveText('No tasks yet. Type a task above and press Enter.');
    await win.screenshot({path:info.outputPath('empty-en.png'),scale:'css'});
    await win.locator('#todoQuickInput').fill('Pack camera');
    await win.locator('#todoQuickInput').press('Enter');
    await expect(win.locator('.todo-line .tl-text')).toHaveText('Pack camera');
    await expect(hint).toHaveCount(0);
  } finally { await closeApp(ctx); }
});

test('待办空列表收起侧栏不预留来源栏，添加、筛选和删除后按需切换', async ({},info) => {
  const ctx = await openApp({seed:{settings:{viewMode:'todo',language:'zh'},notes:[],groups:[],trash:[]}});
  const {win} = ctx;
  try {
    await win.setViewportSize({width:1126,height:762});
    const panel = win.locator('#taskContext');
    const fullWidth = async () => {
      await expect(panel).toBeHidden();
      await expect.poll(() => win.locator('.agenda-layout').evaluate(layout => {
        const bounds = layout.getBoundingClientRect();
        const box = layout.querySelector('.todo-add-box').getBoundingClientRect();
        return Math.abs(bounds.left-box.left) + Math.abs(bounds.right-box.right);
      })).toBeLessThan(1);
    };
    await fullWidth();
    await win.locator('#btnSidebarToggle').click();
    await fullWidth();
    await win.mouse.move(2,2);
    await win.screenshot({path:info.outputPath('empty-compact.png'),scale:'css'});
    await win.locator('#todoQuickInput').fill('整理照片');
    await win.locator('#btnQuickAdd').click();
    await expect(panel).toBeVisible();
    const box = await win.locator('.todo-add-box').boundingBox();
    expect(box.x + box.width).toBeLessThan((await panel.boundingBox()).x);
    await win.locator('#taskWhen').selectOption('done');
    await fullWidth();
    await win.locator('#clearAgenda').click();
    await expect(panel).toBeVisible();
    await win.locator('.todo-line').hover();
    await win.locator('.tl-del').click();
    await fullWidth();
    await win.setViewportSize({width:1500,height:850});
    await win.locator('#btnSidebarToggle').click();
    await fullWidth();
  } finally { await closeApp(ctx); }
});

function trip() {
  const now = new Date();
  const next = new Date(now);
  next.setDate(next.getDate()+1);
  next.setHours(9,0,0,0);
  const time = next.toISOString();
  return {settings:{viewMode:'todo',language:'zh'},groups:[],trash:[],notes:[
    {...v128Note('bag',50,50,1),title:'行李清单',content:'',type:'todo',
      items:[{id:'a',text:'相机充电',done:true},{id:'b',text:'带咖啡',done:false}],
      reminder:{time,enabled:true,anchor:time,repeat:'daily'}},
    {...v128Note('walk',360,50,2),title:'出发',content:'老码头见',reminder:{time,enabled:true}}
  ]};
}

test('待办日程：同一行的清单与提醒分别操作，来源联动、详情返回与类型筛选', async ({},info)=>{
  const seed=trip();
  const ctx=await openApp({seed});
  const {win}=ctx;
  try {
    await win.setViewportSize({width:1450,height:850});
    const list=win.locator('.todo-line[data-note=bag]');
    await expect(list).toHaveCount(2);
    await expect(list.locator('.tl-rule')).toHaveCount(1);
    const task=win.locator('.todo-line[data-item=b]');
    await task.locator('.tl-text').click();
    const panel=win.locator('#taskContext');
    await expect(panel.locator('.task-hit')).toHaveText('带咖啡');
    await expect(panel.locator('.source-scope')).toContainText('提醒仍会保留');
    await win.locator('#todoQuickInput').fill('草稿');
    await panel.getByRole('checkbox',{name:'带咖啡'}).check();
    await expect(task).toHaveClass(/done/);
    await expect(win.locator('.todo-line[data-note=bag]:not([data-item]) .tl-rule')).toBeVisible();
    expect(await win.evaluate(()=>state.notes.find(n=>n.id==='bag').reminder.time)).toBe(seed.notes[0].reminder.time);
    await panel.getByRole('checkbox',{name:'带咖啡'}).uncheck();
    await expect(list).toHaveCount(2);
    await panel.locator('.source-open').click();
    await win.locator('#btnDocBack').click();
    await expect(task.locator('[data-goto]')).toBeFocused();
    await expect(win.locator('#todoQuickInput')).toHaveValue('草稿');
    await win.locator('#taskKind').selectOption('reminders');
    await expect(win.locator('.todo-line')).toHaveCount(2);
    await expect(win.locator('.todo-line[data-item]')).toHaveCount(0);
    await win.locator('#taskWhen').selectOption('today');
    await win.locator('#clearAgenda').click();
    await task.locator('.tl-text').click();
    await panel.locator('.source-clear').click();
    await win.locator('#cmCancel').click();
    await expect(task.locator('.tl-rule')).toBeVisible();
    await panel.locator('.source-clear').click();
    await win.locator('#cmOk').click();
    await expect(win.locator('[data-period=undated] [data-item=b]')).toHaveCount(1);
    await panel.locator('.source-focus').click();
    await expect(win.locator('.gadget-timer[data-running]')).toHaveCount(1);
  } finally { await closeApp(ctx); }
});

test('待办日程：从提醒开始专注只复用该提醒的计时器，不启动手动关联的计时器', async ()=>{
  const seed=trip();
  seed.notes.push({...v128Note('other',700,80,3),links:[{targetId:'walk',label:''}],
    gadget:{kind:'timer',minutes:25,remaining:1500000,endAt:0}});
  const ctx=await openApp({seed});
  const {win}=ctx;
  try {
    await win.setViewportSize({width:1450,height:850});
    for (let i=0;i<2;i++) {
      await win.locator('.todo-line[data-note=walk] .tl-text').click();
      await win.locator('.source-focus').click();
      await expect(win.locator('#board .gadget-timer')).toHaveCount(2);
      await expect(win.locator('#board .gadget-timer[data-running]')).toHaveCount(1);
      await expect(win.locator('[data-id=other].gadget-timer')).not.toHaveAttribute('data-running','');
      await win.locator('#viewTodo').click();
    }
  } finally {await closeApp(ctx);}
});

test('待办日程：明天快速添加和改期不设置闹钟，窄窗预览可收起，重启保留日期', async ({},info)=>{
  let ctx=await openApp({seed:trip()});
  try {
    const {win}=ctx;
    await win.setViewportSize({width:650,height:700});
    await win.locator('#todoQuickInput').fill('检查相机');
    await win.locator('#quickDay').selectOption('tomorrow');
    await win.locator('#todoQuickInput').press('Enter');
    const row=win.locator('.todo-line').filter({hasText:'检查相机'});
    await expect(win.locator('[data-period=tomorrow]')).toContainText('检查相机');
    await expect(win.locator('#todoQuickInput')).toBeFocused();
    await row.locator('.tl-preview').click();
    await expect(win.locator('#taskContext')).toBeVisible();
    await win.screenshot({path:info.outputPath('inline.png'),scale:'css'});
    const plan=win.locator('.source-plan input');
    await expect(plan).toHaveValue(dayKey(Date.now(),1));
    const later=dayKey(Date.now(),4);
    await plan.fill(later);
    await expect(win.locator('[data-period=later]')).toContainText('检查相机');
    await plan.press('Enter');
    await expect(win.locator('#taskContext')).toBeVisible();
    await row.locator('.tl-preview').click();
    await expect(win.locator('#taskContext')).toBeHidden();
    expect(await win.locator('#todoList').evaluate(el=>el.scrollWidth<=el.clientWidth+1)).toBe(true);
    expect(await win.evaluate(()=>saveNow())).toBe(true);
    await quitKeepData(ctx.electronApp);
    ctx=await openApp({userDataDir:ctx.userDataDir});
    await expect(ctx.win.locator('[data-period=later]')).toContainText('检查相机');
    const note=await ctx.win.evaluate(()=>state.notes.find(n=>n.items?.[0]?.text==='检查相机'));
    expect(note.items[0].plannedDay).toBe(later);
    expect(note.reminder).toBeFalsy();
  } finally { await closeApp(ctx); }
});
