const { test } = require('node:test');
const assert = require('node:assert');
const {
  hexToRgba, isDarkColor, autoTextColor, accentInk, checklistHtml, escapeHtml, luminance, contrastRatio,
  refIdsOf, cleanupRefs, sortNotes, tableToMarkdown, noteToMarkdown, referencedMedia, parseNullSeparated, hdropString,
  setRenderLocale, formatInlineText, tableBlockHtml, renderRichContent, sanitizeCss,
  clampInt, clampNum, isCssNumber,
  noteShadowCss
} = require('../renderer/logic.js');
// i18n 已拆到 core/i18n.js（单一来源），分层设计见该文件头部说明
const { I18N, I18N_MERGED, T, mergeI18n } = require('../renderer/core/i18n.js');

test('hexToRgba 解析颜色', () => {
  assert.strictEqual(hexToRgba('#ff0000', 0.5), 'rgba(255, 0, 0, 0.5)');
  assert.strictEqual(hexToRgba('#00ff00', 1), 'rgba(0, 255, 0, 1)');
  assert.strictEqual(hexToRgba('336699', 0.25), 'rgba(51, 102, 153, 0.25)');
});

test('luminance 相对亮度', () => {
  assert.ok(luminance('#ffffff') > 0.95);
  assert.ok(luminance('#000000') < 0.01);
  assert.ok(luminance('#ffffff') > luminance('#111111'));
  assert.strictEqual(luminance(''), 0);
});

test('contrastRatio WCAG 对比度', () => {
  // 黑白对比接近 21
  const bw = contrastRatio('#000000', '#ffffff');
  assert.ok(bw > 20 && bw <= 21);
  assert.strictEqual(contrastRatio('#ffffff', '#ffffff'), 1);
  // 深字浅底 vs 浅字浅底
  assert.ok(contrastRatio('#2d2f38', '#f4f5fa') > contrastRatio('#ffffff', '#f4f5fa'));
});

test('待办勾选标记在浅、深与高饱和强调色上保持对比度', () => {
  for (const color of ['#00cba4', '#f76398', '#6c5ce7', '#777777', '#000000', '#ffffff']) {
    assert.ok(contrastRatio(color, accentInk(color)) >= 4.5, color);
  }
});

test('共用清单将文本作为字面值，空项与操作按钮均有本地化名称', () => {
  const html = checklistHtml([{ text: 'a"<b>&', done: true }, { text: '' }], k => T(k, 'en', I18N_MERGED));
  assert.match(html, /aria-label="a&quot;&lt;b&gt;&amp;" checked/);
  assert.match(html, /value="a&quot;&lt;b&gt;&amp;"/);
  assert.match(html, /aria-label="\(empty\)"/);
  assert.match(html, /aria-label="Delete todo"/);
  assert.match(html, /Add todo/);
});

test('isDarkColor 判断明暗', () => {
  assert.strictEqual(isDarkColor('#000000'), true);
  assert.strictEqual(isDarkColor('#ffffff'), false);
  assert.strictEqual(isDarkColor('#1e1f26'), true);   // 深色主题底
  assert.strictEqual(isDarkColor('#f4f5fa'), false);  // 浅色底
  assert.strictEqual(isDarkColor(''), true);          // 空值按暗色处理
});

test('autoTextColor 自动文字色', () => {
  assert.strictEqual(autoTextColor('#000000'), '#ffffff');
  assert.strictEqual(autoTextColor('#ffffff'), '#2d2f38');
});

test('escapeHtml 转义特殊字符', () => {
  assert.strictEqual(escapeHtml('<a>'), '&lt;a&gt;');
  assert.strictEqual(escapeHtml(`"&'`), '&quot;&amp;&#39;');
  assert.strictEqual(escapeHtml(123), '123');
});

test('refIdsOf 收集引用的图/文件/表格 id', () => {
  const n = { content: '文字[[img:i1]]和[[file:f2]]和[[table:t3]]以及[[' };
  const ids = refIdsOf(n);
  assert.ok(ids.has('i1'));
  assert.ok(ids.has('f2'));
  assert.ok(ids.has('t3'));
  assert.strictEqual(ids.size, 3);
  assert.strictEqual(refIdsOf({ content: '无引用' }).size, 0);
});

test('cleanupRefs 剔除未被引用的媒体', () => {
  const n = {
    content: '见[[img:keep]]和[[file:keepF]]和[[table:keepT]]',
    images: [{ id: 'keep' }, { id: 'drop' }],
    files: [{ id: 'keepF' }, { id: 'dropF' }],
    tables: [{ id: 'keepT' }, { id: 'dropT' }]
  };
  cleanupRefs(n);
  assert.deepStrictEqual(n.images.map((x) => x.id), ['keep']);
  assert.deepStrictEqual(n.files.map((x) => x.id), ['keepF']);
  assert.deepStrictEqual(n.tables.map((x) => x.id), ['keepT']);
  cleanupRefs(null); // 不应抛错
});

test('sortNotes 按更新时间（默认 updated）', () => {
  const arr = [
    { id: 'a', updatedAt: 100, createdAt: 1 },
    { id: 'b', updatedAt: 300, createdAt: 2 },
    { id: 'c', updatedAt: 200, createdAt: 3 }
  ];
  const r = sortNotes(arr, {}).map((x) => x.id);
  assert.deepStrictEqual(r, ['b', 'c', 'a']);
});

test('sortNotes 按创建时间 created', () => {
  const arr = [{ id: 'a', createdAt: 3 }, { id: 'b', createdAt: 1 }, { id: 'c', createdAt: 2 }];
  const r = sortNotes(arr, { sortMode: 'created' }).map((x) => x.id);
  assert.deepStrictEqual(r, ['a', 'c', 'b']);
});

test('sortNotes 置顶优先（除 custom）', () => {
  const arr = [
    { id: 'a', pinned: true, updatedAt: 1 },
    { id: 'b', pinned: false, updatedAt: 99 }
  ];
  const r = sortNotes(arr, { sortMode: 'updated' }).map((x) => x.id);
  assert.strictEqual(r[0], 'a');
});

test('sortNotes 自定义顺序 + 未出现项按创建时间置尾', () => {
  const arr = [
    { id: 'x', createdAt: 100 },
    { id: 'y', createdAt: 200 },
    { id: 'z', createdAt: 300 }
  ];
  const r = sortNotes(arr, { sortMode: 'custom', noteOrder: ['z', 'x'] }).map((x) => x.id);
  assert.deepStrictEqual(r, ['z', 'x', 'y']);
});

test('sortNotes 分组的自定义顺序独立于全局 noteOrder（按 groupId）', () => {
  const arr = [
    { id: 'a', groupId: 'g1', createdAt: 100 },
    { id: 'b', groupId: 'g1', createdAt: 200 },
    { id: 'c', groupId: 'g2', createdAt: 300 },
    { id: 'd', groupId: 'g2', createdAt: 400 }
  ];
  const settings = { sortMode: 'custom', noteOrder: ['c', 'd', 'a', 'b'], groupOrders: { g1: ['b', 'a'], g2: ['d', 'c'] } };
  // 应用层会把 arr 先过滤成该分组的便签再调用；分组 g1 使用自己的 groupOrders
  assert.deepStrictEqual(sortNotes(arr.filter((n) => n.groupId === 'g1'), settings, 'g1').map((x) => x.id), ['b', 'a']);
  assert.deepStrictEqual(sortNotes(arr.filter((n) => n.groupId === 'g2'), settings, 'g2').map((x) => x.id), ['d', 'c']);
  // 全局/未指定分组用 noteOrder
  assert.deepStrictEqual(sortNotes(arr, settings).map((x) => x.id), ['c', 'd', 'a', 'b']);
});

test('sortNotes 分组自定义顺序：未在该组顺序里的项按创建时间置尾', () => {
  const arr = [
    { id: 'a', groupId: 'g1', createdAt: 100 },
    { id: 'b', groupId: 'g1', createdAt: 200 },
    { id: 'c', groupId: 'g1', createdAt: 300 }
  ];
  const r = sortNotes(arr, { sortMode: 'custom', noteOrder: [], groupOrders: { g1: ['c'] } }, 'g1').map((x) => x.id);
  assert.deepStrictEqual(r, ['c', 'b', 'a']);
});

test('sortNotes 不修改原数组', () => {
  const arr = [{ id: 'a', updatedAt: 1 }];
  sortNotes(arr, {});
  assert.strictEqual(arr.length, 1);
});

test('noteToMarkdown 处理标题/加粗/高亮/颜色', () => {
  const md = noteToMarkdown({ title: '备忘', content: '**bold** 与 ==hi== 以及[[c:#ff0000]]红[[/c]]' });
  assert.ok(md.includes('# 备忘'));
  assert.ok(md.includes('**bold**'));
  assert.ok(md.includes('<mark>hi</mark>'));
  assert.ok(md.includes('<span style="color:#ff0000">红</span>'));
});

test('noteToMarkdown 图片可被解密器替换（自包含）', () => {
  const md = noteToMarkdown({ title: '', content: '[[img:i1]]', images: [{ id: 'i1', src: 'note-img://local/a.png' }] }, { image: (src) => 'data:image/png;base64,AAA' });
  assert.ok(md.includes('![i1](data:image/png;base64,AAA)'));
});

test('noteToMarkdown 文件链接', () => {
  const md = noteToMarkdown({ content: '[[file:f1]]', files: [{ id: 'f1', path: 'C:\\\\notes\\\\a.txt' }] });
  assert.ok(md.includes('[a.txt]'));
});

test('noteToMarkdown 表格', () => {
  const tbl = { id: 't1', rows: 2, cols: 2, cells: [['A', 'B'], ['C', 'D']] };
  const md = noteToMarkdown({ content: '[[table:t1]]', tables: [tbl] });
  assert.ok(md.includes('| A | B |'));
  assert.ok(md.includes('| --- | --- |'));
  assert.ok(md.includes('| C | D |'));
});

test('noteToMarkdown 待办清单', () => {
  const md = noteToMarkdown({ type: 'todo', items: [{ text: '买咖啡', done: true }, { text: '写代码', done: false }] });
  assert.ok(md.includes('- [x] 买咖啡'));
  assert.ok(md.includes('- [ ] 写代码'));
});

test('tableToMarkdown 处理合并单元格与斜线表头不抛错', () => {
  const tbl = { rows: 2, cols: 2, cells: [['A', ''], ['', 'B']], merges: [{ r: 0, c: 0, rowspan: 2, colspan: 1 }], diagonals: [{ r: 0, c: 1, dir: 'trbl', t1: '左', t2: '右' }] };
  const md = tableToMarkdown(tbl);
  assert.ok(typeof md === 'string' && md.length > 0);
});

test('tableToMarkdown 合法输出保持不变（转义/合并/斜线表头）', () => {
  const tbl = { rows: 2, cols: 2, cells: [['A|B', 'C\nD'], ['', '']], merges: [{ r: 0, c: 1, rowspan: 2, colspan: 1 }], diagonals: [{ r: 1, c: 0, t1: '左', t2: '右' }] };
  assert.strictEqual(tableToMarkdown(tbl), [
    '| A\\|B | C<br>D |',
    '| --- | --- |',
    '| 左 右 |  |'
  ].join('\n'));
});

test('tableToMarkdown 接受数字字符串维度与旧版数字字符串合并索引/跨度', () => {
  const md = tableToMarkdown({ rows: '2', cols: '2', cells: [['A', 'B'], ['C', 'D']], merges: [{ r: '0', c: '0', rowspan: '2', colspan: '1' }] });
  assert.strictEqual(md, ['| A | B |', '| --- | --- |', '|  | D |'].join('\n'));
});

test('tableToMarkdown 非法/负数/非有限/对象维度返回空串且不分配', () => {
  for (const rows of [-5, NaN, Infinity, -Infinity, {}, [], true, '  ', 'abc']) {
    assert.strictEqual(tableToMarkdown({ rows, cols: 2, cells: [['x', 'y']] }), '', 'rows=' + String(rows));
  }
  assert.strictEqual(tableToMarkdown({ rows: 1, cols: -1, cells: [['x']] }), '');
  assert.strictEqual(tableToMarkdown({ rows: 0, cols: 3 }), '');
  assert.strictEqual(tableToMarkdown({}), '');
  assert.strictEqual(tableToMarkdown(null), '');
});

test('tableToMarkdown 单元格仅安全字符串化：对象/数组/null 空串，数字/布尔转字符串', () => {
  assert.strictEqual(tableToMarkdown({ rows: 1, cols: 4, cells: [[{}, [], null, 'ok']] }), '|  |  |  | ok |\n| --- | --- | --- | --- |');
  assert.strictEqual(tableToMarkdown({ rows: 1, cols: 3, cells: [[12, true, undefined]] }), '| 12 | true |  |\n| --- | --- | --- |');
});

test('tableToMarkdown 巨大 span/索引在小表上有界完成且不修改源数据', () => {
  const tbl = {
    rows: 2, cols: 2,
    cells: [['A', 'B'], ['C', 'D']],
    merges: [{ r: 0, c: 0, rowspan: 1e9, colspan: 1e9 }],
    diagonals: [{ r: 0, c: 1, rowspan: 1e9, t1: 'x', t2: 'y' }]
  };
  const before = JSON.stringify(tbl);
  const md = tableToMarkdown(tbl);
  assert.strictEqual(md, ['| A |  |', '| --- | --- |', '|  |  |'].join('\n'));
  assert.strictEqual(JSON.stringify(tbl), before);
});

test('tableToMarkdown 过大有限维度描述性拒绝而非静默截断', () => {
  for (const dims of [{ rows: 201, cols: 2 }, { rows: 2, cols: 100000 }, { rows: '201', cols: '1' }]) {
    assert.throws(
      () => tableToMarkdown({ ...dims, cells: [] }),
      (err) => err && err.code === 'TABLE_MD_TOO_LARGE' && err.limit === 200 && /too large to export/.test(err.message)
    );
  }
});

test('referencedMedia 收集被引用的媒体（含回收站），不含孤儿', () => {
  const data = {
    settings: { backgroundImage: 'note-bg://local/bg-x.png', customFonts: [{ url: 'note-font://local/f.tf' }], reminderSoundPath: 'note-sound://local/s.mp3' },
    notes: [{ images: [{ src: 'note-img://local/a.png' }] }],
    trash: [{ note: { images: [{ src: 'note-img://local/b.png' }] } }]
  };
  const r = referencedMedia(data);
  assert.ok(r.images.has('a.png'));
  assert.ok(r.images.has('b.png')); // 回收站里的也要保留
  assert.ok(r.backgrounds.has('bg-x.png'));
  assert.ok(r.fonts.has('f.tf'));
  assert.ok(r.sounds.has('s.mp3'));
  assert.ok(!r.images.has('orphan.png')); // 未引用 -> 孤儿
});

// 回归：导出备份与清理孤儿必须共用同一「引用集合」，否则备份漏拷回收站媒体或清理残留孤儿。
test('referencedMedia 一致性：备份媒体集合 = 清理所保留的集合（含回收站、排除孤儿）', () => {
  const data = {
    settings: {},
    notes: [{ images: [{ src: 'note-img://local/keep.png' }] }],
    trash: [{ note: { images: [{ src: 'note-img://local/trash.png' }] } }]
  };
  const refs = referencedMedia(data);
  const orphan = { src: 'note-img://local/orphan.png' };
  // 备份视角：trash 媒体的文件名必须出现在集合里（否则恢复后回收站断图）
  assert.ok(refs.images.has('trash.png'));
  // 清理视角：orphan 的引用 id 不在内容里，不应进入集合（否则清不干净）
  assert.ok(!refs.images.has('orphan.png'));
  // collectMedia（备份）与 cleaner 共用同一函数，故两者所得集合恒等
  assert.deepStrictEqual(Array.from(refs.images).sort(), ['keep.png', 'trash.png']);
});

test('parseNullSeparated 按 \\0 拆分并去重、忽略短项', () => {
  const out = parseNullSeparated('C:\\\\a.txt\0D:\\\\b.txt\0C:\\\\a.txt\0\0x\0', []);
  assert.deepStrictEqual(out, ['C:\\\\a.txt', 'D:\\\\b.txt']);
});

test('hdropString 解析 CF_HDROP 宽字符路径', () => {
  const buf = Buffer.alloc(64);
  buf.writeUInt32LE(20, 0);            // pFiles 偏移 = 20
  buf.writeUInt32LE(1, 16);            // fWide = true
  buf.write('C:\\\\notes\\\\a.txt\0D:\\\\x\0', 20, 'utf16le'); // 从偏移 20 写入路径
  const str = hdropString(buf);
  expectNulPaths(str, ['C:\\\\notes\\\\a.txt', 'D:\\\\x']);
});

test('hdropString 对空/过短缓冲区返回空串', () => {
  assert.strictEqual(hdropString(null), '');
  assert.strictEqual(hdropString(Buffer.alloc(0)), '');
  assert.strictEqual(hdropString(Buffer.alloc(8)), '');
});

// —— 以下为「共享渲染函数」单一来源的回归测试（B）——
test('formatInlineText 加粗/高亮/颜色/链接（默认 mdOn、identity 翻译）', () => {
  setRenderLocale({ tr: (k) => k, mdOn: () => true });
  const out = formatInlineText('普通 **加粗** ==高亮== 和 [[c:#ff0000]]红[[/c]]');
  assert.ok(out.includes('<b>加粗</b>'));
  assert.ok(out.includes('<span style="background-color:var(--hl-color)">高亮</span>'));
  assert.ok(out.includes('<span style="color:#ff0000">红</span>'));
  const link = formatInlineText('go www.example.com');
  assert.ok(link.includes('http://www.example.com'));
});

test('formatInlineText 受 setRenderLocale 的 mdOn 与翻译器控制', () => {
  setRenderLocale({ tr: (k) => '[' + k + ']', mdOn: () => false });
  const out = formatInlineText('**不转** go www.example.com');
  assert.ok(!out.includes('<b>'));
  assert.ok(!out.includes('<mark'));
  assert.ok(out.includes('**不转**'));
  assert.ok(out.includes('[open_link]')); // 链接提示用自定义翻译器
  setRenderLocale({ tr: (k) => k, mdOn: () => true }); // 复位，避免影响后续用例
});

test('formatInlineText 可被按调用显式覆盖（opts 优先于全局）', () => {
  setRenderLocale({ tr: () => 'GLOBAL', mdOn: () => true });
  // 即便全局 mdOn 已为 true，opts.mdOn=false 仍生效
  const off = formatInlineText('==不转==', { mdOn: () => false });
  assert.strictEqual(off, '==不转==');
  // opts.tr 覆盖全局翻译器
  const t = formatInlineText('go www.example.com', { tr: () => 'X' });
  assert.ok(t.includes('"X"')); // link tooltip 用 opts.tr
  setRenderLocale({ tr: (k) => k, mdOn: () => true });
});

test('tableBlockHtml 生成表格 HTML、斜线表头与样式', () => {
  setRenderLocale({ tr: (k) => k, mdOn: () => true });
  const tbl = { id: 't1', rows: 2, cols: 2, cells: [['A', 'B'], ['C', 'D']], diagonals: [{ r: 0, c: 1, dir: 'trbl', t1: '左', t2: '右' }], borderWidth: 2, borderColor: '#ff0000' };
  const html = tableBlockHtml(tbl);
  assert.ok(html.includes('note-table'));
  assert.ok(html.includes('<td'));
  assert.ok(html.includes('data-table-id="t1"'));
});

test('斜线表头使用 2×2 对角网格包裹，方向与象限正确', () => {
  setRenderLocale({ tr: (k) => k, mdOn: () => true });
  const tlbr = tableBlockHtml({ id: 't1', rows: 1, cols: 1, cells: [['']], diagonals: [{ r: 0, c: 0, dir: 'tlbr', t1: '上右', t2: '下左' }] });
  assert.ok(tlbr.includes('td class="diag diag-tlbr"'), 'tlbr cell class');
  assert.ok(/diag-box">[\s\S]*diag-cell diag-b[^>]*>[\s\S]*tbl-t1[\s\S]*上右[\s\S]*diag-cell diag-c[^>]*>[\s\S]*tbl-t2[\s\S]*下左/.test(tlbr), 'tlbr: t1 左上 / t2 右下');
  const trbl = tableBlockHtml({ id: 't2', rows: 1, cols: 1, cells: [['']], diagonals: [{ r: 0, c: 0, dir: 'trbl', t1: '上左', t2: '下右' }] });
  assert.ok(trbl.includes('td class="diag diag-trbl"'), 'trbl cell class');
  assert.ok(/diag-cell diag-a[^>]*>[\s\S]*上左[\s\S]*diag-cell diag-d[^>]*>[\s\S]*下右/.test(trbl), 'trbl: t1 右上 / t2 左下');
  // 无绝对定位/45% 旧样式，保留 svg 覆盖整格
  assert.ok(!tlbr.includes('tbl-t1" style="top'), 'no absolute label style');
  assert.ok(tlbr.includes('class="diag-line"'), 'svg retained');
});

test('斜线长文本经内联格式化(转义)且 Markdown 输出不变', () => {
  setRenderLocale({ tr: (k) => k, mdOn: () => true });
  const long = '甲'.repeat(30) + '\n' + 'B'.repeat(80) + '<b>x</b>';
  const tbl = { id: 't1', rows: 1, cols: 1, cells: [['']], diagonals: [{ r: 0, c: 0, dir: 'tlbr', t1: long, t2: 'z' }] };
  const html = tableBlockHtml(tbl);
  assert.ok(!html.includes('<b>x</b>'), 'diagonal text escaped, no raw HTML');
  const md = tableToMarkdown(tbl);
  // Markdown 保持完整对角文本（t1 + t2 以空格连接），未被截断/改写
  assert.ok(md.includes('甲'.repeat(30)), 'full CJK kept');
  assert.ok(md.includes('B'.repeat(80)), 'full unbroken english kept');
  assert.ok(md.includes(' z '), 't2 kept');
});

test('renderRichContent 组装表格/图片/文件引用', () => {
  setRenderLocale({ tr: (k) => k, mdOn: () => true });
  const note = {
    content: '前[[table:t1]]中[[img:i1]]后',
    tables: [{ id: 't1', rows: 2, cols: 2, cells: [['A', 'B'], ['C', 'D']] }],
    images: [{ id: 'i1', src: 'note-img://local/a.png', w: 120 }]
  };
  const html = renderRichContent(note.content, note);
  assert.ok(html.includes('前'));
  assert.ok(html.includes('note-table'));
  assert.ok(html.includes('inline-img'));
  assert.ok(html.includes('后'));
});

test('sanitizeCss 去掉危险字符、保留合法颜色', () => {
  assert.strictEqual(sanitizeCss('#ff0000'), '#ff0000');
  assert.strictEqual(sanitizeCss('rgba(0,0,0,0.7)'), 'rgba(0,0,0,0.7)');
  assert.strictEqual(sanitizeCss('red'), 'red');
  assert.strictEqual(sanitizeCss(null), '');
  // 注入样式会被剥离开闭字符
  assert.ok(!sanitizeCss('red;position:fixed;z-index:999').includes(';'));
  assert.ok(!sanitizeCss('red;position:fixed').includes(':'));
});

test('clampInt/clampNum 仅接受数字/数字字符串，其它回退默认且不抛错', () => {
  assert.strictEqual(clampInt('5', 1, 1, 10), 5);
  assert.strictEqual(clampInt('  7 ', 0, 0, 10), 7);
  assert.strictEqual(clampInt(99, 1, 1, 10), 10);
  assert.strictEqual(clampInt(-3, 1, 1, 10), 1);
  assert.strictEqual(clampInt({}, 7, 0, 10), 7);
  assert.strictEqual(clampInt(NaN, 7, 0, 10), 7);
  assert.strictEqual(clampInt(Infinity, 7, 0, 10), 7);
  assert.strictEqual(clampNum('2.5', 0, 0, 10), 2.5);
  assert.strictEqual(clampNum(-2.5, 0, -5, 5), -2.5);
  assert.strictEqual(clampNum('abc', 3, 0, 10), 3);
  assert.strictEqual(clampNum([], 4, 0, 10), 4);
  assert.strictEqual(clampNum([5], 4, 0, 10), 4);
  assert.strictEqual(clampNum(true, 4, 0, 10), 4);
  assert.strictEqual(clampNum('   ', 4, 0, 10), 4);
  assert.strictEqual(clampNum(null, 4, 0, 10), 4);
  // JSON 往返后仍是该形状：{toString:null,valueOf:0} 会让裸 Number() 抛 TypeError
  const hostile = JSON.parse('{"toString":null,"valueOf":0}');
  assert.deepStrictEqual(JSON.parse(JSON.stringify(hostile)), hostile);
  assert.strictEqual(clampInt(hostile, 7, 0, 10), 7);
  assert.strictEqual(clampNum(hostile, 7, 0, 10), 7);
  assert.strictEqual(isCssNumber(hostile), false);
  assert.strictEqual(isCssNumber('16'), true);
  assert.strictEqual(isCssNumber(16), true);
  assert.strictEqual(isCssNumber(false), false);
  assert.strictEqual(isCssNumber(''), false);
  assert.strictEqual(isCssNumber({}), false);
});

test('tableBlockHtml 遇到恶意对象数值字段不抛错、回退默认且不改数据', () => {
  setRenderLocale({ tr: (k) => k, mdOn: () => true });
  const hostile = JSON.parse('{"toString":null,"valueOf":0}');
  const tbl = {
    id: 't1', rows: hostile, cols: 1, cells: [['x']], borderWidth: hostile,
    merges: [{ r: 0, c: 0, rowspan: hostile, colspan: 1 }],
    diagonals: [{ r: 0, c: 0, dir: 'tlbr', tColor: '#808080', tSize: hostile }]
  };
  const before = JSON.stringify(tbl);
  const html = tableBlockHtml(tbl);
  assert.ok(html.includes('note-table'));
  assert.ok(html.includes('--tbl-border-width:3px'));
  assert.ok(!html.includes('<a '));
  assert.strictEqual(JSON.stringify(tbl), before); // 原始值未被改写
});

test('tableBlockHtml 对恶意 borderWidth/span 数值化，保留 0 边框与合法值', () => {
  setRenderLocale({ tr: (k) => k, mdOn: () => true });
  const bad = tableBlockHtml({
    id: 't1', rows: 1, cols: 1, cells: [['x']],
    borderWidth: '3"><a href="https://evil.example">x</a>',
    merges: [{ r: 0, c: 0, rowspan: '2"><a href="https://evil.example">y</a>', colspan: 1 }]
  });
  assert.ok(!bad.includes('evil.example'));
  assert.ok(!bad.includes('<a '));
  assert.ok(bad.includes('--tbl-border-width:3px'));
  assert.ok(bad.includes('rowspan="1"'));

  const zero = tableBlockHtml({ id: 't1', rows: 1, cols: 1, cells: [['x']], borderWidth: 0 });
  assert.ok(zero.includes('--tbl-border-width:0px'));

  const huge = tableBlockHtml({ id: 't1', rows: 1e9, cols: 1, cells: [] });
  assert.ok((huge.match(/<tr>/g) || []).length <= 200);
});

test('内联颜色被清洗，阻断样式注入', () => {
  setRenderLocale({ tr: (k) => k, mdOn: () => true });
  const html = formatInlineText('[[c:#ff0000;position:fixed]]红[[/c]]');
  assert.ok(!html.includes(';'));
  assert.ok(!html.includes('position:'));
  // 合法颜色不受影响
  assert.ok(formatInlineText('[[c:#00ff00]]绿[[/c]]').includes('color:#00ff00'));
});

// —— 国际化单一来源回归 ——
test('I18N 双语完整：zh 与 en 键集合一致，无缺漏', () => {
  const zh = Object.keys(I18N.zh);
  const en = Object.keys(I18N.en);
  assert.deepStrictEqual(zh.sort(), en.sort());
});

test('I18N_MERGED 并集：保留主表与钉窗全部键，note 覆盖 color', () => {
  // 主表专属键仍在
  for (const k of ['app_name', 'settings_title', 'new_note']) {
    assert.ok(k in I18N_MERGED.zh, 'missing merged key: ' + k);
    assert.ok(k in I18N_MERGED.en, 'missing merged en key: ' + k);
  }
  // 钉窗专属键并入
  for (const k of ['notfound', 'opacity', 'unpin']) {
    assert.ok(k in I18N_MERGED.zh, 'missing note key: ' + k);
    assert.ok(k in I18N_MERGED.en, 'missing note en key: ' + k);
  }
  // 唯一差异 color：钉窗覆盖为「改变颜色 / Change color」，主表保持「颜色 / Color」
  assert.strictEqual(I18N_MERGED.zh.color, '改变颜色');
  assert.strictEqual(I18N_MERGED.en.color, 'Change color');
  assert.strictEqual(I18N.zh.color, '颜色');
  assert.strictEqual(I18N.en.color, 'Color');
});

test('I18N 主表不应含钉窗专属键（分层边界，防止被"好心补齐"破坏设计）', () => {
  // 背景：notfound/opacity/unpin 是 note.js（钉窗）专属，只应存在于 I18N_MERGED。
  // 曾误判为「I18N 缺译」而试图补齐 —— 这会破坏分层，故反向固化。
  for (const k of ['notfound', 'opacity', 'unpin']) {
    assert.ok(!(k in I18N.zh), `主表 I18N.zh 不应含钉窗专属键: ${k}`);
    assert.ok(!(k in I18N.en), `主表 I18N.en 不应含钉窗专属键: ${k}`);
  }
});

test('T 按语言取值并回退 zh/key', () => {
  assert.strictEqual(T('app_name', 'zh'), 'Note-Memo');
  assert.strictEqual(T('app_name', 'en'), 'Note-Memo');
  assert.notStrictEqual(T('settings_title', 'en'), T('settings_title', 'zh'));
  assert.strictEqual(T('settings_title', 'fr'), T('settings_title', 'zh'));
  assert.strictEqual(T('unknown_key', 'zh'), 'unknown_key'); // 缺失回退 key
  assert.strictEqual(T('color', 'zh', I18N_MERGED), '改变颜色'); // 钉窗表覆盖
});

test('mergeI18n 以 b 覆盖 a，并保留并集', () => {
  const a = { zh: { x: 'ax', y: 'ay' }, en: { x: 'ax' } };
  const b = { zh: { y: 'by', z: 'bz' }, en: { y: 'by' } };
  const m = mergeI18n(a, b);
  assert.strictEqual(m.zh.x, 'ax');
  assert.strictEqual(m.zh.y, 'by'); // b 覆盖
  assert.strictEqual(m.zh.z, 'bz');
  assert.strictEqual(m.en.x, 'ax');
  assert.strictEqual(m.en.y, 'by');
});

function expectNulPaths(str, expected) {
  const got = str.split('\0').filter((p) => p && p.length > 1);
  assert.deepStrictEqual(got, expected);
}

test('noteShadowCss 阴影强度逐级加深且 clamp 到 0..3', () => {
  assert.strictEqual(noteShadowCss(0).base, '0 6px 20px rgba(0,0,0,0.22)');
  assert.strictEqual(noteShadowCss(3).base, '0 16px 46px rgba(0,0,0,0.5)');
  // hover 至少等于 base，且强度上限为 3
  assert.strictEqual(noteShadowCss(3).hover, '0 16px 46px rgba(0,0,0,0.5)');
  assert.strictEqual(noteShadowCss(2).hover, '0 16px 46px rgba(0,0,0,0.5)');
  // 越界 / 负数都 clamp
  assert.strictEqual(noteShadowCss(99).base, '0 16px 46px rgba(0,0,0,0.5)');
  assert.strictEqual(noteShadowCss(-5).base, '0 6px 20px rgba(0,0,0,0.22)');
});
