// T9 — "Which heat effect?" switch.
// Site contract: export mount(element, store). Sets state.mechanism.
// Allowed values come from web/data/traces/index.json (mechanisms), never hard-coded.

const INDEX_URL = new URL('../data/traces/index.json', import.meta.url);

// Plain-language text for known mechanisms. Unknown ids still get a button.
export const MECHANISM_TEXT = {
  all: {
    label: 'All heat effects',
    detail: 'Heat speeds up every channel at once, as in a real nerve.',
  },
  na_inactivation: {
    label: 'Sodium shut-off only',
    detail: 'Heat only makes sodium channels close sooner, cutting each signal short.',
  },
  k_channels: {
    label: 'Potassium only',
    detail: 'Heat only speeds up potassium channels, which leak the signal away.',
  },
};

export function textFor(id) {
  return MECHANISM_TEXT[id] || { label: id.replace(/_/g, ' '), detail: '' };
}

export async function mount(element, store) {
  element.classList.add('panel', 'mechanism-switch');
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
  const ids = index.mechanisms;
  const name = `mech-${Math.random().toString(36).slice(2, 8)}`;

  element.innerHTML = `
    <fieldset class="panel-fieldset">
      <legend class="panel-title">Which heat effect?</legend>
      <p class="panel-intro">Scientists still argue about how warmth stops a damaged nerve.
        Let heat act on one kind of channel at a time and watch the map move.</p>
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
    note.textContent = cur === 'all' || !ids.includes(cur) ? ''
      : `Showing only: ${textFor(cur).label.toLowerCase()}. Real nerves feel all effects together.`;
  };
  render();
  return store.subscribe(render);
}
