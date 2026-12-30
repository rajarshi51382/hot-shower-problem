// T9 — Sensitivity panel: how much does the answer depend on uncertain parameters?
// Site contract: export mount(element, store). Reads web/data/sensitivity.json:
// { meta, cases:[{id,label,change,loss_pct:[...],failure_temp_c:[...],loss_at_37_5c,status?:[...]}] }
// status per loss is ok | conducts_to_max | fails_at_min; failure_temp_c is null for the last two.

const SVG_NS = 'http://www.w3.org/2000/svg';
const SENS_URL = new URL('../data/sensitivity.json', import.meta.url);
const W = 360, H = 220;
const PAD = { left: 44, right: 12, top: 12, bottom: 36 };
const TARGET_C = 37.5;
const COLLAPSE_ABOVE = 12; // more cases than this: the table sits in a <details>

const fmt = (x, d = 1) => (x == null || Number.isNaN(x) ? '—' : (Math.round(x * 10 ** d) / 10 ** d).toFixed(d));
const isNum = x => x != null && Number.isFinite(x);

/** The reference case: id "baseline" if present, otherwise the first case. */
export function baselineOf(cases) {
  return cases.find(c => c.id === 'baseline') || cases[0];
}

/** Keep the first case for each id (a repeated "baseline" must not show as several rows). */
export function uniqueCases(cases) {
  const seen = new Set();
  return (cases || []).filter(c => c && !seen.has(c.id) && seen.add(c.id));
}

/** Spread of loss_at_37_5c across cases, ignoring nulls. */
export function spread(cases) {
  const v = cases.map(c => c.loss_at_37_5c).filter(isNum);
  if (!v.length) return null;
  return { min: Math.min(...v), max: Math.max(...v) };
}

/** Lowest and highest myelin loss tested in any case, or null. */
export function lossRange(cases) {
  const v = cases.flatMap(c => c.loss_pct || []).filter(isNum);
  return v.length ? { min: Math.min(...v), max: Math.max(...v) } : null;
}

/**
 * The case at the tested loss nearest lossPct (ties go lower).
 * null when lossPct is outside the tested losses, or when nothing is known at that point.
 * Otherwise { tempC, lossPct }, plus status and tempC null when the run found no failure temperature
 * (conducts_to_max: still conducting at the highest temperature; fails_at_min: blocked at the lowest).
 */
export function valueAtLoss(c, lossPct) {
  const xs = c.loss_pct || [];
  if (!xs.length || lossPct < Math.min(...xs) || lossPct > Math.max(...xs)) return null;
  let bi = 0;
  xs.forEach((x, i) => {
    const d = Math.abs(x - lossPct), bd = Math.abs(xs[bi] - lossPct);
    if (d < bd - 1e-9 || (Math.abs(d - bd) <= 1e-9 && x < xs[bi])) bi = i;
  });
  const t = c.failure_temp_c?.[bi];
  if (isNum(t)) return { tempC: t, lossPct: xs[bi] };
  const status = c.status?.[bi];
  return status === 'conducts_to_max' || status === 'fails_at_min' ? { tempC: null, lossPct: xs[bi], status } : null;
}

/** Which side of the tested losses a case's 37.5 °C crossing lies on: 'below' | 'above' | null (unknown). */
export function crossingSide(c) {
  const xs = c.loss_pct || [], ts = c.failure_temp_c || [], st = c.status || [];
  const n = xs.length;
  if (!n) return null;
  if (st[0] === 'fails_at_min' || (isNum(ts[0]) && ts[0] < TARGET_C)) return 'below';
  if (st[n - 1] === 'conducts_to_max' || (isNum(ts[n - 1]) && ts[n - 1] > TARGET_C)) return 'above';
  return null;
}

/** Table text for the "loss that fails at 37.5 °C" column. */
export function crossingText(c) {
  if (isNum(c.loss_at_37_5c)) return `${fmt(c.loss_at_37_5c, 1)}%`;
  const xs = (c.loss_pct || []).filter(isNum);
  const side = crossingSide(c);
  if (side === 'below') return `Less than ${fmt(Math.min(...xs), 0)}%`;
  if (side === 'above') return `More than ${fmt(Math.max(...xs), 0)}%`;
  return 'Outside the range tested';
}

const isMainLabel = label => /main settings/i.test(label || '');

/** Plain sentences summarising how sensitive the answer is; always names the reference case. */
export function summary(cases) {
  const base = baselineOf(cases);
  const sp = spread(cases);
  const range = lossRange(cases);
  if (!base || !sp) return 'Not enough results to compare these cases yet.';
  const tested = range ? `the ${fmt(range.min, 0)} to ${fmt(range.max, 0)}% we tested` : 'the range we tested';
  const ref = base.id !== 'baseline'
    ? `No case is marked as the main one, so we compare against the first case, "${base.label}". In this model, with it,`
    : isMainLabel(base.label) ? 'In this model, with our main settings,'
      : `In this model, with our main settings ("${base.label}"),`;
  const first = isNum(base.loss_at_37_5c)
    ? `${ref} the simulated nerve stops conducting at 37.5 °C (half a degree above normal body temperature) ` +
      `once about ${fmt(base.loss_at_37_5c, 0)}% of the myelin is stripped from each damaged segment.`
    : `${ref} the amount of stripped myelin at which the simulated nerve stops conducting at 37.5 °C ` +
      `(half a degree above normal body temperature) falls outside ${tested}.`;
  const missing = cases.filter(c => !isNum(c.loss_at_37_5c)).length;
  const out = [first,
    `Changing one uncertain setting at a time moves that number between ${fmt(sp.min, 0)}% and ${fmt(sp.max, 0)}%.`];
  if (missing) {
    out.push(`In ${missing} of the ${cases.length} cases it falls outside ${tested}, so ${missing === 1 ? 'that case is' : 'those cases are'} not in that range.`);
  }
  out.push('These numbers are read off between the amounts of stripped myelin we tested, so they are approximate. These are test changes we chose, not measured error bars.');
  return out.join(' ');
}

/** Header of the live column. range is lossRange(cases); nearest is the tested loss used, if any. */
export function liveHead(lossPct, range, nearest) {
  if (!range) return 'Fails at';
  if (lossPct < range.min || lossPct > range.max) {
    return `Fails at (tested from ${fmt(range.min, 0)}% to ${fmt(range.max, 0)}% stripped only)`;
  }
  if (nearest != null && nearest !== lossPct) {
    return `Fails at, with ${fmt(nearest, 0)}% stripped (nearest tested to your ${fmt(lossPct, 0)}%)`;
  }
  return `Fails at, with ${fmt(lossPct, 0)}% stripped`;
}

/** Text of one live cell. v is valueAtLoss(); limits are the temperatures searched, when known. */
export function liveCell(v, inRange, limits = {}) {
  if (!inRange) return '—';
  if (!v) return 'Not tested here';
  if (v.status === 'conducts_to_max') {
    return isNum(limits.max) ? `Does not fail up to ${fmt(limits.max, 0)} °C` : 'Does not fail at any temperature tested';
  }
  if (v.status === 'fails_at_min') {
    return isNum(limits.min) ? `Already fails at ${fmt(limits.min, 0)} °C` : 'Already fails at the lowest temperature tested';
  }
  return `${fmt(v.tempC)} °C`;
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
  const v = cases.flatMap(c => c[key] || []).filter(isNum);
  return v.length ? [Math.min(...v), Math.max(...v)] : [null, null];
}

/**
 * Chart scales. The temperature axis always covers every plotted value: the limits in meta only widen it,
 * so no result is ever drawn on the frame edge as if it were a different temperature.
 */
export function chartScale(cases, tMin, tMax) {
  const [lx0, lx1] = extent(cases, 'loss_pct');
  const [d0, d1] = extent(cases, 'failure_temp_c');
  const x0 = lx0 ?? 0, x1 = lx1 ?? 1;
  let y0 = Math.min(...[tMin, d0].filter(isNum)), y1 = Math.max(...[tMax, d1].filter(isNum));
  if (!Number.isFinite(y0) || !Number.isFinite(y1)) { y0 = 33; y1 = 45; }
  if (y1 - y0 < 1) { y0 -= 0.5; y1 += 0.5; }
  const px = v => PAD.left + (v - x0) / (x1 - x0 || 1) * (W - PAD.left - PAD.right);
  const py = t => H - PAD.bottom - (t - y0) / (y1 - y0 || 1) * (H - PAD.top - PAD.bottom);
  return { x0, x1, y0, y1, px, py };
}

/** Runs of consecutive plottable points for one case, as [[lossPct, tempC], ...] per run. */
export function segmentsOf(c) {
  const runs = [];
  let seg = [];
  (c.loss_pct || []).forEach((v, i) => {
    const t = c.failure_temp_c?.[i];
    if (isNum(v) && isNum(t)) seg.push([v, t]);
    else if (seg.length) { runs.push(seg); seg = []; }
  });
  if (seg.length) runs.push(seg);
  return runs;
}

function drawChart(svg, cases, base, tMin, tMax) {
  const { x0, x1, y0, y1, px, py } = chartScale(cases, tMin, tMax);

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
  if (TARGET_C >= y0 && TARGET_C <= y1) {
    el('line', { class: 'sens-ref', x1: PAD.left, x2: W - PAD.right, y1: py(TARGET_C), y2: py(TARGET_C) }, svg);
    const r = el('text', { class: 'sens-tick', x: W - PAD.right - 3, y: py(TARGET_C) - 3, 'text-anchor': 'end' }, svg);
    r.textContent = '37.5 °C';
  }
  const xl = el('text', { class: 'sens-axis', x: (PAD.left + W - PAD.right) / 2, y: H - 6, 'text-anchor': 'middle' }, svg);
  xl.textContent = 'Myelin stripped (% of each damaged segment)';
  const yl = el('text', { class: 'sens-axis', transform: `translate(11 ${(PAD.top + H - PAD.bottom) / 2}) rotate(-90)`, 'text-anchor': 'middle' }, svg);
  yl.textContent = 'Fails at (°C)';

  const lines = new Map();
  for (const c of cases) {
    const g = el('g', { class: `sens-case${c === base ? ' is-baseline' : ''}`, 'data-id': c.id }, svg);
    for (const seg of segmentsOf(c)) {
      if (seg.length > 1) el('polyline', { points: seg.map(([v, t]) => `${px(v)},${py(t)}`).join(' ') }, g);
      else el('circle', { cx: px(seg[0][0]), cy: py(seg[0][1]), r: 2.5 }, g); // a lone point still shows
    }
    lines.set(c.id, g);
  }
  // keep the baseline on top
  const bg = base && lines.get(base.id);
  if (bg) svg.appendChild(bg);
  return { lines, px, x0, x1 };
}

export async function mount(element, store) {
  element.classList.add('panel', 'sensitivity-panel');
  element.textContent = 'Loading the sensitivity results…';
  let data;
  try {
    const r = await fetch(SENS_URL);
    if (!r.ok) throw new Error(r.status);
    data = await r.json();
  } catch (err) {
    element.textContent = 'The sensitivity results could not be loaded.';
    console.error('sensitivity.js: data load failed', err);
    return;
  }
  const cases = uniqueCases(data.cases);
  const base = baselineOf(cases);
  const range = lossRange(cases);
  // Temperatures searched: meta limits count only if no result lies beyond them.
  const [dMin, dMax] = extent(cases, 'failure_temp_c');
  const mMin = data.meta?.t_min_c, mMax = data.meta?.t_max_c;
  const limits = {
    min: isNum(mMin) && (dMin == null || mMin <= dMin) ? mMin : null,
    max: isNum(mMax) && (dMax == null || mMax >= dMax) ? mMax : null,
  };

  const tableHtml = `
    <table class="sens-table">
      <caption>Each row changes one uncertain setting. Tap or hover a row to highlight its line. With the keyboard, Tab to the table, use the up and down arrow keys to move between rows, and press Enter to keep a line highlighted.</caption>
      <thead><tr><th scope="col">Case</th><th scope="col" class="sens-change-col">What changed</th><th scope="col">Myelin stripped per damaged segment that fails at 37.5 °C</th><th scope="col" class="sens-live-head">Fails at, with this much stripped</th></tr></thead>
      <tbody></tbody>
    </table>`;
  element.innerHTML = `
    <h2 class="panel-title">How sure are we?</h2>
    <p class="panel-sample" hidden>Sample data: these numbers are made up for testing, not model results.</p>
    <p class="panel-intro"></p>
    <p class="panel-note sens-scope">Unless a row says otherwise, these comparisons use heat acting on everything and no potassium block, whatever is selected above.</p>
    <div class="sens-plot"></div>
    <p class="sens-key" hidden>Thick red line: main settings. Grey lines: one setting changed. Dashed line: 37.5 °C. Dotted upright line: your myelin loss.</p>
    ${cases.length > COLLAPSE_ABOVE
      ? `<details class="sens-details"><summary>Show all ${cases.length} cases</summary>${tableHtml}</details>` : tableHtml}`;
  if (data.meta?.fixture) element.querySelector('.panel-sample').hidden = false;
  element.querySelector('.panel-intro').textContent = summary(cases);
  if (!cases.length) return;
  const details = element.querySelector('.sens-details');
  // Open on wide screens; on a phone the long table starts folded under the chart.
  if (details) details.open = typeof matchMedia !== 'function' || matchMedia('(min-width: 560px)').matches;

  const svg = el('svg', {
    viewBox: `0 0 ${W} ${H}`, class: 'sens-svg', role: 'img',
    'aria-label': 'Failure temperature against myelin stripped from each damaged segment, for each uncertain setting. The table below gives the same results.',
  });
  element.querySelector('.sens-plot').appendChild(svg);
  const chart = drawChart(svg, cases, base, mMin, mMax);
  const marker = el('line', { class: 'sens-you', y1: PAD.top, y2: H - PAD.bottom }, svg);
  element.querySelector('.sens-key').hidden = false;

  const tbody = element.querySelector('tbody');
  const liveCells = [];
  let pinned = null;
  const highlight = id => {
    for (const [cid, g] of chart.lines) g.classList.toggle('is-highlight', cid === id);
    for (const tr of tbody.rows) tr.classList.toggle('is-highlight', tr.dataset.id === id);
    svg.classList.toggle('has-highlight', id != null);
  };
  for (const c of cases) {
    const tr = tbody.insertRow();
    tr.dataset.id = c.id;
    if (c === base) tr.classList.add('is-baseline');
    const th = document.createElement('th');
    th.scope = 'row';
    th.textContent = c === base && !isMainLabel(c.label) ? `${c.label} (main)` : (c.label ?? c.id ?? '');
    if (c.change) {
      // On narrow screens the "What changed" column is hidden and this line under the name replaces it.
      const sub = document.createElement('span');
      sub.className = 'sens-change-inline';
      sub.textContent = c.change;
      th.appendChild(sub);
    }
    tr.appendChild(th);
    const change = tr.insertCell();
    change.className = 'sens-change-col';
    change.textContent = c.change || '';
    tr.insertCell().textContent = crossingText(c);
    const live = tr.insertCell();
    live.className = 'sens-live';
    liveCells.push([c, live]);
    tr.addEventListener('mouseenter', () => highlight(c.id));
    tr.addEventListener('mouseleave', () => highlight(pinned));
    const pin = () => { pinned = pinned === c.id ? null : c.id; highlight(pinned); };
    tr.addEventListener('click', pin);
    // Keyboard: the table is one Tab stop (the row name); arrow keys move between rows.
    th.tabIndex = tbody.rows.length === 1 ? 0 : -1;
    th.addEventListener('focus', () => highlight(c.id));
    th.addEventListener('blur', () => highlight(pinned));
    th.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); pin(); highlight(c.id); return; }
      const to = e.key === 'ArrowDown' ? tr.nextElementSibling : e.key === 'ArrowUp' ? tr.previousElementSibling : null;
      if (!to) return;
      e.preventDefault();
      th.tabIndex = -1;
      to.cells[0].tabIndex = 0;
      to.cells[0].focus();
    });
  }

  // Mark the user's current myelin loss so the panel stays tied to the main map.
  const head = element.querySelector('.sens-live-head');
  const render = () => {
    const { lossPct } = store.get();
    const inRange = !!range && lossPct >= range.min && lossPct <= range.max;
    marker.style.display = inRange ? '' : 'none';
    if (inRange) { marker.setAttribute('x1', chart.px(lossPct)); marker.setAttribute('x2', chart.px(lossPct)); }
    const values = liveCells.map(([c]) => valueAtLoss(c, lossPct));
    const used = [...new Set(values.filter(Boolean).map(v => v.lossPct))];
    // One shared "nearest tested" loss goes in the header; only a row that differs from it says so itself.
    const nearest = used.length === 1 ? used[0] : null;
    head.textContent = liveHead(lossPct, range, nearest);
    liveCells.forEach(([, td], i) => {
      const v = values[i];
      const text = liveCell(v, inRange, limits);
      td.textContent = v && nearest == null && v.lossPct !== lossPct ? `${text} (at ${fmt(v.lossPct, 0)}%)` : text;
    });
  };
  render();
  return store.subscribe(render);
}
