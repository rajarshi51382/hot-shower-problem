import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, access } from 'node:fs/promises';
import { findCurve, outcome, snap } from '../../web/js/map.js';
const root = new URL('../../web/data/', import.meta.url);
const rj = async f => JSON.parse(await readFile(new URL(f, root), 'utf8'));
test('map agrees with every precomputed trace', async t => {
  const idx = await rj('traces/index.json');
  const first = `traces/${idx.mechanisms[0]}_k${idx.k_block_pct[0]}_l${idx.loss_pct[0]}.json`;
  try { await access(new URL(first, root)); } catch { t.skip('no trace files present'); return; }
  const map = await rj('failure_map.json');
  let n = 0;
  for (const m of idx.mechanisms) for (const k of idx.k_block_pct) for (const l of idx.loss_pct) {
    const tr = await rj(`traces/${m}_k${k}_l${l}.json`);
    for (const r of tr.runs) {
      const o = outcome(map, findCurve(map, m, k), l, snap(r.temp_c, idx.temps_c));
      assert.equal(o?.arrives, r.arrives, JSON.stringify({ m, k, l, t: r.temp_c })); n++;
    }
  }
  assert.ok(n > 0);
});
