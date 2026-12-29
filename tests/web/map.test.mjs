import test from 'node:test';
import assert from 'node:assert/strict';
import { snap, step, outcome, describe, findCurve, stackLabels } from '../../web/js/map.js';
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
  assert.match(a, /arrives.*fails at 37\.0 °C, less than 0\.1 °C warmer/); assert.doesNotMatch(a, /0\.0 °C/);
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
test('rounded gaps never claim "more than": 0.97 reads as about 1.0, not more than 1.0', () => {
  const m = { meta: { t_min_c: 33, t_max_c: 45 }, loss_pct: [14], k_block_pct: [0], mechanisms: ['all'],
    curves: [{ mechanism: 'all', k_block_pct: 0, failure_temp_c: [37.03], status: ['ok'] }] };
  const c = findCurve(m, 'all', 0);
  const f = describe(outcome(m, c, 14, 38), 38, m);
  assert.match(f, /fails at 37\.0 °C\. Cooling by about 1\.0 °C/); assert.doesNotMatch(f, /more than 1\.0/);
  const a = describe(outcome(m, c, 14, 36), 36, m);
  assert.match(a, /arrives\. This nerve fails at 37\.0 °C, 1\.0 °C warmer/);
});
test('float noise: equal to the failure temperature fails, and reads as exactly at it', () => {
  const m = { meta: { t_min_c: 33, t_max_c: 45 }, loss_pct: [12], k_block_pct: [0], mechanisms: ['all'],
    curves: [{ mechanism: 'all', k_block_pct: 0, failure_temp_c: [37.3], status: ['ok'] }] };
  const c = findCurve(m, 'all', 0);
  for (const t of [37.29999999999999, 37.3, 37.300000000000061]) {
    assert.equal(outcome(m, c, 12, t).arrives, false, String(t));
    assert.match(describe(outcome(m, c, 12, t), t, m), /exactly at that temperature/, String(t));
  }
});
test('an "ok" row with no failure temperature gives no result, not "fails at 0.0 °C"', () => {
  const m = { meta: { t_min_c: 33, t_max_c: 45 }, loss_pct: [12], k_block_pct: [0], mechanisms: ['all'],
    curves: [{ mechanism: 'all', k_block_pct: 0, failure_temp_c: [null], status: ['ok'] }] };
  assert.equal(outcome(m, findCurve(m, 'all', 0), 12, 37), null);
  assert.equal(describe(null, 37, m), 'No result for this setting.');
});

test('failure temperatures and margins are shown to 0.1 °C; comparisons keep full precision', () => {
  const m = { meta: { t_min_c: 33, t_max_c: 45 }, loss_pct: [13], k_block_pct: [0], mechanisms: ['all'],
    curves: [{ mechanism: 'all', k_block_pct: 0, failure_temp_c: [37.587], status: ['ok'] }] };
  const c = findCurve(m, 'all', 0);
  assert.match(describe(outcome(m, c, 13, 37), 37, m), /This nerve fails at 37\.6 °C, 0\.6 °C warmer than now\./);
  assert.doesNotMatch(describe(outcome(m, c, 13, 37), 37, m), /37\.59|0\.59/);
  // 37.587 still decides by full precision: 37.58 arrives, 37.59 fails, though both would read 37.6
  assert.equal(outcome(m, c, 13, 37.58).arrives, true);
  assert.equal(outcome(m, c, 13, 37.59).arrives, false);
  assert.match(describe(outcome(m, c, 13, 38), 38, m), /fails at 37\.6 °C\. Cooling by about 0\.4 °C/);
});
test('curve labels are stacked at least 14 px apart and kept inside the plot', () => {
  const ys = stackLabels([100, 105, 108, 300], 14, 20, 220);
  assert.deepEqual(ys.slice(0, 3), [100, 114, 128]);
  assert.equal(ys[3], 220);
  const crowded = stackLabels([215, 218, 219], 14, 20, 220);
  const sorted = [...crowded].sort((a, b) => a - b);
  for (let i = 1; i < sorted.length; i++) assert.ok(sorted[i] - sorted[i - 1] >= 14);
  assert.ok(Math.max(...crowded) <= 220 && Math.min(...crowded) >= 20);
});
