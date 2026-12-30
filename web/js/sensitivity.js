import { getJSON } from './data.js';
import { skeletonHTML } from './motion.js';
import { iconHTML } from './icons.js';

export const SENS_LOADING_TEXT = 'Loading the other settings we tested…';
export const SENS_ERROR_TEXT = 'We couldn\u2019t load the other settings we tested. Try again. If that doesn\u2019t help, check your connection.';
// What a reader with MS most needs from this section, before any number.
export const SENS_IMPACT_TEXT = 'Nobody should read their own safe temperature off this page. The exact numbers move by several degrees when we change settings we are unsure of.';
// T9 — Sensitivity panel: how much does the answer depend on uncertain parameters?
// Site contract: export mount(element, store). Reads web/data/sensitivity.json:
// { meta, cases:[{id,label,change,loss_pct:[...],failure_temp_c:[...],status:[...],loss_at_37_5c}] }
// Shows the chart, the main case, the pinned n² case and the 5 cases that move the result most, and all cases behind a <details>.

const SVG_NS = 'http://www.w3.org/2000/svg';
const SENS_URL = new URL('../data/sensitivity.json', import.meta.url);
// Redrawn at its container's width (260 to 900 px), so its text keeps its real size, also on a 320 px phone.
let W = 360, H = 220;
function fitTo(width) {
  W = Math.min(900, Math.max(260, Math.round(width) || 360));
  H = Math.round(Math.min(400, Math.max(200, W * 0.61)));
}
const PAD = { left: 50, right: 12, top: 24, bottom: 36 };

const fmt = (x, d = 1) => (x == null || Number.isNaN(x) ? '—' : (Math.round(x * 10 ** d) / 10 ** d).toFixed(d));

/** The reference case: id "baseline" if present, otherwise the first case. */
export function baselineOf(cases) {
  return cases.find(c => c.id === 'baseline') || cases[0];
}

/** Spread of loss_at_37_5c across cases, ignoring nulls. */
export function spread(cases) {
  const v = cases.map(c => c.loss_at_37_5c).filter(x => x != null && Number.isFinite(x));
  if (!v.length) return null;
  return { min: Math.min(...v), max: Math.max(...v) };
}

/** Failure temperature for a case at the tested loss nearest lossPct (ties go lower). */
export function valueAtLoss(c, lossPct) {
  const xs = c.loss_pct || [];
  if (!xs.length || lossPct < Math.min(...xs) || lossPct > Math.max(...xs)) return null;
  let bi = 0;
  xs.forEach((x, i) => {
    const d = Math.abs(x - lossPct), bd = Math.abs(xs[bi] - lossPct);
    if (d < bd - 1e-9 || (Math.abs(d - bd) <= 1e-9 && x < xs[bi])) bi = i;
  });
  const t = c.failure_temp_c?.[bi];
  return t == null || !Number.isFinite(t) ? null : { tempC: t, lossPct: xs[bi] };
}

/**
 * Failure temperature at lossPct: the tested value when lossPct was tested, otherwise a straight line
 * between the two tested neighbours (marked estimated), otherwise the nearest tested value.
 */
export function estimateAtLoss(c, lossPct) {
  const xs = c.loss_pct || [], ts = c.failure_temp_c || [];
  const ok = (i) => ts[i] != null && Number.isFinite(ts[i]) && (!c.status || c.status[i] === 'ok');
  const exact = xs.findIndex((x) => Math.abs(x - lossPct) < 1e-9);
  if (exact >= 0) return ok(exact) ? { tempC: ts[exact], lossPct, estimated: false } : null;
  const hi = xs.findIndex((x) => x > lossPct), lo = hi - 1;
  if (lo >= 0 && hi > 0 && ok(lo) && ok(hi)) {
    const f = (lossPct - xs[lo]) / (xs[hi] - xs[lo]);
    return { tempC: ts[lo] + f * (ts[hi] - ts[lo]), lossPct, estimated: true };
  }
  return valueAtLoss(c, lossPct);
}

/** Plain sentence summarising how sensitive the answer is; always names the reference case. */
// One decimal at most, no trailing ".0": whole percents hid real spreads (13.2 and 14.4 read "13% to 14%").
const pct = (x) => String(Math.round(x * 10) / 10);

/** Why a case has no loss_at_37_5c: 'above' (never falls to 37.5 °C on the tested range), 'below' (already under it), or null. */
export function outOfRange(c, meta) {
  if (c.loss_at_37_5c != null) return null;
  const why = meta?.summary?.loss_at_37_5c_null?.[c.id];
  if (why === 'never_falls_to_37_5c') return 'above';
  if (why === 'already_below_37_5c') return 'below';
  if (why) return null;
  // No reason given: infer it from the curve when every tested value sits on one side of 37.5 °C.
  const ts = (c.failure_temp_c || []).filter(t => t != null && Number.isFinite(t));
  if (!ts.length) return null;
  if (ts.every(t => t > 37.5)) return 'above';
  if (ts.every(t => t < 37.5)) return 'below';
  return null;
}

/** Tested loss range across all cases, or null when the cases carry no loss grid. */
function lossRange(cases) {
  const v = cases.flatMap(c => c.loss_pct || []).filter(x => x != null && Number.isFinite(x));
  return v.length ? { min: Math.min(...v), max: Math.max(...v) } : null;
}

/**
 * How much stripping the model nerve needs before it fails at 37.5 °C: the main value, then the range across
 * settings. Names the settings that fall outside the tested range instead of hiding them.
 * lead: sentence(s) to put first (the intro's opening); then the main value starts with "It".
 */
export function summary(cases, meta, lead = '') {
  const base = baselineOf(cases);
  const sp = spread(cases);
  if (!sp || base?.loss_at_37_5c == null) return (lead ? lead + ' ' : '') + 'Not enough results to compare these cases yet.';
  const ref = lead ? `${lead} It`
    : base.id === 'baseline' ? 'With our main settings, the model nerve'
    : `No case is marked as the main one, so we compare against the first case, "${base.label || base.id}". With it, the model nerve`;
  const head = `${ref} fails at 37.5\u00a0°C once about ${pct(base.loss_at_37_5c)}% of the myelin is stripped from each damaged segment. `;
  const sides = cases.map(c => outOfRange(c, meta));
  const below = sides.filter(x => x === 'below').length, above = sides.filter(x => x === 'above').length;
  const range = lossRange(cases);
  if (!(below + above) || !range) return head + `Across the uncertain settings below, that number ranges from ${pct(sp.min)}% to ${pct(sp.max)}%.`;
  const lo = below ? `below ${pct(range.min)}%` : `${pct(sp.min)}%`;
  const hi = above ? `above ${pct(range.max)}%` : `${pct(sp.max)}%`;
  const edge = below && above ? 'the edges of what we tested' : 'the edge of what we tested';
  const n = below + above;
  return head + `Across the uncertain settings below, it ranges from ${lo} to ${hi}, ${edge} ` +
    `(${n} of ${cases.length} setting${cases.length === 1 ? '' : 's'} fall${n === 1 ? 's' : ''} outside that range).`;
}

/**
 * Opening sentence: where the model nerve fails with the main settings at lossPct (the same straight-line
 * reading the table uses, which matches the map). Null when that value cannot be read.
 */
export function opening(cases, lossPct) {
  const base = baselineOf(cases);
  const v = base && estimateAtLoss(base, lossPct);
  if (!v) return null;
  const ref = base.id === 'baseline' ? 'With our main settings'
    : `No case is marked as the main one, so we compare against the first case, "${base.label || base.id}". With it`;
  return `${ref}, the model nerve (${fmt(lossPct, 0)}%\u00a0stripped) fails at ${v.estimated ? 'about ' : ''}${fmt(v.tempC)}\u00a0°C.`;
}

/** The intro paragraph: the opening at lossPct, then the 37.5 °C value and its range. */
export function intro(cases, meta, lossPct) {
  return summary(cases, meta, opening(cases, lossPct) || '');
}

/** The pattern sentence, naming the loss step the claim was checked at (meta.summary.loss_grid_step_pct). */
export function patternSentence(meta) {
  const steps = meta?.summary?.loss_grid_step_pct;
  const where = Array.isArray(steps) && steps.length === 1 && Number.isFinite(steps[0])
    ? `at every ${pct(steps[0])}% step we tested` : 'at every damage level we tested';
  return `The exact number moves with settings we are unsure of, but the pattern holds ${where}: ` +
    'more damage means less warming is needed to stop the signal.';
}

/**
 * The cases worth showing by default: the reference case plus the n whose loss_at_37_5c is farthest from it.
 * Cases outside the tested range count as farthest (the ones past the far edge first); cases with no value come last.
 */
export function topMovers(cases, meta, n = 5) {
  const base = baselineOf(cases);
  if (!base) return [];
  const b = base.loss_at_37_5c, range = lossRange(cases);
  const dist = (c) => {
    if (c.loss_at_37_5c != null && b != null) return Math.abs(c.loss_at_37_5c - b);
    const side = outOfRange(c, meta);
    if (!side) return -1;
    const edgeGap = range && b != null ? Math.abs((side === 'above' ? range.max : range.min) - b) : 0;
    return 1e6 + edgeGap;
  };
  const others = cases.filter(c => c !== base).map((c, i) => ({ c, d: dist(c), i }))
    .filter(x => x.d >= 0)
    .sort((x, y) => y.d - x.d || x.i - y.i)
    .slice(0, n).map(x => x.c);
  return [base, ...others];
}

// Cases shown in the default table whatever their size, with a plain note after their data label.
// NOTES.md: the n² case must be shown wherever sensitivity is shown.
export const PINNED = { k_gate_power_2: 'the sources do not settle n² vs n⁴' };

/** Label shown for a case: its data label, "(main)" for the reference case, or the pinned note. */
export function caseLabel(c, base) {
  const label = c.label || c.id;
  if (c === base && !/\bmain\b/i.test(label)) return `${label} (main)`;
  return PINNED[c.id] ? `${label} (${PINNED[c.id]})` : label;
}

// A plain first line for the cases shown by default, written from each case's id and change.
// Only cases whose meaning is certain get one; the others show their data label alone.
export const PLAIN = {
  k_gate_power_2: 'Potassium channels switch on differently (scientists aren\u2019t sure which way)',
  exposed_g_na_double: 'Twice as many sodium channels where the myelin is stripped',
  exposed_capacitance_0_5: 'The stripped part holds half as much electric charge',
  exposed_capacitance_1_5: 'The stripped part holds more electric charge',
  exposed_capacitance_2: 'The stripped part holds as much charge as a node',
  exposed_leak_x10: 'The stripped part leaks ten times as much current',
  exposed_g_na_half: 'Half as many sodium channels where the myelin is stripped',
  exposed_g_k_half: 'Half as many potassium channels where the myelin is stripped',
  axial_resistivity_35: 'Current flows twice as easily along the inside of the fiber',
  axial_resistivity_100: 'Current flows less easily along the inside of the fiber',
  axial_resistivity_140: 'Current flows half as easily along the inside of the fiber',
  segments_1: 'Only one damaged segment instead of three',
  coefficients_woo2010: 'Two channel numbers taken as printed in one paper (Woo 2010)',
};

/** Display wording for data text: names the Q10 and uses the textbook gate names. The data stay unchanged. */
export function displayText(s) {
  return String(s ?? '')
    .replace(/closing \(inactivation\)/g, 'inactivation')
    .replace(/Speed-up per 10 °C(?! \(Q10\))/g, 'Speed-up per 10 °C (Q10)')
    .replace(/([Ss])odium opening/g, '$1odium activation')
    .replace(/([Ss])odium closing/g, '$1odium inactivation');
}

/** Default table rows: the main case, then the pinned cases, then the n top movers not already listed. */
export function defaultRows(cases, meta, n = 3) {
  const base = baselineOf(cases);
  if (!base) return [];
  const pinned = cases.filter(c => c !== base && PINNED[c.id]);
  const movers = topMovers(cases, meta, n + pinned.length).slice(1).filter(c => !pinned.includes(c)).slice(0, n);
  return [base, ...pinned, ...movers];
}

/**
 * Where every case fails at lossPct, read only from tested values or a straight line between two tested neighbours.
 * A case whose neighbours both sit past the same edge counts as 'below' or 'above'; any other gap counts as unknown.
 */
export function spreadAtLoss(cases, lossPct, band = [37, 38]) {
  const values = [];
  let below = 0, above = 0, unknown = 0, tested = 0;
  for (const c of cases) {
    const xs = c.loss_pct || [], ts = c.failure_temp_c || [], st = c.status || [];
    if (!xs.length || lossPct < Math.min(...xs) - 1e-9 || lossPct > Math.max(...xs) + 1e-9) continue;
    tested++;
    const kind = (i) => (st[i] && st[i] !== 'ok') ? st[i] : (ts[i] != null && Number.isFinite(ts[i]) ? 'ok' : 'missing');
    const exact = xs.findIndex(x => Math.abs(x - lossPct) < 1e-9);
    const idx = exact >= 0 ? [exact] : [xs.findIndex(x => x > lossPct) - 1, xs.findIndex(x => x > lossPct)];
    const kinds = idx.map(kind);
    if (kinds.every(k => k === 'ok')) {
      if (idx.length === 1) values.push(ts[idx[0]]);
      else { const [a, b] = idx, f = (lossPct - xs[a]) / (xs[b] - xs[a]); values.push(ts[a] + f * (ts[b] - ts[a])); }
    } else if (kinds.every(k => k === 'fails_at_min')) below++;
    else if (kinds.every(k => k === 'conducts_to_max')) above++;
    else unknown++;
  }
  if (!values.length) return null;
  return { lossPct, tested, below, above, unknown, values, min: Math.min(...values), max: Math.max(...values),
    inBand: values.filter(t => t >= band[0] && t <= band[1]).length, band };
}

/** Sentences for the bracket on the model nerve's line. tMin/tMax: the temperature range the model searched. */
export function spreadSentence(sp, tMin, tMax, baseT = null) {
  if (!sp) return '';
  const n = sp.tested, nb = '\u00a0';
  const lo = sp.below ? `below ${tMin}` : `${Math.round(sp.min)}`;
  const hi = sp.above ? `above ${tMax}` : `${Math.round(sp.max)}`;
  const band = `${sp.band[0]}\u2013${sp.band[1]}${nb}°C`;
  // "Barely move it" only holds when the main settings themselves fail inside the band.
  const baseIn = baseT == null || (baseT >= sp.band[0] && baseT <= sp.band[1]);
  const rest = sp.inBand < n ? '; the rest move it by up to several degrees' : '';
  let s = `At ${fmt(sp.lossPct, 0)}%: fails anywhere from ${lo} to ${hi}${nb}°C across ${n} settings; ` +
    (baseIn ? `${sp.inBand} of these ${n} one-at-a-time changes barely move it (${band})${rest}.`
      : `${sp.inBand} of these ${n} one-at-a-time changes fail between ${sp.band[0]} and ${sp.band[1]}${nb}°C.`);
  if (sp.unknown) s += ` For ${sp.unknown} setting${sp.unknown === 1 ? '' : 's'}, we cannot read a value here between the tested points.`;
  return s + ' These are separate what-ifs, not odds.';
}

function el(name, attrs = {}, parent) {
  const n = document.createElementNS(SVG_NS, name);
  for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
  if (parent) parent.appendChild(n);
  return n;
}

export function niceTicks(a, b, n) {
  const raw = (b - a) / n;
  if (!(raw > 0)) return [a];
  const mag = 10 ** Math.floor(Math.log10(raw));
  const st = [1, 2, 2.5, 5, 10].map(m => m * mag).find(x => x >= raw);
  const out = [];
  for (let v = Math.ceil(a / st) * st; v <= b + 1e-9; v += st) out.push(+v.toFixed(6));
  return out;
}

function extent(cases, key) {
  const v = cases.flatMap(c => c[key]).filter(x => x != null && Number.isFinite(x));
  return [Math.min(...v), Math.max(...v)];
}

// The same one-degree band the map shows, so the two charts read alike.
const BAND = [37, 38];
const TARGET = 37.5;

function drawChart(svg, cases, base, tMin, tMax) {
  const [x0, x1] = extent(cases, 'loss_pct');
  let [y0, y1] = [tMin ?? extent(cases, 'failure_temp_c')[0], tMax ?? extent(cases, 'failure_temp_c')[1]];
  if (y1 - y0 < 1) { y0 -= 0.5; y1 += 0.5; }
  const px = v => PAD.left + (v - x0) / (x1 - x0 || 1) * (W - PAD.left - PAD.right);
  const py = t => H - PAD.bottom - (t - y0) / (y1 - y0 || 1) * (H - PAD.top - PAD.bottom);

  const b0 = Math.max(y0, BAND[0]), b1 = Math.min(y1, BAND[1]);
  if (b1 > b0) el('rect', { class: 'sens-band', x: PAD.left, y: py(b1), width: W - PAD.left - PAD.right, height: py(b0) - py(b1) }, svg);
  el('rect', { class: 'sens-frame', x: PAD.left, y: PAD.top, width: W - PAD.left - PAD.right, height: H - PAD.top - PAD.bottom }, svg);
  for (const t of niceTicks(y0, y1, 4)) {
    el('line', { class: 'sens-grid', x1: PAD.left, x2: W - PAD.right, y1: py(t), y2: py(t) }, svg);
    const lab = el('text', { class: 'sens-tick', x: PAD.left - 5, y: py(t) + 4, 'text-anchor': 'end' }, svg);
    lab.textContent = `${t}`;
  }
  for (const v of niceTicks(x0, x1, 4)) {
    const lab = el('text', { class: 'sens-tick', x: px(v), y: H - PAD.bottom + 14, 'text-anchor': 'middle' }, svg);
    lab.textContent = `${v}%`;
  }
  if (TARGET >= y0 && TARGET <= y1) {
    el('line', { class: 'sens-ref', x1: PAD.left, x2: W - PAD.right, y1: py(TARGET), y2: py(TARGET) }, svg);
    // In the left gutter, so no case line crosses the label.
    const r = el('text', { class: 'sens-tick sens-ref-label', x: PAD.left - 5, y: py(TARGET) + 4, 'text-anchor': 'end' }, svg);
    r.textContent = `${TARGET}`;
  }
  const xl = el('text', { class: 'sens-axis', x: (PAD.left + W - PAD.right) / 2, y: H - 6, 'text-anchor': 'middle' }, svg);
  xl.textContent = 'Myelin stripped (% of each damaged segment)';
  const yl = el('text', { class: 'sens-axis', transform: `translate(11 ${(PAD.top + H - PAD.bottom) / 2}) rotate(-90)`, 'text-anchor': 'middle' }, svg);
  yl.textContent = 'Fails at (°C)';

  const lines = new Map();
  for (const c of cases) {
    const g = el('g', { class: `sens-case${c === base ? ' is-baseline' : ''}`, 'data-id': c.id }, svg);
    let seg = [];
    const flush = () => { if (seg.length > 1) el('polyline', { points: seg.join(' ') }, g); seg = []; };
    c.loss_pct.forEach((v, i) => {
      const t = c.failure_temp_c[i];
      // Outside the plotted range the line stops: no fake reading on the edge.
      if (t != null && Number.isFinite(t) && t >= y0 - 1e-9 && t <= y1 + 1e-9) seg.push(`${px(v)},${py(t)}`); else flush();
    });
    flush();
    lines.set(c.id, g);
  }
  // keep the baseline on top
  const bg = lines.get(base.id);
  if (bg) svg.appendChild(bg);
  return { lines, px, py, x0, x1, y0, y1 };
}

/** Mounts the panel. If its data will not load: heading, lead, an alert and "Try again", which fetches again. */
export async function mount(element, store) {
  let live = true, cleanup = () => {};
  const start = async () => {
    const stop = await build(element, store, async () => {
      if (!live) return;
      await start();
      // The pressed button is gone: put keyboard focus on the section's heading.
      const h = element.querySelector('.panel-title');
      if (h) { h.setAttribute('tabindex', '-1'); h.focus({ preventScroll: true }); }
    });
    if (live) cleanup = stop; else stop();
  };
  await start();
  return () => { live = false; cleanup(); };
}

async function build(element, store, retry) {
  element.classList.add('panel', 'sensitivity-panel');
  let data;
  element.innerHTML = `<h2 class="panel-title">How sure are we?</h2><p class="sens-impact"></p>${skeletonHTML('chart', SENS_LOADING_TEXT)}`;
  element.querySelector('.sens-impact').textContent = SENS_IMPACT_TEXT;
  try {
    data = await getJSON(SENS_URL);
  } catch (err) {
    console.error('sensitivity.js: data load failed', err);
    element.innerHTML = `<h2 class="panel-title">How sure are we?</h2><p class="sens-impact"></p>
      <p class="panel-error" role="alert"></p>
      <button type="button" class="panel-retry">Try again</button>`;
    element.querySelector('.sens-impact').textContent = SENS_IMPACT_TEXT;
    element.querySelector('.panel-error').textContent = SENS_ERROR_TEXT;
    element.querySelector('.panel-retry').addEventListener('click', retry, { once: true });
    return () => {};
  }
  const cases = data.cases || [];
  const base = baselineOf(cases);
  const tMin = data.meta?.t_min_c, tMax = data.meta?.t_max_c;
  const top = defaultRows(cases, data.meta);
  const pinnedShown = top.filter(c => PINNED[c.id]).length > 0;

  const head = '<thead><tr><th scope="col">Case</th><th scope="col">What changed</th>' +
    '<th scope="col">Fails at 37.5\u00a0°C with this much myelin stripped per damaged segment</th>' +
    '<th scope="col" class="sens-live-head">Fails at, for the model nerve</th></tr></thead>';
  const howTo = 'Press a case name, or hover a row, to highlight its line.';
  element.innerHTML = `
    <h2 class="panel-title">How sure are we?</h2>
    <p class="panel-sample" hidden>Sample data: these numbers are made up for testing, not model results.</p>
    <p class="sens-impact"></p>
    <p class="sens-pattern" hidden></p>
    <p class="sens-fig-label">Failure temperature, one line per setting \u00b7 model output, not a measurement</p>
    <div class="sens-plot" id="sens-chart"></div>
    <p class="panel-intro"></p>
    <p class="sens-callout"></p>
    <table class="sens-table sens-table-top">
      <caption>Our main settings, ${pinnedShown ? 'the potassium gate question, ' : ''}and the settings that move the result most. ${howTo}</caption>
      ${head}
      <tbody></tbody>
    </table>
    <details class="sens-all">
      <summary>Show all ${cases.length} settings we tested</summary>
      <table class="sens-table sens-table-all">
        <caption>Each row changes one uncertain setting. ${howTo}</caption>
        ${head}
        <tbody></tbody>
      </table>
    </details>
    <p class="panel-next-row"><a class="panel-next" href="#evidence">Next: what the model gets wrong${iconHTML('arrow-down')}</a></p>`;
  element.querySelector('.sens-impact').textContent = SENS_IMPACT_TEXT;
  if (data.meta?.fixture) element.querySelector('.panel-sample').hidden = false;
  const introEl = element.querySelector('.panel-intro');
  introEl.textContent = intro(cases, data.meta, store.get().lossPct);
  if (data.meta?.summary?.more_damage_always_lowers_failure_temp_on_grid === true) {
    const p = element.querySelector('.sens-pattern');
    p.textContent = patternSentence(data.meta);
    p.hidden = false;
  }
  if (!cases.length) { element.querySelector('.sens-fig-label').hidden = true; element.querySelector('.sens-table-top').hidden = true; element.querySelector('.sens-all').hidden = true; return () => {}; }

  const plot = element.querySelector('.sens-plot');
  const callout = element.querySelector('.sens-callout');
  fitTo(plot.clientWidth);
  const svg = el('svg', {
    viewBox: `0 0 ${W} ${H}`, class: 'sens-svg', role: 'img',
    'aria-label': 'Failure temperature against myelin stripped from each damaged segment, for each uncertain setting. The text below the chart and the tables give the same results.',
  });
  plot.appendChild(svg);
  let chart, you;
  const draw = () => {
    svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
    svg.replaceChildren();
    chart = drawChart(svg, cases, base, tMin, tMax);
    you = el('g', { class: 'sens-you-group' }, svg);
  };
  draw();

  // Card layout on phones turns table parts into blocks, which can drop table semantics in some browsers;
  // explicit roles keep it a table for screen readers.
  for (const t of element.querySelectorAll('.sens-table')) {
    t.setAttribute('role', 'table');
    for (const g of t.querySelectorAll('thead, tbody')) g.setAttribute('role', 'rowgroup');
    for (const th of t.querySelectorAll('thead th')) th.setAttribute('role', 'columnheader');
    for (const tr of t.querySelectorAll('thead tr')) tr.setAttribute('role', 'row');
  }

  const tbodies = [...element.querySelectorAll('.sens-table tbody')];
  const liveCells = [];
  const buttons = [];
  let pressed = null, hovered = null;
  const highlight = () => {
    const id = hovered ?? pressed;
    for (const [cid, g] of chart.lines) g.classList.toggle('is-highlight', cid === id);
    for (const tb of tbodies) for (const tr of tb.rows) tr.classList.toggle('is-highlight', tr.dataset.id === id);
    svg.classList.toggle('has-highlight', id != null);
    for (const b of buttons) {
      const on = b.dataset.id === pressed;
      b.setAttribute('aria-pressed', String(on));
      // The chart can be many screens away from this row: say where the effect is and link to it. Focus stays put.
      b.nextElementSibling.hidden = !on;
    }
  };
  const LOSS_LABEL = 'Fails at 37.5\u00a0°C with';
  const fillTable = (tbody, rows) => {
    for (const c of rows) {
      const tr = tbody.insertRow();
      tr.setAttribute('role', 'row');
      tr.dataset.id = c.id;
      if (c === base) tr.classList.add('is-baseline');
      if (PINNED[c.id]) tr.classList.add('is-pinned');
      const th = document.createElement('th');
      th.scope = 'row';
      th.setAttribute('role', 'rowheader');
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'sens-case-btn';
      btn.dataset.id = c.id;
      btn.setAttribute('aria-pressed', 'false');
      const tech = caseLabel(c, base);
      if (PLAIN[c.id]) {
        const plain = document.createElement('span');
        plain.className = 'sens-plain';
        plain.textContent = PLAIN[c.id];
        const sub = document.createElement('span');
        sub.className = 'sens-tech';
        sub.textContent = displayText(tech);
        btn.append(plain, sub);
        btn.setAttribute('aria-label', `${PLAIN[c.id]} (${displayText(tech)})`);
      } else btn.textContent = displayText(tech);
      btn.addEventListener('click', () => { pressed = pressed === c.id ? null : c.id; highlight(); });
      buttons.push(btn);
      const shown = document.createElement('span');
      shown.className = 'sens-shown';
      shown.hidden = true;
      shown.innerHTML = 'Highlighted in the chart. <a href="#sens-chart">See the chart</a>';
      th.append(btn, shown);
      tr.appendChild(th);
      const change = tr.insertCell();
      change.className = 'sens-change';
      change.textContent = displayText(c.change);
      const why = data.meta?.summary?.loss_at_37_5c_null?.[c.id];
      const loss = tr.insertCell();
      loss.className = 'sens-loss';
      loss.dataset.label = LOSS_LABEL;
      loss.textContent = c.loss_at_37_5c != null ? `${fmt(c.loss_at_37_5c, 1)}%`
        : why === 'never_falls_to_37_5c' ? `More than ${Math.max(...c.loss_pct)}%`
        : why === 'already_below_37_5c' ? `Less than ${Math.min(...c.loss_pct)}%` : 'Not in the results';
      const live = tr.insertCell();
      live.className = 'sens-live';
      liveCells.push([c, live]);
      for (const td of tr.cells) if (td.tagName === 'TD') td.setAttribute('role', 'cell');
      tr.addEventListener('mouseenter', () => { hovered = c.id; highlight(); });
      tr.addEventListener('mouseleave', () => { hovered = null; highlight(); });
    }
  };
  fillTable(tbodies[0], top);
  fillTable(tbodies[1], cases);

  // Mark the user's current myelin loss so the panel stays tied to the main map,
  // with a bracket showing how far apart the settings put the failure temperature there.
  const render = () => {
    const { lossPct } = store.get();
    const inRange = lossPct >= chart.x0 && lossPct <= chart.x1;
    you.replaceChildren();
    const sp = inRange ? spreadAtLoss(cases, lossPct, BAND) : null;
    if (inRange) {
      const x = chart.px(lossPct);
      el('line', { class: 'sens-you', x1: x, x2: x, y1: PAD.top, y2: H - PAD.bottom }, you);
      const right = x < (PAD.left + W - PAD.right) / 2;
      const lab = el('text', { class: 'sens-you-label', x: right ? x - 2 : x + 2, y: PAD.top - 6, 'text-anchor': right ? 'start' : 'end' }, you);
      lab.textContent = `Model nerve, ${fmt(lossPct, 0)}%`;
      if (sp) {
        // One dot per setting where it fails here, nudged sideways so equal values stay visible.
        sp.values.forEach((t, i) => {
          if (t < chart.y0 - 1e-9 || t > chart.y1 + 1e-9) return;
          const dx = (((i * 0.6180339887) % 1) - 0.5) * 7;
          const inBand = t >= sp.band[0] && t <= sp.band[1];
          el('circle', { class: `sens-dot${inBand ? ' is-in-band' : ''}`, cx: x + dx, cy: chart.py(t), r: 1.5 }, you);
        });
        const b0 = Math.max(chart.y0, BAND[0]), b1 = Math.min(chart.y1, BAND[1]);
        if (b1 > b0) {
          // Inside the band, on the side away from the model nerve's line.
          const bl = el('text', { class: 'sens-band-label', x: right ? W - PAD.right - 4 : PAD.left + 4,
            y: chart.py((b0 + b1) / 2) + 4, 'text-anchor': right ? 'end' : 'start' }, you);
          bl.textContent = `${BAND[0]}\u2013${BAND[1]}\u00a0°C (${sp.inBand} of ${sp.tested})`;
        }
        const yt = sp.above ? chart.py(chart.y1) : chart.py(Math.min(chart.y1, sp.max));
        const yb = sp.below ? chart.py(chart.y0) : chart.py(Math.max(chart.y0, sp.min));
        const bx = x + (right ? 8 : -8), cap = right ? -3 : 3;
        el('path', { class: 'sens-bracket', d: `M${bx + cap} ${yt} H${bx} V${yb} H${bx + cap}` }, you);
        const tx = bx + (right ? 3 : -3), anchor = right ? 'start' : 'end';
        const hiT = el('text', { class: 'sens-bracket-label', x: tx, y: yt + 9, 'text-anchor': anchor }, you);
        hiT.textContent = `${sp.above ? `>${tMax}` : Math.round(sp.max)}\u00a0°C`;
        const loT = el('text', { class: 'sens-bracket-label', x: tx, y: yb - 2, 'text-anchor': anchor }, you);
        loT.textContent = `${sp.below ? `<${tMin}` : Math.round(sp.min)}\u00a0°C`;
      }
    }
    callout.textContent = sp ? spreadSentence(sp, tMin, tMax, estimateAtLoss(base, lossPct)?.tempC)
      : `The model nerve (${fmt(lossPct, 0)}%\u00a0stripped) is outside the ${fmt(chart.x0, 0)}% to ${fmt(chart.x1, 0)}% range these settings were tested on.`;
    introEl.textContent = intro(cases, data.meta, lossPct);
    const label = `Model nerve (${fmt(lossPct, 0)}%\u00a0stripped)`;
    for (const td of element.querySelectorAll('.sens-live-head')) td.textContent = `Fails at, for the model nerve (${fmt(lossPct, 0)}%\u00a0stripped)`;
    for (const [c, td] of liveCells) {
      const v = estimateAtLoss(c, lossPct);
      td.dataset.label = label;
      td.textContent = !v ? 'Not tested here'
        : v.estimated ? `about ${fmt(v.tempC)}\u00a0°C` : v.lossPct === lossPct ? `${fmt(v.tempC)}\u00a0°C` : `${fmt(v.tempC)}\u00a0°C (at ${fmt(v.lossPct, 0)}%)`;
    }
  };
  render();
  const resize = new ResizeObserver(() => {
    const before = W;
    fitTo(plot.clientWidth);
    if (W !== before) { draw(); highlight(); render(); }
  });
  resize.observe(plot);
  const unsubscribe = store.subscribe(render);
  return () => { unsubscribe(); resize.disconnect(); };
}
