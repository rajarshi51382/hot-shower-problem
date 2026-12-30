// Opening story (T16): one made-up person steps into a warm shower and cools down again.
// The example nerve and every "arrives" / "fails" come from data/failure_map.json, through the
// same rules the failure map uses. The picture is only an illustration.
import { findCurve, outcome } from './map.js';
import { createFiberStrip } from './fiberstrip.js';
import { getJSON } from './data.js';
import { icon } from './icons.js';

export const COOL_C = 37;
export const WARM_C = 38;
const SETTING = { mechanism: 'all', kBlockPct: 0 };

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
    body: 'The shower slowly warms Maya up, and her nerves warm too. Her signal still gets through, but this nerve has one degree or less to spare.',
    tempC: COOL_C, water: true,
  },
  {
    title: 'Her sight blurs',
    body: 'Her nerve is now one degree warmer, and its signal no longer gets through. When signals slow down or fail on the way from the eye, sight can blur. Blurred sight is one example: heat affects people with MS in different ways, and some not at all.',
    tempC: WARM_C, water: true,
  },
  {
    title: 'She cools down',
    body: 'Maya sits down, turns off the hot water and rests. Her nerve cools by one degree, and in this model the signal gets through again.',
    tempC: COOL_C, water: false,
  },
  {
    title: 'Her sight clears',
    body: 'It is the same nerve, with the same myelin missing. In this story the heat caused no new damage. Only the temperature changed.',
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

const NB = '\u00a0';

/** What the hero's live region says for one temperature. */
export function heroSentence(tempC, arrives) {
  return `Model nerve at ${tempC}${NB}°C: ${arrives ? 'the signal arrives at the end.' : 'the signal stops in the damaged stretch.'}`;
}

// The hero's link down to the story (static HTML) ends in a text arrow; swap it for the icon set's arrow,
// keeping the words. Returns a function that puts the original back.
export function iconizeHeroCta(doc = document) {
  const cta = doc.querySelector('.hero-cta');
  const m = cta && cta.children.length === 0 && /^(.*?)\s*[↓⬇]\s*$/.exec(cta.textContent);
  if (!m) return () => {};
  const original = cta.textContent;
  cta.replaceChildren(m[1], icon('arrow-down', { className: 'icon-trail' }));
  return () => { cta.textContent = original; };
}

// The hero demo: two temperature buttons and the fiber strip, for the story's nerve.
// Builds into the page's .hero-fiber (outside this section); returns its cleanup.
function mountHero(map, loss) {
  const host = document.querySelector('.hero-fiber .hero-demo');
  if (!host) return () => {};
  const caption = el('p', { class: 'hero-caption', id: 'hero-caption' }, `Model nerve, ${loss}% of myelin stripped:`);
  const buttons = [COOL_C, WARM_C].map((t) => el('button', {
    type: 'button', class: 'story-button hero-temp', 'aria-pressed': String(t === COOL_C), 'data-temp': String(t),
  }, `${t}${NB}°C`));
  const group = el('div', { class: 'hero-toggle', role: 'group', 'aria-labelledby': 'hero-caption' }, ...buttons);
  const stripBox = el('div', { class: 'hero-strip-box' });
  const live = el('p', { class: 'hero-live', 'aria-live': 'polite' });
  host.replaceChildren(caption, group, stripBox, live);
  const strip = createFiberStrip(stripBox);
  const show = (t, speak) => {
    const arrives = resultAt(map, loss, t);
    for (const b of buttons) b.setAttribute('aria-pressed', String(Number(b.dataset.temp) === t));
    strip.update({ arrives });
    if (speak) live.textContent = heroSentence(t, arrives);
  };
  for (const b of buttons) b.addEventListener('click', () => show(Number(b.dataset.temp), true));
  show(COOL_C, false);
  return () => { strip.destroy(); host.replaceChildren(); };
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
  let heroCleanup = () => {};
  let stripCleanup = () => {};
  const restoreCta = iconizeHeroCta();
  const cleanup = () => { restoreCta(); heroCleanup(); stripCleanup(); element.replaceChildren(); };
  element.replaceChildren(el('div', { class: 'story' }, heading, el('p', {}, 'Setting the scene…')));

  let map, loss, isSample;
  try {
    // A file that parses but has the wrong shape also ends in the message below.
    map = await getJSON('data/failure_map.json');
    loss = pickLoss(map);
    isSample = !!map.meta.fixture;
  } catch (err) {
    console.error('story:', err);
    element.replaceChildren(el('div', { class: 'story' }, heading, el('p', {}, 'We couldn\u2019t load the story. Check your connection, then refresh the page.'), safety));
    return cleanup;
  }

  const sample = isSample
    ? [el('p', { class: 'sample-label' }, 'Sample data: this result is made up, not a model result.')] : [];
  if (loss === null) {
    element.replaceChildren(el('div', { class: 'story' }, heading, ...sample,
      el('p', { class: 'story-none' }, `This story needs a nerve whose signal arrives at ${COOL_C}${NB}°C and fails at ${WARM_C}${NB}°C. None of the myelin-loss values we tested does this, so there is no story to show. You can still explore the results below.`),
      safety));
    return cleanup;
  }

  heroCleanup = mountHero(map, loss);
  let step = 0;
  const count = el('p', { class: 'story-count' });
  const title = el('h3', { class: 'story-title' });
  const body = el('p', { class: 'story-body' });
  const result = el('p', { class: 'story-result' });
  const text = el('div', { 'aria-live': 'polite', 'aria-atomic': 'true' }, count, title, body, result);
  const art = el('div', { class: 'story-art' });
  const mini = el('div', { class: 'story-mini' });
  const scene = el('div', { class: 'story-scene' }, art, mini);
  // Decorative: the result line below says the same thing in words.
  const strip = createFiberStrip(mini);
  stripCleanup = strip.destroy;
  const about = el('p', { class: 'story-about' }, 'Simplified: one thick fiber, not exactly the eye.');
  const more = el('details', { class: 'story-more' },
    el('summary', {}, 'Why not exactly the eye?'),
    el('p', {},
      `Maya's nerve: ${loss}${NB}% of the myelin is stripped from each of three neighboring segments. The temperatures are those of the nerve, not of the water. ` +
      'This model uses one thick fiber. Many fibers in the optic nerve are far thinner, and when we made the model fiber much thinner, the same damage did not stop the signal at body temperature. So this shows how heat can stop a signal, not exactly what happens in the eye. ' +
      'Thinning the myelin evenly instead hardly stops the signal in this model (see About).'));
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
    result.textContent = `Nerve at ${s.tempC}${NB}°C: the signal ${arrives ? 'arrives' : 'fails'}.`;
    result.classList.toggle('is-fail', !arrives);
    art.innerHTML = picture({ water: s.water, arrives });
    strip.update({ arrives });
    // aria-disabled keeps keyboard focus on the button at either end.
    back.setAttribute('aria-disabled', String(step === 0));
    next.setAttribute('aria-disabled', String(step === STEPS.length - 1));
    explore.hidden = !s.explore;
    done.textContent = '';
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
    done.textContent = `The nerve below is now Maya's, at ${COOL_C}${NB}°C, with heat acting on everything and no potassium channels blocked. Warm it by one degree and see what happens.`;
    // Take the reader to the simulator and put them on the button that tells the story.
    const target = document.getElementById('controls');
    if (target) {
      const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
      target.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'start' });
      const warm = [...target.querySelectorAll('button')].find((b) => /warm/i.test(b.textContent));
      (warm || target).focus({ preventScroll: true });
    }
  });

  // Once the visitor moves a control, the nerve below is no longer Maya's: take the line down.
  const unsubscribe = store.subscribe((state) => {
    if (Object.keys(target).some((k) => state[k] !== target[k])) done.textContent = '';
  });


  // Fill the live region before it joins the page, so loading it announces nothing.
  render();
  element.replaceChildren(el('div', { class: 'story' }, heading, ...sample, scene, text,
    el('div', { class: 'story-row' }, back, next, explore), done, about, more, safety));
  return () => { unsubscribe(); cleanup(); };
}
