import { createStore } from './store.js';
import { getJSON } from './data.js';
import { mount as mountMotion } from './motion.js';

// Section entrances. Started first, so sections below the fold fade in when reached. It hides nothing
// unless motion is allowed, and shows any section already reached after a short wait (see motion.js).
try { mountMotion(document); } catch (err) { console.warn('motion did not start', err); }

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
      getJSON('data/failure_map.json'),
    ]);
    const loss = pickLoss(map);
    return loss === null ? FALLBACK : { ...FALLBACK, lossPct: loss, tempC: COOL_C };
  } catch {
    return FALLBACK;
  }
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
  el.textContent = "This part of the page didn't load. Try refreshing the page.";
}

// A component that is missing or broken must not take the rest of the page down.
// Not built yet (no file): hide its section. Built but broken: say so, so the fault stays visible.
await Promise.all(COMPONENTS.map(async (name) => {
  const el = document.getElementById(name);
  if (!el) return;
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

// The bottom bar is not tied to a section: it adds itself to the page, and a fault there only loses the bar.
import('./dock.js').then((m) => m.mount(document.body, store)).catch((err) => console.error('dock did not load', err));

// The sections were empty when the browser first looked for the #section in the address, so a link
// from another page (or a reload) landed at the top. Go there now that the page is built.
if (location.hash.length > 1) {
  // Sections above the target keep growing as their data arrives, so go there again a few times,
  // unless the reader has started to scroll or type.
  let moved = false;
  for (const ev of ['wheel', 'touchstart', 'keydown', 'pointerdown']) addEventListener(ev, () => { moved = true; }, { once: true, passive: true });
  const go = () => { if (moved) return; try { document.getElementById(decodeURIComponent(location.hash.slice(1)))?.scrollIntoView(); } catch { /* not a valid id */ } };
  go();
  for (const ms of [250, 700, 1500, 2500]) setTimeout(go, ms);
}

const metas = await Promise.all(DATA.map((f) => getJSON(`data/${f}`).then((d) => d.meta).catch(() => null)));
document.getElementById('sample-banner').hidden = !metas.some((m) => m?.fixture);
