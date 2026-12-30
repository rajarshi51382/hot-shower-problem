// Contract change (rajarshi51382, 13:12): failure_map.json may carry temps_c and
// curve.arrives[loss index][temperature index]; outcomes come from it when present.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const WEB = new URL('../../web/', import.meta.url);
const M = await import(new URL('js/map.js', WEB).href);
const C = await import(new URL('js/challenges.js', WEB).href);
const rj = async f => JSON.parse(await readFile(new URL(`data/${f}`, WEB), 'utf8'));
const index = await rj('traces/index.json');

// A small map with a fail-recover-fail band at 20% loss: fails at 36, arrives at 36.5, fails again.
const temps = [35, 35.5, 36, 36.5, 37, 37.5];
const grid = {
  meta: { t_min_c: 35, t_max_c: 37.5 }, loss_pct: [0, 20], temps_c: temps, k_block_pct: [0],
  curves: [{
    mechanism: 'all', k_block_pct: 0, failure_temp_c: [null, 36], status: ['conducts_to_max', 'ok'],
    arrives: [temps.map(() => true), [true, true, false, true, false, false]],
  }],
};
const c = grid.curves[0];

test('the arrives grid decides, including the band where the signal gets through again', () => {
  assert.equal(M.outcome(grid, c, 20, 35.5).arrives, true);
  assert.equal(M.outcome(grid, c, 20, 36).arrives, false);
  const back = M.outcome(grid, c, 20, 36.5);
  assert.equal(back.arrives, true);
  assert.equal(back.returnsAbove, true);
  assert.equal(M.outcome(grid, c, 20, 37).arrives, false);
});

test('the band is described honestly, in words', () => {
  const o = M.outcome(grid, c, 20, 36.5);
  const text = M.describe(o, 36.5, grid);
  assert.match(text, /arrives here, but only just: this nerve first fails at 36\.0 °C/);
  assert.match(text, /through again; it fails again at 37\.0 °C/);
});

test('if the signal never fails again, it says so instead of "fails again"', () => {
  const g = structuredClone(grid);
  g.curves[0].arrives[1] = [true, true, false, true, true, true]; // fails at 36, then gets through to 37.5
  const o = M.outcome(g, g.curves[0], 20, 36.5);
  assert.equal(o.failsAgainAtC, null);
  const text = M.describe(o, 36.5, g);
  assert.match(text, /all the way up to 37\.5 °C, the hottest temperature tested/);
  assert.doesNotMatch(text, /fails again|for good/);
});

test('without the grid the threshold rule is the fallback', () => {
  const old = structuredClone(grid);
  delete old.temps_c; delete old.curves[0].arrives;
  assert.equal(M.outcome(old, old.curves[0], 20, 36.5).arrives, false);
  assert.equal(M.outcome(old, old.curves[0], 20, 35.5).arrives, true);
  assert.equal(M.gridArrives(old, old.curves[0], 20, 36), undefined);
});

test('a temperature missing from the grid falls back too', () => {
  assert.equal(M.gridArrives(grid, c, 20, 36.25), undefined);
  assert.equal(M.outcome(grid, c, 20, 36.25).arrives, false);
});

test('challenges read the grid and download no traces when it is present', async () => {
  const map = C.withTraces(grid);
  assert.equal(C.hasGrid(map), true);
  assert.equal(C.arrivesAt(map, 'all', 0, 20, 36.5), true);
  const realFetch = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = async () => { calls++; throw new Error('should not fetch'); };
  try { await C.ensureTraces(map, ['all_k0_l20']); } finally { globalThis.fetch = realFetch; }
  assert.equal(calls, 0);
});

test('rescue start skips a temperature where the grid says the signal gets through', () => {
  const idx = { loss_pct: [0, 20], temps_c: temps, k_block_pct: [0], mechanisms: ['all'] };
  const map = C.withTraces(grid);
  const s = C.rescueStart(map, idx);
  assert.deepEqual([s.lossPct, s.tempC], [20, 36]);
  const blocked = structuredClone(grid);
  blocked.curves[0].arrives[1][2] = true; // now 36 arrives too: the first real failure is 37
  assert.equal(C.rescueStart(C.withTraces(blocked), idx).tempC, 37);
});

test('repo sample data without a grid uses the fallback', async () => {
  const map = C.withTraces(await rj('failure_map.json'));
  assert.equal(C.hasGrid(map) , Array.isArray(map.temps_c) && map.curves.every(c => Array.isArray(c.arrives)));
  assert.equal(C.hasGrid(C.withTraces({ ...grid, curves: [] })), false);
});
test('a fails_at_min row whose grid lets the signal through is described as arriving, not failing', () => {
  const temps = [35, 35.5, 36, 36.5, 37];
  const m = { meta: { t_min_c: 35, t_max_c: 37 }, loss_pct: [30], k_block_pct: [0], mechanisms: ['all'], temps_c: temps,
    curves: [{ mechanism: 'all', k_block_pct: 0, failure_temp_c: [null], status: ['fails_at_min'], arrives: [[false, false, true, false, false]] }] };
  const o = M.outcome(m, M.findCurve(m, 'all', 0), 30, 36);
  assert.equal(o.arrives, true);
  const text = M.describe(o, 36, m);
  assert.match(text, /^The signal arrives here, but only just/);
  assert.doesNotMatch(text, /^The signal fails/);
});

// ---------- from the site fix pass ----------
// The grid (one run per tested temperature) and the status (a 0.02 °C search that can step over
// a narrow range) may disagree. The sentence must then follow the grid, like the marker does.
const T4 = [33, 34, 35, 36];
const odd = rows => ({
  meta: { t_min_c: 33, t_max_c: 36 }, loss_pct: [0, 10, 20], temps_c: T4, k_block_pct: [0],
  curves: [{ mechanism: 'all', k_block_pct: 0, failure_temp_c: [null, 35.5, null],
    status: ['conducts_to_max', 'ok', 'fails_at_min'], arrives: rows }],
});

test('fails_at_min column where the grid lets the signal through says it arrives', () => {
  const g = odd([[true, true, true, true], [true, true, true, false], [false, true, true, false]]);
  const o = M.outcome(g, g.curves[0], 20, 34);
  assert.deepEqual([o.arrives, o.returnsAbove, o.failsBelow, o.failsAgainAtC], [true, true, false, 36]);
  const text = M.describe(o, 34, g);
  assert.match(text, /^The signal arrives here, but only just: this nerve first fails at 33\.0 °C, the coolest temperature tested/);
  assert.doesNotMatch(text, /The signal fails/);
  assert.match(M.describe(M.outcome(g, g.curves[0], 20, 33), 33, g), /^The signal fails\. It fails even at 33\.0/);
});

test('conducts_to_max column with a failing grid cell says it fails there', () => {
  const g = odd([[true, false, true, true], [true, true, true, false], [false, false, false, false]]);
  const o = M.outcome(g, g.curves[0], 0, 34);
  assert.deepEqual([o.arrives, o.failsBelow], [false, true]);
  const text = M.describe(o, 34, g);
  assert.match(text, /^The signal fails at this tested temperature, although .* found none up to 36\.0 °C/);
  assert.doesNotMatch(text, /The signal arrives/);
  assert.match(M.describe(M.outcome(g, g.curves[0], 0, 35), 35, g), /^The signal arrives\. It still arrives at 36\.0/);
});

test('grid failure below failure_temp_c is not described as being above it', () => {
  const g = odd([[true, true, true, true], [true, false, true, false], [false, false, false, false]]);
  const o = M.outcome(g, g.curves[0], 10, 34);
  assert.deepEqual([o.arrives, o.failsBelow], [false, true]);
  const text = M.describe(o, 34, g);
  assert.match(text, /^The signal fails at this tested temperature, although .* first found a failure at 35\.5 °C, 1\.5 °C warmer/);
  assert.doesNotMatch(text, /above that|cooling/i);
  // an ordinary failure above the failure temperature is not "failsBelow"
  assert.equal(M.outcome(g, g.curves[0], 10, 36).failsBelow, false);
});

test('for every setting in the repo data the sentence agrees with the marker', async () => {
  const map = await rj('failure_map.json');
  const temps = Array.isArray(map.temps_c) ? map.temps_c : index.temps_c;
  let n = 0;
  for (const curve of map.curves) for (const l of map.loss_pct) for (const t of temps) {
    const o = M.outcome(map, curve, l, t);
    if (!o) continue;
    const text = M.describe(o, t, map);
    const where = JSON.stringify({ m: curve.mechanism, k: curve.k_block_pct, l, t, text });
    assert.equal(/^The signal arrives/.test(text), o.arrives, where);
    assert.equal(/^The signal fails/.test(text), !o.arrives, where);
    assert.doesNotMatch(text, /-\d|NaN|undefined|null/, where);
    n++;
  }
  assert.ok(n > 0);
});
