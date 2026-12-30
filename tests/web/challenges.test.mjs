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

// ---------- mount() flows ----------

const tick = () => new Promise(r => setTimeout(r, 5));
async function page(state, edit) {
  const data = structuredClone(HAND);
  edit?.(data);
  globalThis.fetch = async u => {
    const body = String(u).endsWith('failure_map.json') ? data : String(u).endsWith('index.json') ? INDEX : null;
    return body ? { ok: true, status: 200, json: async () => structuredClone(body) } : { ok: false, status: 404 };
  };
  document.activeElement = null;
  const root = new El('section');
  const store = createStore({ lossPct: 10, tempC: 37, kBlockPct: 0, mechanism: 'all', ...state });
  await C.mount(root, store);
  const cards = root.all(e => e.className.includes('ch-card')).map(n => ({
    node: n,
    status: () => n.all(e => e.className === 'ch-status')[0].textContent,
    text: () => n.textContent,
    solved: () => n.classList.contains('is-solved'),
    button: label => n.all(e => e.tag === 'button').find(b => b.textContent === label),
    async guess(i) { n.all(e => e.tag === 'input')[i].checked = true; await this.button('Lock in my guess').click(); await tick(); },
  }));
  return { root, store, cards };
}

test('page: one degree is not solved by the guess alone, only after testing 37 and 38 °C', async () => {
  // the page opens on a nerve that already fits the answer
  const { store, cards: [one] } = await page({ lossPct: 10, tempC: 37 });
  assert.equal(one.status(), '');
  await one.guess(1); // "A medium amount (10–15%)"
  assert.equal(one.solved(), false);
  assert.match(one.status(), /At 10% stripped the signal arrives at 37 °C\. Now warm this nerve to 38 °C\./);
  assert.equal(one.button('Lock in my guess'), undefined); // gone, and focus moved to the instruction
  assert.equal(document.activeElement.className, 'ch-say');
  assert.match(one.text(), /Now: 10% of the myelin stripped, 37\.0 °C, potassium block 0%, heat effect "Everything"\. The signal arrives\./);
  // hints away from the answer
  store.set({ lossPct: 5 });
  assert.match(one.status(), /At 5% stripped the signal still arrives at 38 °C\. Try more damage\./);
  store.set({ lossPct: 20 });
  assert.match(one.status(), /At 20% stripped the signal already fails at 37 °C\. Try less damage\./);
  store.set({ lossPct: 15 }); // the fail-return-fail nerve is not a solution
  assert.match(one.status(), /already fails below 37 °C.*Try less damage\./);
  store.set({ tempC: 38 });
  assert.equal(one.solved(), false);
  store.set({ lossPct: 10, tempC: 37, mechanism: 'k_channels' });
  assert.match(one.status(), /Set the heat effect to "Everything"/);
  // the card's own buttons drive the shared controls
  store.set({ mechanism: 'all' });
  one.button('Set 38 °C').click();
  assert.equal(store.get().tempC, 38);
  assert.equal(one.solved(), true);
  assert.match(one.status(), /^Solved\. With 10% of the myelin stripped.*happens at 10%\. Your guess, "A medium amount \(10–15%\)", was right\./);
  one.button('More myelin stripped').click();
  assert.equal(store.get().lossPct, 15);
});

test('page: one degree marks a wrong guess as wrong, and reports when no nerve fits', async () => {
  const { store, cards: [one] } = await page({ lossPct: 0, tempC: 38 });
  await one.guess(2); // "A lot (20–25%)"
  store.set({ lossPct: 10 });
  assert.equal(one.solved(), false);
  assert.match(one.status(), /fails at 38 °C\. Now check this nerve at 37 °C\./);
  store.set({ tempC: 37 });
  assert.equal(one.solved(), true);
  assert.match(one.status(), /Your guess, "A lot \(20–25%\)", was not quite right\./);

  const none = await page({}, m => { const c = curveOf(m, 'all', 0); c.arrives = c.arrives.map(r => r.map(() => true)); });
  await none.cards[0].guess(0);
  assert.equal(none.cards[0].status(), 'None of the myelin-loss values we tested arrives at 37 °C and fails at 38 °C.');
  assert.equal(none.cards[0].solved(), false);
});

test('page: rescue credits a way only when the signal really arrives', async () => {
  const { store, cards: [one, res] } = await page({ lossPct: 0, tempC: 37 });
  await res.button('Show me a failing nerve').click();
  await tick();
  assert.equal(res.button('Show me a failing nerve'), undefined);
  assert.equal(document.activeElement.tag, 'input'); // focus moved to the new question
  assert.match(res.status(), /A failing nerve is ready/);
  assert.match(res.text(), /A nerve with 10% of the myelin stripped from each damaged segment fails at 38\.0 °C/);
  await res.guess(0); // "Cooling it down"
  assert.deepEqual({ ...store.get() }, { lossPct: 10, tempC: 38, kBlockPct: 0, mechanism: 'all' });
  assert.equal(one.solved(), false); // setting up this nerve must not solve another card
  assert.match(res.status(), /^The signal fails\. Still to find: cooling .* and potassium block/);
  store.set({ tempC: 38.5, kBlockPct: 50 }); // blocked, but the signal still fails here
  assert.match(res.status(), /^The signal fails\. Still to find: cooling .* and potassium block/);
  store.set({ lossPct: 20 });
  assert.match(res.status(), /Keep the myelin stripped at 10%/);
  res.button('Back to the failing nerve').click();
  res.button('Cooler').click();
  assert.equal(store.get().tempC, 37.5);
  assert.match(res.status(), /^The signal arrives\. Still to find: potassium block/);
  assert.equal(res.solved(), false);
  store.set({ tempC: 38 });
  res.button('More potassium block').click();
  assert.equal(store.get().kBlockPct, 50);
  assert.equal(res.solved(), true);
  assert.match(res.status(), /^Solved\. In this model, you brought the signal back by cooling and blocking potassium channels\. You guessed "Cooling it down"; the model results say "Both work"\. Why, in this model: /);
});

test('page: rescue does not credit cooling at a cooler temperature where the signal still fails', async () => {
  // the 10% nerve fails at 36.5 as well as from 37.5 up
  const { store, cards: [, res] } = await page({}, m => { curveOf(m, 'all', 0).arrives[2] = row('101000'); });
  await res.button('Show me a failing nerve').click(); await tick();
  await res.guess(2);
  assert.equal(store.get().tempC, 38);
  store.set({ tempC: 36.5 });
  assert.match(res.status(), /^The signal fails\. Still to find: cooling/);
  store.set({ tempC: 38, kBlockPct: 50 });
  assert.equal(res.solved(), false);
  assert.match(res.status(), /^The signal arrives\. Still to find: cooling/);
  store.set({ tempC: 37, kBlockPct: 0 });
  assert.equal(res.solved(), true);
});

test('page: rescue reports a one-way answer and a no-way answer', async () => {
  const onlyCooling = await page({}, m => { curveOf(m, 'all', 50).arrives[2] = row('000000'); });
  let res = onlyCooling.cards[1];
  await res.button('Show me a failing nerve').click(); await tick();
  await res.guess(2);
  onlyCooling.store.set({ tempC: 37 });
  assert.equal(res.solved(), true);
  assert.match(res.status(), /brought the signal back by cooling\. In these results that is the only way that works; potassium block alone does not\. You guessed "Both work"; the model results say "Cooling it down"\./);

  const neither = await page({}, m => {
    // only the 10% nerve has an exact failure temperature, and nothing brings it back
    const a = curveOf(m, 'all', 0);
    a.status = a.status.map((s, i) => (i === 2 ? 'ok' : 'conducts_to_max'));
    a.failure_temp_c = a.failure_temp_c.map((f, i) => (i === 2 ? 35.9 : null));
    a.arrives = a.arrives.map((r, i) => r.map(() => i !== 2));
    curveOf(m, 'all', 50).arrives[2] = row('000000');
  });
  res = neither.cards[1];
  await res.button('Show me a failing nerve').click(); await tick();
  await res.guess(3);
  assert.equal(res.solved(), true);
  assert.match(res.status(), /You guessed "Neither works"\. In these model results neither works/);
});

test('page: which heat effect is marked for the nerve fixed at the guess', async () => {
  const { store, cards: [, , eff] } = await page({ lossPct: 10 });
  await eff.guess(0); // sodium-channel shut-off
  assert.match(eff.text(), /Your guess is for the nerve with 10% of the myelin stripped from each damaged segment and 0% potassium block\./);
  assert.match(eff.status(), /Seen so far: none\. Try both\./);
  store.set({ mechanism: 'na_inactivation' });
  assert.match(eff.status(), /Seen so far: sodium-channel shut-off\. Try both\./);
  // another nerve does not count, and does not change what the guess is marked against
  store.set({ lossPct: 20, mechanism: 'k_channels' });
  assert.equal(eff.solved(), false);
  assert.match(eff.status(), /Set the myelin stripped back to 10% and the potassium block to 0%/);
  eff.button('Heat on: Potassium channels').click();
  assert.deepEqual({ ...store.get() }, { lossPct: 10, tempC: 37, kBlockPct: 0, mechanism: 'k_channels' });
  assert.equal(eff.solved(), true);
  assert.match(eff.status(), /^Solved\. When heat acts only on sodium-channel shut-off, the nerve with 10% stripped fails at 38\.0 °C; when it acts only on potassium channels, it fails at 37\.5 °C\. So heat on potassium channels, on its own, stops this nerve's signal at a lower temperature\. You guessed "sodium-channel shut-off", which was not what this model shows\./);
});

test('page: which heat effect marks right guesses right, including a tie', async () => {
  // both single-effect failures must lie above 37 °C for a nerve to be graded
  const tie = await page({ lossPct: 15 }, m => { curveOf(m, 'na_inactivation', 0).failure_temp_c[3] = 37.3; curveOf(m, 'k_channels', 0).failure_temp_c[3] = 37.4; });
  await tie.cards[2].guess(2);
  tie.store.set({ mechanism: 'k_channels' });
  tie.store.set({ mechanism: 'na_inactivation' });
  assert.match(tie.cards[2].status(), /So the two are about the same for this nerve\. You guessed "about the same", which was right\./);

  const na = await page({ lossPct: 5 }, m => { curveOf(m, 'na_inactivation', 0).failure_temp_c[1] = 37.8; curveOf(m, 'na_inactivation', 0).status[1] = 'ok'; });
  await na.cards[2].guess(0);
  na.store.set({ mechanism: 'k_channels' });
  na.store.set({ mechanism: 'na_inactivation' });
  assert.match(na.cards[2].status(), /fails at 37\.8 °C; when it acts only on potassium channels, it fails at 38\.3 °C\. So heat on sodium-channel shut-off, on its own.*You guessed "sodium-channel shut-off", which was right\./);
});

test('page: which heat effect is not graded on a nerve that already fails at 37 °C', async () => {
  // at 20% sodium-only fails at 36.4 °C, and at 15% at 37.0 °C: below the 37 °C the other parts are held at
  const { store, cards: [, , eff] } = await page({ lossPct: 20 });
  await eff.guess(0);
  assert.equal(store.get().lossPct, 10);
  assert.match(eff.text(), /With 20% of the myelin stripped, the signal already fails at or below 37 °C.*would describe cooling, not warming\. We have moved the myelin stripped to 10%/);
  assert.equal(C.answerableLoss(hand(), INDEX, 0, 20, 37), 10);
  assert.equal(C.answerableLoss(hand(), INDEX, 50, 10, 37), null); // sodium-only fails at exactly 37.0 °C
});

test('page: a card is not solved by another card setting the page, and "Now" follows the page after solving', async () => {
  const { store, cards: [one, res, eff] } = await page({ lossPct: 10, tempC: 37 });
  await one.guess(1);
  assert.match(one.status(), /arrives at 37 °C\. Now warm this nerve to 38 °C\./);
  await res.button('Show me a failing nerve').click(); await tick();
  await res.guess(2); // locking puts the page on the failing nerve
  assert.deepEqual([store.get().lossPct, store.get().tempC], [10, 38]);
  assert.equal(one.solved(), false);
  assert.match(one.status(), /fails at 38 °C\. Now check this nerve at 37 °C\./);
  // the visitor's own test still solves it
  one.button('Set 37 °C').click();
  assert.equal(one.solved(), false);
  one.button('Set 38 °C').click();
  assert.equal(one.solved(), true);
  one.button('Less myelin stripped').click();
  one.button('Set 37 °C').click();
  assert.match(one.text(), /Now: 5% of the myelin stripped, 37\.0 °C, potassium block 0%, heat effect "Everything"\. The signal arrives\./);
  assert.match(res.text(), /Now: 5% of the myelin stripped, 37\.0 °C/);
  // the heat-effect card moving the loss at lock does not count as a test either
  const b = await page({ lossPct: 20, tempC: 38 });
  await b.cards[0].guess(1);
  b.store.set({ lossPct: 10, tempC: 37 });
  b.store.set({ lossPct: 20, tempC: 38 });
  await b.cards[2].guess(0); // moves the loss to 10% at 38 °C
  assert.equal(b.store.get().lossPct, 10);
  assert.equal(b.cards[0].solved(), false);
});

test('page: which heat effect never grades a nerve the model cannot decide', async () => {
  // at 0% neither effect alone stops the nerve in the tested range
  const { store, cards: [, , eff] } = await page({ lossPct: 0 });
  await eff.guess(2); // "About the same"
  assert.equal(store.get().lossPct, 5); // moved to the nearest nerve that can answer
  assert.match(eff.text(), /With 0% of the myelin stripped, neither heat effect on its own gives a failure temperature inside the tested range \(36 to 38\.5 °C\).*We have moved the myelin stripped to 5%/);
  store.set({ mechanism: 'na_inactivation' });
  store.set({ mechanism: 'k_channels' });
  assert.equal(eff.solved(), true);
  assert.match(eff.status(), /You guessed "about the same", which was not what this model shows\./);

  // no nerve at all can answer: the card says so and is not marked solved
  const none = await page({ lossPct: 10 }, m => {
    for (const c of m.curves) if (c.mechanism !== 'all') { c.status = c.status.map(() => 'conducts_to_max'); c.failure_temp_c = c.failure_temp_c.map(() => null); }
  });
  await none.cards[2].guess(2);
  assert.match(none.cards[2].status(), /so this challenge cannot be answered\.$/);
  assert.equal(none.cards[2].solved(), false);
  assert.equal(document.activeElement.className, 'ch-status');
});
