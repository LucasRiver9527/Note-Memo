const { test, expect } = require('@playwright/test');
const { openApp, closeApp, quitKeepData, v128Note, UX01_PNG_1PX } = require('./app-fixture');

test('跨视图预览和勾选后，旧工作区的原文、位置、钉窗、提醒与配色仍可恢复', async () => {
  const raw = '[[img:pic]]\n## **湖边日落**\n18:42 ==集合==';
  const reminder = { enabled:true, time:Date.now() + 4 * 86400000, fired:false };
  const settings = { themeId:'sunset', accent:'#855c84', noteRadius:7, fontSize:18 };
  const seed = {
    version:2, settings:{ ...settings, lastSeenVersion:'1.3.8', viewMode:'board', desktopSnap:false },
    groups:[{ id:'lake', name:'周末', color:'#388652' }], trash:[],
    notes:[
      { ...v128Note('journal', 48, 64, 1), content:raw, preview:true, groupId:'lake',
        images:[{id:'pic',src:UX01_PNG_1PX,w:220}], boardCover:{id:'pic',x:50,y:50,height:42} },
      { ...v128Note('bag', 406, 64, 2), type:'todo', items:[{id:'lens',text:'镜头',done:false}] },
      { ...v128Note('pier', 86, 338, 3), desktopPin:true, reminder }
    ]
  };
  let ctx = await openApp({seed});
  const checkPin = async () => {
    const pinned = () => ctx.electronApp.windows().find(p => p.url().endsWith('/note.html?id=pier'));
    await expect.poll(() => !!pinned()).toBe(true);
    await expect(pinned().locator('#dnTitle')).toHaveValue('PIER');
  };
  try {
    await checkPin();
    const {win} = ctx;
    const heading = win.locator('[data-id=journal] .note-preview [role=heading]');
    await expect(heading).toHaveText('湖边日落');
    await win.keyboard.press('Control+k');
    await expect(win.locator('#searchInput')).toBeFocused();
    await win.keyboard.press('Escape');
    await win.locator('#viewMemo').click();
    await expect(heading.locator('b,strong')).toHaveText('湖边日落');
    await win.locator('.memo-row[data-id=bag] input[type=checkbox]').check();
    await win.locator('#viewTodo').click();
    await expect(win.locator('.todo-line[data-item=lens]')).toHaveClass(/done/);
    await win.locator('#viewDoc').click();
    await win.locator('.doc-pick-item[data-id=journal]').click();
    await expect(win.locator('#docContent')).toContainText('湖边日落');
    await win.locator('#btnDocBack').click();
    await win.locator('#viewBoard').click();
    await win.evaluate(() => saveNow());
    await quitKeepData(ctx.electronApp);
    ctx = await openApp({userDataDir:ctx.userDataDir});
    await checkPin();
    const saved = await ctx.win.evaluate(() => ({notes:state.notes, settings:state.settings}));
    expect(saved.settings).toMatchObject(settings);
    expect(saved.notes.find(n => n.id === 'journal')).toMatchObject({
      content:raw, positionAll:{x:48,y:64}, w:240, h:200, groupId:'lake'
    });
    expect(saved.notes.find(n => n.id === 'pier')).toMatchObject({desktopPin:true,reminder});
    expect(saved.notes.find(n => n.id === 'bag').items[0].done).toBe(true);
  } finally { await closeApp(ctx); }
});

test('密集关联的长标签避开卡片和相邻标签，省略后仍可编辑全文', async () => {
  const notes = [[40,55],[348,55],[660,55],[40,348],[348,348],[660,348]]
    .map(([x,y],i) => ({...v128Note('n'+i,x,y,i+1),links:[]}));
  const links = [[0,1,'准备物品和路线'],[1,0,'地点'],[1,2,'向西走到木桥尽头'],[3,4,'和朋友确认一下时间'],
    [4,5,'天气与日落时间'],[0,4,'拍摄清单'],[4,0,'往返时间'],[1,3,'拍摄注意事项'],
    [2,4,'领取照片'],[1,5,'咖啡'],[0,2,'照相机备用电池与存储卡']];
  for (const [a,b,label] of links) notes[a].links.push({targetId:'n'+b,label});
  const ctx = await openApp({seed:{settings:{viewMode:'board'},notes,groups:[],trash:[]}});
  const {win} = ctx;
  try {
    const labels = win.locator('#canvasLinks g rect');
    await expect(labels).toHaveCount(links.length);
    expect(await labels.evaluateAll(elements => {
      const boxes = Array.from(document.querySelectorAll('#board .note'), n => n.getBoundingClientRect());
      return elements.every(el => {
        const b = el.getBoundingClientRect();
        if (boxes.some(r => r.left < b.right && r.right > b.left && r.top < b.bottom && r.bottom > b.top)) return false;
        boxes.push(b);
        return true;
      });
    })).toBe(true);
    const group = win.locator('#canvasLinks g[data-from=n0][data-to=n1]');
    await expect(group.locator('text')).toHaveText(/…$/);
    await expect(group.locator('title')).toHaveText('准备物品和路线');
    await group.locator('text').dblclick();
    await expect(win.locator('#pmInput')).toHaveValue('准备物品和路线');
    await win.keyboard.press('Escape');
  } finally { await closeApp(ctx); }
});
