import test from 'node:test';
import assert from 'node:assert/strict';
import { snap, step, outcome, describe, findCurve, tempTicks, labelIndex, youLabelPos } from '../../web/js/map.js';
const map = { meta:{t_min_c:35,t_max_c:41}, loss_pct:[0,10,20],
  curves:[{mechanism:'all',k_block_pct:0,failure_temp_c:[null,37.5,null],status:['conducts_to_max','ok','fails_at_min']}] };
const c = findCurve(map,'all',0);
test('snap ties go low', () => { assert.equal(snap(5,[0,10,20]),0); assert.equal(snap(5.1,[0,10,20]),10); assert.equal(snap(99,[0,10]),10); });
test('step clamps', () => { assert.equal(step(0,[0,10],-1),0); assert.equal(step(0,[0,10],1),10); });
test('equal temperature fails', () => { assert.equal(outcome(map,c,10,37.5).arrives,false); assert.equal(outcome(map,c,10,37.4).arrives,true); });
test('status overrides', () => { assert.equal(outcome(map,c,0,41).arrives,true); assert.equal(outcome(map,c,20,35).arrives,false); });
test('describe says arrives/fails in words', () => {
  assert.match(describe(outcome(map,c,10,37),37,map), /arrives.*0\.5 °C warmer/);
  assert.match(describe(outcome(map,c,0,36),36,map), /more than 5\.0 °C warmer/);
  assert.match(describe(outcome(map,c,20,36),36,map), /fails even at 35\.0/);
  assert.match(describe(outcome(map,c,10,38),38,map), /more than 0\.5 °C/);
});
test('missing curve', () => assert.equal(findCurve(map,'k_channels',0), null));

test('small margins never show 0.0 (review item 4)', () => {
  const m = { meta:{t_min_c:33,t_max_c:45}, loss_pct:[12], curves:[{mechanism:'all',k_block_pct:0,failure_temp_c:[37.04],status:['ok']}] };
  const cc = m.curves[0];
  const a = describe(outcome(m,cc,12,37),37,m);
  assert.match(a, /arrives.*fails at 37\.04 °C, less than 0\.1 °C warmer/); assert.doesNotMatch(a, /0\.0 °C/);
  const f = describe(outcome(m,cc,12,37.1),37.1,m);
  assert.match(f, /fails.*less than 0\.1 °C above/); assert.doesNotMatch(f, /exactly/);
  const m2 = structuredClone(m); m2.curves[0].failure_temp_c = [37];
  assert.match(describe(outcome(m2,m2.curves[0],12,37),37,m2), /exactly at that temperature/);
});
test('wording at the tested limits (review item 4)', () => {
  const m = { meta:{t_min_c:33,t_max_c:45}, loss_pct:[0,20], curves:[{mechanism:'all',k_block_pct:0,failure_temp_c:[null,null],status:['conducts_to_max','fails_at_min']}] };
  const c0 = m.curves[0];
  const top = describe(outcome(m,c0,0,45),45,m);
  assert.match(top, /cannot say how much more warming/); assert.doesNotMatch(top, /0\.0/);
  const bottom = describe(outcome(m,c0,20,33),33,m);
  assert.match(bottom, /cannot say how much cooling/); assert.doesNotMatch(bottom, /0\.0/);
});

test('temperature axis labels 37 for the 33-45 range', () => {
  assert.deepEqual(tempTicks(33, 45), [33, 35, 37, 39, 41, 43, 45]);
  assert.ok(tempTicks(35, 41).includes(37));
});
test('curve labels sit at different points along the curves', () => {
  const at = [0, 25, 50].map(k => labelIndex(15, k, [0, 25, 50]));
  assert.equal(new Set(at).size, 3);
  assert.ok(at.every(i => i > 0 && i < 14));
  assert.equal(labelIndex(1, 50, [0, 25, 50]), 0);
});
test('"You are here" stays inside the plot and off the region labels', () => {
  // viewBox 360 x 260, plot from x 46..348 and y 14..220; a 12px label is about 10 units tall
  for (const arrives of [true, false]) for (const cx of [46, 120, 150, 200, 300, 348]) for (const cy of [14, 20, 100, 212, 220]) {
    const p = youLabelPos(cx, cy, arrives), why = JSON.stringify({ arrives, cx, cy, p });
    const [xa, xb] = p.anchor === 'end' ? [p.x - 80, p.x] : [p.x, p.x + 80];
    assert.ok(xa >= 46 && xb <= 348, why);
    assert.ok(p.y - 10 >= 14 && p.y <= 220, why);
    assert.ok(xb < cx || xa > cx, why); // beside the point, never on it
    if (xa < 46 + 90) assert.ok(p.y < 200, 'clear of "Signal arrives": ' + why);       // its top is near 201
    if (xb > 348 - 80) assert.ok(p.y - 10 > 30 || p.y < 14, 'clear of "Signal fails": ' + why); // its bottom is near 30
  }
  assert.equal(youLabelPos(200, 100, true).anchor, 'end');
  assert.equal(youLabelPos(200, 100, false).anchor, 'start');
  assert.equal(youLabelPos(200, 100).y, 91);
});
test('null outcome has its own sentence', () => {
  assert.equal(outcome(map, c, 15, 37), null);
  assert.match(describe(null, 37, map), /No result/);
});
