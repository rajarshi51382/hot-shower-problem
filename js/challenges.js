// T17 — Challenges: predict, then test.
// Site contract: export mount(element, store). Every answer is computed from
// web/data/failure_map.json and web/data/traces/index.json, never hard-coded,
// so the challenges still work when the real model gives different numbers.

import { findCurve, outcome, snap, step, gridArrives } from './map.js';
import { textFor } from './mechanism.js';

// Switch labels come from mechanism.js so the instructions always match the buttons.
const ALL = textFor('all').label, NA = textFor('na_inactivation').label, K = textFor('k_channels').label;

const MAP_URL = new URL('../data/failure_map.json', import.meta.url);
const TRACE_URL = key => new URL(`../data/traces/${key}.json`, import.meta.url);
const INDEX_URL = new URL('../data/traces/index.json', import.meta.url);

const fmt = (x, d = 1) => (Math.round(x * 10 ** d) / 10 ** d).toFixed(d);
const deg = x => fmt(x, Number.isInteger(x) ? 0 : 1); // 37, not 37.0, in running text
const MECH_NAME = { na_inactivation: 'sodium-channel shut-off', k_channels: 'potassium channels' };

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

/**
 * A prediction step: radio options plus a lock-in button. Calls onLock(choiceId), which
 * returns (or resolves to) the element that keyboard focus should move to, because the
 * button the visitor just pressed goes away.
 */
function predictionStep(question, options, onLock) {
  const name = `pred-${++uid}`;
  const fs = h('fieldset', { class: 'ch-predict' }, h('legend', {}, question));
  let first = null;
  for (const o of options) {
    const input = h('input', { type: 'radio', name, value: o.id });
    first = first || input;
    fs.append(h('label', { class: 'ch-option' }, input, h('span', {}, o.label)));
  }
  const msg = h('p', { class: 'ch-msg', 'aria-live': 'polite' });
  const btn = h('button', {
    type: 'button', class: 'ch-button',
    onclick: () => {
      const picked = fs.querySelector('input:checked');
      if (!picked) { msg.textContent = 'Pick a guess first.'; return; }
      fs.disabled = true; btn.disabled = true; msg.textContent = '';
      return Promise.resolve(onLock(picked.value)).then(target => {
        target?.focus?.();
        btn.remove();
      });
    },
  }, 'Lock in my guess');
  return { node: h('div', {}, fs, btn, msg), first };
}

function card(title, goal) {
  const body = h('div', { class: 'ch-body' });
  const status = h('p', { class: 'ch-status', 'aria-live': 'polite', tabindex: '-1' });
  const node = h('section', { class: 'ch-card' },
    h('h3', { class: 'ch-title' }, title), h('p', { class: 'ch-goal' }, goal), body, status);
  return { node, body, status };
}

function solved(c, html) {
  c.node.classList.add('is-solved');
  c.status.replaceChildren(h('strong', {}, 'Solved. '), html);
}

/** What the page is showing now, in words, so a hint in a card makes sense on its own. */
export function nowText(map, index, st) {
  const loss = snap(st.lossPct, index.loss_pct), t = snap(st.tempC, index.temps_c);
  const ok = arrivesAt(map, st.mechanism, st.kBlockPct, loss, t);
  return `Now: ${loss}% of the myelin stripped, ${fmt(t)} °C, potassium block ${st.kBlockPct}%, heat effect "${textFor(st.mechanism).label}".` +
    (ok === true ? ' The signal arrives.' : ok === false ? ' The signal fails.' : '');
}

/**
 * The "now test it" block shown after a guess is locked: the instruction, the current
 * setting, buttons for the controls this challenge needs (so the hint and the control are
 * on screen together) and a link to the full controls. tools: [{ label, patch(state) }].
 */
function tryBlock(map, index, store, text, tools, link) {
  const say = h('p', { class: 'ch-say', tabindex: '-1' }, text);
  const now = h('p', { class: 'ch-now' });
  const bar = h('div', { class: 'ch-tools' });
  for (const t of tools) {
    bar.append(h('button', { type: 'button', class: 'ch-tool', onclick: () => store.set(t.patch(store.get())) }, t.label));
  }
  const more = h('p', { class: 'ch-more' }, 'These buttons move the same controls as ', h('a', { href: link.href }, link.text), '.');
  const refresh = () => { now.textContent = nowText(map, index, store.get()); };
  refresh();
  return { node: h('div', { class: 'ch-try' }, say, now, bar, more), focus: say, refresh };
}

const sorted = xs => [...xs].sort((a, b) => a - b);
const CONTROLS = { href: '#controls', text: 'the sliders further up the page' };

// ---------- challenges ----------

function oneDegree(map, index, store, auto) {
  const c = card('One degree', 'Find a nerve whose signal arrives at 37 °C but fails at 38 °C.');
  const bins = lossBins(index.loss_pct);
  const mech = 'all', k = Math.min(...index.k_block_pct);
  const lo = snap(37, index.temps_c), hi = snap(38, index.temps_c);
  const losses = sorted(index.loss_pct);
  let guess = null, done = false, block = null;
  const seen = new Map(); // loss -> which of the two temperatures the visitor has looked at
  c.body.append(predictionStep('How much myelin do you think must be stripped from each damaged segment?', bins, async id => {
    await ensureTraces(map, index.loss_pct.map(l => traceKey(mech, k, l)));
    guess = bins.find(b => b.id === id);
    block = tryBlock(map, index, store,
      `Now test it: change the myelin stripped, and look at each nerve at 37 °C and at 38 °C. Keep the heat effect on "${ALL}" and potassium block at its lowest.`,
      [
        { label: 'Less myelin stripped', patch: st => ({ lossPct: step(st.lossPct, losses, -1) }) },
        { label: 'More myelin stripped', patch: st => ({ lossPct: step(st.lossPct, losses, 1) }) },
        { label: `Set ${deg(lo)} °C`, patch: () => ({ tempC: lo }) },
        { label: `Set ${deg(hi)} °C`, patch: () => ({ tempC: hi }) },
      ], CONTROLS);
    c.body.append(block.node);
    check();
    return block.focus;
  }).node);
  const check = () => {
    if (!guess) return;
    block?.refresh();
    if (done) return;
    const st = store.get();
    const loss = snap(st.lossPct, index.loss_pct), t = snap(st.tempC, index.temps_c);
    const good = oneDegreeLosses(map, index, mech, k);
    if (!good.length) {
      c.status.textContent = 'None of the myelin-loss values we tested arrives at 37 °C and fails at 38 °C.';
      done = true; return;
    }
    if (st.mechanism !== mech || st.kBlockPct !== k) {
      c.status.textContent = `Set the heat effect to "${ALL}" and potassium block to its lowest to test this one.`;
      return;
    }
    if (!seen.has(loss)) seen.set(loss, new Set());
    // A setting put there by another card's "Lock in my guess" is not the visitor testing this one.
    if (!auto.on && (t === lo || t === hi)) seen.get(loss).add(t);
    if (good.includes(loss)) {
      // Solved only once the visitor has looked at this nerve at both temperatures:
      // the page can open on a nerve that already fits, and a guess alone is not a test.
      if (seen.get(loss).has(lo) && seen.get(loss).has(hi)) {
        done = true;
        const hit = guess.values.some(v => good.includes(v));
        solved(c, document.createTextNode(
          `With ${loss}% of the myelin stripped from each damaged segment, the signal arrives at 37 °C and fails at 38 °C. ` +
          `In these model results that happens at ${good.join('%, ')}%. Your guess, "${guess.label}", was ${hit ? 'right' : 'not quite right'}. ` +
          'Why: losing myelin uses up the nerve\'s safety margin, so in this model, one degree of warming can be enough to stop the signal.'));
        return;
      }
      c.status.textContent = t === lo ? `At ${loss}% stripped the signal arrives at 37 °C. Now warm this nerve to 38 °C.`
        : t === hi ? `At ${loss}% stripped the signal fails at 38 °C. Now check this nerve at 37 °C.`
          : `You are close at ${loss}% stripped. Check this nerve at 37 °C and at 38 °C.`;
      return;
    }
    const at37 = arrivesAt(map, mech, k, loss, lo), at38 = arrivesAt(map, mech, k, loss, hi);
    c.status.textContent = at37 === false ? `At ${loss}% stripped the signal already fails at 37 °C. Try less damage.`
      : at37 === true && at38 === true ? `At ${loss}% stripped the signal still arrives at 38 °C. Try more damage.`
        : at37 === true && at38 === false ? `At ${loss}% stripped the signal already fails below 37 °C, before it briefly returns. Try less damage.`
          : `There is no result for ${loss}% stripped. Try another amount of damage.`;
  };
  return { node: c.node, update: check };
}

function rescue(map, index, store, auto) {
  const c = card('Rescue a failing nerve', 'Find out what brings a failing signal back.');
  const choices = [
    { id: 'cooling', label: 'Cooling it down' },
    { id: 'block', label: 'Blocking some potassium channels' },
    { id: 'both', label: 'Both work' },
    { id: 'neither', label: 'Neither works' },
  ];
  const label = id => choices.find(x => x.id === id).label;
  const WHY = { cooling: 'Cooling makes each signal last longer, which helps it cross the damaged stretch.',
    block: 'Blocking some potassium channels also makes the signal last longer. This is a share of channels, not a drug dose. How much it helps is uncertain in this model: with some other plausible settings (a leakier node), blocking potassium channels did not move the failure temperature at all in our checks. Do not read this as evidence that a drug would help.' };
  const temps = sorted(index.temps_c), blocks = sorted(index.k_block_pct);
  let start = null, opts = null, truth = null, guess = null, done = false, block = null;
  const got = { cooling: false, block: false };

  const begin = async () => {
    btn.disabled = true;
    c.status.textContent = 'Loading…';
    // Load the traces for the likely starting nerve at every potassium block, then pick for real.
    const cand = rescueCandidates(map, index)[0];
    if (cand != null) await ensureTraces(map, index.k_block_pct.map(k => traceKey('all', k, cand)));
    start = rescueStart(map, index);
    if (start && start.lossPct !== cand) await ensureTraces(map, index.k_block_pct.map(k => traceKey('all', k, start.lossPct)));
    if (!start) {
      c.status.textContent = 'These results have no failing nerve to start from, so this challenge is not available.';
      c.status.focus?.(); btn.remove();
      return;
    }
    opts = rescueOptions(map, index, start);
    truth = opts.cooling && opts.block ? 'both' : opts.cooling ? 'cooling' : opts.block ? 'block' : 'neither';
    const home = () => ({ lossPct: start.lossPct, tempC: start.tempC, kBlockPct: start.kBlockPct, mechanism: start.mechanism });
    const step2 = predictionStep(
      `A nerve with ${start.lossPct}% of the myelin stripped from each damaged segment fails at ${fmt(start.tempC)} °C. What will bring the signal back?`,
      choices, id => {
        guess = id;
        auto.set(home());
        if (truth === 'neither') {
          done = true;
          solved(c, document.createTextNode(
            `You guessed "${label(guess)}". In these model results neither works: the signal still fails when cooled to ${fmt(Math.min(...index.temps_c))} °C, ` +
            `and with every potassium block we tested at ${fmt(start.tempC)} °C. Some nerves are too damaged for either rescue in this model.`));
          return c.status;
        }
        block = tryBlock(map, index, store, truth === 'both'
          ? 'We have set the page to that nerve for you. Now find both ways: lower the temperature, and separately keep the temperature and raise the potassium block.'
          : 'We have set the page to that nerve for you. Now try lowering the temperature, and try keeping the temperature and raising the potassium block.',
        [
          { label: 'Cooler', patch: st => ({ tempC: step(st.tempC, temps, -1) }) },
          { label: 'Warmer', patch: st => ({ tempC: step(st.tempC, temps, 1) }) },
          { label: 'Less potassium block', patch: st => ({ kBlockPct: step(st.kBlockPct, blocks, -1) }) },
          { label: 'More potassium block', patch: st => ({ kBlockPct: step(st.kBlockPct, blocks, 1) }) },
          { label: 'Back to the failing nerve', patch: home },
        ], CONTROLS);
        c.body.append(block.node);
        check();
        return block.focus;
      });
    c.body.append(step2.node);
    // The new question is announced through the live status, and focus moves to it,
    // because the button that was pressed is about to go away.
    c.status.textContent = 'A failing nerve is ready. Make your guess above.';
    step2.first?.focus?.();
    btn.remove();
  };
  const btn = h('button', { type: 'button', class: 'ch-button', onclick: begin }, 'Show me a failing nerve');
  c.body.append(btn);

  const check = () => {
    if (!guess) return;
    block?.refresh();
    if (done) return;
    const st = store.get();
    const loss = snap(st.lossPct, index.loss_pct), t = snap(st.tempC, index.temps_c);
    if (loss !== start.lossPct || st.mechanism !== start.mechanism) {
      c.status.textContent = `Keep the myelin stripped at ${start.lossPct}% and the heat effect on "${ALL}".`;
      return;
    }
    const ok = arrivesAt(map, st.mechanism, st.kBlockPct, loss, t);
    if (ok && st.kBlockPct === start.kBlockPct && t < start.tempC) got.cooling = true;
    if (ok && st.kBlockPct > start.kBlockPct && t >= start.tempC) got.block = true;
    const need = ['cooling', 'block'].filter(k => opts[k]);
    if (need.every(k => got[k])) {
      done = true;
      const ways = need.map(k => (k === 'cooling' ? 'cooling' : 'blocking potassium channels')).join(' and ');
      const only = need.length === 1 ? ` In these results that is the only way that works; ${need[0] === 'cooling' ? 'potassium block' : 'cooling'} alone does not.` : '';
      solved(c, document.createTextNode(
        `In this model, you brought the signal back by ${ways}.${only} You guessed "${label(guess)}"; the model results say "${label(truth)}". ` +
        `Why, in this model: ${need.map(k => WHY[k]).join(' ')}`));
      return;
    }
    const left = need.filter(k => !got[k]).map(k => (k === 'cooling' ? 'cooling (lower the temperature)' : `potassium block (keep at least ${fmt(start.tempC)} °C)`));
    c.status.textContent = `${ok ? 'The signal arrives.' : 'The signal fails.'} Still to find: ${left.join(' and ')}.`;
  };
  return { node: c.node, update: check };
}

function whichEffect(map, index, store, auto) {
  const c = card('Which heat effect matters more?',
    'This model lets you separate two heat effects that always happen together in a real nerve. Guess, then test each one on its own.');
  const mechs = index.mechanisms.filter(m => m === 'na_inactivation' || m === 'k_channels');
  if (mechs.length < 2) {
    c.status.textContent = 'These results do not separate the two heat effects, so this challenge is not available.';
    return { node: c.node, update: () => {} };
  }
  const choices = [
    { id: 'na_inactivation', label: 'Heat speeding up sodium-channel shut-off, on its own, stops the signal at a lower temperature' },
    { id: 'k_channels', label: 'Heat speeding up potassium channels, on its own, stops it at a lower temperature' },
    { id: 'same', label: 'About the same' },
  ];
  const GUESS = { na_inactivation: 'sodium-channel shut-off', k_channels: 'potassium channels', same: 'about the same' };
  const { t_min_c: tMin, t_max_c: tMax } = map.meta;
  let guess = null, nerve = null, done = false, block = null;
  const seen = new Set();
  c.body.append(predictionStep('Take one damaged nerve. Which single heat effect stops its signal at a lower temperature?', choices, id => {
    // The guess is marked against one nerve, fixed here, whatever the sliders do afterwards.
    const st = store.get(), k = st.kBlockPct, cur = snap(st.lossPct, index.loss_pct);
    const loss = answerableLoss(map, index, k, cur, PIVOT_C);
    if (loss == null) {
      done = true;
      c.status.textContent = `With ${k}% potassium block, these results have no tested nerve where the two heat effects can be compared inside the tested range (${deg(tMin)} to ${deg(tMax)} °C) and that still conducts at ${PIVOT_C} °C, so this challenge cannot be answered.`;
      return c.status;
    }
    guess = id; nerve = { loss, k };
    const here = compareMechanisms(map, k, cur);
    const moved = loss === cur ? ''
      : here && !here.undecided
        ? `With ${cur}% of the myelin stripped, the signal already fails at or below ${PIVOT_C} °C with at least one heat effect on its own. The single-effect runs hold the other parts at their ${PIVOT_C} °C values, so for that nerve "fails at a lower temperature" would describe cooling, not warming. We have moved the myelin stripped to ${loss}%, the nearest tested nerve that can answer the question. `
        : `With ${cur}% of the myelin stripped, neither heat effect on its own gives a failure temperature inside the tested range (${deg(tMin)} to ${deg(tMax)} °C), so that nerve cannot answer the question. We have moved the myelin stripped to ${loss}%, the nearest tested nerve that can. `;
    if (loss !== cur) auto.set({ lossPct: loss });
    const on = m => ({ label: `Heat on: ${textFor(m).label}`, patch: () => ({ mechanism: m, lossPct: loss, kBlockPct: k }) });
    block = tryBlock(map, index, store,
      `${moved}Your guess is for the nerve with ${loss}% of the myelin stripped from each damaged segment and ${k}% potassium block. ` +
      `Now try both "${NA}" and "${K}" on that nerve, and watch where the map line moves.`,
      [on('na_inactivation'), on('k_channels'), on('all')],
      { href: '#mechanism', text: 'the "Which heat effect?" switch further up the page' });
    c.body.append(block.node);
    check();
    return block.focus;
  }).node);
  const check = () => {
    if (!guess) return;
    block?.refresh();
    if (done) return;
    const st = store.get();
    if (snap(st.lossPct, index.loss_pct) !== nerve.loss || st.kBlockPct !== nerve.k) {
      c.status.textContent = `Set the myelin stripped back to ${nerve.loss}% and the potassium block to ${nerve.k}% to test this one. The buttons here do that for you.`;
      return;
    }
    if (mechs.includes(st.mechanism)) seen.add(st.mechanism);
    if (seen.size < 2) {
      c.status.textContent = `Seen so far: ${[...seen].map(m => MECH_NAME[m]).join(', ') || 'none'}. Try both.`;
      return;
    }
    const r = compareMechanisms(map, nerve.k, nerve.loss);
    done = true;
    const desc = e => (e.bound === 'above' ? `still arrives at ${fmt(e.tempC)} °C, the hottest tested`
      : e.bound === 'below' ? `already fails at ${fmt(e.tempC)} °C, the coolest tested` : `fails at ${fmt(e.tempC)} °C`);
    const verdict = r.winner === 'same' ? 'the two are about the same for this nerve'
      : `heat on ${MECH_NAME[r.winner]}, on its own, stops this nerve's signal at a lower temperature`;
    solved(c, document.createTextNode(
      `When heat acts only on sodium-channel shut-off, the nerve with ${nerve.loss}% stripped ${desc(r.na)}; when it acts only on potassium channels, it ${desc(r.k)}. So ${verdict}. ` +
      `You guessed "${GUESS[guess]}", which was ${guess === r.winner ? 'right' : 'not what this model shows'}. ` +
      'This is one model\'s answer with these settings, not a settled fact. A gap of a few tenths of a degree is too small to rely on. The comparison only means something for nerves that still conduct at 37 °C, because each single-effect run holds the other parts at their 37 °C values. Our model does not settle which effect matters more.'));
  };
  return { node: c.node, update: check };
}

// ---------- component ----------

export async function mount(element, store) {
  element.classList.add('challenges');
  element.replaceChildren(h('h2', { class: 'ch-heading' }, 'Challenges: predict, then test'));
  let map, index;
  try {
    [map, index] = await Promise.all([MAP_URL, INDEX_URL].map(u =>
      fetch(u).then(r => { if (!r.ok) throw new Error(r.status); return r.json(); })));
  } catch (err) {
    element.append(h('p', {}, 'The challenges could not be loaded.'));
    console.error('challenges.js: data load failed', err);
    return () => {};
  }
  if (map.meta?.fixture || index.meta?.fixture) {
    element.append(h('p', { class: 'ch-sample' }, 'Sample data: these answers come from made-up numbers, not model results.'));
  }
  element.append(h('p', { class: 'ch-intro' }, 'Make a guess first. Then test it with the buttons that appear in each card, or with the controls further up the page. The answers come from the model results, so they may surprise you.'));
  const list = h('div', { class: 'ch-list' });
  element.append(list);
  map = withTraces(map);
  // Lock-time changes made by a card itself go through auto.set, so other cards can tell them from the visitor's own.
  const auto = { on: false, set(patch) { auto.on = true; try { store.set(patch); } finally { auto.on = false; } } };
  const items = [oneDegree, rescue, whichEffect].map(f => f(map, index, store, auto));
  for (const it of items) list.append(it.node);
  const update = () => items.forEach(it => it.update());
  return store.subscribe(update);
}
