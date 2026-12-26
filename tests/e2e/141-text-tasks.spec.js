const { test, expect } = require('@playwright/test');
const { openApp, closeApp, quitKeepData, ux01ReadData, v128Note, EXPECTED_VERSION } = require('./app-fixture');
const { dayKey } = require('../../renderer/editors/task-agenda');
const lines = ['带上相机和备用电池', '下载离线地图', '和小林确认集合时间'];
const prose = '周六早上，北门集合。\n\n' + lines.join('\n') + '\n\n傍晚沿湖散步。';
const editor = '#board [data-id=trip] .note-content';
const row = id => '.todo-line[data-item="' + id + '"]';

function trip(settings = {}) {
  const now = Date.now();
  const time = new Date(dayKey(now, 3) + 'T09:00').toISOString();
  return { version:2, settings:{ viewMode:'board', lastSeenVersion:EXPECTED_VERSION, ...settings },
    groups:[{ id:'lake', name:'湖边周末', color:'#189876' }], trash:[],
    notes:[
      { ...v128Note('trip',48,84,1), groupId:'lake', title:'周末去看湖', content:prose, w:318, h:288, color:'#c4f5e2' },
      { ...v128Note('bag',465,84,2), groupId:'lake', title:'出发之前', content:'只留在原便签', type:'todo', color:'#ffedab',
        items:[{id:'water',text:'买两瓶水',done:false,plannedDay:dayKey(now)}, {id:'film',text:'取回冲洗好的胶卷',done:false,plannedDay:dayKey(now,1)},
          {id:'ticket',text:'订车票',done:true,plannedDay:dayKey(now,2)}],reminder:{time,enabled:true,repeat:'daily',anchor:time} }
    ]};
}
async function size(ctx, width = 1220, height = 760) {
  await ctx.electronApp.evaluate(({ BrowserWindow }, dims) => BrowserWindow.getAllWindows()[0].setSize(...dims), [width,height]);
  await expect.poll(() => ctx.win.evaluate(() => innerWidth)).toBe(width);
}
async function select(win, selector = editor, text = lines.join('\n')) {
  const el = win.locator(selector);
  await el.focus();
  // Select through the browser's real line breaks (BRs or block paragraphs).
  await el.evaluate((el,text) => {
    const sel = getSelection();
    sel.selectAllChildren(el);
    const from = sel.toString().indexOf(text);
    if (from < 0) throw new Error('Selection not found in ' + sel);
    sel.collapseToStart();
    for (let i=0;i<from;i++) sel.modify('move','forward','character');
    for (const ch of text) sel.modify('extend','forward','character');
  }, text);
  await expect.poll(() => win.evaluate(() => getSelection().toString())).toBe(text);
  await expect(win.locator('#selectionTools')).toBeVisible();
}
async function shot(win, info, name) {
  await win.evaluate(() => Promise.all(document.getAnimations()
    .filter(a=>a.effect.getTiming().iterations===1).map(a=>a.finished.catch(()=>{}))));
  await win.screenshot({path:info.outputPath(name+'.png'),scale:'css'});
  if (['selection','paste','drag','document','picker'].includes(name)) {
    await win.screenshot({path:info.outputPath(name+'-full.png')});
  }
}

async function paste(win, selector, text) {
  await win.locator(selector).evaluate((el, value) => {
    const data = new DataTransfer();
    data.setData('text/plain', value);
    el.dispatchEvent(new ClipboardEvent('paste', { bubbles:true, cancelable:true, clipboardData:data }));
  }, text);
}
const strip = '#selectionTools';
const action = name => strip+' [data-capture='+name+']';
const notes = win => win.evaluate(() => state.notes);
const depth = win => win.evaluate(() => UndoHistory.stacks().undoStack.length);
const noOverlap = async win => {
  const result = await win.evaluate(() => {
    const a = document.querySelector('#selectionTools').getBoundingClientRect();
    const b = getSelection().getRangeAt(0).getBoundingClientRect();
    return a.top >= 0 && a.left >= 0 && a.right <= innerWidth && a.bottom <= innerHeight &&
      (a.bottom <= b.top || a.top >= b.bottom || a.left >= b.right || a.right <= b.left);
  });
  expect(result).toBe(true);
};

test('画布划词保留原文与焦点，单行关联、多行清单均能整步撤销', async ({},info) => {
  const ctx = await openApp({seed:trip()});
  try {
    const {win} = ctx;
    await size(ctx);
    const before = await notes(win);
    await select(win);
    await noOverlap(win);
    await shot(win,info,'selection');
    await win.keyboard.press('Escape');
    expect(await depth(win)).toBe(0);
    await select(win, editor, '北门集合');
    await win.locator(action('note')).click();
    await expect(win.locator(editor)).toBeFocused();
    const list = await notes(win);
    expect(list[2].content).toBe('北门集合');
    expect(list[0].links[0].targetId).toBe(list[2].id);
    await win.keyboard.press('Control+z');
    await expect(win.locator('#board .note')).toHaveCount(2);
    await select(win);
    await win.locator(action('todo')).click();
    const created = await notes(win);
    expect(created[2].items.map(t => t.text)).toEqual(lines);
    expect(created[0].content).toBe(before[0].content);
    expect(created[0].updatedAt).toBe(before[0].updatedAt);
    expect(created[2].groupId).toBe('lake');
    await expect(win.locator(editor)).toBeFocused();
    await expect(win.locator('.note-link-line')).toHaveCount(1);
    await shot(win,info,'linked');
    await win.locator('#btnUndo').click();
    expect((await notes(win)).length).toBe(2);
    expect((await notes(win))[0].links || []).toEqual([]);
  } finally { await closeApp(ctx); }
});

test('文档窄窗键盘划词，组合输入不弹工具，保留当前位置和原文', async ({},info) => {
  const ctx = await openApp({seed:trip({viewMode:'doc',appearanceMode:'dark',language:'en'})});
  try {
    const {win} = ctx;
    await size(ctx,740,560);
    await win.emulateMedia({reducedMotion:'reduce'});
    await win.locator('.doc-pick-item[data-id=trip]').click();
    const doc = win.locator('#docContent');
    await select(win,'#docContent','北门集合');
    await doc.dispatchEvent('compositionstart',{data:'bei'});
    await expect(win.locator(strip)).toBeHidden();
    await doc.dispatchEvent('compositionend');
    await select(win,'#docContent');
    await win.keyboard.press('Alt+Enter');
    await noOverlap(win);
    await shot(win,info,'document');
    const top = await win.locator('#canvas').evaluate(el=>el.scrollTop);
    await win.keyboard.press('Enter');
    await expect(doc).toBeFocused();
    expect(await win.locator('#canvas').evaluate(el=>el.scrollTop)).toBe(top);
    expect((await notes(win))[2].items.map(t => t.text)).toEqual(lines);
    expect((await notes(win))[0].content).toBe(prose);
    await win.locator('#btnUndo').click();
    expect((await notes(win)).length).toBe(2);
    await doc.focus();
    await win.keyboard.press('Control+End');
    const cdp = await win.context().newCDPSession(win);
    try {
      await cdp.send('Input.imeSetComposition',{text:'shui',selectionStart:4,selectionEnd:4});
      await expect(win.locator(strip)).toBeHidden();
      await cdp.send('Input.insertText',{text:'水'});
    } finally { await cdp.detach(); }
    await expect.poll(async () => (await notes(win))[0].content).toBe(prose+'水');
    await win.keyboard.press('Control+z');
    expect((await notes(win))[0].content).toBe(prose);
  } finally { await closeApp(ctx); }
});

test('智能粘贴仅在识别时出现，取消零变更、原样走编辑器、转换走结构撤销', async ({},info) => {
  const ctx = await openApp({seed:trip()});
  try {
    const {win} = ctx;
    await ctx.electronApp.evaluate(({clipboard}) => { clipboard.readBuffer = () => Buffer.alloc(0); });
    const card = win.locator(editor);
    await card.focus();
    await win.keyboard.press('Control+End');
    await paste(win,editor,'新的一行');
    await expect.poll(async () => (await notes(win))[0].content).toBe(prose+'新的一行');
    await expect(win.locator(strip)).toBeHidden();
    await card.press('Control+z');
    await card.evaluate(el => { el.parentElement.scrollTop = 0; });
    await win.evaluate(() => new Promise(requestAnimationFrame));
    await select(win,editor,'北门集合');
    const before = await notes(win);
    const checklist = '- [x] 去车站\n- [ ] 打包行李\n- 带伞';
    await paste(win,editor,checklist);
    await expect(win.locator(action('paste'))).toBeVisible();
    await noOverlap(win);
    await shot(win,info,'paste');
    await win.keyboard.press('Escape');
    expect(await notes(win)).toEqual(before);
    expect(await depth(win)).toBe(0);
    await paste(win,editor,checklist);
    await expect(win.locator(action('paste'))).toBeVisible();
    await win.keyboard.press('Enter');
    expect((await notes(win))[0].content).toBe(prose.replace('北门集合',checklist));
    await card.press('Control+z');
    expect((await notes(win))[0].content).toBe(prose);
    await paste(win,editor,checklist);
    await win.locator(action('todo')).click();
    const list = await notes(win);
    expect(list[0].content).toBe(prose);
    expect(list[2].items.map(i=>[i.text,i.done])).toEqual([['去车站',true],['打包行李',false],['带伞',false]]);
    await win.locator('#btnUndo').click();
    await card.focus();
    await card.press('Control+End');
    const url = 'https://example.invalid/album?x=1&y=2';
    const requests = [];
    win.on('request',r=>requests.push(r.url()));
    await paste(win,editor,url);
    await expect(win.locator(action('paste'))).toBeVisible();
    await expect(win.locator(action('todo'))).toBeHidden();
    await win.keyboard.press('ArrowRight');
    await win.keyboard.press('Enter');
    expect((await notes(win))[2].content).toBe(url);
    expect(requests.filter(u=>u.includes('example.invalid'))).toEqual([]);
  } finally { await closeApp(ctx); }
});

async function dragTo(win, card, target) {
  const handle = win.locator(card+' .tl-plan');
  await handle.scrollIntoViewIfNeeded();
  await handle.hover();
  const at = await handle.boundingBox();
  await win.mouse.down();
  await win.mouse.move(at.x-18, at.y+10, {steps:4});
  await expect(win.locator('.plan-drops')).toBeVisible({timeout:2500});
  const dest = await win.locator(target).boundingBox();
  await win.mouse.move(dest.x + dest.width/2, dest.y + dest.height/2, {steps:9});
}
test('选中文本生成关联清单，拖到明天，保存关闭重开核对全部条目和连线', async ({},info) => {
  let ctx = await openApp({seed:trip(),enableMotion:true});
  try {
    const {win} = ctx;
    await size(ctx,1320,820);
    await select(win);
    await win.locator(action('todo')).click();
    const list = (await notes(win))[2];
    const id = list.items[0].id;
    await win.locator('#viewTodo').click();
    await expect(win.locator('[data-period=undated] '+row(id))).toHaveCount(1);
    await dragTo(win,row(id),'[data-period=tomorrow] h2');
    await expect(win.locator('[data-period=tomorrow]')).toHaveClass(/plan-target/);
    await shot(win,info,'drag');
    await win.mouse.up();
    const tomorrow = dayKey(Date.now(),1);
    await expect(win.locator('[data-period=tomorrow] '+row(id))).toHaveCount(1);
    await expect.poll(async () => (await ux01ReadData(ctx.userDataDir)).notes.find(n=>n.id===list.id)?.items[0]?.plannedDay).toBe(tomorrow);
    await quitKeepData(ctx.electronApp);
    ctx = await openApp({userDataDir:ctx.userDataDir});
    await expect(ctx.win.locator('[data-period=tomorrow] '+row(id))).toHaveCount(1);
    const saved = await notes(ctx.win);
    const origin = saved.find(n=>n.id==='trip');
    expect(origin.content).toBe(prose);
    expect(origin.links).toEqual([{targetId:list.id,label:''}]);
    expect(saved.find(n=>n.id===list.id).items).toEqual([{...list.items[0],plannedDay:tomorrow}, ...list.items.slice(1)]);
    expect(saved.find(n=>n.id===list.id).groupId).toBe('lake');
    await ctx.win.locator('#viewBoard').click();
    await expect(ctx.win.locator('.note-link-line')).toHaveCount(1);
  } finally { await closeApp(ctx); }
});

test('改期只写 plannedDay，取消、无日期、完成项、独立重复闹钟和键盘日期', async ({},info) => {
  const ctx = await openApp({seed:trip({viewMode:'todo'})});
  try {
    const {win} = ctx;
    await size(ctx);
    const read = async () => (await notes(win)).find(n=>n.id==='bag');
    const original = await read();
    await win.locator(row('water')).hover();
    await shot(win,info,'agenda');
    await dragTo(win,row('water'),'[data-plan=tomorrow]');
    await win.keyboard.press('Escape');
    await win.mouse.up();
    await expect(win.locator('.plan-drops,.plan-picker')).toHaveCount(0);
    expect(await depth(win)).toBe(0);
    expect(await read()).toEqual(original);
    await dragTo(win,row('water'),'[data-plan=undated]');
    await win.mouse.up();
    await expect(win.locator('[data-period=undated] '+row('water'))).toHaveCount(1);
    const changed = structuredClone(original);
    changed.items[0].plannedDay = '';
    expect(await read()).toEqual(changed);
    expect(await depth(win)).toBe(1);
    await win.locator('#btnUndo').click();
    expect(await read()).toEqual(original);
    await dragTo(win,row('water'),'[data-plan=pick]');
    await win.mouse.up();
    await expect(win.locator('.plan-picker input')).toBeFocused();
    await win.keyboard.press('Escape');
    expect(await read()).toEqual(original);
    await size(ctx,740,560);
    await win.emulateMedia({reducedMotion:'reduce'});
    await win.evaluate(()=> {state.settings.appearanceMode='dark'; applyTheme();});
    await win.locator(row('ticket')+' .tl-plan').press('Enter');
    const picker = win.locator('.plan-picker');
    await expect(picker).toBeVisible();
    await expect(win.locator('#toast')).toBeHidden();
    await shot(win,info,'picker');
    await picker.locator('input').fill('2029-02-25');
    await picker.locator('form button').press('Enter');
    const completed = structuredClone(original);
    completed.items[2].plannedDay='2029-02-25';
    expect(await read()).toEqual(completed);
    expect(await win.locator('#todoList').evaluate(el=>el.scrollWidth<=el.clientWidth+1)).toBe(true);
    await expect.poll(async () => (await ux01ReadData(ctx.userDataDir)).notes.find(n=>n.id==='bag').items[2].plannedDay).toBe('2029-02-25');
    const disk = (await ux01ReadData(ctx.userDataDir)).notes.find(n=>n.id==='bag');
    expect(disk.reminder).toEqual(original.reminder);
    expect(disk.content).toBe(original.content);
  } finally { await closeApp(ctx); }
});

test('最小窗口下从空正文粘贴，取消、改选与仅用键盘创建，锁定和无日期保护', async ({},info) => {
  const seed = trip({language:'en', appearanceMode:'dark',fontSize:17});
  seed.notes[0].content = '';
  seed.notes[1].contentLocked = true;
  const ctx = await openApp({seed});
  try {
    const {win} = ctx;
    await ctx.electronApp.evaluate(({clipboard}) => { clipboard.readBuffer = () => Buffer.alloc(0); });
    await size(ctx,640,420);
    const card = win.locator(editor);
    await card.click();
    const multi = '1. Coffee beans\n2. Camera and film\n3. Umbrella';
    await paste(win,editor,multi);
    await expect(win.locator(action('cancel'))).toBeVisible({timeout:3500});
    await win.locator(action('cancel')).click();
    expect(await depth(win)).toBe(0);
    expect((await notes(win))[0].content).toBe('');
    await paste(win,editor,multi);
    await expect(win.locator(action('paste'))).toBeVisible();
    await shot(win,info,'small');
    await win.keyboard.press('Tab');
    await win.keyboard.press('Enter');
    expect((await notes(win))[2].items.map(i=>i.text)).toEqual(['Coffee beans','Camera and film','Umbrella']);
    await win.locator('#viewTodo').click();
    await expect(win.locator(row('water')+' .tl-plan')).toHaveCount(0);
    await expect(win.locator('.todo-line:not([data-item]) .tl-plan')).toHaveCount(0);
    const task = row((await notes(win))[2].items[0].id);
    await win.locator(task+' .tl-plan').press('Enter');
    await expect(win.locator('.plan-picker')).toBeVisible();
    expect(await win.locator('.plan-picker').evaluate(el=>el.scrollWidth<=el.clientWidth+1)).toBe(true);
    await expect(win.locator('#toast')).toBeHidden();
    await shot(win,info,'small-picker');
    await win.keyboard.press('Enter');
    await expect(win.locator('[data-period=today] '+task)).toHaveCount(1);
    await win.locator('#btnUndo').click();
    await expect(win.locator('[data-period=undated] '+task)).toHaveCount(1);
    expect((await notes(win))[2].items[0].plannedDay).toBeUndefined();
  } finally { await closeApp(ctx); }
});
test('文档右键粘贴保留原选区，改用普通输入不会残留待确认操作', async () => {
  const ctx = await openApp({seed:trip({viewMode:'doc'})});
  try {
    const {win} = ctx;
    // Isolate the clipboard path including the browser image fallback.
    await ctx.electronApp.evaluate(({clipboard,nativeImage}) => {
      clipboard.readBuffer = () => Buffer.alloc(0);
      clipboard.readImage = () => nativeImage.createEmpty();
      clipboard.readText = () => '1. 胶卷\n2. 三脚架';
    });
    await win.evaluate(() => Object.defineProperty(navigator,'clipboard',{value:{read:async()=>[]}}));
    await win.locator('.doc-pick-item[data-id=trip]').click();
    await select(win,'#docContent','北门集合');
    await win.locator('#docContent').evaluate(el => {
      const box = getSelection().getRangeAt(0).getBoundingClientRect();
      el.dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,cancelable:true,clientX:box.x,clientY:box.y}));
    });
    await win.locator('.ctx-menu button:has(use[href="#ui-cm-paste"])').click();
    await expect(win.locator(action('paste'))).toBeVisible({timeout:3000});
    await expect(win.locator('#docContent')).toBeFocused();
    expect(await win.evaluate(()=>getSelection().toString())).toBe('北门集合');
    await win.keyboard.press('Escape');
    expect((await notes(win))[0].content).toBe(prose);
    await paste(win,'#docContent','• 水壶\n• 门票');
    await expect(win.locator(action('todo'))).toBeVisible();
    await win.keyboard.insertText('南门集合');
    await expect(win.locator(strip)).toBeHidden();
    expect((await notes(win))[0].content).toBe(prose.replace('北门集合','南门集合'));
    expect(await depth(win)).toBe(0);
    await win.keyboard.press('Control+z');
    expect((await notes(win))[0].content).toBe(prose);
  } finally { await closeApp(ctx); }
});
test('拖动中跨日取消本次操作，换时区也保留明确的本地日历日期', async () => {
  const ctx = await openApp({seed:trip({viewMode:'todo'})});
  try {
    const {win} = ctx;
    const cdp = await win.context().newCDPSession(win);
    const before = await notes(win);
    await dragTo(win,row('water'),'[data-plan=tomorrow]');
    // Advance only this renderer's clock between the press and release.
    await win.evaluate(() => {
      const clock = Date.now;
      window.resetClock = () => { Date.now=clock; };
      Date.now = () => clock()+86400000;
    });
    await win.mouse.up();
    await win.evaluate(() => window.resetClock());
    expect(await depth(win)).toBe(0);
    expect(await notes(win)).toEqual(before);
    try {
      for (const timezoneId of ['America/Los_Angeles','Asia/Shanghai']) {
        await cdp.send('Emulation.setTimezoneOverride',{timezoneId});
        const expected = await win.evaluate(() => { renderAll(); return TaskAgenda.dayKey(Date.now(),1); });
        await dragTo(win,row('water'),'[data-plan=tomorrow]');
        await win.mouse.up();
        await expect(win.locator('[data-period=tomorrow] '+row('water'))).toHaveCount(1);
        const item = (await notes(win)).find(n=>n.id==='bag');
        expect(item.items[0].plannedDay).toBe(expected);
        expect(item.reminder).toEqual(before[1].reminder);
      }
    } finally { await cdp.detach(); }
  } finally { await closeApp(ctx); }
});