// Opening story (T16): one made-up person steps into a warm shower and cools down again.
// The example nerve and every "arrives" / "fails" come from data/failure_map.json, through the
// same rules the failure map uses. The picture is only an illustration.
import { findCurve, outcome } from './map.js';

export const COOL_C = 37;
export const WARM_C = 38;
const SETTING = { mechanism: 'all', kBlockPct: 0 };
const LOAD_TIMEOUT_MS = 15000;

// Same wording as docs/copy.md, web/about.html and primer.js; keep them in step. Draft until Raj
// approves it. Source: Smith 1994, p. 229 (reference 6), except the last sentence, our advice.
export const SAFETY = 'Heat can still be dangerous. Symptoms can worsen quickly and severely with warming. A person may need support to prevent drowning in a hot bath, and one fatal scalding in a hot bath has been reported. Do not use heat to test your symptoms.';

export const STEPS = [
  {
    title: 'Before the shower',
    body: 'Maya is a made-up person with multiple sclerosis. A nerve fiber that helps her see has lost some of its myelin, the wrapping that helps signals travel. Today she can see clearly.',
    tempC: COOL_C, water: false,
  },
  {
    title: 'The warm water runs',
    body: 'Maya steps under the warm water. Her nerve is still at its usual temperature and the signal gets through, but in this model it would fail if the nerve warmed by one degree.',
    tempC: COOL_C, water: true,
  },
  {
    title: 'Her sight blurs',
    body: 'Her nerve is now one degree warmer, and its signal no longer gets through. When signals slow down or fail on the way from the eye, sight can blur. Blurred sight is one example: heat affects people with MS in different ways, and some not at all.',
    tempC: WARM_C, water: true,
  },
  {
    title: 'She cools down',
    body: 'Maya turns off the water and rests. Her nerve cools by one degree, and in this model the signal gets through again.',
    tempC: COOL_C, water: false,
  },
  {
    title: 'Her sight clears',
    body: 'It is the same nerve, with the same myelin missing. In this story the heat caused no new damage: the model assumes warming leaves no lasting change, so at the same temperature it gives the same answer. Only the temperature changed. You can now try Maya\'s nerve yourself.',
    tempC: COOL_C, water: false, explore: true,
  },
];

/**
 * The myelin loss for the story: a tested value whose signal arrives at 37 °C and fails at 38 °C.
 * If several qualify, the middle one. null if none does, so the story never makes one up.
 * A nerve that already failed at a cooler temperature (status fails_at_min, or 37 °C lying in a
 * band where the signal gets through again) does not qualify: "she can see clearly" and "cooling
 * brings the signal back" would not be true of it, and the map below would say otherwise.
 */
export function pickLoss(map) {
  const curve = findCurve(map, SETTING.mechanism, SETTING.kBlockPct);
  if (!curve) return null;
  const fits = map.loss_pct.filter((loss) => {
    const cool = outcome(map, curve, loss, COOL_C);
    return cool?.arrives === true && cool.status !== 'fails_at_min' && cool.returnsAbove !== true
      && outcome(map, curve, loss, WARM_C)?.arrives === false;
  });
  return fits.length ? fits[(fits.length - 1) >> 1] : null;
}

export function resultAt(map, loss, tempC) {
  return outcome(map, findCurve(map, SETTING.mechanism, SETTING.kBlockPct), loss, tempC).arrives;
}

function el(tag, attrs = {}, ...children) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
  node.append(...children);
  return node;
}

function picture({ water, arrives }) {
  const drops = water
    ? [0, 1, 2].flatMap((r) => [0, 1, 2, 3].map((c) => `<path class="story-drop" d="M${38 + c * 14 - r * 3} ${46 + r * 24}l-3 12"/>`)).join('')
    : '';
  return `<svg class="story-svg" viewBox="0 0 320 130" aria-hidden="true" focusable="false">
    <path class="story-pipe" d="M14 120V18H60V30"/><path class="story-head" d="M36 40a24 12 0 0 1 48 0z"/>${drops}
    <rect class="story-card" x="130" y="10" width="176" height="110" rx="6"/>
    <g class="story-letters${arrives ? '' : ' is-blurred'}"><text x="218" y="56" font-size="40">E</text><text x="218" y="84" font-size="22">F P</text><text x="218" y="106" font-size="15">T O Z</text></g>
  </svg>`;
}

export async function mount(element, store) {
  const heading = el('h2', { class: 'story-heading' }, 'Step into the shower');
  const safety = el('p', { class: 'story-safety' }, SAFETY);
  const cleanup = () => element.replaceChildren();
  element.replaceChildren(el('div', { class: 'story' }, heading, el('p', {}, 'Loading the story…'), safety));

  let map, loss, isSample;
  try {
    // A stalled request, or a file that parses but has the wrong shape, ends in the message below.
    const res = await fetch('data/failure_map.json', { signal: AbortSignal.timeout(LOAD_TIMEOUT_MS) });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    map = await res.json();
    loss = pickLoss(map);
    isSample = !!map.meta.fixture;
  } catch (err) {
    console.error('story:', err);
    element.replaceChildren(el('div', { class: 'story' }, heading, el('p', {}, 'The story could not be loaded.'), safety));
    return cleanup;
  }

  const sample = isSample
    ? [el('p', { class: 'sample-label' }, 'Sample data: this result is made up, not a model result.')] : [];
  if (loss === null) {
    element.replaceChildren(el('div', { class: 'story' }, heading, ...sample,
      el('p', { class: 'story-none' }, `This story needs a nerve whose signal arrives at ${COOL_C} °C and fails at ${WARM_C} °C. None of the myelin-loss values we tested does this, so there is no story to show. You can still explore the results below.`),
      safety));
    return cleanup;
  }

  let step = 0;
  const count = el('p', { class: 'story-count' });
  const title = el('h3', { class: 'story-title' });
  const body = el('p', { class: 'story-body' });
  const result = el('p', { class: 'story-result' });
  const live = el('div', { class: 'story-live', 'aria-live': 'polite', 'aria-atomic': 'true' }, count, title, body, result);
  // Invisible copies of every step share one grid cell with the live text, so the box is always as
  // tall as the longest step and Back / Next do not move under the visitor's finger.
  const sizers = STEPS.map((s, i) => el('div', { class: 'story-sizer', 'aria-hidden': 'true' },
    el('p', { class: 'story-count' }, `Step ${i + 1} of ${STEPS.length}`), el('p', { class: 'story-title' }, s.title),
    el('p', { class: 'story-body' }, s.body), el('p', { class: 'story-result' }, `Nerve at ${s.tempC} °C: the signal arrives.`)));
  const text = el('div', { class: 'story-text' }, live, ...sizers);
  const scene = el('div', { class: 'story-scene' });
  const about = el('p', { class: 'story-about' },
    `Maya's nerve: ${loss}% of the myelin is stripped from each of three neighboring segments. The model follows one fiber, which stands in for the many fibers of a real nerve. The model fiber is much thicker than the fibers in the nerve of the eye. The temperatures are those of the nerve, not of the water.`);
  const back = el('button', { type: 'button', class: 'story-button' }, 'Back');
  const next = el('button', { type: 'button', class: 'story-button story-button-main' }, 'Next');
  const explore = el('button', { type: 'button', class: 'story-button story-button-main' }, "Try Maya's nerve");
  const done = el('p', { class: 'story-done', role: 'status' });

  function render() {
    const s = STEPS[step];
    const arrives = resultAt(map, loss, s.tempC);
    count.textContent = `Step ${step + 1} of ${STEPS.length}`;
    title.textContent = s.title;
    body.textContent = s.body;
    result.textContent = `Nerve at ${s.tempC} °C: the signal ${arrives ? 'arrives' : 'fails'}.`;
    result.classList.toggle('is-fail', !arrives);
    scene.innerHTML = picture({ water: s.water, arrives });
    // aria-disabled keeps keyboard focus on the button at either end.
    back.setAttribute('aria-disabled', String(step === 0));
    next.setAttribute('aria-disabled', String(step === STEPS.length - 1));
    explore.hidden = !s.explore;
    done.replaceChildren();
  }

  function go(to) {
    if (to < 0 || to >= STEPS.length) return;
    step = to;
    render();
  }

  back.addEventListener('click', () => go(step - 1));
  next.addEventListener('click', () => go(step + 1));
  const target = { ...SETTING, lossPct: loss, tempC: COOL_C };
  explore.addEventListener('click', () => {
    store.set(target);
    done.replaceChildren(
      `The nerve below is now Maya's, at ${COOL_C} °C, with heat acting on everything and no potassium channels blocked. `,
      el('a', { href: '#controls' }, 'Go to the controls'), ' and press “Warm 1 °C” to see what happens.');
  });
  // Once the visitor moves a control, the nerve below is no longer Maya's: take the line down.
  const unsubscribe = store.subscribe((state) => {
    if (Object.keys(target).some((k) => state[k] !== target[k])) done.replaceChildren();
  });

  // Fill the live region before it joins the page, so loading it announces nothing.
  render();
  element.replaceChildren(el('div', { class: 'story' }, heading, ...sample, scene, text,
    el('div', { class: 'story-row', role: 'group', 'aria-label': 'Story steps' }, back, next, explore), done, about, safety));
  return () => { unsubscribe(); cleanup(); };
}
