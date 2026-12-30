// The opening plate: one row per node, time to the right, the fiber down the left edge.
// Pure module: no DOM, no fetch, no clock. Every function returns the same thing for the same arguments.
// Every trace vertex is a stored sample of the trace file; nothing is smoothed, resampled or invented.
//
// Trace file shape (data/traces/all_k{k}_l{loss}.json):
//   { time_ms[], nodes[], damaged_nodes[], runs[{ temp_c, arrives, last_node, v_mv[node][k] }] }
// opts for scales() and drawPlate(): { width, rowPitch, lossPct, showing: 'cool' | 'warm', until: 0..1 }
//   width     the SVG's own width in CSS px (the viewBox is 1:1); phone layout when width < 600
//   rowPitch  desktop row height, clamped to 20..30 (the phone layout always uses 16)
//   until     how far the time line has swept the window; 1 (or missing) is the finished sheet

/** A node counts as "doing something" when it is more than this many mV from rest. This module's own constant. */
export const ACTIVE_MV = 5;

const SPAN_MV = 140;      // this many mV is drawn 0.9 of a row pitch tall, so no row overprints its neighbour
const BAR_MV = 100;       // the voltage scale bar
const GRID_MS = 0.5;
const PHONE_BELOW = 600;
const EPS = 1e-9;
const NB = '\u00a0';

const DESKTOP = { top: 26, bottom: 30, pad: 6, fx: 74, half: 9, ax: 3, x0: 128, right: 20, r: 3, ring: 9, cross: 7.5 };
const PHONE = { top: 28, bottom: 22, pad: 4, fx: 30, half: 6, ax: 2.2, x0: 58, right: 8, r: 2.2, ring: 6.5, cross: 5 };

/** The story's sentence form (story.js), with the same no-break space. */
export function outcomeSentence(run) {
  return `Nerve at ${run.temp_c}${NB}°C: the signal ${run.arrives ? 'arrives' : 'fails'}.`;
}

function wellFormed(trace, run) {
  if (!run || typeof run.arrives !== 'boolean' || !Array.isArray(run.v_mv)) return false;
  if (run.v_mv.length !== trace.nodes.length) return false;
  return run.v_mv.every((row) => Array.isArray(row) && row.length === trace.time_ms.length
    && row.every((v) => typeof v === 'number' && Number.isFinite(v)));
}

/**
 * The two runs the plate compares, by exact temp_c match.
 * null if the file is not a trace file, either temperature is missing, or a run's v_mv is malformed.
 * A null result means "make no claim": the caller must not draw.
 */
export function pickRuns(trace, coolC, warmC) {
  if (!trace || !Array.isArray(trace.runs) || !Array.isArray(trace.nodes) || trace.nodes.length < 2) return null;
  if (!Array.isArray(trace.time_ms) || trace.time_ms.length < 2) return null;
  if (!trace.time_ms.every((t) => typeof t === 'number' && Number.isFinite(t))) return null;
  const cool = trace.runs.find((r) => r && r.temp_c === coolC);
  const warm = trace.runs.find((r) => r && r.temp_c === warmC);
  if (!wellFormed(trace, cool) || !wellFormed(trace, warm)) return null;
  return { cool, warm };
}

/** ms shown: the latest peak time in the cool run + 0.75, rounded up to 0.5, capped at the last stored time. */
export function timeWindow(trace, coolRun) {
  const t = trace.time_ms;
  let latest = 0;
  for (const row of coolRun.v_mv) {
    let at = 0;
    for (let k = 1; k < row.length; k++) if (row[k] > row[at]) at = k;
    if (t[at] > latest) latest = t[at];
  }
  return Math.min(t[t.length - 1], Math.ceil((latest + 0.75) / GRID_MS - EPS) * GRID_MS);
}

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

function geometry(trace, runs, opts) {
  const width = Number(opts && opts.width) || 0;
  const phone = width < PHONE_BELOW;
  const g = phone ? PHONE : DESKTOP;
  const asked = Number(opts && opts.rowPitch);
  const pitch = phone ? 16 : clamp(Number.isFinite(asked) && asked > 0 ? asked : 30, 20, 30);
  const n = trace.nodes.length;
  const x1 = Math.max(g.x0 + 1, width - g.right);
  const tMax = timeWindow(trace, runs.cool);
  const rest = runs.cool.v_mv[0][0];
  const amp = pitch * 0.9;
  // Row 1's spike is about 0.9 of a pitch tall: keep it (and the scale label beside it) inside the sheet.
  const top = Math.max(g.top, Math.ceil(pitch * 0.9) + 5);
  const rowY = (i) => top + i * pitch;
  return {
    g, pitch, n, x1, amp, width, phone, tMax, rest, rowY, top,
    height: top + (n - 1) * pitch + g.bottom + g.pad,
    x: (ms) => g.x0 + (x1 - g.x0) * ms / tMax,
    y: (i, mv) => rowY(i) - (mv - rest) / SPAN_MV * amp,
  };
}

/** { width, height, phone, tMax, rest, x(ms), y(nodeIndex, mv), rowY(nodeIndex) }: the plate's own coordinates. */
export function scales(trace, runs, opts) {
  const { width, height, phone, tMax, rest, x, y, rowY } = geometry(trace, runs, opts);
  return { width, height, phone, tMax, rest, x, y, rowY };
}

const f1 = (v) => v.toFixed(1);
const f2 = (v) => v.toFixed(2);
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const cls = (c) => (c ? ` class="${c}"` : '');
const line = (c, xa, ya, xb, yb) => `<line${cls(c)} x1="${f1(xa)}" y1="${f1(ya)}" x2="${f1(xb)}" y2="${f1(yb)}"/>`;
const rect = (c, x, y, w, h, rx) => `<rect${cls(c)} x="${f1(x)}" y="${f1(y)}" width="${f1(Math.max(0, w))}" height="${f1(Math.max(0, h))}"${rx ? ` rx="${rx}"` : ''}/>`;
const text = (c, x, y, s, anchor = 'middle') => `<text${cls(c)} x="${f1(x)}" y="${f1(y)}" text-anchor="${anchor}">${esc(s)}</text>`;

/**
 * { width, height, svg }: svg is the inner markup for #plate-svg (set viewBox to `0 0 ${width} ${height}`).
 * `runs` must be the non-null result of pickRuns(): this function is never called with null and throws if it is,
 * so a missing run can never be drawn as a result.
 */
export function drawPlate(trace, runs, opts = {}) {
  if (!runs || !runs.cool || !runs.warm) throw new TypeError('drawPlate needs both runs from pickRuns(); draw nothing when it returns null');
  const S = geometry(trace, runs, opts);
  const { g, pitch, n, x1, phone, tMax, top, x: X, y: Yv, rowY: Y } = S;
  const T = trace.time_ms, nodes = trace.nodes;
  const warm = opts.showing === 'warm';
  const run = warm ? runs.warm : runs.cool;
  const u = Number(opts.until);
  const until = Number.isFinite(u) ? clamp(u, 0, 1) : 1;
  const done = until >= 1;
  const loss = Number(opts.lossPct) || 0;
  const dmg = new Set(trace.damaged_nodes || []);
  const hurt = nodes.map((node, i) => (dmg.has(node) ? i : -1)).filter((i) => i >= 0);
  const o = [];
  const gridTop = top - pitch * 0.8, gridBottom = Y(n - 1) + 8, labelY = Y(n - 1) + g.bottom - 4;

  // The damaged stretch: a tint across the rows of the damaged nodes.
  if (hurt.length) o.push(rect('plate-band', g.x0, Y(hurt[0]) - pitch * 0.5, x1 - g.x0, (hurt[hurt.length - 1] - hurt[0] + 1) * pitch));

  // Time grid every 0.5 ms. Labels at every line (whole milliseconds on phone); the last label carries the unit.
  const ticks = Math.floor(tMax / GRID_MS + EPS);
  const labelled = [];
  for (let j = 0; j <= ticks; j++) {
    const ms = j * GRID_MS;
    o.push(line('plate-tgrid', X(ms), gridTop, X(ms), gridBottom));
    if (!phone || j % 2 === 0) labelled.push(ms);
  }
  labelled.forEach((ms, j) => {
    const last = j === labelled.length - 1;
    const atEdge = X(ms) > x1 - 16;
    o.push(text('', X(ms), labelY, last ? `${ms} ms` : String(ms), ms === 0 ? 'start' : atEdge ? 'end' : 'middle'));
  });
  o.push(text('', g.x0 - 10, labelY, 'time →', 'end'));

  // Leaders: each node to its voltage row.
  for (let i = 0; i < n; i++) o.push(line('plate-lead', g.fx + g.half + 2, Y(i), g.x0, Y(i)));

  // The fiber. Damaged segments (both end nodes damaged) lose sleeve from each end by the nerve figure's rule,
  // and keep a dash-dot outline of the sleeve that was there.
  const a0 = Y(0) - pitch * 0.55, a1 = Y(n - 1) + pitch * 0.55;
  o.push(rect('plate-axon', g.fx - g.ax, a0, g.ax * 2, a1 - a0));
  const gap = Math.max(2.2, pitch * 0.1), full = pitch - 2 * gap;
  for (let i = 0; i < n - 1; i++) {
    const isHurt = dmg.has(nodes[i]) && dmg.has(nodes[i + 1]);
    const strip = isHurt ? Math.min(full * 0.45, 2 + full * loss / 200) : 0;
    if (isHurt) {
      o.push(rect('plate-bare', g.fx - g.ax, Y(i), g.ax * 2, pitch));
      o.push(rect('plate-phantom', g.fx - g.half, Y(i) + gap, g.half * 2, full, 3));
    }
    o.push(rect('plate-sleeve-bg', g.fx - g.half, Y(i) + gap + strip, g.half * 2, full - 2 * strip, 3));
    o.push(rect('plate-sleeve', g.fx - g.half, Y(i) + gap + strip, g.half * 2, full - 2 * strip, 3));
  }
  for (let i = 0; i < n; i++) {
    const isHurt = dmg.has(nodes[i]);
    o.push(`<circle class="plate-node${isHurt ? ' is-hurt' : ''}" cx="${f1(g.fx)}" cy="${f1(Y(i))}" r="${g.r}"/>`);
    const key = i === 0 || i === n - 1 || i === hurt[0] || i === hurt[hurt.length - 1];
    if (!phone || key) {
      const lead = phone ? '' : i === 0 ? 'Start · ' : i === n - 1 ? 'End · ' : '';
      o.push(text(isHurt ? 't-red' : key ? 't-strong' : '', g.fx - g.half - 8, Y(i) + 4, lead + nodes[i], 'end'));
    }
  }
  if (hurt.length) {
    o.push(text('t-red', x1 - 6, Y(hurt[0]) - (phone ? 4 : 8),
      phone ? 'Damaged stretch' : `Damaged stretch: ${loss}% of the myelin stripped`, 'end'));
  }

  // Traces. One polyline per node per run, straight segments between stored samples.
  // Each row is drawn thin; stretches more than ACTIVE_MV from rest (plus one sample either side) are overdrawn.
  const tNow = until * tMax;
  const samples = (row, upTo) => {
    const p = [];
    for (let k = 0; k < T.length && T[k] <= tMax + EPS && T[k] <= upTo + EPS; k++) p.push(k);
    return p.map((k) => ({ k, on: Math.abs(row[k] - S.rest) > ACTIVE_MV }));
  };
  const poly = (c, i, row, ks) => (ks.length > 1
    ? `<polyline class="${c}" data-node="${esc(nodes[i])}" points="${ks.map((k) => `${f2(X(T[k]))},${f2(Yv(i, row[k]))}`).join(' ')}"/>`
    : '');
  const activeParts = (c, i, row, p) => {
    const parts = [];
    let cur = null;
    p.forEach((pt, j) => {
      const on = pt.on || (p[j - 1] && p[j - 1].on) || (p[j + 1] && p[j + 1].on);
      if (on) (cur || (cur = [])).push(pt.k);
      else if (cur) { parts.push(cur); cur = null; }
    });
    if (cur) parts.push(cur);
    return parts.map((ks) => poly(`${c} is-active`, i, row, ks)).join('');
  };
  // The cool run stays on the sheet, complete, as a dashed ghost while the warm run is showing.
  if (warm) {
    for (let i = 0; i < n; i++) o.push(poly('plate-trace is-ghost', i, runs.cool.v_mv[i], samples(runs.cool.v_mv[i], tMax).map((pt) => pt.k)));
  }
  const lastAt = nodes.indexOf(run.last_node);   // -1 when the signal never started
  for (let i = 0; i < n; i++) {
    const c = `plate-trace${!run.arrives && i > lastAt ? ' is-fail' : ''}`;
    const p = samples(run.v_mv[i], tNow);
    o.push(poly(c, i, run.v_mv[i], p.map((pt) => pt.k)), activeParts(c, i, run.v_mv[i], p));
  }
  if (!done) o.push(line('plate-dim-ink plate-now', X(tNow), gridTop, X(tNow), gridBottom));

  // Outcome mark, only on the finished sheet: a shape and words (the nerve figure's own words), never colour alone.
  if (done) {
    if (run.arrives) {
      o.push(`<circle class="plate-ring" cx="${f1(g.fx)}" cy="${f1(Y(n - 1))}" r="${g.ring}"/>`);
      if (!phone) o.push(text('t-strong halo', x1 - 6, Y(n - 1) - 7, 'Arrived', 'end'));
    } else {
      const cy = lastAt < 0 ? Y(0) - pitch / 2 : lastAt >= n - 1 ? Y(n - 1) + pitch / 2 : Y(lastAt) + pitch / 2;
      const s = g.cross;
      const d = `M${f1(g.fx - s)} ${f1(cy - s)}L${f1(g.fx + s)} ${f1(cy + s)}M${f1(g.fx + s)} ${f1(cy - s)}L${f1(g.fx - s)} ${f1(cy + s)}`;
      o.push(`<path class="plate-cross-halo" d="${d}"/><path class="plate-cross" d="${d}"/>`);
      if (!phone) {
        if (lastAt < 0) o.push(text('t-red halo', g.x0 + 6, Y(0) - 8, 'Did not start', 'start'));
        else o.push(text('t-red halo', x1 - 6, Y(Math.min(lastAt + 1, n - 1)) - 8, 'Stopped here', 'end'));
      }
    }
  }

  // Voltage scale: 100 mV, at the top right against row 1.
  const bar = BAR_MV / SPAN_MV * S.amp, xb = x1 - (phone ? 4 : 8), yb = Y(0);
  o.push(line('plate-dim-ink', xb, yb, xb, yb - bar), line('plate-dim-ink', xb - 3, yb, xb + 3, yb), line('plate-dim-ink', xb - 3, yb - bar, xb + 3, yb - bar));
  o.push(text('halo', xb - 7, yb - (phone ? 10 : 6), 'voltage ↑ 100 mV', 'end'));   // clear of row 1's line and of its dashed ghost

  return { width: S.width, height: S.height, svg: o.join('') };
}

/** Plain text for #plate-summary: both outcomes and where the signal stopped, so nothing depends on the drawing. */
export function summary(trace, runs, lossPct) {
  const nodes = trace.nodes, end = nodes[nodes.length - 1];
  const hurt = nodes.filter((node) => (trace.damaged_nodes || []).includes(node));
  const one = (run) => {
    const at = `At ${run.temp_c}${NB}°C`;
    if (run.arrives) return `${at} the signal passes every node and arrives at node ${end}, the end of the fiber.`;
    if (!nodes.includes(run.last_node)) return `${at} the signal does not start, so it does not arrive.`;
    return `${at} the signal stops after node ${run.last_node} and does not arrive.`;
  };
  const where = hurt.length ? `, from node ${hurt[0]} to node ${hurt[hurt.length - 1]}` : '';
  return `Model output, not a measurement. One model nerve fiber with ${nodes.length} nodes; ${lossPct}% of the myelin is stripped in the damaged stretch${where}. ${one(runs.cool)} ${one(runs.warm)}`;
}
