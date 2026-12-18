const { test, expect } = require('@playwright/test');
const { openApp, closeApp, v128Note } = require('./app-fixture');

function seed() {
  const note = (id, fields) => ({ ...v128Note(id, 40, 40, 1), groupId: 'lake', ...fields });
  const src = 'data:image/svg+xml;base64,' + Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="80" height="60"><rect width="80" height="60" fill="#6499ab"/></svg>').toString('base64');
  const notes = [
    note('ink', { title: '画个日落', content: '下午出发', ink: [{ tool: 'pen', width: 3, color: '#265869', points: [[31,90],[142,96]] }] }),
    note('bag', { title: '出门前', type: 'todo', items: [{id:'hat',text:'帽子',done:false},{id:'water',text:'水',done:true}] }),
    note('photo', { title: '老码头', content: '沿湖向西\n[[img:scene]]', images: [{id:'scene',src,w:100}] }),
    note('clock', { title: '专注计时', x:340, positionAll:{x:340,y:40}, content: '', gadget: {kind:'timer', minutes:25, remaining:1500000, text:'整理拍摄计划'} }),
    ...Array.from({length:8}, (_,i) => note('page'+i, {title:'记录 '+i, content:'今天的日落'}))
  ];
  return {settings:{viewMode:'memo',language:'zh',sortMode:'custom',noteOrder:notes.map(n=>n.id)},
    notes, groups:[{id:'lake',name:'下班后',color:'#138856'}], trash:[]};
}

test('备忘录连续阅读、原图与笔迹、选区格式、详情返回和页内筛选排序', async () => {
  const data = seed();
  const ctx = await openApp({seed:data});
  const {win} = ctx;
  try {
    const row = id => win.locator('.memo-row[data-id="'+id+'"]');
    await expect(row('ink').locator('.memo-drawing path')).toHaveAttribute('d', 'M 31 90 L 142 96');
    const photo = row('photo');
    await expect(photo.locator('.memo-photo img')).toHaveAttribute('src', data.notes[2].images[0].src);
    await expect(photo.locator('.inline-img')).toBeHidden();
    await photo.locator('.note-content').click();
    await expect(photo.locator('.inline-img')).toBeVisible();
    await expect(photo.locator('.memo-photo')).toBeHidden();
    await row('ink').locator('.note-title').focus();
    await photo.locator('.memo-photo').click();
    await win.locator('#btnDocBack').click();
    await expect(photo.locator('.memo-photo')).toBeFocused();
    const entry = row('page4');
    const editor = entry.locator('.note-content');
    await editor.click();
    await win.keyboard.press('Control+a');
    await entry.locator('.memo-bold').click();
    await expect(editor.locator('b,strong')).toHaveText('今天的日落');
    await win.keyboard.press('Control+z');
    await expect(editor.locator('b,strong')).toHaveCount(0);
    await expect(editor).toHaveText('今天的日落');
    const y = await win.locator('#canvas').evaluate(el=>el.scrollTop);
    expect(y).toBeGreaterThan(0);
    await entry.locator('.memo-open-detail').click();
    await win.locator('#btnDocBack').click();
    await expect(editor).toBeFocused();
    expect(await win.locator('#canvas').evaluate(el=>el.scrollTop)).toBe(y);
    await win.locator('#memoSort').selectOption('title');
    await expect(win.locator('#sortMode')).toHaveValue('title');
    await win.locator('#memoScope').click();
    const scope = win.locator('#workspaceScope');
    await expect(scope).toBeVisible();
    const anchor = await win.locator('#memoScope').boundingBox();
    const popup = await scope.boundingBox();
    expect(popup.x).toBeLessThanOrEqual(anchor.x);
    expect(popup.x + popup.width).toBeGreaterThan(anchor.x + anchor.width);
    expect(popup.y).toBeCloseTo(anchor.y + anchor.height + 7, 0);
    await scope.getByText('下班后').click();
    await expect(win.locator('#workspaceTitle')).toHaveText('下班后');
    const saved = await win.evaluate(()=>state.notes.map(n=>[n.id,n.content,n.ink]));
    expect(saved.find(([id])=>id==='photo')[1]).toBe(data.notes[2].content);
    expect(saved.find(([id])=>id==='ink')[2]).toEqual(data.notes[0].ink);
  } finally { await closeApp(ctx); }
});

test('备忘录清单原位计数，专注文字可定位，计时与画布共享', async () => {
  const ctx = await openApp({seed:seed()});
  const {win} = ctx;
  try {
    const tasks = win.locator('.memo-row[data-id=bag]');
    await expect(tasks.locator('.memo-progress')).toHaveText('1/2');
    await tasks.locator('input[type=checkbox]').first().check();
    await expect(tasks.locator('.memo-progress')).toHaveText('2/2');
    const search = win.locator('#searchInput');
    await search.fill('拍摄');
    const timer = win.locator('.memo-row.gadget-timer');
    await timer.locator('.gadget-note-toggle').click();
    await expect(timer.locator('.gadget-focus-text')).toBeHidden();
    await expect(timer.locator('.memo-search-locate')).toBeVisible();
    await timer.locator('.memo-search-locate').click();
    await expect(timer.locator('.gadget-focus-text')).toBeFocused();
    expect(await timer.locator('.gadget-focus-text').evaluate(el=>el.value.slice(el.selectionStart,el.selectionEnd))).toBe('拍摄');
    await search.fill('');
    await timer.locator('.gadget-start').click();
    await expect(timer).toHaveAttribute('data-running', '');
    await win.locator('#viewBoard').click();
    await expect(win.locator('#memoHeading')).toBeHidden();
    await win.locator('#board .gadget-start').click({timeout:3000});
    await win.locator('#viewMemo').click();
    await expect(timer.locator('.gadget-start')).toBeEnabled();
    await expect(timer).not.toHaveAttribute('data-running', '');
    await expect(tasks.locator('.memo-progress')).toHaveText('2/2');
  } finally { await closeApp(ctx); }
});

test('备忘录专注计时可编辑时长、备注，首次点击即可计时，暂停重置不丢备注', async () => {
  const data = seed();
  data.notes = data.notes.filter(n => n.id === 'clock');
  data.notes[0].gadget = {kind:'timer', minutes:50, remaining:2998000, text:''};
  const ctx = await openApp({seed:data});
  const {win} = ctx;
  const timer = win.locator('.memo-row.gadget-timer');
  const start = timer.locator('.gadget-start');
  const reset = timer.locator('.gadget-reset');
  const duration = timer.locator('.gadget-duration-toggle');
  const minutes = timer.getByRole('spinbutton');
  const text = timer.locator('.gadget-focus-text');
  try {
    await expect(timer.getByRole('timer')).toHaveText('49:58');
    await expect(start).toHaveAccessibleName('继续');
    await expect(duration).toBeDisabled();
    await expect(duration).toHaveAttribute('title', '重置本轮后可修改时长');
    await reset.click();
    await expect(duration).not.toHaveAttribute('title');
    await duration.click();
    await minutes.fill('181');
    await expect(timer.locator('.gadget-duration-save')).toBeDisabled();
    await minutes.press('Escape');
    await expect(timer.getByRole('timer')).toHaveText('50:00');
    await duration.click();
    await minutes.fill('180');
    await timer.locator('.gadget-duration-save').click();
    await expect(timer.getByRole('timer')).toHaveText('3:00:00');
    await expect(duration).toHaveText('3 小时');
    await expect(text).toBeHidden();
    await timer.locator('.gadget-note-toggle').click();
    await text.fill('整理照片');
    await start.click();
    await expect(start).toHaveAccessibleName('暂停');
    await expect(timer.getByRole('status')).toHaveText('专注中');
    await expect(duration).toBeDisabled();
    await expect.poll(() => timer.locator('progress').evaluate(el=>el.value)).toBeGreaterThan(0);
    await start.click();
    await expect(start).toHaveAccessibleName('继续');
    await start.click();
    await expect(start).toHaveAccessibleName('暂停');
    await reset.click();
    await expect(timer.getByRole('timer')).toHaveText('3:00:00');
    await expect(text).toHaveValue('整理照片');
  } finally { await closeApp(ctx); }
});
