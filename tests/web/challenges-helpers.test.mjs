// Helper tests ported from rajarshi51382's site-pass-real-data branch (fff8ce6).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

// ---------- a very small DOM, enough to drive mount() ----------
// Set up before challenges.js is imported. Each test file runs in its own process.
class El {
  constructor(tag) {
    this.tag = tag; this.kids = []; this.attrs = {}; this.ls = {}; this.className = '';
    this.disabled = false; this.checked = false; this._t = null; this.parent = null;
    this.classList = { add: c => { this.className += ` ${c}`; }, contains: c => this.className.split(' ').includes(c) };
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
    throw new Error(`stub does not support ${sel}`);
  }
}
globalThis.document = { createElement: t => new El(t), createTextNode: t => ({ text: t }), activeElement: null };

// URL objects (not .pathname) so this works on Windows drive letters and paths with spaces.
const WEB = new URL('../../web/', import.meta.url);
const C = await import(new URL('js/challenges.js', WEB).href);
const { createStore } = await import(new URL('js/store.js', WEB).href);
const rj = async f => JSON.parse(await readFile(new URL(`data/${f}`, WEB), 'utf8'));
const realMap = await rj('failure_map.json');
const realIndex = await rj('traces/index.json');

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
const noGrid = m => { delete m.temps_c; for (const c of m.curves) delete c.arrives; };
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
  const map = hand(noGrid);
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
  assert.deepEqual(C.oneDegreeLosses(hand(noGrid), INDEX, 'all', 0), [10]);
});

test('loss bins: exact labels, every loss once', () => {
  const bins = C.lossBins([25, 0, 5, 10, 15, 20]);
  assert.deepEqual(bins.map(b => b.label), ['A little (0–5%)', 'A medium amount (10–15%)', 'A lot (20–25%)']);
  assert.deepEqual(bins.map(b => b.values), [[0, 5], [10, 15], [20, 25]]);
  assert.deepEqual(C.lossBins([4]).map(b => b.label), ['A little (4%)']);
  const real = C.lossBins(realIndex.loss_pct);
  assert.deepEqual(real.flatMap(b => b.values), [...realIndex.loss_pct].sort((a, b) => a - b));
});

test('rescue start and options: exact answers, with and without a grid', () => {
  for (const map of [hand(), hand(noGrid)]) {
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
  const g = hand(noGrid);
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
  const map = C.withTraces(realMap);
  const k0 = Math.min(...realIndex.k_block_pct);
  const s = C.rescueStart(map, realIndex);
  if (s) assert.equal(C.arrivesAt(map, s.mechanism, s.kBlockPct, s.lossPct, s.tempC), false);
  for (const l of C.oneDegreeLosses(map, realIndex, 'all', k0)) assert.ok(realIndex.loss_pct.includes(l));
  for (const l of realIndex.loss_pct) {
    const r = C.compareMechanisms(realMap, k0, l);
    if (r) assert.ok(r.undecided ? r.winner === null : ['na_inactivation', 'k_channels', 'same'].includes(r.winner));
  }
});
