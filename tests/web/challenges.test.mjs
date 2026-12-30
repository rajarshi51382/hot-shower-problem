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

test('mechanism comparison uses bounds, and both past the same end is undecided, not a tie', () => {
  // Settings come from the data, so the final grid cannot break this for the wrong reason.
  const damaged = index.loss_pct.filter((l) => l > 0);
  const mid = damaged[damaged.length >> 1] ?? index.loss_pct[0];
  const r = C.compareMechanisms(baseMap, k0, mid);
  assert.ok(r.undecided || ['na_inactivation', 'k_channels', 'same'].includes(r.winner));
  // A loss where both single heat effects conduct to the top of the range cannot be decided.
  const status = (m, l) => baseMap.curves.find((c) => c.mechanism === m && c.k_block_pct === k0)?.status[baseMap.loss_pct.indexOf(l)];
  const bothConduct = index.loss_pct.find((l) => status('na_inactivation', l) === 'conducts_to_max' && status('k_channels', l) === 'conducts_to_max');
  if (bothConduct !== undefined) {
    const b = C.compareMechanisms(baseMap, k0, bothConduct);
    assert.equal(b.undecided, true);
    assert.equal(b.winner, null);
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

test('the heat-effect strips use a temperature where the two effects differ, from the data', () => {
  const map = C.withTraces(baseMap);
  const damaged = index.loss_pct.filter((l) => l > 0);
  for (const loss of damaged) {
    const v = C.effectsContrast(map, index, k0, loss, 37);
    assert.ok(index.temps_c.includes(v.tempC));
    assert.equal(v.na, C.arrivesAt(map, 'na_inactivation', k0, loss, v.tempC));
    assert.equal(v.k, C.arrivesAt(map, 'k_channels', k0, loss, v.tempC));
    const differs = index.temps_c.some((t) => {
      const a = C.arrivesAt(map, 'na_inactivation', k0, loss, t), b = C.arrivesAt(map, 'k_channels', k0, loss, t);
      return a != null && b != null && a !== b;
    });
    if (differs) assert.notEqual(v.na, v.k, `loss ${loss}`);
  }
});

test('cross-talk guard: setups are wrapped, every check listens only when active, challenge 1 waits for 37 and 38', async () => {
  const src = await readFile(new URL('js/challenges.js', WEB), 'utf8');
  const code = src.replace(/\/\/.*$/gm, '');
  // No card writes the store directly: only setUp() does, inside try/finally.
  assert.equal((code.match(/store\.set\(/g) || []).length, 1);
  assert.match(code, /settingUp = true;\s*try \{ store\.set\(values\); \} finally \{ settingUp = false; \}/);
  // Each of the three checks returns early unless this card is listening.
  assert.equal((code.match(/!listening\(c\)\) return;/g) || []).length, 3);
  // Challenge 1 tracks what the reader saw at 37 and 38 for one loss before solving.
  assert.ok(code.includes('s.a37 && s.f38'));
  assert.ok(code.includes('Now part 2: find the tipping point'));
  // The guess reveal is not in the solved text any more.
  const solvedText = code.slice(code.indexOf('if (s.a37 && s.f38)'), code.indexOf('say(c, s.a37'));
  assert.ok(!solvedText.includes('reveal()'));
});

test('potassium framing links to the evidence section, and "Solved" is real text', async () => {
  const src = await readFile(new URL('js/challenges.js', WEB), 'utf8');
  assert.ok(src.includes("h('a', { href: '#evidence' }, 'Published work that limits our story')"));
  assert.ok(src.includes('not a drug dose: in rat fibers, a potassium-channel blocker at clinical doses did not consistently do this'));
  assert.ok(!/fampridine/i.test(src));
  const css = await readFile(new URL('css/challenges.css', WEB), 'utf8');
  assert.ok(!/::after\s*\{[^}]*content:\s*"[^"]*solved/i.test(css));
  assert.ok(src.includes("h('span', { class: 'ch-badge' }, icon('check'), 'Solved')"));
});

test('challenge 1: the verdict comes first in the focused block, the setup line goes when part 2 starts, and solving keeps it', async () => {
  const code = (await readFile(new URL('js/challenges.js', WEB), 'utf8')).replace(/\/\/.*$/gm, '');
  const one = code.slice(code.indexOf('function oneDegree'), code.indexOf('function rescue('));
  assert.ok(!one.includes('say(c, reveal())'), 'the verdict is not only in the live status line');
  assert.match(one, /first = tryNext\(c, reveal\(\), part2\);/);
  // The setup line sits after the verdict, before the button.
  assert.match(one, /first\.querySelector\('\.ch-goto-row'\)\.before\(h\('p', \{ class: 'ch-try-setup' \}/);
  // Part 2 removes the 45 °C setup line and the used button before the new instruction.
  const part2 = one.slice(one.indexOf('part2 = h('), one.indexOf("'Now part 2"));
  assert.ok(part2.indexOf(".ch-try-setup')?.remove()") < part2.indexOf('tryNext(c,'));
  assert.ok(part2.includes(".ch-goto-row')?.remove()"));
  // solved() rewrites only the status line, never the body that holds the verdict.
  const sol = code.slice(code.indexOf('function solved'), code.indexOf('const word'));
  assert.ok(!/c\.body\.(replaceChildren|textContent|innerHTML)/.test(sol));
  // tryNext keeps the nerve quiet while focus moves.
  assert.match(code, /function tryNext\(c, text, \.\.\.buttons\) \{\s*hold\(\);/);
});

test('challenge 1 safety framing: no "fever", and the whole-body warning follows the safety margin', async () => {
  const src = await readFile(new URL('js/challenges.js', WEB), 'utf8');
  assert.ok(!/fever/i.test(src));
  assert.ok(src.includes(', hotter than a living body can safely reach; only a model can test this'));
  assert.match(src, /Its safety margin is that big\. ' \+\s*'That is the nerve on its own: a whole body that hot would be in serious danger\.'/);
});

test('challenge 1 solved message joins the losses with "and"', async () => {
  assert.equal(C.andList([]), '');
  assert.equal(C.andList(['13%']), '13%');
  assert.equal(C.andList(['13%', '14%']), '13% and 14%');
  assert.equal(C.andList(['12%', '13%', '14%']), '12%, 13% and 14%');
  const src = await readFile(new URL('js/challenges.js', WEB), 'utf8');
  assert.ok(src.includes('In the steps we tested, that happens at ${andList(good.map(l => `${l}%`))}. '));
  assert.ok(!src.includes("join('%, ')"));
});

test('challenge 2 does not give the answer away: one neutral prompt, and the status lists only what was found', async () => {
  const src = await readFile(new URL('js/challenges.js', WEB), 'utf8');
  const code = src.replace(/\/\/.*$/gm, '');
  // The prompt is one constant whatever the data says.
  assert.match(code, /tryNext\(c, RESCUE_PROMPT,/);
  assert.ok(!/find both ways|Still to find/i.test(code));
  assert.ok(!/both/i.test(C.RESCUE_PROMPT));
  assert.match(C.RESCUE_PROMPT, /Try lowering the temperature, and separately try keeping the temperature and raising the potassium block\.$/);
  // The status never names a way that has not been found yet.
  const none = { cooling: false, block: false };
  assert.equal(C.rescueProgress(false, none), 'The signal fails. Found so far: nothing yet.');
  assert.equal(C.rescueProgress(true, { cooling: true, block: false }), 'The signal arrives. Found so far: cooling.');
  assert.equal(C.rescueProgress(false, { cooling: false, block: true }), 'The signal fails. Found so far: potassium block.');
  assert.equal(C.rescueProgress(true, { cooling: true, block: true }), 'The signal arrives. Found so far: cooling and potassium block.');
  assert.match(C.rescueProgress(true, none, true), /^The signal arrives\. You changed both at once; try one at a time\. Found so far: nothing yet\.$/);
  // The card still solves once every way that works in the data is found, and then says which.
  assert.ok(code.includes("const need = ['cooling', 'block'].filter(k => opts[k]);"));
  assert.ok(code.includes('if (need.every(k => got[k]))'));
  assert.ok(code.includes('You brought the signal back by ${ways}.${only}'));
});

test('impact-first copy, retry on a failed load, the next link, and one pair of outcome words', async () => {
  const src = await readFile(new URL('js/challenges.js', WEB), 'utf8');
  const { IMPACT, INTRO, ERROR_TEXT } = await import(new URL('js/challenges.js', WEB).href);
  assert.equal(IMPACT, 'Guessing first is the quickest way to see why warmth can switch symptoms on, and off again, for some people with MS.');
  assert.equal(INTRO, 'Make a guess, then use the controls to find out. The answers come from the model results, so they may surprise you.');
  // The stake is the first thing in the intro, before the instruction.
  assert.ok(src.includes("h('p', { class: 'ch-intro' }, h('span', { class: 'ch-impact' }, IMPACT), ' ', INTRO)"));
  // Goals: the model qualifier stays, and neither goal gives away the answer the data decides.
  assert.ok(src.includes('then add damage until one degree of warming stops the signal in this model.'));
  assert.ok(src.includes('A damaged nerve has stopped carrying its signal in the warmth. Find out what lets it through again.'));
  assert.ok(!/shrugs off/.test(src));
  assert.ok(!/version of cooling down/.test(src));
  assert.equal((src.match(/in this version of the model/g) || []).length, 2);
  // A failed load: heading kept, an alert, and a button that builds again.
  assert.equal(ERROR_TEXT, 'We couldn\u2019t load the challenges. Try again. If that doesn\u2019t help, check your connection.');
  assert.ok(src.includes("h('p', { class: 'ch-error', role: 'alert' }, ERROR_TEXT)"));
  assert.match(src, /const ok = await build\(\);/);
  assert.ok(!/Try refreshing the page/.test(src));
  // The section ends by handing the reader on.
  assert.ok(src.includes("h('a', { class: 'ch-next', href: '#mechanism' }, 'Next: which heat effect?'"));
  const css = await readFile(new URL('css/challenges.css', WEB), 'utf8');
  assert.match(css, /\.ch-next \{[^}]*min-height: 44px/);
  // Outcome words in the captions are "arrives" and "fails", like the rest of the page.
  assert.ok(src.includes("const word = a => (a ? 'arrives' : 'fails');"));
  // The setup line points at the bar that shows the new state.
  assert.ok(src.includes('(see the bar at the bottom of the screen).'));
});
