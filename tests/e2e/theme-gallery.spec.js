const {test, expect} = require('@playwright/test');
const {openApp, closeApp, quitKeepData, v128Note, EXPECTED_VERSION} = require('./app-fixture');

const seed = () => ({
  settings:{language:'zh', lastSeenVersion:EXPECTED_VERSION, themeId:'sunset', appearanceMode:'auto',
    accent:'#855c84', noteColor:'#ffe492', noteColorFollowsTheme:false, noteRadius:7,
    groupOrders:{all:['lake']}, backupDir:'D:\\test-backups', reminderVolume:47, boardShowUpdated:true},
  notes:[{...v128Note('lake',0,0,1),color:'#c3fae6',content:'湖边日落'}], groups:[], trash:[]
});
const choose = (win,id) => win.locator('[data-theme-id="'+id+'"] .theme-choice').click();

test('外观主题库保留旧色值，系统明暗动态更新且不覆盖自选强调色和原有便签', async () => {
  let ctx = await openApp({seed:seed()});
  try {
    const {win} = ctx;
    await win.emulateMedia({colorScheme:'light',reducedMotion:'reduce'});
    await win.locator('#btnSettings').click();
    await expect(win.locator('#featuredThemes .theme-choice')).toHaveCount(6);
    await expect(win.locator('#extraThemeName')).toHaveText('暮色·经典');
    expect(await win.evaluate(()=>[currentBg(),state.settings.accent])).toEqual(['#241820','#855c84']);
    await choose(win,'system');
    await expect(win.locator('body')).toHaveClass(/light-mode/);
    await win.locator('#accentSwatches button').nth(2).click();
    const accent = await win.evaluate(()=>state.settings.accent);
    await win.emulateMedia({colorScheme:'dark',reducedMotion:'reduce'});
    await expect(win.locator('body')).not.toHaveClass(/light-mode/);
    expect(await win.evaluate(()=>[currentBg(),state.settings.accent,defaultNoteColor(),state.notes[0].color]))
      .toEqual(['#171c22',accent,'#ffe492','#c3fae6']);
    await win.locator('[data-mode=light]').click();
    await expect(win.locator('body')).toHaveClass(/light-mode/);
    await win.emulateMedia({colorScheme:'light'});
    await win.emulateMedia({colorScheme:'dark'});
    await expect(win.locator('body')).toHaveClass(/light-mode/);
    await choose(win,'sea-salt');
    expect(await win.evaluate(()=>currentBg())).toBe('#edf6fc');
    await win.evaluate(()=>saveNow());
    await quitKeepData(ctx.electronApp);
    ctx = await openApp({userDataDir:ctx.userDataDir});
    expect(await ctx.win.evaluate(()=>[state.settings.themeId,currentBg(),state.settings.noteRadius,state.notes[0].content]))
      .toEqual(['sea-salt','#edf6fc',7,'湖边日落']);
  } finally { await closeApp(ctx); }
});

test('个人主题支持取消、创建、编辑和删除，重置外观不动个人主题或非外观配置', async () => {
  const ctx = await openApp({seed:seed()});
  const {win} = ctx;
  const errors = [];
  win.on('pageerror',err=>errors.push(err.message));
  try {
    await win.emulateMedia({reducedMotion:'reduce'});
    await win.locator('#btnSettings').click();
    const before = await win.evaluate(()=>JSON.stringify(state.settings));
    await win.locator('#btnAddTheme').click();
    await win.locator('#teName').fill('取消草稿');
    await win.keyboard.press('Escape');
    await expect(win.locator('.theme-editor-modal')).toHaveCount(0);
    expect(await win.evaluate(()=>JSON.stringify(state.settings))).toBe(before);
    await win.locator('#btnAddTheme').click();
    await win.locator('#teName').fill('雨后');
    await win.locator('#teBg').fill('#132638');
    await win.locator('#teOk').click();
    await expect(win.locator('.theme-card.custom.active .tname')).toHaveText('雨后');
    expect(await win.evaluate(()=>currentBg())).toBe('#132638');
    await win.locator('.theme-action').first().click();
    await win.locator('#teName').fill('蓝调');
    await win.locator('#teOk').click();
    await expect(win.locator('.theme-card.custom .tname')).toHaveText('蓝调');
    await win.locator('#btnResetTheme').click();
    await win.locator('#cmCancel').click();
    expect(await win.evaluate(()=>currentBg())).toBe('#132638');
    await win.locator('#btnResetTheme').click();
    await win.locator('#cmOk').click();
    const original = seed().settings;
    const settings = await win.evaluate(()=>state.settings);
    expect(settings.themeId).toBe('mint');
    expect(settings.noteRadius).toBe(18);
    for (const key of ['groupOrders','backupDir','boardShowUpdated','reminderVolume']) {
      expect(settings[key]).toEqual(original[key]);
    }
    expect(settings.customThemes.map(p=>p.name)).toEqual(['蓝调']);
    await win.locator('.theme-card.custom .theme-choice').click();
    await win.locator('.theme-action').last().click();
    await win.locator('#cmOk').click();
    await expect(win.locator('.theme-card.custom')).toHaveCount(0);
    expect(await win.evaluate(()=>state.settings.themeId)).toBe('mint');
    expect(errors).toEqual([]);
  } finally { await closeApp(ctx); }
});

test('外观设置在英文大字号和浅色强调色下保持可读，窄窗可以展开预览', async () => {
  const data = seed();
  Object.assign(data.settings, {language:'en', fontSize:19, accent:'#ffff86', noteTextColor:'#fffcfa',
    themeId:'sea-salt', topBarAcrylic:true, glass:true, noteShadow:2});
  const ctx = await openApp({seed:data});
  const {win} = ctx;
  try {
    await win.locator('#btnSettings').click();
    await win.setViewportSize({width:640,height:720});
    const preview = win.locator('.appearance-preview');
    await expect(preview.locator('.preview-workspace')).toBeHidden();
    await preview.locator('summary').click();
    await expect(preview.locator('.preview-workspace')).toBeVisible();
    await preview.locator('summary').click();
    const layout = await win.evaluate(() => {
      const css = getComputedStyle(document.documentElement);
      const main = document.querySelector('.appearance-controls');
      return {
        overflow:main.scrollWidth - main.clientWidth,
        wrapped:Array.from(document.querySelectorAll('.sp-nav-item span')).some(text => text.offsetHeight > 32),
        ink:NoteLogic.contrastRatio(css.getPropertyValue('--settings-ink'),currentBg()),
        saved:state.settings.noteTextColor
      };
    });
    expect(layout.overflow).toBeLessThanOrEqual(1);
    expect(layout.wrapped).toBe(false);
    expect(layout.ink).toBeGreaterThanOrEqual(4.5);
    expect(layout.saved).toBe('#fffcfa');
    await win.locator('[data-app-module=note]').click();
    await expect(win.locator('#noteShadow')).toHaveAttribute('aria-valuetext','Medium');
    await win.locator('#noteShadow').press('ArrowRight');
    await expect(win.locator('#noteShadowValue')).toHaveText('Strong');
  } finally { await closeApp(ctx); }
});
