const { test } = require('node:test');
const assert = require('node:assert');
const { DEFAULT_SETTINGS, DEFAULT_THEME_ID, DEFAULT_NOTE_COLOR, getSetting, migrateNote, migrateData } = require('../renderer/state.js');

const { preserveContentLock, mergeDetachedEdits } = require('../shared/note-merge.js');

test('锁定状态只认布尔值，组件和老数据默认可用', () => {
  for (const note of [{}, { contentLocked: 'true' }, { contentLocked: true, gadget: { kind: 'calendar' } }]) {
    migrateNote(note, () => 'id');
    assert.ok(!note.contentLocked);
  }
  const locked = { contentLocked: true };
  migrateNote(locked, () => 'id');
  assert.strictEqual(locked.contentLocked, true);
});

test('撤销保留锁定内容和笔迹，解锁后旧快照不能重新上锁', () => {
  const old = { id: 'a', x: 30, type: 'note', content: '原文' };
  const current = { id: 'a', x: 80, contentLocked: true, type: 'todo', items: [{ text: '地图' }], ink: [{ points: [[1, 2]] }] };
  const applied = preserveContentLock(old, current);
  assert.equal(applied.x, 30);
  assert.deepEqual(applied.items, current.items);
  assert.equal(applied.type, 'todo');
  assert.deepEqual(applied.ink, current.ink);
  assert.ok(applied.contentLocked);
  const unlocked = mergeDetachedEdits(current, { contentLocked: false, x: 50 });
  assert.equal(unlocked.x, 80);
  assert.strictEqual(preserveContentLock(applied, unlocked).contentLocked, false);
});

test('DEFAULT_SETTINGS 默认值完整且稳定', () => {
  assert.strictEqual(DEFAULT_SETTINGS.themeId, DEFAULT_THEME_ID);
  assert.strictEqual(DEFAULT_SETTINGS.noteColor, DEFAULT_NOTE_COLOR);
  assert.strictEqual(DEFAULT_SETTINGS.fontSize, 14);
  assert.strictEqual(DEFAULT_SETTINGS.viewMode, 'board');
  assert.strictEqual(DEFAULT_SETTINGS.language, 'zh');
  assert.strictEqual(DEFAULT_SETTINGS.markdown, true);
  // 便签外观自定义默认值（阶段 B：新自定义美化）
  assert.strictEqual(DEFAULT_SETTINGS.noteRadius, 18);
  assert.strictEqual(DEFAULT_SETTINGS.accent, '#008354');
  const existing = {settings:{noteRadius:12,accent:'#00b894'},notes:[],trash:[],groups:[]};
  migrateData(existing);
  assert.strictEqual(existing.settings.noteRadius, 12);
  assert.strictEqual(existing.settings.accent, '#00b894');
  assert.strictEqual(DEFAULT_SETTINGS.noteShadow, 0);
  assert.strictEqual(DEFAULT_SETTINGS.noteBorderWidth, 0);
  assert.strictEqual(DEFAULT_SETTINGS.noteBorderColor, null);
  assert.strictEqual(DEFAULT_SETTINGS.noteLetterSpacing, 0);
  // 右键菜单外观（阶段 C：亚克力 + 透明度）
  assert.strictEqual(DEFAULT_SETTINGS.menuAcrylic, true);
  assert.strictEqual(DEFAULT_SETTINGS.menuOpacity, 88);
  // 阶段 B：使用逻辑改良（画布缩放 / 最近使用分组 / 分组折叠）
  assert.strictEqual(DEFAULT_SETTINGS.boardZoom, 1);
  assert.deepStrictEqual(DEFAULT_SETTINGS.recentGroups, []);
  assert.deepStrictEqual(DEFAULT_SETTINGS.collapsedGroups, {});
  assert.deepStrictEqual(DEFAULT_SETTINGS.collapseSnapshot, {});
});

test('getSetting 取值入口：未定义回退默认值，显式覆盖优先', () => {
  assert.strictEqual(getSetting({}, 'fontSize'), 14);
  assert.strictEqual(getSetting({ fontSize: 18 }, 'fontSize'), 18);
  // 显式传入的 def 优先于默认值
  assert.strictEqual(getSetting({}, 'missingKey', 'fallback'), 'fallback');
  // null 也视为未设置
  assert.strictEqual(getSetting({ fontSize: null }, 'fontSize'), 14);
});

test('migrateNote 补齐默认数组且不破坏原字段', () => {
  const n = { id: 'a', content: '', images: [{ id: 'i1', src: 'x', w: 200 }] };
  migrateNote(n);
  assert.deepStrictEqual(n.items, []);
  assert.deepStrictEqual(n.files, []);
  assert.deepStrictEqual(n.tables, []);
  // 旧版便签图片未写入内容 -> 补到末尾
  assert.ok(n.content.includes('[[img:i1]]'));
});

test('migrateNote 已含标记的图片不重复追加', () => {
  const n = { id: 'a', content: '前文[[img:i1]]', images: [{ id: 'i1', src: 'x', w: 200 }] };
  migrateNote(n);
  assert.strictEqual(n.content, '前文[[img:i1]]');
});

test('migrateData 回填 settings 默认值 + 设置版本号', () => {
  const out = migrateData({ settings: { fontSize: 20 }, notes: [] });
  assert.strictEqual(out.settings.fontSize, 20);
  assert.strictEqual(out.settings.themeId, DEFAULT_THEME_ID);
  assert.strictEqual(out.settings.markdown, true);
  assert.ok(out.settings.version);
});

test('migrateData 处理回收站中无 id 的便签并补图片标记', () => {
  const out = migrateData({
    settings: {},
    notes: [],
    trash: [{ note: { content: '', images: [{ id: 'i9', src: 's', w: 100 }] }, deletedAt: 1 }]
  }, (p) => 'gen-' + p);
  const tn = out.trash[0].note;
  assert.ok(tn.id, '应为回收站便签生成 id');
  assert.ok(tn.content.includes('[[img:i9]]'));
});

test('migrateData 空数据返回结构完整', () => {
  const out = migrateData();
  assert.deepStrictEqual(out.groups, []);
  assert.deepStrictEqual(out.notes, []);
  assert.deepStrictEqual(out.trash, []);
  assert.ok(out.settings);
});

test("migrateData retains valid directed links across active notes and trash", () => {
  const link = (targetId, label) => ({ targetId, label });
  const data = migrateData({
    notes: [{ id: "source", links: [null, link("source", "self"), link("missing", "orphan"),
      link("in-trash", " Reference "), link("in-trash", "duplicate"), link("active", 42)] },
    { id: "active", links: "invalid" }, { id: "legacy" }],
    trash: [{ note: { id: "in-trash", links: [link("source", "Reciprocal")] } }]
  });
  assert.deepStrictEqual(data.notes[0].links, [link("in-trash", "Reference"), link("active", "")]);
  assert.deepStrictEqual(data.trash[0].note.links, [link("source", "Reciprocal")]);
  assert.strictEqual(data.notes[1].links, undefined);
  assert.strictEqual(data.notes[2].links, undefined);
});

test('画布封面只引用已有图片，修正异常取景且不改图片与正文', () => {
  const images = [{id:'lake',src:'mynotes-media://image/lake',w:240}];
  const note = {id:'photo',content:'[[img:lake]]',images,boardCover:{id:'lake',height:120,x:-3,y:'50%',src:'other'}};
  migrateNote(note);
  assert.deepEqual(note.boardCover,{id:'lake',height:64,x:0,y:50});
  assert.deepEqual(note.images,images);
  assert.equal(note.content,'[[img:lake]]');
  for (const cover of [null,{}, {id:'missing'}, {id:null}]) {
    note.boardCover=cover;
    migrateNote(note);
    assert.equal(Object.hasOwn(note,'boardCover'),false);
  }
});
