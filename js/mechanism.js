// T9 — "Which heat effect?" switch.
// Site contract: export mount(element, store). Sets state.mechanism.
// Allowed values come from web/data/traces/index.json (mechanisms), never hard-coded.

const INDEX_URL = new URL('../data/traces/index.json', import.meta.url);

// Plain-language text for known mechanisms. Unknown ids still get a button.
export const MECHANISM_TEXT = {
  all: {
    label: 'Everything',
    detail: 'Heat acts on every temperature-sensitive part of the model.',
  },
  na_inactivation: {
    label: 'Sodium channels shutting off',
    detail: 'Sodium channels drive the signal. Heat makes them shut off sooner.',
  },
  k_channels: {
    label: 'Potassium channels',
    detail: 'Potassium channels help end the signal. Heat makes them respond faster.',
  },
};

export function textFor(id) {
  return MECHANISM_TEXT[id] || { label: id.replace(/_/g, ' '), detail: '' };
}

/** The mechanism to show: the current one if the data offers it, else "all", else the first offered. */
export function pickMechanism(cur, ids) {
  if (ids.includes(cur)) return cur;
  return ids.includes('all') ? 'all' : ids[0];
}

/** Note under the switch; empty for "all". */
export function noteFor(cur, ids) {
  return cur === 'all' || !ids.includes(cur) ? ''
    : `Showing heat acting on ${textFor(cur).label.toLowerCase()}. In a real nerve, warming changes all of these together.`;
}

export async function mount(element, store) {
  element.classList.add('panel', 'mechanism-switch');
  element.textContent = 'Loading the heat-effect switch…';
  let index;
  try {
    const r = await fetch(INDEX_URL);
    if (!r.ok) throw new Error(r.status);
    index = await r.json();
  } catch (err) {
    element.textContent = 'The heat-effect switch could not be loaded.';
    console.error('mechanism.js: data load failed', err);
    return;
  }
  const ids = Array.isArray(index.mechanisms) ? index.mechanisms : [];
  // A value the data does not offer (an old link, say) would leave no option selected.
  if (ids.length && !ids.includes(store.get().mechanism)) store.set({ mechanism: pickMechanism(store.get().mechanism, ids) });
  const name = `mech-${Math.random().toString(36).slice(2, 8)}`;

  element.innerHTML = `
    <fieldset class="panel-fieldset">
      <legend class="panel-title"><h2 class="panel-heading">Which heat effect?</h2></legend>
      <p class="panel-intro">Warming changes several parts of a nerve at once.
        Let heat act on one part at a time to see how much each contributes in this model.
        The other parts are then held at their 37 °C values.</p>
      <div class="mech-options"></div>
    </fieldset>
    <p class="panel-note" aria-live="polite"></p>`;
  const opts = element.querySelector('.mech-options');
  const note = element.querySelector('.panel-note');

  for (const id of ids) {
    const t = textFor(id);
    const lab = document.createElement('label');
    lab.className = 'mech-option';
    lab.innerHTML = `<input type="radio" name="${name}" value="${id}">
      <span class="mech-label"></span><span class="mech-detail"></span>`;
    lab.querySelector('.mech-label').textContent = t.label;
    lab.querySelector('.mech-detail').textContent = t.detail;
    lab.querySelector('input').addEventListener('change', e => {
      if (e.target.checked) store.set({ mechanism: id });
    });
    opts.appendChild(lab);
  }

  const render = () => {
    const cur = store.get().mechanism;
    for (const input of opts.querySelectorAll('input')) {
      input.checked = input.value === cur;
      input.closest('.mech-option').classList.toggle('is-selected', input.checked);
    }
    note.textContent = noteFor(cur, ids);
  };
  render();
  return store.subscribe(render);
}
