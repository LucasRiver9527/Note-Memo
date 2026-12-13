const { test, expect } = require('@playwright/test');
const { path, fs, openApp, closeApp, v128Note, v128DocSeed } = require('./app-fixture.js');

test('文档列表摘要只显示可读文字，保留原文、待办字面量和 Markdown 开关', async ({}, testInfo) => {
  const raw = '驱蚊器so**asd**545==三十三asdadasd阿斯顿==';
  const rich = '[[align:center]][[c:#256455]]==**周末**==[[/c]][[/align]]\n[[img:i]][[file:f]][[table:t]]';
  const seed = v128DocSeed([
    { ...v128Note('mixed', 0, 0, 1), title: '123asd对', content: raw, color: '#c6f4de' },
    { ...v128Note('rich', 0, 0, 2), title: '出行计划', content: rich, tables: [{ id: 't', cells: [['**湖边**', '==步道==']] }] },
    { ...v128Note('todo', 0, 0, 3), title: '待办', type: 'todo', items: [{ id: 'a', text: '比较 a == b 和 **字面量**' }] },
    { ...v128Note('long', 0, 0, 4), content: '**' + '甲'.repeat(79) + '🌿尾字**' },
    { ...v128Note('text', 0, 0, 5), content: '<b>文本</b> a == b **未闭合' }
  ]);
  seed.trash = [{ note: { ...v128Note('deleted', 0, 0, 1), title: '', content: raw }, deletedAt: Date.now() }];
  const ctx = await openApp({ seed });
  const { win } = ctx;
  const sub = id => win.locator('.doc-pick-item[data-id="' + id + '"] .dp-sub');
  try {
    await expect(sub('mixed')).toHaveText('驱蚊器soasd545三十三asdadasd阿斯顿');
    await expect(sub('rich')).toHaveText('周末 湖边 步道');
    await expect(sub('todo')).toHaveText('比较 a == b 和 **字面量**');
    await expect(sub('long')).toHaveText('甲'.repeat(79) + '🌿…');
    await expect(sub('text')).toHaveText('<b>文本</b> a == b **未闭合');
    await expect(sub('text').locator('b')).toHaveCount(0);
    await win.screenshot({ path: testInfo.outputPath('summary.png') });
    await sub('mixed').click();
    await expect(win.locator('#docContent b')).toHaveText('asd');
    await expect(win.locator('#docContent [style*="background-color"]')).toHaveText('三十三asdadasd阿斯顿');
    await win.locator('#btnDocBack').click();
    await expect(sub('mixed')).toHaveText('驱蚊器soasd545三十三asdadasd阿斯顿');
    await ctx.electronApp.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(780, 620));
    await win.evaluate(() => { state.settings.appearanceMode = 'dark'; applyTheme(); renderAll(); });
    await expect(sub('mixed')).toBeVisible();
    await win.screenshot({ path: testInfo.outputPath('summary-dark.png') });
    if (await win.locator('#btnWorkspaceNav').isVisible()) await win.locator('#btnWorkspaceNav').click();
    await win.locator('#btnWorkspaceTrash').click();
    await expect(win.locator('#trashList .trash-title')).toHaveText('驱蚊器soasd545三十三asdadasd阿斯顿');
    await win.keyboard.press('Escape');
    await win.evaluate(() => { state.settings.markdown = false; renderAll(); });
    await expect(sub('mixed')).toHaveText(raw);
    expect(await win.evaluate(() => state.notes[0].content)).toBe(raw);
  } finally { await closeApp(ctx); }
});

// V128-01E3: document picker automatic foreground adapts to glass/dark; explicit colors keep priority.
test('V128-01E3 document picker automatic foreground adapts to glass/dark and preserves explicit colors', async ({}, testInfo) => {
  const seed = v128DocSeed([
    { ...v128Note('yellow', 0, 0, 1), title: 'target yellow', content: 'body yellow', color: '#f7d65a' },
    { ...v128Note('custom', 0, 0, 2), title: 'target custom', content: 'body custom', color: '#123456' },
    { ...v128Note('explicit', 0, 0, 3), title: 'target explicit', content: 'body explicit', color: '#f7d65a', textColor: '#ff00ff' }
  ]);
  const ctx = await openApp({ seed });
  const win = ctx.win;
  const pageErrors = [];
  win.on('pageerror', (e) => pageErrors.push(String((e && e.message) || e)));
  const pick = id => win.locator('#docList .doc-pick-item[data-id="' + id + '"]');
  const colorOf = id => win.evaluate((i) => getComputedStyle(document.querySelector('.doc-pick-item[data-id="' + i + '"]')).color, id);
  const bgOf = id => win.evaluate((i) => getComputedStyle(document.querySelector('.doc-pick-item[data-id="' + i + '"]')).backgroundColor, id);
  try {
    const projection = () => win.evaluate(() => ({
      notes: state.notes.map((n) => ({ id: n.id, title: n.title, content: n.content, items: n.items, tables: n.tables, files: n.files, x: n.x, y: n.y, positionAll: n.positionAll, z: n.z, w: n.w, h: n.h })),
      noteOrder: state.settings.noteOrder.slice()
    }));
    const snap = await projection();

    // Non-glass opaque: original autoTextColor behavior preserved.
    await expect(pick('yellow')).toBeVisible();
    expect(await colorOf('yellow')).toBe('rgb(45, 47, 56)');
    expect(await bgOf('yellow')).toBe('rgb(247, 214, 90)');

    // Glass + dark: automatic foreground becomes readable (white); material retained.
    await win.evaluate(() => { state.settings.glass = true; state.settings.appearanceMode = 'dark'; applyTheme(); renderAll(); });
    expect(await colorOf('yellow')).toBe('rgb(255, 255, 255)');
    const mat = await win.evaluate(() => { const cs = getComputedStyle(document.querySelector('.doc-pick-item[data-id="yellow"]')); return { bf: cs.backdropFilter || cs.webkitBackdropFilter, opacity: cs.opacity, bg: cs.backgroundColor }; });
    expect(mat.bf).toContain('blur');
    expect(mat.opacity).toBe('1');
    expect(mat.bg).not.toBe('rgb(247, 214, 90)');

    // Glass + light: still dark text.
    await win.evaluate(() => { state.settings.appearanceMode = 'light'; applyTheme(); renderAll(); });
    expect(await colorOf('yellow')).toBe('rgb(45, 47, 56)');

    // Custom dark canvasColor under glass: yellow -> white.
    await win.evaluate(() => { state.settings.canvasColor = '#101820'; state.settings.appearanceMode = 'auto'; applyTheme(); renderAll(); });
    expect(await colorOf('yellow')).toBe('rgb(255, 255, 255)');

    // Dark custom note color over a light canvas: assert the higher-contrast (preferred) foreground, not either.
    await win.evaluate(() => { state.settings.canvasColor = '#f4f5fa'; applyTheme(); renderAll(); });
    const customCmp = await win.evaluate(() => {
      const fg = getComputedStyle(document.querySelector('.doc-pick-item[data-id="custom"]')).color;
      const base = [244, 245, 250], note = [18, 52, 86], tint = 0.46;
      const bg = base.map((b, i) => tint * note[i] + (1 - tint) * b);
      const hex = (a) => '#' + a.map((v) => Math.round(v).toString(16).padStart(2, '0')).join('');
      return { fg, whiteC: contrastRatio('#ffffff', hex(bg)), darkC: contrastRatio('#2d2f38', hex(bg)) };
    });
    expect(customCmp.darkC).toBeGreaterThan(customCmp.whiteC);
    expect(customCmp.fg).toBe('rgb(45, 47, 56)');

    // Explicit colors keep exact priority: per-note textColor wins; then global noteTextColor.
    expect(await colorOf('explicit')).toBe('rgb(255, 0, 255)');
    await win.evaluate(() => { state.settings.noteTextColor = '#00ff00'; applyTheme(); renderAll(); });
    expect(await colorOf('yellow')).toBe('rgb(0, 255, 0)');
    expect(await colorOf('explicit')).toBe('rgb(255, 0, 255)');
    await win.evaluate(() => { state.settings.noteTextColor = null; applyTheme(); renderAll(); });

    // Opacity retention.
    await win.evaluate(() => { state.settings.noteOpacity = 80; applyTheme(); renderAll(); });
    expect(await win.evaluate(() => getComputedStyle(document.querySelector('.doc-pick-item[data-id="yellow"]')).opacity)).toBe('0.8');
    await win.evaluate(() => { state.settings.noteOpacity = 100; applyTheme(); renderAll(); });

    // Query + keyboard focus.
    await win.locator('#searchInput').fill('target');
    await expect(win.locator('#docList .doc-search')).toHaveCount(3);
    await win.evaluate(() => { state.settings.canvasColor = null; state.settings.appearanceMode = 'dark'; state.settings.glass = true; applyTheme(); renderAll(); });
    await win.evaluate(() => { window.__node = document.querySelector('.doc-pick-item[data-id="yellow"]'); });
    await pick('yellow').locator('.doc-search-locate').focus();
    await expect(pick('yellow').locator('.doc-search-locate')).toBeFocused();

    // Live refresh: applyTheme ONLY (no renderAll) updates foreground, keeps the same node and focus.
    await win.evaluate(() => { state.settings.canvasColor = '#101820'; applyTheme(); });
    expect(await colorOf('yellow')).toBe('rgb(255, 255, 255)');
    expect(await win.evaluate(() => window.__node === document.querySelector('.doc-pick-item[data-id="yellow"]'))).toBe(true);
    await expect(pick('yellow').locator('.doc-search-locate')).toBeFocused();
    await win.evaluate(() => { state.settings.canvasColor = '#f4f5fa'; applyTheme(); });
    expect(await colorOf('yellow')).toBe('rgb(45, 47, 56)');
    expect(await win.evaluate(() => window.__node === document.querySelector('.doc-pick-item[data-id="yellow"]'))).toBe(true);
    await expect(pick('yellow').locator('.doc-search-locate')).toBeFocused();
    // Locate button inherits the computed picker foreground.
    expect(await win.evaluate(() => getComputedStyle(document.querySelector('.doc-pick-item[data-id="yellow"] .doc-search-locate')).color)).toBe(await colorOf('yellow'));

    // Actual opacity 0 context is handled safely (no visibility assertion at 0; then restore).
    await win.evaluate(() => { state.settings.canvasColor = null; state.settings.appearanceMode = 'dark'; state.settings.noteOpacity = 0; applyTheme(); });
    expect(await colorOf('yellow')).toBe('rgb(255, 255, 255)');
    await win.evaluate(() => { state.settings.noteOpacity = 100; applyTheme(); });

    // Visual evidence: light/dark x wide/narrow, summaries visible before each shot, no horizontal overflow.
    await win.evaluate(() => { state.settings.canvasColor = null; state.settings.appearanceMode = 'light'; applyTheme(); renderAll(); });
    await win.setViewportSize({ width: 1080, height: 780 });
    await expect(win.locator('#docList .doc-search').first()).toBeVisible();
    await win.screenshot({ path: testInfo.outputPath('picker-light-wide.png') });
    await win.evaluate(() => { state.settings.appearanceMode = 'dark'; applyTheme(); renderAll(); });
    await expect(win.locator('#docList .doc-search').first()).toBeVisible();
    await win.screenshot({ path: testInfo.outputPath('picker-dark-wide.png') });
    await win.setViewportSize({ width: 640, height: 780 });
    await win.evaluate(() => {
      state.settings.backgroundImage = 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="640" height="780"><defs><linearGradient id="g"><stop stop-color="#1a3245"/><stop offset="1" stop-color="#506144"/></linearGradient></defs><rect width="640" height="780" fill="url(#g)"/></svg>');
      applyTheme(); renderAll();
    });
    await expect(win.locator('#docList .doc-search').first()).toBeVisible();
    expect(await win.locator('#docList').evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
    await win.screenshot({ path: testInfo.outputPath('picker-dark-narrow.png') });
    await win.evaluate(() => { state.settings.appearanceMode = 'light'; applyTheme(); renderAll(); });
    // E3B: await the async representative-color result via the header (fallback light canvas => dark header; loaded dark gradient => white header).
    await expect.poll(() => win.evaluate(() => document.querySelector('#docList .doc-picker-head h3').style.color)).toBe('rgb(255, 255, 255)');
    // The gradient's representative surface leaves best white/#2d2f38 below 4.5, so the intermediate #17191f is chosen for yellow.
    expect(await colorOf('yellow')).toBe('rgb(23, 25, 31)');
    await expect(win.locator('#docList .doc-search').first()).toBeVisible();
    await win.screenshot({ path: testInfo.outputPath('picker-light-narrow.png') });
    // Light theme + custom wallpaper: the sampled representative color keeps the dark custom card readable (white).
    expect(await colorOf('custom')).toBe('rgb(255, 255, 255)');

    // Content/layout/order unchanged by appearance-only changes.
    expect(await projection()).toEqual(snap);
    expect(pageErrors).toEqual([]);
  } finally { await closeApp(ctx); }
});

// V128-01E3B: document picker adapts to wallpaper representative color (header/cards/shadow, note-bg protocol).
test('V128-01E3B document picker adapts to wallpaper representative color and note-bg protocol', async ({}, testInfo) => {
  const seed = v128DocSeed([
    { ...v128Note('yellow', 0, 0, 1), title: 'target yellow', content: 'body yellow', color: '#f7d65a' },
    { ...v128Note('blue', 0, 0, 2), title: 'target blue', content: 'body blue', color: '#123456' },
    { ...v128Note('explicit', 0, 0, 3), title: 'target explicit', content: 'body explicit', color: '#f7d65a', textColor: '#ff00ff' }
  ]);
  const ctx = await openApp({ seed });
  const win = ctx.win;
  const pageErrors = [];
  win.on('pageerror', (e) => pageErrors.push(String((e && e.message) || e)));
  const pick = id => win.locator('#docList .doc-pick-item[data-id="' + id + '"]');
  const colorOf = id => win.evaluate((i) => getComputedStyle(document.querySelector('.doc-pick-item[data-id="' + i + '"]')).color, id);
  const headerColor = () => win.evaluate(() => getComputedStyle(document.querySelector('#docList .doc-picker-head h3')).color);
  const shadowOf = id => win.evaluate((i) => getComputedStyle(document.querySelector('.doc-pick-item[data-id="' + i + '"]')).textShadow, id);
  const setWall = (mode, fill) => win.evaluate(({ mode, fill }) => {
    state.settings.appearanceMode = mode;
    state.settings.glass = true;
    state.settings.noteOpacity = 100;
    state.settings.backgroundReadability = true;
    state.settings.backgroundImage = 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="640" height="780"><rect width="640" height="780" fill="' + fill + '"/></svg>');
    applyTheme(); renderAll();
  }, { mode, fill });
  try {
    const projection = () => win.evaluate(() => ({ notes: state.notes.map((n) => ({ id: n.id, title: n.title, content: n.content, items: n.items, tables: n.tables, files: n.files, x: n.x, y: n.y, positionAll: n.positionAll, z: n.z, w: n.w, h: n.h })), noteOrder: state.settings.noteOrder.slice() }));
    const snap = await projection();
    await win.locator('#searchInput').fill('target');

    // light/dark theme x light/dark synthetic data-SVG wallpaper at 1080/640 => 8 screenshots.
    for (const mode of ['light', 'dark']) {
      for (const fill of ['#0b1220', '#e8d9b5']) {
        const dark = fill === '#0b1220';
        await setWall(mode, fill);
        await expect.poll(() => colorOf('yellow')).toBe(dark ? 'rgb(255, 255, 255)' : 'rgb(45, 47, 56)');
        await expect.poll(() => colorOf('blue')).toBe(dark ? 'rgb(255, 255, 255)' : 'rgb(23, 25, 31)');
        await expect.poll(headerColor).toBe(dark ? 'rgb(255, 255, 255)' : 'rgb(45, 47, 56)');
        // Explicit colors preserved and never receive an auto shadow.
        expect(await colorOf('explicit')).toBe('rgb(255, 0, 255)');
        expect(await shadowOf('explicit')).toBe('none');
        // Automatic cards get restrained text-edge protection; the locate button inherits the same var.
        const cardShadow = await shadowOf('yellow');
        expect(cardShadow).not.toBe('none');
        expect(await win.evaluate(() => getComputedStyle(document.querySelector('.doc-pick-item[data-id="yellow"] .doc-search-locate')).textShadow)).toBe(cardShadow);
        expect(await win.evaluate(() => getComputedStyle(document.querySelector('.doc-pick-item[data-id="explicit"] .doc-search-locate')).textShadow)).toBe('none');
        // Material retained: 46% glass tint + blur + opacity.
        const mat = await win.evaluate(() => { const cs = getComputedStyle(document.querySelector('.doc-pick-item[data-id="yellow"]')); return { bf: cs.backdropFilter || cs.webkitBackdropFilter, bg: cs.backgroundColor, op: cs.opacity }; });
        expect(mat.bf).toContain('blur');
        expect(mat.bg).not.toBe('rgb(247, 214, 90)');
        expect(mat.op).toBe('1');
        const tag = mode + '-' + (dark ? 'dark' : 'light');
        await win.setViewportSize({ width: 1080, height: 780 });
        await expect(win.locator('#docList .doc-search').first()).toBeVisible();
        await win.screenshot({ path: testInfo.outputPath('e3b-' + tag + '-wide.png') });
        await win.setViewportSize({ width: 640, height: 780 });
        expect(await win.locator('#docList').evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
        await win.screenshot({ path: testInfo.outputPath('e3b-' + tag + '-narrow.png') });
      }
    }

    // Global explicit text color under a LOADED wallpaper: priority + no auto shadow; header cleared (native inheritance).
    await win.evaluate(() => { state.settings.backgroundImage = 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="640" height="780"><rect width="640" height="780" fill="#0b1220"/></svg>'); state.settings.appearanceMode = 'light'; state.settings.backgroundReadability = true; applyBackground(); });
    await expect.poll(() => colorOf('yellow')).toBe('rgb(255, 255, 255)');
    await win.evaluate(() => { state.settings.noteTextColor = '#00ff00'; applyTheme(); });
    expect(await colorOf('yellow')).toBe('rgb(0, 255, 0)');
    expect(await colorOf('blue')).toBe('rgb(0, 255, 0)');
    expect(await colorOf('explicit')).toBe('rgb(255, 0, 255)');
    expect(await shadowOf('yellow')).toBe('none');
    expect(await shadowOf('blue')).toBe('none');
    expect(await win.evaluate(() => { const h = document.querySelector('#docList .doc-picker-head h3'); return { c: h.style.color, s: h.style.textShadow }; })).toEqual({ c: '', s: '' });
    // Reset global: the image stays cached and the automatic colors return.
    await win.evaluate(() => { state.settings.noteTextColor = null; applyTheme(); });
    await expect.poll(() => colorOf('yellow')).toBe('rgb(255, 255, 255)');
    expect(await shadowOf('yellow')).not.toBe('none');

    // Solid / no wallpaper: E3A behavior unchanged; header overrides cleared.
    await win.evaluate(() => { state.settings.backgroundImage = null; state.settings.appearanceMode = 'light'; state.settings.glass = true; state.settings.noteOpacity = 100; applyTheme(); renderAll(); });
    expect(await colorOf('yellow')).toBe('rgb(45, 47, 56)');
    expect(await win.evaluate(() => document.querySelector('#docList .doc-picker-head h3').style.color)).toBe('');
    expect(await shadowOf('yellow')).toBe('none');

    // bgOpacity 0 recomputes to canvas WITHOUT reload; same URL => no new Image.
    await setWall('light', '#0b1220');
    await expect.poll(() => colorOf('yellow')).toBe('rgb(255, 255, 255)');
    await win.evaluate(() => { window.__imgCount = 0; window.__origImage = window.Image; const OI = window.Image; window.Image = function (...a) { window.__imgCount++; return new OI(...a); }; });
    await win.evaluate(() => { state.settings.bgOpacity = 0; applyBackground(); });
    await expect.poll(() => colorOf('yellow')).toBe('rgb(45, 47, 56)');
    expect(await win.evaluate(() => window.__imgCount)).toBe(0);
    await win.evaluate(() => { state.settings.bgOpacity = 100; applyBackground(); });
    await expect.poll(() => colorOf('yellow')).toBe('rgb(255, 255, 255)');
    // Same URL theme/query changes must not instantiate a new Image.
    await win.evaluate(() => { window.__imgCount = 0; state.settings.appearanceMode = 'dark'; applyTheme(); });
    await win.locator('#searchInput').fill('target');
    await win.evaluate(() => applyTheme());
    expect(await win.evaluate(() => window.__imgCount)).toBe(0);
    await win.evaluate(() => { window.Image = window.__origImage; });

    // Readability off: conservative E3A fallback; header/shadow cleared.
    await win.evaluate(() => { state.settings.backgroundReadability = false; state.settings.appearanceMode = 'light'; applyBackground(); });
    await expect.poll(() => colorOf('blue')).toBe('rgb(255, 255, 255)');
    expect(await shadowOf('blue')).toBe('none');
    expect(await win.evaluate(() => document.querySelector('#docList .doc-picker-head h3').style.color)).toBe('');
    await win.evaluate(() => { state.settings.backgroundReadability = true; applyBackground(); });

    // Rapid image change within one evaluate: the final URL wins.
    await win.evaluate(() => {
      state.settings.appearanceMode = 'light';
      const dark = 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="640" height="780"><rect width="640" height="780" fill="#0b1220"/></svg>');
      const light = 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="640" height="780"><rect width="640" height="780" fill="#e8d9b5"/></svg>');
      state.settings.backgroundImage = dark; applyBackground();
      state.settings.backgroundImage = light; applyBackground();
    });
    await expect.poll(() => colorOf('yellow')).toBe('rgb(45, 47, 56)');
    await expect.poll(() => win.evaluate(() => getComputedStyle(document.querySelector('#docList .doc-picker-head h3')).color)).toBe('rgb(45, 47, 56)');

    // Invalid data => the sampler's Image actually errors (prove the failure path), then cached (no retry).
    await win.evaluate(() => {
      window.__imgCount = 0; window.__imgErrors = 0;
      window.__origImage2 = window.Image;
      const OI = window.Image;
      window.Image = function (...a) {
        window.__imgCount++;
        const im = new OI(...a);
        im.addEventListener('error', () => { window.__imgErrors++; });
        return im;
      };
    });
    await win.evaluate(() => { state.settings.appearanceMode = 'light'; state.settings.backgroundImage = 'data:image/png;base64,%%%%invalid'; applyBackground(); });
    await expect.poll(() => win.evaluate(() => window.__imgErrors)).toBe(1);
    expect(await colorOf('blue')).toBe('rgb(255, 255, 255)');
    const failedImgs = await win.evaluate(() => window.__imgCount);
    // Same (failed) URL: no retry on theme/render/query.
    await win.evaluate(() => { state.settings.appearanceMode = 'dark'; applyTheme(); });
    await win.locator('#searchInput').fill('target');
    await win.evaluate(() => applyTheme());
    expect(await win.evaluate(() => window.__imgCount)).toBe(failedImgs);
    await win.evaluate(() => { window.Image = window.__origImage2; });
    // Canvas read error (SecurityError) => safe fallback, no pageerror.
    await win.evaluate(() => {
      window.__readAttempts = 0;
      window.__origGetImageData = CanvasRenderingContext2D.prototype.getImageData;
      CanvasRenderingContext2D.prototype.getImageData = function (...a) {
        if (this.canvas && this.canvas.width === 16 && this.canvas.height === 16) {
          window.__readAttempts++;
          throw new DOMException('blocked', 'SecurityError');
        }
        return window.__origGetImageData.apply(this, a);
      };
    });
    await win.evaluate(() => { state.settings.appearanceMode = 'light'; state.settings.backgroundImage = 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="640" height="780"><rect width="640" height="780" fill="#0b1220"/></svg>'); applyBackground(); });
    await expect.poll(() => win.evaluate(() => window.__readAttempts)).toBe(1);
    await expect.poll(() => colorOf('blue')).toBe('rgb(255, 255, 255)');
    await win.evaluate(() => { CanvasRenderingContext2D.prototype.getImageData = window.__origGetImageData; });

    // Real note-bg protocol background: async update keeps the same node and focus.
    const pngB64 = await win.evaluate(() => { const cv = document.createElement('canvas'); cv.width = 8; cv.height = 8; const c = cv.getContext('2d'); c.fillStyle = '#0b1220'; c.fillRect(0, 0, 8, 8); return cv.toDataURL('image/png').split(',')[1]; });
    const bgDir = path.join(ctx.userDataDir, 'backgrounds');
    await fs.mkdir(bgDir, { recursive: true });
    const bgName = 'e3b-probe.png';
    await fs.writeFile(path.join(bgDir, bgName), Buffer.from(pngB64, 'base64'));
    await win.evaluate((n) => { state.settings.appearanceMode = 'light'; state.settings.backgroundImage = 'note-bg://local/' + n; applyBackground(); }, bgName);
    await win.evaluate(() => { window.__node = document.querySelector('.doc-pick-item[data-id="yellow"]'); });
    await pick('yellow').locator('.doc-search-locate').focus();
    await expect.poll(() => colorOf('yellow')).toBe('rgb(255, 255, 255)');
    expect(await win.evaluate(() => window.__node === document.querySelector('.doc-pick-item[data-id="yellow"]'))).toBe(true);
    await expect(pick('yellow').locator('.doc-search-locate')).toBeFocused();
    // Clear image via ONLY applyBackground => styles removed.
    await win.evaluate(() => { state.settings.backgroundImage = null; applyBackground(); });
    await expect.poll(() => colorOf('yellow')).toBe('rgb(45, 47, 56)');
    expect(await shadowOf('yellow')).toBe('none');
    expect(await win.evaluate(() => document.querySelector('#docList .doc-picker-head h3').style.color)).toBe('');

    expect(await projection()).toEqual(snap);
    expect(pageErrors).toEqual([]);
  } finally { await closeApp(ctx); }
});

// V128-01E3B2: intermediate automatic foreground + readable metadata/mark for wallpaper-ready pickers.
test('V128-01E3B2 document picker intermediate wallpaper keeps automatic summaries readable', async ({}, testInfo) => {
  const seed = v128DocSeed([
    { ...v128Note('yellow', 0, 0, 1), title: 'target yellow', content: 'body yellow', color: '#f7d65a' },
    { ...v128Note('blue', 0, 0, 2), title: 'target blue', content: 'body blue', color: '#123456' },
    { ...v128Note('explicit', 0, 0, 3), title: 'target explicit', content: 'body explicit', color: '#f7d65a', textColor: '#ff00ff' }
  ]);
  const ctx = await openApp({ seed });
  const win = ctx.win;
  const pageErrors = [];
  win.on('pageerror', (e) => pageErrors.push(String((e && e.message) || e)));
  const pick = id => win.locator('#docList .doc-pick-item[data-id="' + id + '"]');
  const colorOf = id => win.evaluate((i) => getComputedStyle(document.querySelector('.doc-pick-item[data-id="' + i + '"]')).color, id);
  const opOf = (id, sel) => win.evaluate(({ id, sel }) => getComputedStyle(document.querySelector('.doc-pick-item[data-id="' + id + '"] ' + sel)).opacity, { id, sel });
  const hasClass = id => win.evaluate((i) => document.querySelector('.doc-pick-item[data-id="' + i + '"]').classList.contains('doc-auto-wallpaper'), id);
  const setGradient = () => win.evaluate(() => {
    state.settings.appearanceMode = 'light';
    state.settings.glass = true;
    state.settings.noteOpacity = 100;
    state.settings.bgOpacity = 100;
    state.settings.backgroundReadability = true;
    state.settings.backgroundImage = 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="640" height="780"><defs><linearGradient id="g"><stop stop-color="#1a3245"/><stop offset="1" stop-color="#506144"/></linearGradient></defs><rect width="640" height="780" fill="url(#g)"/></svg>');
    applyTheme(); renderAll();
  });
  try {
    const projection = () => win.evaluate(() => ({ notes: state.notes.map((n) => ({ id: n.id, title: n.title, content: n.content, items: n.items, tables: n.tables, files: n.files, x: n.x, y: n.y, positionAll: n.positionAll, z: n.z, w: n.w, h: n.h })), noteOrder: state.settings.noteOrder.slice() }));
    const snap = await projection();
    await setGradient();
    await win.locator('#searchInput').fill('target');
    // Genuine sampler completion via header inline color (fallback light canvas => dark header; loaded dark gradient => white).
    await expect.poll(() => win.evaluate(() => document.querySelector('#docList .doc-picker-head h3').style.color)).toBe('rgb(255, 255, 255)');
    expect(await colorOf('yellow')).toBe('rgb(23, 25, 31)');
    expect(await colorOf('blue')).toBe('rgb(255, 255, 255)');
    expect(await colorOf('explicit')).toBe('rgb(255, 0, 255)');
    // Auto metadata readable (opacity 1) incl. hidden nonsearch dp-sub; explicit untouched, no auto class.
    expect(await opOf('yellow', '.dp-sub')).toBe('1');
    expect(await opOf('yellow', '.doc-search-source')).toBe('1');
    expect(await opOf('yellow', '.dp-arrow')).toBe('1');
    expect(await hasClass('yellow')).toBe(true);
    expect(await opOf('explicit', '.dp-sub')).toBe('0.65');
    expect(await opOf('explicit', '.doc-search-source')).toBe('0.7');
    expect(await hasClass('explicit')).toBe(false);
    // Locate button inherits the automatic foreground.
    expect(await win.evaluate(() => getComputedStyle(document.querySelector('.doc-pick-item[data-id="yellow"] .doc-search-locate')).color)).toBe(await colorOf('yellow'));
    // Mark: auto => transparent + underline; explicit => old fill, no underline.
    const markAuto = await win.evaluate(() => { const cs = getComputedStyle(document.querySelector('.doc-pick-item[data-id="yellow"] .doc-search mark')); return { bg: cs.backgroundColor, deco: cs.textDecorationLine }; });
    expect(markAuto.bg).toBe('rgba(0, 0, 0, 0)');
    expect(markAuto.deco).toBe('underline');
    const markExp = await win.evaluate(() => { const cs = getComputedStyle(document.querySelector('.doc-pick-item[data-id="explicit"] .doc-search mark')); return { bg: cs.backgroundColor, deco: cs.textDecorationLine }; });
    expect(markExp.bg).not.toBe('rgba(0, 0, 0, 0)');
    expect(markExp.deco).toBe('none');
    // Independent contrast measurement for the yellow fixture (foreground vs known representative surface).
    const contrast = await win.evaluate(() => {
      const lin = (c) => { const v = c / 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); };
      const L = (rgb) => 0.2126 * lin(rgb[0]) + 0.7152 * lin(rgb[1]) + 0.0722 * lin(rgb[2]);
      const ratio = (a, b) => { const la = L(a), lb = L(b); const hi = Math.max(la, lb), lo = Math.min(la, lb); return (hi + 0.05) / (lo + 0.05); };
      return ratio([23, 25, 31], [142, 138, 78]);
    });
    expect(contrast).toBeGreaterThanOrEqual(4.5);
    // Material retained: 46% glass + blur; no overflow.
    const mat = await win.evaluate(() => { const cs = getComputedStyle(document.querySelector('.doc-pick-item[data-id="yellow"]')); return { bf: cs.backdropFilter || cs.webkitBackdropFilter, bg: cs.backgroundColor }; });
    expect(mat.bf).toContain('blur');
    expect(mat.bg).not.toBe('rgb(247, 214, 90)');
    // Four states: light/dark x 1080/640.
    await win.setViewportSize({ width: 1080, height: 780 });
    await win.screenshot({ path: testInfo.outputPath('b2-light-wide.png') });
    await win.setViewportSize({ width: 640, height: 780 });
    expect(await win.locator('#docList').evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
    await win.screenshot({ path: testInfo.outputPath('b2-light-narrow.png') });
    await win.evaluate(() => { state.settings.appearanceMode = 'dark'; applyTheme(); renderAll(); });
    await win.setViewportSize({ width: 1080, height: 780 });
    await win.screenshot({ path: testInfo.outputPath('b2-dark-wide.png') });
    await win.setViewportSize({ width: 640, height: 780 });
    await win.screenshot({ path: testInfo.outputPath('b2-dark-narrow.png') });

    // Clear query with the real input: nonsearch dp-sub stays readable with the same class/color.
    await win.locator('#searchInput').fill('');
    await expect(win.locator('#docList .doc-search')).toHaveCount(0);
    expect(await hasClass('yellow')).toBe(true);
    expect(await colorOf('yellow')).toBe('rgb(23, 25, 31)');
    expect(await opOf('yellow', '.dp-sub')).toBe('1');
    await win.screenshot({ path: testInfo.outputPath('b2-nonsearch.png') });

    // Global explicit color via applyTheme only: class off, source opacity .7; auto green / explicit magenta.
    await win.evaluate(() => { state.settings.noteTextColor = '#00ff00'; applyTheme(); });
    expect(await colorOf('yellow')).toBe('rgb(0, 255, 0)');
    expect(await colorOf('explicit')).toBe('rgb(255, 0, 255)');
    expect(await hasClass('yellow')).toBe(false);
    await win.locator('#searchInput').fill('target');
    expect(await opOf('yellow', '.doc-search-source')).toBe('0.7');
    // Node + focus retained across applyTheme-only updates.
    await win.evaluate(() => { window.__node = document.querySelector('.doc-pick-item[data-id="yellow"]'); });
    await pick('yellow').locator('.doc-search-locate').focus();
    await win.evaluate(() => { state.settings.noteTextColor = null; applyTheme(); });
    expect(await colorOf('yellow')).toBe('rgb(23, 25, 31)');
    expect(await hasClass('yellow')).toBe(true);
    expect(await win.evaluate(() => window.__node === document.querySelector('.doc-pick-item[data-id="yellow"]'))).toBe(true);
    await expect(pick('yellow').locator('.doc-search-locate')).toBeFocused();

    // Readability off / clear wallpaper => class removal + original metadata opacities.
    await win.evaluate(() => { state.settings.backgroundReadability = false; applyTheme(); });
    expect(await hasClass('yellow')).toBe(false);
    expect(await opOf('yellow', '.doc-search-source')).toBe('0.7');
    await win.evaluate(() => { state.settings.backgroundReadability = true; state.settings.backgroundImage = null; applyTheme(); });
    expect(await hasClass('yellow')).toBe(false);

    // noteOpacity 0 stays 0; restore.
    await win.evaluate(() => { state.settings.noteOpacity = 0; applyTheme(); });
    expect(await win.evaluate(() => getComputedStyle(document.querySelector('.doc-pick-item[data-id="yellow"]')).opacity)).toBe('0');
    await win.evaluate(() => { state.settings.noteOpacity = 100; applyTheme(); });

    expect(await projection()).toEqual(snap);
    expect(pageErrors).toEqual([]);
  } finally { await closeApp(ctx); }
});

test('1.3.5 长文档列表：打开远端条目后返回同一行，点击和键盘打开不改变排序', async () => {
  const ctx = await openApp({ seed: {
    settings: { viewMode: 'doc', sortMode: 'updated', language: 'zh' },
    groups: [], trash: [], notes: Array.from({ length: 320 }, (_, i) => ({
      id: 'doc' + i, title: '行程 ' + i, type: 'note', updatedAt: i + 1, createdAt: 1,
      content: i % 2 ? '含正文的条目' : ''
    }))
  } });
  const { win } = ctx;
  try {
    const row = win.locator('.doc-picker.large-list .doc-pick-item').nth(287);
    await expect(row).not.toBeInViewport();
    await row.scrollIntoViewIfNeeded();
    const id = await row.getAttribute('data-id');
    await row.locator('.dp-title').click();
    await expect(win.locator('#btnDocBack')).toBeVisible();
    expect(await win.evaluate(() => [docNoteId, state.settings.sortMode])).toEqual([id, 'updated']);
    await win.locator('#btnDocBack').click();
    await expect(row).toBeFocused();
    await expect(row).toBeInViewport();
    await row.press('Enter');
    await expect(win.locator('#btnDocBack')).toBeVisible();
    expect(await win.evaluate(() => docNoteId)).toBe(id);
    // Simulate offscreen rows changing height while the document is open.
    await win.addStyleTag({ content: '#docList .large-list > .doc-pick-item { min-height: 72px; }' });
    await win.locator('#btnDocBack').click();
    await expect(row).toBeFocused();
    await expect(row).toBeInViewport();
    await expect(row).toHaveAttribute('data-id', id);
  } finally { await closeApp(ctx); }
});
