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

// Page-level notices are decided per data file, as soon as that file answers, and never wait for
// the components: made-up sample data, provisional model results, or a file that cannot be read.
const META_TIMEOUT_MS = 10000;
const notes = { provisional: '', unreadable: false };
function showNotice() {
  const el = document.getElementById('data-notice');
  if (!el) return;
  const lines = [];
  if (notes.provisional) lines.push(`Provisional results: ${notes.provisional}`);
  if (notes.unreadable) lines.push('Some of the data for this page did not load, so parts of the page may be missing.');
  el.textContent = lines.join(' ');
  el.hidden = lines.length === 0;
}
for (const f of DATA) {
  fetch(`data/${f}`, { signal: AbortSignal.timeout(META_TIMEOUT_MS) })
    .then((r) => { if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.json(); })
    .then((d) => {
      if (d.meta?.fixture) document.getElementById('sample-banner').hidden = false;
      else if (d.meta?.provisional) notes.provisional = d.meta.provisional_reason || 'checks on this model are not finished.';
    })
    .catch(() => { notes.unreadable = true; })
    .then(showNotice);
}

// The starting state must not hold the page up: after a short wait it opens on FALLBACK.
const START_TIMEOUT_MS = 2000;
const store = createStore(await Promise.race([
  startingState(),
  new Promise((resolve) => { setTimeout(() => resolve(FALLBACK), START_TIMEOUT_MS); }),
]));

async function exists(url) {
  try { return (await fetch(url, { method: 'HEAD' })).ok; } catch { return false; }
}
function broken(el, name, err) {
  console.error(`${name} did not load`, err);
  const title = document.createElement('h2');
  title.textContent = el.getAttribute('aria-label') || name;
  const note = document.createElement('p');
  note.setAttribute('role', 'status');
  note.textContent = 'This part of the page is not available. The rest of the page still works.';
  el.replaceChildren(title, note);
}
const loaded = () => document.getElementById('loading')?.remove();

// A component that is missing or broken must not take the rest of the page down.
// Not built yet (no file): hide its section. Built but broken: say so, so the fault stays visible.
await Promise.all(COMPONENTS.map(async (name) => {
  const el = document.getElementById(name);
  if (!el) return;
  let mod;
  try {
    mod = await import(`./${name}.js`);
  } catch (err) {
    if (await exists(new URL(`./${name}.js`, import.meta.url))) { broken(el, name, err); loaded(); return; }
    el.hidden = true;
    console.warn(`${name} is not built yet; its section is hidden`);
    return;
  }
  try {
    await mod.mount(el, store);
  } catch (err) {
    broken(el, name, err);
  }
  loaded();
}));
loaded();

// The sections were empty when the browser first looked for the #section in the address, so a link
// from another page (or a reload) landed at the top. Go there now that the page is built.
if (location.hash.length > 1) {
  try { document.getElementById(decodeURIComponent(location.hash.slice(1)))?.scrollIntoView(); } catch { /* not a valid id */ }
}
