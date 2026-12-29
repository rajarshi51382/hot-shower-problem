// T9 — Sensitivity panel: how much does the answer depend on uncertain parameters?
// Site contract: export mount(element, store). Reads web/data/sensitivity.json:
// { meta, cases:[{id,label,change,loss_pct:[...],failure_temp_c:[...],status:[...],loss_at_37_5c}] }
// Shows the chart, the main case plus the 5 cases that move the result most, and all cases behind a <details>.

const SVG_NS = 'http://www.w3.org/2000/svg';
const SENS_URL = new URL('../data/sensitivity.json', import.meta.url);
// Redrawn at its container's width (300 to 600 px), so its text keeps its real size.
let W = 360, H = 220;
function fitTo(width) {
  W = Math.min(600, Math.max(300, Math.round(width) || 360));
  H = Math.round(Math.min(300, Math.max(200, W * 0.61)));
}
const PAD = { left: 44, right: 12, top: 12, bottom: 36 };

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

export function summary(cases, meta) {
  const base = baselineOf(cases);
  const sp = spread(cases);
  if (!sp || base?.loss_at_37_5c == null) return 'Not enough results to compare these cases yet.';
  const ref = base.id === 'baseline'
    ? (/^main settings$/i.test(base.label || '') ? 'With our main settings' : `With our main settings ("${base.label}")`)
    : `No case is marked as the main one, so we compare against the first case, "${base.label}". With it`;
  const head = `${ref}, a nerve fails at 37.5 °C once about ${pct(base.loss_at_37_5c)}% of the myelin is stripped from each damaged segment. `;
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

export const PATTERN_SENTENCE = 'The exact number moves with settings we are unsure of, but the pattern holds in every case: ' +
  'more damage means less warming is needed to stop the signal.';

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

function drawChart(svg, cases, base, tMin, tMax) {
  const [x0, x1] = extent(cases, 'loss_pct');
  let [y0, y1] = [tMin ?? extent(cases, 'failure_temp_c')[0], tMax ?? extent(cases, 'failure_temp_c')[1]];
  if (y1 - y0 < 1) { y0 -= 0.5; y1 += 0.5; }
  const px = v => PAD.left + (v - x0) / (x1 - x0 || 1) * (W - PAD.left - PAD.right);
  const py = t => H - PAD.bottom - (t - y0) / (y1 - y0 || 1) * (H - PAD.top - PAD.bottom);

  el('rect', { class: 'sens-frame', x: PAD.left, y: PAD.top, width: W - PAD.left - PAD.right, height: H - PAD.top - PAD.bottom }, svg);
  for (const t of niceTicks(y0, y1, 4)) {
    el('line', { class: 'sens-grid', x1: PAD.left, x2: W - PAD.right, y1: py(t), y2: py(t) }, svg);
    const lab = el('text', { class: 'sens-tick', x: PAD.left - 5, y: py(t) + 3, 'text-anchor': 'end' }, svg);
    lab.textContent = `${t}`;
  }
  for (const v of niceTicks(x0, x1, 4)) {
    const lab = el('text', { class: 'sens-tick', x: px(v), y: H - PAD.bottom + 13, 'text-anchor': 'middle' }, svg);
    lab.textContent = `${v}%`;
  }
  if (37.5 >= y0 && 37.5 <= y1) {
    el('line', { class: 'sens-ref', x1: PAD.left, x2: W - PAD.right, y1: py(37.5), y2: py(37.5) }, svg);
    const r = el('text', { class: 'sens-tick', x: W - PAD.right - 3, y: py(37.5) - 3, 'text-anchor': 'end' }, svg);
    r.textContent = '37.5 °C';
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
      if (t != null && Number.isFinite(t)) seg.push(`${px(v)},${py(Math.min(y1, Math.max(y0, t)))}`); else flush();
    });
    flush();
    lines.set(c.id, g);
  }
  // keep the baseline on top
  const bg = lines.get(base.id);
  if (bg) svg.appendChild(bg);
  return { lines, px, x0, x1 };
}

export async function mount(element, store) {
  element.classList.add('panel', 'sensitivity-panel');
  let data;
  try {
    const r = await fetch(SENS_URL);
    if (!r.ok) throw new Error(r.status);
    data = await r.json();
  } catch (err) {
    element.textContent = 'The sensitivity results could not be loaded.';
    console.error('sensitivity.js: data load failed', err);
    return () => {};
  }
  const cases = data.cases || [];
  const base = baselineOf(cases);

  const head = '<thead><tr><th scope="col">Case</th><th scope="col">What changed</th><th scope="col">Myelin stripped per damaged segment that fails at 37.5 °C</th><th scope="col" class="sens-live-head">Fails at, for your nerve</th></tr></thead>';
  element.innerHTML = `
    <h2 class="panel-title">How sure are we?</h2>
    <p class="panel-sample" hidden>Sample data: these numbers are made up for testing, not model results.</p>
    <p class="panel-intro"></p>
    <p class="sens-pattern" hidden></p>
    <div class="sens-plot"></div>
    <table class="sens-table sens-table-top">
      <caption>The settings that move the result most. Use the arrow keys or hover to highlight a row's line.</caption>
      ${head}
      <tbody></tbody>
    </table>
    <details class="sens-all">
      <summary>Show all ${cases.length} settings we tested</summary>
      <table class="sens-table sens-table-all">
        <caption>Each row changes one uncertain setting. Use the arrow keys or hover to highlight a row's line.</caption>
        ${head}
        <tbody></tbody>
      </table>
    </details>`;
  if (data.meta?.fixture) element.querySelector('.panel-sample').hidden = false;
  element.querySelector('.panel-intro').textContent = summary(cases, data.meta);
  if (data.meta?.summary?.more_damage_always_lowers_failure_temp_on_grid === true) {
    const p = element.querySelector('.sens-pattern');
    p.textContent = PATTERN_SENTENCE;
    p.hidden = false;
  }
  if (!cases.length) { element.querySelector('.sens-table-top').hidden = true; element.querySelector('.sens-all').hidden = true; return () => {}; }

  const plot = element.querySelector('.sens-plot');
  fitTo(plot.clientWidth);
  const svg = el('svg', {
    viewBox: `0 0 ${W} ${H}`, class: 'sens-svg', role: 'img',
    'aria-label': 'Failure temperature against myelin stripped from each damaged segment, for each uncertain setting. The tables below give the same results.',
  });
  plot.appendChild(svg);
  let chart, marker;
  const build = () => {
    svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
    svg.replaceChildren();
    chart = drawChart(svg, cases, base, data.meta?.t_min_c, data.meta?.t_max_c);
    marker = el('line', { class: 'sens-you', y1: PAD.top, y2: H - PAD.bottom }, svg);
  };
  build();

  const tbodies = [...element.querySelectorAll('.sens-table tbody')];
  const liveCells = [];
  let current = null;
  const highlight = id => {
    current = id;
    for (const [cid, g] of chart.lines) g.classList.toggle('is-highlight', cid === id);
    for (const tb of tbodies) for (const tr of tb.rows) tr.classList.toggle('is-highlight', tr.dataset.id === id);
    svg.classList.toggle('has-highlight', id != null);
  };
  const fillTable = (tbody, rows) => {
    rows.forEach((c, i) => {
      const tr = tbody.insertRow();
      tr.dataset.id = c.id;
      tr.tabIndex = i === 0 ? 0 : -1; // roving tabindex: one Tab stop per table, arrow keys move within it
      if (c === base) tr.classList.add('is-baseline');
      const th = document.createElement('th');
      th.scope = 'row';
      th.textContent = c === base && !/\bmain\b/i.test(c.label || '') ? `${c.label} (main)` : c.label;
      tr.appendChild(th);
      tr.insertCell().textContent = c.change || '';
      const why = data.meta?.summary?.loss_at_37_5c_null?.[c.id];
      tr.insertCell().textContent = c.loss_at_37_5c != null ? `${fmt(c.loss_at_37_5c, 1)}%`
        : why === 'never_falls_to_37_5c' ? `More than ${Math.max(...c.loss_pct)}%`
        : why === 'already_below_37_5c' ? `Less than ${Math.min(...c.loss_pct)}%` : 'Unavailable';
      const live = tr.insertCell();
      live.className = 'sens-live';
      liveCells.push([c, live]);
      tr.addEventListener('mouseenter', () => highlight(c.id));
      tr.addEventListener('focus', () => highlight(c.id));
      tr.addEventListener('mouseleave', () => highlight(null));
      tr.addEventListener('blur', () => highlight(null));
    });
    tbody.addEventListener('keydown', (e) => {
      const list = [...tbody.rows], at = list.indexOf(e.target);
      if (at < 0) return;
      const to = e.key === 'ArrowDown' ? Math.min(list.length - 1, at + 1) : e.key === 'ArrowUp' ? Math.max(0, at - 1)
        : e.key === 'Home' ? 0 : e.key === 'End' ? list.length - 1 : null;
      if (to == null) return;
      e.preventDefault();
      list[at].tabIndex = -1;
      list[to].tabIndex = 0;
      list[to].focus();
    });
  };
  fillTable(tbodies[0], topMovers(cases, data.meta, 5));
  fillTable(tbodies[1], cases);

  // Mark the user's current myelin loss so the panel stays tied to the main map.
  const render = () => {
    const { lossPct } = store.get();
    const inRange = lossPct >= chart.x0 && lossPct <= chart.x1;
    marker.style.display = inRange ? '' : 'none';
    if (inRange) { marker.setAttribute('x1', chart.px(lossPct)); marker.setAttribute('x2', chart.px(lossPct)); }
    for (const td of element.querySelectorAll('.sens-live-head')) td.textContent = `Fails at, with ${fmt(lossPct, 0)}% stripped`;
    for (const [c, td] of liveCells) {
      const v = estimateAtLoss(c, lossPct);
      td.textContent = !v ? 'Not tested here'
        : v.estimated ? `about ${fmt(v.tempC)} °C` : v.lossPct === lossPct ? `${fmt(v.tempC)} °C` : `${fmt(v.tempC)} °C (at ${fmt(v.lossPct, 0)}%)`;
    }
  };
  render();
  const resize = new ResizeObserver(() => {
    const before = W;
    fitTo(plot.clientWidth);
    if (W !== before) { build(); highlight(current); render(); }
  });
  resize.observe(plot);
  const unsubscribe = store.subscribe(render);
  return () => { unsubscribe(); resize.disconnect(); };
}
