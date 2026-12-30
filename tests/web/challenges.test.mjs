import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

// ---------- a very small DOM, enough to drive mount() ----------
// Set up before challenges.js is imported. Each test file runs in its own process.
class El {
  constructor(tag) {
    this.tag = tag; this.kids = []; this.attrs = {}; this.ls = {}; this.className = '';
    this.disabled = false; this.checked = false; this._t = null; this.parent = null;
    const has = c => this.className.split(' ').includes(c);
    this.classList = {
      add: (...cs) => { for (const c of cs) if (!has(c)) this.className = `${this.className} ${c}`.trim(); },
      contains: has,
      toggle: (c, on) => { if (on) this.classList.add(c); else this.className = this.className.split(' ').filter(x => x !== c).join(' '); },
    };
  }
  append(...k) { for (const c of k) { const n = typeof c === 'string' ? { text: c } : c; n.parent = this; this.kids.push(n); } this._t = null; }
  replaceChildren(...k) { this.kids = []; this._t = null; this.append(...k); }
  remove() { if (this.parent) this.parent.kids = this.parent.kids.filter(x => x !== this); this.parent = null; }
  setAttribute(k, v) { this.attrs[k] = v; if (k === 'value') this.value = v; }
  addEventListener(e, f) { this.ls[e] = f; }
  click() { return this.ls.click?.(); }
  focus() { document.activeElement = this; }
  set textContent(v) { this.kids = []; this._t = v; }
  get textContent() { return this._t ?? this.kids.map(k => k.text ?? k.textContent).join(''); }
  all(pred, out = []) { for (const k of this.kids) if (k instanceof El) { if (pred(k)) out.push(k); k.all(pred, out); } return out; }
  querySelector(sel) {
    if (sel === 'input:checked') return this.all(e => e.tag === 'input' && e.checked)[0] || null;
    if (sel === 'input') return this.all(e => e.tag === 'input')[0] || null;
    throw new Error(`stub does not support ${sel}`);
  }
  querySelectorAll(sel) {
    if (sel === '.ch-card.is-solved') return this.all(e => e.classList.contains('ch-card') && e.classList.contains('is-solved'));
    throw new Error(`stub does not support ${sel}`);
  }
}
globalThis.document = { createElement: t => new El(t), createTextNode: t => ({ text: t }), activeElement: null };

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
  assert.ok(r.undecided ? r.winner === null : ['na_inactivation', 'k_channels', 'same'].includes(r.winner));
  // A loss where both single heat effects conduct to the top of the range cannot be decided: never "same".
  const status = (m, l) => baseMap.curves.find((c) => c.mechanism === m && c.k_block_pct === k0)?.status[baseMap.loss_pct.indexOf(l)];
  const bothConduct = index.loss_pct.find((l) => status('na_inactivation', l) === 'conducts_to_max' && status('k_channels', l) === 'conducts_to_max');
  if (bothConduct !== undefined) {
    const u = C.compareMechanisms(baseMap, k0, bothConduct);
    assert.deepEqual([u.winner, u.undecided], [null, true]);
  }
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

// ---------- a hand-built map with known answers ----------
// Nothing below depends on the numbers in web/data.
const TEMPS = [36, 36.5, 37, 37.5, 38, 38.5];
const LOSSES = [0, 5, 10, 15, 20, 25];
const row = s => [...s].map(ch => ch === '1');
/** spec per loss: 'max', 'min', a failure temperature, or [failure temperature, 'arrives row']. */
function curve(mechanism, k, spec) {
  const c = { mechanism, k_block_pct: k, failure_temp_c: [], status: [], arrives: [] };
  for (const s of spec) {
    const ft = Array.isArray(s) ? s[0] : typeof s === 'number' ? s : null;
    c.status.push(s === 'max' ? 'conducts_to_max' : s === 'min' ? 'fails_at_min' : 'ok');
    c.failure_temp_c.push(ft);
    c.arrives.push(Array.isArray(s) ? row(s[1]) : TEMPS.map(t => (s === 'max' ? true : s === 'min' ? false : t < ft)));
  }
  return c;
}
const HAND = {
  meta: { t_min_c: 36, t_max_c: 38.5 },
  loss_pct: LOSSES, temps_c: TEMPS, k_block_pct: [0, 50], mechanisms: ['all', 'na_inactivation', 'k_channels'],
  curves: [
    // loss:                     0      5     10    15                 20    25
    //   15% fails at 36.5, returns at 37 only, fails again: a fail-return-fail band.
    curve('all', 0,             ['max', 38.2, 37.6, [36.2, '101000'], 36.2, 'min']),
    curve('all', 50,            ['max', 'max', 38.4, 37.7,             37.2, 36.3]),
    curve('na_inactivation', 0, ['max', 'max', 38.0, 37.0,             36.4, 'min']),
    curve('k_channels', 0,      ['max', 38.3, 37.5, 37.1,             'max', 'min']),
    curve('na_inactivation', 50, ['max', 'max', 37.0, 'max',           'max', 'max']),
    curve('k_channels', 50,     ['max', 'max', 37.9, 'max',           'max', 'max']),
  ],
};
const INDEX = { loss_pct: LOSSES, temps_c: TEMPS, k_block_pct: [0, 50], mechanisms: HAND.mechanisms };
const hand = (edit = () => {}) => { const m = structuredClone(HAND); edit(m); return C.withTraces(m); };
const dropGrid = m => { delete m.temps_c; for (const c of m.curves) delete c.arrives; };
const curveOf = (m, mech, k) => m.curves.find(c => c.mechanism === mech && c.k_block_pct === k);

// ---------- pure helpers ----------

test('arrivesAt: the simulated grid decides, above and below the failure temperature', () => {
  const map = hand();
  assert.equal(C.hasGrid(map), true);
  assert.equal(C.arrivesAt(map, 'all', 0, 10, 37.5), true);
  assert.equal(C.arrivesAt(map, 'all', 0, 10, 38), false);
  // 15%: failure temperature 36.2, yet the grid says it returns at 37 only
  assert.equal(C.arrivesAt(map, 'all', 0, 15, 36), true);
  assert.equal(C.arrivesAt(map, 'all', 0, 15, 36.5), false);
  assert.equal(C.arrivesAt(map, 'all', 0, 15, 37), true);
  assert.equal(C.arrivesAt(map, 'all', 0, 15, 37.5), false);
  assert.equal(C.arrivesAt(map, 'all', 0, 0, 38.5), true);
  assert.equal(C.arrivesAt(map, 'all', 0, 25, 36), false);
  assert.equal(C.arrivesAt(map, 'all', 0, 12, 37), null); // not a tested loss
  // a cached trace that disagrees does not override the grid
  C.addTrace(map, C.traceKey('all', 0, 10), { runs: [{ temp_c: 38, arrives: true }] });
  assert.equal(C.arrivesAt(map, 'all', 0, 10, 38), false);
});

test('arrivesAt without a grid: a trace beats the threshold, the threshold is the fallback', () => {
  const map = hand(dropGrid);
  assert.equal(C.hasGrid(map), false);
  assert.equal(C.arrivesAt(map, 'all', 0, 15, 37), false); // threshold: 37 is above 36.2
  assert.equal(C.arrivesAt(map, 'all', 0, 10, 37.5), true);
  C.addTrace(map, C.traceKey('all', 0, 15), { runs: [{ temp_c: 37, arrives: true }, { temp_c: 37.5, arrives: false }] });
  assert.equal(C.arrivesAt(map, 'all', 0, 15, 37), true); // the trace says it returns
  assert.equal(C.arrivesAt(map, 'all', 0, 15, 37.5), false);
  assert.equal(C.arrivesAt(map, 'all', 0, 15, 36), true); // not in the trace: threshold again
});

test('one-degree losses: exact list, and a fail-return-fail band does not count', () => {
  assert.deepEqual(C.oneDegreeLosses(hand(), INDEX, 'all', 0), [10]);
  // 15% arrives at 37 and fails at 38 but had already failed at 36.5: left out.
  // Without that earlier failure it counts.
  const map = hand(m => { curveOf(m, 'all', 0).arrives[3] = row('111000'); });
  assert.deepEqual(C.oneDegreeLosses(map, INDEX, 'all', 0), [10, 15]);
  assert.deepEqual(C.oneDegreeLosses(hand(), INDEX, 'all', 50), [15, 20]);
  // the threshold rule gives the same list when there is no grid
  assert.deepEqual(C.oneDegreeLosses(hand(dropGrid), INDEX, 'all', 0), [10]);
});

test('loss bins: exact labels, every loss once', () => {
  const bins = C.lossBins([25, 0, 5, 10, 15, 20]);
  assert.deepEqual(bins.map(b => b.label), ['A little (0–5%)', 'A medium amount (10–15%)', 'A lot (20–25%)']);
  assert.deepEqual(bins.map(b => b.values), [[0, 5], [10, 15], [20, 25]]);
  assert.deepEqual(C.lossBins([4]).map(b => b.label), ['A little (4%)']);
  const real = C.lossBins(index.loss_pct);
  assert.deepEqual(real.flatMap(b => b.values), [...index.loss_pct].sort((a, b) => a - b));
});

test('rescue start and options: exact answers, with and without a grid', () => {
  for (const map of [hand(), hand(dropGrid)]) {
    assert.deepEqual(C.rescueCandidates(map, INDEX), [10, 15, 20, 5]);
    const s = C.rescueStart(map, INDEX);
    assert.deepEqual(s, { lossPct: 10, tempC: 38, kBlockPct: 0, mechanism: 'all', failureTempC: 37.6 });
    assert.deepEqual(C.rescueOptions(map, INDEX, s), { cooling: true, block: true, blocks: [50] });
  }
});

test('rescue start skips a temperature where the signal briefly returns', () => {
  // 10%: fails from 37.6, but the simulation says it gets through again at 38
  const map = hand(m => { curveOf(m, 'all', 0).arrives[2] = row('111010'); });
  const s = C.rescueStart(map, INDEX);
  assert.equal(s.lossPct, 10);
  assert.equal(s.tempC, 38.5);
  // the same through a trace when there is no grid
  const g = hand(dropGrid);
  C.addTrace(g, C.traceKey('all', 0, 10), { runs: TEMPS.map(t => ({ temp_c: t, arrives: t < 37.6 || t === 38 })) });
  assert.equal(C.rescueStart(g, INDEX).tempC, 38.5);
});

test('rescue options report one-way and no-way cases', () => {
  const start = { lossPct: 10, tempC: 38, kBlockPct: 0, mechanism: 'all' };
  // potassium block never helps: only cooling works
  let map = hand(m => { curveOf(m, 'all', 50).arrives[2] = row('000000'); });
  assert.deepEqual(C.rescueOptions(map, INDEX, start), { cooling: true, block: false, blocks: [] });
  // cooling never helps: only the block works
  map = hand(m => { curveOf(m, 'all', 0).arrives[2] = row('000000'); });
  assert.deepEqual(C.rescueOptions(map, INDEX, start), { cooling: false, block: true, blocks: [50] });
  // neither
  map = hand(m => { curveOf(m, 'all', 0).arrives[2] = row('000000'); curveOf(m, 'all', 50).arrives[2] = row('000000'); });
  assert.deepEqual(C.rescueOptions(map, INDEX, start), { cooling: false, block: false, blocks: [] });
  // warmer temperatures do not count as cooling
  map = hand(m => { curveOf(m, 'all', 0).arrives[2] = row('000001'); });
  assert.equal(C.rescueOptions(map, INDEX, start).cooling, false);
});

test('rescue start is null when nothing ever fails', () => {
  const map = hand(m => {
    for (const c of m.curves) {
      c.status = c.status.map(() => 'conducts_to_max');
      c.failure_temp_c = c.failure_temp_c.map(() => null);
      c.arrives = c.arrives.map(r => r.map(() => true));
    }
  });
  assert.equal(C.rescueStart(map, INDEX), null);
  assert.deepEqual(C.oneDegreeLosses(map, INDEX, 'all', 0), []);
  assert.equal(C.answerableLoss(map, INDEX, 0, 10), null);
});

test('effective failure temperature uses the range ends as bounds', () => {
  const map = hand();
  assert.deepEqual(C.effectiveFailure(map, 'na_inactivation', 0, 0), { tempC: 38.5, bound: 'above' });
  assert.deepEqual(C.effectiveFailure(map, 'na_inactivation', 0, 25), { tempC: 36, bound: 'below' });
  assert.deepEqual(C.effectiveFailure(map, 'na_inactivation', 0, 10), { tempC: 38, bound: null });
  assert.equal(C.effectiveFailure(map, 'na_inactivation', 0, 12), null);
});

test('mechanism comparison: each winner, the tie, and the cases the model cannot decide', () => {
  const map = hand();
  const w = (k, loss) => C.compareMechanisms(map, k, loss);
  assert.equal(w(0, 10).winner, 'k_channels'); // 37.5 against 38.0
  assert.ok(Math.abs(w(0, 10).diff + 0.5) < 1e-9);
  assert.equal(w(50, 10).winner, 'na_inactivation'); // 37.0 against 37.9
  assert.equal(w(0, 15).winner, 'same'); // 37.0 against 37.1, inside the 0.2 tie
  assert.equal(C.compareMechanisms(map, 0, 15, 0.05).winner, 'na_inactivation'); // tie rule is what made it "same"
  assert.equal(w(0, 5).winner, 'k_channels'); // sodium still arrives at the hottest tested
  assert.equal(w(0, 20).winner, 'na_inactivation'); // potassium still arrives at the hottest tested
  // both out of range on the same side: undecided, never "same"
  assert.deepEqual([w(0, 0).winner, w(0, 0).undecided], [null, true]);
  assert.deepEqual([w(0, 25).winner, w(0, 25).undecided], [null, true]);
  assert.equal(w(0, 10).undecided, false);
  assert.equal(w(0, 12), null);
});

test('answerable loss: the nearest nerve where the two effects can be compared', () => {
  const map = hand();
  assert.equal(C.answerableLoss(map, INDEX, 0, 10), 10);
  assert.equal(C.answerableLoss(map, INDEX, 0, 0), 5);
  assert.equal(C.answerableLoss(map, INDEX, 0, 25), 20);
  assert.equal(C.answerableLoss(map, INDEX, 50, 25), 10);
});

test('real data: the helpers agree with each other, whatever the numbers are', () => {
  const map = C.withTraces(baseMap);
  const s = C.rescueStart(map, index);
  if (s) assert.equal(C.arrivesAt(map, s.mechanism, s.kBlockPct, s.lossPct, s.tempC), false);
  for (const l of C.oneDegreeLosses(map, index, 'all', k0)) assert.ok(index.loss_pct.includes(l));
  for (const l of index.loss_pct) {
    const r = C.compareMechanisms(baseMap, k0, l);
    if (r) assert.ok(r.undecided ? r.winner === null : ['na_inactivation', 'k_channels', 'same'].includes(r.winner));
  }
});


// ---------- mount() flows ----------
// Every page test loads the same data (data.js shares one request per file once a document exists).
// PAGE is HAND with one change: with 50% potassium block the 10% nerve conducts at every temperature,
// so "more block at a warmer temperature" is a setting where the signal arrives.
const PAGE = structuredClone(HAND);
PAGE.curves[1] = curve('all', 50, ['max', 'max', 'max', 37.7, 37.2, 36.3]);
const { createStore } = await import(new URL('js/store.js', WEB).href);
const tick = () => new Promise(r => setTimeout(r, 5));
const spoken = () => new Promise(r => setTimeout(r, C.SAY_MS + 50));
async function page(state) {
  globalThis.fetch = async u => {
    const body = String(u).endsWith('failure_map.json') ? PAGE : String(u).endsWith('index.json') ? INDEX : null;
    return body ? { ok: true, status: 200, json: async () => structuredClone(body) } : { ok: false, status: 404 };
  };
  document.activeElement = null;
  const root = new El('section');
  const store = createStore({ lossPct: 10, tempC: 37, kBlockPct: 0, mechanism: 'all', ...state });
  const cleanup = await C.mount(root, store);
  const cards = root.all(e => e.classList.contains('ch-card')).map(n => ({
    node: n,
    status: () => n.all(e => e.className === 'ch-status')[0].textContent,
    text: () => n.textContent,
    solved: () => n.classList.contains('is-solved'),
    button: label => n.all(e => e.tag === 'button').find(b => b.textContent === label),
    async guess(i) { n.all(e => e.tag === 'input' && !e.parent.parent.disabled)[i].checked = true; await this.button('Lock in my guess').click(); await tick(); },
  }));
  return { root, store, cards, cleanup };
}

test('page: one degree is not solved by finding the damage alone; the nerve must be seen at 37 and 38 °C', async () => {
  const { store, cards: [one], cleanup } = await page({ lossPct: 10, tempC: 37 });
  await one.guess(0);
  // the lock puts the page on the undamaged nerve at 37 °C
  assert.deepEqual({ ...store.get() }, { lossPct: 0, tempC: 37, kBlockPct: 0, mechanism: 'all' });
  store.set({ lossPct: 10 }); // the right amount of damage, never warmed
  assert.equal(one.solved(), false);
  await spoken();
  assert.match(one.status(), /At 10% stripped the signal arrives at 37\u00a0°C\. Now warm this nerve to 38\u00a0°C\./);
  store.set({ lossPct: 15 }); // the fail-return-fail nerve is not a solution, at either temperature
  store.set({ tempC: 38 });
  store.set({ tempC: 37 });
  assert.equal(one.solved(), false);
  await spoken();
  assert.match(one.status(), /already fails below 37\u00a0°C.*Try less damage\./);
  store.set({ lossPct: 10, tempC: 37.5 }); // a temperature in between is not the test either
  assert.equal(one.solved(), false);
  store.set({ tempC: 38 });
  assert.equal(one.solved(), true);
  assert.match(one.status(), /^Solved\. With 10% of the myelin stripped.*arrives at 37\u00a0°C and fails at 38\u00a0°C/);
  cleanup();
});

test('page: one degree can be solved from the 38 °C side too', async () => {
  const { store, cards: [one], cleanup } = await page();
  await one.guess(1);
  store.set({ tempC: 38 });
  store.set({ lossPct: 10 });
  assert.equal(one.solved(), false);
  await spoken();
  assert.match(one.status(), /At 10% stripped the signal fails at 38\u00a0°C\. Now check this nerve at 37\u00a0°C\./);
  store.set({ tempC: 37 });
  assert.equal(one.solved(), true);
  cleanup();
});

test('page: a potassium-block rescue counts only at the temperature where the nerve failed', async () => {
  const { store, cards: [, res], cleanup } = await page();
  await res.button('Show me a failing nerve').click();
  await tick();
  await res.guess(2);
  assert.deepEqual({ ...store.get() }, { lossPct: 10, tempC: 38, kBlockPct: 0, mechanism: 'all' });
  store.set({ kBlockPct: 50, tempC: 38.5 }); // the signal arrives, but the nerve is warmer than the one that failed
  store.set({ kBlockPct: 0, tempC: 37.5 }); // cooling: a real rescue
  assert.equal(res.solved(), false, 'a 38.5 °C rescue is not credited for the 38 °C nerve');
  await spoken();
  assert.match(res.status(), /Still to find: potassium block \(keep the temperature at 38\.0\u00a0°C\)\./);
  store.set({ kBlockPct: 50, tempC: 37.5 }); // cooler and blocked at once: two things changed, credits neither
  assert.equal(res.solved(), false);
  store.set({ kBlockPct: 50, tempC: 38 });
  assert.equal(res.solved(), true);
  assert.match(res.status(), /^Solved\. You brought the signal back by cooling and blocking potassium channels\./);
  cleanup();
});

test('page: the heat-effect comparison counts only looks at the nerve the guess was made for', async () => {
  const { store, cards: [, , which], cleanup } = await page({ lossPct: 10, kBlockPct: 0 });
  await which.guess(1);
  assert.match(which.text(), /Your guess is for the nerve with 10% of the myelin stripped from each damaged segment and 0% potassium block\./);
  store.set({ mechanism: 'na_inactivation' });
  store.set({ lossPct: 5 });
  store.set({ mechanism: 'k_channels' }); // second effect, but on another nerve
  assert.equal(which.solved(), false);
  await spoken();
  assert.match(which.status(), /Set the myelin stripped back to 10% and the potassium block to 0%/);
  store.set({ lossPct: 10, kBlockPct: 50 }); // right damage, other potassium block
  assert.equal(which.solved(), false);
  store.set({ mechanism: 'all', kBlockPct: 0 });
  assert.equal(which.solved(), false);
  store.set({ mechanism: 'k_channels' });
  assert.equal(which.solved(), true);
  // 10% at 0% block: sodium 38.0, potassium 37.5, so potassium channels fail it sooner; guess 1 was right
  assert.match(which.status(), /^Solved\. At 10% stripped, .*fails at 38\.0\u00a0°C.*fails at 37\.5\u00a0°C.*heat on potassium channels is worse.*which was right/);
  cleanup();
});

test('page: the heat-effect guess moves to the nearest nerve that can answer, and says so', async () => {
  // 20% at 0% block: sodium on its own already fails below 37 °C, so the question is asked of 10%.
  const { store, cards: [, , which], cleanup } = await page({ lossPct: 20, kBlockPct: 0 });
  await which.guess(0);
  assert.equal(store.get().lossPct, 10);
  assert.match(which.text(), /With 20% of the myelin stripped.*We have moved the myelin stripped to 10%/);
  cleanup();
});

test('page: a card is not solved or credited by another card setting the page', async () => {
  const { store, cards: [one, res, which], cleanup } = await page({ lossPct: 5, tempC: 37 });
  await one.guess(0); // page: undamaged nerve, 37 °C
  store.set({ lossPct: 10 }); // the visitor sees the 10% nerve at 37 °C
  await which.guess(0); // locked for 10%, 0% block
  await res.button('Show me a failing nerve').click();
  await tick();
  await res.guess(0); // sets the page to the failing nerve: 10%, 38 °C
  assert.equal(store.get().tempC, 38);
  assert.equal(one.solved(), false, 'rescue showing the nerve at 38 °C is not the visitor warming it');
  assert.equal(res.solved(), false);
  assert.equal(which.solved(), false);
  store.set({ tempC: 37 }); // the visitor cools: credits the rescue's cooling, and one degree has now seen 37 only
  assert.equal(one.solved(), false);
  store.set({ tempC: 38 });
  assert.equal(one.solved(), true);
  cleanup();
});
