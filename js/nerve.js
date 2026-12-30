// The nerve drawing. Every moving bar is a stored voltage from data/traces/*.json, interpolated only
// between neighbouring time samples. The outcome is read from `arrives` and `last_node`, never guessed.
import { textFor } from './mechanism.js'; // same heat-effect names as the switch

const SCALE_MV = [-90, 70];  // one fixed scale for every setting, so a weak response looks weak
const TICKS_MV = [40, 0, -40, -80];
const SLOWDOWN = 1000;       // 1 ms of nerve time plays in 1 s...
const MAX_PLAY_S = 4.9;      // ...unless the trace is long
const LOAD_DELAY_MS = 150;
const SETTLE_MS = 250;
const SAY_DELAY_MS = 600;
const ACTIVE_MV = 5;         // a node this far from rest is still active...
const TAIL_MS = 0.3;         // ...and playback ends this long after the last such moment
const LABEL_EVERY_MS = 500;  // how often the time slider's spoken value follows playback
const CACHE_FILES = 12;
// A second rise worth explaining: a node climbs this far above rest again, after falling back below the
// lower mark. A rule of thumb for what a visitor can see in the bars, not a definition of a spike.
const REPEAT_RISE_MV = 40;
const REPEAT_REARM_MV = 20;

export async function mount(element, store) {
  element.innerHTML = `
    <div class="nv">
      <h2>The nerve</h2>
      <div class="nv-result" tabindex="-1"><p class="nv-outcome">Loading…</p><p class="nv-change"></p></div>
      <p class="nv-live" aria-live="polite"></p>
      <button type="button" class="nv-btn nv-retry" hidden>Try again</button>
      <div class="nv-body" hidden>
        <p class="nv-settings"></p>
        <div class="nv-figure"><svg aria-hidden="true" focusable="false"></svg></div>
        <div class="nv-player">
          <button type="button" class="nv-btn nv-play">Send signal again</button>
          <label for="nv-time">Time</label>
          <input type="range" id="nv-time" min="0" step="1">
          <output for="nv-time" aria-live="off"></output>
        </div>
        <p class="nv-echo" hidden></p>
        <p class="nv-caption"></p>
        <details class="nv-details">
          <summary>Signal at each node</summary>
          <table><thead><tr><th scope="col">Node</th><th scope="col">In damaged stretch</th><th scope="col">Highest voltage</th></tr></thead><tbody></tbody></table>
        </details>
      </div>
      <p class="nv-bar" aria-hidden="true" hidden></p>
    </div>`;
  const $ = (s) => element.querySelector(s);
  const ui = {
    root: $('.nv'), result: $('.nv-result'), outcome: $('.nv-outcome'), change: $('.nv-change'), live: $('.nv-live'),
    retry: $('.nv-retry'), body: $('.nv-body'), settings: $('.nv-settings'), figure: $('.nv-figure'), svg: $('svg'),
    play: $('.nv-play'), time: $('#nv-time'), clock: $('output'), caption: $('.nv-caption'), echo: $('.nv-echo'), rows: $('tbody'),
    bar: $('.nv-bar'),
  };
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const cache = new Map();    // path -> trace file, least recently used first
  const inflight = new Map(); // path -> promise
  let index = null;
  let request = 0;            // bumped on every change; older responses are ignored
  let view = null;            // what is drawn now
  let previous = null;        // last run whose result was settled, for "1 °C warmer than before"
  let touched = false;        // stay silent on page load
  let timers = [];            // waiting to load or play
  let sayTimer = 0;           // waiting to announce; using the player must not cancel it
  let t = 0;
  let frame = 0;
  let revealed = false;
  let labelledAt = 0;

  const later = (fn, ms) => timers.push(setTimeout(fn, ms));
  const clearTimers = () => { timers.forEach(clearTimeout); timers = []; };

  function setOutcome(outcome, change = '') {
    ui.outcome.textContent = outcome;
    ui.bar.textContent = `Model nerve: ${outcome}`; // the primer above has a verdict of its own
    ui.change.textContent = change;
  }

  function getFile(path) {
    if (cache.has(path)) {
      const file = cache.get(path);
      cache.delete(path);
      cache.set(path, file);
      return Promise.resolve(file);
    }
    if (!inflight.has(path)) {
      inflight.set(path, fetchJson(path).then((file) => {
        checkTrace(file, path);
        cache.set(path, file);
        if (cache.size > CACHE_FILES) cache.delete(cache.keys().next().value);
        return file;
      }).finally(() => inflight.delete(path)));
    }
    return inflight.get(path);
  }

  async function refresh() {
    const mine = ++request;
    clearTimers();
    clearTimeout(sayTimer);
    stop();
    ui.retry.hidden = true;
    const state = store.get();
    try {
      if (!index) {
        showLoading();
        const loaded = await fetchJson('data/traces/index.json');
        if (mine !== request) return;
        index = loaded;
      }
      if (!index.mechanisms.includes(state.mechanism)) { showUnavailable(); return; } // trying again cannot help
      const loss = nearest(index.loss_pct, state.lossPct);
      const k = nearest(index.k_block_pct, state.kBlockPct);
      const path = `data/traces/${state.mechanism}_k${k}_l${loss}.json`;
      if (!cache.has(path)) {
        showLoading();
        await new Promise((done) => later(done, LOAD_DELAY_MS)); // a superseded wait simply never finishes
      }
      const file = await getFile(path);
      if (mine !== request) return;
      const temp = nearest(file.runs.map((r) => r.temp_c), state.tempC);
      show(file, file.runs.find((r) => r.temp_c === temp), { state, loss, k, temp });
    } catch (err) {
      if (mine !== request) return;
      console.error('nerve:', err);
      showError();
    }
  }

  function showLoading() {
    revealed = false;
    ui.root.classList.add('is-loading');
    ui.root.setAttribute('aria-busy', 'true');
    setOutcome('Loading…');
    ui.play.disabled = ui.time.disabled = true;
  }

  function showError() {
    doneLoading();
    view = previous = null;
    ui.body.hidden = true;
    setOutcome('This result could not be loaded.');
    ui.retry.hidden = false;
    if (touched) ui.live.textContent = 'This result could not be loaded.';
  }

  // No computed results for this heat effect: say so, without a retry button.
  function showUnavailable() {
    doneLoading();
    view = previous = null;
    ui.body.hidden = true;
    setOutcome('No results were computed for this heat effect.');
    if (touched) ui.live.textContent = 'No results were computed for this heat effect.';
  }

  function doneLoading() {
    ui.root.classList.remove('is-loading');
    ui.root.removeAttribute('aria-busy');
    ui.play.disabled = ui.time.disabled = false;
  }

  function show(file, run, at) {
    doneLoading();
    ui.body.hidden = false;
    const times = file.time_ms;
    const starts = run.v_mv.map((row) => row[0]).sort((a, b) => a - b);
    view = {
      file, run, at, times,
      damaged: new Set(at.loss === 0 ? [] : file.damaged_nodes), // nothing stripped, nothing damaged
      // Baseline for every bar: the median first sample. A trace may start mid-stimulus, which lifts node 1.
      // Assumes most nodes are at rest at the first sample.
      rest: starts[starts.length >> 1],
      peakSoFar: run.v_mv.map((row) => { let m = -Infinity; return row.map((v) => (m = Math.max(m, v))); }),
      outcome: outcomeText(run),
      change: changeText(previous, at, run, file.runs),
    };
    const { state, loss, k, temp } = at;
    const shown = [
      `nerve at ${degrees(temp)}`,
      loss === 0 ? 'no myelin stripped' : `${tidy(loss)}% of myelin stripped from each damaged segment`,
      k === 0 ? 'no potassium channels blocked' : `${tidy(k)}% of potassium channels blocked`,
    ];
    if (state.mechanism !== 'all') {
      const label = textFor(state.mechanism).label;
      shown.push(`heat effect: ${label[0].toLowerCase()}${label.slice(1)} only`);
    }
    const exact = loss === state.lossPct && k === state.kBlockPct && Math.abs(temp - state.tempC) < 1e-9;
    ui.settings.textContent = `${exact ? 'Shown' : 'Nearest computed result'}: ${shown.join(', ')}.`;

    // Play only while something happens: the stored window is as long as the file's longest run.
    let lastActive = 0;
    run.v_mv.forEach((row) => { for (let i = row.length - 1; i > lastActive; i--) if (Math.abs(row[i] - view.rest) > ACTIVE_MV) { lastActive = i; break; } });
    view.playEnd = Math.min(times.at(-1), times[lastActive] + TAIL_MS);
    const span = view.playEnd - times[0];
    view.msPerSecond = Math.max(1000 / SLOWDOWN, span / MAX_PLAY_S);
    const slowed = Number((1000 / view.msPerSecond).toPrecision(2)).toLocaleString('en');
    const outside = run.v_mv.some((row) => row.some((v) => v < SCALE_MV[0] || v > SCALE_MV[1]));
    ui.caption.textContent = [
      'Bars show the voltage at each node: dark is now, pale is the highest so far.',
      reduced.matches ? '' : `Slowed about ${slowed} times.`,
      'The fiber is not drawn to scale. Bare gaps are widened and not in proportion; use the percentage above.',
      outside ? 'Some voltages go past the ends of the scale.' : '',
      file.meta?.fixture ? 'Sample data, not model results.' : 'Computed in advance for one simplified fiber.',
    ].filter(Boolean).join(' ');
    // Echoes: read from this run's voltages only. The outcome above never uses them.
    const echo = echoText(repeatNodes(run.v_mv, view.rest).map((i) => file.nodes[i]));
    ui.echo.textContent = echo;
    ui.echo.hidden = !echo;

    ui.rows.replaceChildren(...file.nodes.map((n, i) => {
      const tr = document.createElement('tr');
      const cells = [n, view.damaged.has(n) ? 'Yes' : 'No', `${view.peakSoFar[i].at(-1).toFixed(1).replace('-', '−')} mV`];
      tr.append(...cells.map((c, j) => {
        const cell = document.createElement(j ? 'td' : 'th');
        if (!j) cell.scope = 'row';
        cell.textContent = c;
        return cell;
      }));
      return tr;
    }));

    ui.time.max = times.length - 1;
    ui.play.hidden = reduced.matches;
    revealed = false; // before drawing, so the new mark does not give the result away
    draw();
    if (reduced.matches) {
      settle();
    } else {
      seek(times[0]);
      setOutcome('Signal travelling…');
      later(play, SETTLE_MS);
    }
    const mine = view;
    sayTimer = setTimeout(() => {
      previous = { at, run };
      if (touched) ui.live.textContent = `Nerve at ${degrees(temp)}: ${mine.outcome} ${mine.change}`;
    }, SAY_DELAY_MS);
  }

  // Finish: hold the last moment, with each node's highest voltage left in view.
  function settle() {
    seek(view.times.at(-1));
    stop();
    reveal();
  }

  function reveal() {
    revealed = true;
    previous = { at: view.at, run: view.run }; // the reader has now seen this result
    setOutcome(view.outcome, view.change);
    ui.figure.classList.add('is-revealed');
  }

  function play() {
    if (!view) return;
    stop();
    if (t >= view.times.at(-1)) seek(view.times[0]);
    ui.figure.classList.toggle('is-revealed', revealed);
    ui.play.textContent = 'Pause';
    let last = null;
    const step = (now) => {
      // Capping the step also pauses the signal while the tab is hidden.
      const dt = last === null ? 0 : Math.min(now - last, 100) / 1000;
      last = now;
      const next = t + dt * view.msPerSecond;
      if (next >= view.playEnd) { settle(); return; }
      seek(next);
      frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
  }

  function stop() {
    cancelAnimationFrame(frame);
    frame = 0;
    const midway = view && t > view.times[0] && t < view.times.at(-1);
    ui.play.textContent = midway ? 'Continue' : 'Send signal again';
    if (view) labelTime();
  }

  function labelTime() {
    labelledAt = performance.now();
    ui.time.setAttribute('aria-valuetext', `${t.toFixed(2)} milliseconds`);
  }

  function seek(time) {
    t = time;
    const { times } = view;
    let i = 0;
    let hi = times.length - 1;
    while (hi - i > 1) { const mid = (i + hi) >> 1; if (times[mid] <= t) i = mid; else hi = mid; }
    const f = Math.min(1, Math.max(0, (t - times[i]) / (times[hi] - times[i])));
    view.run.v_mv.forEach((row, n) => {
      const now = row[i] + f * (row[hi] - row[i]);
      const peak = f === 1 ? view.peakSoFar[n][hi] : Math.max(view.peakSoFar[n][i], now);
      const bar = view.bars[n];
      setBar(bar.now, view.y(view.rest), view.y(now));
      setBar(bar.peak, view.y(view.rest), view.y(Math.max(view.rest, peak)));
    });
    ui.time.value = f < 0.5 ? i : hi;
    ui.clock.textContent = `${t.toFixed(2)} ms`;
    if (!frame || performance.now() - labelledAt > LABEL_EVERY_MS) labelTime();
  }

  function draw() {
    const { file, run, at, damaged } = view;
    const { nodes } = file;
    const w = Math.max(240, Math.round(ui.figure.clientWidth));
    const u = parseFloat(getComputedStyle(ui.svg).fontSize) / 12; // 1 at the default text size
    const small = w < 560 * u;
    const plotTop = 22 * u;
    const plotBottom = plotTop + (small ? 100 : 140) * Math.max(1, u); // taller with enlarged text, so tick labels stay apart
    const fiberY = plotBottom + 18;
    const h = fiberY + 62 * u;
    const left = 46 * u;
    const right = w - 16;
    const pitch = (right - left) / (nodes.length - 1);
    const x = (i) => left + i * pitch;
    view.y = (mv) => plotBottom - (plotBottom - plotTop) * (Math.min(SCALE_MV[1], Math.max(SCALE_MV[0], mv)) - SCALE_MV[0]) / (SCALE_MV[1] - SCALE_MV[0]);
    const parts = [];
    const hurt = nodes.map((n, i) => (damaged.has(n) ? i : -1)).filter((i) => i >= 0);

    if (hurt.length) {
      const x0 = x(hurt[0]) - pitch / 3;
      const x1 = x(hurt.at(-1)) + pitch / 3;
      parts.push(el('rect', { class: 'nv-band', x: x0, y: plotTop, width: x1 - x0, height: fiberY + 12 - plotTop }));
      // With enlarged text on a small screen the full label does not fit beside the 'mV' label.
      const [label, half] = w - left + 8 >= 96 * u ? ['Damaged stretch', 48 * u] : ['Damaged', 28 * u];
      const labelX = Math.min(w - half, Math.max(left - 8 + half, (x0 + x1) / 2));
      parts.push(el('text', { class: 'nv-text-red', x: labelX, y: 14 * u, 'text-anchor': 'middle' }, label));
    }
    for (const mv of TICKS_MV) {
      parts.push(el('line', { class: 'nv-grid', x1: left - 8, x2: right + 8, y1: view.y(mv), y2: view.y(mv) }));
      parts.push(el('text', { x: left - 12, y: view.y(mv) + 4 * u, 'text-anchor': 'end' }, String(mv).replace('-', '−')));
    }
    parts.push(el('text', { x: left - 12, y: 14 * u, 'text-anchor': 'end' }, 'mV'));

    // Fiber: the axon, then a myelin sleeve between each pair of nodes, shortened at both ends where damaged.
    parts.push(el('line', { class: 'nv-axon', x1: x(0), x2: right, y1: fiberY, y2: fiberY }));
    const nodeGap = Math.max(4, pitch * 0.09);
    for (let i = 0; i < nodes.length - 1; i++) {
      const isHurt = damaged.has(nodes[i]) && damaged.has(nodes[i + 1]);
      const full = pitch - 2 * nodeGap;
      const strip = isHurt && at.loss > 0 ? Math.min(full * 0.45, 2 + full * at.loss / 200) : 0;
      if (strip) parts.push(el('line', { class: 'nv-bare', x1: x(i), x2: x(i + 1), y1: fiberY, y2: fiberY }));
      parts.push(el('rect', {
        class: isHurt ? 'nv-sleeve is-hurt' : 'nv-sleeve',
        x: x(i) + nodeGap + strip, y: fiberY - 7, width: full - 2 * strip, height: 14, rx: Math.min(5, full / 4),
      }));
    }
    const barW = Math.min(14, pitch * 0.5);
    view.bars = nodes.map((n, i) => {
      const c = damaged.has(n) ? ' is-hurt' : '';
      const peak = el('rect', { class: `nv-peak${c}`, x: x(i) - barW / 2, width: barW });
      const now = el('rect', { class: `nv-now${c}`, x: x(i) - barW / 4, width: barW / 2 });
      const rest = view.y(view.rest);
      parts.push(peak, now, el('line', { class: 'nv-rest', x1: x(i) - barW / 2, x2: x(i) + barW / 2, y1: rest, y2: rest }));
      parts.push(el('circle', { class: `nv-node${c}`, cx: x(i), cy: fiberY, r: 3 }));
      const ends = i === 0 || i === nodes.length - 1 || i === hurt[0] || i === hurt.at(-1);
      if (!small || ends) parts.push(el('text', { x: x(i), y: fiberY + 26 * u, 'text-anchor': 'middle' }, n));
      return { peak, now };
    });
    parts.push(el('text', { x: x(0), y: fiberY + 41 * u, 'text-anchor': 'middle' }, 'Start'));
    parts.push(el('text', { x: right + 12, y: fiberY + 41 * u, 'text-anchor': 'end' }, 'End'));

    // Outcome mark: a ring for arrival, a cross for failure. Shape and words, not color alone.
    const mark = el('g', { class: 'nv-mark' });
    if (run.arrives) {
      mark.append(el('circle', { class: 'nv-ring', cx: right, cy: fiberY, r: 9 }));
      mark.append(el('text', { class: 'nv-strong', x: right + 12, y: fiberY + 57 * u, 'text-anchor': 'end' }, 'Arrived'));
    } else {
      const i = nodes.indexOf(run.last_node); // -1 when it never started
      const cx = i < 0 ? x(0) - 10 : x(i) + pitch / 2;
      const s = small ? 6 : 8;
      const d = `M${cx - s} ${fiberY - s}L${cx + s} ${fiberY + s}M${cx + s} ${fiberY - s}L${cx - s} ${fiberY + s}`;
      mark.append(el('path', { class: 'nv-cross-halo', d }), el('path', { class: 'nv-cross', d }));
      const words = i < 0 ? 'Did not start' : 'Stopped here';
      mark.append(el('text', { class: 'nv-strong nv-text-red', x: Math.min(w - 44 * u, Math.max(44 * u, cx)), y: fiberY + 57 * u, 'text-anchor': 'middle' }, words));
    }
    parts.push(mark);
    ui.svg.setAttribute('viewBox', `0 0 ${w} ${h}`);
    ui.svg.setAttribute('height', h);
    ui.svg.replaceChildren(...parts);
    ui.figure.classList.toggle('is-revealed', revealed);
    view.width = w;
  }

  ui.play.addEventListener('click', () => {
    if (!view) return;
    clearTimers();
    previous = { at: view.at, run: view.run };
    if (frame) { stop(); reveal(); } else play();
  });
  ui.time.addEventListener('input', () => {
    if (!view) return;
    const i = Number(ui.time.value);
    clearTimers();
    previous = { at: view.at, run: view.run };
    seek(view.times[i]);
    stop();
    reveal();
  });
  ui.time.addEventListener('focus', () => { if (view) labelTime(); });
  ui.retry.addEventListener('click', () => {
    touched = true;
    ui.live.textContent = '';
    ui.result.focus(); // the button is about to disappear
    refresh();
  });
  reduced.addEventListener('change', refresh);
  new ResizeObserver(() => {
    if (view && !ui.body.hidden && Math.max(240, Math.round(ui.figure.clientWidth)) !== view.width) { draw(); seek(t); }
  }).observe(ui.figure);
  // On a phone the outcome can be below the screen while the controls are in use: repeat it in a bar.
  const controls = document.getElementById('controls');
  if (controls) {
    const inView = new Map();
    const update = (entries) => {
      for (const e of entries) inView.set(e.target, e.target === controls ? e.isIntersecting : e.intersectionRatio > 0.6);
      ui.bar.hidden = !inView.get(controls) || inView.get(ui.result);
    };
    // The controls count as in use only once they are a third of the way up the screen, so the bar
    // does not sit under the primer while the top of the controls peeks in below it.
    new IntersectionObserver(update, { rootMargin: '0px 0px -33% 0px' }).observe(controls);
    new IntersectionObserver(update, { threshold: [0, 0.6, 0.7] }).observe(ui.result);
  }
  store.subscribe(() => { touched = true; refresh(); });
  refresh();
}

function outcomeText(run) {
  if (run.arrives) return 'The signal arrives.';
  if (!run.last_node) return 'The signal did not start.';
  return `The signal stops after node\u00a0${run.last_node}.`;
}

// Only when temperature is the single thing that changed and it flipped the outcome.
function changeText(before, at, run, runs) {
  if (!before || before.run.arrives === run.arrives) return '';
  const a = before.at;
  if (a.loss !== at.loss || a.k !== at.k || a.state.mechanism !== at.state.mechanism) return '';
  const d = Number((at.temp - a.temp).toFixed(3));
  const lead = `${Math.abs(d)} °C ${d > 0 ? 'warmer' : 'cooler'} than before, and the signal`;
  if (!run.arrives) return `${lead} no longer gets through.`;
  if (d < 0) return `${lead} gets through. Heat injures nothing in this model.`;
  // Warming brought it back: say so plainly, and say if the stored results show it failing again further up.
  const failsAbove = runs.some((r) => r.temp_c > at.temp && !r.arrives);
  return `${lead} gets through again.${failsAbove ? ' Warmer still, it stops again.' : ''}`;
}

// Indexes of the nodes whose voltage makes a second clear rise in this run.
function repeatNodes(rows, rest) {
  return rows.map((row, n) => {
    let rises = 0;
    let up = false;
    for (const v of row) {
      if (!up && v - rest > REPEAT_RISE_MV) { up = true; rises++; } else if (up && v - rest < REPEAT_REARM_MV) up = false;
    }
    return rises > 1 ? n : -1;
  }).filter((n) => n >= 0);
}

// One stimulus is given at the first node (the model's set-up), so a later rise is not a second signal.
function echoText(nodes) {
  if (!nodes.length) return '';
  const run = nodes.every((n, i) => i === 0 || n === nodes[i - 1] + 1);
  const names = nodes.length === 1 ? `Node\u00a0${nodes[0]} rises`
    : run ? `Nodes ${nodes[0]} to ${nodes.at(-1)} rise`
      : `Nodes ${nodes.slice(0, -1).join(', ')} and ${nodes.at(-1)} rise`;
  return `${names} a second time in this run. Only one signal was sent: the later rise is an echo of it in this model, not a new signal, and it does not change the result above.`;
}

function checkTrace(file, path) {
  const n = file.nodes?.length;
  const m = file.time_ms?.length;
  const ok = n > 1 && m > 1 && Array.isArray(file.damaged_nodes) && file.runs?.length
    && file.runs.every((r) => typeof r.arrives === 'boolean' && Number.isInteger(r.last_node)
      && r.v_mv?.length === n && r.v_mv.every((row) => row.length === m && row.every(Number.isFinite)));
  if (!ok) throw new Error(`${path}: not in the agreed format`);
}

async function fetchJson(path) {
  const res = await fetch(path, { cache: 'no-cache' }); // revalidate, so replaced data is never shown stale
  if (!res.ok) throw new Error(`${path}: HTTP ${res.status}`);
  return res.json();
}

function nearest(stops, v) {
  return stops.reduce((best, s) => (Math.abs(s - v) < Math.abs(best - v) - 1e-9 ? s : best));
}

// For display only: grids made in floating point hold values such as 37.300000000000061.
function tidy(x) {
  return Number(x.toFixed(2));
}

function degrees(temp) {
  const c = tidy(temp);
  return `${Number.isInteger(c) ? c.toFixed(1) : c} °C`;
}

function setBar(rect, from, to) {
  rect.setAttribute('y', Math.min(from, to));
  rect.setAttribute('height', Math.abs(from - to));
}

function el(name, attrs, text) {
  const node = document.createElementNS('http://www.w3.org/2000/svg', name);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
  if (text !== undefined) node.textContent = text;
  return node;
}
