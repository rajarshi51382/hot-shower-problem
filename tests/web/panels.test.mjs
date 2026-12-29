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

test('summary names the out-of-range cases instead of hiding them', async () => {
  const { summary } = await import('../../web/js/sensitivity.js');
  const grid = [8, 10, 12, 14, 16, 18, 20];
  const cs = [
    { id: 'baseline', label: 'Main settings', loss_pct: grid, loss_at_37_5c: 13.2 },
    { id: 'lo', label: 'Lo', loss_pct: grid, loss_at_37_5c: 8.37 },
    { id: 'hi', label: 'Hi', loss_pct: grid, loss_at_37_5c: 19.69 },
    { id: 'never', label: 'Never', loss_pct: grid, loss_at_37_5c: null },
    { id: 'already', label: 'Already', loss_pct: grid, loss_at_37_5c: null },
  ];
  const meta = { summary: { loss_at_37_5c_null: { never: 'never_falls_to_37_5c', already: 'already_below_37_5c' } } };
  const s = summary(cs, meta);
  assert.match(s, /^With our main settings, /);
  assert.doesNotMatch(s, /Main settings/);
  assert.match(s, /ranges from below 8% to above 20%, the edges of what we tested \(2 of 5 settings fall outside that range\)\./);
  assert.doesNotMatch(s, /8\.4%|19\.7%/);
  // Only one side out of range: the other end stays the real value.
  const one = summary(cs.filter(c => c.id !== 'already'), { summary: { loss_at_37_5c_null: { never: 'never_falls_to_37_5c' } } });
  assert.match(one, /from 8\.4% to above 20%, the edge of what we tested \(1 of 4 settings falls outside that range\)/);
  // No meta: the side is inferred from the curve when every tested temperature is on one side of 37.5 °C.
  const inferred = summary([...cs.slice(0, 3), { id: 'x', loss_pct: [8, 10], failure_temp_c: [40, 39], loss_at_37_5c: null }]);
  assert.match(inferred, /to above 20%/);
  // Nothing out of range: the original wording.
  assert.match(summary(cs.slice(0, 3), meta), /that number ranges from 8\.4% to 19\.7%\.$/);
});

test('topMovers: main case plus the 5 farthest, out-of-range cases first', async () => {
  const { topMovers } = await import('../../web/js/sensitivity.js');
  const grid = [8, 10, 12, 14, 16, 18, 20];
  const mk = (id, v) => ({ id, label: id, loss_pct: grid, loss_at_37_5c: v });
  const cs = [mk('baseline', 13.2), mk('near', 13.3), mk('a', 8.37), mk('b', 19.69), mk('c', 10.2), mk('d', 15.9),
    mk('never', null), mk('already', null), mk('unknown', null), mk('e', 12.9)];
  const meta = { summary: { loss_at_37_5c_null: { never: 'never_falls_to_37_5c', already: 'already_below_37_5c' } } };
  assert.deepEqual(topMovers(cs, meta).map(c => c.id), ['baseline', 'never', 'already', 'b', 'a', 'c']);
  assert.deepEqual(topMovers(cs.slice(0, 3), meta).map(c => c.id), ['baseline', 'a', 'near']);
});

test('real data: summary is honest about the 7 out-of-range settings and the pattern sentence applies', async () => {
  const { summary, topMovers } = await import('../../web/js/sensitivity.js');
  const data = JSON.parse(await readFile(new URL('../../web/data/sensitivity.json', import.meta.url), 'utf8'));
  const s = summary(data.cases, data.meta);
  const nulls = data.cases.filter(c => c.loss_at_37_5c == null).length;
  assert.match(s, new RegExp(`below 8% to above 20%.*\\(${nulls} of ${data.cases.length} settings fall outside`));
  const top = topMovers(data.cases, data.meta);
  assert.equal(top.length, 6);
  assert.equal(top[0].id, 'baseline');
  assert.equal(data.meta.summary.more_damage_always_lowers_failure_temp_on_grid, true);
});

test('sensitivity panel: one Tab stop per table, full list collapsed by default', async () => {
  const src = await readFile(new URL('../../web/js/sensitivity.js', import.meta.url), 'utf8');
  assert.match(src, /tr\.tabIndex = i === 0 \? 0 : -1/);
  assert.doesNotMatch(src, /tr\.tabIndex = 0;/);
  assert.match(src, /<details class="sens-all">\s*<summary>Show all \$\{cases\.length\} settings we tested<\/summary>/);
  for (const k of ['ArrowUp', 'ArrowDown', 'Home', 'End']) assert.ok(src.includes(`'${k}'`), k);
});
