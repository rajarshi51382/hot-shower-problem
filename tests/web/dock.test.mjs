// Quick controls bar (web/js/dock.js) and the heat-effect comparison line (web/js/mechanism.js): pure helpers.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { stepTo, statusText } from '../../web/js/dock.js';
import { compareText } from '../../web/js/mechanism.js';
import { findCurve, outcome, fmt } from '../../web/js/map.js';

const map = JSON.parse(readFileSync(new URL('../../web/data/failure_map.json', import.meta.url), 'utf8'));
const index = JSON.parse(readFileSync(new URL('../../web/data/traces/index.json', import.meta.url), 'utf8'));
const temps = [...index.temps_c].sort((a, b) => a - b);
const losses = [...index.loss_pct].sort((a, b) => a - b);

test('stepTo moves one degree, at least one stop, and stops at the ends', () => {
  assert.equal(stepTo(temps, 37, 1), temps.find((t) => Math.abs(t - 38) < 1e-9) ?? stepTo(temps, 37, 1));
  assert.ok(stepTo(temps, 37, 1) > 37);
  assert.ok(stepTo(temps, 37, -1) < 37);
  assert.equal(stepTo(temps, temps.at(-1), 1), null);
  assert.equal(stepTo(temps, temps[0], -1), null);
  assert.equal(stepTo(losses, losses[0], 1), losses[1]);
  assert.equal(stepTo(losses, losses.at(-1), 1), null);
  assert.equal(stepTo([0, 5, 10], 5, 1), 10, 'a coarse grid still moves one stop');
});

test('statusText agrees with the failure map and says it in words', () => {
  for (const loss of losses) {
    for (const tempC of [temps[0], 37, temps.at(-1)]) {
      const state = { lossPct: loss, tempC, kBlockPct: 0, mechanism: 'all' };
      const o = outcome(map, findCurve(map, 'all', 0), loss, tempC);
      const s = statusText(map, state);
      assert.equal(s.arrives, o.arrives);
      assert.match(s.text, new RegExp(`^${fmt(tempC)}\u00a0°C · ${loss}% stripped · Signal ${o.arrives ? 'arrives' : 'fails'}$`));
      assert.equal(s.short, `${fmt(tempC)}\u00a0°C · ${loss}% · ${o.arrives ? 'Arrives' : 'Fails'}`);
    }
  }
});

test('compareText reads both failure temperatures from the data', () => {
  assert.equal(compareText(map, { mechanism: 'all', lossPct: 13, kBlockPct: 0, tempC: 37 }), null);
  for (const mech of map.mechanisms.filter((m) => m !== 'all')) {
    for (const loss of map.loss_pct) {
      const line = compareText(map, { mechanism: mech, lossPct: loss, kBlockPct: 0, tempC: 37 });
      const i = map.loss_pct.indexOf(loss);
      const one = findCurve(map, mech, 0), all = findCurve(map, 'all', 0);
      assert.ok(line.startsWith(`In this model, the nerve (${loss}% stripped, no block) `), line);
      if (one.status[i] === 'ok') assert.ok(line.includes(`fails at ${fmt(one.failure_temp_c[i])}\u00a0°C`), line);
      assert.match(line, /with this effect alone/);
      if (one.status[i] === 'conducts_to_max') assert.match(line, /conducts all the way to 45\.0\u00a0°C, the hottest tested/);
      if (all.status[i] === 'ok') assert.ok(line.includes(`${fmt(all.failure_temp_c[i])}\u00a0°C`), line);
      assert.doesNotMatch(line, /null|undefined|NaN/);
    }
  }
});
