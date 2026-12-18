const { test, expect } = require('@playwright/test');
const { openApp, closeApp, v128Note, EXPECTED_VERSION } = require('./app-fixture');

const wallpaper = 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="1000" height="760"><defs><linearGradient id="sky" x2="1" y2=".4"><stop stop-color="#1b3051"/><stop offset="1" stop-color="#df9974"/></linearGradient></defs><rect width="1000" height="760" fill="url(#sky)"/><circle cx="610" cy="260" r="92" fill="#fff3c2"/><path fill="#496378" d="M0 550 265 335 410 465 650 340 835 500 1000 440V760H0Z"/></svg>');

function sample() {
  const card = (id, x, y, color, title, content) => ({
    ...v128Note(id, x, y, 1), w: 262, h: 210, color, title, content, groupId: 'week'
  });
  return {
    settings: { lastSeenVersion: EXPECTED_VERSION, appearanceMode: 'light', viewMode: 'board', sortMode: 'custom' },
    groups: [{ id: 'week', name: '周末计划', color: '#198260' }], trash: [],
    notes: [
      { ...card('pack', 20, 18, '#ffef9c', '出发前的准备', ''), type: 'todo',
        items: [{ id: 'weather', text: '确认天气', done: true }, { id: 'map', text: '下载离线地图', done: false }],
        reminder: { enabled: true, time: new Date(Date.now() + 86400000).toISOString(), fired: false } },
      card('route', 20, 246, '#bcebd0', '湖边步道', '**北门集合**\n沿湖边步道走到观景台。\n\n==记得带水和雨具。=='),
      { ...card('timer', 300, 18, '#ffd1d8', '专注计时', ''), h: 230, gadget: {
        kind: 'timer', minutes: 25, remaining: 1500000, endAt: null, text: '整理路线笔记' } },
      { ...card('cal', 580, 18, '#addfec', '日历', ''), h: 378, gadget: { kind: 'calendar', entries: {} } }
    ]
  };
}

async function capture(win, name) {
  await win.screenshot({ scale: 'css', path: test.info().outputPath(name + '.png') });
}

test('cross-view layout: narrow wallpaper, wide light, widgets and detached checklist', async () => {
  const ctx = await openApp({ seed: sample() });
  const { win } = ctx;
  try {
    await win.setViewportSize({ width: 1150, height: 730 });
    await expect(win.locator('.gadget-calendar')).toBeVisible();
    const month = win.locator('#board .gadget-month');
    const initial = await month.innerText();
    await expect(win.locator('.gadget-next .ui-icon')).toBeVisible();
    await win.locator('.gadget-next').press('Enter');
    await expect(month).not.toHaveText(initial);
    await win.locator('.gadget-prev').click();
    await expect(month).toHaveText(initial);
    await expect(win.locator('#board .gadget-time')).toHaveText('25:00');
    await capture(win, 'board');
    for (const mode of ['Memo', 'Todo', 'Doc']) {
      await win.locator('#view' + mode).click();
      if (mode === 'Doc') await win.locator('.doc-pick-item').filter({ hasText: '湖边步道' }).first().click();
      await capture(win, 'light-' + mode);
    }
    await win.locator('#btnDocBack').click();
    await win.locator('.doc-pick-item').filter({ hasText: '出发前的准备' }).first().click();
    await expect(win.locator('.doc-editor .todo-status[aria-checked=true]')).toHaveCount(1);
    await capture(win, 'doc-checklist');
    await win.setViewportSize({ width: 740, height: 640 });
    await win.evaluate(backgroundImage => {
      Object.assign(state.settings, { appearanceMode: 'dark', language: 'en', glass: true, topBarAcrylic: true,
        topBarOpacity: 50, noteOpacity: 85, accent: '#f76398', backgroundImage });
      applyTheme();
      applyLanguage();
    }, wallpaper);
    for (const mode of ['Doc', 'Todo', 'Memo']) {
      if (mode !== 'Doc') await win.locator('#view' + mode).click();
      if (mode === 'Todo') {
        // The note reminder now appears alongside its open checklist item.
        const reminder = win.locator('.todo-line[data-note=pack][data-item=map] .tl-rule');
        const completed = win.locator('[data-period=done] .todo-line.done[data-item=weather]');
        await expect(reminder).toBeVisible();
        await expect(win.locator('#todoList .tl-rule')).toHaveCount(1);
        await expect(completed).toHaveCount(1);
        await win.locator('#toggleCompleted').press('Enter');
        await expect(completed).toHaveCount(0);
        await expect(reminder).toBeVisible();
        await win.locator('#toggleCompleted').press('Enter');
        await expect(completed).toHaveCount(1);
      }
      await capture(win, 'dark-' + mode);
    }
    await expect(win.locator('.memo-row .todo-del .ui-icon').first()).toBeVisible();
    await win.locator('.memo-row .todo-text').last().fill('带上地图');
    await expect(win.locator('.memo-row input[aria-label="带上地图"]')).not.toBeChecked();
    await win.locator('#viewBoard').click();
    await capture(win, 'dark-board');
    const opened = ctx.electronApp.waitForEvent('window');
    await win.locator('#board [data-id="pack"] .t-desktop').press('Enter');
    const detached = await opened;
    await expect(detached.locator('#dnTitle')).toHaveValue('出发前的准备');
    const map = detached.getByRole('checkbox', { name: '带上地图' });
    await expect(map).not.toBeChecked();
    await expect(detached.locator('.todo-add .ui-icon')).toBeVisible();
    await capture(detached, 'detached');
    await map.press('Space');
    await expect(map).toBeChecked();
    await detached.locator('.todo-add').click();
    await expect(detached.locator('.todo-text')).toHaveCount(3);
    await detached.locator('.todo-del').last().click();
    await expect(detached.locator('.todo-text')).toHaveCount(2);
  } finally { await closeApp(ctx); }
});

test('settings tabs fit the available width in both languages', async () => {
  const ctx = await openApp({ seed: sample() });
  const { win } = ctx;
  try {
    const overflow = [];
    for (const dark of [false, true]) {
      await win.setViewportSize({ width: dark ? 740 : 1150, height: 720 });
      if (dark) await win.evaluate(backgroundImage => {
        Object.assign(state.settings, { appearanceMode: 'dark', language: 'en', topBarAcrylic: true,
          topBarOpacity: 50, accent: '#eb6491', backgroundImage });
        applyTheme();
        applyLanguage();
      }, wallpaper);
      await win.locator('#btnSettings').click();
      for (const tab of ['appearance', 'font', 'reminder', 'shortcuts', 'backup', 'about']) {
        await win.locator('.sp-nav-item[data-tab="' + tab + '"]').click();
        const section = win.locator('.sp-tab[data-tab="' + tab + '"]');
        await expect(section).toBeVisible();
        if (tab === 'font') await expect(section.locator('#fontList')).toBeHidden();
        const extra = await section.evaluate(el => el.scrollWidth - el.clientWidth);
        const name = (dark ? 'dark-' : 'light-') + tab;
        if (extra > 1) overflow.push([name, extra]);
        await capture(win, name);
      }
      await win.locator('#btnCloseSettings').click();
    }
    expect(overflow).toEqual([]);
  } finally { await closeApp(ctx); }
});
