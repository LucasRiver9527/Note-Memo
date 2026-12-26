const test=require('node:test');
const assert=require('node:assert/strict');
const {plan,blocked,resolve}=require('../renderer/board/fine-layout');
const src=[{x:20,y:50,w:90,h:70},{x:130,y:140,w:60,h:60},{x:360,y:410,w:100,h:90}].map(Object.freeze);
test('按选区外框对齐，预览不写回输入',()=>{
 for(const [op,axis,size,ratio,value] of [
  ['left','x','w',0,20],['right','x','w',1,460],['center','x','w',.5,240],
  ['top','y','h',0,50],['bottom','y','h',1,500],['middle','y','h',.5,275]
 ])for (const item of plan(src,op))assert.equal(item[axis]+ratio*item[size],value);
});
test('统一到最大宽高和等间距，位置排序不改变输入顺序',()=>{
 const list=src.slice().reverse();
 for(const [pos,size,max] of [['x','w',100],['y','h',90]]){
  assert.ok(plan(list,size).every(r=>r[size]===max));
  const [c,b,a]=plan(list,pos);
  assert.equal(b[pos]-a[pos]-a[size],c[pos]-b[pos]-b[size]);
  assert.equal(a[pos],src[0][pos]);
  assert.equal(c[pos],src[2][pos]);
 }
});
test('与未选或隐藏卡片相交及选中项互相重叠时阻止提交',()=>{
 const out=plan(src,'top');
 assert.ok(!blocked(out,[]));
 assert.ok(blocked(out,[{x:150,y:50,w:5,h:10}]));
 assert.ok(blocked([...out,out[0]],[]));
});
test('overlapping rows reflow on the free axis without changing alignment or the fixed obstacles',()=>{
 const row=[{x:12,y:20,w:150,h:160},{x:20,y:220,w:120,h:130},{x:250,y:10,w:120,h:140}].map(Object.freeze);
 const fixed=[{x:210,y:180,w:150,h:150},{x:370,y:10,w:200,h:190}].map(Object.freeze);
 for(const op of ['left','center','right','top','middle','bottom','w','h','x','y']){
   const ideal=plan(row,op),{out}=resolve(row,op,fixed);
   const axis=['left','center','right','x','h'].includes(op)?'x':'y';
   assert.equal(blocked(out,fixed),false,op);
   assert.deepEqual(out.map(r=>[r[axis],r.w,r.h]),ideal.map(r=>[r[axis],r.w,r.h]),op);
   assert.deepEqual(resolve(out,op,fixed).out,out,op);
 }
});
