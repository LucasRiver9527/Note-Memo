const { test } = require('node:test');
const assert = require('node:assert/strict');
const { items, recognize, lineCount } = require('../renderer/editors/task-text');
const { plan, canPlan, dayKey, group } = require('../renderer/editors/task-agenda');

test('划词按行拆分，保留数字、重复项、已勾状态和普通标点', () => {
  const raw = '  1. 第一条\r\n- [x] 完成\r\n\r\n☐待办\n•带伞\n（五） 第五项\n六、买水\n-2℃\n1.25 升\n买水';
  const fields = items(raw);
  assert.equal(lineCount(raw), fields.length);
  assert.deepEqual(fields.map(row => row.text),['第一条','完成','待办','带伞','第五项','买水','-2℃','1.25 升','买水']);
  assert.deepEqual(fields.filter(row => row.done), [{text:'完成', done:true}]);
  assert.deepEqual(items('只选一行'), [{text:'只选一行', done:false}]);
  assert.deepEqual(items('  \n\t'), []);
});

test('只识别完整链接和明显列表，段落、代码、表格和可疑地址保持普通粘贴', () => {
  for (const text of ['- [x] 订票','买水\n带伞','1. 订票\n2. 取票','- [ ] a\n- [x] b','· 上午\n· 下午','☐甲\n☑乙']) {
    assert.equal(recognize(text),'list',text);
  }
  for (const text of ['一条普通句子','第一个自然段。\n第二个自然段。','标题：\n去湖边','写下\n\n一段文字',
    'https://','javascript:alert(1)','https://user:pw@example.invalid','看这里 https://example.invalid/',
    '甲\t乙\n丙\t丁','- 明天\n会议时间待定','{\n  a: 0\n}','[[img:n1]]\n标题','x'.repeat(8200)+'\ny']) {
    assert.equal(recognize(text),'',text.slice(0,30));
  }
  assert.equal(recognize(' https://example.invalid/镜头?x=1&y=2\n'),'link');
  assert.equal(recognize('www.example.invalid/trip'),'link');
});

test('明确清除安排后不再继承同一张便签的提醒，原有未填计划的条目保持兼容', () => {
  const now = new Date(2026,11,31,18);
  const reminder = {enabled:true, time:new Date(2027,0,1,9).toISOString(), repeat:'daily'};
  const scheduled = {text:'A',plannedDay:'2026-12-31'};
  assert.equal(canPlan(scheduled,'2026-12-31',reminder),false);
  assert.equal(canPlan(scheduled,'2027-02-29',reminder),false);
  assert.equal(canPlan(scheduled,'',reminder),true);
  assert.equal(canPlan({},'',reminder),true);
  assert.equal(canPlan({},'',null),false);
  assert.equal(canPlan({plannedDay:''},'',reminder),false);
  const row = {note:{reminder},items:[{text:'A', plannedDay:''},{text:'B'}],includeReminder:true};
  const copy = structuredClone(row);
  const periods = group([row],'all','all',now);
  assert.equal(periods.get('undated')[0].item.text,'A');
  assert.equal(periods.get('tomorrow')[0].item.text,'B');
  assert.equal(periods.get('tomorrow')[0].bell,true);
  assert.deepEqual(row,copy);
  row.items.pop();
  assert.equal(group([row],'all','all',now).get('tomorrow')[0].item,undefined);
});

test('本地日历跨午夜、夏令时和闰日不按固定 24 小时或 UTC 偏移推算', () => {
  const previous = process.env.TZ;
  try {
    for (const tz of ['Asia/Shanghai','America/New_York','Pacific/Auckland']) {
      process.env.TZ = tz;
      assert.equal(dayKey(new Date(2026,11,31,23,59),1),'2027-01-01');
      assert.equal(dayKey(new Date(2026,2,8,0,1)),'2026-03-08');
      assert.equal(dayKey(new Date(2026,2,8,23,59),-1),'2026-03-07');
      assert.equal(dayKey(new Date(2026,10,1,0,1),1),'2026-11-02');
      assert.equal(plan({plannedDay:'2028-02-29'}),'2028-02-29');
      assert.equal(plan({plannedDay:'2028-02-30'}),'');
    }
  } finally {
    if (previous == null) delete process.env.TZ;
    else process.env.TZ = previous;
  }
});
