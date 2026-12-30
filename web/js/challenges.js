// T17 — Challenges: predict, then test.
// Site contract: export mount(element, store). Every answer is computed from
// web/data/failure_map.json and web/data/traces/index.json, never hard-coded,
// so the challenges still work when the real model gives different numbers.

import { findCurve, outcome, snap, gridArrives } from './map.js';
import { textFor } from './mechanism.js';
import { getJSON } from './data.js';

// Switch labels come from mechanism.js so the instructions always match the buttons.
const ALL = textFor('all').label, NA = textFor('na_inactivation').label, K = textFor('k_channels').label;

const MAP_URL = new URL('../data/failure_map.json', import.meta.url);
const TRACE_URL = key => new URL(`../data/traces/${key}.json`, import.meta.url);
const INDEX_URL = new URL('../data/traces/index.json', import.meta.url);

const fmt = (x, d = 1) => (Math.round(x * 10 ** d) / 10 ** d).toFixed(d);
const MECH_NAME = { na_inactivation: 'sodium channels shutting off', k_channels: 'potassium channels' };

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

/**
 * Myelin-loss values whose nerve arrives at lowC but fails at highC. A nerve that has
 * already failed at a cooler tested temperature and only briefly returns at lowC does not
 * count: for that nerve, one degree of warming is not what stopped the signal.
 */
export function oneDegreeLosses(map, index, mechanism, kBlockPct, lowC = 37, highC = 38) {
  const lo = snap(lowC, index.temps_c), hi = snap(highC, index.temps_c);
  return index.loss_pct.filter(l =>
    arrivesAt(map, mechanism, kBlockPct, l, lo) === true &&
    arrivesAt(map, mechanism, kBlockPct, l, hi) === false &&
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
 * Which single heat effect makes the nerve fail at a lower temperature?
 * When both results are out of range on the same side (both still arrive at the hottest
 * tested temperature, or both already fail at the coolest), the model cannot tell them
 * apart: that is "undecided" (winner null), not "the same".
 */
export function compareMechanisms(map, kBlockPct, lossPct, tie = 0.2) {
  const na = effectiveFailure(map, 'na_inactivation', kBlockPct, lossPct);
  const k = effectiveFailure(map, 'k_channels', kBlockPct, lossPct);
  if (!na || !k || na.tempC == null || k.tempC == null) return null;
  const diff = k.tempC - na.tempC;
  if (na.bound && na.bound === k.bound) return { winner: null, undecided: true, na, k, diff };
  // A tie needs two exact failure temperatures; a bound only says "at least this far".
  const winner = !na.bound && !k.bound && Math.abs(diff) < tie ? 'same'
    : diff > 0 ? 'na_inactivation' : 'k_channels';
  return { winner, undecided: false, na, k, diff };
}

/** The tested loss nearest to lossPct where the two single heat effects can be compared, or null. */
export const PIVOT_C = 37;
export function answerableLoss(map, index, kBlockPct, lossPct, aboveC = null) {
  const byDistance = [...index.loss_pct].sort((a, b) => Math.abs(a - lossPct) - Math.abs(b - lossPct) || a - b);
  // aboveC: both single-effect failures must lie above it. The single-effect runs hold the other
  // parts at their 37 °C values, so below 37 °C "fails at a lower temperature" would describe cooling.
  const hit = byDistance.find(l => {
    const r = compareMechanisms(map, kBlockPct, l);
    return r && !r.undecided && (aboveC == null || (r.na.tempC > aboveC && r.k.tempC > aboveC));
  });
  return hit ?? null;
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
  const node = h('section', { class: 'ch-card' },
    h('h3', { class: 'ch-title' }, title), h('p', { class: 'ch-goal' }, goal), body, status);
  return { node, body, status };
}

let onSolved = () => {};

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

/** Show the next instruction (with optional go-to buttons) and move focus to it. */
function tryNext(c, text, ...buttons) {
  const p = h('div', { class: 'ch-try', tabindex: '-1' }, h('p', {}, text));
  if (buttons.length) p.append(h('div', { class: 'ch-goto-row' }, ...buttons));
  c.body.append(p);
  p.focus({ preventScroll: false });
  return p;
}
function solved(c, html) {
  if (!c.node.classList.contains('is-solved')) queueMicrotask(() => onSolved());
  c.node.classList.add('is-solved');
  cancelSay(c);
  hold();
  c.status.replaceChildren(h('strong', {}, 'Solved. '), html);
}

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

function oneDegree(map, index, store, auto) {
  const c = card('One degree', 'Start from an undamaged nerve and add damage until one degree of warming is enough to stop the signal.');
  const hh = healthyHot(map, index);
  const hotText = `${fmtT(hh.hotC)}\u00a0°C${hh.hotC >= 42 ? ', hotter than any fever' : ''}`;
  const choices = [{ id: 'yes', label: 'Yes' }, { id: 'no', label: 'No' }, { id: 'just', label: 'Only just' }];
  let guess = null, done = false;
  const seen = new Map(); // loss -> which of the two temperatures the visitor has looked at since the guess
  c.body.append(predictionStep(`A healthy nerve (${hh.lossPct}% stripped) is warmed to ${hotText}. Does its signal get through?`, choices, async id => {
    await ensureTraces(map, index.loss_pct.map(l => traceKey('all', Math.min(...index.k_block_pct), l)));
    guess = id;
    // Start from an undamaged nerve at 37 °C, so the answer has to be found, not handed over by the story.
    auto.set({ lossPct: Math.min(...index.loss_pct), tempC: snap(37, index.temps_c), kBlockPct: Math.min(...index.k_block_pct), mechanism: 'all' });
    tryNext(c,
      `The nerve is now undamaged, at 37\u00a0°C. Add damage with the "Myelin stripped" slider or the map until the signal still arrives at 37\u00a0°C but fails at 38\u00a0°C. Check each nerve at both temperatures. Keep the heat effect on "${ALL}" and potassium block at "None".`,
      goTo('Go to the myelin slider', byId('ctl-loss')),
      goTo('Go to the temperature slider', byId('ctl-temp')));
    check();
  }));
  /** The reveal for the guess, computed from the same data. */
  const reveal = () => {
    const h0 = healthyHot(map, index);
    if (!h0.answer) return '';
    const right = guess === h0.answer;
    if (h0.answer === 'yes') {
      const lead = right ? 'Right' : guess === 'just' ? 'Close: it does get through' : 'Not quite';
      return `You guessed "${choices.find(x => x.id === guess).label}". ${lead}: an undamaged nerve still conducts at ${fmtT(h0.hotC)}\u00a0°C, ` +
        'the hottest we tested, and at every tested temperature from 37\u00a0°C up. Its safety margin is that big. ';
    }
    return `You guessed "${choices.find(x => x.id === guess).label}". In this data an undamaged nerve already fails at ${fmtT(h0.failC)}\u00a0°C, so the answer is no${right ? ', as you said' : ''}. `;
  };
  const check = () => {
    if (!guess || done) return;
    const st = store.get();
    const mech = 'all', k = Math.min(...index.k_block_pct);
    const lo = snap(37, index.temps_c), hi = snap(38, index.temps_c);
    const loss = snap(st.lossPct, index.loss_pct), t = snap(st.tempC, index.temps_c);
    const good = oneDegreeLosses(map, index, mech, k);
    if (!good.length) {
      say(c, 'None of the myelin-loss values we tested arrives at 37\u00a0°C and fails at 38\u00a0°C. That is a result too: the switch from arriving to failing happens between the values we tested.');
      done = true; return;
    }
    if (st.mechanism !== mech || st.kBlockPct !== k) {
      say(c, `Set the heat effect to "${ALL}" and potassium block to its lowest to test this one.`);
      return;
    }
    if (!seen.has(loss)) seen.set(loss, new Set());
    // A setting put there by a card's own "Lock in my guess" is not the visitor testing this one.
    if (!auto.on && (t === lo || t === hi)) seen.get(loss).add(t);
    if (good.includes(loss)) {
      // Solved only once the visitor has looked at this nerve at both temperatures: finding the
      // right amount of damage without warming it is not a test of "one degree".
      if (seen.get(loss).has(lo) && seen.get(loss).has(hi)) {
        done = true;
        solved(c, document.createTextNode(
          `With ${loss}% of the myelin stripped from each damaged segment, the signal arrives at 37\u00a0°C and fails at 38\u00a0°C. ` +
          `In this data that happens at ${good.join('%, ')}%. ${reveal()}` +
          'Why: losing myelin uses up the nerve\'s safety margin, so in this model, one degree of warming can be enough to stop the signal.'));
        return;
      }
      say(c, t === lo ? `At ${loss}% stripped the signal arrives at 37\u00a0°C. Now warm this nerve to 38\u00a0°C.`
        : t === hi ? `At ${loss}% stripped the signal fails at 38\u00a0°C. Now check this nerve at 37\u00a0°C.`
          : `You are close at ${loss}% stripped. Check this nerve at 37\u00a0°C and at 38\u00a0°C.`);
      return;
    }
    const at37 = arrivesAt(map, mech, k, loss, lo), at38 = arrivesAt(map, mech, k, loss, hi);
    say(c, at37 === false ? `At ${loss}% stripped the signal already fails at 37\u00a0°C. Try less damage.`
      : at37 === true && at38 === true ? `At ${loss}% stripped the signal still arrives at 38\u00a0°C. Try more damage.`
        : at37 === true && at38 === false ? `At ${loss}% stripped the signal already fails below 37\u00a0°C, before it briefly returns. Try less damage.`
          : `The map has no result for ${loss}% stripped. Try another amount of damage.`);
  };
  return { node: c.node, update: check };
}

function rescue(map, index, store, auto) {
  const c = card('Bring a failing signal back', 'A damaged nerve has stopped carrying its signal in the warmth. Find out what lets it through again.');
  const choices = [
    { id: 'cooling', label: 'Cooling it down' },
    { id: 'block', label: 'Blocking some potassium channels' },
    { id: 'both', label: 'Both work' },
    { id: 'neither', label: 'Neither works' },
  ];
  const label = id => choices.find(x => x.id === id).label;
  const WHY = { cooling: 'Cooling makes each signal last longer, which helps it cross the damaged stretch.',
    block: 'Blocking some potassium channels also makes the signal last longer. This is a share of channels, not a drug dose.' };
  let start = null, opts = null, truth = null, guess = null, done = false;
  const got = { cooling: false, block: false };

  const begin = async () => {
    btn.disabled = true;
    say(c, 'Finding a nerve that fails…');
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
        auto.set({ lossPct: start.lossPct, tempC: start.tempC, kBlockPct: start.kBlockPct, mechanism: start.mechanism });
        if (truth === 'neither') {
          done = true;
          solved(c, document.createTextNode(
            `You guessed "${label(guess)}". In this data neither works: the signal still fails when cooled to ${fmt(Math.min(...index.temps_c))}\u00a0°C, ` +
            `and with every potassium block we tested at ${fmt(start.tempC)}\u00a0°C. Some nerves are too damaged for either rescue in this model.`));
          return;
        }
        tryNext(c, truth === 'both'
          ? 'We have set up that nerve for you in the simulator above. Now find both ways: lower the temperature, and separately keep the temperature and raise the potassium block.'
          : 'We have set up that nerve for you in the simulator above. Now try lowering the temperature, and try keeping the temperature and raising the potassium block.',
          goTo('Go to the temperature slider', byId('ctl-temp')),
          goTo('Go to the potassium slider', byId('ctl-k')));
        check();
      });
    c.body.append(step);
    step.querySelector('input')?.focus(); // the button that had focus is gone; keep keyboard users in place
  };
  const btn = h('button', { type: 'button', class: 'ch-button', onclick: begin }, 'Show me a failing nerve');
  c.body.append(btn);

  const check = () => {
    if (!guess || done) return;
    const st = store.get();
    const loss = snap(st.lossPct, index.loss_pct), t = snap(st.tempC, index.temps_c);
    if (loss !== start.lossPct || st.mechanism !== start.mechanism) {
      say(c, `Keep the myelin stripped at ${start.lossPct}% and the heat effect on "${ALL}".`);
      return;
    }
    const ok = arrivesAt(map, st.mechanism, st.kBlockPct, loss, t);
    // A rescue counts only when one thing changed: cooler with the same potassium block, or more block
    // at the very temperature where the nerve failed (a warmer nerve is a different test). A setting put
    // there by another card's "Lock in my guess" is not the visitor's rescue.
    const sameTemp = Math.abs(t - start.tempC) < 1e-9;
    if (!auto.on && ok && st.kBlockPct === start.kBlockPct && t < start.tempC) got.cooling = true;
    if (!auto.on && ok && st.kBlockPct > start.kBlockPct && sameTemp) got.block = true;
    const need = ['cooling', 'block'].filter(k => opts[k]);
    if (need.every(k => got[k])) {
      done = true;
      const ways = need.map(k => (k === 'cooling' ? 'cooling' : 'blocking potassium channels')).join(' and ');
      const only = need.length === 1 ? ` In this data that is the only way that works; ${need[0] === 'cooling' ? 'potassium block' : 'cooling'} alone does not.` : '';
      solved(c, document.createTextNode(
        `You brought the signal back by ${ways}.${only} You guessed "${label(guess)}"; the data says "${label(truth)}". ` +
        `Why: ${need.map(k => WHY[k]).join(' ')}`));
      return;
    }
    const left = need.filter(k => !got[k]).map(k => (k === 'cooling' ? 'cooling (lower the temperature)' : `potassium block (keep the temperature at ${fmt(start.tempC)}\u00a0°C)`));
    say(c, `${ok ? 'The signal arrives.' : 'The signal fails.'} Still to find: ${left.join(' and ')}.`);
  };
  return { node: c.node, update: check };
}

function whichEffect(map, index, store, auto) {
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
  const { t_min_c: tMin, t_max_c: tMax } = map.meta;
  let guess = null, nerve = null, done = false;
  const seen = new Set();
  c.body.append(predictionStep('For your current nerve, which single heat effect makes it fail at a lower temperature?', choices, id => {
    // The guess is marked against one nerve, fixed here, whatever the sliders do afterwards.
    const st = store.get(), k = st.kBlockPct, cur = snap(st.lossPct, index.loss_pct);
    const loss = answerableLoss(map, index, k, cur, PIVOT_C);
    if (loss == null) {
      done = true;
      say(c, `With ${k}% potassium block, these results have no tested nerve where the two heat effects can be compared inside the tested range (${fmtT(tMin)} to ${fmtT(tMax)}\u00a0°C) and that still conducts at ${PIVOT_C}\u00a0°C, so this challenge cannot be answered.`);
      return;
    }
    guess = id; nerve = { loss, k };
    const here = compareMechanisms(map, k, cur);
    const moved = loss === cur ? ''
      : here && !here.undecided
        ? `With ${cur}% of the myelin stripped, the signal already fails at or below ${PIVOT_C}\u00a0°C with at least one heat effect on its own. The single-effect runs hold the other parts at their ${PIVOT_C}\u00a0°C values, so for that nerve "fails at a lower temperature" would describe cooling, not warming. We have moved the myelin stripped to ${loss}%, the nearest tested nerve that can answer the question. `
        : `With ${cur}% of the myelin stripped, neither heat effect on its own gives a failure temperature inside the tested range (${fmtT(tMin)} to ${fmtT(tMax)}\u00a0°C), so that nerve cannot answer the question. We have moved the myelin stripped to ${loss}%, the nearest tested nerve that can. `;
    if (loss !== cur) auto.set({ lossPct: loss });
    tryNext(c, `${moved}Your guess is for the nerve with ${loss}% of the myelin stripped from each damaged segment and ${k}% potassium block. ` +
      `Now try both "${NA}" and "${K}" on the switch for that nerve, and watch where the map line moves.`,
      goTo('Go to the switch', mechRadio));
    check();
  }));
  const check = () => {
    if (!guess || done) return;
    const st = store.get();
    // Both looks must be at the nerve the guess was made for: a look with other damage or
    // another potassium block compares two different nerves.
    if (snap(st.lossPct, index.loss_pct) !== nerve.loss || st.kBlockPct !== nerve.k) {
      say(c, `Set the myelin stripped back to ${nerve.loss}% and the potassium block to ${nerve.k}% to test this one.`);
      return;
    }
    if (!auto.on && mechs.includes(st.mechanism)) seen.add(st.mechanism);
    if (seen.size < 2) {
      say(c, `Seen so far: ${[...seen].map(m => MECH_NAME[m]).join(', ') || 'none'}. Try both.`);
      return;
    }
    const loss = nerve.loss;
    const r = compareMechanisms(map, nerve.k, loss);
    done = true;
    const desc = e => (e.bound === 'above' ? `still arrives at ${fmt(e.tempC)}\u00a0°C, the hottest tested`
      : e.bound === 'below' ? `already fails at ${fmt(e.tempC)}\u00a0°C, the coolest tested` : `fails at ${fmt(e.tempC)}\u00a0°C`);
    const verdict = r.winner === 'same' ? 'in this version of the model, the two are about the same'
      : `in this version of the model, heat on ${MECH_NAME[r.winner]} is worse`;
    solved(c, document.createTextNode(
      `At ${loss}% stripped, with heat on sodium channels shutting off the nerve ${desc(r.na)}; with heat on potassium channels it ${desc(r.k)}. So ${verdict}. ` +
      `You guessed "${choices.find(x => x.id === guess).label}", which was ${guess === r.winner ? 'right' : 'not what this model shows'}. ` +
      'This is not a settled fact: scientists still disagree, and other settings could give a different answer. Try other amounts of damage: the answer can change.'));
  };
  return { node: c.node, update: check };
}

// ---------- component ----------

export async function mount(element, store) {
  element.classList.add('challenges');
  element.replaceChildren(h('h2', { class: 'ch-heading' }, 'Challenges: predict, then test'));
  let map, index;
  try {
    [map, index] = await Promise.all([MAP_URL, INDEX_URL].map(u => getJSON(u)));
  } catch (err) {
    element.append(h('p', {}, 'We couldn\u2019t load the challenges. Check your connection, then refresh the page.'));
    console.error('challenges.js: data load failed', err);
    return () => {};
  }
  if (map.meta?.fixture || index.meta?.fixture) {
    element.append(h('p', { class: 'ch-sample' }, 'Sample data: these answers come from made-up numbers, not model results.'));
  }
  element.append(h('p', { class: 'ch-intro' }, 'Make a guess first. Then use the controls to find out. The answers come from the model results, so they may surprise you.'));
  const progress = h('p', { class: 'ch-progress', 'aria-live': 'polite' }, '0 of 3 solved');
  element.append(progress);
  const list = h('div', { class: 'ch-list' });
  element.append(list);
  map = withTraces(map);
  // Lock-time changes made by a card itself go through auto.set, so the cards can tell them from the visitor's own.
  const auto = { on: false, set(patch) { auto.on = true; try { store.set(patch); } finally { auto.on = false; } } };
  const items = [oneDegree, rescue, whichEffect].map(f => f(map, index, store, auto));
  for (const it of items) list.append(it.node);
  onSolved = () => {
    const n = list.querySelectorAll('.ch-card.is-solved').length, total = items.length;
    progress.textContent = n < total ? `${n} of ${total} solved`
      : `All ${total} solved. You have tested the same idea three ways: losing myelin uses up a nerve's spare push, and warmth can use up the rest. Cooling, or a longer pulse, gives some back.`;
    progress.classList.toggle('is-complete', n === total);
  };
  const update = () => items.forEach(it => it.update());
  const unsubscribe = store.subscribe(update);
  return () => { unsubscribe?.(); stopSpeaking(); };
}
