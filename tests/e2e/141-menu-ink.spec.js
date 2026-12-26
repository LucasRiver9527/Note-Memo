const {test,expect}=require('@playwright/test');
const {openApp,closeApp,v128Note,EXPECTED_VERSION}=require('./app-fixture');

async function start(dark=false) {
  const ctx=await openApp({ enableMotion:true,seed:{
    settings:{lastSeenVersion:EXPECTED_VERSION,viewMode:'board',appearanceMode:dark?'dark':'light',menuAcrylic:true,topBarAcrylic:true},
    notes:[{...v128Note('lake',36,36,1),title:'湖畔骑行',content:'周六下午，沿湖慢慢骑。',color:'#b6f4dc',w:270,h:218},
      {...v128Note('sun',370,36,2),title:'蓝调时刻',content:'日落后再等十分钟。',color:'#cee6ff',w:270,h:218}],
    groups:[],trash:[]
  }});
  await ctx.electronApp.evaluate(({BrowserWindow},dark)=>{
    const main=BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().includes('index.html'));
    main.setSize(...(dark?[640,480]:[1120,720]));
  },dark);
  return ctx;
}

async function shot(w,name){
  await w.evaluate(()=>document.fonts.ready);
  await w.screenshot({path:test.info().outputPath(name+'.png'),animations:'disabled',scale:'css'});
}

test('141 menu ink surfaces',async()=>{
  const ctx=await start(),w=ctx.win;
  try{
    const card=w.locator('.note[data-id=lake]');
    await card.locator('.note-content').click({button:'right',position:{x:22,y:18}});
    await w.locator('.cm-disclosure',{hasText:'格式'}).click();
    const panel=w.locator('.cm-submenu:visible');
    await panel.locator('.swatch').nth(1).click();
    await expect(panel.locator('.swatch').nth(1)).toHaveAttribute('aria-pressed','true');
    await expect(panel.locator('.swatch.active')).toHaveCount(1);
    await w.mouse.move(20,50);
    await shot(w,'menu');
    await w.mouse.click(1020,555);
    await w.locator('#btnCanvasDraw').click();
    const tools=w.locator('#canvasInkTools');
    await tools.locator('[data-ink-tool="marker"]').click();
    await tools.locator('[data-ink-color="#00796d"]').click();
    const box=await card.boundingBox();
    await w.mouse.move(box.x+19,box.y+89);
    await w.mouse.down();
    await w.mouse.move(box.x+103,box.y+85,{steps:8});
    await w.mouse.move(box.x+171,box.y+87,{steps:8});
    await w.mouse.up();
    await expect(card.locator('.canvas-ink path')).toHaveAttribute('stroke','#00796d');
    await shot(w,'ink');
    await w.keyboard.press('Escape');
    await expect(w.locator('#btnCanvasDraw')).toBeFocused();
  }finally{await closeApp(ctx)}
});

test('141 menu ink keyboard, palette and narrow reduced motion',async()=>{
  const ctx=await start(true),w=ctx.win;
  try{
    await w.emulateMedia({reducedMotion:'reduce'});
    const opener=w.locator('.note[data-id=lake] .t-more');
    await opener.press('Enter');
    const menu=w.locator('.ctx-menu');
    await expect(menu.locator('.cm-mode')).toBeFocused();
    await w.keyboard.press('ArrowDown');
    await expect(menu.locator('.cm-clipboard button').first()).toBeFocused();
    await w.keyboard.press('ArrowRight');
    await expect(menu.locator('.cm-clipboard button').nth(1)).toBeFocused();
    const format=menu.locator('.cm-disclosure',{hasText:'格式'});
    const side=await menu.evaluate(m=>m.classList.contains('cm-left')?'ArrowLeft':'ArrowRight');
    await format.press(side);
    const sub=menu.locator('.cm-submenu:visible');
    await expect(sub.locator('button').first()).toBeFocused();
    await w.keyboard.press('End');
    await expect(sub.locator('.swatch').last()).toBeFocused();
    await w.keyboard.press('Space');
    await expect(sub.locator('.swatch').last()).toHaveAttribute('aria-pressed','true');
    await shot(w,'menu-dark');
    await w.keyboard.press('Escape');
    await expect(format).toBeFocused();
    await w.keyboard.press('Escape');
    await expect(opener).toBeFocused();
    await w.locator('#btnWorkspaceNav').click();
    await w.locator('#btnCanvasDraw').click();
    const tools=w.locator('#canvasInkTools');
    await expect(tools.locator('[data-ink-tool=pen]')).toBeFocused();
    await w.keyboard.press('ArrowRight');
    await w.keyboard.press('Enter');
    await expect(tools.locator('[data-ink-tool=marker]')).toHaveAttribute('aria-pressed','true');
    const width=w.locator('#canvasInkWidth');
    await width.press('ArrowRight');
    await expect(width).toHaveValue('11');
    await w.keyboard.press('Tab');
    await w.keyboard.press('End');
    await w.keyboard.press('Space');
    await expect(tools.locator('.ink-swatch').last()).toHaveAttribute('aria-pressed','true');
    await expect(tools.locator('.ink-swatch[aria-pressed=true]')).toHaveCount(1);
    expect(await tools.evaluate(t=>t.scrollWidth<=t.clientWidth && getComputedStyle(t).animationName==='none')).toBe(true);
    await shot(w,'ink-dark');
    await tools.locator('[data-ink-tool=eraser]').press('Enter');
    await expect(width).toBeDisabled();
    await expect(tools.locator('.ink-swatch:enabled')).toHaveCount(0);
    await w.keyboard.press('Escape');
    await expect(w.locator('#btnWorkspaceNav')).toBeFocused();
  }finally{await closeApp(ctx)}
});
