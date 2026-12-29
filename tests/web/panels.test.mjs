import test from 'node:test';
import assert from 'node:assert/strict';
import { baselineOf, spread, summary } from '../../web/js/sensitivity.js';
import { textFor } from '../../web/js/mechanism.js';
const cases=[{id:'a',loss_at_37_5c:10},{id:'baseline',loss_at_37_5c:11.3},{id:'c',loss_at_37_5c:null},{id:'d',loss_at_37_5c:14}];
test('baseline by id, else first', () => { assert.equal(baselineOf(cases).id,'baseline'); assert.equal(baselineOf([{id:'x'}]).id,'x'); });
test('spread ignores nulls', () => assert.deepEqual(spread(cases),{min:10,max:14}));
test('summary', () => { assert.match(summary(cases), /about 11\.3%.*10% to 14%/); assert.match(summary([]), /Not enough/); });
test('unknown mechanism gets a readable label', () => { assert.equal(textFor('all').label,'Everything'); assert.equal(textFor('new_thing').label,'new thing'); });
import { valueAtLoss } from '../../web/js/sensitivity.js';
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
import { readFile } from 'node:fs/promises';
test('"Which heat effect?" is a heading inside the legend, so heading navigation finds it', async () => {
  const src = await readFile(new URL('../../web/js/mechanism.js', import.meta.url), 'utf8');
  assert.match(src, /<legend[^>]*>\s*<h2[^>]*>Which heat effect\?<\/h2>\s*<\/legend>/);
});
test('summary keeps one decimal so a narrow spread is not hidden', () => {
  const s = summary([{ id: 'baseline', label: 'Main', loss_at_37_5c: 13.2 }, { id: 'b', label: 'B', loss_at_37_5c: 13.6 }]);
  assert.match(s, /about 13\.2%.*from 13\.2% to 13\.6%/);
});

test('estimateAtLoss: tested value, straight line between tested neighbours, else nearest', async () => {
  const { estimateAtLoss } = await import('../../web/js/sensitivity.js');
  const c = { loss_pct: [8, 10, 12, 14], failure_temp_c: [41, 39, 38.2, 37], status: ['ok', 'ok', 'ok', 'ok'] };
  assert.deepEqual(estimateAtLoss(c, 12), { tempC: 38.2, lossPct: 12, estimated: false });
  const v = estimateAtLoss(c, 13);
  assert.ok(v.estimated && Math.abs(v.tempC - 37.6) < 1e-9);
  const gap = { loss_pct: [8, 10, 12], failure_temp_c: [41, null, 38], status: ['ok', 'conducts_to_max', 'ok'] };
  assert.equal(estimateAtLoss(gap, 10), null);
  assert.equal(estimateAtLoss(gap, 9).estimated, undefined); // no straight line across an untested value: nearest instead
});
