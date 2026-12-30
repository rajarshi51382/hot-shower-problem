import { getJSON } from './data.js';
import { skeletonHTML } from './motion.js';
import { icon } from './icons.js';
// Sliders for myelin loss, temperature and potassium-channel block.
// The heading and the two lead lines sit on the sheet (.ctl-intro); only the instrument itself is the lifted pane (.ctl).
// Every position comes from data/traces/index.json; nothing about the grid is assumed here.

const BODY_TEMP_C = 37; // drawn as a reference mark only
const THUMB_PX = 16;
export const LOADING_TEXT = 'Loading the sliders…';
export const ERROR_TEXT = 'We couldn\u2019t load the sliders. Try again. If that doesn\u2019t help, check your connection.';

export async function mount(element, store) {
  element.innerHTML = `
    <div class="ctl-intro">
      <h2 tabindex="-1">Can the signal get through?</h2>
      <p class="ctl-impact">When enough signals like this one slow down or fail, symptoms can return for a while <a href="about.html#ref-2" aria-label="Reference 2">[2]</a>.</p>
      <p class="ctl-lead">Myelin insulates a nerve. In this model, where some of it is lost, a little warmth can stop the signal.</p>
    </div>
    <div class="ctl">
      <div class="ctl-status" role="status" hidden></div>
      <div class="ctl-skel">${skeletonHTML('controls', LOADING_TEXT)}</div>
      <button type="button" class="nv-btn ctl-retry" hidden>Try again</button>
      <div class="ctl-grid" hidden></div>
    </div>`;
  const heading = element.querySelector('h2');
  const status = element.querySelector('.ctl-status');
  const retry = element.querySelector('.ctl-retry');
  const grid = element.querySelector('.ctl-grid');
  const skel = element.querySelector('.ctl-skel');

  async function load() {
    retry.hidden = true;
    // While loading, the skeleton speaks; the plain status line is kept for errors.
    status.hidden = true;
    skel.hidden = false;
    try {
      const index = await getJSON('data/traces/index.json');
      for (const key of ['loss_pct', 'temps_c', 'k_block_pct']) {
        if (!Array.isArray(index[key]) || !index[key].length) throw new Error(`index.json: no ${key}`);
      }
      build(grid, index, store);
      skel.hidden = true;
      status.hidden = true;
      grid.hidden = false;
    } catch (err) {
      console.error('controls:', err);
      skel.hidden = true;
      status.textContent = ERROR_TEXT;
      status.hidden = false;
      retry.hidden = false;
    }
  }
  retry.addEventListener('click', async () => {
    heading.focus(); // the button is about to disappear
    await load();
    if (document.activeElement !== heading) return; // the reader has moved on
    (retry.hidden ? grid.querySelector('input:enabled') : retry)?.focus();
  });
  await load();
}

function build(grid, index, store) {
  const ascending = (a) => [...a].sort((x, y) => x - y);
  const temps = ascending(index.temps_c);
  // Rounded for display only: grids made in floating point hold values such as 37.300000000000061.
  const tidy = (x) => Number(x.toFixed(2));
  const places = (t) => (String(tidy(t)).split('.')[1] || '').length;
  const decimals = Math.max(1, ...temps.map(places));
  const degrees = (t) => `${tidy(t).toFixed(Math.max(decimals, places(t)))}\u00a0°C`;

  grid.replaceChildren();
  // Temperature comes last so that on a phone it sits right above the outcome and the drawing.
  const sliders = [
    slider({
      id: 'ctl-loss', key: 'lossPct', stops: ascending(index.loss_pct), label: 'Myelin stripped',
      show: (x) => `${tidy(x)}%`, say: (x) => `${tidy(x)} percent of each damaged segment`,
      // One line, so the pane stays short. How it is peeled (from both ends, next to the nodes) is drawn on the nerve.
      note: 'Share of each damaged segment left bare.',
    }),
    slider({
      id: 'ctl-k', key: 'kBlockPct', stops: ascending(index.k_block_pct), label: 'Potassium channels blocked',
      show: (x) => (x === 0 ? 'None' : `${tidy(x)}%`), say: (x) => (x === 0 ? 'None' : `${tidy(x)} percent of channels`),
      note: 'Potassium channels help reset the nerve after each signal. Blocking some makes each pulse last longer. A share of channels, not a drug dose.',
      link: { href: '#evidence', text: 'Published work that limits our story' },
    }),
    slider({
      id: 'ctl-temp', key: 'tempC', stops: temps, label: 'Nerve temperature',
      show: degrees, say: (t) => degrees(t).replace('°C', 'degrees Celsius'),
      // On a phone the note is folded into the mark's label (extra), to save a line.
      mark: { at: BODY_TEMP_C, text: `${BODY_TEMP_C}\u00a0°C body temperature`, extra: ' · nerve, not water' },
      note: 'Temperature of the nerve itself, not of the water.',
    }),
  ];

  // One-degree buttons. aria-disabled (not disabled) so keyboard focus is not lost at the range ends.
  const steps = document.createElement('div');
  steps.className = 'ctl-steps';
  const buttons = [[-1, 'Cool 1\u00a0°C'], [1, 'Warm 1\u00a0°C']].map(([delta, text]) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'nv-btn';
    b.textContent = text;
    const target = () => store.get().tempC + delta;
    b.addEventListener('click', () => {
      if (b.getAttribute('aria-disabled') === 'true') return;
      store.set({ tempC: temps[nearest(temps, target())] });
    });
    steps.append(b);
    // Off only at the end of the range: a last partial step still lands on the end stop.
    return () => {
      const now = store.get().tempC;
      b.setAttribute('aria-disabled', String(delta < 0 ? now <= temps[0] + 1e-9 : now >= temps.at(-1) - 1e-9));
    };
  });
  sliders.at(-1).root.append(steps);

  // The outcome in words, right under the buttons, so the result is in view while they are used.
  // Plain text, not a live region: the nerve below already announces each outcome.
  const now = document.createElement('p');
  now.className = 'ctl-now';
  now.hidden = true;
  sliders.at(-1).root.append(now);
  let judge = null; // (state) => true | false | null, once the failure map has loaded
  failureMapJudge().then((f) => { judge = f; if (judge) renderNow(store.get()); });
  function renderNow(state) {
    const arrives = judge ? judge(state) : null;
    now.hidden = arrives === null;
    if (arrives === null) return;
    // "arrives" and "fails" are the two outcome words used across the page. The check or cross repeats the word.
    const mark = Object.assign(document.createElement('span'), { className: 'result-icon' });
    mark.append(icon(arrives ? 'check' : 'x'));
    const where = Object.assign(document.createElement('span'), { className: 'ctl-now-where', textContent: `Model nerve at ${degrees(state.tempC)}, ${tidy(state.lossPct)}% stripped: ` });
    const word = Object.assign(document.createElement('strong'), { textContent: arrives ? 'the signal arrives.' : 'the signal fails.' });
    now.replaceChildren(mark, where, word);
    now.classList.toggle('is-failing', !arrives);
  }

  function slider({ id, key, stops, label, show, say, note, mark, link }) {
    const root = document.createElement('div');
    root.className = `ctl-item ${id}`;
    root.innerHTML = `
      <div class="ctl-head"><label for="${id}"></label><output for="${id}" aria-live="off"></output></div>
      <input type="range" id="${id}" min="0" step="1">
      <div class="ctl-ends" aria-hidden="true"><span></span><span></span></div>`;
    const input = root.querySelector('input');
    const output = root.querySelector('output');
    root.querySelector('label').textContent = label;
    input.max = stops.length - 1;
    input.disabled = stops.length < 2;
    const [lo, hi] = root.querySelectorAll('.ctl-ends span');
    lo.textContent = show(stops[0]);
    hi.textContent = show(stops.at(-1));
    const described = [];
    if (mark && mark.at > stops[0] && mark.at < stops.at(-1)) {
      const i = stops.findIndex((s) => s >= mark.at);
      const pos = i - (stops[i] - mark.at) / (stops[i] - stops[i - 1]);
      const m = document.createElement('div');
      m.className = 'ctl-mark';
      m.id = `${id}-mark`;
      m.style.setProperty('--at', pos / (stops.length - 1));
      m.style.setProperty('--thumb', `${THUMB_PX}px`);
      const t = document.createElement('span');
      t.textContent = mark.text;
      if (mark.extra) {
        const x = document.createElement('span');
        x.className = 'ctl-mark-extra';
        x.setAttribute('aria-hidden', 'true'); // the full note is still in the description
        x.textContent = mark.extra;
        t.append(x);
      }
      m.append(t);
      root.append(m);
      described.push(m.id);
    }
    if (note) {
      const p = document.createElement('p');
      p.className = 'ctl-note';
      p.id = `${id}-note`;
      p.textContent = note;
      if (link) {
        const a = document.createElement('a');
        a.href = link.href;
        a.textContent = link.text;
        p.append(' (see ', a, ')');
      }
      root.append(p);
      described.push(p.id);
    }
    if (described.length) input.setAttribute('aria-describedby', described.join(' '));
    input.addEventListener('input', () => store.set({ [key]: stops[Number(input.value)] }));
    grid.append(root);
    let shown;
    return {
      root,
      sync(state) {
        // Another component may set a value between stops: show that value, thumb at the nearest stop.
        const v = state[key];
        input.value = nearest(stops, v);
        if (v === shown) return;
        shown = v;
        input.setAttribute('aria-valuetext', say(v));
        output.textContent = show(v);
      },
    };
  }

  const sync = (state) => { sliders.forEach((s) => s.sync(state)); buttons.forEach((f) => f()); renderNow(state); };
  store.subscribe(sync);
  sync(store.get());
}

// Same rule as the failure map (map.js): snap to the map's grid, then its outcome(). Returns null if
// the map or its data cannot be loaded, so a fault there only hides the status line.
async function failureMapJudge() {
  try {
    const [{ findCurve, outcome }, map] = await Promise.all([
      import('./map.js'),
      getJSON('data/failure_map.json'),
    ]);
    const losses = [...map.loss_pct].sort((a, b) => a - b);
    return (state) => {
      const loss = losses[nearest(losses, state.lossPct)];
      const o = outcome(map, findCurve(map, state.mechanism, state.kBlockPct), loss, state.tempC);
      return o ? o.arrives : null;
    };
  } catch (err) {
    console.warn('controls: no outcome line', err);
    return null;
  }
}

function nearest(stops, v) {
  let best = 0;
  stops.forEach((s, i) => { if (Math.abs(s - v) < Math.abs(stops[best] - v) - 1e-9) best = i; });
  return best;
}
