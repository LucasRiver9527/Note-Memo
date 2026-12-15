const test = require('node:test');
const assert = require('node:assert/strict');
const {next,matches} = require('../shared/recurrence');
const at = (month,day,hour=9) => new Date(2028,month-1,day,hour);
const iso = (...args) => at(...args).toISOString();
test('monthly clamps to February without changing March anchor',()=>{
  const r={repeat:'monthly',anchor:iso(1,31)};
  assert.equal(next(r,+at(1,31)),iso(2,29));
  assert.equal(next(r,+at(2,29)),iso(3,31));
  assert.equal(next(r,+new Date(2029,0,31,10)),new Date(2029,1,28,9).toISOString());
});
test('missed, paused, delayed and skipped cycles return to original calendar',()=>{
  const anchor=iso(1,1);
  assert.equal(next({repeat:'daily',anchor},+at(7,10,13)),iso(7,11));
  assert.equal(next({repeat:'weekdays',anchor},+at(1,1)-1),iso(1,3));
  assert.equal(next({repeat:'weekly',days:10,anchor},+at(1,3)),iso(1,5));
  assert.equal(next({repeat:'interval',every:5,anchor},+at(1,16)),iso(1,21));
  assert.equal(next({repeat:'interval',every:0,anchor},Date.now()),null);
  assert.equal(next({time:anchor},Date.now()),null);
});
test('open items have disjoint time buckets, completed items only appear in done/all',()=>{
  const modes=['today','late','future','done'];
  const check=(time,done=false)=>modes.filter(m=>matches(m,{reminder:{enabled:true,time}},done,+at(1,1)));
  assert.deepEqual(check(iso(1,1,8)),['late']);
  assert.deepEqual(check(iso(1,1,12)),['today']);
  assert.deepEqual(check(iso(1,2,0)),['future']);
  assert.deepEqual(check(iso(1,1,8),true),['done']);
});
