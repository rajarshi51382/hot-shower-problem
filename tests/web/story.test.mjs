// Run: node --test "tests/web/*.test.mjs"
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { pickLoss, resultAt, STEPS, SAFETY, COOL_C, WARM_C, mount } from '../../web/js/story.js';

const real = JSON.parse(await readFile(new URL('../../web/data/failure_map.json', import.meta.url), 'utf8'));

// One curve (all mechanisms, no potassium block) from a list of failure temperatures.
const makeMap = (fails) => ({
  meta: { fixture: true, t_min_c: 33, t_max_c: 45 },
  loss_pct: fails.map((_, i) => i * 4),
  k_block_pct: [0], mechanisms: ['all'],
  curves: [{ mechanism: 'all', k_block_pct: 0, failure_temp_c: fails, status: fails.map((f) => (f === null ? 'conducts_to_max' : 'ok')) }],
});

test('exports mount(element, store)', () => {
  assert.equal(typeof mount, 'function');
  assert.equal(mount.length, 2);
});

test('in the current data, the chosen nerve arrives when cool and fails one degree warmer', () => {
  const loss = pickLoss(real);
  if (loss === null) return; // real results may have no such nerve; the page then says so
  assert.ok(real.loss_pct.includes(loss));
  assert.equal(resultAt(real, loss, COOL_C), true);
  assert.equal(resultAt(real, loss, WARM_C), false);
});

test('the nerve is chosen from the data, not fixed', () => {
  assert.equal(pickLoss(makeMap([null, 37.5, 35])), 4);
  assert.equal(pickLoss(makeMap([null, 41, 37.5, 35])), 8);
});

test('if several qualify, the middle one is used', () => {
  assert.equal(pickLoss(makeMap([null, 37.9, 37.5, 37.2, 35])), 8);
});

test('failing exactly at 38 counts as failing; failing exactly at 37 does not qualify', () => {
  assert.equal(pickLoss(makeMap([null, 38])), 4);
  assert.equal(pickLoss(makeMap([null, 37])), null);
});

test('no qualifying nerve, or no matching curve, gives null rather than an invented one', () => {
  assert.equal(pickLoss(makeMap([null, 40, 36])), null);
  assert.equal(pickLoss({ ...makeMap([null, 37.5]), curves: [] }), null);
});

test('the story warms once by one degree, then cools back', () => {
  assert.deepEqual(STEPS.map((s) => s.tempC), [37, 37, 38, 37, 37]);
  assert.equal(WARM_C - COOL_C, 1);
});

test('wording: a made-up person, no myelin number in the text, safety line present', () => {
  assert.match(STEPS[0].body, /made-up person/);
  for (const s of STEPS) assert.doesNotMatch(s.title + s.body, /\d/);
  assert.match(SAFETY, /Do not use heat to test your symptoms/);
});
