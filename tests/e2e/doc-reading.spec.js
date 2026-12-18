const {test, expect} = require('@playwright/test');
const {openApp, closeApp, v128Note, v128DocSeed, UX01_PNG_1PX} = require('./app-fixture');

test('文档阅读：侧栏两态、封面、目录、沉浸与窄窗跳转不改原稿', async ({}, info) => {
  const raw = '[[img:pic]]\n## **出发**\n沿湖向西。\n```\n# 示例代码\n```\n' +
    '等一会儿，等对岸的灯亮起来。\n'.repeat(35) + '### 晚霞\n' + '日落\n'.repeat(24) + '## 回程\n末班车';
  const note = {...v128Note('lake', 0, 0, 1), content:raw, title:'湖边手记',
    images:[{id:'pic', src:UX01_PNG_1PX, w:220}], boardCover:{id:'pic',x:50,y:45,height:54}};
  const ctx = await openApp({seed:v128DocSeed([note, {...v128Note('short',0,0,2), content:'没有章节'}])});
  const {win} = ctx;
  const rail = win.locator('#btnSidebarToggle');
  const outline = win.locator('#docOutline');
  const items = outline.locator('button');
  const frame = async (width, height) => {
    await ctx.electronApp.evaluate(({BrowserWindow}, size) => BrowserWindow.getAllWindows()[0].setSize(...size), [width,height]);
    await expect.poll(() => win.evaluate(() => innerWidth)).toBe(width);
  };
  const centered = async () => {
    const canvas = await win.locator('#canvas').boundingBox();
    const editor = await win.locator('.doc-editor').boundingBox();
    expect(Math.abs(canvas.x + canvas.width/2 - editor.x - editor.width/2)).toBeLessThan(10);
  };
  try {
    await win.emulateMedia({reducedMotion:'reduce'});
    await frame(1420,820);
    await win.locator('.doc-pick-item[data-id=lake]').click();
    await expect(items).toHaveText(['出发','晚霞','回程']);
    await win.locator('#btnDocPreview').click();
    await expect(win.locator('#docContent [role=heading]')).toHaveText(['出发','晚霞','回程']);
    await expect(win.locator('#docContent b')).toHaveText('出发');
    for (const expanded of [true,false]) {
      await expect(rail).toHaveAttribute('aria-expanded', String(expanded));
      const editor = await win.locator('.doc-editor').boundingBox();
      expect((await outline.boundingBox()).x).toBeGreaterThan(editor.x + editor.width);
      expect((await win.locator('#docContent img').boundingBox()).width).toBeCloseTo(editor.width,0);
      await win.locator('#btnDocOutline').click();
      await expect(outline).toBeHidden();
      await centered();
      await win.locator('#btnDocOutline').click();
      await items.nth(1).click();
      await expect(items.nth(1)).toHaveAttribute('aria-current','location');
      const bar = await win.locator('.doc-toolbar').boundingBox();
      const target = await win.locator('#docContent [role=heading]').nth(1).boundingBox();
      expect(target.y).toBeGreaterThan(bar.y + bar.height);
      expect(target.y).toBeLessThan(bar.y + bar.height + 45);
      await win.locator('#btnDocPreview').click();
      await win.locator('#btnDocPreview').click();
      const restored = await win.locator('#docContent [role=heading]').nth(1).boundingBox();
      expect(Math.abs(restored.y - target.y)).toBeLessThan(3);
      await win.locator('#btnDocWriting').click();
      await expect(win.locator('#filterbar')).toBeHidden();
      await expect(win.locator('#workspaceHeader')).toBeHidden();
      await win.keyboard.press('Control+f');
      await win.locator('#docFindInput').fill('末班车');
      await expect(win.locator('#docFindCount')).toHaveText('1 / 1');
      await win.keyboard.press('Escape');
      await expect(win.locator('#btnDocWriting')).toHaveAttribute('aria-pressed','true');
      await win.keyboard.press('Escape');
      await expect(rail).toHaveAttribute('aria-expanded', String(expanded));
      await expect(win.locator('#workspaceHeader')).toBeVisible();
      await items.first().click();
      if (expanded) await rail.click();
    }
    await frame(640,680);
    await expect(outline).toBeHidden();
    await win.locator('#btnDocOutline').click();
    await expect(outline).toBeInViewport();
    await win.screenshot({path:info.outputPath('outline.png')});
    await items.last().click();
    await expect(outline).toBeHidden();
    await expect(win.locator('#docContent [role=heading]').last()).toBeInViewport();
    await win.locator('#btnDocPreview').click();
    expect(await win.evaluate(() => state.notes[0].content)).toBe(raw);
    await expect(win.locator('#docContent [role=heading]')).toHaveCount(0);
    await win.locator('#btnDocBack').click();
    await frame(1420,820);
    await win.locator('.doc-pick-item[data-id=short]').click();
    await expect(win.locator('#btnDocOutline')).toBeHidden();
    await centered();
    await rail.click();
    await centered();
  } finally { await closeApp(ctx); }
});

test('文档写作：选区加粗和撤销、动态目录、阅读时长开关及原稿恢复', async () => {
  const raw = '湖边手记';
  const ctx = await openApp({seed:v128DocSeed([{...v128Note('draft',0,0,1),content:raw}])});
  const {win} = ctx;
  const content = win.locator('#docContent');
  const open = () => win.locator('.doc-pick-item').click();
  try {
    await win.emulateMedia({reducedMotion:'reduce'});
    await open();
    await content.press('Control+a');
    await win.locator('#selectionTools [data-format=bold]').click();
    await expect(content.locator('b,strong')).toHaveText(raw);
    await content.press('Control+z');
    await expect(content.locator('b,strong')).toHaveCount(0);
    await content.press('Control+Home');
    await win.keyboard.insertText('## ');
    await expect(win.locator('#docOutline button')).toHaveText(raw);
    await content.press('Control+z');
    await expect(win.locator('#docOutline button')).toHaveCount(0);
    await expect(content).toHaveText(raw);
    await expect(win.locator('#docReadTime')).toHaveText('阅读约 1 分钟');
    await win.locator('#btnDocMore').click();
    await win.locator('#btnDocReadTime').click();
    await expect(win.locator('#docReadTime')).toBeHidden();
    await win.locator('#btnDocWriting').click();
    await win.locator('#btnDocBack').click();
    await expect(win.locator('#filterbar')).toBeVisible();
    await open();
    await expect(win.locator('#docReadTime')).toBeHidden();
    await expect(win.locator('#btnDocWriting')).toHaveAttribute('aria-pressed','false');
    await expect(content).toHaveText(raw);
  } finally { await closeApp(ctx); }
});
