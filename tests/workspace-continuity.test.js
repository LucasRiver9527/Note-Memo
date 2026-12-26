const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { EventEmitter } = require('node:events');
const { createNoteStore } = require('../note-store.js');
const { createDesktopVisibility } = require('../main/windows/desktop-visibility.js');
const { clampZoom } = require('../renderer/board-layout.js');

test('连续编辑草稿可在进程重启后恢复，旧写入不能清掉更新的编辑', t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'memo-recovery-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const store = createNoteStore(() => dir);
  const data = { settings: {}, trash: [], groups: [], notes: [{ id: 'a' }, { id: 'b' }, { id: 'c', desktopPin: true }] };
  const first = store.captureRecovery('main', data);
  assert.ok(first);
  const second = store.captureDraftEdit(first, { id: 'a', title: '修改一' });
  assert.ok(second);
  assert.equal(store.captureDraftEdit(first, { id: 'b' }), false);
  assert.equal(store.captureDraftEdit(second, { id: 'missing' }), false);
  assert.equal(store.captureDraftEdit(second, { id: 'c' }), false);
  store.captureRecovery('note', { id: 'c', title: '独立窗编辑' });
  const third = store.captureDraftEdit(second, { id: 'b', title: '修改二' });
  store.clearRecovery('main', null, second, data);
  const restarted = createNoteStore(() => dir);
  const recovered = restarted.recoveryCandidate(data);
  assert.deepEqual(recovered.notes.map(n => n.title), ['修改一', '修改二', '独立窗编辑']);
  assert.equal(data.notes[0].title, undefined);
  restarted.clearRecovery('main', null, third, recovered);
  assert.equal(restarted.recoveryCandidate(recovered), null);
  assert.equal(restarted.captureDraftEdit(third, { id: 'a' }), false);
});

test('临时显隐仅恢复主动隐藏的窗口，单独唤起或关闭后释放引用', () => {
  function makeWindow(visible = true, minimized = false) {
    const win = new EventEmitter();
    return Object.assign(win, {
      isVisible: () => visible, isDestroyed: () => false, isMinimized: () => minimized,
      hide() { visible = false; }, showInactive() { visible = true; win.emit('show'); },
    });
  }
  const [a, b, c, d, e] = [makeWindow(), makeWindow(), makeWindow(false), makeWindow(true, true), makeWindow()];
  const history = [];
  const controller = createDesktopVisibility([a, b, c, d, e], value => history.push(value));
  assert.equal(controller.toggle(), true);
  assert.equal(a.isVisible(), false);
  assert.equal(d.isVisible(), true);
  a.showInactive();
  e.emit('closed');
  assert.equal(controller.isHidden(), true);
  assert.equal(controller.toggle(), false);
  assert.equal(b.isVisible(), true);
  assert.equal(c.isVisible(), false);
  assert.equal(e.isVisible(), false);
  assert.deepEqual(history, [true, false]);
  for (const win of [a, b, c, d, e]) assert.equal(win.listenerCount('closed') + win.listenerCount('show'), 0);
});

test('本机工作区记忆隔离搜索、分组与失效文档，损坏缓存不影响初始化', async () => {
  const { createWorkspaceMemory } = await import('../renderer/core/workspace-memory.mjs');
  let raw = 'broken';
  const canvas = { clientWidth: 600, scrollLeft: 0, scrollTop: 0, addEventListener() {},
    scrollTo(x, y) { this.scrollLeft = x; this.scrollTop = y; } };
  const storage = { getItem: () => raw, setItem: (_, json) => { raw = json; }, removeItem() { raw = null; } };
  const create = () => createWorkspaceMemory({ canvas, storage, clampZoom });
  const memory = create();
  const settings = { viewMode: 'board', boardZoom: 1.4 };
  const filter = { group: 'abc', query: '' };
  memory.prepare(settings, filter, 'board', null)();
  canvas.scrollLeft = 88;
  memory.prepare(settings, { ...filter, query: 'secret-search' }, 'board', null);
  canvas.scrollLeft = 10;
  memory.flush();
  assert.ok(!raw.includes('secret-search'));
  const next = create();
  assert.equal(next.initial({ settings, groups: [], notes: [] }).group, 'all');
  next.prepare(settings, filter, 'board', null)();
  assert.equal(canvas.scrollLeft, 88);
  assert.equal(settings.boardZoom, 1.4);
  next.reset();
  assert.equal(raw, null);
});

test('关联数覆盖双向关系，忽略缺失目标与自身', async () => {
  const { linkCounts } = await import('../renderer/board/link-navigator.mjs');
  assert.deepEqual([...linkCounts([
    { id: 'first', links: [{ targetId: 'second' }, { targetId: 'first' }, { targetId: 'deleted' }] },
    { id: 'second', links: [{ targetId: 'first' }] }
  ])], [['first', 2], ['second', 2]]);
});

test('临时隐藏经过空场景时保持，返回时只恢复当前场景成员', () => {
  const make = () => Object.assign(new EventEmitter(), {
    visible: true, isVisible() {return this.visible;}, isDestroyed:()=>false, isMinimized:()=>false,
    hide() {this.visible=false;}, showInactive(){this.visible=true;this.emit('show');}
  });
  const a=make(), b=make(), changes=[];
  const ctl=createDesktopVisibility(new Map([['a',a],['b',b]]), value=>changes.push(value));
  ctl.toggle();
  ctl.switchTo(new Set());
  assert.equal(ctl.isHidden(),true);
  ctl.switchTo(new Set(['b']));
  assert.equal(b.visible,false);
  ctl.toggle();
  assert.deepEqual([a.visible,b.visible],[false,true]);
  assert.deepEqual(changes,[true,false]);
});

test('画布书签按分组保存多个视野，重命名不换坐标，写入失败保留原记录',async()=>{
  const {createWorkspaceMemory}=await import('../renderer/core/workspace-memory.mjs');
  const values=new Map();
  const storage={getItem:k=>values.get(k),setItem:(k,v)=>values.set(k,v),removeItem:k=>values.delete(k)};
  const create=()=>createWorkspaceMemory({canvas:{addEventListener(){}},storage,clampZoom});
  const m=create();
  const view={x:15,y:26,zoom:.7};
  assert.ok(m.setBookmark('a','one','会议',view));
  assert.ok(m.setBookmark('a','two','草稿',{x:600,y:400,zoom:1.2}));
  assert.ok(m.setBookmark('all','one','全景',view));
  assert.ok(m.setBookmark('a','one',' 周一 '));
  const reopened=create();
  assert.deepEqual(reopened.bookmarks('a')[0],{...view,id:'one',group:'a',name:'周一'});
  assert.equal(reopened.bookmarks('a').length,2);
  assert.equal(reopened.bookmarks('all')[0].name,'全景');
  assert.equal(reopened.bookmarks('ungrouped').length,0);
  const write=storage.setItem;
  storage.setItem=()=>{throw Error('quota')};
  assert.equal(reopened.setBookmark('a','two',null),false);
  assert.equal(reopened.bookmarks('a').length,2);
  storage.setItem=write;
  assert.ok(reopened.setBookmark('a','two',null));
  assert.equal(create().bookmarks('a').length,1);
  reopened.pruneMarks([]);
  assert.deepEqual(create().bookmarks('a'),[]);
  assert.equal(create().bookmarks('all').length,1);
  reopened.reset();
  assert.deepEqual(create().bookmarks('all'),[]);
});
