import { createStore } from './store.js';

const COMPONENTS = ['story', 'primer', 'controls', 'nerve', 'map', 'mechanism', 'sensitivity', 'challenges', 'evidence'];
const DATA = ['traces/index.json', 'failure_map.json', 'sensitivity.json', 'checks.json'];

const FALLBACK = { lossPct: 12, tempC: 37, kBlockPct: 0, mechanism: 'all' };

// The page opens on the story's nerve (its signal arrives at 37 °C and fails at 38 °C), so the
// nerve, map and challenges below start where the story ends. If the story is not built, the data
// will not load, or no nerve qualifies, it opens on FALLBACK instead.
async function startingState() {
  try {
    const [{ pickLoss, COOL_C }, map] = await Promise.all([
      import('./story.js'),
      fetch('data/failure_map.json').then((r) => { if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.json(); }),
    ]);
    const loss = pickLoss(map);
    return loss === null ? FALLBACK : { ...FALLBACK, lossPct: loss, tempC: COOL_C };
  } catch {
    return FALLBACK;
  }
}

const store = createStore(await startingState());

async function exists(url) {
  try { return (await fetch(url, { method: 'HEAD' })).ok; } catch { return false; }
}
function broken(el, name, err) {
  console.error(`${name} did not load`, err);
  el.textContent = 'This part of the page is not available.';
}

// A component that is missing or broken must not take the rest of the page down.
// Not built yet (no file): hide its section. Built but broken: say so, so the fault stays visible.
await Promise.all(COMPONENTS.map(async (name) => {
  const el = document.getElementById(name);
  let mod;
  try {
    mod = await import(`./${name}.js`);
  } catch (err) {
    if (await exists(new URL(`./${name}.js`, import.meta.url))) return broken(el, name, err);
    el.hidden = true;
    console.warn(`${name} is not built yet; its section is hidden`);
    return;
  }
  try {
    await mod.mount(el, store);
  } catch (err) {
    broken(el, name, err);
  }
}));

const metas = await Promise.all(DATA.map((f) => fetch(`data/${f}`).then((r) => r.json()).then((d) => d.meta).catch(() => null)));
document.getElementById('sample-banner').hidden = !metas.some((m) => m?.fixture);
