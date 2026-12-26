const {test,expect}=require('@playwright/test');
const {openApp,closeApp,v128Note,EXPECTED_VERSION,ux01ReadData}=require('./app-fixture');

function fixture(dark=false) {
  return {
    settings:{lastSeenVersion:EXPECTED_VERSION,viewMode:'board',appearanceMode:dark?'dark':'light',
      language:dark?'en':'zh',noteToolbarCompact:false},
    groups:[],trash:[],notes:[
      {...v128Note('trip',26,28,1),w:268,title:'湖畔骑行',content:'周六下午，沿湖慢慢骑。',color:'#b6f4dc'},
      {...v128Note('pack',330,28,2),w:268,title:'行前准备',content:'相机、雨衣和水。',color:'#ffeaac'}
    ]
  };
}
async function shot(win,name) {
  await win.screenshot({path:test.info().outputPath(name+'.png'),scale:'css',animations:'disabled'});
}
test('141 feedback: failed save, routine notice, retry without losing edit',async()=>{
  const ctx=await openApp({seed:fixture()});
  const {win,electronApp}=ctx;
  try {
    await electronApp.evaluate(({ipcMain})=>{
      const original=ipcMain._invokeHandlers.get('data:save');
      ipcMain.removeHandler('data:save');
      ipcMain.handle('data:save',()=>{
        ipcMain.removeHandler('data:save');
        ipcMain.handle('data:save',original);
        throw new Error('synthetic write failure');
      });
    });
    const input=win.locator('.note[data-id=trip] .note-title');
    await input.fill('湖畔骑行 · 周末');
    const warning=win.locator('#saveWarning');
    await expect(warning).toBeVisible();
    await win.evaluate(()=>toast(t('canvas_pan_hint')));
    const danger=win.locator('#toast [data-tone=error]');
    await expect(danger).toContainText('保存失败');
    await expect(input).toBeFocused();
    await expect(win.locator('#toast .feedback-item')).toHaveCount(2);
    await expect(danger.getByRole('button')).toHaveText('重试保存');
    expect(await win.evaluate(()=>$('#saveWarning').getBoundingClientRect().bottom <
      $('#toast [data-tone=info]').getBoundingClientRect().top)).toBe(true);
    await shot(win,'save-retry');
    await warning.getByRole('button').click();
    await expect(warning).toBeHidden();
    await expect(danger).toHaveCount(0);
    expect((await ux01ReadData(ctx.userDataDir)).notes[0].title).toBe('湖畔骑行 · 周末');
  } finally {await closeApp(ctx)}
});

test('141 feedback: compact keyboard undo survives a warning and another notice',async()=>{
  const ctx=await openApp({seed:fixture(true),enableMotion:true});
  const {win}=ctx;
  try {
    await win.setViewportSize({width:640,height:420});
    await win.emulateMedia({reducedMotion:'reduce'});
    await win.locator('.note[data-id=trip]').hover();
    await win.locator('.note[data-id=trip] .t-del').click();
    await expect(win.locator('#board .note')).toHaveCount(1);
    await win.evaluate(()=>{
      toast(t('history_warning'),{tone:'warning'});
      toast(t('canvas_pan_hint'));
    });
    const undo=win.locator('#toast button');
    await expect(undo).toBeVisible();
    await expect(win.locator('#toast [data-tone=warning]')).toContainText('history');
    await undo.focus();
    await win.keyboard.press('ArrowLeft');
    expect(await undo.evaluate(b=>getComputedStyle(b).outlineStyle)).not.toBe('none');
    await expect.poll(()=>win.locator('#toast').evaluate(t=>{
      const r=t.getBoundingClientRect();
      return r.x>=0 && r.right<=innerWidth && r.bottom<=innerHeight && t.scrollWidth<=t.clientWidth+1;
    })).toBe(true);
    await shot(win,'undo-dark');
    await undo.press('Enter');
    await expect(win.locator('.note[data-id=trip]')).toHaveCount(1);
    await expect(undo).toHaveCount(0);
    await expect(win.locator('#toast [data-tone=warning]')).toBeVisible();
    await win.evaluate(()=>toast(t('history_copied'),{tone:'success'}));
    await expect(win.locator('#toast [data-tone=success]')).toBeVisible();
  } finally {await closeApp(ctx)}
});
