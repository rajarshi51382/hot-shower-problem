// T9 — "Which heat effect?" switch.
// Site contract: export mount(element, store). Sets state.mechanism.
// Allowed values come from web/data/traces/index.json (mechanisms), never hard-coded.
import { findCurve, outcome, snap, fmt } from './map.js';
import { getJSON } from './data.js';
import { iconHTML } from './icons.js';

const INDEX_URL = new URL('../data/traces/index.json', import.meta.url);
const MAP_URL = new URL('../data/failure_map.json', import.meta.url);

// Plain-language text for known mechanisms. Unknown ids still get a button.
export const MECHANISM_TEXT = {
  all: {
    label: 'Everything',
    detail: 'Heat acts on every temperature-sensitive part of the model.',
  },
  na_inactivation: {
    label: 'Sodium channels shutting off (inactivation)',
    detail: 'Sodium channels drive the signal. Heat makes them shut off sooner.',
  },
  k_channels: {
    label: 'Potassium channels opening faster (n gate)',
    detail: 'Potassium channels help end the signal. Heat makes them respond faster.',
  },
};

export const MECH_ERROR_TEXT = 'We couldn\u2019t load the heat-effect switch. Try again. If that doesn\u2019t help, check your connection.';
// Why this section matters to a person, before the mechanism. The sources for "not settled" are
// references 5, 6 and 9 in about.html (the same numbers as docs/references.md).
export const MECH_IMPACT_TEXT = 'If warmth brings your symptoms on, you may want to know what it does inside the nerve. Researchers have not settled that';
export const MECH_IMPACT_REFS = [5, 6, 9];

export function textFor(id) {
  return MECHANISM_TEXT[id] || { label: id.replace(/_/g, ' '), detail: '' };
}

// "fails at 38.5 °C", or what the data says when the nerve never fails, or always fails, in the tested range.
function fate(o, map) {
  const { t_min_c: tMin, t_max_c: tMax } = map.meta;
  if (o.status === 'conducts_to_max') return `conducts all the way to ${fmt(tMax)}\u00a0°C, the hottest tested`;
  if (o.status === 'fails_at_min') return `fails even at ${fmt(tMin)}\u00a0°C, the coolest tested`;
  return `fails at ${fmt(o.failureTempC)}\u00a0°C`;
}

/** The single-effect result next to Everything, for the current nerve. Null if the data has no answer. */
export function compareText(map, state) {
  if (!map || state.mechanism === 'all') return null;
  const loss = snap(state.lossPct, [...map.loss_pct].sort((a, b) => a - b));
  const one = outcome(map, findCurve(map, state.mechanism, state.kBlockPct), loss, state.tempC);
  const all = outcome(map, findCurve(map, 'all', state.kBlockPct), loss, state.tempC);
  if (!one || !all) return null;
  const block = state.kBlockPct ? `${state.kBlockPct}% potassium block` : 'no block';
  const a = fate(one, map), b = fate(all, map);
  const lead = `In this model, the nerve (${loss}% stripped, ${block})`;
  if (a === b) return `${lead} ${a}, both with this effect alone and with Everything.`;
  if (one.status === 'ok' && all.status === 'ok') {
    return `${lead} ${a} with this effect alone, versus ${fmt(all.failureTempC)}\u00a0°C with Everything.`;
  }
  return `${lead} ${a}${one.status === 'ok' ? '' : ','} with this effect alone; with Everything it ${b}.`;
}

/**
 * The result line under the options, always shown: with Everything, where the current nerve fails;
 * with one effect, that effect next to Everything (compareText). Null if the data has no answer.
 */
export function resultText(map, state) {
  if (!map) return null;
  if (state.mechanism !== 'all') return compareText(map, state);
  const loss = snap(state.lossPct, [...map.loss_pct].sort((a, b) => a - b));
  const all = outcome(map, findCurve(map, 'all', state.kBlockPct), loss, state.tempC);
  if (!all) return null;
  const block = state.kBlockPct ? `${state.kBlockPct}% potassium block` : 'no block';
  return `In this model, the nerve (${loss}% stripped, ${block}) ${fate(all, map)}${all.status === 'ok' ? '' : ','} with every heat effect on.`;
}

/**
 * What one option does to the current nerve, for its card: "fails at 38.5 °C". Read from the same
 * lookup as the result line, so the three options can be compared before choosing. Null if no answer.
 */
export function optionFate(map, state, id) {
  if (!map) return null;
  const loss = snap(state.lossPct, [...map.loss_pct].sort((a, b) => a - b));
  const o = outcome(map, findCurve(map, id, state.kBlockPct), loss, state.tempC);
  return o ? fate(o, map) : null;
}

/** The mechanism to show: the current one if the data offers it, else "all", else the first offered. */
export function pickMechanism(cur, ids) {
  if (ids.includes(cur)) return cur;
  return ids.includes('all') ? 'all' : ids[0];
}

/** Mounts the switch. If its data will not load: heading, lead, an alert and "Try again", which fetches again. */
export async function mount(element, store) {
  let live = true, cleanup = () => {};
  const start = async () => {
    const stop = await build(element, store, async () => {
      if (!live) return;
      await start();
      // The pressed button is gone: put keyboard focus on the section's heading.
      const h = element.querySelector('.panel-heading') || element.querySelector('.panel-title');
      if (h) { h.setAttribute('tabindex', '-1'); h.focus({ preventScroll: true }); }
    });
    if (live) cleanup = stop; else stop();
  };
  await start();
  return () => { live = false; cleanup(); };
}

const refLinks = () => MECH_IMPACT_REFS
  .map((n) => `<a class="panel-ref" href="about.html#ref-${n}" aria-label="Reference ${n}">${n}</a>`).join(', ');

async function build(element, store, retry) {
  element.classList.add('panel', 'mechanism-switch');
  let index;
  try {
    index = await getJSON(INDEX_URL);
  } catch (err) {
    console.error('mechanism.js: data load failed', err);
    element.innerHTML = `
      <h2 class="panel-title">Which heat effect?</h2>
      <p class="panel-intro"><span class="panel-lead">${MECH_IMPACT_TEXT} [${refLinks()}].</span></p>
      <p class="panel-error" role="alert"></p>
      <button type="button" class="panel-retry">Try again</button>`;
    element.querySelector('.panel-error').textContent = MECH_ERROR_TEXT;
    element.querySelector('.panel-retry').addEventListener('click', retry, { once: true });
    return () => {};
  }
  const ids = Array.isArray(index.mechanisms) ? index.mechanisms : [];
  // A value the data does not offer (an old link, say) would leave no option selected.
  if (ids.length && !ids.includes(store.get().mechanism)) store.set({ mechanism: pickMechanism(store.get().mechanism, ids) });
  let map = null, gone = false;
  getJSON(MAP_URL).then((m) => { map = m; if (!gone) render(); })
    .catch((err) => console.warn('mechanism.js: no comparison line', err));
  const name = `mech-${Math.random().toString(36).slice(2, 8)}`;

  // Order: the question, the options, the result for the chosen option, then the fine print.
  element.innerHTML = `
    <fieldset class="panel-fieldset">
      <legend class="panel-title"><h2 class="panel-heading">Which heat effect?</h2></legend>
      <p class="panel-intro"><span class="panel-lead">${MECH_IMPACT_TEXT} [${refLinks()}].</span>
        Warming changes several parts of a nerve at once.
        Let heat act on one part at a time to see how much each contributes in this model.</p>
      <div class="mech-options"></div>
    </fieldset>
    <p class="mech-compare"></p>
    <p class="mech-explain">In a single-effect setting, everything else stays at its 37\u00a0°C value, including sodium opening and channel conductances, so the two effects do not add up to Everything.</p>
    <p class="panel-note" aria-live="polite"></p>
    <p class="panel-next-row"><a class="panel-next" href="#sensitivity">Next: how sure are we?${iconHTML('arrow-down')}</a></p>`;
  const opts = element.querySelector('.mech-options');
  const note = element.querySelector('.panel-note');
  const compare = element.querySelector('.mech-compare');

  for (const id of ids) {
    const t = textFor(id);
    const lab = document.createElement('label');
    lab.className = 'mech-option';
    // Name = the short label, description = the detail, so a screen reader pauses between them.
    lab.innerHTML = `<input type="radio" name="${name}" value="${id}" aria-labelledby="${name}-${id}-l" aria-describedby="${name}-${id}-d">
      <span class="mech-label" id="${name}-${id}-l"></span><span class="mech-detail" id="${name}-${id}-d"></span>
      <span class="mech-fate" id="${name}-${id}-f" hidden><span class="mech-fate-who">This model nerve</span> <span class="mech-fate-what"></span></span>`;
    lab.querySelector('.mech-label').textContent = t.label;
    lab.querySelector('.mech-detail').textContent = t.detail;
    // The result for this option is part of its description, after the detail.
    lab.querySelector('input').setAttribute('aria-describedby', `${name}-${id}-d ${name}-${id}-f`);
    lab.querySelector('input').addEventListener('change', e => {
      if (e.target.checked) store.set({ mechanism: id });
    });
    opts.appendChild(lab);
  }

  const render = () => {
    const cur = store.get().mechanism;
    for (const input of opts.querySelectorAll('input')) {
      input.checked = input.value === cur;
      const card = input.closest('.mech-option');
      card.classList.toggle('is-selected', input.checked);
      const f = optionFate(map, store.get(), input.value);
      const fateEl = card.querySelector('.mech-fate');
      fateEl.hidden = !f;
      fateEl.querySelector('.mech-fate-what').textContent = f || '';
    }
    note.textContent = cur === 'all' || !ids.includes(cur) ? ''
      : `Showing heat acting on ${textFor(cur).label.toLowerCase()}. In a real nerve, warming changes all of these together.`;
    // Not live: it follows every slider step, and the nerve already announces each result.
    const line = ids.includes(cur) ? resultText(map, store.get()) : null;
    compare.textContent = line || '';
    compare.classList.toggle('is-empty', !line);
  };
  render();
  const unsubscribe = store.subscribe(render);
  return () => { gone = true; unsubscribe(); };
}
