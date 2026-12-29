// T8 — Failure map with "you are here" point.
// Site contract: export mount(element, store). Reads web/data/failure_map.json
// and web/data/traces/index.json. State: { lossPct, tempC, kBlockPct, mechanism }.

const SVG_NS = 'http://www.w3.org/2000/svg';
const MAP_URL = new URL('../data/failure_map.json', import.meta.url);
const INDEX_URL = new URL('../data/traces/index.json', import.meta.url);

// Plot geometry in viewBox units. The chart is redrawn at its container's width (300 to 600 px),
// so one viewBox unit is about one CSS pixel and its text keeps its real size on a phone and a laptop.
let W = 360;
let H = 260;
function fitTo(width) {
  W = Math.min(600, Math.max(300, Math.round(width) || 360));
  H = Math.round(Math.min(340, Math.max(240, W * 0.72)));
}
// The right padding is a gutter for the curve labels ("50% block"), so they never sit on a line.
const PAD = { left: 46, right: 60, top: 20, bottom: 40 };
// Temperature ticks: 37 and 38 get their own ticks so the gray band's edges are labelled.
const TEMP_TICKS = [33, 35, 37, 38, 40, 42, 45];
const LABEL_GAP = 14; // minimum vertical distance between stacked curve labels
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
 * Returns { arrives, status, failureTempC, marginC, marginIsLowerBound, returnsAbove }.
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
    return { arrives: sim ?? true, status, failureTempC: null, marginC: tMax - tempC, marginIsLowerBound: true, returnsAbove: false };
  }
  if (status === 'fails_at_min') {
    const back = !!sim;
    return { arrives: sim ?? false, status, failureTempC: null, marginC: tMin - tempC, marginIsLowerBound: true,
      returnsAbove: back, failsAgainAtC: back ? nextGridFailure(map, curve, lossPct, tempC) : null };
  }
  if (ft == null) return null; // an "ok" row without a failure temperature: no result, never "fails at 0 °C"
  // EPS: grid temperatures can carry float noise (37.30000000000006); equal to the failure temperature fails.
  const arrives = sim ?? tempC < ft - EPS;
  const back = arrives && tempC >= ft - EPS;
  return { arrives, status, failureTempC: ft, marginC: ft - tempC, marginIsLowerBound: false,
    returnsAbove: back, failsAgainAtC: back ? nextGridFailure(map, curve, lossPct, tempC) : null };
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
  if (!o) return 'No result for this setting.';
  const { t_min_c: tMin, t_max_c: tMax } = map.meta;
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
    return `The signal arrives. This nerve fails at ${fmtFail(o.failureTempC, o.marginC)} °C, ` +
      `${fmtGap(o.marginC)} warmer than now.`;
  }
  const cool = -o.marginC;
  return `The signal fails. This nerve fails at ${fmtFail(o.failureTempC, o.marginC)} °C. ` +
    (Math.abs(cool) < EPS ? 'It is exactly at that temperature, so any cooling would bring the signal back.'
      : cool < SMALL ? 'It is less than 0.1 °C above that, so a tiny amount of cooling would bring the signal back.'
        : `Cooling by ${gapWord(cool)} ${fmtGap(cool)} would bring the signal back.`);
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
  for (const v of inRange.length >= 4 ? inRange : niceTicks(s.t0, s.t1, 5)) {
    el('line', { class: 'map-tick', x1: PAD.left - 4, x2: PAD.left, y1: s.py(v), y2: s.py(v) }, g);
    const t = el('text', { class: 'map-tick-label', x: PAD.left - 6, y: s.py(v) + 3.5, 'text-anchor': 'end' }, g);
    t.textContent = `${v}`;
  }
  if (b1 - b0 >= 0.5) {
    const bl = el('text', { class: 'map-band-label', x: PAD.left + 5, y: (s.py(b0) + s.py(b1)) / 2 + 3.5 }, g);
    bl.textContent = '1 °C of warming';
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
  const ys = stackLabels(labels.map(l => l.y + 3.5), LABEL_GAP, PAD.top + 8, H - PAD.bottom - 2);
  const gx = W - PAD.right;
  labels.forEach((l, i) => {
    if (l.x < gx - 1 || Math.abs(ys[i] - 3.5 - l.y) > 2) {
      el('line', { class: 'map-label-leader', x1: l.x, y1: l.y, x2: gx + 3, y2: ys[i] - 3.5 }, layer);
    }
    const t = el('text', { class: l.cls, x: gx + 4, y: ys[i] }, layer);
    t.textContent = l.text;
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
    if (last) labels.push({ ...last, cls: 'map-other-label', text: `${k}% block` });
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
  if (end) labels.push({ ...end, cls: 'map-curve-label', text: `${state.kBlockPct}% block` });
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
  // you-are-here point (clamped into the plot, though snapped values are always in range)
  const t = Math.min(s.t1, Math.max(s.t0, state.tempC));
  const cx = s.px(state.lossPct), cy = s.py(t);
  if (o && o.failureTempC != null) {
    el('line', { class: 'map-margin', x1: cx, x2: cx, y1: cy, y2: s.py(o.failureTempC) }, layer);
  }
  const g = el('g', { class: `map-you ${o && o.arrives ? 'is-arriving' : 'is-failing'}` }, layer);
  el('circle', { cx, cy, r: 6 }, g);
  // the marker shape also differs: a check-like dot for arrives, a cross for fails
  if (o && !o.arrives) {
    el('path', { class: 'map-you-mark', d: `M${cx - 3} ${cy - 3}L${cx + 3} ${cy + 3}M${cx + 3} ${cy - 3}L${cx - 3} ${cy + 3}` }, g);
  }
  const lbl = el('text', { class: 'map-you-label', x: cx + (cx > W * 0.65 ? -10 : 10), y: cy - 9, 'text-anchor': cx > W * 0.65 ? 'end' : 'start' }, g);
  lbl.textContent = 'You are here';
}

// ---------- component ----------

export async function mount(element, store) {
  element.classList.add('failure-map');
  element.innerHTML = `
    <h2 class="map-title">When does the damaged nerve fail?</h2>
    <p class="map-sample" hidden>Sample data: these numbers are made up for testing, not model results.</p>
    <p class="map-hint">Tap or drag on the map to move your nerve. The gray band is one degree of warming, from 37 to 38 °C.</p>
    <details class="map-howto">
      <summary>How to read this map</summary>
      <ul>
        <li>Across: how much myelin is stripped from each of three neighboring damaged segments of the nerve. Up: temperature.</li>
        <li>Above the line (shaded red) the signal fails; below it the signal arrives.</li>
        <li>The bold red line is your potassium-block setting; the thin dashed lines show the other settings.</li>
        <li>A row of ^ marks along the top edge means the signal still arrives at 45 °C, the hottest temperature tested, so that nerve has no failure temperature on this map. A v mark along the bottom edge means it fails even at 33 °C, the coolest tested.</li>
        <li>On a touchscreen, drag sideways to change the damage; a vertical swipe scrolls the page.</li>
        <li>Keyboard: focus the map, then use left and right arrows for damage, up and down arrows for temperature (one tested step), Page Up and Page Down for 1 °C, Home and End for the least and most damage.</li>
      </ul>
    </details>
    <div class="map-plot"></div>
    <p class="map-status" aria-live="off" aria-atomic="true"></p>
    <p class="map-caveat">The exact temperature is not a prediction: other plausible settings move it by several degrees (see <a href="#sensitivity">How sure are we?</a>).</p>
    <p class="map-return-note" hidden>Small rings above the line mark settings where the model lets the signal through again after it first failed.</p>`;
  const plot = element.querySelector('.map-plot');
  const statusEl = element.querySelector('.map-status');

  let map, index;
  try {
    [map, index] = await Promise.all([
      fetch(MAP_URL).then(r => { if (!r.ok) throw new Error(r.status); return r.json(); }),
      fetch(INDEX_URL).then(r => { if (!r.ok) throw new Error(r.status); return r.json(); }),
    ]);
  } catch (err) {
    statusEl.textContent = 'The failure map could not be loaded.';
    console.error('map.js: data load failed', err);
    return () => {};
  }
  if (map.meta?.fixture || index.meta?.fixture) element.querySelector('.map-sample').hidden = false;

  const lossList = [...index.loss_pct].sort((a, b) => a - b);
  const tempList = [...index.temps_c].sort((a, b) => a - b);

  fitTo(plot.clientWidth);
  const svg = el('svg', {
    viewBox: `0 0 ${W} ${H}`, class: 'map-svg', role: 'application', tabindex: '0',
    'aria-label': 'Failure map. Myelin stripped across, temperature up; above the line the signal fails, below it the signal arrives. ' +
      'Left and right arrow keys change myelin stripped, up and down change temperature, Page Up and Page Down change it by 1 degree, ' +
      'Home and End jump to the least and most damage. The sliders do the same. The result is read out and written below the map.',
  });
  plot.appendChild(svg);
  // Announce the result only while the map itself has focus, so other controls are not talked over.
  svg.addEventListener('focus', () => statusEl.setAttribute('aria-live', 'polite'));
  svg.addEventListener('blur', () => statusEl.setAttribute('aria-live', 'off'));
  let layer, s;
  const build = () => {
    svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
    svg.replaceChildren();
    drawStatic(svg, map);
    layer = el('g', { class: 'map-dynamic', 'aria-hidden': 'true' }, svg);
    svg.querySelector('.map-axes').setAttribute('aria-hidden', 'true');
    s = scales(map);
  };
  build();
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
    dragging = true;
    if (e.pointerType === 'touch') { start = { x: e.clientX, y: e.clientY }; touchDrag = false; }
    else { svg.setPointerCapture(e.pointerId); setFromPointer(e); }
  });
  svg.addEventListener('pointermove', e => {
    if (!dragging) return;
    if (e.pointerType !== 'touch') { setFromPointer(e); return; }
    const dx = Math.abs(e.clientX - start.x), dy = Math.abs(e.clientY - start.y);
    if (!touchDrag && dx > 10 && dx > 2 * dy) touchDrag = true;
    if (touchDrag) setFromPointer(e);
  });
  svg.addEventListener('pointerup', e => {
    if (dragging && e.pointerType === 'touch' && !touchDrag &&
        Math.hypot(e.clientX - start.x, e.clientY - start.y) < 10) setFromPointer(e);
    dragging = false;
  });
  svg.addEventListener('pointercancel', () => { dragging = false; });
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
    if (W !== before) { build(); render(); }
  });
  resize.observe(plot);
  const unsubscribe = store.subscribe(render);
  return () => { unsubscribe(); resize.disconnect(); };
}
