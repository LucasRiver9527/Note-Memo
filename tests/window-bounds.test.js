const test = require('node:test');
const assert = require('node:assert/strict');
const { resolveWindowBounds } = require('../window-bounds.js');

const primary = {
  bounds: { x: 0, y: 0, width: 1920, height: 1080 },
  workArea: { x: 0, y: 40, width: 1920, height: 1040 }
};

test('window restore keeps reachable positions on each matched side of the primary display', () => {
  for (const [x, y] of [[-1280, 32], [1920, 32], [400, -900]]) {
    const secondary = { bounds: { x, y, width: 1280, height: 900 } };
    secondary.workArea = { ...secondary.bounds, height: 860 };
    const requested = { x: x + 50, y: y + 30, width: 920, height: 580 };
    const screen = {
      getPrimaryDisplay: () => primary,
      getDisplayMatching: (rect) => {
        assert.deepEqual(rect, requested);
        return secondary;
      }
    };
    assert.deepEqual(resolveWindowBounds(screen, requested), requested);
  }
});

test('window restore uses the matched work area origin and keeps a partially visible window accessible', () => {
  const secondary = {
    bounds: { x: -1440, y: -100, width: 1440, height: 900 },
    workArea: { x: -1390, y: -60, width: 1390, height: 860 }
  };
  const screen = { getPrimaryDisplay: () => primary, getDisplayMatching: () => secondary };
  assert.deepEqual(resolveWindowBounds(screen, { x: -1600, y: -300, width: 1300, height: 900 }),
    { x: -1390, y: -60, width: 1300, height: 860 });
});

test('window restore centers a disconnected window on the primary work area', () => {
  const screen = { getPrimaryDisplay: () => primary, getDisplayMatching: () => primary };
  assert.deepEqual(resolveWindowBounds(screen, { x: -1280, y: 100, width: 880, height: 580 }),
    { x: 520, y: 270, width: 880, height: 580 });
});

test('window restore handles missing or invalid saved coordinates without calling display matching', () => {
  const screen = { getPrimaryDisplay: () => primary, getDisplayMatching: () => assert.fail('invalid position') };
  assert.deepEqual(resolveWindowBounds(screen), { x: 420, y: 200, width: 1080, height: 720 });
  assert.deepEqual(resolveWindowBounds(screen, { x: NaN, y: 100, width: 700, height: 500 }),
    { x: 610, y: 310, width: 700, height: 500 });
});

const { noteFrame, createNoteRoll, ROLL_HEIGHT } = require('../main/windows/note-roll.js');
const { SNAP_INSET } = require('../desktop-snap.js');

test('opening a rolled note stays on the monitor containing its header, including a stacked display', () => {
  const upper = {
    scaleFactor: 1.25, bounds: { x:-160, y:-900, width:1600, height:900 },
    workArea: { x:-160, y:-900, width:1600, height:860 }
  };
  const screen = {
    getPrimaryDisplay: () => primary,
    getDisplayMatching: rect => rect.y + rect.height / 2 < 0 ? upper : primary
  };
  const bottom = -40 - SNAP_INSET;
  const saved = { x:200, y:bottom-ROLL_HEIGHT, width:310, height:380, rolled:true };
  const expanded = noteFrame(screen, saved, false);
  assert.deepEqual(expanded.visible, { x:200, y:bottom-380, width:310, height:380 });
  assert.deepEqual(noteFrame(screen, expanded.saved, true).saved, saved);
});

test('a rolled note from a disconnected display stays reachable and retains its expanded dimensions', () => {
  const screen = { getPrimaryDisplay: () => primary, getDisplayMatching: () => primary };
  const saved = {x:-1400,y:120,width:360,height:410,rolled:true};
  const next = noteFrame(screen, saved, true);
  assert.deepEqual(next.visible,{x:780,y:538,width:360,height:ROLL_HEIGHT});
  assert.deepEqual(next.saved,{...saved,x:780,y:538});
  assert.deepEqual(noteFrame(screen,next.saved,false).visible,{x:780,y:538,width:360,height:410});
});

test('legacy layout, manual resize, movement while rolled and fractional display rounding stay independent', () => {
  const screen = { getPrimaryDisplay: () => primary, getDisplayMatching: () => primary };
  const roll = createNoteRoll(screen);
  let box;
  const win = {
    webContents:{send(){}}, isDestroyed:()=>false, isMinimized:()=>false, isMaximized:()=>false,
    setResizable(){}, setMinimumSize(){},
    setBounds(b){box={x:b.x-1,y:b.y-1,width:b.width+1,height:b.height+1};},
    getNormalBounds(){return {...box,width:box.width+1,height:box.height+1};},
    getContentBounds(){return {...box};}
  };
  const legacy = {x:157,y:131,width:351,height:245};
  roll.restore(win,legacy);
  for (let cycle=0; cycle<6; cycle++) {
    roll.toggle(win);
    assert.deepEqual(roll.capture(win),{...legacy,rolled:true});
    roll.toggle(win);
    assert.deepEqual(roll.capture(win),legacy);
  }
  box.width=402;box.height=312;
  roll.toggle(win);
  box.x=380;box.y=240;
  assert.deepEqual(roll.capture(win),{x:380,y:240,width:402,height:312,rolled:true});
  roll.toggle(win);
  assert.deepEqual(roll.capture(win),{x:380,y:240,width:402,height:312});
});

test('a reachable rolled strip stays against the work area when display scaling and native minimums differ', () => {
  const display = {bounds:{x:0,y:0,width:1638,height:1024},workArea:{x:0,y:0,width:2048,height:1223}};
  const screen = {getPrimaryDisplay:()=>display,getDisplayMatching:()=>display};
  const saved = {x:1692,y:1164,width:348,height:257,rolled:true};
  assert.deepEqual(noteFrame(screen,saved,true).saved,saved);
  assert.deepEqual(noteFrame(screen,saved,false).visible,{x:1692,y:958,width:348,height:257});
});
