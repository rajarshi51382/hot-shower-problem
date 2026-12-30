// T8 — Failure map with a "model nerve" point.
// Site contract: export mount(element, store). Reads web/data/failure_map.json
// and web/data/traces/index.json. State: { lossPct, tempC, kBlockPct, mechanism }.

import { getJSON } from './data.js';
import { skeletonHTML } from './motion.js';
import { iconHTML } from './icons.js';

const SVG_NS = 'http://www.w3.org/2000/svg';
const MAP_URL = new URL('../data/failure_map.json', import.meta.url);
const INDEX_URL = new URL('../data/traces/index.json', import.meta.url);

// Plot geometry in viewBox units. The chart is redrawn at its container's width (260 to 900 px),
// so one viewBox unit is about one CSS pixel and its text keeps its real size on a phone and a laptop.
let W = 360;
let H = 260;
function fitTo(width) {
  // 260, not 300: on a 320 px phone the plot is 288 px wide, and a wider viewBox would shrink its 12 px text.
  W = Math.min(900, Math.max(260, Math.round(width) || 360));
  // A full-width drawing (tablet, one column) may be a little taller, but never a screen tall.
  H = Math.round(Math.min(W > 600 ? 420 : 340, Math.max(240, W * 0.72)));
  // Narrow charts use short curve labels ("K⁺ 25%", "no block") in a slim gutter, explained by one
  // line under the plot; wider ones spell the label out in a wider gutter.
  SHORT = W < NARROW;
  PAD.right = SHORT ? 52 : 104;
}
const NARROW = 500; // below this chart width: short curve labels and the short band label
let SHORT = true;
// The right padding is a gutter for the curve labels ("K⁺ 50% blocked"), so they never sit on a line.
const PAD = { left: 46, right: 62, top: 20, bottom: 40 };
// Temperature ticks: 37 and 38 get their own ticks so the gray band's edges are labelled.
const TEMP_TICKS = [33, 35, 37, 38, 40, 42, 45];
const LABEL_GAP = 14; // minimum vertical distance between stacked one-line curve labels
const LINE_H = 13; // line height, should a curve label ever need a second line
const TICK_GAP = 14; // minimum vertical distance between temperature numbers
const DASHED_OK = 9; // a label may cross thin dashed lines (cost 3 each, its halo keeps it readable), nothing else
const NORMAL_BAND = [37, 38];

// ---------- pure helpers (exported for tests) ----------

/** Snap v to the nearest value in a sorted list; ties go to the lower value. */
export function snap(v, list) {
  let best = list[0];
  let bestD = Math.abs(v - best);
  for (let i = 1; i < list.length; i++) {
    const d = Math.abs(v - list[i]);
    if (d < bestD - 1e-9) { best = list[i]; bestD = d; }
  }
  return best;
}

/** Move one step through a sorted list from the current (snapped) value. */
export function step(v, list, dir) {
  const i = list.indexOf(snap(v, list));
  const j = Math.min(list.length - 1, Math.max(0, i + dir));
  return list[j];
}

/** Find the curve for the current mechanism and potassium block. */
export function findCurve(map, mechanism, kBlockPct) {
  return map.curves.find(c => c.mechanism === mechanism && c.k_block_pct === kBlockPct) || null;
}

/**
 * Simulated result from the arrives grid, if the data has one:
 * map.temps_c plus curve.arrives[loss index][temperature index]. Otherwise undefined.
 */
export function gridArrives(map, curve, lossPct, tempC) {
  if (!curve?.arrives || !Array.isArray(map.temps_c)) return undefined;
  const li = map.loss_pct.indexOf(lossPct);
  const ti = map.temps_c.findIndex(t => Math.abs(t - tempC) < 1e-6);
  const v = li < 0 || ti < 0 ? undefined : curve.arrives[li]?.[ti];
  return typeof v === 'boolean' ? v : undefined;
}

/** The coolest tested temperature above tempC where the grid says the signal fails, or null. */
export function nextGridFailure(map, curve, lossPct, tempC) {
  if (!curve?.arrives || !Array.isArray(map.temps_c)) return null;
  const row = curve.arrives[map.loss_pct.indexOf(lossPct)];
  if (!row) return null;
  const ti = map.temps_c.findIndex((t, i) => t > tempC + 1e-6 && row[i] === false);
  return ti < 0 ? null : map.temps_c[ti];
}

/**
 * Outcome for one nerve. The simulated arrives grid decides when present, because the
 * signal can fail, briefly get through again, and fail again above failure_temp_c (the
 * lowest failing temperature). Without the grid, the Q11 threshold rule is the fallback:
 * arrives only if tempC < failure_temp_c, equal fails; conducts_to_max always arrives;
 * fails_at_min always fails.
 * Returns { arrives, status, failureTempC, marginC, marginIsLowerBound, returnsAbove, failsBelow }.
 * failsBelow: the grid says the signal fails here although the failure-temperature search
 * found no failure at or below this temperature (that search can step over a narrow failing range).
 * returnsAbove: the signal arrives here although it already failed at a cooler temperature;
 * then failsAgainAtC is the next hotter tested temperature where it fails, or null if it
 * gets through all the way to the hottest temperature tested.
 * marginC > 0 means degrees of warming left before failure;
 * marginC <= 0 means degrees of cooling needed to restore the signal.
 */
export function outcome(map, curve, lossPct, tempC) {
  const i = map.loss_pct.indexOf(lossPct);
  if (!curve || i < 0) return null;
  const status = curve.status[i];
  const ft = curve.failure_temp_c[i];
  const { t_min_c: tMin, t_max_c: tMax } = map.meta;
  const sim = gridArrives(map, curve, lossPct, tempC);
  if (status === 'conducts_to_max') {
    const arrives = sim ?? true;
    return { arrives, status, failureTempC: null, marginC: tMax - tempC, marginIsLowerBound: true, returnsAbove: false, failsBelow: !arrives };
  }
  if (status === 'fails_at_min') {
    const back = !!sim;
    return { arrives: sim ?? false, status, failureTempC: null, marginC: tMin - tempC, marginIsLowerBound: true,
      returnsAbove: back, failsBelow: false, failsAgainAtC: back ? nextGridFailure(map, curve, lossPct, tempC) : null };
  }
  if (ft == null) return null; // an "ok" row without a failure temperature: no result, never "fails at 0 °C"
  // EPS: grid temperatures can carry float noise (37.30000000000006); equal to the failure temperature fails.
  const arrives = sim ?? tempC < ft - EPS;
  const back = arrives && tempC >= ft - EPS;
  return { arrives, status, failureTempC: ft, marginC: ft - tempC, marginIsLowerBound: false,
    returnsAbove: back, failsBelow: !arrives && tempC < ft - EPS,
    failsAgainAtC: back ? nextGridFailure(map, curve, lossPct, tempC) : null };
}

const EPS = 1e-6;
// Temperatures and gaps are shown to 0.1 °C: the exact value is not a prediction (other plausible
// settings move it by degrees), so more digits would claim precision the model does not have.
// Comparisons still use the full-precision numbers and EPS.
const round1 = (x) => Math.round(x * 10 + 1e-9) / 10;
export const fmt = (x) => round1(x).toFixed(1);
const SMALL = 0.1; // below this, say "less than 0.1 °C" rather than a tiny number

/** A positive temperature difference in words; never shows "0.0" for a non-zero gap. */
export function fmtGap(d) {
  return d < SMALL ? 'less than 0.1 °C' : `${fmt(d)} °C`;
}

/** Failure temperature, to 0.1 °C. */
export function fmtFail(ft) {
  return fmt(ft);
}

/** "more than" when the rounded gap is the real one, "about" when rounding changed it. */
function gapWord(d) {
  return Math.abs(round1(d) - d) < EPS ? 'more than' : 'about';
}

/** Plain-language sentence for the outcome; never relies on color. */
export function describe(o, tempC, map) {
  if (!o) return 'The map has no result for this exact setting.';
  const { t_min_c: tMin, t_max_c: tMax } = map.meta;
  if (o.failsBelow) {
    // The grid says "fails" below the failure temperature the search found (or where it found none).
    return 'The signal fails at this tested temperature, although ' +
      (o.failureTempC != null
        ? `the search for this nerve's failure temperature first found a failure at ${fmt(o.failureTempC)} °C, ${fmtGap(o.marginC)} warmer. `
        : `the search for this nerve's failure temperature found none up to ${fmt(tMax)} °C, the hottest temperature tested. `) +
      'That search can step over a narrow failing range.';
  }
  if (o.status === 'conducts_to_max') {
    return `The signal arrives. It still arrives at ${fmt(tMax)} °C, the hottest temperature tested, ` +
      (tempC >= tMax ? 'so we cannot say how much more warming it would take to fail.'
        : `so failure is more than ${fmtGap(o.marginC)} warmer than now.`);
  }
  if (o.status === 'fails_at_min' && !o.returnsAbove) {
    return `The signal fails. It fails even at ${fmt(tMin)} °C, the coolest temperature tested, ` +
      (tempC <= tMin ? 'so we cannot say how much cooling would bring it back.'
        : `so it would need more than ${fmtGap(-o.marginC)} of cooling.`);
  }
  if (o.returnsAbove) {
    const first = o.failureTempC != null ? `${fmt(o.failureTempC)} °C` : `${fmt(tMin)} °C, the coolest temperature tested`;
    return `The signal arrives here, but only just: this nerve first fails at ${first}. ` +
      (o.failsAgainAtC != null
        ? `In a narrow band above that, the model lets the signal through again; it fails again at ${fmt(o.failsAgainAtC)} °C.`
        : `Above that, the model lets the signal through again, all the way up to ${fmt(tMax)} °C, the hottest temperature tested.`);
  }
  if (o.arrives) {
    // Rounded to 0.1 °C the failure temperature can equal the current one; then say so without a
    // number, so the sentence never reads "fails at 37.0 °C" while the nerve is at 37.0 °C.
    if (fmt(o.failureTempC) === fmt(tempC)) {
      return 'The signal arrives, but only just: it fails less than 0.1\u00a0°C warmer than now.';
    }
    return `The signal arrives. This nerve fails at ${fmtFail(o.failureTempC, o.marginC)} °C, ` +
      `${fmtGap(o.marginC)} warmer than now.`;
  }
  const cool = -o.marginC;
  return `The signal fails. This nerve fails at ${fmtFail(o.failureTempC, o.marginC)} °C. ` +
    (Math.abs(cool) < EPS ? 'It is exactly at that temperature, so any cooling would bring the signal back.'
      : cool < SMALL ? 'It is less than 0.1 °C above that, so a tiny amount of cooling would bring the signal back.'
        : `Cooling by ${gapWord(cool)} ${fmtGap(cool)} would bring the signal back.`);
}

/**
 * Damage level (loss %, interpolated between tested columns) where the curve's failure temperature
 * crosses tempC, or null if the exact-temperature part of the curve never crosses it.
 */
export function crossLoss(map, curve, tempC) {
  if (!curve) return null;
  const xs = map.loss_pct;
  for (let i = 0; i + 1 < xs.length; i++) {
    const a = curve.failure_temp_c[i], b = curve.failure_temp_c[i + 1];
    if (curve.status[i] !== 'ok' || curve.status[i + 1] !== 'ok' || a == null || b == null) continue;
    if ((a - tempC) * (b - tempC) > 0 || a === b) continue;
    return xs[i] + (a - tempC) / (a - b) * (xs[i + 1] - xs[i]);
  }
  return null;
}

/** Damage range where 37 °C arrives and 38 °C fails on this curve: { lo, hi } in loss %, or null. */
export function bandRange(map, curve) {
  const a = crossLoss(map, curve, NORMAL_BAND[1]);
  const b = crossLoss(map, curve, NORMAL_BAND[0]);
  if (a == null || b == null) return null;
  return { lo: Math.min(a, b), hi: Math.max(a, b) };
}

/** One-sentence takeaway from the default curve (all heat effects, least potassium block). */
export function takeaway(map) {
  const k = Math.min(...map.k_block_pct);
  const r = bandRange(map, findCurve(map, 'all', k));
  if (!r) return 'In our model, one degree of warming can decide whether the signal arrives.';
  return `In our model, near ${Math.round((r.lo + r.hi) / 2)}% damage, one degree decides.`;
}

/** Text for the dashed gap line: "+0.6 °C" of warming left, or "−0.4 °C" of cooling needed. */
export function gapLabel(marginC) {
  const d = Math.abs(marginC);
  const sign = marginC > 0 ? '+' : '\u2212';
  return d < SMALL ? `${sign}<0.1\u00a0°C` : `${sign}${fmt(d)}\u00a0°C`;
}

/**
 * Curve label for a potassium-block share: "no K⁺ block" or "K⁺ 25% blocked". Short form for a narrow
 * chart: "no block" or "K⁺ 25%", one line each (K_NOTE under the plot says what K⁺ stands for).
 */
export function curveLabel(k, short = false) {
  if (!k) return [short ? 'no block' : 'no K\u207a block'];
  return [short ? `K\u207a ${k}%` : `K\u207a ${k}% blocked`];
}
export const K_NOTE = 'K\u207a = share of potassium channels blocked in the model.';

/** Runs of at least `min` adjacent columns with this status: [{ from, to }] as loss-column indexes. */
export function statusRuns(curve, status, min = 2) {
  const runs = [];
  let from = -1;
  curve.status.forEach((st, i) => {
    if (st === status && from < 0) from = i;
    if (st !== status && from >= 0) { if (i - from >= min) runs.push({ from, to: i - 1 }); from = -1; }
  });
  if (from >= 0 && curve.status.length - from >= min) runs.push({ from, to: curve.status.length - 1 });
  return runs;
}

/** Words under a run of edge marks, from the tested range: "Arrives even at 45 °C" / "Fails even at 33 °C". */
export function edgeRunText(status, meta) {
  return status === 'conducts_to_max' ? `Arrives even at ${round1(meta.t_max_c)}\u00a0°C`
    : `Fails even at ${round1(meta.t_min_c)}\u00a0°C`;
}

// ---------- drawing ----------

function el(name, attrs = {}, parent) {
  const n = document.createElementNS(SVG_NS, name);
  for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
  if (parent) parent.appendChild(n);
  return n;
}

function scales(map) {
  const xs = map.loss_pct;
  const x0 = xs[0], x1 = xs[xs.length - 1];
  const t0 = map.meta.t_min_c, t1 = map.meta.t_max_c;
  const px = v => PAD.left + (v - x0) / (x1 - x0 || 1) * (W - PAD.left - PAD.right);
  const py = t => H - PAD.bottom - (t - t0) / (t1 - t0 || 1) * (H - PAD.top - PAD.bottom);
  const vx = X => x0 + (X - PAD.left) / (W - PAD.left - PAD.right) * (x1 - x0);
  const vy = Y => t0 + (H - PAD.bottom - Y) / (H - PAD.top - PAD.bottom) * (t1 - t0);
  return { px, py, vx, vy, x0, x1, t0, t1 };
}

function niceTicks(a, b, n) {
  const raw = (b - a) / n;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const stepV = [1, 2, 2.5, 5, 10].map(m => m * mag).find(s => s >= raw) || raw;
  const out = [];
  for (let v = Math.ceil(a / stepV) * stepV; v <= b + 1e-9; v += stepV) out.push(+v.toFixed(6));
  return out;
}

/** Boundary temperature per loss column, for shading the failing region. */
function boundary(map, curve) {
  return map.loss_pct.map((_, i) => {
    const s = curve.status[i];
    if (s === 'conducts_to_max') return map.meta.t_max_c;
    if (s === 'fails_at_min') return map.meta.t_min_c;
    return curve.failure_temp_c[i];
  });
}

function drawStatic(svg, map) {
  const s = scales(map);
  const g = el('g', { class: 'map-axes' }, svg);
  // one degree of warming: 37-38 C band
  const b0 = Math.max(NORMAL_BAND[0], s.t0), b1 = Math.min(NORMAL_BAND[1], s.t1);
  if (b1 > b0) {
    el('rect', { class: 'map-band', x: PAD.left, y: s.py(b1), width: W - PAD.left - PAD.right, height: s.py(b0) - s.py(b1) }, g);
  }
  for (const v of niceTicks(s.x0, s.x1, 5)) {
    el('line', { class: 'map-tick', x1: s.px(v), x2: s.px(v), y1: H - PAD.bottom, y2: H - PAD.bottom + 4 }, g);
    const t = el('text', { class: 'map-tick-label', x: s.px(v), y: H - PAD.bottom + 15, 'text-anchor': 'middle' }, g);
    t.textContent = `${v}%`;
  }
  const inRange = TEMP_TICKS.filter(v => v >= s.t0 - 1e-9 && v <= s.t1 + 1e-9);
  const temps = inRange.length >= 4 ? inRange : niceTicks(s.t0, s.t1, 5);
  for (const v of temps) {
    el('line', { class: 'map-tick', x1: PAD.left - 4, x2: PAD.left, y1: s.py(v), y2: s.py(v) }, g);
    // The band's edges (37, 38) keep their numbers; another number too close to them is dropped
    // (its tick mark stays), so the labels never crowd.
    const band = NORMAL_BAND.includes(v);
    if (!band && NORMAL_BAND.some(b => temps.includes(b) && Math.abs(s.py(b) - s.py(v)) < TICK_GAP)) continue;
    // The top number sits a little higher and further left, clear of the ^ marks along the top edge.
    // The bottom number sits a little higher, clear of the "0%" below the corner.
    const top = Math.abs(v - s.t1) < 1e-9, bottom = Math.abs(v - s.t0) < 1e-9;
    const t = el('text', { class: 'map-tick-label', x: PAD.left - (top || bottom ? 8 : 6),
      y: s.py(v) + (top ? 1.5 : bottom ? 0.5 : 3.5), 'text-anchor': 'end' }, g);
    t.textContent = `${v}`;
  }
  if (b1 - b0 >= 0.5) {
    const bl = el('text', { class: 'map-band-label', x: PAD.left + 5, y: (s.py(b0) + s.py(b1)) / 2 + 3.5 }, g);
    bl.textContent = W < NARROW ? '+1\u00a0°C' : '1\u00a0°C of warming';
  }
  el('rect', { class: 'map-frame', x: PAD.left, y: PAD.top, width: W - PAD.left - PAD.right, height: H - PAD.top - PAD.bottom }, g);
  const xl = el('text', { class: 'map-axis-label', x: (PAD.left + W - PAD.right) / 2, y: H - 6, 'text-anchor': 'middle' }, g);
  xl.textContent = 'Myelin stripped (% of each damaged segment)';
  const yl = el('text', { class: 'map-axis-label', transform: `translate(11 ${(PAD.top + H - PAD.bottom) / 2}) rotate(-90)`, 'text-anchor': 'middle' }, g);
  yl.textContent = 'Temperature (°C)';
}

/**
 * Stack label baselines so neighbours are at least `gap` apart and all stay inside [lo, hi].
 * Input: desired baselines; output: placed baselines in the same order. Exported for tests.
 */
export function stackLabels(ys, gap, lo, hi) {
  const order = ys.map((y, i) => i).sort((a, b) => ys[a] - ys[b]);
  const out = ys.slice();
  let prev = -Infinity;
  for (const i of order) { out[i] = Math.max(out[i], lo, prev + gap); prev = out[i]; }
  let next = Infinity;
  for (const i of order.slice().reverse()) { out[i] = Math.min(out[i], hi, next - gap); next = out[i]; }
  return out;
}

/**
 * Label each curve at its right end, in the gutter right of the plot (clear of every line, the axis
 * numbers and the region labels), stacked LABEL_GAP apart. A short leader joins a label to a curve
 * that ends before the right edge or whose label had to move.
 */
function placeCurveLabels(layer, labels) {
  if (!labels.length) return;
  const ys = stackLabels(labels.map(l => l.y + 4), LABEL_GAP, PAD.top + 9, H - PAD.bottom - 2);
  const gx = W - PAD.right;
  labels.forEach((l, i) => {
    if (l.x < gx - 1 || Math.abs(ys[i] - 4 - l.y) > 2) {
      el('line', { class: 'map-label-leader', x1: l.x, y1: l.y, x2: gx + 3, y2: ys[i] - 4 }, layer);
    }
    const t = el('text', { class: l.cls, x: gx + 4, y: ys[i] }, layer);
    const lines = curveLabel(l.k, SHORT);
    // A space ends every line but the last, so the label's text reads as words, not "K⁺ 25%blocked".
    lines.forEach((line, j) => {
      const ts = el('tspan', { x: gx + 4, dy: j ? LINE_H : 0 }, t);
      ts.textContent = j < lines.length - 1 ? `${line} ` : line;
    });
  });
}

/** Thin dashed curves for the potassium-block settings that are not selected, labelled in words. */
function drawOtherBlocks(layer, map, state, s, labels) {
  for (const k of map.k_block_pct) {
    if (k === state.kBlockPct) continue;
    const c = findCurve(map, state.mechanism, k);
    if (!c) continue;
    const g = el('g', { class: 'map-other' }, layer);
    let seg = [], last = null;
    const flush = () => { if (seg.length > 1) el('polyline', { points: seg.join(' ') }, g); seg = []; };
    map.loss_pct.forEach((v, i) => {
      const t = c.failure_temp_c[i];
      if (c.status[i] === 'ok' && t != null) { seg.push(`${s.px(v)},${s.py(t)}`); last = { x: s.px(v), y: s.py(t) }; } else flush();
    });
    flush();
    if (last) labels.push({ ...last, cls: 'map-other-label', k });
  }
}

function drawDynamic(layer, map, curve, state, o) {
  layer.replaceChildren();
  if (!curve) return;
  const s = scales(map);
  const labels = [];
  drawOtherBlocks(layer, map, state, s, labels);
  const bt = boundary(map, curve);
  // failing region: everything at or above the boundary
  const pts = map.loss_pct.map((v, i) => `${s.px(v)},${s.py(bt[i])}`);
  el('polygon', {
    class: 'map-fail-region',
    points: [`${s.px(s.x0)},${s.py(s.t1)}`, ...pts, `${s.px(s.x1)},${s.py(s.t1)}`].join(' '),
  }, layer);
  // region labels, so the meaning is never carried by color alone
  const lf = el('text', { class: 'map-region-label map-region-fail', x: W - PAD.right - 6, y: PAD.top + 13, 'text-anchor': 'end' }, layer);
  lf.textContent = 'Signal fails';
  const la = el('text', { class: 'map-region-label map-region-ok', x: PAD.left + 6, y: H - PAD.bottom - 7 }, layer);
  la.textContent = 'Signal arrives';
  // failure curve, drawn only where an exact failure temperature exists
  let seg = [], end = null;
  const flush = () => {
    if (seg.length > 1) {
      el('polyline', { class: 'map-curve', points: seg.join(' ') }, layer);
      const [x, y] = seg[seg.length - 1].split(',').map(Number);
      end = { x, y };
    }
    else if (seg.length === 1) { const [x, y] = seg[0].split(','); el('circle', { class: 'map-curve-dot', cx: x, cy: y, r: 2 }, layer); }
    seg = [];
  };
  map.loss_pct.forEach((v, i) => {
    if (curve.status[i] === 'ok' && curve.failure_temp_c[i] != null) seg.push(`${s.px(v)},${s.py(curve.failure_temp_c[i])}`);
    else flush();
  });
  flush();
  if (end) labels.push({ ...end, cls: 'map-curve-label', k: state.kBlockPct });
  placeCurveLabels(layer, labels);
  // edge arrows (chevrons): no exact failure temperature inside the tested range
  map.loss_pct.forEach((v, i) => {
    const st = curve.status[i], x = s.px(v);
    if (st === 'conducts_to_max') {
      const y = PAD.top;
      el('path', { class: 'map-edge map-edge-up', d: `M${x - 4} ${y + 6}L${x} ${y}L${x + 4} ${y + 6}` }, layer);
    } else if (st === 'fails_at_min') {
      const y = H - PAD.bottom;
      el('path', { class: 'map-edge map-edge-down', d: `M${x - 4} ${y - 6}L${x} ${y}L${x + 4} ${y - 6}` }, layer);
    }
  });
  // cells where the simulated signal gets through again above the failure line
  if (curve.arrives && Array.isArray(map.temps_c)) {
    map.loss_pct.forEach((v, li) => {
      map.temps_c.forEach((t, ti) => {
        const ft = curve.status[li] === 'fails_at_min' ? map.meta.t_min_c : curve.failure_temp_c[li];
        if (ft != null && t >= ft && curve.arrives[li]?.[ti] === true) {
          el('circle', { class: 'map-return', cx: s.px(v), cy: s.py(t), r: 2.5 }, layer);
        }
      });
    });
  }
  // model-nerve point (clamped into the plot, though snapped values are always in range)
  const t = Math.min(s.t1, Math.max(s.t0, state.tempC));
  const cx = s.px(state.lossPct), cy = s.py(t);
  const arriving = !!(o && o.arrives);
  let margin = null;
  if (o && o.failureTempC != null) {
    const y2 = s.py(Math.min(s.t1, Math.max(s.t0, o.failureTempC)));
    el('line', { class: 'map-margin', x1: cx, x2: cx, y1: cy, y2 }, layer);
    margin = { y1: Math.min(cy, y2), y2: Math.max(cy, y2) };
  }
  // the bracket for the main point: where the current curve crosses 38 and 37 °C
  const range = bandRange(map, curve);
  let bracket = null;
  if (range && s.t0 <= NORMAL_BAND[0] && s.t1 >= NORMAL_BAND[1]) {
    const xa = s.px(range.lo), xb = s.px(range.hi);
    const yt = s.py(NORMAL_BAND[1]), yb = s.py(NORMAL_BAND[0]);
    const ym = (yt + yb) / 2;
    const bg = el('g', { class: 'map-bracket' }, layer);
    el('path', { d: `M${xa} ${ym - 4}V${ym}H${xb}V${ym - 4}`, class: 'map-bracket-line' }, bg);
    bracket = { xa, xb, ym, yt, yb, g: bg };
  }
  const g = el('g', { class: `map-you ${arriving ? 'is-arriving' : 'is-failing'}` }, layer);
  el('circle', { cx, cy, r: 6 }, g);
  // the marker shape also differs: a check-like dot for arrives, a cross for fails
  if (o && !o.arrives) {
    el('path', { class: 'map-you-mark', d: `M${cx - 3} ${cy - 3}L${cx + 3} ${cy + 3}M${cx + 3} ${cy - 3}L${cx - 3} ${cy + 3}` }, g);
  }

  // ----- label placement: try spots in order, keep the first one that hits nothing -----
  const bounds = { x0: PAD.left + 2, x1: W - PAD.right - 4, y0: PAD.top + 2, y1: H - PAD.bottom - 2 };
  const obstacles = collectObstacles(layer);
  obstacles.boxes.push({ x0: cx - 6, y0: cy - 6, x1: cx + 6, y1: cy + 6, w: 100 }); // the point itself
  if (margin) obstacles.segs.push({ x0: cx, y0: margin.y1, x1: cx, y1: margin.y2, w: 20 });
  if (bracket) obstacles.boxes.push({ x0: bracket.xa - 1, y0: bracket.ym - 5, x1: bracket.xb + 1, y1: bracket.ym + 1, w: 20, bracket: true });

  // "Model nerve": arrives -> below-left, in the open "arrives" space; fails -> above-right.
  // (Not a second-person label: readers with MS could take the point for their own limit.)
  const you = el('text', { class: 'map-you-label' }, g);
  you.textContent = 'Model nerve';
  const ywid = textWidth(you, 75);
  const flip = cx + 10 + ywid > bounds.x1; // would run into the gutter labels: anchor at its end
  const spot = (dx, dy) => ({ x: cx + dx, y: cy + dy, a: dx < 0 ? 'end' : dx > 0 ? 'start' : 'middle' });
  const below = [spot(-10, 18), spot(10, 18), spot(0, 21), spot(-10, 30), spot(10, 30), spot(-10, 42), spot(10, 42)];
  const above = [spot(10, -9), spot(-10, -9), spot(0, -11), spot(10, -21), spot(-10, -21), spot(10, -33), spot(-10, -33),
    spot(10, -45), spot(-10, -45)];
  let youSpots = arriving ? [...below, ...above] : [...above, ...below];
  youSpots.push(spot(-12, 4), spot(12, 4));
  if (flip) youSpots = youSpots.filter(p => p.a !== 'start');
  place(you, youSpots, obstacles, bounds, 12);

  // Words under each run of two or more edge marks, so the ^ and v rows do not look like stray marks.
  // Hidden from screen readers like the rest of the drawing: the status sentence says the same.
  for (const st of ['conducts_to_max', 'fails_at_min']) {
    const top = st === 'conducts_to_max';
    for (const run of statusRuns(curve, st)) {
      const xa = s.px(map.loss_pct[run.from]), xb = s.px(map.loss_pct[run.to]);
      const t = el('text', { class: 'map-edge-label', 'aria-hidden': 'true' }, layer);
      const text = edgeRunText(st, map.meta);
      const cut = text.lastIndexOf(' at ');
      const one = [text], two = [`${text.slice(0, cut)} `, text.slice(cut + 1)];
      const x0 = Math.max(xa - 3, bounds.x0 + 2), x1 = Math.min(xb + 3, bounds.x1 - 2);
      const spots = [];
      for (const lines of [one, two]) {
        const up = (lines.length - 1) * 12; // a two-line label above the bottom marks starts one line higher
        const ys = top ? [PAD.top + 19, PAD.top + 31, PAD.top + 43]
          : [H - PAD.bottom - 11 - up, H - PAD.bottom - 23 - up, H - PAD.bottom - 35 - up];
        for (const y of ys) {
          spots.push({ x: (xa + xb) / 2, y, a: 'middle', lines }, { x: x0, y, a: 'start', lines }, { x: x1, y, a: 'end', lines });
        }
      }
      // Inside the plot first; for the top row, the strip above the frame is the fallback (it is
      // clear of every line, and on a phone the bold curve leaves no room beside the marks).
      let put = place(t, spots, obstacles, bounds, 2, 0);
      if (!put && top) {
        const strip = { ...bounds, y0: 0, y1: PAD.top };
        put = place(t, [{ x: x0, y: PAD.top - 6, a: 'start', lines: one }], obstacles, strip, 0, DASHED_OK);
      }
      if (!put) put = place(t, spots, obstacles, bounds, 2, DASHED_OK);
      if (!put) t.remove();
    }
  }

  // The region labels give way to the point's label: they take the first clear spot in their region.
  const rx = W - PAD.right - 6, ry = PAD.top + 13, ay = H - PAD.bottom - 7;
  const steps = [0, 1, 2, 3, 4, 5];
  place(lf, steps.map(k => ({ x: rx, y: ry + 14 * k, a: 'end' })), obstacles, bounds, 0);
  place(la, [...steps.map(k => ({ x: PAD.left + 6, y: ay - 14 * k, a: 'start' })),
    ...steps.map(k => ({ x: PAD.left + 6 + 30 * k, y: ay, a: 'start' }))], obstacles, bounds, 0);

  // gap on the dashed line, e.g. "+0.6 °C"; left out when there is no clear room (the status says it)
  if (margin && Math.abs(o.marginC) > EPS && margin.y2 - margin.y1 >= 10) {
    const gl = el('text', { class: 'map-margin-label' }, layer);
    gl.textContent = gapLabel(o.marginC);
    const my = (margin.y1 + margin.y2) / 2 + 3.5;
    const ok = place(gl, [{ x: cx + 5, y: my, a: 'start' }, { x: cx - 5, y: my, a: 'end' },
      { x: cx + 5, y: margin.y1 + 9, a: 'start' }, { x: cx - 5, y: margin.y1 + 9, a: 'end' },
      { x: cx + 5, y: margin.y2 - 2, a: 'start' }, { x: cx - 5, y: margin.y2 - 2, a: 'end' }],
    obstacles, bounds, 2, DASHED_OK);
    if (!ok) gl.remove();
  }

  // label for the bracket: next to it if there is room, else the nearest clear spot with a thin
  // leader; if nothing is clear, the bracket and its label are left out rather than overlap.
  if (bracket) {
    const bl = el('text', { class: 'map-bracket-label' }, bracket.g);
    const { xa, xb, ym, yt, yb } = bracket;
    // Every line but the last ends in a space, so the label's text reads "arrives, 38 °C", not "arrives,38 °C".
    const one = ['Here, 37\u00a0°C arrives, 38\u00a0°C fails'];
    const two = ['Here, 37\u00a0°C arrives, ', '38\u00a0°C fails'];
    const three = ['Here, ', '37\u00a0°C arrives, ', '38\u00a0°C fails'];
    const spots = [];
    for (const lines of [one, two, three]) {
      const up = (lines.length - 1) * 12; // baseline of the first line when stacking upward
      spots.push({ x: xa - 4, y: yb + 11, a: 'end', lines }, { x: xa - 4, y: yt - 4 - up, a: 'end', lines },
        { x: xb + 4, y: yb + 11, a: 'start', lines }, { x: xb + 4, y: yt - 4 - up, a: 'start', lines });
    }
    const far = [];
    for (const lines of [one, two, three]) {
      const up = (lines.length - 1) * 12;
      for (let k = 0; k < 5; k++) {
        for (const y of [yb + 11 + 12 * k, yt - 4 - up - 12 * k]) {
          for (let x = bounds.x0 + 2; x < bounds.x1; x += 8) far.push({ x, y, a: 'start', lines, leader: true });
        }
      }
    }
    // nearest first (by the start of the label's first line), so the label stays close to the bracket
    far.sort((p, q) => Math.hypot(p.x - xa, p.y - ym) - Math.hypot(q.x - xa, q.y - ym));
    const target = { xa, xb, ym };
    const put = place(bl, [...spots, ...far], obstacles, bounds, 2, DASHED_OK, target);
    if (!put) bracket.g.remove();
    else if (put.leader && put.box) {
      const ln = leaderLine(put.box, target);
      if (Math.hypot(ln.x1 - ln.x0, ln.y1 - ln.y0) > 3)
      el('line', { class: 'map-bracket-leader', x1: ln.x0, y1: ln.y0, x2: ln.x1, y2: ln.y1 }, bracket.g);
    }
  }
}

/** Width of an SVG text element, or the fallback where layout is not available. */
function textWidth(node, fallback) {
  try { const w = node.getComputedTextLength(); return w > 0 ? w : fallback; } catch { return fallback; }
}

/** Boxes of the labels and line segments of the curves already drawn in the layer. */
function collectObstacles(layer) {
  const boxes = [], segs = [];
  const svg = layer.ownerSVGElement;
  for (const n of svg.querySelectorAll('.map-band-label, .map-curve-label, .map-other-label')) {
    const b = bbox(n);
    if (b) boxes.push({ ...b, w: 60 });
  }
  for (const n of layer.querySelectorAll('.map-edge')) {
    const b = bbox(n);
    if (b) boxes.push({ x0: b.x0 - 2, y0: b.y0 - 2, x1: b.x1 + 2, y1: b.y1 + 2, w: 3 });
  }
  const lines = [['polyline.map-curve', 100], ['.map-other polyline', 3]];
  for (const [sel, w] of lines) {
    for (const n of layer.querySelectorAll(sel)) {
      const p = n.getAttribute('points').trim().split(/\s+/).map(q => q.split(',').map(Number));
      for (let i = 0; i + 1 < p.length; i++) segs.push({ x0: p[i][0], y0: p[i][1], x1: p[i + 1][0], y1: p[i + 1][1], w });
    }
  }
  for (const n of layer.querySelectorAll('.map-label-leader')) {
    const a = ['x1', 'y1', 'x2', 'y2'].map(k => +n.getAttribute(k));
    segs.push({ x0: a[0], y0: a[1], x1: a[2], y1: a[3], w: 3 });
  }
  return { boxes, segs };
}

function bbox(n) {
  try {
    const b = n.getBBox();
    return b.width || b.height ? { x0: b.x, y0: b.y, x1: b.x + b.width, y1: b.y + b.height } : null;
  } catch { return null; }
}

/**
 * Collision cost of a box against labels and lines: 0 means it is clear. The bold current curve
 * (weight >= 100) must also stay pad px away (true distance, e.g. 12 px for the point's label).
 * Exported for tests.
 */
export function cost(box, obstacles, pad = 0) {
  let c = 0;
  for (const o of obstacles.boxes) if (box.x0 < o.x1 && box.x1 > o.x0 && box.y0 < o.y1 && box.y1 > o.y0) c += o.w ?? 10;
  for (const sgm of obstacles.segs) {
    const hit = sgm.w >= 100 && pad > 0 ? segBoxDist(sgm, box) < pad : segHitsBox(sgm, box);
    if (hit) c += sgm.w ?? 10;
  }
  return c;
}

/** Shortest distance between a segment and a box (0 if they touch). */
export function segBoxDist(sg, b) {
  if (segHitsBox(sg, b)) return 0;
  const ptBox = (x, y) => Math.hypot(Math.max(b.x0 - x, 0, x - b.x1), Math.max(b.y0 - y, 0, y - b.y1));
  const ptSeg = (x, y) => {
    const dx = sg.x1 - sg.x0, dy = sg.y1 - sg.y0, L = dx * dx + dy * dy;
    const t = L ? Math.max(0, Math.min(1, ((x - sg.x0) * dx + (y - sg.y0) * dy) / L)) : 0;
    return Math.hypot(x - sg.x0 - t * dx, y - sg.y0 - t * dy);
  };
  return Math.min(ptBox(sg.x0, sg.y0), ptBox(sg.x1, sg.y1),
    ptSeg(b.x0, b.y0), ptSeg(b.x1, b.y0), ptSeg(b.x0, b.y1), ptSeg(b.x1, b.y1));
}

/** Does the segment cross the box? (Clips the segment to the box, Liang-Barsky.) */
export function segHitsBox(sg, b) {
  let t0 = 0, t1 = 1;
  const dx = sg.x1 - sg.x0, dy = sg.y1 - sg.y0;
  const tests = [[-dx, sg.x0 - b.x0], [dx, b.x1 - sg.x0], [-dy, sg.y0 - b.y0], [dy, b.y1 - sg.y0]];
  for (const [p, q] of tests) {
    if (p === 0) { if (q < 0) return false; continue; }
    const r = q / p;
    if (p < 0) { if (r > t1) return false; if (r > t0) t0 = r; }
    else { if (r < t0) return false; if (r < t1) t1 = r; }
  }
  return true;
}

/**
 * Put a text label at the first spot that is inside bounds and hits nothing; if none is clear, use the
 * spot with the lowest cost (or give up and return null if even that costs more than maxCost). The label is measured once
 * per set of lines and then moved arithmetically, so trying many spots is cheap. The placed box joins
 * the obstacles so later labels avoid it. Returns { ...spot, box } or null.
 */
function place(node, spots, obstacles, bounds, pad, maxCost = Infinity, leaderTo = null) {
  const sizes = new Map();
  // Boxes of each line, measured at x = 0 with start anchoring, so a ragged multi-line label can
  // tuck in beside a sloping curve.
  const measure = sp => {
    const key = sp.lines ? sp.lines.join('\n') : '';
    if (!sizes.has(key)) {
      setSpot(node, { ...sp, x: 0, y: 0, a: 'start' });
      const parts = sp.lines ? [...node.querySelectorAll('tspan')] : [node];
      const bs = parts.map(bbox);
      sizes.set(key, bs.every(Boolean) ? bs : null);
    }
    return sizes.get(key);
  };
  let best = null;
  for (const sp of spots) {
    const m = measure(sp);
    if (!m) { best = { sp, c: 0 }; break; }
    const boxes = m.map(b => {
      const w = b.x1 - b.x0;
      const x0 = sp.x + b.x0 - (sp.a === 'end' ? w : sp.a === 'middle' ? w / 2 : 0);
      return { x0: x0 - 1, y0: sp.y + b.y0 - 1, x1: x0 + w + 1, y1: sp.y + b.y1 + 1 };
    });
    const out = boxes.some(box => box.x0 < bounds.x0 || box.x1 > bounds.x1 || box.y0 < bounds.y0 || box.y1 > bounds.y1);
    let c = boxes.reduce((sum, box) => sum + cost(box, obstacles, pad), 0) + (out ? 1e6 : 0);
    if (sp.leader && leaderTo) {
      // the leader must not cut through another label or the bold curve
      const ln = leaderLine(unionBox(boxes), leaderTo);
      for (const o of obstacles.boxes) if (!o.bracket && segHitsBox(ln, o)) c += o.w ?? 10;
      for (const sg of obstacles.segs) if (sg.w >= 100 && segsCross(ln, sg)) c += sg.w;
    }
    if (!best || c < best.c) best = { sp, c, boxes };
    if (c === 0) break;
  }
  if (!best || best.c > maxCost) return null;
  setSpot(node, best.sp);
  if (!best.boxes) return { ...best.sp, box: null };
  for (const b of best.boxes) obstacles.boxes.push({ ...b, w: 50 });
  return { ...best.sp, box: unionBox(best.boxes) };
}

function unionBox(bs) {
  return bs.reduce((u, b) => ({ x0: Math.min(u.x0, b.x0), y0: Math.min(u.y0, b.y0), x1: Math.max(u.x1, b.x1), y1: Math.max(u.y1, b.y1) }));
}

/**
 * Leader from a label box to the nearer end of the bracket { xa, xb, ym }: it meets the top of the
 * end tick on the label's own side of the curve, from the closest point of the box.
 */
function leaderLine(b, br) {
  const left = (b.x0 + b.x1) / 2 < (br.xa + br.xb) / 2;
  const tx = left ? br.xa : br.xb, ty = br.ym - 4;
  return { x0: Math.min(b.x1, Math.max(b.x0, tx)), y0: Math.min(b.y1, Math.max(b.y0, ty)), x1: tx, y1: ty };
}

/** Do two segments cross? */
function segsCross(a, b) {
  const d = (p, q, r) => (q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x);
  const A = { x: a.x0, y: a.y0 }, B = { x: a.x1, y: a.y1 }, C = { x: b.x0, y: b.y0 }, D = { x: b.x1, y: b.y1 };
  return d(A, B, C) * d(A, B, D) < 0 && d(C, D, A) * d(C, D, B) < 0;
}

function setSpot(node, sp) {
  node.setAttribute('x', sp.x);
  node.setAttribute('y', sp.y);
  node.setAttribute('text-anchor', sp.a);
  if (sp.lines) {
    node.replaceChildren();
    sp.lines.forEach((line, i) => {
      const ts = el('tspan', { x: sp.x, dy: i ? 12 : 0 }, node);
      ts.textContent = line;
    });
  }
}

// ---------- component ----------

export const MAP_LOADING_TEXT = 'Drawing the failure map…';
export const MAP_ERROR_TEXT = 'We couldn\u2019t load the failure map. Try again. If that doesn\u2019t help, check your connection.';
// Why this section matters to a person, before any instruction. No number about people, so no citation.
export const MAP_IMPACT_TEXT = 'Symptoms can come and go with warmth because a damaged nerve can sit very close to its limit. This map shows how close, in our model.';

/**
 * Mounts the map. If the data will not load, the section keeps its heading and lead, says so in an
 * alert and offers "Try again", which fetches again and rebuilds the section.
 */
export async function mount(element, store) {
  let live = true, cleanup = () => {};
  const start = async () => {
    const stop = await build(element, store, async () => {
      if (!live) return;
      await start();
      // The pressed button is gone: put keyboard focus on the section's heading, not back at the page top.
      const h = element.querySelector('.map-title');
      if (h) { h.setAttribute('tabindex', '-1'); h.focus({ preventScroll: true }); }
    });
    if (live) cleanup = stop; else stop();
  };
  await start();
  return () => { live = false; cleanup(); };
}

async function build(element, store, retry) {
  element.classList.add('failure-map');
  element.innerHTML = `
    <h2 class="map-title">When does the damaged nerve fail?</h2>
    <div class="map-cols">
      <div class="map-lead">
        <p class="map-impact"></p>
        <p class="map-takeaway" hidden></p>
        <p class="map-sample" hidden>Sample data: these numbers are made up for testing, not model results.</p>
        <p class="map-caveat">These temperatures belong to one simulated fiber. They are not thresholds for a person. The exact temperature is not a prediction: other plausible settings move it by several degrees (see <a href="#sensitivity">How sure are we?</a>).</p>
        <div class="map-how">
          <p class="map-hint">Tap or drag on the map to move the model nerve. The gray band is one degree of warming, from 37 to 38\u00a0°C.</p>
          <details class="map-howto">
            <summary>How to read this map</summary>
            <ul>
              <li>Across: how much myelin is stripped from each of three neighboring damaged segments of the nerve. Up: temperature.</li>
              <li>Above the line (shaded red) the signal fails; below it the signal arrives.</li>
              <li>The bold red line is the failure line for the potassium setting chosen on the slider.</li>
              <li>Dashed lines: the failure line for the other potassium (K\u207a) settings. In this model, blocking some K\u207a channels lets the nerve get warmer before it fails.</li>
              <li>A row of ^ marks along the top edge means the signal still arrives at 45 °C, the hottest temperature tested, so that nerve has no failure temperature on this map. A v mark along the bottom edge means it fails even at 33 °C, the coolest tested.</li>
              <li>On a touchscreen, drag sideways to change the damage; a vertical swipe scrolls the page.</li>
              <li>Keyboard: focus the map, then use left and right arrows for damage, up and down arrows for temperature (one tested step), Page Up and Page Down for 1 °C, Home and End for the least and most damage.</li>
            </ul>
          </details>
        </div>
      </div>
      <div class="map-figure">
        <p class="map-fig-label">Failure map \u00b7 model output, not a measurement</p>
        <div class="map-plot"></div>
        <p class="map-k-note" hidden></p>
        <p class="map-status" id="map-status" aria-live="off" aria-atomic="true"></p>
        <p class="map-sr" id="map-keys">Left and right arrow keys change myelin stripped. Up and down arrow keys change temperature by one tested step. Page Up and Page Down change it by 1 degree. Home and End jump to the least and most damage. The sliders do the same.</p>
        <p class="map-block-note">Block lines use our main settings; see <a href="#sensitivity">How sure are we?</a></p>
        <p class="map-return-note" hidden>Small rings above the line mark settings where the model lets the signal through again after it first failed.</p>
      </div>
    </div>
    <p class="map-next-row"><a class="map-next" href="#challenges">Next: predict, then test${iconHTML('arrow-down')}</a></p>`;
  element.querySelector('.map-impact').textContent = MAP_IMPACT_TEXT;
  element.querySelector('.map-k-note').textContent = K_NOTE;
  const plot = element.querySelector('.map-plot');
  const statusEl = element.querySelector('.map-status');
  plot.innerHTML = skeletonHTML('map', MAP_LOADING_TEXT);

  let map, index;
  try {
    [map, index] = await Promise.all([
      getJSON(MAP_URL),
      getJSON(INDEX_URL),
    ]);
  } catch (err) {
    console.error('map.js: data load failed', err);
    // Nothing to read the instructions against: keep the heading and the lead, say what failed, offer a retry.
    element.innerHTML = `
      <h2 class="map-title">When does the damaged nerve fail?</h2>
      <p class="map-impact"></p>
      <p class="map-error" role="alert"></p>
      <button type="button" class="map-retry">Try again</button>`;
    element.querySelector('.map-impact').textContent = MAP_IMPACT_TEXT;
    element.querySelector('.map-error').textContent = MAP_ERROR_TEXT;
    element.querySelector('.map-retry').addEventListener('click', retry, { once: true });
    return () => {};
  }
  plot.replaceChildren();
  if (map.meta?.fixture || index.meta?.fixture) element.querySelector('.map-sample').hidden = false;
  const tk = element.querySelector('.map-takeaway');
  tk.textContent = takeaway(map);
  tk.hidden = false;

  // Only damage levels present in both files, in case one file is newer than the other.
  const shared = index.loss_pct.filter(v => map.loss_pct.includes(v));
  const lossList = [...(shared.length ? shared : map.loss_pct)].sort((a, b) => a - b);
  const tempList = [...index.temps_c].sort((a, b) => a - b);

  fitTo(plot.clientWidth);
  const svg = el('svg', {
    viewBox: `0 0 ${W} ${H}`, class: 'map-svg', role: 'application', tabindex: '0',
    // Short name; on focus the description reads the current result, then the keys.
    'aria-label': 'Failure map', 'aria-describedby': 'map-status map-keys',
  });
  plot.appendChild(svg);
  // Announce the result only while the map itself has focus, so other controls are not talked over.
  svg.addEventListener('focus', () => statusEl.setAttribute('aria-live', 'polite'));
  svg.addEventListener('blur', () => statusEl.setAttribute('aria-live', 'off'));
  let layer, s;
  const kNote = element.querySelector('.map-k-note');
  const draw = () => {
    kNote.hidden = !SHORT; // the short labels need their key; the long ones say it themselves
    svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
    svg.replaceChildren();
    drawStatic(svg, map);
    layer = el('g', { class: 'map-dynamic', 'aria-hidden': 'true' }, svg);
    svg.querySelector('.map-axes').setAttribute('aria-hidden', 'true');
    s = scales(map);
  };
  draw();
  const toPlot = evt => {
    const pt = svg.createSVGPoint();
    pt.x = evt.clientX; pt.y = evt.clientY;
    return pt.matrixTransform(svg.getScreenCTM().inverse());
  };
  const setFromPointer = evt => {
    const p = toPlot(evt);
    store.set({ lossPct: snap(s.vx(p.x), lossList), tempC: snap(s.vy(p.y), tempList) });
  };
  let dragging = false;
  // Mouse and pen move the point at once. For touch, only a tap (little movement) or a mostly
  // sideways drag moves it, so a vertical swipe that starts on the map just scrolls the page.
  let start = null, touchDrag = false;
  svg.addEventListener('pointerdown', e => {
    if (e.button !== 0 || e.isPrimary === false) return; // left button / first finger only
    dragging = true;
    if (e.pointerType === 'touch') { start = { x: e.clientX, y: e.clientY }; touchDrag = false; }
    else { start = null; svg.setPointerCapture(e.pointerId); setFromPointer(e); }
  });
  svg.addEventListener('pointermove', e => {
    if (!dragging) return;
    if (e.pointerType !== 'touch') {
      // The button was let go outside the map: stop following the pointer.
      if (!(e.buttons & 1)) { dragging = false; return; }
      setFromPointer(e); return;
    }
    if (!start) return;
    const dx = Math.abs(e.clientX - start.x), dy = Math.abs(e.clientY - start.y);
    if (!touchDrag && dx > 10 && dx > 2 * dy) touchDrag = true;
    if (touchDrag) setFromPointer(e);
  });
  svg.addEventListener('pointerup', e => {
    if (dragging && start && e.pointerType === 'touch' && !touchDrag &&
        Math.hypot(e.clientX - start.x, e.clientY - start.y) < 10) setFromPointer(e);
    dragging = false;
  });
  svg.addEventListener('pointercancel', () => { dragging = false; });
  svg.addEventListener('lostpointercapture', () => { dragging = false; });
  svg.addEventListener('keydown', e => {
    const st = store.get();
    const moves = {
      ArrowLeft: () => ({ lossPct: step(st.lossPct, lossList, -1) }),
      ArrowRight: () => ({ lossPct: step(st.lossPct, lossList, 1) }),
      ArrowDown: () => ({ tempC: step(st.tempC, tempList, -1) }),
      ArrowUp: () => ({ tempC: step(st.tempC, tempList, 1) }),
      PageUp: () => ({ tempC: snap(snap(st.tempC, tempList) + 1, tempList) }),
      PageDown: () => ({ tempC: snap(snap(st.tempC, tempList) - 1, tempList) }),
      Home: () => ({ lossPct: lossList[0] }),
      End: () => ({ lossPct: lossList[lossList.length - 1] }),
    };
    if (moves[e.key]) { e.preventDefault(); store.set(moves[e.key]()); }
  });

  const render = () => {
    const st = store.get();
    const state = { ...st, lossPct: snap(st.lossPct, lossList), tempC: snap(st.tempC, tempList) };
    const curve = findCurve(map, state.mechanism, state.kBlockPct);
    const o = outcome(map, curve, state.lossPct, state.tempC);
    drawDynamic(layer, map, curve, state, o);
    element.querySelector('.map-return-note').hidden = !layer.querySelector('.map-return');
    statusEl.textContent = `${state.lossPct}% of the myelin stripped from each damaged segment, at ${fmt(state.tempC)} °C. ` + describe(o, state.tempC, map);
    statusEl.classList.toggle('is-failing', !!o && !o.arrives);
  };
  render(); // subscribe() fires on changes only, so draw once now
  // Redraw at the new width (same svg element, so keyboard focus stays on the map).
  const resize = new ResizeObserver(() => {
    const before = W;
    fitTo(plot.clientWidth);
    if (W !== before) { draw(); render(); }
  });
  resize.observe(plot);
  const unsubscribe = store.subscribe(render);
  return () => { unsubscribe(); resize.disconnect(); };
}
