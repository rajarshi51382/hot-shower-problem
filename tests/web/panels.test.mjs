import test from 'node:test';
import assert from 'node:assert/strict';
import { baselineOf, spread, summary } from '../../web/js/sensitivity.js';
import { textFor } from '../../web/js/mechanism.js';
const cases=[{id:'a',loss_at_37_5c:10},{id:'baseline',loss_at_37_5c:11.3},{id:'c',loss_at_37_5c:null},{id:'d',loss_at_37_5c:14}];
test('baseline by id, else first', () => { assert.equal(baselineOf(cases).id,'baseline'); assert.equal(baselineOf([{id:'x'}]).id,'x'); });
test('spread ignores nulls', () => assert.deepEqual(spread(cases),{min:10,max:14}));
test('summary', () => { assert.match(summary(cases), /about 11\.3%.*10% to 14%/); assert.match(summary([]), /Not enough/); });
test('unknown mechanism gets a readable label', () => { assert.equal(textFor('all').label,'Everything'); assert.equal(textFor('new_thing').label,'new thing'); });
import { valueAtLoss } from '../../web/js/sensitivity.js';
test('valueAtLoss nearest, ties lower, nulls and range', () => {
  const c = { loss_pct:[8,12,16], failure_temp_c:[40,null,36] };
  assert.deepEqual(valueAtLoss(c,10), { tempC:40, lossPct:8 });
  assert.equal(valueAtLoss(c,12), null);
  assert.equal(valueAtLoss(c,4), null);
  assert.deepEqual(valueAtLoss(c,15), { tempC:36, lossPct:16 });
});
test('intro names a non-baseline reference case', async () => {
  const { intro } = await import('../../web/js/sensitivity.js');
  const mk = (id, ts) => ({ id, label: id === 'x' ? 'Case X' : id, loss_pct: [12, 14], failure_temp_c: ts, status: ['ok', 'ok'] });
  const cs = [mk('x', [38, 37]), mk('y', [40, 39])];
  assert.match(intro(cs, {}, 13), /first case, "Case X"\. With it, the model nerve \(13%\u00a0stripped\) fails at about 37\.5\u00a0°C\./);
  assert.match(summary([{id:'x',label:'Case X',loss_at_37_5c:10},{id:'y',label:'Y',loss_at_37_5c:12}]), /first case, "Case X"/);
});
import { readFile } from 'node:fs/promises';
test('"Which heat effect?" is a heading inside the legend, so heading navigation finds it', async () => {
  const src = await readFile(new URL('../../web/js/mechanism.js', import.meta.url), 'utf8');
  assert.match(src, /<legend[^>]*>\s*<h2[^>]*>Which heat effect\?<\/h2>\s*<\/legend>/);
});
test('heat-effect radios: the label is the name and the detail is the description, read with a pause', async () => {
  const src = await readFile(new URL('../../web/js/mechanism.js', import.meta.url), 'utf8');
  assert.ok(src.includes('aria-labelledby="${name}-${id}-l" aria-describedby="${name}-${id}-d"'));
  assert.ok(src.includes('<span class="mech-label" id="${name}-${id}-l"></span><span class="mech-detail" id="${name}-${id}-d"></span>'));
});
test('summary keeps one decimal so a narrow spread is not hidden', () => {
  const s = summary([{ id: 'baseline', label: 'Main', loss_at_37_5c: 13.2 }, { id: 'b', label: 'B', loss_at_37_5c: 13.6 }]);
  assert.match(s, /about 13\.2%.*from 13\.2% to 13\.6%/);
});

test('estimateAtLoss: tested value, straight line between tested neighbours, else nearest', async () => {
  const { estimateAtLoss } = await import('../../web/js/sensitivity.js');
  const c = { loss_pct: [8, 10, 12, 14], failure_temp_c: [41, 39, 38.2, 37], status: ['ok', 'ok', 'ok', 'ok'] };
  assert.deepEqual(estimateAtLoss(c, 12), { tempC: 38.2, lossPct: 12, estimated: false });
  const v = estimateAtLoss(c, 13);
  assert.ok(v.estimated && Math.abs(v.tempC - 37.6) < 1e-9);
  const gap = { loss_pct: [8, 10, 12], failure_temp_c: [41, null, 38], status: ['ok', 'conducts_to_max', 'ok'] };
  assert.equal(estimateAtLoss(gap, 10), null);
  assert.equal(estimateAtLoss(gap, 9).estimated, undefined); // no straight line across an untested value: nearest instead
});

test('summary names the out-of-range cases instead of hiding them', async () => {
  const { summary } = await import('../../web/js/sensitivity.js');
  const grid = [8, 10, 12, 14, 16, 18, 20];
  const cs = [
    { id: 'baseline', label: 'Main settings', loss_pct: grid, loss_at_37_5c: 13.2 },
    { id: 'lo', label: 'Lo', loss_pct: grid, loss_at_37_5c: 8.37 },
    { id: 'hi', label: 'Hi', loss_pct: grid, loss_at_37_5c: 19.69 },
    { id: 'never', label: 'Never', loss_pct: grid, loss_at_37_5c: null },
    { id: 'already', label: 'Already', loss_pct: grid, loss_at_37_5c: null },
  ];
  const meta = { summary: { loss_at_37_5c_null: { never: 'never_falls_to_37_5c', already: 'already_below_37_5c' } } };
  const s = summary(cs, meta);
  assert.match(s, /^With our main settings, the model nerve fails at 37\.5\u00a0°C once about 13\.2%/);
  assert.doesNotMatch(s, /Main settings/);
  assert.match(s, /ranges from below 8% to above 20%, the edges of what we tested \(2 of 5 settings fall outside that range\)\./);
  assert.doesNotMatch(s, /8\.4%|19\.7%/);
  // Only one side out of range: the other end stays the real value.
  const one = summary(cs.filter(c => c.id !== 'already'), { summary: { loss_at_37_5c_null: { never: 'never_falls_to_37_5c' } } });
  assert.match(one, /from 8\.4% to above 20%, the edge of what we tested \(1 of 4 settings falls outside that range\)/);
  // No meta: the side is inferred from the curve when every tested temperature is on one side of 37.5 °C.
  const inferred = summary([...cs.slice(0, 3), { id: 'x', loss_pct: [8, 10], failure_temp_c: [40, 39], loss_at_37_5c: null }]);
  assert.match(inferred, /to above 20%/);
  // Nothing out of range: the original wording.
  assert.match(summary(cs.slice(0, 3), meta), /that number ranges from 8\.4% to 19\.7%\.$/);
});

test('topMovers: main case plus the 5 farthest, out-of-range cases first', async () => {
  const { topMovers } = await import('../../web/js/sensitivity.js');
  const grid = [8, 10, 12, 14, 16, 18, 20];
  const mk = (id, v) => ({ id, label: id, loss_pct: grid, loss_at_37_5c: v });
  const cs = [mk('baseline', 13.2), mk('near', 13.3), mk('a', 8.37), mk('b', 19.69), mk('c', 10.2), mk('d', 15.9),
    mk('never', null), mk('already', null), mk('unknown', null), mk('e', 12.9)];
  const meta = { summary: { loss_at_37_5c_null: { never: 'never_falls_to_37_5c', already: 'already_below_37_5c' } } };
  assert.deepEqual(topMovers(cs, meta).map(c => c.id), ['baseline', 'never', 'already', 'b', 'a', 'c']);
  assert.deepEqual(topMovers(cs.slice(0, 3), meta).map(c => c.id), ['baseline', 'a', 'near']);
});

test('real data: summary is honest about the 7 out-of-range settings and the pattern sentence applies', async () => {
  const { summary, topMovers } = await import('../../web/js/sensitivity.js');
  const data = JSON.parse(await readFile(new URL('../../web/data/sensitivity.json', import.meta.url), 'utf8'));
  const s = summary(data.cases, data.meta);
  const nulls = data.cases.filter(c => c.loss_at_37_5c == null).length;
  assert.match(s, new RegExp(`below 8% to above 20%.*\\(${nulls} of ${data.cases.length} settings fall outside`));
  const top = topMovers(data.cases, data.meta);
  assert.equal(top.length, 6);
  assert.equal(top[0].id, 'baseline');
  assert.equal(data.meta.summary.more_damage_always_lowers_failure_temp_on_grid, true);
});

test('sensitivity panel: case-name buttons instead of focusable rows, full list collapsed by default', async () => {
  const src = await readFile(new URL('../../web/js/sensitivity.js', import.meta.url), 'utf8');
  assert.doesNotMatch(src, /tabIndex/);
  for (const k of ['ArrowUp', 'ArrowDown']) assert.ok(!src.includes(`'${k}'`), k);
  assert.match(src, /btn\.type = 'button'/);
  assert.match(src, /setAttribute\('aria-pressed', 'false'\)/);
  assert.match(src, /Press a case name, or hover a row, to highlight its line\./);
  assert.doesNotMatch(src, /Use the arrow keys/);
  assert.match(src, /<details class="sens-all">\s*<summary>Show all \$\{cases\.length\} settings we tested<\/summary>/);
  const css = await readFile(new URL('../../web/css/panels.css', import.meta.url), 'utf8');
  assert.match(css, /@media \(max-width: 600px\)[\s\S]*td\[data-label\]::before/);
  assert.doesNotMatch(css.slice(css.indexOf('/* sensitivity chart */')), /hyphens: auto/);
});

test('defaultRows pins the n² case as row 2 without duplicating it', async () => {
  const { defaultRows, caseLabel } = await import('../../web/js/sensitivity.js');
  const data = JSON.parse(await readFile(new URL('../../web/data/sensitivity.json', import.meta.url), 'utf8'));
  const rows = defaultRows(data.cases, data.meta);
  assert.equal(rows[0].id, 'baseline');
  assert.equal(rows[1].id, 'k_gate_power_2');
  assert.equal(rows.length, 5); // main + n² + 3 others
  assert.equal(new Set(rows.map(c => c.id)).size, rows.length);
  assert.match(caseLabel(rows[1], rows[0]), /^Potassium gate power 2 \(the sources do not settle n² vs n⁴\)$/);
  // Already a top mover: listed once, still second.
  const grid = [8, 10, 12, 14, 16, 18, 20];
  const cs = [{ id: 'baseline', loss_pct: grid, loss_at_37_5c: 13 }, { id: 'x', loss_pct: grid, loss_at_37_5c: 12 },
    { id: 'k_gate_power_2', loss_pct: grid, loss_at_37_5c: 8.66 }];
  assert.deepEqual(defaultRows(cs, {}).map(c => c.id), ['baseline', 'k_gate_power_2', 'x']);
});

test('spreadAtLoss: real data at 13% matches the chart sentence', async () => {
  const { spreadAtLoss, spreadSentence } = await import('../../web/js/sensitivity.js');
  const data = JSON.parse(await readFile(new URL('../../web/data/sensitivity.json', import.meta.url), 'utf8'));
  const sp = spreadAtLoss(data.cases, 13);
  assert.equal(sp.tested, 50);
  assert.equal(sp.below + sp.above + sp.unknown, 0);
  assert.ok(Math.abs(sp.min - 30.99) < 0.01 && Math.abs(sp.max - 43.88) < 0.01);
  assert.equal(sp.inBand, 30);
  assert.equal(spreadSentence(sp, 28, 45), 'At 13%: fails anywhere from 31 to 44\u00a0°C across 50 settings; ' +
    '30 of these 50 one-at-a-time changes barely move it (37\u201338\u00a0°C); the rest move it by up to several degrees. ' +
    'These are separate what-ifs, not odds.');
  assert.equal(sp.values.length, 50);
});

test('spreadAtLoss is honest about values past the tested edges', async () => {
  const { spreadAtLoss, spreadSentence } = await import('../../web/js/sensitivity.js');
  const cs = [
    { loss_pct: [8, 10], failure_temp_c: [40, 38], status: ['ok', 'ok'] },
    { loss_pct: [8, 10], failure_temp_c: [null, null], status: ['conducts_to_max', 'conducts_to_max'] },
    { loss_pct: [8, 10], failure_temp_c: [null, null], status: ['fails_at_min', 'fails_at_min'] },
    { loss_pct: [8, 10], failure_temp_c: [null, 42], status: ['conducts_to_max', 'ok'] },
  ];
  const sp = spreadAtLoss(cs, 9);
  assert.deepEqual([sp.below, sp.above, sp.unknown, sp.tested, sp.min, sp.inBand], [1, 1, 1, 4, 39, 0]);
  assert.match(spreadSentence(sp, 28, 45), /from below 28 to above 45\u00a0°C across 4 settings; 0 of these 4 .* For 1 setting, we cannot read.* not odds\.$/);
  assert.equal(spreadAtLoss(cs, 30), null);
});

test('intro: real data opens with the model nerve at 13%, then the 13.2% detail', async () => {
  const { intro } = await import('../../web/js/sensitivity.js');
  const data = JSON.parse(await readFile(new URL('../../web/data/sensitivity.json', import.meta.url), 'utf8'));
  const s = intro(data.cases, data.meta, 13);
  assert.ok(s.startsWith('With our main settings, the model nerve (13%\u00a0stripped) fails at about 37.6\u00a0°C. ' +
    'It fails at 37.5\u00a0°C once about 13.2% of the myelin'), s);
  assert.match(intro(data.cases, data.meta, 50), /^With our main settings, the model nerve fails at 37\.5/);
});

test('spread sentence avoids "barely move it" when the main settings fail outside the band', async () => {
  const { spreadSentence } = await import('../../web/js/sensitivity.js');
  const sp = { lossPct: 8, tested: 3, below: 0, above: 0, unknown: 0, min: 37.2, max: 41, inBand: 1, band: [37, 38] };
  assert.match(spreadSentence(sp, 28, 45, 41), /1 of these 3 one-at-a-time changes fail between 37 and 38\u00a0°C\. These are separate/);
  assert.match(spreadSentence(sp, 28, 45, 37.5), /barely move it/);
});

test('pattern sentence names the tested step from data', async () => {
  const { patternSentence } = await import('../../web/js/sensitivity.js');
  assert.match(patternSentence({ summary: { loss_grid_step_pct: [2] } }), /holds at every 2% step we tested: more damage/);
  assert.match(patternSentence({}), /holds at every damage level we tested/);
});

test('displayText names Q10 and the gate terms, leaving numbers alone', async () => {
  const { displayText } = await import('../../web/js/sensitivity.js');
  const data = JSON.parse(await readFile(new URL('../../web/data/sensitivity.json', import.meta.url), 'utf8'));
  const byId = Object.fromEntries(data.cases.map(c => [c.id, c]));
  assert.equal(displayText(byId.baseline.change), 'Heat acts on everything. Speed-up per 10 °C (Q10): sodium activation 2.2, ' +
    'sodium inactivation 2.9, potassium 3.0, conductances 1.4');
  assert.equal(displayText(byId.heat_na_inactivation.label), 'Heat on sodium inactivation only');
  assert.equal(displayText(byId.heat_na_inactivation.change), 'Heat speeds only the inactivation of sodium channels');
  assert.equal(displayText(displayText('Speed-up per 10 °C: 1.8')), 'Speed-up per 10 °C (Q10): 1.8');
});

test('plain first lines exist only for real case ids, and cover every default row but the main one', async () => {
  const { PLAIN, defaultRows } = await import('../../web/js/sensitivity.js');
  const data = JSON.parse(await readFile(new URL('../../web/data/sensitivity.json', import.meta.url), 'utf8'));
  const ids = new Set(data.cases.map(c => c.id));
  for (const id of Object.keys(PLAIN)) assert.ok(ids.has(id), id);
  for (const c of defaultRows(data.cases, data.meta).slice(1)) assert.ok(PLAIN[c.id], c.id);
});

test('sensitivity strings and CSS: honest loading text, model nerve wording, card font, forced colors', async () => {
  const { SENS_LOADING_TEXT, SENS_ERROR_TEXT } = await import('../../web/js/sensitivity.js');
  assert.equal(SENS_LOADING_TEXT, 'Loading the other settings we tested…');
  assert.match(SENS_ERROR_TEXT, /^We couldn\u2019t load the other settings we tested\. Try again\. If that doesn\u2019t help, check your connection\.$/);
  const src = await readFile(new URL('../../web/js/sensitivity.js', import.meta.url), 'utf8');
  assert.doesNotMatch(src, /[Yy]our nerve|plausible/);
  const css = await readFile(new URL('../../web/css/panels.css', import.meta.url), 'utf8');
  assert.match(css, /\.sensitivity-panel \.sens-table td\.sens-loss[^{]*\{[^}]*font-family: var\(--font-body/);
  assert.match(css, /@media \(forced-colors: active\)[\s\S]*\.sens-svg \{ background: Canvas[\s\S]*Highlight[\s\S]*GrayText/);
});

test('heat-effect switch: the result is always shown, also for Everything, and each option carries its own', async () => {
  const { resultText, optionFate, compareText } = await import('../../web/js/mechanism.js');
  const { findCurve, fmt } = await import('../../web/js/map.js');
  const map = JSON.parse(await readFile(new URL('../../web/data/failure_map.json', import.meta.url), 'utf8'));
  assert.equal(resultText(null, { mechanism: 'all', lossPct: 13, kBlockPct: 0, tempC: 37 }), null);
  for (const loss of map.loss_pct) {
    const i = map.loss_pct.indexOf(loss);
    const state = { mechanism: 'all', lossPct: loss, kBlockPct: 0, tempC: 37 };
    const all = findCurve(map, 'all', 0);
    const line = resultText(map, state);
    assert.ok(line.startsWith(`In this model, the nerve (${loss}% stripped, no block) `), line);
    assert.match(line, /with every heat effect on\.$/);
    if (all.status[i] === 'ok') assert.ok(line.includes(`fails at ${fmt(all.failure_temp_c[i])}\u00a0°C with every`), line);
    else assert.doesNotMatch(line, /fails at \d/);
    assert.doesNotMatch(line, /null|undefined|NaN/);
    for (const mech of map.mechanisms) {
      const c = findCurve(map, mech, 0), f = optionFate(map, state, mech);
      if (c.status[i] === 'ok') assert.equal(f, `fails at ${fmt(c.failure_temp_c[i])}\u00a0°C`);
      else assert.match(f, /the (hottest|coolest) tested$/);
      // a single effect: the line is the comparison with Everything
      if (mech !== 'all') assert.equal(resultText(map, { ...state, mechanism: mech }), compareText(map, { ...state, mechanism: mech }));
    }
  }
  const src = await readFile(new URL('../../web/js/mechanism.js', import.meta.url), 'utf8');
  // result directly under the options, before the fine print; never hidden
  const tpl = src.slice(src.indexOf('async function build('));
  const at = ['class="mech-options"', 'class="mech-compare"', 'class="mech-explain"', 'class="panel-note"', 'class="panel-next"'].map((k) => tpl.indexOf(k));
  assert.ok(at.every((x) => x >= 0), JSON.stringify(at));
  assert.deepEqual([...at].sort((a, b) => a - b), at);
  assert.doesNotMatch(src, /compare\.hidden/);
  assert.match(src, /This model nerve/); // the qualifier beside each card's temperature
});

test('heat-effect switch: impact lead with its sources first, the old intro word for word after it', async () => {
  const { MECH_IMPACT_TEXT, MECH_IMPACT_REFS } = await import('../../web/js/mechanism.js');
  assert.equal(MECH_IMPACT_TEXT, 'If warmth brings your symptoms on, you may want to know what it does inside the nerve. Researchers have not settled that');
  assert.deepEqual(MECH_IMPACT_REFS, [5, 6, 9]);
  const about = await readFile(new URL('../../web/about.html', import.meta.url), 'utf8');
  for (const n of MECH_IMPACT_REFS) assert.ok(about.includes(`id="ref-${n}"`), `about.html has no ref-${n}`);
  const src = await readFile(new URL('../../web/js/mechanism.js', import.meta.url), 'utf8');
  assert.match(src, /href="about\.html#ref-\$\{n\}"/); // relative link: the site is served from a subfolder
  assert.match(src, /<span class="panel-lead">\$\{MECH_IMPACT_TEXT\} \[\$\{refLinks\(\)\}\]\.<\/span>\s*Warming changes several parts of a nerve at once\.\s*Let heat act on one part at a time to see how much each contributes in this model\.<\/p>/);
  assert.match(src, /<a class="panel-next" href="#sensitivity">Next: how sure are we\?/);
});

test('mechanism and sensitivity: a failed load keeps the heading, says so in an alert and offers a retry', async () => {
  for (const f of ['mechanism.js', 'sensitivity.js']) {
    const src = await readFile(new URL(`../../web/js/${f}`, import.meta.url), 'utf8');
    assert.match(src, /<h2 class="panel-title">[^<]+<\/h2>[\s\S]{0,200}<p class="panel-error" role="alert"><\/p>\s*<button type="button" class="panel-retry">Try again<\/button>/, f);
    assert.match(src, /querySelector\('\.panel-retry'\)\.addEventListener\('click', retry/, f);
  }
});

test('sensitivity: lead, then the pattern, then the chart; the numbers paragraph sits under the chart', async () => {
  const { SENS_IMPACT_TEXT, spreadSentence } = await import('../../web/js/sensitivity.js');
  assert.equal(SENS_IMPACT_TEXT, 'Nobody should read their own safe temperature off this page. The exact numbers move by several degrees when we change settings we are unsure of.');
  const src = await readFile(new URL('../../web/js/sensitivity.js', import.meta.url), 'utf8');
  const tpl = src.slice(src.lastIndexOf('<h2 class="panel-title">How sure are we?</h2>'));
  const at = ['class="sens-impact"', 'class="sens-pattern"', 'class="sens-plot"', 'class="panel-intro"', 'class="sens-callout"', 'sens-table-top', 'class="sens-all"', 'class="panel-next"']
    .map((k) => tpl.indexOf(k));
  assert.ok(at.every((x) => x >= 0), JSON.stringify(at));
  assert.deepEqual([...at].sort((a, b) => a - b), at);
  assert.match(spreadSentence({ lossPct: 13, tested: 3, below: 0, above: 0, unknown: 0, values: [36, 37.5, 39], min: 36, max: 39, inBand: 1, band: [37, 38] }, 30, 45), /These are separate what-ifs, not odds\.$/);
  assert.match(src, /<a class="panel-next" href="#evidence">Next: what the model gets wrong/);
});

test('sensitivity: setting names are 44 px targets, a press says where the effect is, bracket labels carry the unit', async () => {
  const src = await readFile(new URL('../../web/js/sensitivity.js', import.meta.url), 'utf8');
  const css = await readFile(new URL('../../web/css/panels.css', import.meta.url), 'utf8');
  assert.match(css, /\.sens-case-btn \{[^}]*display: inline-flex;[^}]*min-height: 44px;/);
  assert.doesNotMatch(css, /underline dotted/);
  assert.match(css, /\.sens-shown a \{[^}]*min-height: 44px;/);
  assert.match(src, /Highlighted in the chart\. <a href="#sens-chart">See the chart<\/a>/);
  assert.match(src, /<div class="sens-plot" id="sens-chart"><\/div>/);
  assert.match(src, /nextElementSibling\.hidden = !on/);
  assert.doesNotMatch(src.slice(src.indexOf('const highlight')), /\.focus\(/); // a press never moves focus
  for (const v of ['hiT', 'loT']) assert.match(src, new RegExp(`${v}\\.textContent = \`[^;]*\\\\u00a0°C\`;`), v);
});
