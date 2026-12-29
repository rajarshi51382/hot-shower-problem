import { createStore } from './store.js';

const COMPONENTS = ['story', 'primer', 'controls', 'nerve', 'map', 'mechanism', 'sensitivity', 'challenges', 'evidence'];
const DATA = ['traces/index.json', 'failure_map.json', 'sensitivity.json', 'checks.json'];

const store = createStore({ lossPct: 12, tempC: 37, kBlockPct: 0, mechanism: 'all' });

// A component that is missing or broken must not take the rest of the page down.
await Promise.all(COMPONENTS.map(async (name) => {
  const el = document.getElementById(name);
  try {
    const mod = await import(`./${name}.js`);
    await mod.mount(el, store);
  } catch (err) {
    console.error(`${name} did not load`, err);
    el.textContent = 'This part of the page is not available.';
  }
}));

const metas = await Promise.all(DATA.map((f) => fetch(`data/${f}`).then((r) => r.json()).then((d) => d.meta).catch(() => null)));
document.getElementById('sample-banner').hidden = !metas.some((m) => m?.fixture);
