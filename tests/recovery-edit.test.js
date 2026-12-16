'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const os = require('node:os');
const fs = require('node:fs');
const { createNoteStore } = require('../note-store.js');
const { EDIT_FILE } = require('../main/storage/recovery.js');

function fixture(t, size = 100) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'memo-draft-edit-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const full = path.join(dir, 'notes-recovery.json');
  const edit = path.join(dir, EDIT_FILE);
  const restart = () => createNoteStore(() => dir);
  const data = {
    notes: Array.from({ length: size }, (_, i) => ({ id: 'n' + i, content: '原文', desktopPin: i === 2 })),
    trash: [], groups: [], settings: { language: 'zh' }
  };
  const store = restart();
  const token = store.captureRecovery('main', data);
  assert.ok(token);
  return { dir, full, edit, restart, data, store, token };
}

test('连续编辑只替换单张草稿，重启读到最后一笔，旧回执不清新编辑', t => {
  const { store, token, data, full, edit, restart } = fixture(t);
  const original = fs.readFileSync(full);
  const first = store.captureDraftEdit(token, { id: 'n0', content: '一' });
  const last = store.captureDraftEdit(first, { id: 'n0', content: '一二三', images: [{ id: 'a' }] });
  assert.ok(last > first && first > token);
  assert.deepEqual(fs.readFileSync(full), original);
  assert.equal(JSON.parse(fs.readFileSync(edit)).note.content, '一二三');
  assert.equal(store.captureDraftEdit(first, { id: 'n0' }), false);
  assert.equal(store.captureDraftEdit(last, { id: 'n2' }), false);
  assert.equal(store.captureDraftEdit(last, { id: 'n0', files: [null] }), false);
  assert.equal(data.notes[0].content, '原文');
  const next = restart();
  next.clearRecovery('main', null, first, data);
  const candidate = next.recoveryCandidate(data);
  assert.equal(candidate.notes[0].content, '一二三');
  assert.deepEqual(candidate.notes[0].images, [{ id: 'a' }]);
  next.clearRecovery('main', null, last, candidate);
  assert.equal(fs.existsSync(full) || fs.existsSync(edit), false);
  assert.equal(restart().hasPendingDraft(), false);
});

test('切换便签或独立窗写入时合并上次编辑，保留两窗各自最新内容', t => {
  const { store, token, data, edit, restart } = fixture(t);
  const one = store.captureDraftEdit(token, { id: 'n0', content: '甲' });
  const two = store.captureDraftEdit(one, { id: 'n1', content: '乙' });
  assert.ok(two > one);
  assert.equal(fs.existsSync(edit), false);
  const three = store.captureDraftEdit(two, { id: 'n1', content: '乙改' });
  const other = store.captureRecovery('note', { id: 'n2', content: '桌面' });
  assert.ok(other > three);
  assert.equal(fs.existsSync(edit), false);
  const last = store.captureDraftEdit(three, { id: 'n0', content: '甲改' });
  assert.ok(last > other);
  store.clearRecovery('note', 'n2', other);
  const next = restart();
  assert.deepEqual(next.recoveryCandidate(data).notes.slice(0, 3).map(n => n.content), ['甲改', '乙改', '桌面']);
  next.clearRecovery('main', null, last, data);
  assert.equal(restart().recoveryCandidate(data).notes[2].content, '桌面');
});

test('旧编辑副本清理前中断，即使重启后编号和令牌相同也不会回放', t => {
  const { token, store, data, full, edit, restart } = fixture(t);
  const one = store.captureDraftEdit(token, { id: 'n0', content: '旧工作区' });
  const stale = fs.readFileSync(edit);
  store.clearRecovery('main', null, one, data);
  fs.writeFileSync(edit, stale);
  const next = restart();
  assert.equal(next.recoveryCandidate(data), null);
  assert.equal(next.captureRecovery('main', data), token);
  fs.writeFileSync(edit, stale);
  assert.equal(restart().recoveryCandidate(data).notes[0].content, '原文');
  fs.writeFileSync(full, JSON.stringify({version:1,main:{token,data},notes:{}}));
  assert.equal(restart().recoveryCandidate(data).notes[0].content, '原文');
});

test('单张写入和整份回退都失败时保留上一笔，恢复后可重试', t => {
  const { token, store, data, full, edit, restart } = fixture(t);
  const good = store.captureDraftEdit(token, { id: 'n0', content: '可恢复' });
  const rename = fs.renameSync;
  t.mock.method(fs, 'renameSync', (src, target) => {
    if (target === edit || target === full) throw Object.assign(new Error('disk full'), { code: 'ENOSPC' });
    return rename(src, target);
  });
  t.mock.method(console, 'warn', () => {});
  t.mock.method(console, 'error', () => {});
  assert.equal(store.captureDraftEdit(good, { id: 'n0', content: '重试' }), false);
  assert.equal(store.captureRecovery('main', data), false);
  assert.equal(restart().recoveryCandidate(data).notes[0].content, '可恢复');
  assert.equal(store.recoveryCandidate(data).notes[0].content, '可恢复');
  t.mock.restoreAll();
  assert.ok(store.captureDraftEdit(good, { id: 'n0', content: '重试' }) > good);
  assert.equal(restart().recoveryCandidate(data).notes[0].content, '重试');
});

test('单张草稿损坏、错位或改写钉窗时拒绝覆盖，修好后能重新读取', t => {
  const { token, store, data, edit, restart } = fixture(t);
  store.captureDraftEdit(token, { id: 'n0', content: '最新内容' });
  const original = fs.readFileSync(edit);
  const valid = JSON.parse(original);
  t.mock.method(console, 'error', () => {});
  for (const raw of ['{', JSON.stringify({...valid,index:1}), JSON.stringify({...valid,token}),
    JSON.stringify({...valid,index:2,note:{id:'n2'}}), JSON.stringify({...valid,note:{id:'n0',content:{}}})]) {
    fs.writeFileSync(edit, raw);
    const next = restart();
    assert.equal(next.recoveryCandidate(data), null);
    assert.ok(next.isDataLocked());
    assert.ok(next.hasPendingDraft());
    assert.equal(next.writeData(data), false);
    assert.equal(next.captureRecovery('main', data), false);
    assert.equal(fs.readFileSync(edit, 'utf8'), raw);
    fs.writeFileSync(edit, original);
    assert.equal(next.recoveryCandidate(data).notes[0].content, '最新内容');
    assert.equal(next.isDataLocked(), false);
  }
});

test('无法保留损坏草稿时继续锁定，重试成功才解除保护', t => {
  const { token, store, data, edit, full, restart } = fixture(t);
  store.captureDraftEdit(token, { id: 'n0', content: '待恢复' });
  fs.writeFileSync(edit, 'broken');
  const next = restart();
  t.mock.method(console, 'error', () => {});
  assert.equal(next.hasPendingDraft(), true);
  const blank = {version:1, main:null, notes:{}};
  const rename = fs.renameSync;
  t.mock.method(fs, 'renameSync', (from, to) => {
    if (from === edit) throw new Error('busy');
    return rename(from, to);
  });
  assert.equal(next.writeRecovery(blank), false);
  assert.ok(next.isDataLocked());
  assert.ok(fs.existsSync(full));
  assert.equal(fs.readFileSync(edit, 'utf8'), 'broken');
  t.mock.restoreAll();
  assert.ok(next.writeRecovery(blank));
  assert.equal(next.isDataLocked(), false);
  assert.equal(restart().hasPendingDraft(), false);
});

test('小型工作区仍只写旧格式，旧版未完成草稿也可继续编辑', t => {
  const { token, store, data, edit, full, restart } = fixture(t, 3);
  assert.ok(store.captureDraftEdit(token, { id: 'n0', content: '小工作区' }));
  assert.equal(fs.existsSync(edit), false);
  assert.equal(JSON.parse(fs.readFileSync(full)).main.data.notes[0].content, '小工作区');
  fs.writeFileSync(full, JSON.stringify({version:1,main:{token,data},notes:{}}));
  assert.ok(restart().captureDraftEdit(token, { id: 'n1', content: '继续' }));
  assert.equal(restart().recoveryCandidate(data).notes[1].content, '继续');
});
