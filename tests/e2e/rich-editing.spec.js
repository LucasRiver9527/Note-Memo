const { test, expect } = require('@playwright/test');
const { EXPECTED_VERSION, openApp, closeApp, stableClick, searchViewSeed, ux01ReadData, quitKeepData, UX01_PNG_1PX } = require('./app-fixture.js');

test('文档表格入口可以插入表格并保存边框设置', async () => {
  const seed = searchViewSeed();
  seed.notes = [{ ...seed.notes[0], type: 'note', items: [], content: '文档表格' }];
  const ctx = await openApp({ seed });
  try {
    const win = ctx.win;
    await stableClick(win.locator('#viewDoc'));
    await stableClick(win.locator('.doc-pick-item').first());
    await win.locator('#docContent').click();
    await stableClick(win.locator('#btnDocTable'));
    await win.locator('#tbRows').fill('2');
    await win.locator('#tbCols').fill('4');
    await stableClick(win.locator('#tbOk'));
    const block = win.locator('#docContent .note-table-block');
    await expect(block.locator('td')).toHaveCount(8);
    await block.locator('td').first().click();
    await stableClick(win.locator('.table-toolbar').getByRole('button', { name: '表格设置' }));
    await win.locator('#tblBWidth').fill('5');
    await stableClick(win.locator('#tblSetOk'));
    await expect.poll(async () => {
      const notes = (await ux01ReadData(ctx.userDataDir)).notes;
      return notes[0]?.tables?.[0]?.borderWidth;
    }).toBe(5);
  } finally { await closeApp(ctx); }
});

test('纯文本粘贴替换中文选区，保留光标和原生撤销', async () => {
  const id = 'text-edit';
  const ctx = await openApp({ seed: {
    settings: { lastSeenVersion: EXPECTED_VERSION }, groups: [], trash: [],
    notes: [{ id, title: '选区测试', type: 'note', content: '甲乙丙' }]
  } });
  try {
    await ctx.electronApp.evaluate(({ clipboard }) => { clipboard.readBuffer = () => Buffer.alloc(0); });
    async function expectPasteUndo(editor) {
      await expect(editor).toHaveText('甲乙丙');
      await editor.evaluate(el => {
        el.focus();
        const textNode = document.createTreeWalker(el, NodeFilter.SHOW_TEXT).nextNode();
        getSelection().setBaseAndExtent(textNode, 1, textNode, 2);
        const data = new DataTransfer();
        data.setData('text/plain', '替换');
        data.setData('text/html', '<b>不应使用的格式</b>');
        el.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
      });
      await expect(editor).toHaveText('甲替换丙');
      expect(await editor.evaluate(el => {
        const selection = getSelection();
        const prefix = selection.getRangeAt(0).cloneRange();
        prefix.setStart(el, 0);
        return { collapsed: selection.isCollapsed, before: prefix.toString() };
      })).toEqual({ collapsed: true, before: '甲替换' });
      await editor.press('Control+z');
      await expect(editor).toHaveText('甲乙丙');
    }

    const board = ctx.win.locator('#board .note-content').first();
    await expectPasteUndo(board);
    await board.click({ button: 'right' });
    await expect(ctx.win.locator('.ctx-menu')).toBeVisible();
    await ctx.win.locator('.ctx-menu .cm-row', { hasText: '全选' }).click();
    expect(await board.evaluate(() => getSelection().toString())).toBe('甲乙丙');

    await stableClick(ctx.win.locator('#viewDoc'));
    await stableClick(ctx.win.locator('.doc-pick-item').first());
    const doc = ctx.win.locator('#docContent');
    await expectPasteUndo(doc);
    expect(await ctx.win.evaluate(() => saveNow())).toBe(true);
    expect(await ctx.win.evaluate(id => window.api.pinToDesktop(id), id)).toBe(true);
    const detached = ctx.electronApp.windows().find(page => page.url().endsWith('id=' + id));
    const independent = detached.locator('#dnText');
    await expectPasteUndo(independent);

    await independent.evaluate(el => {
      el.focus();
      getSelection().selectAllChildren(el);
      getSelection().collapseToEnd();
    });
    const cdp = await detached.context().newCDPSession(detached);
    try {
      await cdp.send('Input.imeSetComposition', { text: 'zhong', selectionStart: 5, selectionEnd: 5 });
      await cdp.send('Input.insertText', { text: '中' });
    } finally { await cdp.detach(); }
    await expect(independent).toHaveText('甲乙丙中');
    await independent.press('Control+z');
    await expect(independent).toHaveText('甲乙丙');
  } finally { await closeApp(ctx); }
});

test('多行中文选区加粗、高亮和着色可以逐项撤销', async () => {
  const id = 'text-format';
  const original = '甲乙行\n丙丁行';
  const ctx = await openApp({ seed: {
    settings: { lastSeenVersion: EXPECTED_VERSION }, groups: [], trash: [],
    notes: [{ id, title: '多行格式', type: 'note', content: original }]
  } });
  try {
    async function selectText(editor) {
      await editor.evaluate(el => { el.focus(); getSelection().selectAllChildren(el); });
    }

    async function verifyFormats(editor, detached) {
      const allText = () => editor.innerText();
      expect(await allText()).toBe(original);
      await selectText(editor);
      const composing = await editor.evaluate(el => el.dispatchEvent(new KeyboardEvent('keydown', {
        key: 'b', ctrlKey: true, isComposing: true, bubbles: true, cancelable: true
      })));
      expect(composing).toBe(true);
      await expect(editor.locator('b,strong')).toHaveCount(0);

      await editor.press('Control+b');
      await expect(editor.locator('b,strong').first()).toBeVisible();
      expect(await allText()).toBe(original);
      await editor.press('Control+z');
      await expect(editor.locator('b,strong')).toHaveCount(0);

      await selectText(editor);
      await editor.press('Control+h');
      const highlight = editor.locator('mark.hl, span[style*="background"], font[style*="background"]');
      await expect(highlight.first()).toBeVisible();
      expect(await allText()).toBe(original);
      await editor.press('Control+z');
      await expect(highlight).toHaveCount(0);

      await selectText(editor);
      await editor.evaluate((el, detached) => {
        const range = getSelection().getRangeAt(0).cloneRange();
        if (detached) applyInlineColor(range, '#c0392b');
        else applyInlineColor(state.notes.find(n => n.id === 'text-format'), range, '#c0392b');
      }, detached);
      const color = editor.locator('font[color], span[style*="color"]');
      await expect(color.first()).toBeVisible();
      expect(await editor.evaluate(() => saveNow())).toBe(true);
      expect((await ux01ReadData(ctx.userDataDir)).notes[0].content).toContain('[[c:');
      expect(await editor.evaluate(el => getSelection().toString().replace(/\s/g, ''))).toBe(original.replace(/\s/g, ''));
      await editor.press('Control+z');
      await expect(color).toHaveCount(0);
      expect(await allText()).toBe(original);

      await selectText(editor);
      await editor.press('Control+h');
      await expect(highlight.first()).toBeVisible();
      await selectText(editor);
      await editor.press('Control+h');
      await expect(highlight).toHaveCount(0);
      expect(await allText()).toBe(original);
      await editor.press('Control+z');
      await expect(highlight.first()).toBeVisible();
      await editor.press('Control+y');
      await expect(highlight).toHaveCount(0);
      expect(await allText()).toBe(original);
    }

    await verifyFormats(ctx.win.locator('#board .note-content').first(), false);
    expect(await ctx.win.evaluate(() => saveNow())).toBe(true);
    expect(await ctx.win.evaluate(id => window.api.pinToDesktop(id), id)).toBe(true);
    const detached = ctx.electronApp.windows().find(page => page.url().endsWith('id=' + id));
    await verifyFormats(detached.locator('#dnText'), true);
    expect(await detached.evaluate(() => saveNow())).toBe(true);
    expect((await ux01ReadData(ctx.userDataDir)).notes[0].content).toBe(original);

    const stored = detached.locator('#dnText');
    await stored.evaluate(el => {
      el.innerHTML = formatInlineText('==**甲乙行**==') + '<br>' + formatInlineText('==丙丁行==');
    });
    await selectText(stored);
    await stored.press('Control+h');
    await expect(stored.locator('span[style*="background"]')).toHaveCount(0);
    await expect(stored.locator('b,strong').first()).toHaveText('甲乙行');
    expect(await stored.innerText()).toBe(original);
    await stored.press('Control+z');
    await expect(stored.locator('span[style*="background"]')).toHaveCount(2);

    await stored.evaluate(el => {
      el.innerHTML = renderRichContent('[[align:center]]==保留==、==第一段==[[/align]][[align:right]]==**第二段**==尾字[[/align]]');
      el.focus();
      const marks = el.querySelectorAll('span[style*="background"]');
      getSelection().setBaseAndExtent(marks[1].firstChild, 0, marks[2].firstChild.firstChild, 3);
    });
    await stored.press('Control+h');
    await expect(stored.locator('span[style*="background"]')).toHaveText(['保留']);
    await expect(stored.locator(':scope > div[style*="center"]')).toHaveText('保留、第一段');
    await expect(stored.locator(':scope > div[style*="right"]')).toHaveText('第二段尾字');
    await expect(stored.locator('b,strong')).toHaveText('第二段');
    const serialized = () => stored.evaluate(el => readRichContent(el));
    const cleared = await serialized();
    await stored.press('Control+z');
    expect(await serialized()).toBe('[[align:center]]==保留==、==第一段==[[/align]][[align:right]]==**第二段**==尾字[[/align]]');
    await stored.press('Control+y');
    expect(await serialized()).toBe(cleared);
  } finally { await closeApp(ctx); }
});

test('右键剪切指向原选区，表格内换行可原生撤销', async () => {
  const id = 'cut-break';
  const ctx = await openApp({ seed: {
    settings: { lastSeenVersion: EXPECTED_VERSION }, groups: [], trash: [],
    notes: [{ id, title: '标题文字', type: 'note', content: '甲乙丙\n[[table:t]]',
      tables: [{ id: 't', rows: 1, cols: 1, cells: [['甲乙']], merges: [], diagonals: [] }] }]
  } });
  try {
    const win = ctx.win;
    await win.evaluate(() => {
      const execute = document.execCommand.bind(document);
      window.cutTargets = [];
      // Exercise the native deletion and undo without touching the user's clipboard.
      document.execCommand = (command, ...args) => {
        if (command !== 'cut') return execute(command, ...args);
        window.cutTargets.push(document.activeElement.className);
        return execute('delete');
      };
    });
    const title = win.locator('#board .note-title');
    const body = win.locator('#board .note-content');
    const cut = () => win.locator('.ctx-menu .cm-row', { hasText: '剪切' }).click();
    await title.evaluate(el => { el.focus(); el.setSelectionRange(0, 2); });
    await title.dispatchEvent('contextmenu', { bubbles: true, cancelable: true });
    await cut();
    await expect(title).toHaveValue('文字');
    await title.press('Control+z');
    await expect(title).toHaveValue('标题文字');

    await body.evaluate(el => {
      el.focus();
      const text = document.createTreeWalker(el, NodeFilter.SHOW_TEXT).nextNode();
      getSelection().setBaseAndExtent(text, 1, text, 2);
    });
    await body.dispatchEvent('contextmenu', { bubbles: true, cancelable: true });
    await cut();
    await expect(body).toContainText('甲丙');
    await body.press('Control+z');
    await expect(body).toContainText('甲乙丙');
    expect(await win.evaluate(() => window.cutTargets)).toEqual(['note-title', 'note-content']);

    async function verifyLineBreak(page, cell) {
      await cell.dblclick();
      await expect(cell).toHaveClass(/cell-editing/);
      await expect(cell).toBeFocused();
      await cell.evaluate(el => getSelection().collapse(el.firstChild, 1));
      await page.keyboard.press('Enter');
      expect(await cell.evaluate(el => readRichContent(el))).toBe('甲\n乙');
      await page.keyboard.press('Control+z');
      expect(await cell.evaluate(el => readRichContent(el))).toBe('甲乙');
      await expect(cell).toHaveText('甲乙');
    }

    await verifyLineBreak(win, win.locator('#board .note-table-block td').first());
    await win.keyboard.press('Tab');
    expect(await win.evaluate(() => saveNow())).toBe(true);
    expect(await win.evaluate(id => window.api.pinToDesktop(id), id)).toBe(true);
    const detached = ctx.electronApp.windows().find(page => page.url().endsWith('id=' + id));
    await verifyLineBreak(detached, detached.locator('#dnBody .note-table-block td').first());
  } finally { await closeApp(ctx); }
});

test('V136 跨图片、附件和表格取消高亮只占一步，正文和单元格快捷键互不干扰', async () => {
  const id = 'mixed-format';
  const content = '[[align:center]]==保留==，==出发==[[/align]][[img:p]][[file:f]][[table:t]][[align:right]]==到达==终点[[/align]]';
  const cleared = content.replace('==出发==', '出发').replace('==到达==', '到达');
  let ctx = await openApp({ seed: {
    settings: { lastSeenVersion: EXPECTED_VERSION }, groups: [], trash: [],
    notes: [{ id, title: '周末行程', type: 'note', content,
      images: [{ id: 'p', src: UX01_PNG_1PX, w: 64 }],
      files: [{ id: 'f', path: 'route.txt' }],
      tables: [{ id: 't', rows: 1, cols: 1, cells: [['==时间==']], merges: [], diagonals: [] }] }]
  } });
  try {
    const verify = async (page, selector) => {
      const body = page.locator(selector);
      await expect(body.locator('.note-align')).toHaveCount(2);
      const read = () => body.evaluate(el => readRichContent(el));
      expect(await read()).toBe(content);
      await body.evaluate(el => {
        el.focus();
        el.widgets = Array.from(el.querySelectorAll('.inline-img, .file-link, .note-table-block'));
        const first = el.querySelector('.note-align-center').lastChild.firstChild;
        const last = el.querySelector('.note-align-right').firstChild.firstChild;
        getSelection().setBaseAndExtent(last, last.length, first, 0);
        el.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }));
      });
      await page.keyboard.press('Control+h');
      await page.keyboard.press('Control+b');
      await page.keyboard.press('Control+f');
      if (selector === '#docContent') {
        await page.locator('#btnDocHighlight').click();
        await page.locator('#btnDocPreview').click();
        await expect(page.locator('#docFind')).toBeHidden();
      }
      expect(await read()).toBe(content);
      await expect(body).toBeFocused();
      await body.evaluate(el => el.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true })));
      if (selector === '#docContent') await page.locator('#btnDocHighlight').click();
      else await page.keyboard.press('Control+h');
      expect(await read()).toBe(cleared);
      await page.keyboard.press('Control+z');
      expect(await read()).toBe(content);
      await page.keyboard.press('Control+y');
      expect(await read()).toBe(cleared);
      expect(await body.evaluate(el => el.widgets.length === 3 && el.widgets.every(node => el.contains(node)))).toBe(true);
      const cell = body.locator('td').first();
      expect(await cell.evaluate(td => readRichContent(td))).toBe('==时间==');
      await page.keyboard.press('Control+z');
      expect(await read()).toBe(content);
      await cell.dblclick();
      await expect(cell).toBeFocused();
      await cell.evaluate(td => getSelection().selectAllChildren(td));
      await page.keyboard.press('Control+h');
      await expect(cell).toBeFocused();
      expect(await cell.evaluate(td => readRichContent(td))).toBe('时间');
      await page.keyboard.press('Control+z');
      expect(await cell.evaluate(td => readRichContent(td))).toBe('==时间==');
      await page.keyboard.press('Escape');
      expect(await read()).toBe(content);
      expect(await page.evaluate(() => saveNow())).toBe(true);
      const note = (await ux01ReadData(ctx.userDataDir)).notes.find(item => item.id === id);
      expect(note.content).toBe(content);
      expect(note.tables[0].cells[0][0]).toBe('==时间==');
      expect(note.images[0].id).toBe('p');
      expect(note.files[0].id).toBe('f');
    };
    await verify(ctx.win, '#board .note-content');
    await stableClick(ctx.win.locator('#viewDoc'));
    await stableClick(ctx.win.locator('.doc-pick-item').first());
    await verify(ctx.win, '#docContent');
    expect(await ctx.win.evaluate(id => window.api.pinToDesktop(id), id)).toBe(true);
    const detached = ctx.electronApp.windows().find(page => page.url().endsWith('id=' + id));
    await verify(detached, '#dnText');
    await quitKeepData(ctx.electronApp);
    ctx = await openApp({ userDataDir: ctx.userDataDir });
    const restored = (await ux01ReadData(ctx.userDataDir)).notes.find(item => item.id === id);
    expect(restored.content).toBe(content);
    // 重启后已钉桌的普通便签只在独立窗出现。
    expect(restored.desktopPin).toBe(true);
    const reopened = () => ctx.electronApp.windows().find(page => page.url().endsWith('id=' + id));
    await expect.poll(() => !!reopened()).toBe(true);
    const reopenedBody = reopened().locator('#dnText');
    await expect(reopenedBody.locator('td')).toHaveText('时间');
    expect(await reopenedBody.evaluate(el => readRichContent(el))).toBe(content);
  } finally { await closeApp(ctx); }
});
