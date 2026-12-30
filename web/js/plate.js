// The opening sheet's controller. It mounts itself on the header in index.html, never touches the store,
// and owns the hero's whole state: { showing, until, override }. Every frame is drawPlate(state).
//   showing  'cool' | 'warm'   which stored run the sheet states (sentence, numerals, drawing)
//   until    0..1              how much of that run's time window has been written
//   override boolean           the button, not the scroll position, chose `showing`
// Two drivers change the state: the entry sweep (clock, when the sheet first comes on screen) and the two
// temperature buttons. Scrolling does not drive this sheet and it is never pinned: the scroll story above it
// (js/scrollstory.js) is the scroll-driven telling.
// About the buttons: The buttons (.hero-temp) belong to the hero demo that js/story.js runs: story.js labels
// them, keeps aria-pressed, the eye chart, the note and the live sentence. This file only listens to them and
// draws the matching sheet, and presses the matching one when the scroll crosses the cut, so the two never disagree.
// Everything shown is read from the data files; if they do not agree, the sheet makes no claim.
import { pickLoss, COOL_C, WARM_C, resultAt } from './story.js';
import { getJSON } from './data.js';
import { pickRuns, drawPlate, outcomeSentence, summary } from './plate-draw.js';
import { motionAllowed } from './playhead.js';

const CUT = 0.40;          // playhead position of the hard cut from the cool sheet to the warm one
const SCRUB_END = 0.80;    // the warm run is fully written here; the rest of the travel is a hold
const ENTRY_MS = 900;      // entry sweep, linear: the x axis is time
const BUTTON_MS = 700;     // button sweep, linear
const TIMEOUT_MS = 15000;
const NO_FIGURE = 'The opening figure could not be loaded. The model below still works.';
const COUNT_WORDS = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine'];

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const byId = (id) => document.getElementById(id);

function load(url) {
  let timer;
  const late = new Promise((_, reject) => { timer = setTimeout(() => reject(new Error(`${url}: timed out`)), TIMEOUT_MS); });
  return Promise.race([getJSON(url), late]).finally(() => clearTimeout(timer));
}

/** The story's nerve and its two stored runs, or null when the files do not support the claim. */
async function loadNerve() {
  const map = await load('data/failure_map.json');
  const loss = pickLoss(map);
  if (loss === null || loss === undefined) return null;
  const trace = await load(`data/traces/all_k0_l${loss}.json`);
  const runs = pickRuns(trace, COOL_C, WARM_C);
  if (!runs) return null;
  // The drawing must say what the failure map (and so the story) says, and the two sheets must differ.
  if (runs.cool.arrives !== resultAt(map, loss, COOL_C) || runs.warm.arrives !== resultAt(map, loss, WARM_C)) return null;
  if (runs.cool.arrives === runs.warm.arrives) return null;
  return { loss, trace, runs };
}

function checksLine(checks) {
  let counts = checks && checks.meta && checks.meta.counts;
  if (!counts && checks && Array.isArray(checks.checks)) {
    counts = { pass: 0, fail: 0, reported: 0 };
    for (const c of checks.checks) if (c && c.status in counts) counts[c.status] += 1;
  }
  if (!counts) return '';
  const n = (k) => (Number.isFinite(Number(counts[k])) ? Number(counts[k]) : 0);
  return `Release checks: ${n('pass')} pass, ${n('fail')} fail, ${n('reported')} reported.`;
}

function captionText(nerve, showing) {
  const { loss, trace, runs } = nerve;
  const dmg = new Set(trace.damaged_nodes || []);
  let segments = 0;   // a segment is damaged when the nodes at both of its ends are
  for (let i = 0; i + 1 < trace.nodes.length; i++) if (dmg.has(trace.nodes[i]) && dmg.has(trace.nodes[i + 1])) segments += 1;
  const count = COUNT_WORDS[segments] || String(segments);
  const where = segments === 1 ? 'one segment' : `each of ${count} neighboring segments`;
  const base = `The story's nerve: ${loss}% of the myelin is stripped from ${where}. Each row is one node; lines join the stored model voltages.`;
  return showing === 'warm' ? `${base} Dashed grey: the same nerve at ${runs.cool.temp_c}\u00a0°C.` : base;
}

async function mount() {
  const el = {
    run: document.querySelector('.plate-run'), frame: document.querySelector('.plate-frame'),
    svg: byId('plate-svg'), summary: byId('plate-summary'), readout: byId('plate-readout'), temp: byId('plate-temp'),
    outcome: byId('plate-outcome'), caption: byId('plate-caption'), checks: byId('plate-checks'),
    demo: document.querySelector('.plate-run .hero-demo'),
  };
  if (Object.values(el).some((node) => !node)) return;
  const buttons = [...el.demo.querySelectorAll('.hero-temp')];

  // The release-check count stands on its own: it is shown (or left empty) whatever happens to the figure.
  load('data/checks.json').then((checks) => { el.checks.textContent = checksLine(checks); }, () => {});

  let nerve = null;
  try { nerve = await loadNerve(); } catch { nerve = null; }
  if (!nerve) {
    // No claim: no number, no outcome, no button, nothing drawn.
    el.caption.textContent = NO_FIGURE;
    return;
  }
  const { loss, trace, runs } = nerve;

  const state = { showing: 'cool', until: 1, override: false };
  let lastSide = 'cool';   // side of the cut at the previous playhead call; null after the pin was released
  let lastP = 0;
  let raf = 0;             // the one animation loop: runs only during a sweep
  let drawn = '';
  let hadMark = false;
  let landing = 0;
  let playhead = null;
  let entry = false;       // the entry sweep is the running clock (the button's sweep is not cancelled by scrolling)
  const twoColumns = window.matchMedia('(min-width: 900px)');

  const runOf = (side) => (side === 'warm' ? runs.warm : runs.cool);

  function render(land = true) {
    const width = Math.round(el.svg.clientWidth);
    if (!width) return false;
    // Rows as tall as the viewport allows once the words around the figure are counted (more of them in one column).
    const around = twoColumns.matches ? 340 : 560;
    const rowPitch = clamp(Math.floor((window.innerHeight - around) / trace.nodes.length), 20, 30);   // plate-draw uses 16 on phone
    const key = `${state.showing}|${state.until}|${width}|${rowPitch}`;
    if (key === drawn) return false;
    const resized = drawn.split('|').slice(2).join('|') !== `${width}|${rowPitch}`;
    drawn = key;
    const out = drawPlate(trace, runs, { width, rowPitch, lossPct: loss, showing: state.showing, until: state.until });
    el.svg.setAttribute('viewBox', `0 0 ${out.width} ${out.height}`);
    el.svg.setAttribute('height', String(out.height));
    el.svg.innerHTML = out.svg;
    // The ring or cross settles once, when it first appears at the end of a sweep.
    const mark = state.until >= 1;
    if (land && mark && !hadMark && !resized && motionAllowed()) {
      el.svg.classList.add('is-landing');
      clearTimeout(landing);
      landing = setTimeout(() => el.svg.classList.remove('is-landing'), 320);
    } else if (!mark || !land) {
      clearTimeout(landing);
      el.svg.classList.remove('is-landing');
    }
    hadMark = mark;
    return resized;
  }

  // Words and numerals state the outcome of `showing` at once; they never wait for the sweep.
  function renderText(roll) {
    const run = runOf(state.showing);
    el.temp.textContent = run.temp_c.toFixed(1);
    el.outcome.textContent = outcomeSentence(run);
    el.readout.classList.toggle('is-fail', !run.arrives);
    el.caption.textContent = captionText(nerve, state.showing);
    el.temp.classList.remove('is-roll-up', 'is-roll-down');
    if (roll && motionAllowed()) {
      void el.temp.offsetWidth;   // restart the roll
      el.temp.classList.add(state.showing === 'warm' ? 'is-roll-up' : 'is-roll-down');
    }
  }

  function stopClock() {
    if (raf) cancelAnimationFrame(raf);
    raf = 0;
  }

  function sweep(ms) {
    stopClock();
    entry = false;
    const t0 = performance.now();
    state.until = 0;
    render();
    const tick = (now) => {
      state.until = motionAllowed() ? clamp((now - t0) / ms, 0, 1) : 1;   // reduced motion switched on mid-sweep: finish at once
      render();
      raf = state.until < 1 ? requestAnimationFrame(tick) : 0;
    };
    raf = requestAnimationFrame(tick);
  }

  // Scroll driver. p is the playhead, 0..1, while the sheet is pinned.
  function setScroll(p) {
    const side = p < CUT ? 'cool' : 'warm';
    const moved = p !== lastP;
    lastP = p;
    let cut = false;
    if (lastSide === null) {
      // The pin has just come back: keep what is showing; if it is not this side's sheet, the button owns it.
      if (state.showing !== side) state.override = true;
    } else if (side !== lastSide) {
      if (state.showing !== side) { state.showing = side; state.override = false; cut = true; }
    }
    lastSide = side;
    if (!moved && !cut && raf) return;   // the pin switching on does not interrupt a sweep; real scrolling does
    stopClock();
    state.until = (state.showing === 'warm' && side === 'warm' && !state.override)
      ? clamp((p - CUT) / (SCRUB_END - CUT), 0, 1) : 1;
    if (cut) { renderText(true); syncButtons(); }
    render(!cut);   // across the cut nothing tweens but the digits: the mark does not settle in
  }

  // The demo's buttons and the sheet say the same temperature. When the scroll (not a button) changed the sheet,
  // press the matching button so story.js updates its pressed state, eye chart, note and live sentence.
  const sideOf = (button) => (Number(button.dataset.temp) === WARM_C ? 'warm' : 'cool');
  let syncing = false;
  function syncButtons() {
    const want = buttons.find((b) => sideOf(b) === state.showing);
    if (!want || want.disabled || want.getAttribute('aria-pressed') === 'true') return;
    syncing = true;
    try { want.click(); } finally { syncing = false; }
  }

  // The pin was switched off (fit rule, reduced motion): rest on the complete sheet of whatever is showing.
  function settle() {
    lastSide = null;
    if (!motionAllowed()) stopClock();
    if (!raf) { state.until = 1; render(); }
  }

  // Button driver: one of the demo's two temperature buttons was pressed. story.js speaks the live sentence.
  function choose(event) {
    if (syncing) return;   // our own press from syncButtons(): the sheet already shows this side
    const side = sideOf(event.currentTarget);
    if (side === state.showing) return;
    state.showing = side;
    state.override = true;
    renderText(true);
    if (motionAllowed()) sweep(BUTTON_MS);
    else { stopClock(); state.until = 1; render(); }
  }

  // Fit measurement in the tallest state: the warm caption has one more sentence than the cool one.
  function worstCase(measure) {
    const now = el.caption.textContent;
    const tallest = captionText(nerve, 'warm');
    if (now === tallest) return measure();
    el.caption.textContent = tallest;
    const value = measure();
    el.caption.textContent = now;
    return value;
  }

  el.temp.addEventListener('animationend', () => el.temp.classList.remove('is-roll-up', 'is-roll-down'));

  // First paint with data: text, readout and button at the start of the sweep.
  el.summary.textContent = summary(trace, runs, loss);
  renderText(false);
  el.readout.hidden = false;
  el.run.classList.add('plate-on');   // the drawn sheet is now the figure: css/plate.css retires the demo's small strip
  for (const b of buttons) b.addEventListener('click', choose);
  // story.js may enable the buttons after this point: bring them in line with the sheet once it has.
  if (typeof MutationObserver === 'function') new MutationObserver(syncButtons).observe(el.demo, { attributes: true, attributeFilter: ['class'] });
  const atTop = window.scrollY <= 4;
  if (motionAllowed() && atTop && document.visibilityState !== 'hidden') {
    sweep(ENTRY_MS);
    // Any scroll ends the entry sweep on the finished sheet. While the sheet is pinned the playhead does this itself.
    const y0 = window.scrollY;
    const onEntryScroll = () => {
      if (!entry || !raf) { entry = false; window.removeEventListener('scroll', onEntryScroll); return; }
      if (Math.abs(window.scrollY - y0) < 2 || (playhead && playhead.isPinned())) return;
      window.removeEventListener('scroll', onEntryScroll);
      if (raf) { stopClock(); state.until = 1; render(); }
      entry = false;
    };
    entry = true;
    window.addEventListener('scroll', onEntryScroll, { passive: true });
  } else {
    render();
    // Below the scroll story the sheet is off screen at load: it writes itself once, when the reader first reaches it.
    if (motionAllowed() && !atTop && typeof IntersectionObserver === 'function') {
      const seen = new IntersectionObserver((entries) => {
        if (!entries.some((e) => e.isIntersecting)) return;
        seen.disconnect();
        if (motionAllowed() && !state.override && !raf) sweep(ENTRY_MS);
      }, { threshold: 0.35 });
      seen.observe(el.svg);
    }
  }

  const resize = () => { render(); };
  if (typeof ResizeObserver === 'function') new ResizeObserver(resize).observe(el.svg);
  window.addEventListener('resize', resize);
  const onColumns = () => resize();
  if (twoColumns.addEventListener) twoColumns.addEventListener('change', onColumns);
}

mount().catch((err) => { console.warn('plate:', err); });
