'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { dayKey, plan, group } = require('../renderer/editors/task-agenda');

const now = +new Date(2026, 11, 31, 20);
const task = plannedDay => ({text:'整理照片',plannedDay});
const list = items => ({items,note:{}});
const dated = (time,items,enabled=true) => ({items,includeReminder:true,note:{reminder:{time,enabled}}});
const agenda = (entries,when='all',kind='all') => group(entries,when,kind,now);

test('按本地日历跨年，计划日期到当日结束才算逾期，旧清单没有日期',()=>{
  assert.equal(dayKey(now,1),'2027-01-01');
  assert.equal(plan(task('2026-02-30')),'');
  assert.equal(plan(task('2026-01-01" autofocus')),'');
  const rows=[list([task(),task('2027-01-02'),task('2026-12-30'),task('2026-12-31'),task('2027-01-01'),{done:true}])];
  assert.deepEqual([...agenda(rows).keys()],['late','today','tomorrow','later','undated','done']);
  assert.deepEqual([...agenda(rows,'future').keys()],['tomorrow','later']);
  assert.equal([...agenda(rows,'tomorrowFirst').keys()][0],'tomorrow');
  assert.equal(agenda(rows,'done').get('done').length,1);
});

test('同一张清单只标一次铃铛，最后一个勾选后提醒保留，筛选不改存档',()=>{
  const row=dated(now+3600000,[task(),task()]);
  const original=structuredClone(row);
  assert.deepEqual(agenda([row]).get('today').map(r=>r.bell),[true,false]);
  assert.equal(agenda([row],'all','reminders').get('today').length,1);
  assert.ok(agenda([row],'all','tasks').get('today').every(r=>r.item && !r.bell));
  assert.deepEqual(row,original);
  row.items.forEach(it=>it.done=true);
  const result=agenda([row]);
  assert.equal(result.get('done').length,2);
  assert.equal(result.get('today')[0].item,undefined);
  assert.equal(row.note.reminder.enabled,true);
});

test('独立计划不挪动不同日期的提醒，已暂停的重复提醒不算逾期',()=>{
  const early=dated(now-1000,[task('2027-01-01')]);
  const paused=dated(now-60000,[],false);
  const result=agenda([early,paused]);
  assert.equal(result.get('late')[0].note,early.note);
  assert.equal(result.get('tomorrow')[0].item,early.items[0]);
  assert.equal(result.get('undated')[0].note,paused.note);
  assert.equal(agenda([paused],'late').size,0);
  const later=dated(+new Date(2027,0,8,14),[task('2027-01-05')]);
  assert.deepEqual(agenda([later]).get('later').map(row=>[row.day,!!row.bell]),
    [['2027-01-05',false],['2027-01-08',true]]);
});
