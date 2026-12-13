'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const createDetachedSave = require('../renderer/core/detached-save.js');

function fixture() {
  let token = 0;
  const writes = [];
  const results = [];
  const saves = createDetachedSave({
    capture: () => ++token,
    write: draft => new Promise(resolve => writes.push({ draft, resolve })),
    report: ok => results.push(ok)
  });
  return { ...saves, close: () => saves.flush({ closing: true }), writes, results };
}

test('干净窗口不写，连续输入只提交最后一份草稿，关窗复用自动保存', async () => {
  const s = fixture();
  assert.equal(await s.close(), true);
  s.changed();
  s.changed();
  const auto = s.flush();
  const closing = s.close();
  assert.deepEqual(s.writes.map(w => w.draft), [2]);
  s.writes[0].resolve(true);
  assert.deepEqual(await Promise.all([auto, closing]), [true, true]);
  assert.equal(await s.close(), true);
  assert.equal(s.writes.length, 1);
  assert.deepEqual(s.results, [true]);
});

test('关窗等待期间继续编辑，旧失败不覆盖新结果，补写最后一版', async () => {
  const s = fixture();
  s.changed();
  const auto = s.flush();
  const closing = s.close();
  s.changed();
  s.changed();
  s.writes[0].resolve(false);
  assert.equal(await auto, false);
  assert.deepEqual(s.writes.map(w => w.draft), [1, 3]);
  assert.deepEqual(s.results, []);
  s.writes[1].resolve(true);
  assert.equal(await closing, true);
  assert.deepEqual(s.results, [true]);
});

test('迟到的旧成功不清除新失败，重试复用原草稿', async () => {
  const s = fixture();
  s.changed();
  const old = s.flush();
  s.changed();
  const newer = s.flush();
  s.writes[1].resolve(false);
  assert.equal(await newer, false);
  s.writes[0].resolve(true);
  assert.equal(await old, false);
  assert.deepEqual(s.results, [false]);
  const retry = s.flush();
  s.writes[2].resolve(true);
  assert.equal(await retry, true);
  assert.deepEqual(s.writes.map(w => w.draft), [1, 2, 2]);
  assert.deepEqual(s.results, [false, true]);
});

test('关窗超时后再次请求可独立完成，旧应答不能触发补写或清除警告', async () => {
  const s = fixture();
  s.changed();
  const expired = s.close();
  const retry = s.close();
  s.writes[1].resolve(false);
  assert.equal(await retry, false);
  s.writes[0].resolve(true);
  assert.equal(await expired, false);
  assert.deepEqual(s.results, [false]);
  assert.equal(s.writes.length, 2);
});

test('恢复草稿不可写仍尝试正式存档，通信异常时保留待保存状态', async t => {
  t.mock.method(console, 'error', () => {});
  const results = [];
  let attempts = 0;
  const s = createDetachedSave({
    capture() { throw new Error('draft unavailable'); },
    write(token) {
      attempts++;
      assert.equal(token, false);
      if (attempts === 1) throw new Error('IPC failed');
      return true;
    },
    report: ok => results.push(ok)
  });
  s.changed();
  assert.equal(await s.flush({ closing: true }), false);
  assert.equal(await s.flush(), true);
  assert.deepEqual(results, [false, true]);
});
