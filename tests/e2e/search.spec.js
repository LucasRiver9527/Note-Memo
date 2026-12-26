const { test, expect } = require('@playwright/test');
const { path, fs, EXPECTED_VERSION, openApp, closeApp, stableClick, v128Note, v128GrabPoint, v128DocSeed } = require('./app-fixture.js');

// V128-01B: memo search summaries are display-only and preserve existing filtering.
function v128MemoSeed(notes) {
  return { version: 2, settings: { viewMode: 'memo', lastSeenVersion: EXPECTED_VERSION, sortMode: 'custom', noteOrder: notes.map(n => n.id) }, groups: [{ id: 'g1', name: 'Project', color: '#12bba9' }], trash: [], notes };
}

// V128-01D2: TODO view search explanation and safe locate (display-only, filtering unchanged).
function v128TodoSeed(notes, groups) {
  return { version: 2, settings: { viewMode: 'todo', lastSeenVersion: EXPECTED_VERSION, sortMode: 'custom', noteOrder: notes.map(n => n.id) }, groups: groups || [{ id: 'g1', name: 'Project', color: '#12bba9' }], trash: [], notes };
}

test('V128-01B inputs and plain body locate without persisting search markup', async ({}, testInfo) => {
  const notes = [
    { ...v128Note('title-hit', 0, 0, 1), title: 'A target title', content: 'ordinary body' },
    { ...v128Note('body-hit', 0, 0, 2), title: 'Body note', content: 'first line\nliteral <tag> & target after newline' },
    { ...v128Note('task-hit', 0, 0, 3), title: 'Tasks', type: 'todo', items: [{ id: 'first', text: 'no match', done: false }, { id: 'second', text: 'a target task', done: false }] },
    { ...v128Note('preview-hit', 0, 0, 4), title: 'Reading', content: 'preview target', preview: true }
  ];
  const ctx = await openApp({ seed: v128MemoSeed(notes) });
  const win = ctx.win;
  const row = id => win.locator('#memoList .memo-row[data-id="' + id + '"]');
  try {
    await expect(win.locator('.memo-search')).toHaveCount(0);
    const original = await win.evaluate(() => state.notes.map(n => ({ id: n.id, title: n.title, content: n.content, items: n.items, preview: n.preview, x: n.x, y: n.y, positionAll: n.positionAll, z: n.z })));
    await win.locator('#searchInput').fill('target');
    await expect(win.locator('#memoList .memo-search')).toHaveCount(4);
    await expect(win.locator('#searchInput')).toBeFocused();
    // Editing refreshes only the summary; input node/focus and fresh targeting survive.
    const editedTitle = row('title-hit').locator('.note-title');
    await editedTitle.fill('Revised target title');
    await expect(editedTitle).toBeFocused();
    await expect(row('title-hit').locator('.memo-search-snippet')).toHaveText('Revised target title');
    await row('title-hit').locator('.memo-search-locate').click();
    expect(await editedTitle.evaluate(el => el.selectionStart)).toBe(8);
    await editedTitle.fill(notes[0].title);
    await row('title-hit').locator('.memo-search-locate').focus();
    await win.keyboard.press('Enter');
    const title = row('title-hit').locator('.note-title');
    await expect(title).toBeFocused();
    expect(await title.evaluate(el => el.value.slice(el.selectionStart, el.selectionEnd))).toBe('target');
    await row('body-hit').locator('.memo-search-locate').click();
    expect(await win.evaluate(() => window.getSelection().toString())).toBe('target');
    await expect(row('body-hit').locator('.note-content')).toBeFocused();
    await row('task-hit').locator('.memo-search-locate').click();
    const task = row('task-hit').locator('.todo-text').nth(1);
    await expect(task).toBeFocused();
    expect(await task.evaluate(el => el.value.slice(el.selectionStart, el.selectionEnd))).toBe('target');
    await row('preview-hit').locator('.memo-search-locate').click();
    expect(await win.evaluate(() => window.getSelection().toString())).toBe('target');
    await expect(row('preview-hit').locator('.note-content')).toHaveAttribute('contenteditable', 'false');
    await win.locator('#searchInput').fill('<tag> &');
    await expect(win.locator('#memoList .memo-row')).toHaveCount(1);
    await expect(row('body-hit').locator('.memo-search mark')).toHaveText('<tag> &');
    expect(await row('body-hit').locator('.memo-search tag').count()).toBe(0);
    await row('body-hit').locator('.memo-search-locate').click();
    expect(await win.evaluate(() => window.getSelection().toString())).toBe('<tag> &');
    await win.locator('#searchClear').click();
    expect(await win.evaluate(() => window.getSelection().toString())).toBe('');
    await expect(win.locator('.memo-search')).toHaveCount(0);
    await expect(win.locator('#memoList .memo-row')).toHaveCount(4);
    expect(await win.evaluate(() => state.notes.map(n => ({ id: n.id, title: n.title, content: n.content, items: n.items, preview: n.preview, x: n.x, y: n.y, positionAll: n.positionAll, z: n.z })))).toEqual(original);
    expect(await win.evaluate(() => saveNow())).toBe(true);
    const disk = JSON.parse(await fs.readFile(path.join(ctx.userDataDir, 'notes-data.json'), 'utf8'));
    expect(disk.notes.find(n => n.id === 'body-hit').content).toBe(notes[1].content);
    // Visual evidence: ordinary summary, card material, wide/light then narrow/dark/glass.
    await win.locator('#searchInput').fill('target');
    await win.screenshot({ path: testInfo.outputPath('memo-search-light.png') });
    await win.setViewportSize({ width: 640, height: 780 });
    await win.evaluate(() => {
      state.settings.appearanceMode = 'dark'; state.settings.glass = true; state.settings.noteOpacity = 85;
      state.settings.backgroundImage = 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="640" height="780"><defs><linearGradient id="g"><stop stop-color="#1a3245"/><stop offset="1" stop-color="#506144"/></linearGradient></defs><rect width="640" height="780" fill="url(#g)"/></svg>');
      state.notes.forEach(n => { n.color = '#294441'; }); applyTheme(); renderAll();
    });
    await expect(win.locator('.memo-search')).toHaveCount(4);
    expect(await row('body-hit').evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
    await win.screenshot({ path: testInfo.outputPath('memo-search-dark-narrow.png') });
  } finally { await closeApp(ctx); }
});

test('V128-01B unsupported content remains visible; cross-field phrases excluded; group/batch actions preserve scope', async () => {
  const notes = [
    { ...v128Note('rich', 0, 0, 1), title: 'Rich', content: '**target**', groupId: 'g1' },
    { ...v128Note('table', 0, 0, 2), title: 'Table', content: '[[table:t1]]', tables: [{ id: 't1', rows: 1, cols: 1, cells: [['target']], merges: [], diagonals: [] }], groupId: 'g1' },
    { ...v128Note('cross', 0, 0, 3), title: 'target', content: 'bridge', groupId: 'g1' },
    { ...v128Note('archived', 0, 0, 4), title: 'target archived', content: 'keep', groupId: 'g1', archived: true }
  ];
  const ctx = await openApp({ seed: v128MemoSeed(notes) });
  const win = ctx.win;
  const ids = () => win.evaluate(() => Array.from(document.querySelectorAll('#memoList .memo-row')).map(el => el.dataset.id));
  try {
    await win.locator('#searchInput').fill('target');
    expect(await ids()).toEqual(['rich', 'table', 'cross']);
    for (const id of ['rich', 'table']) {
      const row = win.locator('.memo-row[data-id="' + id + '"]');
      await expect(row.locator('.memo-search-locate')).toHaveText(id === 'table' ? '查看表格' : '查看便签');
      await expect(row.locator('.memo-search-snippet')).not.toContainText('[[table:');
      await expect(row.locator('.memo-search mark')).toHaveText('target');
      await row.locator('.memo-search-locate').click();
      await expect(id === 'table' ? row.locator('.note-table-block') : row).toBeFocused();
    }
    await win.locator('#searchInput').fill('target bridge');
    expect(await ids()).toEqual([]);
    await expect(win.locator('.memo-search-locate')).toHaveCount(0);
    await win.locator('#searchInput').fill('Project');
    expect(await ids()).toEqual(['rich', 'table', 'cross']);
    await win.locator('#btnBatchToggle').click();
    const groupButton = win.locator('.memo-row[data-id="rich"] .memo-search-locate');
    await expect(groupButton).toHaveText('查看分组');
    await groupButton.click();
    expect(await win.evaluate(() => Array.from(selectedNotes))).toEqual([]);
    await expect(win.locator('.memo-row[data-id="rich"] .group-tag')).toBeFocused();
    expect(await win.evaluate(() => filter.group)).toBe('all');
    await win.locator('#btnBatchToggle').click();
    await win.locator('#btnArchiveFilter').click();
    expect(await ids()).toEqual(['archived']);
    await win.locator('#searchClear').click();
    await expect(win.locator('.memo-search')).toHaveCount(0);
    expect(await ids()).toEqual(['archived']);
  } finally { await closeApp(ctx); }
});

test('V128-01C rendered rich, table and attachment summaries use visible text only', async ({}, testInfo) => {
  const seed = v128MemoSeed([
    { ...v128Note('rich-visible', 0, 0, 1), title: 'Formatting', content: '[[align:center]]**target** ==bright== [[c:#007755]]colored[[/c]] https://example.invalid/target[[/align]]', preview: true },
    { ...v128Note('table-visible', 0, 0, 2), title: 'Table', content: '[[table:t1]]', tables: [{ id: 't1', rows: 1, cols: 2, cells: [['hiddenword', '**target** <cell> &']], merges: [], diagonals: [{ r: 0, c: 0, dir: 'tlbr', t1: '**alpha**', t2: '==beta==' }] }] },
    { ...v128Note('file-visible', 0, 0, 3), title: 'Attachment', content: '[[file:f1]]', files: [{ id: 'f1', path: 'C:/private-folder/target-report.md', isDir: false }], groupId: 'g2' },
    { ...v128Note('neighbors', 0, 0, 4), title: 'Separate cells', content: '[[table:t2]]', tables: [{ id: 't2', rows: 1, cols: 2, cells: [['left', 'right']], merges: [], diagonals: [] }] }
  ]);
  seed.groups.push({ id: 'g2', name: 'target-report', color: '#aa66cc' });
  const ctx = await openApp({ seed });
  const win = ctx.win;
  const row = id => win.locator('.memo-row[data-id="' + id + '"]');
  try {
    const original = await win.evaluate(() => state.notes.map(n => ({ id: n.id, content: n.content, tables: n.tables, files: n.files, preview: n.preview, positionAll: n.positionAll })));
    await win.locator('#searchInput').fill('target');
    await expect(row('rich-visible').locator('.memo-search-source')).toHaveText('正文');
    await expect(row('rich-visible').locator('.memo-search-snippet')).not.toContainText('[[align');
    await expect(row('rich-visible').locator('.memo-search-snippet')).not.toContainText('**');
    await expect(row('rich-visible').locator('.memo-search-snippet')).not.toContainText('[[c:');
    await expect(row('rich-visible').locator('.memo-search mark')).toHaveText('target');
    await expect(row('rich-visible').locator('.memo-search-locate')).toHaveText('查看便签');
    await row('rich-visible').locator('.memo-search-locate').click();
    await expect(row('rich-visible')).toBeFocused();
    await expect(row('rich-visible').locator('.note-content')).toHaveAttribute('contenteditable', 'false');
    await expect(row('table-visible').locator('.memo-search-source')).toHaveText('表格');
    await expect(row('table-visible').locator('.memo-search-snippet')).toHaveText('target <cell> &');
    await row('table-visible').locator('.memo-search-locate').click();
    await expect(row('table-visible').locator('.note-table-block')).toBeFocused();
    await expect(row('table-visible').locator('.note-table-block')).toHaveAttribute('tabindex', '0');
    await win.screenshot({ path: testInfo.outputPath('rich-table-summary.png') });
    for (const query of ['colored', 'bright', 'https://example.invalid/target']) {
      await win.locator('#searchInput').fill(query);
      await expect(row('rich-visible').locator('.memo-search mark')).toHaveText(query);
    }
    // Each diagonal half is independent and remains visible text.
    await win.locator('#searchInput').fill('alpha');
    await expect(row('table-visible').locator('.memo-search-source')).toHaveText('表格');
    await expect(row('table-visible').locator('.memo-search-snippet')).toHaveText('alpha');
    await win.locator('#searchInput').fill('beta');
    await expect(row('table-visible').locator('.memo-search-snippet')).toHaveText('beta');
    // V128-01E2: text replaced by a diagonal is not visible, so it no longer matches.
    await win.locator('#searchInput').fill('hiddenword');
    await expect(win.locator('#memoList .memo-row')).toHaveCount(0);
    // V128-01E2: separate cells are independent units; a phrase spanning them no longer matches.
    await win.locator('#searchInput').fill('left right');
    await expect(win.locator('#memoList .memo-row')).toHaveCount(0);
    // V128-01E2: the referenced filename is visible-text indexed (name only, never the path).
    await win.locator('#searchInput').fill('target-report');
    await expect(row('file-visible').locator('.memo-search-source')).toHaveText('附件');
    await expect(row('file-visible').locator('.memo-search-snippet')).not.toContainText('private-folder');
    await expect(row('file-visible').locator('.memo-search-locate')).toHaveText('查看附件');
    await win.evaluate(() => {
      window.__searchOpenedFiles = 0;
      document.querySelector('.memo-row[data-id="file-visible"] .file-link').addEventListener('click', () => { window.__searchOpenedFiles++; });
    });
    await row('file-visible').locator('.memo-search-locate').click();
    await expect(row('file-visible').locator('.file-link')).toBeFocused();
    expect(await win.evaluate(() => window.__searchOpenedFiles)).toBe(0);
    // V128-01E2: filename is indexed, so a visible filename substring matches.
    await win.locator('#searchInput').fill('.md');
    await expect(win.locator('#memoList .memo-row')).toHaveCount(1);
    await expect(row('file-visible')).toBeVisible();
    await win.locator('#searchInput').fill('target');
    await win.evaluate(() => { state.settings.markdown = false; renderAll(); });
    await expect(row('table-visible').locator('.memo-search-snippet')).toHaveText('**target** <cell> &');
    await win.locator('#searchClear').click();
    await expect(win.locator('.memo-search')).toHaveCount(0);
    expect(await win.evaluate(() => state.notes.map(n => ({ id: n.id, content: n.content, tables: n.tables, files: n.files, preview: n.preview, positionAll: n.positionAll })))).toEqual(original);
    expect(await win.evaluate(() => saveNow())).toBe(true);
    const disk = JSON.parse(await fs.readFile(path.join(ctx.userDataDir, 'notes-data.json'), 'utf8'));
    expect(disk.notes.find(n => n.id === 'rich-visible').content).toBe(seed.notes[0].content);
    expect(disk.notes.find(n => n.id === 'table-visible').tables).toEqual(original.find(n => n.id === 'table-visible').tables);
  } finally { await closeApp(ctx); }
});

test('V128-01D canvas search refreshes reused cards and preserves layout and interactions', async ({}, testInfo) => {
  const notes = [
    { ...v128Note('canvas-body', 20, 20, 10), title: 'Body', content: 'first target then second <tag> &', w: 240, h: 200 },
    { ...v128Note('canvas-rich', 290, 20, 11), title: 'Rich', content: '**target** second', preview: true, w: 240, h: 200 }
  ];
  const seed = v128MemoSeed(notes); seed.settings.viewMode = 'board';
  const ctx = await openApp({ seed }); const win = ctx.win;
  const card = id => win.locator('#board .note[data-id="' + id + '"]');
  try {
    await expect(win.locator('#board .memo-search')).toHaveCount(0);
    const original = await win.evaluate(() => state.notes.map(n => ({ id:n.id, content:n.content, w:n.w, h:n.h, x:n.x, y:n.y, positionAll:n.positionAll, z:n.z })));
    const bodyHeight = await card('canvas-body').locator('.note-body').evaluate(el => el.clientHeight);
    await card('canvas-body').evaluate(el => { window.__canvasSearchCard = el; });
    await win.locator('#searchInput').fill('target');
    await expect(win.locator('#board .memo-search')).toHaveCount(2);
    await expect(win.locator('#searchInput')).toBeFocused();
    await expect(card('canvas-body').locator('mark')).toHaveText('target');
    await win.locator('#searchInput').fill('second');
    await expect(card('canvas-body').locator('mark')).toHaveText('second');
    expect(await card('canvas-body').evaluate(el => el === window.__canvasSearchCard)).toBe(true);
    await win.locator('#findResults').click();
    await win.locator('#findList [data-note=canvas-body]').click();
    await win.locator('#findHere').click();
    expect(await win.evaluate(() => window.getSelection().toString())).toBe('second');
    await expect(card('canvas-body').locator('.note-content')).toBeFocused();
    // Compact summary consumes at most one small line and never changes stored geometry.
    expect(await card('canvas-body').locator('.note-body').evaluate(el => el.clientHeight)).toBeGreaterThanOrEqual(bodyHeight - 38);
    for (const id of ['canvas-body', 'canvas-rich']) {
      expect(await card(id).evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
    }
    await win.locator('#findResults').click();
    await win.locator('#findList [data-note=canvas-rich]').click();
    await win.locator('#findHere').click();
    await expect(card('canvas-rich')).toBeFocused();
    await expect(card('canvas-rich').locator('.note-content')).toHaveAttribute('contenteditable', 'false');
    await win.locator('#btnBatchToggle').click();
    await expect(win.locator('#findHere')).toBeHidden();
    await card('canvas-body').locator('.memo-search-locate').click();
    expect(await win.evaluate(() => selectedNotes.size)).toBe(0);
    expect(await win.locator('.note.dragging, .note.drag-raised').count()).toBe(0);
    await win.locator('#btnBatchToggle').click();
    await win.screenshot({ path: testInfo.outputPath('canvas-search-light.png') });
    await win.setViewportSize({ width:640, height:780 });
    await win.evaluate(() => { state.settings.appearanceMode='dark'; state.settings.glass=true; state.settings.noteOpacity=75; state.settings.backgroundImage='data:image/svg+xml,'+encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="640" height="780"><defs><linearGradient id="g"><stop stop-color="#1a3245"/><stop offset="1" stop-color="#506144"/></linearGradient></defs><rect width="640" height="780" fill="url(#g)"/></svg>'); state.notes.forEach(n=>n.color='#294441'); applyTheme(); renderAll(); });
    await expect(win.locator('#board .memo-search')).toHaveCount(2);
    await win.screenshot({ path: testInfo.outputPath('canvas-search-dark.png') });
    await win.locator('#searchClear').click();
    await expect(win.locator('#board .memo-search')).toHaveCount(0);
    expect(await card('canvas-body').locator('.note-body').evaluate(el=>el.clientHeight)).toBe(bodyHeight);
    expect(await win.evaluate(() => state.notes.map(n => ({ id:n.id, content:n.content, w:n.w, h:n.h, x:n.x, y:n.y, positionAll:n.positionAll, z:n.z })))).toEqual(original);
    expect(await win.evaluate(() => saveNow())).toBe(true);
    const disk=JSON.parse(await fs.readFile(path.join(ctx.userDataDir,'notes-data.json'),'utf8'));
    expect(disk.notes.find(n=>n.id==='canvas-body').content).toBe(notes[0].content);
    // Real header drag remains available while searching, with transient elevation restored.
    await win.locator('#searchInput').fill('target');
    const grab=await v128GrabPoint(win,'canvas-body');
    await win.mouse.move(grab.x,grab.y); await win.mouse.down();
    await win.mouse.move(grab.x+35,grab.y+25,{steps:5}); await win.mouse.up();
    expect(await win.evaluate(() => effPos(state.notes.find(n=>n.id==='canvas-body')).x)).not.toBe(original[0].positionAll.x);
    await expect(win.locator('.note.dragging, .note.drag-raised')).toHaveCount(0);
  } finally { await closeApp(ctx); }
});

test('V128-01D2 todo view explains own-item/title/group matches, safe locate, literal text, and preserves filtering', async () => {
  const notes = [
    { ...v128Note('t1', 0, 0, 1), title: 'Alpha List', groupId: 'g1', type: 'todo', items: [
      { id: 'i1', text: 'target milk <x> & eggs', done: false },
      { id: 'i2', text: 'other task', done: false },
      { id: 'i3', text: 'done target', done: true }
    ] },
    { ...v128Note('t2', 0, 0, 2), title: 'target title note', type: 'todo', items: [{ id: 'j1', text: 'nothing here', done: false }] }
  ];
  const ctx = await openApp({ seed: v128TodoSeed(notes) });
  const win = ctx.win;
  const pageErrors = [];
  win.on('pageerror', (e) => pageErrors.push(String(e && e.message || e)));
  const line = (nid, iid) => win.locator('#todoList .todo-line[data-note="' + nid + '"][data-item="' + iid + '"]');
  try {
    const snapshot = () => win.evaluate(() => state.notes.map(n => ({ id: n.id, title: n.title, content: n.content, items: n.items, done: (n.items || []).map(i => i.done), x: n.x, y: n.y, positionAll: n.positionAll, z: n.z })));
    const original = await snapshot();
    await expect(win.locator('#todoList .todo-search')).toHaveCount(0);
    await win.locator('#searchInput').fill('target');
    // Scope/count: t1/i1 (own), t1/i3 (own, completed kept), t2/j1 (title match => all items)
    await expect(win.locator('#todoList .todo-line')).toHaveCount(3);
    // Own item: highlighted in existing .tl-text, source 待办, locate button
    await expect(line('t1', 'i1').locator('.tl-text mark')).toHaveText('target');
    await expect(line('t1', 'i1').locator('.todo-search-source')).toHaveText('待办');
    await expect(line('t1', 'i1').locator('.todo-search-locate')).toHaveText('定位');
    // Completed row retained with done styling and still explained
    await expect(line('t1', 'i3')).toHaveClass(/done/);
    await expect(line('t1', 'i3').locator('.tl-text mark')).toHaveText('target');
    // Title match explains scope with a bounded snippet (mark inside snippet, not the task text)
    await expect(line('t2', 'j1').locator('.todo-search-source')).toHaveText('标题');
    await expect(line('t2', 'j1').locator('.todo-search-snippet mark')).toHaveText('target');
    await expect(line('t2', 'j1').locator('.tl-text mark')).toHaveCount(0);
    // Own-item click locate: navigates to board, focuses the exact live item input and selects the match
    await line('t1', 'i1').locator('.todo-search-locate').click();
    const boardItem0 = win.locator('.note[data-id="t1"] .todo-text').nth(0);
    await expect(boardItem0).toBeFocused();
    expect(await boardItem0.evaluate(el => el.value.slice(el.selectionStart, el.selectionEnd))).toBe('target');
    // Keyboard task locate on the non-first item (i3 => index 2) proves stable id/index mapping
    await stableClick(win.locator('#viewTodo'));
    await win.locator('#searchInput').fill('target');
    await line('t1', 'i3').locator('.todo-search-locate').focus();
    await win.keyboard.press('Enter');
    const boardItem2 = win.locator('.note[data-id="t1"] .todo-text').nth(2);
    await expect(boardItem2).toBeFocused();
    expect(await boardItem2.evaluate(el => el.value.slice(el.selectionStart, el.selectionEnd))).toBe('target');
    // Keyboard locate for the title row
    await stableClick(win.locator('#viewTodo'));
    await win.locator('#searchInput').fill('target');
    await line('t2', 'j1').locator('.todo-search-locate').focus();
    await win.keyboard.press('Enter');
    const boardTitle = win.locator('.note[data-id="t2"] .note-title');
    await expect(boardTitle).toBeFocused();
    expect(await boardTitle.evaluate(el => el.value.slice(el.selectionStart, el.selectionEnd))).toBe('target');
    // Literal special characters are marked as text, never parsed as HTML
    await stableClick(win.locator('#viewTodo'));
    await win.locator('#searchInput').fill('<x> &');
    await expect(win.locator('#todoList .todo-line')).toHaveCount(1);
    await expect(line('t1', 'i1').locator('.tl-text mark')).toHaveText('<x> &');
    expect(await line('t1', 'i1').locator('.tl-text x').count()).toBe(0);
    // Clear restores fully and search/locate did not mutate data
    await win.locator('#searchClear').click();
    await expect(win.locator('#todoList .todo-search')).toHaveCount(0);
    expect(await snapshot()).toEqual(original);
    expect(await win.evaluate(() => saveNow())).toBe(true);
    let disk = JSON.parse(await fs.readFile(path.join(ctx.userDataDir, 'notes-data.json'), 'utf8'));
    expect(disk.notes.find(n => n.id === 't1').items.map(i => i.text)).toEqual(['target milk <x> & eggs', 'other task', 'done target']);
    // Existing checkbox toggle works on a VISIBLE row (i1) under an active query
    await win.locator('#searchInput').fill('target');
    await expect(win.locator('#todoList .todo-line')).toHaveCount(3);
    await line('t1', 'i1').locator('input[type=checkbox]').click();
    expect(await win.evaluate(() => state.notes.find(n => n.id === 't1').items.find(i => i.id === 'i1').done)).toBe(true);
    await expect(win.locator('#todoList .todo-line')).toHaveCount(3);
    // Existing delete still works
    await line('t1', 'i3').locator('.tl-del').click();
    expect(await win.evaluate(() => state.notes.find(n => n.id === 't1').items.some(i => i.id === 'i3'))).toBe(false);
    await expect(win.locator('#todoList .todo-line')).toHaveCount(2);
    expect(await win.evaluate(() => saveNow())).toBe(true);
    disk = JSON.parse(await fs.readFile(path.join(ctx.userDataDir, 'notes-data.json'), 'utf8'));
    const savedTexts = disk.notes.find(n => n.id === 't1').items.map(i => i.text);
    expect(savedTexts).toEqual(['target milk <x> & eggs', 'other task']);
    expect(savedTexts.join('|')).not.toContain('<mark>');
    // No page errors during query / re-render / locate
    expect(pageErrors).toEqual([]);
  } finally { await closeApp(ctx); }
});

test('V128-01D2 group match focuses group tag without filter change; raw reminder body gets honest fallback', async ({}, testInfo) => {
  const future = new Date(Date.now() + 3600000).toISOString();
  const notes = [
    { ...v128Note('g1note', 0, 0, 1), title: 'Tasks', groupId: 'g1', type: 'todo', items: [{ id: 'k1', text: 'ordinary', done: false }] },
    { ...v128Note('rem', 0, 0, 2), title: 'Reminder note', type: 'note', content: '**secret** [[file:f1]]', files: [{ id: 'f1', path: 'C:/private-only/example.md', isDir: false }], reminder: { enabled: true, time: future, fired: false } }
  ];
  const ctx = await openApp({ seed: v128TodoSeed(notes) });
  const win = ctx.win;
  try {
    // Group-indexed match: every item row of the grouped note explains via 分组 and can focus the group tag
    await win.locator('#searchInput').fill('Project');
    const grow = win.locator('#todoList .todo-line[data-note="g1note"]').first();
    await expect(grow.locator('.todo-search-source')).toHaveText('分组');
    await expect(grow.locator('.todo-search-snippet mark')).toHaveText('Project');
    await expect(grow.locator('.todo-search-locate')).toHaveText('查看分组');
    await grow.locator('.todo-search-locate').click();
    await expect(win.locator('.note[data-id="g1note"] .group-tag')).toBeFocused();
    expect(await win.evaluate(() => filter.group)).toBe('all');
    // Reminder row legitimately visible because its raw content matches: honest Body fallback, no protocol leakage
    await stableClick(win.locator('#viewTodo'));
    await win.locator('#searchInput').fill('secret');
    const rrow = win.locator('#todoList .todo-line[data-note="rem"]').first();
    await expect(rrow).toBeVisible();
    await expect(rrow.locator('.todo-search-source')).toHaveText('正文');
    await expect(rrow.locator('.todo-search-snippet')).toContainText('在便签内容中找到匹配');
    await expect(rrow.locator('.todo-search-snippet')).not.toContainText('[[');
    await expect(rrow.locator('.todo-search-snippet')).not.toContainText('private-only');
    await expect(rrow.locator('.todo-search-locate')).toHaveText('查看便签');
    // Fallback locate: opens the note safely, no content/geometry/z change and no file/link launch
    const before = await win.evaluate(() => { const n = state.notes.find(x => x.id === 'rem'); return { content: n.content, files: n.files, x: n.x, y: n.y, positionAll: n.positionAll, z: n.z }; });
    await win.evaluate(() => {
      window.__fileOpened = 0;
      // 捕获阶段监听 document：跨渲染存活，只有真正点到附件/链接才计数（不等待、不吞异常）。
      document.addEventListener('click', (e) => {
        if (e.target && e.target.closest && e.target.closest('.file-link, a.note-link')) window.__fileOpened++;
      }, true);
    });
    await rrow.locator('.todo-search-locate').click();
    await expect(win.locator('.note[data-id="rem"]')).toBeFocused();
    expect(await win.evaluate(() => window.__fileOpened)).toBe(0);
    expect(await win.evaluate(() => { const n = state.notes.find(x => x.id === 'rem'); return { content: n.content, files: n.files, x: n.x, y: n.y, positionAll: n.positionAll, z: n.z }; })).toEqual(before);
    // Reminder clear still works
    await stableClick(win.locator('#viewTodo'));
    await win.locator('#searchInput').fill('secret');
    await win.locator('#todoList .todo-line[data-note="rem"] .tl-del').click();
    expect(await win.evaluate(() => state.notes.find(x => x.id === 'rem').reminder)).toBe(null);
    // Visual evidence: legitimate query shows summaries (never an empty strip state) in light/wide then dark/narrow/glass
    await win.locator('#searchInput').fill('Project');
    await expect(win.locator('#todoList .todo-search').first()).toBeVisible();
    await win.screenshot({ path: testInfo.outputPath('todo-search-light.png') });
    await win.setViewportSize({ width: 640, height: 780 });
    await win.evaluate(() => {
      state.settings.appearanceMode = 'dark'; state.settings.glass = true; state.settings.noteOpacity = 85;
      state.settings.backgroundImage = 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="640" height="780"><defs><linearGradient id="g"><stop stop-color="#1a3245"/><stop offset="1" stop-color="#506144"/></linearGradient></defs><rect width="640" height="780" fill="url(#g)"/></svg>');
      applyTheme(); renderAll();
    });
    await expect(win.locator('#todoList .todo-search').first()).toBeVisible();
    expect(await win.locator('#todoList').evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
    await win.screenshot({ path: testInfo.outputPath('todo-search-dark-narrow.png') });
  } finally { await closeApp(ctx); }
});

test('V136 文档内查找不改正文或筛选，跨格式循环并恢复原生编辑', async () => {
  const note = { ...v128Note('find', 0, 0, 1), title: '读书笔记', content: '春**天** 🐦\n' + '段落\n'.repeat(50) + '春天' };
  const ctx = await openApp({ seed: v128DocSeed([note]) });
  const { win } = ctx;
  try {
    await win.locator('#searchInput').fill('读书');
    await stableClick(win.locator('.doc-pick-item .dp-title').first());
    const body = win.locator('#docContent');
    const input = win.locator('#docFindInput');
    const count = win.locator('#docFindCount');
    await expect(win.locator('#docChars')).toHaveText('105 字');
    await body.evaluate(el => {
      el.focus();
      const range = document.createRange();
      range.selectNodeContents(el.firstChild);
      const selection = getSelection();
      selection.removeAllRanges();
      selection.addRange(range);
    });
    const before = await body.innerHTML();
    await win.keyboard.press('Control+f');
    await expect(input).toBeFocused();
    await input.fill('春天');
    await expect(count).toHaveText('1 / 2');
    await expect.poll(() => win.evaluate(() => CSS.highlights.get('doc-matches')?.size)).toBe(2);
    await input.press('Shift+Enter');
    await expect(count).toHaveText('2 / 2');
    expect(await win.locator('#canvas').evaluate(el => el.scrollTop)).toBeGreaterThan(0);
    await input.press('Enter');
    await expect(count).toHaveText('1 / 2');
    await input.press('ArrowUp');
    await expect(count).toHaveText('2 / 2');
    await input.press('ArrowDown');
    await input.fill('.*');
    await expect(count).toHaveText('0 / 0');
    await input.press('Escape');
    await expect(body).toBeFocused();
    expect(await win.evaluate(() => getSelection().toString())).toBe('春');
    expect(await body.innerHTML()).toBe(before);
    expect(await win.evaluate(() => state.notes[0].content)).toBe(note.content);
    await expect(win.locator('#searchInput')).toHaveValue('读书');
    await win.keyboard.insertText('秋');
    await expect(win.locator('#docSaved')).toBeVisible();
    await win.keyboard.press('Control+z');
    expect(await body.innerText()).toContain('春天');
    const scroll = await win.locator('#canvas').evaluate(el => { el.scrollTop = 400; return el.scrollTop; });
    expect(scroll).toBeGreaterThan(0);
    await win.locator('#btnDocPreview').click();
    await expect.poll(() => win.locator('#canvas').evaluate(el => el.scrollTop)).toBe(scroll);
    await stableClick(win.locator('#btnDocFind'));
    await input.fill('春天');
    await expect(count).toHaveText('1 / 2');
    await win.screenshot({ path: test.info().outputPath('doc-find.png') });
    await stableClick(win.locator('#btnDocBack'));
    expect(await win.evaluate(() => CSS.highlights.has('doc-matches'))).toBe(false);
  } finally { await closeApp(ctx); }
});

test('V136 文档对齐菜单生效，写盘失败不显示已保存，重试后找回内容', async () => {
  const ctx = await openApp({ seed: v128DocSeed([v128Note('retry', 0, 0, 1)]) });
  const { win, electronApp } = ctx;
  try {
    await stableClick(win.locator('.doc-pick-item .dp-title').first());
    const body = win.locator('#docContent');
    await body.focus();
    await win.keyboard.press('Control+a');
    await win.locator('#btnDocAlign').click();
    await win.locator('#btnDocAlignCenter').click();
    await expect(body.locator('.note-align')).toHaveCSS('text-align', 'center');
    await expect(win.locator('#btnDocAlign use')).toHaveAttribute('href', '#ui-cm-align-center');
    await expect(win.locator('#docAlignPanel')).toBeHidden();
    await win.evaluate(() => saveNow());
    await electronApp.evaluate(({ ipcMain }) => {
      globalThis.__docSave = ipcMain._invokeHandlers.get('data:save');
      ipcMain.removeHandler('data:save');
      ipcMain.handle('data:save', () => { throw new Error('simulated disk error'); });
    });
    await win.locator('#docTitle').fill('写盘失败时保留标题');
    await expect(win.locator('#saveWarning')).toBeVisible();
    await expect(win.locator('#docSaved')).toBeHidden();
    await electronApp.evaluate(({ ipcMain }) => {
      ipcMain.removeHandler('data:save');
      ipcMain.handle('data:save', globalThis.__docSave);
    });
    await win.locator('#saveWarning button').click();
    await expect(win.locator('#docSaved')).toBeVisible();
    await expect(win.locator('#saveWarning')).toBeHidden();
    const data = JSON.parse(await fs.readFile(path.join(ctx.userDataDir, 'notes-data.json'), 'utf8'));
    expect(data.notes[0].title).toBe('写盘失败时保留标题');
    await expect(win.locator('#docSaved')).toBeHidden();
  } finally { await closeApp(ctx); }
});

test('V128-01D3 doc picker explains title/body/todo, locates live targets, keeps sort/order and refreshes summaries without rebuilding inputs', async () => {
  const notes = [
    { ...v128Note('dtitle', 0, 0, 1), title: 'Alpha target', content: 'ordinary body' },
    { ...v128Note('dbody', 0, 0, 2), title: 'Body doc', content: 'plain target text' },
    { ...v128Note('dtodo', 0, 0, 3), title: 'Tasks', type: 'todo', items: [{ id: 'k1', text: 'no match', done: false }, { id: 'k"2]', text: 'target task', done: false }] },
    { ...v128Note('dpreview', 0, 0, 4), title: 'Read', content: 'preview target', preview: true }
  ];
  const ctx = await openApp({ seed: v128DocSeed(notes) });
  const win = ctx.win;
  const pageErrors = [];
  win.on('pageerror', (e) => pageErrors.push(String(e && e.message || e)));
  const pick = id => win.locator('#docList .doc-pick-item[data-id="' + id + '"]');
  try {
    const snapshot = () => win.evaluate(() => ({
      notes: state.notes.map(n => ({ id: n.id, title: n.title, content: n.content, items: n.items, x: n.x, y: n.y, positionAll: n.positionAll, z: n.z })),
      sortMode: state.settings.sortMode, noteOrder: state.settings.noteOrder.slice()
    }));
    const original = await snapshot();
    await expect(win.locator('#docList .doc-search')).toHaveCount(0);
    // Correction 1: with EMPTY query the picker must not build detached rich content (renderRichCached call count 0).
    await win.evaluate(() => { window.__rrCalls = 0; window.__origRR = renderRichCached; window.renderRichCached = (...a) => { window.__rrCalls++; return window.__origRR(...a); }; });
    await win.evaluate(() => renderAll());
    expect(await win.evaluate(() => window.__rrCalls)).toBe(0);
    await win.locator('#searchInput').fill('target');
    expect(await win.evaluate(() => window.__rrCalls)).toBeGreaterThan(0);
    await win.evaluate(() => { window.renderRichCached = window.__origRR; });
    await expect(win.locator('#docList .doc-pick-item')).toHaveCount(4);
    await expect(pick('dtitle').locator('.doc-search-source')).toHaveText('标题');
    await expect(pick('dtitle').locator('.doc-search-snippet mark')).toHaveText('target');
    await expect(pick('dtitle').locator('.doc-search-locate')).toHaveText('定位');
    await expect(pick('dbody').locator('.doc-search-source')).toHaveText('正文');
    await expect(pick('dbody').locator('.doc-search-locate')).toHaveText('定位');
    await expect(pick('dtodo').locator('.doc-search-source')).toHaveText('待办');
    await expect(pick('dtodo').locator('.doc-search-snippet mark')).toHaveText('target');
    // Correction 6: safe summary hides the raw .dp-sub while searching
    await expect(pick('dtitle').locator('.dp-sub')).toBeHidden();
    // Picker button must not mutate sort/order or start a reorder
    await pick('dtitle').locator('.doc-search-locate').click();
    await expect(win.locator('#docTitle')).toBeFocused();
    expect(await win.evaluate(() => { const t = document.querySelector('#docTitle'); return t.value.slice(t.selectionStart, t.selectionEnd); })).toBe('target');
    const afterLocate = await win.evaluate(() => ({ sortMode: state.settings.sortMode, noteOrder: state.settings.noteOrder.slice(), z: state.notes.find(n => n.id === 'dtitle').z }));
    expect(afterLocate.sortMode).toBe(original.sortMode);
    expect(afterLocate.noteOrder).toEqual(original.noteOrder);
    // Summary refresh while editing the title must NOT rebuild the input node (caret/focus stable)
    await win.evaluate(() => { document.querySelector('#docTitle').__v128marker = 1; });
    await win.locator('#docTitle').fill('Revised target title');
    await expect(win.locator('#docTitle')).toBeFocused();
    expect(await win.evaluate(() => document.querySelector('#docTitle').__v128marker)).toBe(1);
    await expect(win.locator('.doc-search-snippet')).toHaveText('Revised target title');
    await win.locator('#docTitle').fill('Alpha target');
    await stableClick(win.locator('#btnDocBack'));
    await expect(win.locator('#docList .doc-pick-item')).toHaveCount(4);
    await expect(win.locator('#searchInput')).toHaveValue('target');
    // Correction 2: plain doc — type in content, keep same DOM/caret, then click Locate while still focused (no programmatic blur)
    await pick('dbody').locator('.doc-search-locate').click();
    await expect(win.locator('#docContent')).toBeFocused();
    expect(await win.evaluate(() => window.getSelection().toString())).toBe('target');
    await expect(win.locator('#docContent')).toHaveAttribute('contenteditable', 'true');
    await win.evaluate(() => { document.querySelector('#docContent').__v128marker = 1; });
    await win.locator('#docContent').click();
    await win.keyboard.type('X');
    expect(await win.evaluate(() => document.querySelector('#docContent').__v128marker)).toBe(1);
    await expect(win.locator('#docContent')).toBeFocused();
    await win.locator('.doc-search-locate').click();
    expect(await win.evaluate(() => window.getSelection().toString())).toBe('target');
    // Restore the intentionally-typed content so the final data comparison is meaningful
    await win.locator('#docContent').fill('plain target text');
    // Keyboard locate via Enter on a picker button (title)
    await stableClick(win.locator('#btnDocBack'));
    await pick('dtitle').locator('.doc-search-locate').focus();
    await win.keyboard.press('Enter');
    await expect(win.locator('#docTitle')).toBeFocused();
    // Correction 4: TODO document readonly — locate by dataset equality (id contains quote/bracket), focus readonly span (show; no editing)
    await stableClick(win.locator('#btnDocBack'));
    await pick('dtodo').locator('.doc-search-locate').click();
    expect(await win.evaluate(() => Array.from(document.querySelectorAll('#docList .todo-item')).map(el => el.dataset.itemId))).toContain('k"2]');
    await expect(win.locator('#docList .todo-item span:last-child').nth(1)).toBeFocused();
    expect(await win.evaluate(() => window.getSelection().toString())).toBe('target');
    expect(await win.locator('#docContent').count()).toBe(0);
    expect(await win.locator('#docList .todo-item input').count()).toBe(0);
    // Preview stays read-only with native selection
    await stableClick(win.locator('#btnDocBack'));
    await pick('dpreview').locator('.doc-search-locate').click();
    await expect(win.locator('#docContent')).toHaveAttribute('contenteditable', 'false');
    expect(await win.evaluate(() => window.getSelection().toString())).toBe('target');
    // Clear removes temporary UI, restores .dp-sub, and did not mutate data/sort
    await stableClick(win.locator('#btnDocBack'));
    await win.locator('#searchClear').click();
    await expect(win.locator('#docList .doc-search')).toHaveCount(0);
    await expect(win.locator('#docList .doc-pick-item')).toHaveCount(4);
    await expect(pick('dtitle').locator('.dp-sub')).toBeVisible();
    expect(await snapshot()).toEqual(original);
    expect(await win.evaluate(() => saveNow())).toBe(true);
    const disk = JSON.parse(await fs.readFile(path.join(ctx.userDataDir, 'notes-data.json'), 'utf8'));
    expect(disk.notes.find(n => n.id === 'dtitle').title).toBe('Alpha target');
    expect(JSON.stringify(disk.notes)).not.toContain('<mark>');
    expect(pageErrors).toEqual([]);
  } finally { await closeApp(ctx); }
});

test('V128-01D3 rich/table/file summaries use visible text, honest fallback, no path/protocol leakage or link launch', async ({}, testInfo) => {
  const groups = [{ id: 'g2', name: 'target-report', color: '#aa66cc' }];
  const notes = [
    { ...v128Note('drich', 0, 0, 1), title: 'Rich', content: '[[align:center]]**target** ==bright== [[c:#007755]]colored[[/c]][[/align]]', preview: true },
    { ...v128Note('dtable', 0, 0, 2), title: 'Table', content: '[[table:t1]]', tables: [{ id: 't1', rows: 1, cols: 2, cells: [['hiddenword', '**target** <cell> &']], merges: [], diagonals: [{ r: 0, c: 0, dir: 'tlbr', t1: '**alpha**', t2: '==beta==' }] }] },
    { ...v128Note('dfile', 0, 0, 3), title: 'Attachment', groupId: 'g2', content: '[[file:f1]]', files: [{ id: 'f1', path: 'C:/private-only/target-report.md', isDir: false }] },
    { ...v128Note('dcross', 0, 0, 4), title: 'Raw only', content: '[[table:t2]]', tables: [{ id: 't2', rows: 2, cols: 2, cells: [['visible', 'zzhidden'], ['b', 'c']], merges: [{ r: 0, c: 0, rowspan: 1, colspan: 2 }], diagonals: [] }] },
    { ...v128Note('dplain', 0, 0, 5), title: 'Plain target note', content: 'plain body' }
  ];
  const ctx = await openApp({ seed: v128DocSeed(notes, groups) });
  const win = ctx.win;
  const pick = id => win.locator('#docList .doc-pick-item[data-id="' + id + '"]');
  try {
    await win.locator('#searchInput').fill('target');
    await expect(win.locator('#docList .doc-pick-item')).toHaveCount(4);
    await expect(pick('drich').locator('.doc-search-source')).toHaveText('正文');
    await expect(pick('drich').locator('.doc-search-snippet')).not.toContainText('[[align');
    await expect(pick('drich').locator('.doc-search-snippet')).not.toContainText('**');
    await expect(pick('drich').locator('.doc-search-snippet mark')).toHaveText('target');
    await expect(pick('drich').locator('.doc-search-locate')).toHaveText('查看便签');
    await expect(pick('dtable').locator('.doc-search-source')).toHaveText('表格');
    await expect(pick('dtable').locator('.doc-search-snippet')).toHaveText('target <cell> &');
    await expect(pick('dtable').locator('.doc-search-locate')).toHaveText('查看表格');
    await expect(pick('dfile').locator('.doc-search-source')).toHaveText('附件');
    await expect(pick('dfile').locator('.doc-search-snippet')).not.toContainText('private-only');
    await expect(pick('dfile').locator('.doc-search-snippet')).toContainText('target-report.md');
    await expect(pick('dfile').locator('.doc-search-locate')).toHaveText('查看附件');
    // Correction 3: rich body view fallback focuses the read-only .doc-editor (never editable #docContent)
    await pick('drich').locator('.doc-search-locate').click();
    await expect(win.locator('.doc-editor')).toBeFocused();
    expect(await win.evaluate(() => document.activeElement && document.activeElement.id)).not.toBe('docContent');
    // Table locate focuses the table block without dispatching a click/edit
    await stableClick(win.locator('#btnDocBack'));
    await pick('dtable').locator('.doc-search-locate').click();
    await expect(win.locator('#docContent .note-table-block')).toBeFocused();
    // File locate focuses the link but must NOT open the file
    await stableClick(win.locator('#btnDocBack'));
    await win.evaluate(() => { window.__fileOpened = 0; document.addEventListener('click', (e) => { if (e.target && e.target.closest && e.target.closest('.file-link, a.note-link')) window.__fileOpened++; }, true); });
    await pick('dfile').locator('.doc-search-locate').click();
    await expect(win.locator('#docContent .file-link')).toBeFocused();
    expect(await win.evaluate(() => window.__fileOpened)).toBe(0);
    // V128-01E2: text hidden by a covered merged cell is not visible => zero results (no fallback row).
    await stableClick(win.locator('#btnDocBack'));
    await win.locator('#searchInput').fill('zzhidden');
    await expect(win.locator('#docList .doc-pick-item')).toHaveCount(0);
    // Opened doc filtered out returns to the picker (existing behavior), clear restores
    await win.locator('#searchClear').click();
    await expect(win.locator('#docList .doc-pick-item')).toHaveCount(5);
    await pick('dcross').click();
    await expect(win.locator('.doc-editor')).toBeVisible();
    await win.locator('#searchInput').fill('nomatch-zzz');
    await expect(win.locator('#docTitle')).toHaveCount(0);
    await win.locator('#searchClear').click();
    await expect(win.locator('#docList .doc-pick-item')).toHaveCount(5);
    // Delete opened doc via existing behavior (original card open) returns to picker
    await pick('dcross').click();
    await expect(win.locator('.doc-editor')).toBeVisible();
    await stableClick(win.locator('#btnDocMore'));
    await stableClick(win.locator('#btnDocDel'));
    expect(await win.evaluate(() => state.notes.some(n => n.id === 'dcross'))).toBe(false);
    // Visual evidence: legitimate query shows summaries (not empty state) in light/wide then dark/narrow/glass
    await win.locator('#searchInput').fill('target');
    await expect(win.locator('#docList .doc-search').first()).toBeVisible();
    await win.screenshot({ path: testInfo.outputPath('doc-search-light.png') });
    await win.setViewportSize({ width: 640, height: 780 });
    await win.evaluate(() => {
      state.settings.appearanceMode = 'dark'; state.settings.glass = true; state.settings.noteOpacity = 85;
      state.settings.backgroundImage = 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="640" height="780"><defs><linearGradient id="g"><stop stop-color="#1a3245"/><stop offset="1" stop-color="#506144"/></linearGradient></defs><rect width="640" height="780" fill="url(#g)"/></svg>');
      applyTheme(); renderAll();
    });
    await expect(win.locator('#docList .doc-search').first()).toBeVisible();
    expect(await win.locator('#docList').evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
    await win.screenshot({ path: testInfo.outputPath('doc-search-dark-narrow.png') });
  } finally { await closeApp(ctx); }
});

// V128-01E1: query matching is per-field (no cross-field phrase false matches).
test('V128-01E1 search matches per field without cross-field phrase false positives across views', async () => {
  const now = Date.now();
  const mk = (id, z, extra) => ({ ...v128Note(id, 0, 0, z), createdAt: now + z, updatedAt: now + z, ...extra });
  const notes = [
    mk('cross', 1, { title: 'alpha', content: 'beta' }),
    mk('genuine', 2, { title: 'alpha beta', content: 'x' }),
    mk('groupcross', 3, { title: 'alpha', content: 'beta', groupId: 'g1' }),
    mk('groupgenuine', 4, { title: 'x', content: 'y', groupId: 'g3' }),
    mk('todocross', 5, { title: 'task', type: 'todo', groupId: 'g2', items: [{ id: 't1', text: 'unrelated', done: false }] }),
    mk('todogenuine', 6, { title: 'other', type: 'todo', items: [{ id: 't2', text: 'task team', done: false }] }),
    mk('reminder', 7, { title: 'rem', content: 'body', reminder: { enabled: true, time: new Date(now + 3600000).toISOString(), fired: false } }),
    mk('reminder2', 8, { title: 'z', content: 'rem body', reminder: { enabled: true, time: new Date(now + 3600000).toISOString(), fired: false } }),
    mk('bodyphrase', 9, { title: 'z2', content: 'rem body' }),
    mk('desk', 10, { title: 'alpha beta', desktopPin: true }),
    mk('archivednote', 11, { title: 'archived alpha beta', archived: true })
  ];
  const seed = {
    version: 2,
    settings: { viewMode: 'board', lastSeenVersion: EXPECTED_VERSION, sortMode: 'custom', noteOrder: notes.map((n) => n.id) },
    groups: [{ id: 'g1', name: 'gamma', color: '#111111' }, { id: 'g2', name: 'team', color: '#222222' }, { id: 'g3', name: 'alpha gamma', color: '#333333' }],
    trash: [],
    notes
  };
  const ctx = await openApp({ seed });
  const win = ctx.win;
  const pageErrors = [];
  win.on('pageerror', (e) => pageErrors.push(String((e && e.message) || e)));
  try {
    const snapshot = () => win.evaluate(() => ({
      notes: state.notes.map((n) => ({ id: n.id, title: n.title, content: n.content, items: n.items, groupId: n.groupId, archived: n.archived, desktopPin: n.desktopPin, x: n.x, y: n.y, positionAll: n.positionAll, z: n.z })),
      noteOrder: state.settings.noteOrder.slice(),
      sortMode: state.settings.sortMode
    }));
    const original = await snapshot();
    const setQuery = (q) => win.evaluate((v) => { filter.query = v; const si = document.getElementById('searchInput'); if (si) si.value = v; renderAll(); }, q);
    const boardIds = () => win.evaluate(() => Array.from(document.querySelectorAll('#board .note')).map((el) => el.dataset.id));
    const visibleIds = () => win.evaluate(() => visibleNotes().map((n) => n.id));

    // No query: all non-archived/non-desktop notes visible (9); desktop/archived excluded as before.
    await setQuery('');
    expect((await boardIds()).sort()).toEqual(['bodyphrase', 'cross', 'genuine', 'groupcross', 'groupgenuine', 'reminder', 'reminder2', 'todocross', 'todogenuine'].sort());

    // Board: cross-field 'alpha'+'beta' must NOT match; only the genuine single-field phrase does.
    await setQuery('alpha beta');
    expect(await boardIds()).toEqual(['genuine']);
    // Title+group cross-field must not match; group's own phrase does.
    await setQuery('alpha gamma');
    expect(await visibleIds()).toEqual(['groupgenuine']);
    // Case/whitespace normalization preserved (literal, not regex).
    await setQuery('  ALPHA BETA  ');
    expect(await boardIds()).toEqual(['genuine']);
    // A literal regex-looking query stays literal.
    await setQuery('alpha bet.');
    expect(await boardIds()).toEqual([]);

    // Memo view uses the same per-field selector.
    await win.evaluate(() => setViewMode('memo'));
    await setQuery('alpha beta');
    await expect(win.locator('#memoList .memo-row')).toHaveCount(1);
    await expect(win.locator('#memoList .memo-row[data-id="genuine"]')).toHaveCount(1);

    // Doc picker too.
    await win.evaluate(() => setViewMode('doc'));
    await setQuery('alpha beta');
    await expect(win.locator('#docList .doc-pick-item')).toHaveCount(1);
    await expect(win.locator('#docList .doc-pick-item[data-id="genuine"]')).toHaveCount(1);

    // TODO view: noteMatch is per title/group; own item phrase still matches; cross-field title+group does not.
    await win.evaluate(() => setViewMode('todo'));
    await setQuery('task team');
    await expect(win.locator('#todoList .todo-section.items .todo-line')).toHaveCount(1);
    await expect(win.locator('#todoList .todo-line[data-note="todogenuine"]')).toHaveCount(1);
    await expect(win.locator('#todoList .todo-line[data-note="todocross"]')).toHaveCount(0);
    // Reminder predicate per title/content/group: cross-field 'rem'+'body' must not match; genuine content does.
    await setQuery('rem body');
    await expect(win.locator('#todoList .todo-section.remind .todo-line')).toHaveCount(1);
    await expect(win.locator('#todoList .todo-section.remind .todo-line[data-note="reminder2"]')).toHaveCount(1);
    await expect(win.locator('#todoList .todo-section.remind .todo-line[data-note="reminder"]')).toHaveCount(0);

    // Archive scope untouched: archive filter shows only the archived note.
    await win.evaluate(() => setViewMode('board'));
    await setQuery('');
    await win.evaluate(() => { filter.archive = true; renderAll(); });
    expect(await boardIds()).toEqual(['archivednote']);
    await win.evaluate(() => { filter.archive = false; renderAll(); });

    // Collapse scope untouched: collapsed group's note is hidden even when its fields would match.
    await win.evaluate(() => toggleGroupCollapse('g1'));
    await setQuery('gamma');
    expect(await visibleIds()).toEqual(['groupgenuine']);
    await win.evaluate(() => toggleGroupCollapse('g1'));
    // Query is still 'gamma'; only the group-scoped notes match (groupcross by its group name, groupgenuine by its group phrase).
    expect((await visibleIds()).sort()).toEqual(['groupcross', 'groupgenuine'].sort());

    // Clear restores full set and nothing was mutated.
    await setQuery('');
    expect((await boardIds()).sort()).toEqual(['bodyphrase', 'cross', 'genuine', 'groupcross', 'groupgenuine', 'reminder', 'reminder2', 'todocross', 'todogenuine'].sort());
    expect(await snapshot()).toEqual(original);
    expect(await win.evaluate(() => saveNow())).toBe(true);
    const disk = JSON.parse(await fs.readFile(path.join(ctx.userDataDir, 'notes-data.json'), 'utf8'));
    expect(disk.notes.find((n) => n.id === 'cross').content).toBe('beta');
    expect(JSON.stringify(disk.notes)).not.toContain('<mark>');
    expect(pageErrors).toEqual([]);
  } finally { await closeApp(ctx); }
});

// V128-01E2: search index uses visible rendered text (no hidden/cross-unit matches; filename indexed).
test('V128-01E2 search index uses visible rendered text (no hidden/cross-unit matches, filename indexed)', async () => {
  const now = Date.now();
  const mk = (id, z, extra) => ({ ...v128Note(id, 0, 0, z), createdAt: now + z, updatedAt: now + z, ...extra });
  const notes = [
    mk('rawpair', 1, { title: 'Tasks A', type: 'todo', items: [{ id: 'r1', text: 'rawalpha', done: false }, { id: 'r2', text: 'rawbeta', done: false }] }),
    mk('cells', 2, { title: 'Cells', content: '[[table:c1]]', tables: [{ id: 'c1', rows: 1, cols: 2, cells: [['left', 'right']], merges: [], diagonals: [] }] }),
    mk('diag', 3, { title: 'Diag', content: '[[table:d1]]', tables: [{ id: 'd1', rows: 1, cols: 1, cells: [['oldhidden']], merges: [], diagonals: [{ r: 0, c: 0, dir: 'tlbr', t1: 'diagalpha', t2: 'diagbeta' }] }] }),
    mk('covered', 4, { title: 'Covered', content: '[[table:cv]]', tables: [{ id: 'cv', rows: 2, cols: 2, cells: [['visible', 'zzhidden'], ['b', 'c']], merges: [{ r: 0, c: 0, rowspan: 1, colspan: 2 }], diagonals: [] }] }),
    mk('unref', 5, { title: 'Unref', content: 'plain text', tables: [{ id: 'u1', rows: 1, cols: 1, cells: [['orphancell']], merges: [], diagonals: [] }] }),
    mk('formatted', 6, { title: 'Fmt', content: '**target**' }),
    mk('fileonly', 7, { title: 'Files', content: '[[file:f1]]', files: [{ id: 'f1', path: 'C:/private-only/report.md', isDir: false }] }),
    mk('rem', 8, { title: 'Rem', content: '[[table:rt]]', tables: [{ id: 'rt', rows: 1, cols: 1, cells: [['remmatch']], merges: [], diagonals: [] }], reminder: { enabled: true, time: new Date(now + 3600000).toISOString(), fired: false } })
  ];
  const seed = { version: 2, settings: { viewMode: 'board', lastSeenVersion: EXPECTED_VERSION, sortMode: 'custom', noteOrder: notes.map((n) => n.id) }, groups: [], trash: [], notes };
  const ctx = await openApp({ seed });
  const win = ctx.win;
  const pageErrors = [];
  win.on('pageerror', (e) => pageErrors.push(String((e && e.message) || e)));
  try {
    const projection = () => win.evaluate(() => state.notes.map((n) => ({ id: n.id, title: n.title, content: n.content, items: n.items, tables: n.tables, files: n.files, x: n.x, y: n.y, positionAll: n.positionAll, z: n.z, w: n.w, h: n.h })));
    const initial = await projection();
    const visibleIds = () => win.evaluate(() => visibleNotes().map((n) => n.id));
    const setQuery = (q) => win.evaluate((v) => { filter.query = v; const si = document.getElementById('searchInput'); if (si) si.value = v; renderAll(); }, q);
    // Adjacent raw task units must not form a cross-unit phrase.
    await setQuery('rawalpha rawbeta');
    expect(await visibleIds()).toEqual([]);
    // Separate table cells are independent units.
    await setQuery('left right');
    expect(await visibleIds()).toEqual([]);
    // Diagonal replaces the hidden backing cell; the visible halves remain searchable.
    await setQuery('oldhidden');
    expect(await visibleIds()).toEqual([]);
    await setQuery('diagalpha');
    expect(await visibleIds()).toEqual(['diag']);
    await setQuery('diagbeta');
    expect(await visibleIds()).toEqual(['diag']);
    // Covered merged cell is not rendered.
    await setQuery('zzhidden');
    expect(await visibleIds()).toEqual([]);
    // Unreferenced table is not indexed.
    await setQuery('orphancell');
    expect(await visibleIds()).toEqual([]);
    // Formatted visible text matches; markup symbols do not.
    await setQuery('target');
    expect(await visibleIds()).toEqual(['formatted']);
    await setQuery('**');
    expect(await visibleIds()).toEqual([]);
    // Filename (name only) is indexed; protocol id and full path are not.
    await setQuery('report');
    expect(await visibleIds()).toEqual(['fileonly']);
    await setQuery('f1');
    expect(await visibleIds()).toEqual([]);
    await setQuery('private-only');
    expect(await visibleIds()).toEqual([]);
    // Non-TODO reminder whose rendered table matches is visible and shows a reminder row.
    await setQuery('remmatch');
    expect(await visibleIds()).toEqual(['rem']);
    // All earlier queries were pure search: no mutation of any note metadata yet.
    expect(await projection()).toEqual(initial);
    await win.evaluate(() => setViewMode('todo'));
    await setQuery('remmatch');
    await expect(win.locator('#todoList .todo-section.remind .todo-line[data-note="rem"]')).toHaveCount(1);
    // Memo view: honest source/snippet for the filename, and locate never launches the file.
    await win.evaluate(() => setViewMode('memo'));
    await setQuery('report');
    const frow = win.locator('#memoList .memo-row[data-id="fileonly"]');
    await expect(frow.locator('.memo-search-source')).toHaveText('附件');
    await expect(frow.locator('.memo-search-snippet')).toContainText('report.md');
    await expect(frow.locator('.memo-search-snippet')).not.toContainText('private-only');
    await win.evaluate(() => { window.__opened = 0; document.addEventListener('click', (e) => { if (e.target && e.target.closest && e.target.closest('.file-link, a.note-link')) window.__opened++; }, true); });
    await frow.locator('.memo-search-locate').click();
    await expect(frow.locator('.file-link')).toBeFocused();
    expect(await win.evaluate(() => window.__opened)).toBe(0);
    // Clear restores all; content/order/layout untouched.
    await win.evaluate(() => setViewMode('board'));
    // Drive the real input binding so the clear button is visible (setQuery above used evaluate only).
    await win.locator('#searchInput').fill('report');
    await win.locator('#searchClear').click();
    expect((await visibleIds()).sort()).toEqual(['cells', 'covered', 'diag', 'fileonly', 'formatted', 'rawpair', 'rem', 'unref'].sort());
    // Existing save()/saveNow() runs cleanupRefs, which drops media metadata not referenced by content.
    // Only `unref` has an unreferenced table, so only its tables change; every other field is unchanged.
    const expectedAfterSave = initial.map((n) => (n.id === 'unref' ? { ...n, tables: [] } : n));
    expect(initial.find((n) => n.id === 'unref').tables.length).toBe(1);
    expect(expectedAfterSave.find((n) => n.id === 'unref').tables).toEqual([]);
    expect(await projection()).toEqual(expectedAfterSave);
    expect(await win.evaluate(() => saveNow())).toBe(true);
    const disk = JSON.parse(await fs.readFile(path.join(ctx.userDataDir, 'notes-data.json'), 'utf8'));
    expect(disk.notes.map((n) => ({ id: n.id, title: n.title, content: n.content, items: n.items, tables: n.tables, files: n.files, x: n.x, y: n.y, positionAll: n.positionAll, z: n.z, w: n.w, h: n.h }))).toEqual(expectedAfterSave);
    expect(pageErrors).toEqual([]);
  } finally { await closeApp(ctx); }
});

// V128-01E2: matcher caches by rendered HTML and invalidates on real changes.
test('V128-01E2 rendered-text matcher caches by rendered HTML and invalidates on change', async () => {
  const ctx = await openApp({ seed: v128DocSeed([{ ...v128Note('seed', 0, 0, 1), title: 'seed', content: 'seed' }]) });
  const win = ctx.win;
  const imgRequests = [];
  win.on('request', (req) => { if (req.url().includes('v128-index-inert')) imgRequests.push(req.url()); });
  try {
    await win.evaluate(() => {
      window.__tpl = 0;
      const orig = document.createElement.bind(document);
      document.createElement = (tag, ...a) => { if (String(tag).toLowerCase() === 'template') window.__tpl++; return orig(tag, ...a); };
      window.__mk = (extra) => ({ id: 'syn', type: 'note', title: 'syn', content: '', items: [], images: [], files: [], tables: [], color: '#fff', textColor: null, groupId: null, pinned: false, desktopPin: false, archived: false, preview: false, reminder: null, x: 0, y: 0, positionAll: { x: 0, y: 0 }, w: 240, h: 200, z: 1, ...extra });
    });
    // Empty query => true with ZERO parsing.
    expect(await win.evaluate(() => { window.__tpl = 0; window.__n = window.__mk({ content: 'target' }); return noteSearchContentMatches(window.__n, '   '); })).toBe(true);
    expect(await win.evaluate(() => window.__tpl)).toBe(0);
    // Literal text bypasses the HTML parser, including on the first query.
    expect(await win.evaluate(() => { window.__tpl = 0; return noteSearchContentMatches(window.__n, 'target'); })).toBe(true);
    expect(await win.evaluate(() => window.__tpl)).toBe(0);
    // Escaped text still needs decoding, and is cached after a single parse.
    expect(await win.evaluate(() => {
      window.__n.content = 'target <lake> & sky';
      return noteSearchContentMatches(window.__n, '<lake> & sky');
    })).toBe(true);
    expect(await win.evaluate(() => window.__tpl)).toBe(1);
    // Repeated same rendered HTML => zero additional parses.
    expect(await win.evaluate(() => { window.__tpl = 0; return noteSearchContentMatches(window.__n, 'target'); })).toBe(true);
    expect(await win.evaluate(() => window.__tpl)).toBe(0);
    // Content mutation invalidates and re-parses.
    expect(await win.evaluate(() => { window.__n.content = '**changed**'; window.__tpl = 0; return noteSearchContentMatches(window.__n, 'target'); })).toBe(false);
    expect(await win.evaluate(() => window.__tpl)).toBe(1);
    // Table cell mutation.
    expect(await win.evaluate(() => { window.__n.content = '[[table:t]]'; window.__n.tables = [{ id: 't', rows: 1, cols: 1, cells: [['cellhit']], merges: [], diagonals: [] }]; window.__tpl = 0; return noteSearchContentMatches(window.__n, 'cellhit'); })).toBe(true);
    expect(await win.evaluate(() => window.__tpl)).toBe(1);
    // Merge/diagonal mutation: hidden cell drops, diagonal label appears.
    expect(await win.evaluate(() => { window.__n.tables = [{ id: 't', rows: 1, cols: 1, cells: [['hidden']], merges: [], diagonals: [{ r: 0, c: 0, dir: 'tlbr', t1: 'diaghit', t2: '' }] }]; window.__tpl = 0; return noteSearchContentMatches(window.__n, 'diaghit'); })).toBe(true);
    expect(await win.evaluate(() => noteSearchContentMatches(window.__n, 'hidden'))).toBe(false);
    // Real merge change: two visible cells -> merge covering the unique second-cell token.
    expect(await win.evaluate(() => {
      window.__n.content = '[[table:m]]';
      window.__n.tables = [{ id: 'm', rows: 1, cols: 2, cells: [['first', 'secondtoken']], merges: [], diagonals: [] }];
      const before = noteSearchContentMatches(window.__n, 'secondtoken');
      window.__n.tables = [{ id: 'm', rows: 1, cols: 2, cells: [['first', 'secondtoken']], merges: [{ r: 0, c: 0, rowspan: 1, colspan: 2 }], diagonals: [] }];
      const after = noteSearchContentMatches(window.__n, 'secondtoken');
      return { before, after };
    })).toEqual({ before: true, after: false });
    // Filename mutation; path is not indexed.
    expect(await win.evaluate(() => { window.__n.content = '[[file:f]]'; window.__n.tables = []; window.__n.files = [{ id: 'f', path: 'C:/x/namehit.md', isDir: false }]; window.__tpl = 0; return noteSearchContentMatches(window.__n, 'namehit'); })).toBe(true);
    expect(await win.evaluate(() => noteSearchContentMatches(window.__n, 'x/namehit'))).toBe(false);
    // Markdown setting change invalidates rendered HTML.
    expect(await win.evaluate(() => {
      window.__n.content = '**mdhit**'; window.__n.files = [];
      const before = noteSearchContentMatches(window.__n, 'mdhit');
      const beforeLiteral = noteSearchContentMatches(window.__n, '**');
      state.settings.markdown = false; renderAll();
      const after = noteSearchContentMatches(window.__n, 'mdhit');
      const afterLiteral = noteSearchContentMatches(window.__n, '**');
      state.settings.markdown = true; renderAll();
      return { before, beforeLiteral, after, afterLiteral };
    })).toEqual({ before: true, beforeLiteral: false, after: true, afterLiteral: true });
    // A new note object with the same id must not reuse stale results.
    expect(await win.evaluate(() => { const n2 = window.__mk({ id: 'syn', content: 'fresh' }); return { fresh: noteSearchContentMatches(n2, 'fresh'), stale: noteSearchContentMatches(n2, 'mdhit') }; })).toEqual({ fresh: true, stale: false });
    // Indexed detached markup stays inert: nothing inserted into the live document and no request for the synthetic image URL.
    expect(await win.evaluate(() => { const before = document.querySelectorAll('.note-content').length; const n = window.__mk({ content: '[[img:i1]] target', images: [{ id: 'i1', src: 'note-img://local/v128-index-inert.png', w: 200 }] }); noteSearchContentMatches(n, 'target'); return document.querySelectorAll('.note-content').length === before; })).toBe(true);
    await win.evaluate(() => new Promise((r) => requestAnimationFrame(() => r())));
    expect(imgRequests.filter((u) => u.includes('v128-index-inert'))).toEqual([]);
    // 100/500 plain-note dev-mode timing (local observation, no threshold) + cache parse counts.
    for (const size of [100, 500]) {
      const res = await win.evaluate((n) => {
        const notes = [];
        for (let i = 0; i < n; i++) notes.push({ id: 'p' + i, type: 'note', content: 'plain text ' + i + ' target', items: [], images: [], files: [], tables: [] });
        window.__tpl = 0;
        const t0 = performance.now();
        notes.forEach((nt) => noteSearchContentMatches(nt, 'target'));
        const cold = performance.now() - t0;
        const coldParses = window.__tpl;
        window.__tpl = 0;
        const t1 = performance.now();
        notes.forEach((nt) => noteSearchContentMatches(nt, 'target'));
        const warm = performance.now() - t1;
        const warmParses = window.__tpl;
        return { cold, warm, coldParses, warmParses, matched: notes.filter((nt) => noteSearchContentMatches(nt, 'target')).length, size: n };
      }, size);
      expect(res.matched).toBe(size);
      expect(res.coldParses).toBe(0);
      expect(res.warmParses).toBe(0);
      console.log('V128-01E2 perf size=' + size + ' cold=' + res.cold.toFixed(2) + 'ms warm=' + res.warm.toFixed(2) + 'ms');
    }
  } finally { await closeApp(ctx); }
});
