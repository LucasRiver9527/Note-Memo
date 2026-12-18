const test = require('node:test');
const assert = require('node:assert/strict');
const { createLinkRouter } = require('../renderer/board/link-routing.js');

const card = (x, y) => ({ x, y, width: 160, height: 120 });
test('captions avoid cards, board edges and neighbouring labels across cells without rerouting arrows', () => {
  const a = card(120, 70), b = card(720, 70);
  const route = createLinkRouter([a, b], 900, 420);
  assert.equal(route.reserveLabel(215, 70, 60, 22), false);
  assert.equal(route.reserveLabel(740, 70, 60, 22), false);
  assert.equal(route.reserveLabel(320, 4, 60, 22), false);
  assert.equal(route.reserveLabel(308, 70, 60, 22), true);
  assert.equal(route.reserveLabel(340, 70, 20, 22), false);
  assert.equal(route.reserveLabel(340, 96, 20, 22), true);
  assert.equal(route(a, b, a, a, b, b, false, 0), null);
});

function connect(a, b, cards, reciprocal = false, width = 900, height = 900) {
  const route = createLinkRouter([a, ...cards, b].values(), width, height);
  return route(a, b, a, a, b, b, reciprocal, 0);
}

test('clear curves and fully obstructed routes use the ordinary path', () => {
  const a = card(120, 70), b = card(720, 70);
  assert.equal(connect(a, b, [card(420, 310)]), null);
  assert.equal(connect(a, b, [card(420, 70)], false, 900, 140), null);
});

test('reciprocal links route on opposite sides of an intervening note', () => {
  const a = card(120, 300), b = card(720, 300), c = card(420, 300);
  const forward = connect(a, b, [c], true);
  const reverse = connect(b, a, [c], true);
  assert.ok(forward.label.y < c.y - c.height / 2);
  assert.ok(reverse.label.y > c.y + c.height / 2);
  assert.equal(forward.tangent.y, 1);
  assert.equal(reverse.tangent.y, -1);
});

test('vertical links can fall back to the only clear side', () => {
  const a = card(88, 100), b = card(88, 700), c = card(88, 390);
  const path = connect(a, b, [c]);
  assert.ok(path.label.x > c.x + c.width / 2);
  assert.equal(path.end.x, b.x + b.width / 2);
  assert.equal(path.tangent.x, -1);
});

test('large board queries and oversized obstacles still participate in routing', () => {
  const a = card(100, 300), b = card(32000100, 300);
  const middle = { ...card(16000100, 300), width: 20000000 };
  assert.ok(connect(a, b, [middle], false, 32000300).label.y < 240);
  assert.equal(connect(a, card(620, 300), [{ ...middle, x: 360, height: 10000 }]), null);
});
