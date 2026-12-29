import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
const repo = new URL('../../web/', import.meta.url).pathname;
const C = await import(`${repo}js/challenges.js`);
const rj = async f => JSON.parse(await readFile(repo + 'data/' + f, 'utf8'));
const map = await rj('failure_map.json'), index = await rj('traces/index.json');

test('one-degree losses come from the data and satisfy the rule', () => {
  const good = C.oneDegreeLosses(map, index, 'all', 0);
  for (const l of index.loss_pct) {
    const ok = C.arrivesAt(map, 'all', 0, l, 37) === true && C.arrivesAt(map, 'all', 0, l, 38) === false;
    assert.equal(good.includes(l), ok, `loss ${l}`);
  }
});
test('bins cover every loss once', () => {
  const bins = C.lossBins(index.loss_pct);
  assert.deepEqual(bins.flatMap(b => b.values).sort((a, b) => a - b), [...index.loss_pct].sort((a, b) => a - b));
});
test('rescue start fails, and options match the data', () => {
  const s = C.rescueStart(map, index);
  assert.ok(s);
  assert.equal(C.arrivesAt(map, s.mechanism, s.kBlockPct, s.lossPct, s.tempC), false);
  const o = C.rescueOptions(map, index, s);
  assert.equal(o.cooling, index.temps_c.some(t => t < s.tempC && C.arrivesAt(map, s.mechanism, s.kBlockPct, s.lossPct, t)));
});
test('rescue start is null when nothing ever fails', () => {
  const m = structuredClone(map);
  for (const c of m.curves) { c.status = c.status.map(() => 'conducts_to_max'); c.failure_temp_c = c.failure_temp_c.map(() => null); }
  assert.equal(C.rescueStart(m, index), null);
  assert.deepEqual(C.oneDegreeLosses(m, index, 'all', 0), []);
});
test('mechanism comparison uses bounds and ties', () => {
  const r = C.compareMechanisms(map, 0, 12);
  assert.ok(['na_inactivation', 'k_channels', 'same'].includes(r.winner));
  const r0 = C.compareMechanisms(map, 0, 0); // both conduct to max in sample data
  assert.equal(r0.winner, 'same');
});
