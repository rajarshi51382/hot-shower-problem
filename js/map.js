// T8 — Failure map with "you are here" point.
// Site contract: export mount(element, store). Reads web/data/failure_map.json
// and web/data/traces/index.json. State: { lossPct, tempC, kBlockPct, mechanism }.

const SVG_NS = 'http://www.w3.org/2000/svg';
const MAP_URL = new URL('../data/failure_map.json', import.meta.url);
const INDEX_URL = new URL('../data/traces/index.json', import.meta.url);

// Plot geometry in viewBox units. The SVG scales to its container width.
const W = 360;
const H = 260;
const PAD = { left: 46, right: 12, top: 14, bottom: 40 };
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
  const arrives = sim ?? tempC < ft;
  const back = arrives && tempC >= ft;
  return { arrives, status, failureTempC: ft, marginC: ft - tempC, marginIsLowerBound: false,
    returnsAbove: back, failsBelow: !arrives && tempC < ft, failsAgainAtC: back ? nextGridFailure(map, curve, lossPct, tempC) : null };
}

const fmt = x => (Math.round(x * 10) / 10).toFixed(1);
const SMALL = 0.1; // below this, one decimal would round a real margin to 0.0

/** A positive temperature difference in words; never shows "0.0" for a non-zero gap. */
export function fmtGap(d) {
  return d < SMALL ? 'less than 0.1 °C' : `${fmt(d)} °C`;
}

/** Failure temperature with two decimals when the margin is too small for one. */
function fmtFail(ft, margin) {
  return Math.abs(margin) < SMALL ? ft.toFixed(2) : fmt(ft);
}

/** Plain-language sentence for the outcome; never relies on color. */
export function describe(o, tempC, map) {
  if (!o) return 'No result for this setting.';
  const { t_min_c: tMin, t_max_c: tMax } = map.meta;
  if (o.returnsAbove) {
    const first = o.failureTempC != null ? `${fmt(o.failureTempC)} °C` : `${fmt(tMin)} °C, the coolest temperature tested`;
    return `The signal arrives here, although this nerve first fails at ${first}. ` +
      (o.failsAgainAtC != null
        ? `In a band above that, the model lets the signal through again; it fails again at ${fmt(o.failsAgainAtC)} °C.`
        : `Above that, the model lets the signal through again, all the way up to ${fmt(tMax)} °C, the hottest temperature tested.`);
  }
  if (o.failsBelow) {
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
  if (o.status === 'fails_at_min') {
    return `The signal fails. It fails even at ${fmt(tMin)} °C, the coolest temperature tested, ` +
      (tempC <= tMin ? 'so we cannot say how much cooling would bring it back.'
        : `so it would need more than ${fmtGap(-o.marginC)} of cooling.`);
  }
  if (o.arrives) {
    return `The signal arrives. This nerve fails at ${fmtFail(o.failureTempC, o.marginC)} °C, ` +
      `${fmtGap(o.marginC)} warmer than now.`;
  }
  const cool = -o.marginC;
  return `The signal fails. This nerve fails at ${fmtFail(o.failureTempC, o.marginC)} °C. ` +
    (cool === 0 ? 'It is exactly at that temperature, so any cooling would bring the signal back.'
      : cool < SMALL ? 'It is less than 0.1 °C above that, so a tiny amount of cooling would bring the signal back.'
        : `Cooling by more than ${fmtGap(cool)} would bring the signal back.`);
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

/** Temperature ticks on whole degrees counted from the coolest tested, so 37 °C is labelled for 33-45. */
export function tempTicks(a, b) {
  if (!Number.isInteger(a) || !(b > a)) return niceTicks(a, b, 5);
  const stepV = Math.max(1, Math.ceil((b - a) / 6));
  const out = [];
  for (let v = a; v <= b + 1e-9; v += stepV) out.push(v);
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
  for (const v of tempTicks(s.t0, s.t1)) {
    el('line', { class: 'map-tick', x1: PAD.left - 4, x2: PAD.left, y1: s.py(v), y2: s.py(v) }, g);
    const t = el('text', { class: 'map-tick-label', x: PAD.left - 6, y: s.py(v) + 3.5, 'text-anchor': 'end' }, g);
    t.textContent = `${v}`;
  }
  el('rect', { class: 'map-frame', x: PAD.left, y: PAD.top, width: W - PAD.left - PAD.right, height: H - PAD.top - PAD.bottom }, g);
  const xl = el('text', { class: 'map-axis-label', x: (PAD.left + W - PAD.right) / 2, y: H - 6, 'text-anchor': 'middle' }, g);
  xl.textContent = 'Myelin stripped (% of each damaged segment)';
  const yl = el('text', { class: 'map-axis-label', transform: `translate(11 ${(PAD.top + H - PAD.bottom) / 2}) rotate(-90)`, 'text-anchor': 'middle' }, g);
  yl.textContent = 'Temperature (°C)';
}

/**
 * Index of the point at which to label the curve for potassium block k. Each curve gets a
 * different share of its own length (lowest block nearest the top), because all the curves
 * enter the plot close together and labels at the ends would land on top of each other.
 */
export function labelIndex(nPoints, k, blocks) {
  const j = Math.max(0, [...blocks].sort((a, b) => a - b).indexOf(k));
  return Math.min(nPoints - 1, Math.max(0, Math.round((j + 1) / (blocks.length + 1) * (nPoints - 1))));
}

/** Short label centered on its own curve; the halo in the stylesheet breaks the line behind it. */
function curveLabel(parent, cls, pts, k, blocks) {
  if (!pts.length) return;
  const [x, y] = pts[labelIndex(pts.length, k, blocks)];
  const t = el('text', { class: cls, x, y: y + 3.5, 'text-anchor': 'middle' }, parent);
  t.textContent = `${k}%`;
}

/** Thin dashed curves for the potassium-block settings that are not selected, labelled in words. */
function drawOtherBlocks(layer, map, state, s) {
  for (const k of map.k_block_pct) {
    if (k === state.kBlockPct) continue;
    const c = findCurve(map, state.mechanism, k);
    if (!c) continue;
    const g = el('g', { class: 'map-other' }, layer);
    let seg = [];
    const all = [];
    const flush = () => { if (seg.length > 1) el('polyline', { points: seg.join(' ') }, g); seg = []; };
    map.loss_pct.forEach((v, i) => {
      const t = c.failure_temp_c[i];
      if (c.status[i] === 'ok' && t != null) { seg.push(`${s.px(v)},${s.py(t)}`); all.push([s.px(v), s.py(t)]); } else flush();
    });
    flush();
    curveLabel(g, 'map-other-label', all, k, map.k_block_pct);
  }
}

/**
 * Where the "You are here" label goes: above the point; below it near the top edge. The curves
 * fall to the right, so a point where the signal arrives has free space on its left and a point
 * where it fails has free space on its right; the label goes there when it fits. It is moved
 * clear of "Signal fails" (top right) and "Signal arrives" (bottom left).
 * Returns { x, y, anchor }, y is the text baseline.
 */
export function youLabelPos(cx, cy, arrives = false) {
  const LW = 84; // label width in viewBox units, a little generous
  const left = arrives ? cx - 10 - LW > PAD.left : cx + 10 + LW > W - PAD.right;
  const x = cx + (left ? -10 : 10);
  const [xa, xb] = left ? [x - LW, x] : [x, x + LW];
  let y = cy - 9;
  if (y < PAD.top + 12) y = xb > W - PAD.right - LW ? Math.max(cy + 18, PAD.top + 30) : cy + 18;
  else if (xa < PAD.left + 92 && y > H - PAD.bottom - 26) y = H - PAD.bottom - 26;
  return { x, y, anchor: left ? 'end' : 'start' };
}

function drawDynamic(layer, map, curve, state, o) {
  layer.replaceChildren();
  if (!curve) return;
  const s = scales(map);
  drawOtherBlocks(layer, map, state, s);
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
  let seg = [];
  const mine = [];
  const flush = () => {
    if (seg.length > 1) el('polyline', { class: 'map-curve', points: seg.join(' ') }, layer);
    else if (seg.length === 1) { const [x, y] = seg[0].split(','); el('circle', { class: 'map-curve-dot', cx: x, cy: y, r: 2 }, layer); }
    seg = [];
  };
  map.loss_pct.forEach((v, i) => {
    if (curve.status[i] === 'ok' && curve.failure_temp_c[i] != null) {
      seg.push(`${s.px(v)},${s.py(curve.failure_temp_c[i])}`); mine.push([s.px(v), s.py(curve.failure_temp_c[i])]);
    } else flush();
  });
  flush();
  if (mine.length > 1) curveLabel(layer, 'map-curve-label', mine, state.kBlockPct, map.k_block_pct);
  // edge arrows: no exact failure temperature inside the tested range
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
  const g = el('g', { class: `map-you ${!o ? 'is-unknown' : o.arrives ? 'is-arriving' : 'is-failing'}` }, layer);
  el('circle', { cx, cy, r: 6 }, g);
  // the marker shape also differs: a check-like dot for arrives, a cross for fails
  if (o && !o.arrives) {
    el('path', { class: 'map-you-mark', d: `M${cx - 3} ${cy - 3}L${cx + 3} ${cy + 3}M${cx + 3} ${cy - 3}L${cx - 3} ${cy + 3}` }, g);
  }
  const pos = youLabelPos(cx, cy, !!o && o.arrives);
  const lbl = el('text', { class: 'map-you-label', x: pos.x, y: pos.y, 'text-anchor': pos.anchor }, g);
  lbl.textContent = 'You are here';
}

// ---------- component ----------

export async function mount(element, store) {
  element.classList.add('failure-map');
  element.innerHTML = `
    <h2 class="map-title">When does the damaged nerve fail?</h2>
    <p class="map-sample" hidden>Sample data: these numbers are made up for testing, not model results.</p>
    <p class="map-hint" hidden>Every result here comes from a simplified computer model of one nerve fiber, not from a measurement. Myelin is stripped from three neighboring segments of the nerve; the number is the share stripped from each of them. Click or tap the map to move your nerve (drag sideways to change the damage). With the map focused, arrow keys change damage (left, right) and temperature (up, down). The gray band marks one degree of warming, from 37 to 38 °C. The bold line is your potassium-block setting; thin dashed lines show the others, and the percentage on each line is its potassium block. How far a potassium block moves the line is uncertain in this model: where 18 to 20% is stripped, the 50% line is uncertain by about 0.6 °C. With other plausible settings for the nodes, potassium block gave no benefit at all in this model, so do not read these lines as evidence that a drug would help. An arrowhead on the top edge means the signal still arrives at the hottest temperature tested; one on the bottom edge means it fails even at the coolest.</p>
    <div class="map-plot"></div>
    <p class="map-status">Loading the failure map…</p>
    <p class="map-live" aria-live="polite" aria-atomic="true"></p>
    <p class="map-return-note" hidden>Small rings above the line mark settings where the model lets the signal through again after it first failed.</p>`;
  const plot = element.querySelector('.map-plot');
  const statusEl = element.querySelector('.map-status');
  const liveEl = element.querySelector('.map-live');

  let map, index;
  try {
    [map, index] = await Promise.all([
      fetch(MAP_URL).then(r => { if (!r.ok) throw new Error(r.status); return r.json(); }),
      fetch(INDEX_URL).then(r => { if (!r.ok) throw new Error(r.status); return r.json(); }),
    ]);
  } catch (err) {
    statusEl.textContent = 'The failure map could not be loaded.';
    console.error('map.js: data load failed', err);
    return;
  }
  if (map.meta?.fixture || index.meta?.fixture) element.querySelector('.map-sample').hidden = false;

  // Only damage levels present in both files, in case one file is newer than the other.
  const shared = index.loss_pct.filter(v => map.loss_pct.includes(v));
  const lossList = [...(shared.length ? shared : map.loss_pct)].sort((a, b) => a - b);
  const tempList = [...index.temps_c].sort((a, b) => a - b);

  const svg = el('svg', {
    viewBox: `0 0 ${W} ${H}`, class: 'map-svg', role: 'application', tabindex: '0',
    'aria-roledescription': 'interactive map',
    'aria-label': 'Failure map. Myelin stripped across, temperature up; above the line the signal fails, below it the signal arrives. ' +
      'Left and right arrow keys change myelin stripped, up and down change temperature. The sliders do the same. The result is written below the map.',
  });
  plot.appendChild(svg);
  drawStatic(svg, map);
  element.querySelector('.map-hint').hidden = false;
  const layer = el('g', { class: 'map-dynamic', 'aria-hidden': 'true' }, svg);
  svg.querySelector('.map-axes').setAttribute('aria-hidden', 'true');

  const s = scales(map);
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
    if (e.button !== 0 || e.isPrimary === false) return;
    dragging = true;
    if (e.pointerType === 'touch') { start = { x: e.clientX, y: e.clientY }; touchDrag = false; }
    else { start = null; svg.setPointerCapture(e.pointerId); setFromPointer(e); }
  });
  svg.addEventListener('pointermove', e => {
    if (!dragging) return;
    if (e.pointerType !== 'touch') {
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
    const text = `${state.lossPct}% of the myelin stripped from each damaged segment, at ${fmt(state.tempC)} °C. ` + describe(o, state.tempC, map);
    statusEl.textContent = text;
    // Spoken only while the map itself has focus, so slider changes elsewhere are not announced twice.
    if (document.activeElement === svg && liveEl.textContent !== text) liveEl.textContent = text;
    statusEl.classList.toggle('is-failing', !!o && !o.arrives);
  };
  render(); // subscribe() fires on changes only, so draw once now
  return store.subscribe(render);
}
