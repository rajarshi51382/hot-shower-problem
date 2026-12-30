// Run: node --test "tests/web/*.test.mjs"
// The opening plate must draw stored model voltages and nothing else, and must agree with the story and the nerve.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { ACTIVE_MV, outcomeSentence, pickRuns, timeWindow, scales, drawPlate, summary } from '../../web/js/plate-draw.js';
import { pickLoss, resultAt, COOL_C, WARM_C } from '../../web/js/story.js';

const json = async (path) => JSON.parse(await readFile(new URL(`../../web/data/${path}`, import.meta.url), 'utf8'));
const map = await json('failure_map.json');
const index = await json('traces/index.json');
const loss = pickLoss(map);
// Real results may have no nerve that arrives at 37 and fails at 38; the page then draws nothing (plate.js).
const trace = loss === null ? null : await json(`traces/all_k0_l${loss}.json`);
const runs = trace && pickRuns(trace, COOL_C, WARM_C);
const skip = runs ? false : 'no story nerve in the current data';

const WIDTHS = [{ width: 800, rowPitch: 27.7 }, { width: 344 }];   // desktop and phone layouts
const SHOWING = ['cool', 'warm'];
const UNTIL = [0.3, 1];
const TOL = 0.06;

const polylines = (svg) => [...svg.matchAll(/<polyline class="([^"]*)" data-node="([^"]*)" points="([^"]*)"\/>/g)].map((m) => ({
  classes: m[1].split(' '),
  node: Number(m[2]),
  points: m[3].split(' ').map((p) => p.split(',').map(Number)),
}));
const traces = (svg) => polylines(svg).filter((p) => p.classes.includes('plate-trace'));
const texts = (svg) => [...svg.matchAll(/<text[^>]*>([^<]*)<\/text>/g)].map((m) => m[1]);
const each = (fn) => { for (const size of WIDTHS) for (const showing of SHOWING) for (const until of UNTIL) fn({ ...size, lossPct: loss, showing, until }); };

test('the contract is exported', () => {
  assert.equal(ACTIVE_MV, 5);
  for (const fn of [outcomeSentence, pickRuns, timeWindow, scales, drawPlate, summary]) assert.equal(typeof fn, 'function');
});

test('1. every vertex of every trace is a stored sample at its own time and voltage', { skip }, () => {
  each((opts) => {
    const s = scales(trace, runs, opts);
    const svg = drawPlate(trace, runs, opts).svg;
    assert.equal((svg.match(/<polyline/g) || []).length, polylines(svg).length, 'every polyline is a tagged trace');
    const drawn = traces(svg);
    assert.ok(drawn.length >= trace.nodes.length, 'at least one line per node');
    for (const line of drawn) {
      const i = trace.nodes.indexOf(line.node);
      assert.ok(i >= 0, `node ${line.node} is in the file`);
      const run = line.classes.includes('is-ghost') ? runs.cool : runs[opts.showing];
      let prev = -1;
      for (const [px, py] of line.points) {
        const k = trace.time_ms.findIndex((t) => Math.abs(s.x(t) - px) <= TOL);
        assert.ok(k >= 0, `x ${px} is a stored time (${JSON.stringify(opts)})`);
        assert.equal(k, prev < 0 ? k : prev + 1, 'consecutive stored samples, none skipped');
        assert.ok(Math.abs(s.y(i, run.v_mv[i][k]) - py) <= TOL, `node ${line.node} sample ${k}: y ${py} is the stored voltage`);
        assert.ok(trace.time_ms[k] <= s.tMax + 1e-9, 'inside the time window');
        if (!line.classes.includes('is-ghost')) assert.ok(trace.time_ms[k] <= opts.until * s.tMax + 1e-9, 'not ahead of the time line');
        prev = k;
      }
    }
  });
});

test('1b. the finished sheet has one full line per node, and bold stretches only where the node left rest', { skip }, () => {
  for (const size of WIDTHS) for (const showing of SHOWING) {
    const opts = { ...size, lossPct: loss, showing, until: 1 };
    const s = scales(trace, runs, opts);
    const full = trace.time_ms.filter((t) => t <= s.tMax + 1e-9).length;
    const drawn = traces(drawPlate(trace, runs, opts).svg).filter((p) => !p.classes.includes('is-ghost'));
    const base = drawn.filter((p) => !p.classes.includes('is-active'));
    assert.deepEqual(base.map((p) => p.node), trace.nodes);
    for (const line of base) assert.equal(line.points.length, full);
    for (const line of drawn.filter((p) => p.classes.includes('is-active'))) {
      const i = trace.nodes.indexOf(line.node);
      const away = line.points.some(([px]) => {
        const k = trace.time_ms.findIndex((t) => Math.abs(s.x(t) - px) <= TOL);
        return Math.abs(runs[showing].v_mv[i][k] - s.rest) > ACTIVE_MV;
      });
      assert.ok(away, `node ${line.node}: a bold stretch holds a sample more than ${ACTIVE_MV} mV from rest`);
    }
  }
});

test('1c. scales: rest, time window and row spacing come from the data', { skip }, () => {
  const s = scales(trace, runs, { width: 800, rowPitch: 24 });
  assert.equal(s.rest, runs.cool.v_mv[0][0]);
  assert.equal(s.tMax, timeWindow(trace, runs.cool));
  assert.ok(s.tMax <= trace.time_ms.at(-1));
  assert.equal(s.tMax * 2, Math.round(s.tMax * 2), 'a multiple of 0.5 ms');
  const peak = Math.max(...runs.cool.v_mv.map((row) => trace.time_ms[row.indexOf(Math.max(...row))]));
  assert.ok(s.tMax >= Math.min(trace.time_ms.at(-1), peak + 0.75) - 1e-9);
  assert.equal(s.phone, false);
  assert.equal(s.rowY(1) - s.rowY(0), 24);
  assert.ok(Math.abs((s.y(0, s.rest) - s.y(0, s.rest + 140)) - 0.9 * 24) < 1e-9, '140 mV is 0.9 of a row');
  assert.equal(s.y(3, s.rest), s.rowY(3));
  assert.equal(s.x(0), 128);
  assert.equal(s.x(s.tMax), 780);
  const p = scales(trace, runs, { width: 344, rowPitch: 24 });
  assert.equal(p.phone, true);
  assert.equal(p.rowY(1) - p.rowY(0), 16);
  assert.equal(p.x(0), 58);
  assert.equal(p.x(p.tMax), 336);
  for (const size of WIDTHS) {
    const d = drawPlate(trace, runs, { ...size, lossPct: loss, showing: 'cool', until: 1 });
    const sc = scales(trace, runs, size);
    assert.equal(d.width, size.width);
    assert.equal(d.height, sc.height);
    assert.ok(sc.rowY(trace.nodes.length - 1) < d.height);
  }
});

test('2. red rows are exactly the nodes after the last node reached; a run that arrives has none', { skip }, () => {
  each((opts) => {
    const run = runs[opts.showing];
    const drawn = traces(drawPlate(trace, runs, opts).svg).filter((p) => !p.classes.includes('is-ghost'));
    const failed = [...new Set(drawn.filter((p) => p.classes.includes('is-fail')).map((p) => p.node))];
    const expected = run.arrives ? [] : trace.nodes.filter((node) => node > run.last_node);
    assert.deepEqual(failed, expected);
    for (const node of expected) {
      assert.ok(drawn.filter((p) => p.node === node).every((p) => p.classes.includes('is-fail')), `every line of node ${node} is marked`);
    }
  });
  assert.equal(runs.cool.arrives, true);
  assert.equal(runs.warm.arrives, false);
  assert.ok(trace.nodes.filter((node) => node > runs.warm.last_node).length > 0);
});

test('3. ring and "Arrived" when it arrives, cross and "Stopped here" when it fails, neither before the sweep ends', { skip }, () => {
  each((opts) => {
    const run = runs[opts.showing];
    const { svg } = drawPlate(trace, runs, opts);
    const words = texts(svg);
    const phone = opts.width < 600;
    const ring = svg.includes('class="plate-ring"'), cross = svg.includes('class="plate-cross"'), halo = svg.includes('class="plate-cross-halo"');
    if (opts.until < 1) {
      assert.equal(ring || cross || halo, false, 'no mark during the sweep');
      assert.equal(words.some((w) => /Arrived|Stopped here|Did not start/.test(w)), false);
      assert.ok(svg.includes('plate-now'), 'the time line is drawn');
      return;
    }
    assert.equal(svg.includes('plate-now'), false);
    assert.equal(ring, run.arrives);
    assert.equal(cross, !run.arrives);
    assert.equal(halo, !run.arrives);
    // The words are left out on phone, where the outcome sentence sits directly below the figure.
    assert.equal(words.includes('Arrived'), run.arrives && !phone);
    assert.equal(words.includes('Stopped here'), !run.arrives && !phone);
    assert.equal(words.includes('Did not start'), false);
  });
});

test('3b. a run that never starts says "Did not start" and every row is red', { skip }, () => {
  const never = { cool: runs.cool, warm: { ...runs.warm, last_node: null } };
  const { svg } = drawPlate(trace, never, { width: 800, rowPitch: 24, lossPct: loss, showing: 'warm', until: 1 });
  assert.ok(texts(svg).includes('Did not start'));
  assert.equal(texts(svg).includes('Stopped here'), false);
  const current = traces(svg).filter((p) => !p.classes.includes('is-ghost'));
  assert.ok(current.every((p) => p.classes.includes('is-fail')));
});

test('3c. labels: node numbers, the damaged stretch from the data, time and voltage scales', { skip }, () => {
  const first = trace.nodes[0], last = trace.nodes.at(-1);
  const hurt = trace.nodes.filter((node) => trace.damaged_nodes.includes(node));
  const desk = drawPlate(trace, runs, { width: 800, rowPitch: 24, lossPct: loss, showing: 'cool', until: 1 }).svg;
  const dw = texts(desk);
  assert.ok(dw.includes(`Start · ${first}`) && dw.includes(`End · ${last}`));
  for (const node of trace.nodes.slice(1, -1)) assert.ok(dw.includes(String(node)), `node ${node} is numbered`);
  assert.ok(dw.includes(`Damaged stretch: ${loss}% of the myelin stripped`));
  assert.ok(dw.includes('time →') && dw.includes('voltage ↑ 100 mV'));
  assert.equal(dw.filter((w) => / ms$/.test(w)).length, 1, 'one time label carries the unit');
  const phone = drawPlate(trace, runs, { width: 344, lossPct: loss, showing: 'cool', until: 1 }).svg;
  const pw = texts(phone);
  assert.ok(pw.includes('Damaged stretch'));
  for (const node of [first, last, hurt[0], hurt.at(-1)]) assert.ok(pw.includes(String(node)));
  assert.equal(pw.filter((w) => / ms$/.test(w)).length, 1);
  for (const svg of [desk, phone]) {
    assert.equal((svg.match(/class="plate-node/g) || []).length, trace.nodes.length);
    assert.equal((svg.match(/class="plate-node is-hurt"/g) || []).length, hurt.length);
    assert.equal((svg.match(/class="plate-lead"/g) || []).length, trace.nodes.length);
    assert.equal((svg.match(/class="plate-sleeve"/g) || []).length, trace.nodes.length - 1);
    assert.equal((svg.match(/class="plate-phantom"/g) || []).length, hurt.length - 1, 'one removed-myelin outline per damaged segment');
    assert.equal((svg.match(/class="plate-band"/g) || []).length, 1);
    assert.equal(/NaN|undefined|Infinity/.test(svg), false);
  }
});

test('4. pickRuns returns null when a temperature is missing or the voltages are malformed', { skip }, () => {
  assert.equal(pickRuns(trace, COOL_C, 99), null);
  assert.equal(pickRuns(trace, 12.345, WARM_C), null);
  assert.equal(pickRuns(null, COOL_C, WARM_C), null);
  assert.equal(pickRuns({}, COOL_C, WARM_C), null);
  const broken = (change) => ({ ...trace, runs: trace.runs.map((r) => (r.temp_c === WARM_C ? change(r) : r)) });
  assert.equal(pickRuns(broken((r) => ({ ...r, v_mv: undefined })), COOL_C, WARM_C), null);
  assert.equal(pickRuns(broken((r) => ({ ...r, v_mv: r.v_mv.slice(1) })), COOL_C, WARM_C), null);
  assert.equal(pickRuns(broken((r) => ({ ...r, v_mv: r.v_mv.map((row) => row.slice(1)) })), COOL_C, WARM_C), null);
  assert.equal(pickRuns(broken((r) => ({ ...r, v_mv: r.v_mv.map((row) => row.map(() => null)) })), COOL_C, WARM_C), null);
  assert.equal(pickRuns(broken((r) => ({ ...r, arrives: undefined })), COOL_C, WARM_C), null);
  const got = pickRuns(trace, COOL_C, WARM_C);
  assert.equal(got.cool.temp_c, COOL_C);
  assert.equal(got.warm.temp_c, WARM_C);
  assert.equal(got.cool, trace.runs.find((r) => r.temp_c === COOL_C), 'the stored run itself, not a copy');
});

test('4b. drawPlate is never called with null runs: it throws, so a missing run cannot be drawn', { skip }, () => {
  assert.throws(() => drawPlate(trace, null, { width: 800 }), TypeError);
  assert.throws(() => drawPlate(trace, pickRuns(trace, COOL_C, 99), { width: 800 }), TypeError);
});

test('4c. outcomeSentence is the story\'s sentence, with its no-break space', async () => {
  assert.equal(outcomeSentence({ temp_c: 37, arrives: true }), 'Nerve at 37\u00a0°C: the signal arrives.');
  assert.equal(outcomeSentence({ temp_c: 38, arrives: false }), 'Nerve at 38\u00a0°C: the signal fails.');
  // story.js builds the same string from a template; keep the two in step.
  const story = await readFile(new URL('../../web/js/story.js', import.meta.url), 'utf8');
  assert.ok(story.includes("`Nerve at ${s.tempC}${NB}°C: the signal ${arrives ? 'arrives' : 'fails'}.`"));
  assert.ok(story.includes("const NB = '\\u00a0';"));
});

test('5. agreement: the plate, the story and the nerve figure read the same nerve and the same outcomes', { skip }, () => {
  assert.ok(map.loss_pct.includes(loss));
  // nerve.js builds data/traces/{mechanism}_k{k}_l{loss}.json from index.json; the plate loads all_k0_l{loss}.json.
  assert.ok(index.loss_pct.includes(loss), 'index.json lists the story loss');
  assert.ok(index.mechanisms.includes('all'));
  assert.ok(index.k_block_pct.includes(0));
  assert.ok(index.temps_c.includes(COOL_C) && index.temps_c.includes(WARM_C));
  for (const temp of [COOL_C, WARM_C]) {
    const run = trace.runs.find((r) => r.temp_c === temp);
    assert.ok(run, `the trace file has ${temp} °C`);
    assert.equal(run.arrives, resultAt(map, loss, temp), `${temp} °C: trace and failure map agree`);
  }
  assert.notEqual(runs.cool.arrives, runs.warm.arrives);
});

test('6. the ghost of the cool run is complete at every point of the sweep, and absent while showing cool', { skip }, () => {
  for (const size of WIDTHS) {
    const s = scales(trace, runs, size);
    const full = trace.time_ms.filter((t) => t <= s.tMax + 1e-9).length;
    for (const until of [0, 0.01, 0.3, 0.5, 0.875, 1]) {
      const ghosts = traces(drawPlate(trace, runs, { ...size, lossPct: loss, showing: 'warm', until }).svg).filter((p) => p.classes.includes('is-ghost'));
      assert.deepEqual(ghosts.map((p) => p.node), trace.nodes, `one ghost line per node at until ${until}`);
      for (const ghost of ghosts) {
        assert.equal(ghost.points.length, full);
        assert.equal(ghost.classes.includes('is-fail'), false);
        const i = trace.nodes.indexOf(ghost.node);
        ghost.points.forEach(([px, py], k) => {
          assert.ok(Math.abs(s.x(trace.time_ms[k]) - px) <= TOL);
          assert.ok(Math.abs(s.y(i, runs.cool.v_mv[i][k]) - py) <= TOL);
        });
      }
      const cool = traces(drawPlate(trace, runs, { ...size, lossPct: loss, showing: 'cool', until }).svg);
      assert.equal(cool.some((p) => p.classes.includes('is-ghost')), false);
    }
  }
});

test('the sweep only ever adds samples, and is the same drawing for the same arguments', { skip }, () => {
  const opts = (until) => ({ width: 800, rowPitch: 24, lossPct: loss, showing: 'warm', until });
  let before = 0;
  for (const until of [0, 0.25, 0.5, 0.875, 1]) {
    const count = traces(drawPlate(trace, runs, opts(until)).svg).filter((p) => !p.classes.includes('is-ghost') && !p.classes.includes('is-active'))
      .reduce((sum, p) => sum + p.points.length, 0);
    assert.ok(count >= before);
    before = count;
  }
  assert.equal(drawPlate(trace, runs, opts(0.5)).svg, drawPlate(trace, runs, opts(0.5)).svg);
  assert.equal(drawPlate(trace, runs, { ...opts(1), until: undefined }).svg, drawPlate(trace, runs, opts(1)).svg, 'no until means finished');
});

test('summary states both outcomes and the stop node in plain text', { skip }, () => {
  const s = summary(trace, runs, loss);
  assert.equal(/[<>]/.test(s), false);
  assert.ok(s.includes(`${loss}% of the myelin`));
  assert.ok(s.includes(`At ${COOL_C}\u00a0°C the signal passes every node and arrives at node ${trace.nodes.at(-1)}`));
  assert.ok(s.includes(`At ${WARM_C}\u00a0°C the signal stops after node ${runs.warm.last_node} and does not arrive.`));
  assert.ok(s.startsWith('Model output, not a measurement.'));
});

test('the module is pure: no DOM, network, clock or randomness', async () => {
  const src = await readFile(new URL('../../web/js/plate-draw.js', import.meta.url), 'utf8');
  const code = src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
  for (const word of ['document', 'window', 'fetch(', 'Date', 'performance', 'Math.random', 'requestAnimationFrame', 'import ']) {
    assert.equal(code.includes(word), false, `plate-draw.js does not use ${word}`);
  }
});
