import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import {
  baselineOf, spread, summary, valueAtLoss, uniqueCases, lossRange, crossingSide, crossingText,
  liveHead, liveCell, chartScale, segmentsOf,
} from '../../web/js/sensitivity.js';
import { textFor, pickMechanism, noteFor } from '../../web/js/mechanism.js';

const cases=[{id:'a',loss_at_37_5c:10},{id:'baseline',loss_at_37_5c:11.3},{id:'c',loss_at_37_5c:null},{id:'d',loss_at_37_5c:14}];
test('baseline by id, else first', () => { assert.equal(baselineOf(cases).id,'baseline'); assert.equal(baselineOf([{id:'x'}]).id,'x'); });
test('spread ignores nulls', () => assert.deepEqual(spread(cases),{min:10,max:14}));
test('summary', () => { assert.match(summary(cases), /about 11%.*between 10% and 14%/); assert.match(summary([]), /Not enough/); });
test('unknown mechanism gets a readable label', () => { assert.equal(textFor('all').label,'Everything'); assert.equal(textFor('new_thing').label,'new thing'); });
test('valueAtLoss nearest, ties lower, nulls and range', () => {
  const c = { loss_pct:[8,12,16], failure_temp_c:[40,null,36] };
  assert.deepEqual(valueAtLoss(c,10), { tempC:40, lossPct:8 });
  assert.equal(valueAtLoss(c,12), null);
  assert.equal(valueAtLoss(c,4), null);
  assert.deepEqual(valueAtLoss(c,15), { tempC:36, lossPct:16 });
});
test('summary names a non-baseline reference case', () => {
  assert.match(summary([{id:'x',label:'Case X',loss_at_37_5c:10},{id:'y',label:'Y',loss_at_37_5c:12}]), /first case, "Case X"/);
});
test('"Which heat effect?" is a heading inside the legend, so heading navigation finds it', async () => {
  const src = await readFile(new URL('../../web/js/mechanism.js', import.meta.url), 'utf8');
  assert.match(src, /<legend[^>]*>\s*<h2[^>]*>Which heat effect\?<\/h2>\s*<\/legend>/);
});

// Cases in the format the model writes: a null temperature carries a status.
const L = [8, 12, 16, 20];
const real = [
  { id:'baseline', label:'Main settings', loss_pct:L, failure_temp_c:[40,37.4,35,33.2], status:['ok','ok','ok','ok'], loss_at_37_5c:11.8 },
  { id:'low', label:'Starts low', loss_pct:L, failure_temp_c:[37.2,34.6,31.9,29.6], status:['ok','ok','ok','ok'], loss_at_37_5c:null },
  { id:'never', label:'Never fails', loss_pct:L, failure_temp_c:[null,null,null,null], status:Array(4).fill('conducts_to_max'), loss_at_37_5c:null },
  { id:'cold', label:'Fails cold', loss_pct:L, failure_temp_c:[null,null,null,null], status:Array(4).fill('fails_at_min'), loss_at_37_5c:null },
  { id:'one', label:'One point', loss_pct:L, failure_temp_c:[null,null,null,44.6], status:['conducts_to_max','conducts_to_max','conducts_to_max','ok'], loss_at_37_5c:null },
  { id:'hi', label:'Higher', loss_pct:L, failure_temp_c:[41,39,37,35], status:['ok','ok','ok','ok'], loss_at_37_5c:15 },
];
test('summary counts the cases that have no crossing, and does not present the model as nerves in general', () => {
  const s = summary(real);
  assert.match(s, /^In this model, with our main settings, the simulated nerve/);
  assert.doesNotMatch(s, /"Main settings"/);
  assert.match(s, /between 12% and 15%/);
  assert.match(s, /In 4 of the 6 cases it falls outside the 8 to 20% we tested/);
  assert.match(s, /not measured error bars/);
  assert.doesNotMatch(summary(real.filter(c => c.loss_at_37_5c != null)), /falls outside/);
});
test('summary still speaks when the main case itself has no crossing', () => {
  const s = summary([{ ...real[1], id:'baseline' }, real[5]]);
  assert.match(s, /falls outside the 8 to 20% we tested/);
  assert.match(s, /In 1 of the 2 cases/);
});
test('a case without a crossing says which side of the tested range it is on', () => {
  assert.equal(crossingText(real[0]), '11.8%');
  assert.equal(crossingSide(real[1]), 'below'); assert.equal(crossingText(real[1]), 'Less than 8%');
  assert.equal(crossingSide(real[2]), 'above'); assert.equal(crossingText(real[2]), 'More than 20%');
  assert.equal(crossingText(real[3]), 'Less than 8%');
  assert.equal(crossingText(real[4]), 'More than 20%');
  assert.equal(crossingText({ id:'x', loss_at_37_5c:null }), 'Outside the range tested');
});
test('a tested point with no failure temperature is not "Not tested here"', () => {
  const lim = { min:28, max:45 };
  assert.equal(liveCell(valueAtLoss(real[2],16), true, lim), 'Does not fail up to 45 °C');
  assert.equal(liveCell(valueAtLoss(real[3],16), true, lim), 'Already fails at 28 °C');
  assert.equal(liveCell(valueAtLoss(real[2],16), true, {}), 'Does not fail at any temperature tested');
  assert.equal(liveCell(valueAtLoss(real[3],16), true, {}), 'Already fails at the lowest temperature tested');
  assert.equal(liveCell(valueAtLoss(real[1],16), true, lim), '31.9 °C');
  assert.equal(liveCell(null, true, lim), 'Not tested here');
  assert.equal(liveCell(null, false, lim), '—');
});
test('the live column follows the loss slider', () => {
  assert.notEqual(liveCell(valueAtLoss(real[0],8), true), liveCell(valueAtLoss(real[0],20), true));
  const r = lossRange(real);
  assert.deepEqual(r, { min:8, max:20 });
  assert.equal(liveHead(12, r, 12), 'Fails at, with 12% stripped');
  assert.equal(liveHead(13, r, 12), 'Fails at, with 12% stripped (nearest tested to your 13%)');
  assert.equal(liveHead(0, r, null), 'Fails at (tested from 8% to 20% stripped only)');
  assert.doesNotMatch(liveHead(12, r, 12), /your nerve/);
});
test('chart: hotter is higher, more loss is further right, and no value lands on the frame by clamping', () => {
  const s = chartScale(real, 33, 45);   // meta says 33 but the data goes down to 29.6
  assert.ok(s.y0 <= 29.6 && s.y1 >= 45);
  assert.ok(s.py(40) < s.py(35), 'a higher failure temperature has a smaller y');
  assert.ok(s.px(20) > s.px(8));
  assert.notEqual(s.py(31.9), s.py(29.6));
  assert.ok(s.py(29.6) <= 220 - 36 + 1e-9, 'lowest value is inside the frame');
  const wide = chartScale(real, 28, 45);
  assert.equal(wide.y0, 28);
  const none = chartScale([{ id:'x' }], undefined, undefined);   // a case with no arrays must not throw
  assert.ok(Number.isFinite(none.py(37.5)));
});
test('chart segments: nulls break the line and a lone point is kept', () => {
  assert.deepEqual(segmentsOf(real[4]), [[[20,44.6]]]);
  assert.deepEqual(segmentsOf({ loss_pct:[8,12,16,20], failure_temp_c:[40,null,36,35] }), [[[8,40]],[[16,36],[20,35]]]);
  assert.deepEqual(segmentsOf({ id:'x' }), []);
});
test('repeated case ids keep only the first', () => {
  assert.deepEqual(uniqueCases([{id:'baseline',n:1},{id:'a'},{id:'baseline',n:2},{id:'b'}]).map(c => c.id), ['baseline','a','b']);
  assert.deepEqual(uniqueCases(undefined), []);
});
test('mechanism: a value the data does not offer falls back, and the note names the single effect', () => {
  const ids = ['all','na_inactivation','k_channels'];
  assert.equal(pickMechanism('k_channels', ids), 'k_channels');
  assert.equal(pickMechanism('conductances', ids), 'all');
  assert.equal(pickMechanism('zzz', ['b','c']), 'b');
  assert.equal(noteFor('all', ids), '');
  assert.match(noteFor('k_channels', ids), /potassium channels/);
});
test('panel wiring kept in the source: the switch writes the store, both panels subscribe, rows are not tab stops', async () => {
  const mech = await readFile(new URL('../../web/js/mechanism.js', import.meta.url), 'utf8');
  const sens = await readFile(new URL('../../web/js/sensitivity.js', import.meta.url), 'utf8');
  assert.match(mech, /addEventListener\('change'[\s\S]{0,80}store\.set\(\{ mechanism: id \}\)/);
  assert.match(mech, /input\.checked = input\.value === cur/);
  assert.match(mech, /return store\.subscribe\(render\)/);
  assert.match(sens, /return store\.subscribe\(render\)/);
  assert.match(sens, /valueAtLoss\(c, lossPct\)/);
  // one Tab stop for the whole table (roving tabindex), never one per row
  assert.match(sens, /th\.tabIndex = tbody\.rows\.length === 1 \? 0 : -1/);
  assert.match(sens, /ArrowDown/);
  assert.match(sens, /addEventListener\('click'/);
  assert.match(sens, /heat acting on everything and no potassium block/);
});
