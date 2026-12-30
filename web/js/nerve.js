// The nerve drawing. Every moving bar is a stored voltage from data/traces/*.json, interpolated only
// between neighbouring time samples. The outcome is read from `arrives` and `last_node`, never guessed.
import { textFor } from './mechanism.js'; // same heat-effect names as the switch
import { icon, iconHTML } from './icons.js';
import { skeletonHTML } from './motion.js';
import { getJSON } from './data.js';

export const LOADING_TEXT = 'Loading the nerve\u2019s results…';
export const ERROR_TEXT = 'We couldn\u2019t load the nerve\u2019s results. Try again. If that doesn\u2019t help, check your connection.';
export const NO_RESULTS_TEXT = 'There are no computed results for this heat effect. Pick another one under \u201cWhich heat effect?\u201d below.';

const SCALE_MV = [-100, 70]; // one fixed scale for every setting, so a weak response looks weak
const TICKS_MV = [60, 20, -20, -60, -100];
export const ARRIVAL_RISE_MV = 50; // a node counts as reached when it first rises this far above rest
const SLOWDOWN = 1000;       // 1 ms of nerve time plays in 1 s...
const MAX_PLAY_S = 4.9;      // ...unless the trace is long
const LOAD_DELAY_MS = 150;
const SETTLE_MS = 250;
const SAY_DELAY_MS = 600;
const LABEL_EVERY_MS = 500;  // how often the time slider's spoken value follows playback
const CACHE_FILES = 12;

export async function mount(element, store) {
  element.innerHTML = `
    <div class="nv">
      <p class="nv-kicker">Model output, not a measurement</p>
      <h2>Does this nerve deliver its signal?</h2>
      <div class="nv-result" tabindex="-1">
        <p class="nv-outcome">${LOADING_TEXT}</p>
        <div class="nv-why"><p class="nv-change"></p><p class="nv-slow" hidden></p></div>
      </div>
      <p class="nv-live" aria-live="polite"></p>
      <button type="button" class="nv-btn nv-retry" hidden>Try again</button>
      <div class="nv-skel">${skeletonHTML('nerve', LOADING_TEXT)}</div>
      <div class="nv-body" hidden>
        <p class="nv-settings"></p>
        <p class="nv-key"><span class="nv-key-item"><span class="nv-swatch nv-swatch-now" aria-hidden="true"></span>dark: now</span>
          <span class="nv-key-item"><span class="nv-swatch nv-swatch-peak" aria-hidden="true"></span>pale: highest so far</span>
          <span class="nv-key-item nv-key-hurt" hidden><span class="nv-swatch nv-swatch-hurt" aria-hidden="true"></span>outlined: damaged stretch</span>
          <span class="nv-key-item">mV = millivolts</span>
          <span class="nv-key-item nv-key-prev" hidden><span class="nv-swatch-prev" aria-hidden="true"><svg viewBox="0 0 16 8" width="1.1em" height=".55em" focusable="false"><line x1="1" y1="4" x2="15" y2="4" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"/></svg></span> <span class="nv-key-prev-text"></span></span></p>
        <div class="nv-figure"><svg aria-hidden="true" focusable="false"></svg></div>
        <div class="nv-player">
          <button type="button" class="nv-btn nv-play">Send signal again</button>
          <label for="nv-time">Time</label>
          <input type="range" id="nv-time" min="0" step="1">
          <output for="nv-time" aria-live="off"></output>
        </div>
        <p class="nv-caption"></p>
        <details class="nv-details">
          <summary>Signal at each node</summary>
          <table><thead><tr><th scope="col">Node</th><th scope="col">Damaged</th><th scope="col">Highest voltage</th><th scope="col">Reached at (ms)</th></tr></thead><tbody></tbody></table>
        </details>
      </div>
      <p class="nv-next-row"><a class="nv-next" href="#map">Next: when does this nerve fail?${iconHTML('arrow-down')}</a></p>
      <p class="nv-bar" aria-hidden="true" hidden></p>
    </div>`;
  const $ = (s) => element.querySelector(s);
  const ui = {
    root: $('.nv'), result: $('.nv-result'), outcome: $('.nv-outcome'), change: $('.nv-change'), live: $('.nv-live'),
    retry: $('.nv-retry'), body: $('.nv-body'), settings: $('.nv-settings'), figure: $('.nv-figure'), svg: $('.nv-figure > svg'),
    play: $('.nv-play'), time: $('#nv-time'), clock: $('output'), caption: $('.nv-caption'), rows: $('tbody'),
    bar: $('.nv-bar'), skel: $('.nv-skel'), slow: $('.nv-slow'), keyHurt: $('.nv-key-hurt'), keyPrev: $('.nv-key-prev'), keyPrevText: $('.nv-key-prev-text'),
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

  // arrives: true / false once the result is shown, null while loading or travelling (no spoiler).
  function setOutcome(outcome, change = '', arrives = null) {
    // The check or cross repeats the words beside it, so it is hidden from screen readers.
    const mark = () => (arrives === null ? [] : [Object.assign(document.createElement('span'),
      { className: 'result-icon' })]).map((s) => (s.append(icon(arrives ? 'check' : 'x')), s));
    // While the next result is loading or travelling, the block keeps the height of the last one,
    // so the drawing below does not jump on every slider step.
    if (arrives === null && !ui.body.hidden) ui.result.style.minHeight ||= `${ui.result.offsetHeight}px`;
    else ui.result.style.minHeight = '';
    ui.outcome.replaceChildren(...mark(), outcome);
    ui.bar.replaceChildren(...mark(), outcome.replace(/, (in|just before|before|after) the damaged stretch.*$/, '.'));
    ui.bar.classList.toggle('is-failing', arrives === false);
    ui.change.textContent = change;
    // The plain takeaway, right under the outcome: how slow when it arrives, where it gave out when it fails.
    showSlow(arrives === null || !view ? '' : arrives ? view.slow : view.stopped);
    ui.result.classList.toggle('is-failing', arrives === false);
    ui.result.classList.toggle('is-arriving', arrives === true);
  }

  function showSlow(text) {
    ui.slow.textContent = text || '';
    ui.slow.hidden = !text;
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

  // Fetch the next and previous damage levels while the page is idle, so the next slider step is instant.
  // Not on a data-saving or very slow connection.
  function prefetchNeighbours(mech, k, loss) {
    const net = navigator.connection;
    if (net?.saveData || ['2g', 'slow-2g'].includes(net?.effectiveType)) return;
    const xs = [...index.loss_pct].sort((x, y) => x - y), i = xs.indexOf(loss);
    const idle = window.requestIdleCallback || ((fn) => setTimeout(fn, 300));
    idle(() => [xs[i - 1], xs[i + 1]].filter((l) => l != null)
      .forEach((l) => getFile(`data/traces/${mech}_k${k}_l${l}.json`).catch(() => {})));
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
        const loaded = await getJSON('data/traces/index.json');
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
      if (touched) prefetchNeighbours(state.mechanism, k, loss); // not on page load: save the reader's data
      if (view.run.arrives) compareWithUndamaged(view, mine);
    } catch (err) {
      if (mine !== request) return;
      console.error('nerve:', err);
      showError();
    }
  }

  // The slowing line needs the undamaged fiber at the same temperature, fetched only when the signal arrives.
  async function compareWithUndamaged(shown, mine) {
    const own = slowingParts(shown.file, shown.run, shown.damaged, shown.rest);
    if (!own) return;
    // Same heat effect and block, nothing stripped. Already undamaged, or no 0% file: no comparison.
    let baseMs = null;
    const { k, loss } = shown.at;
    const path = `data/traces/${shown.at.state.mechanism}_k${k}_l0.json`;
    if (loss !== 0 && index.loss_pct.includes(0)) {
      try {
        const base = await getFile(path);
        const run = base.runs.find((r) => Math.abs(r.temp_c - shown.at.temp) < 1e-9);
        if (run?.arrives) baseMs = arrivalTimes(base, run, restOf(run)).at(-1);
      } catch (err) {
        console.warn('nerve: no undamaged trace to compare with', err);
      }
    }
    if (mine !== request || view !== shown) return;
    shown.slow = slowingText(own, baseMs);
    if (revealed) showSlow(shown.slow);
  }

  function showLoading() {
    revealed = false;
    ui.root.classList.add('is-loading');
    ui.root.setAttribute('aria-busy', 'true');
    setOutcome(LOADING_TEXT);
    ui.skel.hidden = !ui.body.hidden; // geometry stand-in only until the first drawing exists
    ui.play.disabled = ui.time.disabled = true;
  }

  function showError() {
    doneLoading();
    view = previous = null;
    ui.body.hidden = true;
    ui.root.classList.remove('is-drawn');
    setOutcome(ERROR_TEXT);
    ui.retry.hidden = false;
    if (touched) ui.live.textContent = ERROR_TEXT;
  }

  // No computed results for this heat effect: say so, without a retry button.
  function showUnavailable() {
    doneLoading();
    view = previous = null;
    ui.body.hidden = true;
    ui.root.classList.remove('is-drawn');
    setOutcome(NO_RESULTS_TEXT);
    if (touched) ui.live.textContent = NO_RESULTS_TEXT;
  }

  function doneLoading() {
    ui.root.classList.remove('is-loading');
    ui.root.removeAttribute('aria-busy');
    ui.skel.hidden = true;
    ui.play.disabled = ui.time.disabled = false;
  }

  function show(file, run, at) {
    doneLoading();
    ui.body.hidden = false;
    ui.root.classList.add('is-drawn'); // nerve.css holds room for the takeaway, so the drawing does not jump
    const times = file.time_ms;
    const starts = run.v_mv.map((row) => row[0]).sort((a, b) => a - b);
    // Before and after: when only the temperature changed, keep the last run's peak at each node in view.
    const b = previous;
    const compare = b && b.at.loss === at.loss && b.at.k === at.k && b.at.state.mechanism === at.state.mechanism
      && b.run.v_mv.length === run.v_mv.length && Math.abs(b.at.temp - at.temp) > 1e-9;
    const lossChanged = !b || b.at.loss !== at.loss;
    view = {
      file, run, at, times,
      damaged: new Set(at.loss === 0 ? [] : file.damaged_nodes), // nothing stripped, nothing damaged
      // Baseline for every bar: the median first sample. A trace may start mid-stimulus, which lifts node 1.
      // Assumes most nodes are at rest at the first sample.
      rest: starts[starts.length >> 1],
      slow: '',
      stopped: stoppedText(file, run),
      peakSoFar: run.v_mv.map((row) => { let m = -Infinity; return row.map((v) => (m = Math.max(m, v))); }),
      outcome: outcomeText(run, file.nodes, at.loss === 0 ? [] : file.damaged_nodes),
      change: changeText(previous, at, run, file.runs),
      before: compare ? { temp: b.at.temp, peaks: b.run.v_mv.map((row) => Math.max(...row)) } : null,
    };
    ui.keyPrev.hidden = !compare;
    ui.keyHurt.hidden = !view.damaged.size;
    ui.keyPrevText.textContent = compare ? `peak at ${degrees(b.at.temp)}` : '';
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
    ui.settings.classList.toggle('is-exact', exact); // on a phone the exact line repeats the controls' status line

    const span = times.at(-1) - times[0];
    view.msPerSecond = Math.max(1000 / SLOWDOWN, span / MAX_PLAY_S);
    const slowed = Number((1000 / view.msPerSecond).toPrecision(2)).toLocaleString('en');
    const outside = run.v_mv.some((row) => row.some((v) => v < SCALE_MV[0] || v > SCALE_MV[1]));
    const peaks = run.v_mv.map((row) => Math.max(...row));
    ui.caption.textContent = [
      'Bars show the voltage at each node (node: a gap in the myelin where the signal is boosted again).',
      reduced.matches ? '' : `Slowed about ${slowed} times.`,
      'The fiber is not drawn to scale and the nodes are widened, but the red bare axon is in proportion to the share stripped.',
      outside ? 'Some voltages go past the ends of the scale.' : '',
      run.arrives && peaks.slice(0, -1).every((p) => p < peaks.at(-1)) ? 'The last node rises higher because the fiber ends there.' : '',
      file.meta?.fixture ? 'Sample data, not model results.' : 'Computed in advance for one simplified fiber.',
    ].filter(Boolean).join(' ');

    const reached = arrivalTimes(file, run, view.rest);
    ui.rows.replaceChildren(...file.nodes.map((n, i) => {
      const tr = document.createElement('tr');
      const cells = [n, view.damaged.has(n) ? 'Yes' : 'No', `${view.peakSoFar[i].at(-1).toFixed(1).replace('-', '−')} mV`,
        reached[i] === null ? 'Not reached' : reached[i].toFixed(2)];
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
      if (!touched || quiet()) return;
      const where = lossChanged ? `Nerve, ${tidy(loss)}% stripped, at ${degrees(temp)}` : `Nerve at ${degrees(temp)}`;
      ui.live.textContent = `${where}: ${mine.outcome} ${mine.change}`.trim();
    }, SAY_DELAY_MS);
  }

  // Finish: hold the last moment, with each node's highest voltage left in view.
  function settle() {
    seek(view.times.at(-1));
    stop();
    reveal();
  }

  // Someone else is speaking: the map announces its own point, and the challenges set data-ch-speaking.
  function quiet() {
    return !!document.activeElement?.closest?.('.map-svg') || document.body.dataset.chSpeaking === '1';
  }

  function reveal() {
    revealed = true;
    setOutcome(view.outcome, view.change, view.run.arrives);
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
      if (next >= view.times.at(-1)) { settle(); return; }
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
    const plotBottom = plotTop + (small ? 100 : 140);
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
      // Half the stripped share at each end, in proportion (at least 1 px so a small loss stays visible).
      const strip = isHurt && at.loss > 0 ? Math.min(full * 0.45, Math.max(1, full * at.loss / 200)) : 0;
      if (strip) {
        const a = x(i) + nodeGap, z = x(i + 1) - nodeGap;
        parts.push(el('line', { class: 'nv-bare', x1: a, x2: a + strip, y1: fiberY, y2: fiberY }));
        parts.push(el('line', { class: 'nv-bare', x1: z - strip, x2: z, y1: fiberY, y2: fiberY }));
      }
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
    if (view.before) {
      view.before.peaks.forEach((mv, i) => {
        const y = view.y(Math.max(view.rest, mv));
        parts.push(el('line', { class: 'nv-prev', x1: x(i) - barW / 2 - 2, x2: x(i) + barW / 2 + 2, y1: y, y2: y }));
      });
    }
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
    const observer = new IntersectionObserver((entries) => {
      for (const e of entries) inView.set(e.target, e.target === controls ? e.isIntersecting : e.intersectionRatio > 0.6);
      ui.bar.hidden = !inView.get(controls) || inView.get(ui.result);
    }, { threshold: [0, 0.6, 0.7] });
    observer.observe(controls);
    observer.observe(ui.result);
  }
  store.subscribe(() => { touched = true; refresh(); });
  refresh();
}

// "The signal stops after node 7 of 15, in the damaged stretch (nodes 7–10)."
export function outcomeText(run, nodes, damagedNodes = []) {
  if (run.arrives) return 'The signal arrives.';
  if (!run.last_node) return 'The signal did not start.';
  const n = run.last_node;
  const head = `The signal stops after node\u00a0${n} of ${nodes.length}`;
  if (!damagedNodes.length) return `${head}.`;
  const a = Math.min(...damagedNodes), b = Math.max(...damagedNodes);
  const where = n > b ? 'after' : n >= a ? 'in' : n === a - 1 ? 'just before' : 'before';
  return `${head}, ${where} the damaged stretch (nodes\u00a0${a}\u2013${b}).`;
}

// The baseline used for every bar: the median first sample.
export function restOf(run) {
  const starts = run.v_mv.map((row) => row[0]).sort((a, b) => a - b);
  return starts[starts.length >> 1];
}

// When each node first rises ARRIVAL_RISE_MV above rest, interpolated between samples; null if never.
export function arrivalTimes(file, run, rest = restOf(run)) {
  const at = rest + ARRIVAL_RISE_MV;
  const t = file.time_ms;
  return run.v_mv.map((row) => {
    if (row[0] >= at) return t[0];
    for (let i = 1; i < row.length; i++) {
      if (row[i] >= at) return t[i - 1] + (at - row[i - 1]) / (row[i] - row[i - 1]) * (t[i] - t[i - 1]);
    }
    return null;
  });
}

// What the slowing line needs from this run: arrival time at the last node, and the weakest damaged node.
export function slowingParts(file, run, damaged, rest = restOf(run)) {
  if (!run.arrives) return null;
  const endMs = arrivalTimes(file, run, rest).at(-1);
  if (endMs === null) return null;
  let weakest = null;
  file.nodes.forEach((n, i) => {
    if (!damaged.has(n)) return;
    const peak = Math.max(...run.v_mv[i]);
    if (!weakest || peak < weakest.peak) weakest = { node: n, peak };
  });
  return { endMs, weakest };
}

// "End to end in 1.23 ms, about 3.4 times as long as an undamaged fiber in this model at the same
// temperature. Weakest damaged node: node 8, peak +36 mV. A smaller peak means less to spare."
// A ratio of times only, never a speed in m/s.
export function slowingText({ endMs, weakest }, baseMs = null) {
  const parts = [`End to end in ${endMs.toFixed(2)}\u00a0ms`];
  if (baseMs > 0) {
    const ratio = endMs / baseMs;
    const same = 'an undamaged fiber in this model at the same temperature';
    parts[0] += Math.abs(ratio - 1) < 0.05 ? `, about as long as ${same}.`
      : `, about ${Number(ratio.toPrecision(2))} times as long as ${same}.`;
  } else {
    parts[0] += '.';
  }
  if (weakest) {
    const mv = Math.round(weakest.peak);
    parts.push(`Weakest damaged node: node\u00a0${weakest.node}, peak ${mv < 0 ? '\u2212' : '+'}${Math.abs(mv)}\u00a0mV. A smaller peak means less to spare.`);
  }
  return parts.join(' ');
}

// The same place under the outcome when the signal fails, from the stored voltages and last_node only:
// "In this model nerve, node 7 peaked at +36 mV. The next node, node 8, reached only −58 mV, and the signal went no further."
export function stoppedText(file, run) {
  if (run.arrives) return '';
  const peak = (i) => {
    const mv = Math.round(Math.max(...run.v_mv[i]));
    return `${mv < 0 ? '\u2212' : '+'}${Math.abs(mv)}\u00a0mV`;
  };
  const { nodes } = file;
  const i = nodes.indexOf(run.last_node); // -1 when it never started
  if (i < 0) return `In this model nerve, node\u00a0${nodes[0]} reached only ${peak(0)}, and the signal did not start.`;
  const here = `In this model nerve, node\u00a0${nodes[i]} peaked at ${peak(i)}`;
  if (i === nodes.length - 1) return `${here}, and the signal went no further.`;
  const only = Math.max(...run.v_mv[i + 1]) < Math.max(...run.v_mv[i]) ? 'only ' : '';
  return `${here}. The next node, node\u00a0${nodes[i + 1]}, reached ${only}${peak(i + 1)}, and the signal went no further.`;
}

// Only when temperature is the single thing that changed and it flipped the outcome.
export function changeText(before, at, run, runs = []) {
  if (!before || before.run.arrives === run.arrives) return '';
  const a = before.at;
  if (a.loss !== at.loss || a.k !== at.k || a.state.mechanism !== at.state.mechanism) return '';
  const d = Number((at.temp - a.temp).toFixed(3));
  const lead = `${Math.abs(d)}\u00a0°C ${d > 0 ? 'warmer' : 'cooler'} than before, and the signal`;
  if (!run.arrives) return `${lead} no longer gets through.`;
  if (d < 0) return `${lead} gets through. Heat injures nothing in this model.`;
  // Warming brought it back (a band where the model lets the signal through again): say so plainly,
  // and say if the stored results show it failing again further up.
  const failsAbove = runs.some((r) => r.temp_c > at.temp && !r.arrives);
  return `${lead} gets through again.${failsAbove ? ' Warmer still, it stops again.' : ''}`;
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
  return `${Number.isInteger(c) ? c.toFixed(1) : c}\u00a0°C`;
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
