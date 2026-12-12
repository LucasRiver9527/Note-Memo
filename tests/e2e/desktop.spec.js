const { test, expect } = require('@playwright/test');
const { path, fs, EXPECTED_VERSION, openApp, closeApp, stableClick, v128Note, v128DocSeed } = require('./app-fixture.js');

// V128-03A: ordinary-cell Tab navigation in the main table editor.
test('V128-03A main table ordinary-cell Tab navigation commits and skips merged/diagonal cells', async ({}, testInfo) => {
  const table = { id: 't', rows: 2, cols: 3, cells: [['A0', 'covered', 'A2'], ['B0', 'B1', 'B2']], merges: [{ r: 0, c: 0, rowspan: 1, colspan: 2 }], diagonals: [{ r: 1, c: 1, dir: 'tlbr', t1: 'd1', t2: 'd2' }] };
  const seed = v128DocSeed([
    { ...v128Note('tbl', 0, 0, 1), title: 'target table', content: '[[table:t]]', tables: [table] }
  ]);
  const ctx = await openApp({ seed });
  const win = ctx.win;
  const pageErrors = [];
  win.on('pageerror', (e) => pageErrors.push(String((e && e.message) || e)));
  const block = () => win.locator('#docContent .note-table-block');
  const cell = (r, c) => win.locator('#docContent .note-table-block td[data-r="' + r + '"][data-c="' + c + '"]');
  const activeRC = () => win.evaluate(() => { const a = document.activeElement; return a && a.dataset && a.dataset.r != null ? a.dataset.r + ',' + a.dataset.c : null; });
  let second = null;
  try {
    await stableClick(win.locator('#viewDoc'));
    await stableClick(win.locator('#docList .doc-pick-item[data-id="tbl"]'));
    await expect(block()).toBeVisible();
    // Rendered ordinary order; covered (0,1) absent; diagonal (1,1) present and skipped.
    expect(await win.evaluate(() => Array.from(document.querySelectorAll('#docContent .note-table-block td')).map((td) => td.dataset.r + ',' + td.dataset.c + (td.classList.contains('diag') ? ':diag' : '')))).toEqual(['0,0', '0,2', '1,0', '1,1:diag', '1,2']);
    const original = await win.evaluate(() => { const n = state.notes.find((x) => x.id === 'tbl'); return { content: n.content, x: n.x, y: n.y, z: n.z }; });

    // Tab forward (0,0)->(0,2); Shift+Tab back ->(0,0)
    await cell(0, 0).dblclick();
    await expect(cell(0, 0)).toHaveClass(/cell-editing/);
    await cell(0, 0).dblclick(); // Re-entry must not install a second editing session.
    await win.keyboard.type('XY');
    await win.keyboard.press('Tab');
    await expect(cell(0, 2)).toHaveClass(/cell-editing/);
    expect(await activeRC()).toBe('0,2');
    await win.keyboard.type('PQ');
    await win.keyboard.press('Shift+Tab');
    await expect(cell(0, 0)).toHaveClass(/cell-editing/);
    expect(await activeRC()).toBe('0,0');
    await win.keyboard.press('Tab'); // commit (0,0) -> (0,2)
    expect(await cell(0, 0).textContent()).toContain('XY');
    expect(await win.locator('#docContent .note-table-block td[data-r="0"][data-c="1"]').count()).toBe(0);
    await expect(cell(1, 1)).toHaveClass(/diag/);
    // Forward through to last ordinary (skips diagonal), then boundary ends editing and focuses the block.
    await win.keyboard.press('Tab'); // -> (1,0)
    expect(await activeRC()).toBe('1,0');
    await win.keyboard.press('Tab'); // -> (1,2)
    expect(await activeRC()).toBe('1,2');
    await win.keyboard.press('Tab'); // boundary
    await expect(win.locator('#docContent .note-table-block .cell-editing')).toHaveCount(0);
    expect(await win.evaluate(() => document.activeElement && document.activeElement.classList.contains('note-table-block'))).toBe(true);
    // Shift+Tab at the first ordinary cell ends editing too.
    await cell(0, 0).dblclick();
    await win.keyboard.press('Shift+Tab');
    await expect(win.locator('#docContent .note-table-block .cell-editing')).toHaveCount(0);
    // Escape cancels only the current edit; previously committed field unchanged.
    await cell(0, 2).dblclick();
    await win.keyboard.type('ZZ');
    await win.keyboard.press('Escape');
    await expect(cell(0, 2)).not.toHaveClass(/cell-editing/);
    expect(await cell(0, 2).textContent()).toContain('PQ');
    expect(await cell(0, 2).textContent()).not.toContain('ZZ');
    // IME composition owns Tab/Enter/Escape.
    await cell(1, 0).dblclick();
    await win.evaluate(() => document.querySelector('#docContent .note-table-block td[data-r="1"][data-c="0"]').dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true })));
    for (const k of ['Tab', 'Enter', 'Escape']) {
      await win.evaluate((key) => document.querySelector('#docContent .note-table-block td[data-r="1"][data-c="0"]').dispatchEvent(new KeyboardEvent('keydown', { key, isComposing: true, cancelable: true, bubbles: true })), k);
    }
    await expect(cell(1, 0)).toHaveClass(/cell-editing/);
    await win.evaluate(() => document.querySelector('#docContent .note-table-block td[data-r="1"][data-c="0"]').dispatchEvent(new CompositionEvent('compositionend', { bubbles: true })));
    await win.keyboard.type('W');
    await win.keyboard.press('Tab'); // real Tab now navigates
    await expect(cell(1, 2)).toHaveClass(/cell-editing/);
    // Enter inserts a line break (multiline retained), then commit.
    await win.keyboard.type('L1');
    await win.keyboard.press('Enter');
    await win.keyboard.type('L2');
    await win.keyboard.press('Tab');
    expect(await win.evaluate(() => document.querySelector('#docContent .note-table-block td[data-r="1"][data-c="2"]').innerHTML)).toContain('<br>');
    // Ctrl+Z in the current cell is native text undo, not a structural delete.
    await cell(1, 2).dblclick();
    await win.keyboard.type('AB');
    await win.keyboard.press('Control+z');
    expect(await cell(1, 2).textContent()).not.toContain('AB');
    await expect(block()).toBeVisible();
    expect(await win.evaluate(() => state.notes.length)).toBe(1);
    await win.keyboard.press('Escape');
    // Screenshot of an editing cell.
    await cell(0, 0).dblclick();
    await win.screenshot({ path: testInfo.outputPath('main-table-editing.png') });
    await win.keyboard.press('Escape');
    // Persistence: real disk + relaunch.
    expect(await win.evaluate(() => saveNow())).toBe(true);
    const disk = JSON.parse(await fs.readFile(path.join(ctx.userDataDir, 'notes-data.json'), 'utf8'));
    const savedNote = disk.notes.find((n) => n.id === 'tbl');
    const savedTbl = savedNote.tables.find((t) => t.id === 't');
    expect(savedTbl.cells[0][0]).toContain('XY');
    expect(savedTbl.cells[0][2]).toContain('PQ');
    expect(savedTbl.cells[1][1]).toBe('B1');
    expect(savedTbl.rows).toBe(2);
    expect(savedTbl.cols).toBe(3);
    expect(savedTbl.merges).toEqual(table.merges);
    expect(savedTbl.diagonals).toEqual(table.diagonals);
    expect(savedTbl.cells[0][1]).toBe('covered');
    expect(savedNote.content).toBe('[[table:t]]');
    expect(savedNote.x).toBe(original.x);
    expect(savedNote.y).toBe(original.y);
    expect(savedNote.z).toBe(original.z);
    expect(await win.evaluate(() => state.settings.noteOrder)).toEqual(['tbl']);
    await ctx.electronApp.evaluate(() => process.exit(0)).catch(() => {});
    second = await openApp({ userDataDir: ctx.userDataDir });
    second.win.on('pageerror', (err) => pageErrors.push(String(err.message || err)));
    await stableClick(second.win.locator('#viewDoc'));
    await stableClick(second.win.locator('#docList .doc-pick-item[data-id="tbl"]'));
    await expect(second.win.locator('#docContent .note-table-block')).toContainText('XY');
    expect(pageErrors).toEqual([]);
  } finally {
    if (second) await closeApp(second);
    else { await ctx.electronApp.close().catch(() => {}); await fs.rm(ctx.userDataDir, { recursive: true, force: true }).catch(() => {}); }
  }
});

// V128-03A: ordinary-cell Tab navigation in a detached desktop-note table.
test('V128-03A detached table ordinary-cell Tab navigation commits and persists', async ({}, testInfo) => {
  const table = { id: 't', rows: 2, cols: 3, cells: [['A0', 'covered', 'A2'], ['B0', 'B1', 'B2']], merges: [{ r: 0, c: 0, rowspan: 1, colspan: 2 }], diagonals: [{ r: 1, c: 1, dir: 'tlbr', t1: 'd1', t2: 'd2' }] };
  const seed = { version: 2, settings: { viewMode: 'board', lastSeenVersion: EXPECTED_VERSION, sortMode: 'custom', noteOrder: ['dtbl'] }, groups: [], trash: [], notes: [{ ...v128Note('dtbl', 0, 0, 1), title: 'target detached table', content: '[[table:t]]', tables: [table], desktopPin: true }] };
  const ctx = await openApp({ seed });
  const win = ctx.win;
  const pageErrors = [];
  win.on('pageerror', (e) => pageErrors.push(String((e && e.message) || e)));
  let second = null;
  try {
    await expect.poll(() => ctx.electronApp.windows().length, { timeout: 20000 }).toBeGreaterThanOrEqual(2);
    const noteWin = ctx.electronApp.windows().find((w) => w !== ctx.win);
    noteWin.on('pageerror', (err) => pageErrors.push(String(err.message || err)));
    await noteWin.waitForLoadState('domcontentloaded');
    await expect(noteWin.locator('#dnText .note-table-block')).toBeVisible();
    const cell = (r, c) => noteWin.locator('#dnText .note-table-block td[data-r="' + r + '"][data-c="' + c + '"]');
    const activeRC = () => noteWin.evaluate(() => { const a = document.activeElement; return a && a.dataset && a.dataset.r != null ? a.dataset.r + ',' + a.dataset.c : null; });
    // Tab forward/back.
    await cell(0, 0).dblclick();
    await cell(0, 0).dblclick(); // Repeated entry retains one editing session.
    await noteWin.keyboard.type('XY');
    await noteWin.keyboard.press('Tab');
    await expect(cell(0, 2)).toHaveClass(/cell-editing/);
    expect(await activeRC()).toBe('0,2');
    await noteWin.keyboard.press('Shift+Tab');
    await expect(cell(0, 0)).toHaveClass(/cell-editing/);
    expect(await activeRC()).toBe('0,0');
    // Forward to boundary.
    await noteWin.keyboard.press('Tab'); // 0,2
    await noteWin.keyboard.press('Tab'); // 1,0
    await noteWin.keyboard.press('Tab'); // 1,2
    await noteWin.keyboard.press('Tab'); // boundary
    await expect(noteWin.locator('#dnText .note-table-block .cell-editing')).toHaveCount(0);
    // Escape cancels current edit.
    await cell(0, 2).dblclick();
    await noteWin.keyboard.type('ZZ');
    await noteWin.keyboard.press('Escape');
    await expect(cell(0, 2)).not.toHaveClass(/cell-editing/);
    expect(await cell(0, 2).textContent()).not.toContain('ZZ');
    // IME composition owns the key.
    await cell(1, 0).dblclick();
    await noteWin.evaluate(() => document.querySelector('#dnText .note-table-block td[data-r="1"][data-c="0"]').dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true })));
    await noteWin.evaluate(() => document.querySelector('#dnText .note-table-block td[data-r="1"][data-c="0"]').dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', isComposing: true, cancelable: true, bubbles: true })));
    await expect(cell(1, 0)).toHaveClass(/cell-editing/);
    await noteWin.evaluate(() => document.querySelector('#dnText .note-table-block td[data-r="1"][data-c="0"]').dispatchEvent(new CompositionEvent('compositionend', { bubbles: true })));
    await noteWin.keyboard.press('Escape');
    // Screenshot of an editing cell.
    await cell(0, 0).dblclick();
    await noteWin.screenshot({ path: testInfo.outputPath('detached-table-editing.png') });
    await noteWin.keyboard.press('Escape');
    // Disk synchronization + restart persistence.
    await expect.poll(async () => {
      const d = JSON.parse(await fs.readFile(path.join(ctx.userDataDir, 'notes-data.json'), 'utf8'));
      return d.notes.find((x) => x.id === 'dtbl').tables.find((x) => x.id === 't').cells[0][0];
    }, { timeout: 15000 }).toContain('XY');
    const disk = JSON.parse(await fs.readFile(path.join(ctx.userDataDir, 'notes-data.json'), 'utf8'));
    const savedTbl = disk.notes.find((n) => n.id === 'dtbl').tables.find((t) => t.id === 't');
    expect(savedTbl.cells[1][1]).toBe('B1');
    expect(savedTbl.rows).toBe(2);
    expect(savedTbl.cols).toBe(3);
    expect(savedTbl.merges).toEqual(table.merges);
    expect(savedTbl.diagonals).toEqual(table.diagonals);
    expect(savedTbl.cells[0][1]).toBe('covered');
    await ctx.electronApp.evaluate(() => process.exit(0)).catch(() => {});
    second = await openApp({ userDataDir: ctx.userDataDir });
    await expect.poll(() => second.electronApp.windows().length, { timeout: 20000 }).toBeGreaterThanOrEqual(2);
    const noteWin2 = second.electronApp.windows().find((w) => w !== second.win);
    noteWin2.on('pageerror', (err) => pageErrors.push(String(err.message || err)));
    await noteWin2.waitForLoadState('domcontentloaded');
    await expect(noteWin2.locator('#dnText .note-table-block')).toContainText('XY');
    expect(pageErrors).toEqual([]);
  } finally {
    if (second) await closeApp(second);
    else { await ctx.electronApp.close().catch(() => {}); await fs.rm(ctx.userDataDir, { recursive: true, force: true }).catch(() => {}); }
  }
});

test('V128-07A table long content stays readable with local scrolling across views and detached notes', async ({}, testInfo) => {
  const longLink = 'https://example.test/projects/' + 'ContinuousEnglishToken'.repeat(6);
  const tables = [
    { id: 'mixed', rows: 4, cols: 3, fontSize: 20,
      cells: [['项目 / Project', '访问地址 / Link', '状态'], ['合并格 Mixed English 中文 ' + longLink, 'covered', '完成'], ['vertical 中文合并', 'base', longLink], ['covered', '中文换行\n第二行', '普通 English 内容']],
      merges: [{ r: 1, c: 0, rowspan: 1, colspan: 2 }, { r: 2, c: 0, rowspan: 2, colspan: 1 }],
      diagonals: [{ r: 2, c: 1, dir: 'tlbr', t1: '分类字段较长中文', t2: 'LONGDIAGONALHEADER', tSize: 20 }] },
    { id: 'wide', rows: 2, cols: 12, fontSize: 18,
      cells: [Array.from({ length: 12 }, (_, i) => '栏目' + (i + 1)), Array.from({ length: 12 }, (_, i) => '项目' + (i + 1) + ' content')], merges: [], diagonals: [] },
    { id: 'compact', rows: 2, cols: 2, fontSize: 14, borderWidth: 1, borderColor: '#9a6432', cells: [['任务', '状态'], ['整理资料', '已完成']], merges: [], diagonals: [] }
  ];
  const makeNote = (id, desktopPin) => ({
    id, title: '表格阅读 · ' + (desktopPin ? '独立便签' : '主窗口'), type: 'note',
    content: '混排、合并与斜线\n[[table:mixed]]\n宽表格\n[[table:wide]]\n小表格\n[[table:compact]]\n表格结束',
    items: [], images: [], files: [], tables: JSON.parse(JSON.stringify(tables)), color: '#bdebd7',
    groupId: null, pinned: false, desktopPin, x: 25, y: 20, positionAll: { x: 25, y: 20 }, w: 300, h: 560, z: 1, createdAt: 1, updatedAt: 1
  });
  const ctx = await openApp({ seed: { version: 2, settings: { viewMode: 'board', lastSeenVersion: EXPECTED_VERSION }, groups: [], trash: [], notes: [makeNote('read-main', false), makeNote('read-pin', true)] } });
  const win = ctx.win;
  const errors = [];
  win.on('pageerror', (e) => errors.push(String(e.message || e)));
  const geometry = (page, root) => page.evaluate((selector) => {
    const host = document.querySelector(selector);
    const rgba = (color) => { const canvas = document.createElement('canvas'); canvas.width = canvas.height = 1; const c = canvas.getContext('2d'); c.fillStyle = color; c.fillRect(0, 0, 1, 1); return Array.from(c.getImageData(0, 0, 1, 1).data); };
    const blocks = Array.from(host.querySelectorAll('.note-table-block')).map((block) => {
      const table = block.querySelector('table');
      const td = Array.from(table.querySelectorAll('td'));
      const escapedText = [];
      td.forEach((cell) => {
        const bounds = cell.getBoundingClientRect();
        const walker = document.createTreeWalker(cell, NodeFilter.SHOW_TEXT);
        let node;
        while ((node = walker.nextNode())) {
          const range = document.createRange(); range.selectNodeContents(node);
          for (const rect of range.getClientRects()) {
            if (rect.width && (rect.left < bounds.left - 1 || rect.right > bounds.right + 1 || rect.top < bounds.top - 1 || rect.bottom > bounds.bottom + 1)) escapedText.push(cell.dataset.r + ',' + cell.dataset.c);
          }
        }
      });
      const header = table.querySelector('tr:first-child td');
      const range = document.createRange(); range.selectNodeContents(header);
      return { id: block.dataset.tableId, width: block.clientWidth, scrollWidth: block.scrollWidth,
        font: getComputedStyle(table).fontSize, escapedText, border: rgba(getComputedStyle(header).borderTopColor),
        diagonalStroke: table.querySelector('line') ? rgba(getComputedStyle(table.querySelector('line')).stroke) : null,
        headerLines: new Set(Array.from(range.getClientRects()).filter((r) => r.width > 0).map((r) => Math.round(r.top))).size,
        merged: td.filter((c) => c.rowSpan > 1 || c.colSpan > 1).map((c) => [c.dataset.r, c.dataset.c, c.rowSpan, c.colSpan]) };
    });
    return { outerOverflow: host.scrollWidth - host.clientWidth, blocks };
  }, root);
  const check = async (page, root, narrow, dark = false) => {
    const g = await geometry(page, root);
    expect(g.outerOverflow).toBeLessThanOrEqual(1);
    expect(g.blocks.map((b) => b.id)).toEqual(['mixed', 'wide', 'compact']);
    expect(g.blocks.map((b) => b.font)).toEqual(['20px', '18px', '14px']);
    for (const b of g.blocks) expect(b.escapedText, b.id).toEqual([]);
    expect(g.blocks[0].merged).toEqual([['1', '0', 1, 2], ['2', '0', 2, 1]]);
    // Automatic grid lines remain visible in either palette; explicitly chosen ink stays exact.
    for (const channel of g.blocks[0].border.slice(0, 3)) {
      if (dark) expect(channel).toBeGreaterThan(220);
      else expect(channel).toBeLessThan(110);
    }
    expect(g.blocks[0].border[3]).toBeGreaterThan(100);
    expect(g.blocks[0].diagonalStroke).toEqual(g.blocks[0].border);
    expect(g.blocks[2].border).toEqual([154, 100, 50, 255]);
    expect(g.blocks[1].headerLines).toBe(1); // “栏目1” should read horizontally, not one glyph per line.
    expect(g.blocks[1].scrollWidth).toBeGreaterThan(g.blocks[1].width + 1);
    expect(g.blocks[2].scrollWidth).toBeLessThanOrEqual(g.blocks[2].width + 1); // Small tables still fit.
    if (narrow) expect(g.blocks[0].scrollWidth).toBeGreaterThan(g.blocks[0].width + 1);
    return g;
  };
  const scrollToLast = async (page, root) => {
    const block = page.locator(root + ' .note-table-block[data-table-id="wide"]');
    await block.scrollIntoViewIfNeeded();
    await block.hover({ position: { x: 25, y: 20 } });
    await page.mouse.wheel(480, 0); // Actual native horizontal wheel, not a mocked scroll event.
    await expect.poll(() => block.evaluate((b) => b.scrollLeft)).toBeGreaterThan(0);
    const reach = await block.evaluate((b) => {
      b.scrollLeft = b.scrollWidth;
      const last = b.querySelector('tr:first-child td:last-child').getBoundingClientRect();
      const edge = b.getBoundingClientRect();
      return { inside: last.left >= edge.left - 1 && last.right <= edge.right + 1, pageX: document.scrollingElement.scrollLeft };
    });
    expect(reach.inside).toBe(true);
    expect(reach.pageX).toBe(0);
  };
  try {
    await ctx.electronApp.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().find((w) => w.webContents.getURL().includes('index.html')).setBounds({ width: 960, height: 800 }));
    const original = await win.evaluate(() => JSON.stringify(state.notes.map((n) => ({ id: n.id, content: n.content, tables: n.tables }))));
    await check(win, '#board .note-content', true);
    await win.screenshot({ path: testInfo.outputPath('board-light.png') });
    await scrollToLast(win, '#board .note-content');
    await win.screenshot({ path: testInfo.outputPath('board-wide-table-end.png') });

    await expect.poll(() => ctx.electronApp.windows().filter((w) => w.url().includes('note.html')).length).toBe(1);
    const pin = ctx.electronApp.windows().find((w) => w.url().includes('note.html'));
    pin.on('pageerror', (e) => errors.push(String(e.message || e)));
    await ctx.electronApp.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().find((w) => w.webContents.getURL().includes('note.html')).setBounds({ width: 300, height: 680 }));
    await expect(pin.locator('.dn-content .note-table')).toHaveCount(3);
    const pinBefore = await pin.evaluate(() => JSON.stringify({ content: note.content, tables: note.tables }));
    await check(pin, '.dn-content', true);
    await scrollToLast(pin, '.dn-content');
    // Editing a distant cell and tabbing must reveal the newly focused live node after refresh.
    const pinWide = pin.locator('.note-table-block[data-table-id="wide"]');
    await pinWide.locator('td[data-r="0"][data-c="10"]').dblclick();
    await pin.keyboard.press('Tab');
    const lastCell = pinWide.locator('td[data-r="0"][data-c="11"]');
    await expect(lastCell).toBeFocused();
    expect(await lastCell.evaluate((td) => { const r = td.getBoundingClientRect(), b = td.closest('.note-table-block').getBoundingClientRect(); return r.left >= b.left - 1 && r.right <= b.right + 1; })).toBe(true);
    await pin.keyboard.press('Escape');
    expect(await pin.evaluate(() => JSON.stringify({ content: note.content, tables: note.tables }))).toBe(pinBefore);
    await pin.screenshot({ path: testInfo.outputPath('detached-light-scroll.png') });
    await pin.evaluate(() => { note.color = '#24344d'; settings.desktopMica = true; applyNoteStyle(); });
    await check(pin, '.dn-content', true, true);
    await pin.screenshot({ path: testInfo.outputPath('detached-dark-glass.png') });

    await stableClick(win.locator('#viewMemo'));
    await check(win, '#memoList .note-content', false);
    await scrollToLast(win, '#memoList .note-content');
    await win.screenshot({ path: testInfo.outputPath('memo-wide-table.png') });
    await stableClick(win.locator('#viewDoc'));
    await stableClick(win.locator('#docList .doc-pick-item[data-id="read-main"]'));
    await check(win, '#docContent', false);
    await win.screenshot({ path: testInfo.outputPath('document-light.png') });
    await win.evaluate(() => {
      state.settings.appearanceMode = 'dark'; state.settings.glass = true;
      state.settings.backgroundImage = 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="640" height="800"><defs><linearGradient id="g"><stop stop-color="#163746"/><stop offset="1" stop-color="#4e6355"/></linearGradient></defs><rect width="640" height="800" fill="url(#g)"/></svg>');
      state.notes.find((n) => n.id === 'read-main').color = '#24344d';
      applyTheme(); renderAll();
    });
    await ctx.electronApp.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().find((w) => w.webContents.getURL().includes('index.html')).setBounds({ width: 640, height: 800 }));
    await check(win, '#docContent', false, true);
    await win.screenshot({ path: testInfo.outputPath('document-dark-narrow.png') });
    await scrollToLast(win, '#docContent');
    expect(await win.evaluate(() => JSON.stringify(state.notes.map((n) => ({ id: n.id, content: n.content, tables: n.tables }))))).toBe(original);
    expect(await win.evaluate(() => saveNow())).toBe(true);
    const disk = JSON.parse(await fs.readFile(path.join(ctx.userDataDir, 'notes-data.json'), 'utf8'));
    expect(disk.notes.find((n) => n.id === 'read-main').tables).toEqual(tables);
    expect(disk.notes.find((n) => n.id === 'read-pin').tables).toEqual(tables);
    expect(errors).toEqual([]);
  } finally { await closeApp(ctx); }
});
