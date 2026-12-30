// T17 — Challenges: predict, then test.
// Site contract: export mount(element, store). Every answer is computed from
// web/data/failure_map.json and web/data/traces/index.json, never hard-coded,
// so the challenges still work when the real model gives different numbers.

import { findCurve, outcome, snap, gridArrives } from './map.js';
import { textFor } from './mechanism.js';
import { getJSON } from './data.js';
import { createFiberStrip } from './fiberstrip.js';
import { icon } from './icons.js';

// Switch labels come from mechanism.js so the instructions always match the buttons.
const ALL = textFor('all').label, NA = textFor('na_inactivation').label, K = textFor('k_channels').label;

const MAP_URL = new URL('../data/failure_map.json', import.meta.url);
const TRACE_URL = key => new URL(`../data/traces/${key}.json`, import.meta.url);
const INDEX_URL = new URL('../data/traces/index.json', import.meta.url);

const fmt = (x, d = 1) => (Math.round(x * 10 ** d) / 10 ** d).toFixed(d);
const MECH_NAME = { na_inactivation: 'sodium channels shutting off', k_channels: 'potassium channels' };
/** Body temperature, °C: the single-effect runs hold the other parts at their 37 °C values. */
const COOL = 37;

// ---------- pure helpers (exported for tests) ----------

export const traceKey = (mechanism, kBlockPct, lossPct) => `${mechanism}_k${kBlockPct}_l${lossPct}`;
const tempKey = t => Number(t).toFixed(3);

/** Attach an (initially empty) cache of trace results: key -> Map(temp -> arrives). */
export function withTraces(map) { return { ...map, traces: new Map() }; }

/** Store one trace file's results in the cache. */
export function addTrace(map, key, trace) {
  map.traces.set(key, trace ? new Map(trace.runs.map(r => [tempKey(r.temp_c), r.arrives])) : null);
}

/** True when failure_map.json carries the simulated arrives grid (no trace downloads needed). */
export const hasGrid = map => Array.isArray(map.temps_c) && map.curves?.length > 0 && map.curves.every(c => Array.isArray(c.arrives));

/** Fetch any of these traces that are not cached yet, unless the map has the arrives grid. */
export async function ensureTraces(map, keys) {
  if (hasGrid(map)) return;
  await Promise.all(keys.filter(k => !map.traces.has(k)).map(async k => {
    try {
      const r = await fetch(TRACE_URL(k));
      addTrace(map, k, r.ok ? await r.json() : null);
    } catch { addTrace(map, k, null); }
  }));
}

/**
 * Does the signal arrive for this setting? Real results can fail, briefly recover and fail
 * again above the failure temperature, so the simulated result decides: first the arrives
 * grid in failure_map.json, then a cached trace, then the threshold rule. null if no result.
 */
export function arrivesAt(map, mechanism, kBlockPct, lossPct, tempC) {
  const sim = gridArrives(map, findCurve(map, mechanism, kBlockPct), lossPct, tempC);
  if (sim !== undefined) return sim;
  const tr = map.traces?.get(traceKey(mechanism, kBlockPct, lossPct));
  if (tr && tr.has(tempKey(tempC))) return tr.get(tempKey(tempC));
  const o = outcome(map, findCurve(map, mechanism, kBlockPct), lossPct, tempC);
  return o ? o.arrives : null;
}

/** Myelin-loss values whose nerve arrives at lowC but fails at highC. */
export function oneDegreeLosses(map, index, mechanism, kBlockPct, lowC = 37, highC = 38) {
  const lo = snap(lowC, index.temps_c), hi = snap(highC, index.temps_c);
  return index.loss_pct.filter(l =>
    arrivesAt(map, mechanism, kBlockPct, l, lo) === true &&
    arrivesAt(map, mechanism, kBlockPct, l, hi) === false &&
    // A nerve that already fails somewhere cooler and recovers is not a clean one-degree nerve.
    !index.temps_c.some(t => t < lo && arrivesAt(map, mechanism, kBlockPct, l, t) === false));
}

/** Split the loss range into three labelled bins for a prediction. */
export function lossBins(lossList) {
  const xs = [...lossList].sort((a, b) => a - b);
  const n = xs.length, a = Math.ceil(n / 3), b = Math.ceil(2 * n / 3);
  const groups = [xs.slice(0, a), xs.slice(a, b), xs.slice(b)].filter(g => g.length);
  const names = ['A little', 'A medium amount', 'A lot'];
  return groups.map((g, i) => ({
    id: `bin${i}`, values: g,
    label: `${names[i] || `Group ${i + 1}`} (${g[0]}${g.length > 1 ? `–${g[g.length - 1]}` : ''}%)`,
  }));
}

/** Loss values that have an exact failure temperature, middle one first. */
export function rescueCandidates(map, index, mechanism = 'all') {
  const k0 = Math.min(...index.k_block_pct);
  const curve = findCurve(map, mechanism, k0);
  if (!curve) return [];
  const cands = index.loss_pct.filter(l => {
    const i = map.loss_pct.indexOf(l);
    return i >= 0 && curve.status[i] === 'ok' && curve.failure_temp_c[i] != null;
  });
  const mid = Math.floor((cands.length - 1) / 2);
  return [...cands.slice(mid), ...cands.slice(0, mid).reverse()];
}

/**
 * A failing starting nerve for the rescue challenge: the first candidate loss with a
 * tested temperature at or above its failure temperature where the signal really fails
 * (checked against the trace when cached), at the coolest such temperature.
 */
export function rescueStart(map, index, mechanism = 'all') {
  const k0 = Math.min(...index.k_block_pct);
  const curve = findCurve(map, mechanism, k0);
  if (!curve) return null;
  const temps = [...index.temps_c].sort((a, b) => a - b);
  for (const lossPct of rescueCandidates(map, index, mechanism)) {
    const ft = curve.failure_temp_c[map.loss_pct.indexOf(lossPct)];
    const tempC = temps.find(t => t >= ft && arrivesAt(map, mechanism, k0, lossPct, t) === false);
    if (tempC != null) return { lossPct, tempC, kBlockPct: k0, mechanism, failureTempC: ft };
  }
  return null;
}

/** Which rescues does the data allow from a start? */
export function rescueOptions(map, index, start) {
  const cooling = index.temps_c.some(t => t < start.tempC &&
    arrivesAt(map, start.mechanism, start.kBlockPct, start.lossPct, t) === true);
  const blocks = index.k_block_pct.filter(k => k > start.kBlockPct &&
    arrivesAt(map, start.mechanism, k, start.lossPct, start.tempC) === true);
  return { cooling, block: blocks.length > 0, blocks };
}

/** Effective failure temperature for comparison; bounds stand in for out-of-range results. */
export function effectiveFailure(map, mechanism, kBlockPct, lossPct) {
  const curve = findCurve(map, mechanism, kBlockPct);
  const i = map.loss_pct.indexOf(lossPct);
  if (!curve || i < 0) return null;
  const s = curve.status[i];
  if (s === 'conducts_to_max') return { tempC: map.meta.t_max_c, bound: 'above' };
  if (s === 'fails_at_min') return { tempC: map.meta.t_min_c, bound: 'below' };
  return { tempC: curve.failure_temp_c[i], bound: null };
}

/**
 * The two single heat effects side by side for one nerve: the first tested temperature where
 * their outcomes differ (so the picture shows the difference), else fallbackC.
 */
export function effectsContrast(map, index, kBlockPct, lossPct, fallbackC) {
  const temps = [...index.temps_c].sort((a, b) => a - b);
  const at = t => ({ na: arrivesAt(map, 'na_inactivation', kBlockPct, lossPct, t), k: arrivesAt(map, 'k_channels', kBlockPct, lossPct, t) });
  const t = temps.find(x => { const r = at(x); return r.na != null && r.k != null && r.na !== r.k; }) ?? snap(fallbackC, temps);
  return { tempC: t, ...at(t) };
}

/** Which single heat effect makes the nerve fail at a lower temperature? */
export function compareMechanisms(map, kBlockPct, lossPct, tie = 0.2) {
  const na = effectiveFailure(map, 'na_inactivation', kBlockPct, lossPct);
  const k = effectiveFailure(map, 'k_channels', kBlockPct, lossPct);
  if (!na || !k || na.tempC == null || k.tempC == null) return null;
  const diff = k.tempC - na.tempC;
  // Both past the same end of the tested range: the model cannot say which is worse.
  if (na.bound && na.bound === k.bound) return { winner: null, undecided: true, na, k, diff };
  // A tie needs two exact failure temperatures; a bound only says "at least this far".
  const winner = !na.bound && !k.bound && Math.abs(diff) < tie ? 'same'
    : diff > 0 ? 'na_inactivation' : 'k_channels';
  return { winner, undecided: false, na, k, diff };
}

/** The tested loss nearest lossPct where the two heat effects can be compared (both failures above aboveC, if given). */
export function answerableLoss(map, index, kBlockPct, lossPct, aboveC = null) {
  const byDistance = [...index.loss_pct].sort((a, b) => Math.abs(a - lossPct) - Math.abs(b - lossPct) || a - b);
  // The single-effect runs hold the other parts at their 37 °C values, so below 37 °C
  // "fails at a lower temperature" would describe cooling, not heating.
  const hit = byDistance.find(l => {
    const r = compareMechanisms(map, kBlockPct, l);
    return r && !r.undecided && (aboveC == null || (r.na.tempC > aboveC && r.k.tempC > aboveC));
  });
  return hit ?? null;
}

/**
 * Which rescue, if any, the current setting counts as. A rescue counts only when one thing changed
 * from the failing start: cooler with the same potassium block ('cooling'), or more block at the very
 * temperature where the nerve failed ('block'). A warmer or cooler nerve with more block is a
 * different test, so it counts as neither.
 */
export function rescueCredit(start, kBlockPct, tempC, arrives) {
  if (arrives !== true) return null;
  if (kBlockPct === start.kBlockPct && tempC < start.tempC) return 'cooling';
  if (kBlockPct > start.kBlockPct && Math.abs(tempC - start.tempC) < 1e-9) return 'block';
  return null;
}

/**
 * Which single heat effects the reader has looked at on one nerve. Looking at a nerve with other
 * damage or another potassium block starts again, so the two looks that are compared are always
 * looks at the same nerve.
 */
export function effectLooks() {
  let nerve = null;
  const seen = new Set();
  return {
    seen,
    see(lossPct, kBlockPct, mechanism, counts) {
      const key = `${lossPct}|${kBlockPct}`;
      if (key !== nerve) { nerve = key; seen.clear(); }
      if (counts) seen.add(mechanism);
      return seen;
    },
  };
}

// ---------- DOM helpers ----------

let uid = 0;
function h(tag, attrs = {}, ...kids) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'class') n.className = v;
    else if (k.startsWith('on')) n.addEventListener(k.slice(2), v);
    else if (v !== false && v != null) n.setAttribute(k, v === true ? '' : v);
  }
  for (const c of kids) if (c != null) n.append(c);
  return n;
}

/** A prediction step: radio options plus a lock-in button. Calls onLock(choiceId). */
function predictionStep(question, options, onLock) {
  const name = `pred-${++uid}`;
  const fs = h('fieldset', { class: 'ch-predict' }, h('legend', {}, question));
  for (const o of options) {
    fs.append(h('label', { class: 'ch-option' },
      h('input', { type: 'radio', name, value: o.id }), h('span', {}, o.label)));
  }
  const msg = h('p', { class: 'ch-msg', 'aria-live': 'polite' });
  const btn = h('button', {
    type: 'button', class: 'ch-button',
    onclick: () => {
      const picked = fs.querySelector('input:checked');
      if (!picked) { msg.textContent = 'Pick one of the answers first, then lock it in.'; return; }
      fs.disabled = true; btn.disabled = true; msg.textContent = '';
      onLock(picked.value);
    },
  }, 'Lock in my guess');
  return h('div', {}, fs, btn, msg);
}

function card(title, goal) {
  const body = h('div', { class: 'ch-body' });
  const status = h('p', { class: 'ch-status', 'aria-live': 'polite' });
  const heading = h('h3', { class: 'ch-title' }, title);
  const node = h('section', { class: 'ch-card' }, heading, h('p', { class: 'ch-goal' }, goal), body, status);
  const c = { node, body, status, heading };
  allCards.add(c);
  return c;
}

let onSolved = () => {};

// ---------- cross-talk guard ----------
// Every card listens to the same store. While a card sets up its own nerve (settingUp), no card
// checks, so a setup can never solve or answer for another card. Only the most recently locked card
// (active) may speak or be solved by the reader's changes.
let settingUp = false;
let active = null;
const allCards = new Set();
function setUp(store, values) {
  settingUp = true;
  try { store.set(values); } finally { settingUp = false; }
}
function activate(c) {
  active = c;
  for (const other of allCards) if (other !== c) cancelSay(other);
}
/** True when this card may react to a store change now. */
const listening = c => !settingUp && active === c;

// ---------- announcements ----------
// Status lines are aria-live, and sliders fire one store update per step. say() waits until the
// reader stops for SAY_MS and writes only the last message. While a message is pending, and for
// HOLD_MS after it is written, body[data-ch-speaking] is set so the nerve view can skip its own
// duplicate announcement.
export const SAY_MS = 600, HOLD_MS = 1500;
const pendingCards = new Set();
let holdTimer = null;
function syncFlag() {
  const ds = globalThis.document?.body?.dataset;
  if (!ds) return;
  if (pendingCards.size || holdTimer) ds.chSpeaking = '1'; else delete ds.chSpeaking;
}
function hold() {
  clearTimeout(holdTimer);
  holdTimer = setTimeout(() => { holdTimer = null; syncFlag(); }, HOLD_MS);
  syncFlag();
}
function cancelSay(c) {
  clearTimeout(c.sayTimer);
  c.sayTimer = null; c.pendingText = undefined;
  pendingCards.delete(c);
  syncFlag();
}
/** Write a status line after the reader pauses, and only when it changes, so it is heard once. */
export function say(c, text) {
  if (c.pendingText === text) return;
  cancelSay(c);
  if (c.status.textContent === text) return;
  c.pendingText = text;
  pendingCards.add(c);
  syncFlag();
  c.sayTimer = setTimeout(() => {
    c.sayTimer = null; c.pendingText = undefined;
    pendingCards.delete(c);
    c.status.textContent = text;
    hold();
  }, SAY_MS);
}
/** Stop pending messages and clear the speaking flag (component cleanup). */
export function stopSpeaking() {
  for (const c of [...pendingCards]) cancelSay(c);
  clearTimeout(holdTimer); holdTimer = null;
  syncFlag();
}

/** A button that scrolls a control into view and focuses it. find() returns the element. */
function goTo(text, find) {
  return h('button', {
    type: 'button', class: 'ch-goto',
    onclick: () => {
      const el = find();
      if (!el) return;
      const reduce = globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
      el.scrollIntoView({ block: 'center', behavior: reduce ? 'auto' : 'smooth' });
      el.focus({ preventScroll: true });
    },
  }, text);
}
const byId = id => () => document.getElementById(id);
const mechRadio = () => document.querySelector('#mechanism input[type="radio"]:checked')
  || document.querySelector('#mechanism input[type="radio"]');

/**
 * Show the next instruction (with optional go-to buttons) and move focus to it.
 * text: one paragraph, or a list of paragraphs read in order (empty ones are skipped).
 */
function tryNext(c, text, ...buttons) {
  hold(); // the nerve view stays quiet while focus moves, so this block is heard
  const p = h('div', { class: 'ch-try', tabindex: '-1' }, ...[].concat(text).filter(Boolean).map(t => h('p', {}, t)));
  if (buttons.length) p.append(h('div', { class: 'ch-goto-row' }, ...buttons));
  c.body.append(p);
  p.focus({ preventScroll: false });
  return p;
}
/**
 * Mark a card solved. content: text or nodes. found: up to two end states,
 * [{ arrives, caption }], drawn as small fiber strips with a plain-text caption each.
 */
function solved(c, content, found = []) {
  if (!c.node.classList.contains('is-solved')) {
    queueMicrotask(() => onSolved());
    c.heading.append(' ', h('span', { class: 'ch-badge' }, icon('check'), 'Solved'));
  }
  c.node.classList.add('is-solved');
  cancelSay(c);
  hold();
  c.status.replaceChildren(h('strong', {}, 'Solved. '), ...[].concat(content));
  const shown = found.filter(f => typeof f.arrives === 'boolean');
  if (!shown.length) return;
  const strips = h('div', { class: 'ch-found-strips' });
  for (const f of shown) {
    const fig = h('figure', { class: 'ch-found-item' });
    strips.append(fig);
    createFiberStrip(fig).update({ arrives: f.arrives, animate: false });
    fig.append(h('figcaption', {}, f.caption));
  }
  c.node.querySelector('.ch-found')?.remove();
  c.node.append(h('div', { class: 'ch-found' }, h('p', { class: 'ch-found-title' }, 'What you found'), strips));
}
const word = a => (a ? 'arrives' : 'fails');

/** "a", "a and b", "a, b and c". */
export const andList = xs => (xs.length < 2 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`);

// ---------- challenges ----------

/** Temperatures as data gives them: 45 stays "45", 37.5 stays "37.5". */
const fmtT = x => String(Math.round(x * 10) / 10);

/**
 * Does an undamaged nerve (least loss, no block, every heat effect) get through when hot?
 * Checks every tested temperature from 37 °C up to the hottest, so a fail-then-recover
 * row is not reported as "yes".
 */
export function healthyHot(map, index) {
  const k0 = Math.min(...index.k_block_pct), l0 = Math.min(...index.loss_pct);
  const temps = [...index.temps_c].sort((x, y) => x - y);
  const hot = temps[temps.length - 1];
  const warm = temps.filter(t => t >= snap(37, temps));
  const res = warm.map(t => [t, arrivesAt(map, 'all', k0, l0, t)]);
  if (res.some(([, v]) => v == null)) return { hotC: hot, lossPct: l0, answer: null };
  const firstFail = res.find(([, v]) => v === false);
  return { hotC: hot, lossPct: l0, answer: firstFail ? 'no' : 'yes', failC: firstFail ? firstFail[0] : null };
}

function oneDegree(map, index, store) {
  // The goal asks, it does not tell: the answer to the first guess is read from the data below.
  const c = card('One degree', 'How much heat can a nerve take, and what does damage change? First test a nerve with no damage, then add damage until one degree of warming stops the signal in this model.');
  const hh = healthyHot(map, index);
  const k0 = Math.min(...index.k_block_pct);
  const lo = snap(37, index.temps_c), hi = snap(38, index.temps_c);
  const hotText = `${fmtT(hh.hotC)}\u00a0°C${hh.hotC >= 42 ? ', hotter than a living body can safely reach; only a model can test this' : ''}`;
  const choices = [{ id: 'yes', label: 'Yes' }, { id: 'no', label: 'No' }, { id: 'just', label: 'Only just' }];
  let guess = null, hunting = false, done = false;
  // What the reader has actually seen, per loss: arriving at 37 °C and failing at 38 °C.
  const seen = new Map();
  /** The reveal for the guess, computed from the same data. */
  const reveal = () => {
    const hh = healthyHot(map, index); // recomputed: traces are loaded by now
    if (!hh.answer) return '';
    const said = choices.find(x => x.id === guess).label;
    if (hh.answer === 'yes') {
      const lead = guess === 'yes' ? 'Right' : guess === 'just' ? 'Close: it does get through' : 'Not quite';
      return `You guessed "${said}". ${lead}: an undamaged nerve still conducts at ${fmtT(hh.hotC)}\u00a0°C, ` +
        'the hottest we tested, and at every tested temperature from 37\u00a0°C up. Its safety margin is that big. ' +
        'That is the nerve on its own: a whole body that hot would be in serious danger.';
    }
    return `You guessed "${said}". In this data an undamaged nerve already fails at ${fmtT(hh.failC)}\u00a0°C, so the answer is no${guess === 'no' ? ', as you said' : ''}.`;
  };
  c.body.append(predictionStep(`A healthy nerve (${hh.lossPct}% stripped) is warmed to ${hotText}. Does its signal get through?`, choices, async id => {
    await ensureTraces(map, index.loss_pct.map(l => traceKey('all', k0, l)));
    guess = id;
    activate(c);
    // Part 1: show the baseline right away, at the hottest tested temperature.
    setUp(store, { lossPct: hh.lossPct, tempC: hh.hotC, kBlockPct: k0, mechanism: 'all' });
    // The verdict comes first, in the focused block, so it is read before the next step.
    let part2, first;
    part2 = h('button', {
      type: 'button', class: 'ch-button',
      onclick: () => {
        activate(c);
        part2.disabled = true;
        // Part 2: back to an undamaged nerve at 37 °C, so the tipping point has to be found.
        setUp(store, { lossPct: hh.lossPct, tempC: lo, kBlockPct: k0, mechanism: 'all' });
        hunting = true;
        // Keep the verdict; drop the 45 °C setup line and the used button, so nothing stale stays.
        first.querySelector('.ch-try-setup')?.remove();
        first.querySelector('.ch-goto-row')?.remove();
        tryNext(c,
          `The nerve is undamaged again, at 37\u00a0°C. Add damage with the "Myelin stripped" slider or the map until the signal still arrives at 37\u00a0°C but fails at 38\u00a0°C. Check both temperatures. Keep the heat effect on "${ALL}" and potassium block at "None".`,
          goTo('Go to the myelin slider', byId('ctl-loss')),
          goTo('Go to the temperature slider', byId('ctl-temp')));
      },
    }, 'Now part 2: find the tipping point');
    first = tryNext(c, reveal(), part2);
    first.querySelector('.ch-goto-row').before(h('p', { class: 'ch-try-setup' }, `We set the simulator above to a nerve with no damage at ${fmtT(hh.hotC)}\u00a0°C (see the bar at the bottom of the screen).`));
  }));
  const check = () => {
    if (!guess || !hunting || done || !listening(c)) return;
    const st = store.get();
    const loss = snap(st.lossPct, index.loss_pct), t = snap(st.tempC, index.temps_c);
    const good = oneDegreeLosses(map, index, 'all', k0);
    if (!good.length) {
      say(c, 'None of the myelin-loss values we tested arrives at 37\u00a0°C and fails at 38\u00a0°C. That is a result too: the switch from arriving to failing happens between the values we tested.');
      done = true; return;
    }
    if (st.mechanism !== 'all' || st.kBlockPct !== k0) {
      say(c, `Set the heat effect to "${ALL}" and potassium block to its lowest to test this one.`);
      return;
    }
    if (good.includes(loss)) {
      const s = seen.get(loss) || { a37: false, f38: false };
      if (t === lo) s.a37 = true;
      if (t === hi) s.f38 = true;
      seen.set(loss, s);
      if (s.a37 && s.f38) {
        done = true;
        solved(c,
          `With ${loss}% of the myelin stripped from each damaged segment, the signal arrives at 37\u00a0°C and fails at 38\u00a0°C. ` +
          `In the steps we tested, that happens at ${andList(good.map(l => `${l}%`))}. ` +
          'Why: losing myelin uses up the nerve\'s safety margin, so in this model, one degree of warming can be enough to stop the signal.',
          [{ arrives: arrivesAt(map, 'all', k0, loss, lo), caption: `${loss}% at 37\u00a0°C: ${word(arrivesAt(map, 'all', k0, loss, lo))}` },
            { arrives: arrivesAt(map, 'all', k0, loss, hi), caption: `${loss}% at 38\u00a0°C: ${word(arrivesAt(map, 'all', k0, loss, hi))}` }]);
        return;
      }
      say(c, s.a37
        ? `At ${loss}% stripped the signal arrives at 37\u00a0°C. Now warm it to 38\u00a0°C.`
        : s.f38 ? `At ${loss}% stripped the signal fails at 38\u00a0°C. Now cool it to 37\u00a0°C.`
          : `${loss}% stripped is worth testing. Check it at 37\u00a0°C and at 38\u00a0°C.`);
      return;
    }
    const at37 = arrivesAt(map, 'all', k0, loss, lo);
    say(c, at37
      ? `At ${loss}% stripped the signal still arrives at 38\u00a0°C. Try more damage.`
      : `At ${loss}% stripped the signal already fails at 37\u00a0°C. Try less damage.`);
  };
  return { node: c.node, update: check };
}

/** Challenge 2's prompt after the guess: neutral, whatever the data's answer is. */
export const RESCUE_PROMPT = 'We have set up that nerve for you in the simulator above. Try lowering the temperature, ' +
  'and separately try keeping the temperature and raising the potassium block.';

/**
 * Challenge 2's running status: does the signal arrive, and which ways the reader has found.
 * Never names a way not yet found. mixed: the signal arrives with both changed at once.
 */
export function rescueProgress(ok, got, mixed = false) {
  const found = [got.cooling && 'cooling', got.block && 'potassium block'].filter(Boolean);
  return `${ok ? 'The signal arrives.' : 'The signal fails.'}${mixed ? ' You changed both at once; try one at a time.' : ''} ` +
    `Found so far: ${found.length ? found.join(' and ') : 'nothing yet'}.`;
}

function rescue(map, index, store) {
  // Names the moment, not the remedy: which rescue works is the reader's guess and the data's answer.
  const c = card('Bring a failing signal back', 'This is the model\u2019s version of the moment after a hot shower. A damaged nerve has stopped carrying its signal in the warmth. Find out what lets it through again.');
  const choices = [
    { id: 'cooling', label: 'Cooling it down' },
    { id: 'block', label: 'Blocking some potassium channels' },
    { id: 'both', label: 'Both work' },
    { id: 'neither', label: 'Neither works' },
  ];
  const label = id => choices.find(x => x.id === id).label;
  const WHY = {
    cooling: () => ['Cooling makes each signal last longer, which helps it cross the damaged stretch.'],
    block: () => ['Blocking some potassium channels also makes the signal last longer. This is a share of channels, ' +
      'not a drug dose: in rat fibers, a potassium-channel blocker at clinical doses did not consistently do this (see ',
    h('a', { href: '#evidence' }, 'Published work that limits our story'), ').'],
  };
  let start = null, opts = null, truth = null, guess = null, done = false;
  const got = { cooling: false, block: false };
  let lastFix = null; // the reader's setting that brought the signal back most recently

  const begin = async () => {
    btn.disabled = true;
    say(c, 'Loading the nerve\u2019s results…');
    // Load the traces for the likely starting nerve at every potassium block, then pick for real.
    const cand = rescueCandidates(map, index)[0];
    if (cand != null) await ensureTraces(map, index.k_block_pct.map(k => traceKey('all', k, cand)));
    start = rescueStart(map, index);
    if (start && start.lossPct !== cand) await ensureTraces(map, index.k_block_pct.map(k => traceKey('all', k, start.lossPct)));
    if (!start) { say(c, 'This data has no failing nerve to start from, so this challenge is not available.'); return; }
    opts = rescueOptions(map, index, start);
    truth = opts.cooling && opts.block ? 'both' : opts.cooling ? 'cooling' : opts.block ? 'block' : 'neither';
    say(c, '');
    btn.remove();
    const step = predictionStep(
      `A nerve with ${start.lossPct}% of the myelin stripped from each damaged segment fails at ${fmt(start.tempC)}\u00a0°C. What will bring the signal back?`,
      choices, id => {
        guess = id;
        activate(c);
        setUp(store, { lossPct: start.lossPct, tempC: start.tempC, kBlockPct: start.kBlockPct, mechanism: start.mechanism });
        if (truth === 'neither') {
          done = true;
          const coolest = Math.min(...index.temps_c);
          const cooled = arrivesAt(map, start.mechanism, start.kBlockPct, start.lossPct, coolest);
          solved(c,
            `You guessed "${label(guess)}". In this data neither works: the signal still fails when cooled to ${fmt(coolest)}\u00a0°C, ` +
            `and with every potassium block we tested at ${fmt(start.tempC)}\u00a0°C. Some nerves are too damaged for either rescue in this model.`,
            [startStrip(), { arrives: cooled, caption: `Cooled to ${fmt(coolest)}\u00a0°C: ${word(cooled)}` }]);
          return;
        }
        // The same words whatever the answer, so the prompt does not give it away.
        tryNext(c, RESCUE_PROMPT,
          goTo('Go to the temperature slider', byId('ctl-temp')),
          goTo('Go to the potassium slider', byId('ctl-k')));
        check();
      });
    c.body.append(step);
    step.querySelector('input')?.focus(); // the button that had focus is gone; keep keyboard users in place
  };
  const btn = h('button', { type: 'button', class: 'ch-button', onclick: begin }, 'Show me a failing nerve');
  c.body.append(btn);

  /** The failing start, as a "What you found" strip. */
  const startStrip = () => {
    const a = arrivesAt(map, start.mechanism, start.kBlockPct, start.lossPct, start.tempC);
    return { arrives: a, caption: `Failing: ${start.lossPct}% at ${fmt(start.tempC)}\u00a0°C, no potassium block: ${word(a)}` };
  };
  const check = () => {
    if (!guess || done || !listening(c)) return;
    const st = store.get();
    const loss = snap(st.lossPct, index.loss_pct), t = snap(st.tempC, index.temps_c);
    if (loss !== start.lossPct || st.mechanism !== start.mechanism) {
      say(c, `Keep the myelin stripped at ${start.lossPct}% and the heat effect on "${ALL}".`);
      return;
    }
    const ok = arrivesAt(map, st.mechanism, st.kBlockPct, loss, t);
    const credit = rescueCredit(start, st.kBlockPct, t, ok);
    if (credit) { got[credit] = true; lastFix = { t, k: st.kBlockPct }; }
    const need = ['cooling', 'block'].filter(k => opts[k]);
    if (need.every(k => got[k])) {
      done = true;
      const ways = need.map(k => (k === 'cooling' ? 'cooling' : 'blocking potassium channels')).join(' and ');
      const only = need.length === 1 ? ` In this data that is the only way that works; ${need[0] === 'cooling' ? 'potassium block' : 'cooling'} alone does not.` : '';
      const back = arrivesAt(map, start.mechanism, lastFix.k, start.lossPct, lastFix.t);
      const why = need.flatMap((k, i) => (i ? [' ', ...WHY[k]()] : WHY[k]()));
      solved(c,
        [`You brought the signal back by ${ways}.${only} You guessed "${label(guess)}"; the data says "${label(truth)}". Why: `, ...why],
        [startStrip(),
          { arrives: back, caption: `Brought back: ${start.lossPct}% at ${fmt(lastFix.t)}\u00a0°C, ${lastFix.k > start.kBlockPct ? `${lastFix.k}% potassium block` : 'no potassium block'}: ${word(back)}` }]);
      return;
    }
    // More block at any other temperature, cooler or warmer, is two changes at once.
    say(c, rescueProgress(ok, got, ok && st.kBlockPct > start.kBlockPct && !credit));
  };
  return { node: c.node, update: check };
}

function whichEffect(map, index, store) {
  const c = card('Which heat effect matters more?',
    'Scientists disagree about this. Guess, then flip the "Which heat effect?" switch to check.');
  const mechs = index.mechanisms.filter(m => m === 'na_inactivation' || m === 'k_channels');
  if (mechs.length < 2) {
    say(c, 'This data does not separate the two heat effects, so this challenge is not available.');
    return { node: c.node, update: () => {} };
  }
  const choices = [
    { id: 'na_inactivation', label: 'Sodium gates shutting off sooner' },
    { id: 'k_channels', label: 'Potassium gates opening faster' },
    { id: 'same', label: 'About the same' },
  ];
  let guess = null, done = false;
  const looks = effectLooks(), seen = looks.seen;
  c.body.append(predictionStep('For your current nerve, which single heat effect makes it fail at a lower temperature?', choices, id => {
    guess = id;
    activate(c);
    tryNext(c, `Now try both "${NA}" and "${K}" on the switch, and watch where the map line moves.`,
      goTo('Go to the switch', mechRadio));
    check();
  }));
  const check = () => {
    if (!guess || done || !listening(c)) return;
    const st = store.get();
    // Both looks must be at the same nerve: other damage or another potassium block starts again.
    looks.see(snap(st.lossPct, index.loss_pct), st.kBlockPct, st.mechanism, mechs.includes(st.mechanism));
    if (seen.size < 2) {
      say(c, `Seen so far: ${[...seen].map(m => MECH_NAME[m]).join(', ') || 'none'}. Try both.`);
      return;
    }
    const loss = snap(st.lossPct, index.loss_pct);
    const r = compareMechanisms(map, st.kBlockPct, loss);
    if (!r) { say(c, 'The map has no result for this exact setting. Try another amount of damage.'); return; }
    if (r.undecided || r.na.tempC <= COOL || r.k.tempC <= COOL) {
      const alt = answerableLoss(map, index, st.kBlockPct, loss, COOL);
      say(c, (r.undecided
        ? `At ${loss}% stripped, the model can\u2019t tell the two apart: both ${r.na.bound === 'above' ? 'still arrive at the hottest' : 'already fail at the coolest'} temperature we tested.`
        : `At ${loss}% stripped, the nerve already fails at or below ${COOL}\u00a0°C with one of the effects, so this compares cooling, not heating.`) +
        (alt != null ? ` Try ${alt}% stripped.` : ' Try another amount of damage.'));
      return;
    }
    done = true;
    const desc = e => (e.bound === 'above' ? `still arrives at ${fmt(e.tempC)}\u00a0°C, the hottest tested`
      : e.bound === 'below' ? `already fails at ${fmt(e.tempC)}\u00a0°C, the coolest tested` : `fails at ${fmt(e.tempC)}\u00a0°C`);
    const verdict = r.winner === 'same' ? 'in this version of the model, the two are about the same'
      : `in this version of the model, heat on ${MECH_NAME[r.winner]} is worse`;
    const vs = effectsContrast(map, index, st.kBlockPct, loss, st.tempC);
    solved(c, (
      `At ${loss}% stripped, with heat on sodium channels shutting off the nerve ${desc(r.na)}; with heat on potassium channels it ${desc(r.k)}. So ${verdict}. ` +
      `You guessed "${choices.find(x => x.id === guess).label}", which was ${guess === r.winner ? 'right' : 'not what this model shows'}. ` +
      'This is not a settled fact: scientists still disagree, and other settings could give a different answer. Try other amounts of damage: the answer can change.'),
    [{ arrives: vs.na, caption: `Heat on sodium channels only, ${loss}% at ${fmtT(vs.tempC)}\u00a0°C: ${word(vs.na)}` },
      { arrives: vs.k, caption: `Heat on potassium channels only, ${loss}% at ${fmtT(vs.tempC)}\u00a0°C: ${word(vs.k)}` }]);
  };
  return { node: c.node, update: check };
}

// ---------- component ----------

/** The reader's stake first, then the instruction. */
export const IMPACT = 'Guessing first is the quickest way to see why warmth can switch symptoms on, and off again, for some people with MS.';
export const INTRO = 'Make a guess, then use the controls to find out. The answers come from the model results, so they may surprise you.';
export const ERROR_TEXT = 'We couldn\u2019t load the challenges. Try again. If that doesn\u2019t help, check your connection.';

export async function mount(element, store) {
  element.classList.add('challenges');
  let cleanup = () => {};
  /** Build the section. A failed load keeps the heading and offers a retry that fetches again. */
  const build = async () => {
    const heading = h('h2', { class: 'ch-heading', tabindex: '-1' }, 'Challenges: predict, then test');
    element.replaceChildren(heading);
    let map, index;
    try {
      [map, index] = await Promise.all([MAP_URL, INDEX_URL].map(u => getJSON(u)));
    } catch (err) {
      const retry = h('button', {
        type: 'button', class: 'ch-button ch-retry',
        onclick: async () => {
          retry.disabled = true;
          const ok = await build();
          // The old button is gone: keep keyboard users in the section.
          (ok ? element.querySelector('.ch-heading') : element.querySelector('.ch-retry'))?.focus();
        },
      }, 'Try again');
      element.append(h('p', { class: 'ch-error', role: 'alert' }, ERROR_TEXT), retry);
      console.error('challenges.js: data load failed', err);
      return false;
    }
    if (map.meta?.fixture || index.meta?.fixture) {
      element.append(h('p', { class: 'ch-sample' }, 'Sample data: these answers come from made-up numbers, not model results.'));
    }
    element.append(h('p', { class: 'ch-intro' }, h('span', { class: 'ch-impact' }, IMPACT), ' ', INTRO));
    const pips = h('span', { class: 'ch-pips', 'aria-hidden': 'true' });
    const progressText = h('span', { class: 'ch-progress-text' }, '0 of 3 solved');
    const progress = h('p', { class: 'ch-progress', 'aria-live': 'polite' }, pips, progressText);
    element.append(progress);
    const list = h('div', { class: 'ch-list' });
    element.append(list);
    map = withTraces(map);
    const items = [oneDegree, rescue, whichEffect].map(f => f(map, index, store));
    for (const [i, it] of items.entries()) {
      // "Challenge 1 of 3" above each title: the reader always knows how far along they are.
      it.node.prepend(h('p', { class: 'ch-num' }, `Challenge ${i + 1} of ${items.length}`));
      list.append(it.node);
    }
    // What next: the last thing in the section hands the reader on.
    element.append(h('p', { class: 'ch-next-row' },
      h('a', { class: 'ch-next', href: '#mechanism' }, 'Next: which heat effect?', icon('arrow-down'))));
    const drawPips = n => pips.replaceChildren(...items.map((_, i) => h('span', { class: i < n ? 'ch-pip is-on' : 'ch-pip' })));
    drawPips(0);
    progressText.textContent = `0 of ${items.length} solved`;
    onSolved = () => {
      const n = list.querySelectorAll('.ch-card.is-solved').length, total = items.length;
      drawPips(n);
      progressText.textContent = n < total ? `${n} of ${total} solved`
        : `All ${total} solved. You have tested the same idea three ways: losing myelin uses up a nerve's spare push, and warmth can use up the rest. Cooling, or a longer pulse, gives some back.`;
      progress.classList.toggle('is-complete', n === total);
    };
    const update = () => items.forEach(it => it.update());
    const unsubscribe = store.subscribe(update);
    cleanup = () => { unsubscribe?.(); stopSpeaking(); allCards.clear(); active = null; settingUp = false; };
    return true;
  };
  await build();
  return () => cleanup();
}
