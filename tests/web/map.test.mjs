import test from 'node:test';
import assert from 'node:assert/strict';
import { snap, step, outcome, describe, findCurve, stackLabels, crossLoss, bandRange, takeaway, gapLabel, fmt, segHitsBox, segBoxDist, cost, curveLabel, statusRuns, edgeRunText, MAP_ERROR_TEXT, MAP_IMPACT_TEXT, K_NOTE } from '../../web/js/map.js';
import { readFile } from 'node:fs/promises';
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
  assert.match(a, /arrives, but only just: it fails less than 0\.1\u00a0°C warmer/); assert.doesNotMatch(a, /0\.0 °C|37\.0/);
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
  assert.equal(describe(null, 37, m), 'The map has no result for this exact setting.');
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

const real = async () => JSON.parse(await readFile(new URL('../../web/data/failure_map.json', import.meta.url), 'utf8'));

test('no "arrives" sentence names a failure temperature equal (to 0.1 °C) to the current one', async () => {
  const m = await real();
  let n = 0;
  for (const c of m.curves) for (const l of m.loss_pct) for (const t of m.temps_c) {
    const o = outcome(m, c, l, t);
    if (!o || !o.arrives) continue;
    const msg = describe(o, t, m); n++;
    const hit = msg.match(/fails at (\d+\.\d) °C/);
    if (hit) assert.notEqual(hit[1], fmt(t), JSON.stringify({ c: [c.mechanism, c.k_block_pct], l, t, msg }));
  }
  assert.ok(n > 0);
});

test('37/38 °C crossing is interpolated from the curve and moves with the curve', async () => {
  const m = await real();
  const c = findCurve(m, 'all', 0);
  const r = bandRange(m, c);
  const i = m.loss_pct.findIndex((_, j) => c.status[j] === 'ok' && c.status[j + 1] === 'ok' && c.failure_temp_c[j] >= 38 && c.failure_temp_c[j + 1] < 38);
  const [a, b] = [c.failure_temp_c[i], c.failure_temp_c[i + 1]];
  assert.ok(Math.abs(r.lo - (m.loss_pct[i] + (a - 38) / (a - b))) < 1e-9);
  assert.ok(r.lo < r.hi);
  const r50 = bandRange(m, findCurve(m, 'all', 50));
  if (r50) assert.notDeepEqual(r50, r);
  // a curve that never crosses gives no bracket
  const flat = { ...c, failure_temp_c: c.failure_temp_c.map(() => 40), status: c.status.map(() => 'ok') };
  assert.equal(crossLoss(m, flat, 38), null);
  assert.equal(bandRange(m, flat), null);
  assert.equal(bandRange(m, null), null);
});

test('takeaway is computed from the default curve', async () => {
  const m = await real();
  const r = bandRange(m, findCurve(m, 'all', Math.min(...m.k_block_pct)));
  assert.equal(takeaway(m), `In our model, near ${Math.round((r.lo + r.hi) / 2)}% damage, one degree decides.`);
  const none = { ...m, curves: [] };
  assert.doesNotMatch(takeaway(none), /\d/);
  assert.match(takeaway(none), /^In our model, /); // the qualifier stays when there is no number
});

test('gap label for the dashed line', () => {
  assert.equal(gapLabel(0.587), '+0.6\u00a0°C');
  assert.equal(gapLabel(-0.4), '\u22120.4\u00a0°C');
  assert.equal(gapLabel(0.04), '+<0.1\u00a0°C');
});

test('label collision helpers', () => {
  const box = { x0: 0, y0: 0, x1: 10, y1: 10 };
  assert.equal(segHitsBox({ x0: -5, y0: 5, x1: 15, y1: 5 }, box), true);
  assert.equal(segHitsBox({ x0: -5, y0: 20, x1: 15, y1: 20 }, box), false);
  const obs = { boxes: [{ x0: 20, y0: 0, x1: 30, y1: 10, w: 10 }], segs: [{ x0: 0, y0: 15, x1: 10, y1: 15, w: 100 }] };
  assert.equal(cost(box, obs, 0), 0);
  assert.equal(cost(box, obs, 12), 100); // the bold curve within 12 px counts
  assert.equal(cost(box, { boxes: [], segs: [{ x0: 20, y0: 20, x1: 30, y1: 30, w: 100 }] }, 12), 0); // 14 px away, diagonally
  assert.ok(Math.abs(segBoxDist({ x0: 20, y0: 20, x1: 30, y1: 20 }, box) - Math.hypot(10, 10)) < 1e-9);
  assert.equal(cost({ x0: 25, y0: 0, x1: 35, y1: 5 }, obs, 0), 10);
});

test('curve labels name potassium channels, never a bare "% block"', () => {
  assert.deepEqual(curveLabel(0), ['no K\u207a block']);
  assert.deepEqual(curveLabel(25), ['K\u207a 25% blocked']);
  // Narrow chart: one short line each, and the line under the plot says what K⁺ stands for.
  assert.deepEqual(curveLabel(50, true), ['K\u207a 50%']);
  assert.deepEqual(curveLabel(0, true), ['no block']);
  assert.match(K_NOTE, /^K\u207a = share of potassium channels blocked/);
});

test('edge-mark runs: two or more adjacent columns, worded from the tested range', () => {
  const c = { status: ['conducts_to_max', 'conducts_to_max', 'ok', 'conducts_to_max', 'ok', 'fails_at_min', 'fails_at_min', 'fails_at_min'] };
  assert.deepEqual(statusRuns(c, 'conducts_to_max'), [{ from: 0, to: 1 }]);
  assert.deepEqual(statusRuns(c, 'fails_at_min'), [{ from: 5, to: 7 }]);
  assert.deepEqual(statusRuns({ status: ['ok', 'ok'] }, 'fails_at_min'), []);
  assert.equal(edgeRunText('conducts_to_max', { t_min_c: 33, t_max_c: 45 }), 'Arrives even at 45\u00a0°C');
  assert.equal(edgeRunText('fails_at_min', { t_min_c: 33, t_max_c: 45 }), 'Fails even at 33\u00a0°C');
});

test('map wording: "model nerve", not "you", and the agreed error text', async () => {
  const src = await readFile(new URL('../../web/js/map.js', import.meta.url), 'utf8');
  assert.doesNotMatch(src, /You are here|your nerve/);
  assert.match(src, /Model nerve/);
  assert.match(src, /move the model nerve/);
  assert.equal(MAP_ERROR_TEXT, 'We couldn\u2019t load the failure map. Try again. If that doesn\u2019t help, check your connection.');
});

test('map: impact lead first, then the takeaway, the caveat, and only then the instructions', async () => {
  const src = await readFile(new URL('../../web/js/map.js', import.meta.url), 'utf8');
  assert.equal(MAP_IMPACT_TEXT, 'Symptoms can come and go with warmth because a damaged nerve can sit very close to its limit. This map shows how close, in our model.');
  const order = ['<h2 class="map-title">', 'class="map-impact"', 'class="map-takeaway"', 'class="map-caveat"', 'class="map-hint"', 'class="map-howto"',
    'class="map-plot"', 'id="map-status"', 'class="map-block-note"', 'class="map-next"'];
  const tpl = src.slice(src.indexOf('async function build('));
  const at = order.map((k) => tpl.indexOf(k));
  assert.ok(at.every((i) => i >= 0), JSON.stringify(at));
  assert.deepEqual([...at].sort((a, b) => a - b), at);
  assert.match(src, /These temperatures belong to one simulated fiber\. They are not thresholds for a person\. The exact temperature is not a prediction: other plausible settings move it by several degrees \(see <a href="#sensitivity">How sure are we\?<\/a>\)\./);
  assert.match(src, /<a class="map-next" href="#challenges">Next: predict, then test/);
});

test('map: a failed load keeps the heading, says so in an alert and offers a retry', async () => {
  const src = await readFile(new URL('../../web/js/map.js', import.meta.url), 'utf8');
  assert.match(src, /<p class="map-error" role="alert"><\/p>\s*<button type="button" class="map-retry">Try again<\/button>/);
  assert.match(src, /querySelector\('\.map-retry'\)\.addEventListener\('click', retry/);
});

test('map and sensitivity charts: the viewBox follows the container down to 260 px, so 12 px text stays 12 px on a 320 px phone', async () => {
  for (const f of ['map.js', 'sensitivity.js']) {
    const src = await readFile(new URL(`../../web/js/${f}`, import.meta.url), 'utf8');
    assert.match(src, /W = Math\.min\(900, Math\.max\(260, Math\.round\(width\) \|\| 360\)\);/, f);
  }
});

test('mechanism: potassium label matches challenge 3, error text agreed', async () => {
  const { textFor, MECH_ERROR_TEXT } = await import('../../web/js/mechanism.js');
  assert.equal(textFor('k_channels').label, 'Potassium channels opening faster (n gate)');
  assert.match(MECH_ERROR_TEXT, /^We couldn\u2019t load the heat-effect switch\. Try again\. If that doesn\u2019t help, check your connection\.$/);
});

