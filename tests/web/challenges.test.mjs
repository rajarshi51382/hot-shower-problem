import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

// URL objects (not .pathname) so this works on Windows drive letters and paths with spaces.
const WEB = new URL('../../web/', import.meta.url);
const C = await import(new URL('js/challenges.js', WEB).href);
const rj = async f => JSON.parse(await readFile(new URL(`data/${f}`, WEB), 'utf8'));
const baseMap = await rj('failure_map.json');
const index = await rj('traces/index.json');
const k0 = Math.min(...index.k_block_pct);

test('one-degree losses come from the data and satisfy the rule', () => {
  const map = C.withTraces(baseMap);
  const good = C.oneDegreeLosses(map, index, 'all', k0);
  for (const l of index.loss_pct) {
    const ok = C.arrivesAt(map, 'all', k0, l, 37) === true && C.arrivesAt(map, 'all', k0, l, 38) === false;
    assert.equal(good.includes(l), ok, `loss ${l}`);
  }
});

test('trace results take priority over the threshold (fail, recover, fail again)', async () => {
  const map = C.withTraces(baseMap);
  const loss = C.rescueCandidates(map, index)[0];
  const key = C.traceKey('all', k0, loss);
  const trace = await rj(`traces/${key}.json`);
  const ft = baseMap.curves.find(c => c.mechanism === 'all' && c.k_block_pct === k0).failure_temp_c[baseMap.loss_pct.indexOf(loss)];
  const above = index.temps_c.filter(t => t >= ft);
  assert.ok(above.length >= 2);
  // pretend the first temperature above failure recovers briefly
  const edited = structuredClone(trace);
  for (const r of edited.runs) if (r.temp_c === above[0]) r.arrives = true;
  C.addTrace(map, key, edited);
  assert.equal(C.arrivesAt(map, 'all', k0, loss, above[0]), true);
  assert.equal(C.arrivesAt(map, 'all', k0, loss, above[1]), false);
  // the rescue start skips the recovered temperature
  const s = C.rescueStart(map, index);
  assert.equal(s.lossPct, loss);
  assert.equal(s.tempC, above[1]);
});

test('bins cover every loss once', () => {
  const bins = C.lossBins(index.loss_pct);
  assert.deepEqual(bins.flatMap(b => b.values).sort((a, b) => a - b), [...index.loss_pct].sort((a, b) => a - b));
});

test('rescue start fails, and options match the data', () => {
  const map = C.withTraces(baseMap);
  const s = C.rescueStart(map, index);
  assert.ok(s);
  assert.equal(C.arrivesAt(map, s.mechanism, s.kBlockPct, s.lossPct, s.tempC), false);
  const o = C.rescueOptions(map, index, s);
  assert.equal(o.cooling, index.temps_c.some(t => t < s.tempC && C.arrivesAt(map, s.mechanism, s.kBlockPct, s.lossPct, t)));
});

test('rescue options report one-way and no-way cases', () => {
  const map = C.withTraces(baseMap);
  const s = C.rescueStart(map, index);
  const fails = k => ({ runs: index.temps_c.map(t => ({ temp_c: t, arrives: false })) });
  // potassium block never helps: only cooling works
  for (const k of index.k_block_pct) if (k !== k0) C.addTrace(map, C.traceKey('all', k, s.lossPct), fails(k));
  let o = C.rescueOptions(map, index, s);
  assert.equal(o.block, false);
  // and cooling never helps either: neither works
  C.addTrace(map, C.traceKey('all', k0, s.lossPct), fails(k0));
  o = C.rescueOptions(map, index, s);
  assert.deepEqual([o.cooling, o.block], [false, false]);
});

test('rescue start is null when nothing ever fails', () => {
  const m = structuredClone(baseMap);
  for (const c of m.curves) { c.status = c.status.map(() => 'conducts_to_max'); c.failure_temp_c = c.failure_temp_c.map(() => null); }
  const map = C.withTraces(m);
  assert.equal(C.rescueStart(map, index), null);
  assert.deepEqual(C.oneDegreeLosses(map, index, 'all', k0), []);
});

test('mechanism comparison uses bounds and ties', () => {
  const r = C.compareMechanisms(baseMap, 0, 12);
  assert.ok(['na_inactivation', 'k_channels', 'same'].includes(r.winner));
  assert.equal(C.compareMechanisms(baseMap, 0, 0).winner, 'same'); // both conduct to max in sample data
});

test('the heat-effect verdict never ranks the two effects without "in this version of the model"', async () => {
  const src = await readFile(new URL('js/challenges.js', WEB), 'utf8');
  const verdict = src.slice(src.indexOf('const verdict'), src.indexOf('solved(c', src.indexOf('const verdict')));
  assert.equal((verdict.match(/in this version of the model/g) || []).length, 2, verdict);
});
