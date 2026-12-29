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
// The tests below that inject trace files or edit thresholds exercise the fallback path (no arrives grid).
// With a grid, the grid decides (tests/web/grid.test.mjs covers that), so they use a copy without one;
// otherwise they would fail on valid final data that includes the grid.
const noGrid = (m) => {
  const c = structuredClone(m);
  delete c.temps_c;
  for (const curve of c.curves) delete curve.arrives;
  return c;
};
const fallbackMap = noGrid(baseMap);

test('one-degree losses come from the data and satisfy the rule', () => {
  const map = C.withTraces(baseMap);
  const good = C.oneDegreeLosses(map, index, 'all', k0);
  for (const l of index.loss_pct) {
    const ok = C.arrivesAt(map, 'all', k0, l, 37) === true && C.arrivesAt(map, 'all', k0, l, 38) === false;
    assert.equal(good.includes(l), ok, `loss ${l}`);
  }
});

test('without a grid, trace results take priority over the threshold (fail, recover, fail again)', async () => {
  const map = C.withTraces(fallbackMap);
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

test('without a grid, rescue options report one-way and no-way cases', () => {
  const map = C.withTraces(fallbackMap);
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
  for (const c of m.curves) {
    c.status = c.status.map(() => 'conducts_to_max');
    c.failure_temp_c = c.failure_temp_c.map(() => null);
    if (c.arrives) c.arrives = c.arrives.map((row) => row.map(() => true)); // keep a grid, if any, consistent
  }
  const map = C.withTraces(m);
  assert.equal(C.rescueStart(map, index), null);
  assert.deepEqual(C.oneDegreeLosses(map, index, 'all', k0), []);
});

test('mechanism comparison uses bounds and ties', () => {
  // Settings come from the data, so the final grid cannot break this for the wrong reason.
  const damaged = index.loss_pct.filter((l) => l > 0);
  const mid = damaged[damaged.length >> 1] ?? index.loss_pct[0];
  const r = C.compareMechanisms(baseMap, k0, mid);
  assert.ok(['na_inactivation', 'k_channels', 'same'].includes(r.winner));
  // A loss where both single heat effects conduct to the top of the range must be a tie.
  const status = (m, l) => baseMap.curves.find((c) => c.mechanism === m && c.k_block_pct === k0)?.status[baseMap.loss_pct.indexOf(l)];
  const bothConduct = index.loss_pct.find((l) => status('na_inactivation', l) === 'conducts_to_max' && status('k_channels', l) === 'conducts_to_max');
  if (bothConduct !== undefined) assert.equal(C.compareMechanisms(baseMap, k0, bothConduct).winner, 'same');
});

test('the heat-effect verdict never ranks the two effects without "in this version of the model"', async () => {
  const src = await readFile(new URL('js/challenges.js', WEB), 'utf8');
  const verdict = src.slice(src.indexOf('const verdict'), src.indexOf('solved(c', src.indexOf('const verdict')));
  assert.equal((verdict.match(/in this version of the model/g) || []).length, 2, verdict);
});

test('the healthy-nerve guess is answered from the data, not the story', () => {
  const map = C.withTraces(baseMap);
  const h = C.healthyHot(map, index);
  assert.equal(h.hotC, Math.max(...index.temps_c));
  assert.equal(h.lossPct, Math.min(...index.loss_pct));
  const warm = index.temps_c.filter((t) => t >= 37);
  const all = warm.every((t) => C.arrivesAt(map, 'all', k0, h.lossPct, t) === true);
  assert.equal(h.answer, all ? 'yes' : 'no');
  // and a made-up failing row flips the answer
  const m = structuredClone(baseMap);
  const curve = m.curves.find((c) => c.mechanism === 'all' && c.k_block_pct === k0);
  const li = m.loss_pct.indexOf(h.lossPct);
  if (curve.arrives) curve.arrives[li] = m.temps_c.map((t) => t < 40);
  curve.status[li] = 'ok'; curve.failure_temp_c[li] = 40;
  const h2 = C.healthyHot(C.withTraces(m), index);
  assert.equal(h2.answer, 'no');
  assert.equal(h2.failC, 40);
});

test('say() debounces, writes only the last message, dedupes, and flags speaking', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const prevDoc = globalThis.document;
  globalThis.document = { body: { dataset: {} } };
  try {
    const ds = globalThis.document.body.dataset;
    const c = { status: { textContent: '' } };
    C.say(c, 'one'); C.say(c, 'two'); C.say(c, 'three');
    assert.equal(c.status.textContent, '');
    assert.equal(ds.chSpeaking, '1');
    t.mock.timers.tick(C.SAY_MS - 1);
    assert.equal(c.status.textContent, '');
    t.mock.timers.tick(1);
    assert.equal(c.status.textContent, 'three');
    assert.equal(ds.chSpeaking, '1', 'flag held after writing');
    t.mock.timers.tick(C.HOLD_MS);
    assert.equal(ds.chSpeaking, undefined);
    // same text again: nothing pending, no flag
    C.say(c, 'three');
    assert.equal(ds.chSpeaking, undefined);
    // a change that returns to the current text cancels the pending write
    C.say(c, 'four'); C.say(c, 'three');
    t.mock.timers.tick(C.SAY_MS * 2);
    assert.equal(c.status.textContent, 'three');
    // cleanup clears pending writes and the flag
    C.say(c, 'five');
    C.stopSpeaking();
    assert.equal(ds.chSpeaking, undefined);
    t.mock.timers.tick(C.SAY_MS * 2);
    assert.equal(c.status.textContent, 'three');
  } finally {
    globalThis.document = prevDoc;
  }
});

test('new and edited strings use non-breaking spaces before °C, and the guess does not quote the story', async () => {
  const src = await readFile(new URL('js/challenges.js', WEB), 'utf8');
  assert.ok(!/[\w}] °C/.test(src.replace(/\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '')), 'plain space before °C');
  assert.ok(!src.includes("Maya's nerve was one example"));
  assert.ok(src.includes('Bring a failing signal back'));
});
