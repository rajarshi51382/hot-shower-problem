// Opening story (T16): one made-up person steps into a warm shower and cools down again.
// The example nerve and every "arrives" / "fails" come from data/failure_map.json, through the
// same rules the failure map uses. The picture is only an illustration.
import { findCurve, outcome } from './map.js';
import { createFiberStrip, HURT } from './fiberstrip.js';
import { getJSON } from './data.js';
import { icon } from './icons.js';

export const COOL_C = 37;
export const WARM_C = 38;
const SETTING = { mechanism: 'all', kBlockPct: 0 };

// Same wording as docs/copy.md, web/about.html and primer.js; keep them in step.
// Source: Smith 1994, p. 229 (reference 6), except the last sentence, our advice.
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
    body: 'The letters in front of Maya go soft. Her nerve is now one degree warmer, and in this model its signal no longer gets through. Warmth makes each electrical pulse a little shorter, so it gives less push. A healthy nerve has push to spare, but Maya\u2019s damaged stretch was already using almost all of it. When signals slow down or fail on the way from the eye, sight can blur. Blurred sight is one example: heat affects people with MS in different ways, and some not at all.',
    tempC: WARM_C, water: true,
  },
  {
    title: 'She cools down',
    body: 'Maya sits down, turns off the hot water and rests. Her nerve cools by one degree, and in this model the signal gets through again. Cooler, each pulse lasts longer and gives enough push again. A real body cools slowly, so this takes longer than in the model.',
    tempC: COOL_C, water: false,
  },
  {
    title: 'Her sight clears',
    // The source number is kept out of the body (cite), so the body itself states no number.
    body: 'Maya can read the letters again. It is the same nerve, with the same myelin missing. In this story the heat caused no new damage. Only the temperature changed. Doctors call this Uhthoff\u2019s phenomenon',
    cite: '[22]',
    tempC: COOL_C, water: false, explore: true,
  },
];

// People claims and their sources (numbers are those of docs/references.md and about.html#ref-N).
// Both estimates stay together with their sources: neither figure is used alone.
export const STORY_LEAD = 'Heat sensitivity is common in MS: estimates range from about 60% to 80% of people with MS [1, 2, 23]. Here is how one such morning could go.';
export const CLOSING_LEAD = 'In Maya\'s made-up story, one degree was the difference between clear sight and blurred.';
export const CLOSING_SCOPE = 'This is one model fiber, not a person. Do not use heat to test your symptoms.';
export const STORY_ERROR_TEXT = 'We couldn\u2019t load the story.';

/** A step's full text as the page shows it: the body, then its source number if it has one. */
export function stepText(s) {
  return s.cite ? `${s.body} ${s.cite}.` : s.body;
}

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

// A sentence with source numbers such as "[1, 2]": each bracket becomes one link to the first of its
// sources in the reference list on the About page (the numbers in a bracket are neighbours there).
function cited(text) {
  const out = [];
  let last = 0;
  for (const m of text.matchAll(/\[(\d+)(?:, \d+)*\]/g)) {
    out.push(text.slice(last, m.index), el('a', { class: 'cite', href: `about.html#ref-${m[1]}` }, m[0]));
    last = m.index + m[0].length;
  }
  out.push(text.slice(last));
  return out;
}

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

export const HERO_WARM_NOTE = 'Same nerve, same damage, one degree warmer. Nothing new is broken in this model.';
export const CLOSING_TEXT = 'Same nerve. Same missing myelin. Only the temperature changed. In this model, cooling brought the signal back.';

/** The hero's caption for the story's nerve. */
export function heroCaption(loss, segments = HURT.length) {
  return `One model nerve with MS-like damage: ${segments} segments, each with ${loss}% of its myelin peeled back. Try one degree warmer:`;
}

/** The hero's button text for one temperature. */
export function heroButtonLabel(tempC) {
  return tempC === COOL_C ? `${COOL_C}${NB}°C (body)` : `${tempC}${NB}°C (${tempC - COOL_C}° warmer)`;
}

// The hero demo. Its caption, buttons, hint, key and the spaces for the picture and strip are static
// HTML in index.html, so nothing below moves when the data arrive. This fills them in for the story's
// nerve, takes away the loading line and wires the buttons. Returns its cleanup.
function mountHero(map, loss) {
  const host = document.querySelector('.hero-fiber .hero-demo');
  const buttons = host ? [...host.querySelectorAll('.hero-temp')] : [];
  if (buttons.length !== 2) return () => {};
  const part = (sel) => host.querySelector(sel);
  const caption = part('.hero-caption');
  const hint = part('.hero-hint');
  const pic = part('.hero-picture');
  const stripBox = part('.hero-strip-box');
  const note = part('.hero-after');
  const live = part('.hero-live');
  const loading = part('.hero-loading');
  const oldCaption = caption?.textContent;
  if (caption) caption.textContent = heroCaption(loss);
  loading?.remove();
  [COOL_C, WARM_C].forEach((t, i) => {
    buttons[i].dataset.temp = String(t);
    buttons[i].textContent = heroButtonLabel(t);
    buttons[i].disabled = false;
  });
  host.classList.add('is-ready');
  const strip = stripBox ? createFiberStrip(stripBox) : null;
  const show = (t, speak) => {
    const arrives = resultAt(map, loss, t);
    for (const b of buttons) b.setAttribute('aria-pressed', String(Number(b.dataset.temp) === t));
    strip?.update({ arrives });
    if (note) note.textContent = t === WARM_C ? HERO_WARM_NOTE : '';
    // Warm: the shower runs. The letters blur only if the model's signal fails. The picture is
    // aria-hidden in the HTML: the live sentence says the same in words.
    if (pic) pic.innerHTML = picture({ water: t === WARM_C, arrives });
    if (speak && live) live.textContent = heroSentence(t, arrives);
  };
  const onClick = (e) => {
    if (hint) hint.hidden = true;
    show(Number(e.currentTarget.dataset.temp), true);
  };
  for (const b of buttons) b.addEventListener('click', onClick);
  show(COOL_C, false);
  return () => {
    for (const b of buttons) { b.removeEventListener('click', onClick); b.disabled = true; }
    strip?.destroy();
    pic?.replaceChildren();
    if (note) note.textContent = '';
    if (hint) hint.hidden = false;
    if (caption) caption.textContent = oldCaption;
    if (loading) stripBox?.prepend(loading);
    host.classList.remove('is-ready');
  };
}

/** Put a short message in the hero demo in place of its loading line. */
function heroMessage(text) {
  const loading = document.querySelector('.hero-fiber .hero-demo .hero-loading');
  if (!loading) return;
  loading.textContent = text;
  loading.classList.add('is-message');
}

/** The closing caption for one temperature, from the model's outcome. */
export function closingCaption(tempC, arrives) {
  return `${tempC}${NB}°C: ${arrives ? 'arrives' : 'fails'}`;
}

// The closing beat (#closing, after the evidence): the story's nerve at both temperatures, side by
// side, at rest. Returns its cleanup.
function mountClosing(map, loss) {
  const host = document.getElementById('closing');
  if (!host) return () => {};
  const strips = [];
  const figs = [COOL_C, WARM_C].map((t) => {
    const arrives = resultAt(map, loss, t);
    const box = el('div', { class: 'closing-strip-box' });
    const fig = el('figure', { class: `closing-fig ${arrives ? 'is-arrived' : 'is-stopped'}` },
      el('figcaption', { class: 'closing-cap' }, icon(arrives ? 'check' : 'x', { className: 'icon-lead' }), closingCaption(t, arrives)), box);
    const strip = createFiberStrip(box);
    strip.update({ arrives, animate: false });
    strips.push(strip);
    return fig;
  });
  const link = el('a', { class: 'story-button story-button-main closing-link', href: '#controls' },
    'Try it yourself', icon('arrow-up', { className: 'icon-trail' }));
  link.addEventListener('click', (e) => {
    const target = document.getElementById('controls');
    if (!target) return;
    e.preventDefault();
    const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
    target.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'start' });
    target.focus({ preventScroll: true });
  });
  host.replaceChildren(el('div', { class: 'closing' },
    el('h2', { class: 'closing-heading' }, 'One degree.'),
    el('p', { class: 'closing-lead' }, CLOSING_LEAD),
    el('div', { class: 'closing-figs' }, ...figs),
    el('p', { class: 'closing-text' }, CLOSING_TEXT),
    el('p', { class: 'closing-scope' }, CLOSING_SCOPE),
    link));
  host.hidden = false;
  return () => { for (const s of strips) s.destroy(); host.replaceChildren(); host.hidden = true; };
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
  const heading = el('h2', { class: 'story-heading', tabindex: '-1' }, 'Step into the shower');
  const safety = el('p', { class: 'story-safety' }, SAFETY);
  let heroCleanup = () => {};
  let stripCleanup = () => {};
  let closingCleanup = () => {};
  let unsubscribe = () => {};
  let gone = false;
  const restoreCta = iconizeHeroCta();
  const cleanup = () => {
    gone = true;
    unsubscribe(); restoreCta(); heroCleanup(); stripCleanup(); closingCleanup(); element.replaceChildren();
  };

  // One attempt to fetch the results and build the story. On failure it leaves the heading, the
  // message, a Try again button and the safety box. Resolves true once the story is on the page.
  async function load() {
    // The safety box is on the page in every state: loading, failed, no story, and the story itself.
    element.replaceChildren(el('div', { class: 'story' }, heading, el('p', { class: 'story-loading' }, 'Loading the story…'), safety));
    let map, loss, isSample;
    try {
      // A file that parses but has the wrong shape also ends in the message below.
      map = await getJSON('data/failure_map.json');
      loss = pickLoss(map);
      isSample = !!map.meta.fixture;
    } catch (err) {
      console.error('story:', err);
      if (gone) return false;
      heroMessage('We couldn\u2019t load the model nerve. Try refreshing the page. If that doesn\u2019t help, check your connection.');
      const retry = el('button', { type: 'button', class: 'story-button' }, icon('rotate-ccw', { className: 'icon-lead' }), 'Try again');
      retry.addEventListener('click', async () => {
        retry.setAttribute('aria-disabled', 'true');
        const ok = await load();
        if (gone) return;
        // The pressed button is gone: put keyboard focus on what replaced it.
        (ok ? heading : element.querySelector('.story-error + .story-button'))?.focus({ preventScroll: true });
      }, { once: true });
      element.replaceChildren(el('div', { class: 'story' }, heading,
        el('p', { class: 'story-error', role: 'alert' }, `${STORY_ERROR_TEXT} If trying again doesn\u2019t help, check your connection.`),
        retry, safety));
      return false;
    }
    if (gone) return false;

    const sample = isSample
      ? [el('p', { class: 'sample-label' }, 'Sample data: this result is made up, not a model result.')] : [];
    const lead = el('p', { class: 'story-lead' }, ...cited(STORY_LEAD));
    if (loss === null) {
      heroMessage(`None of the nerves we tested arrives at ${COOL_C}${NB}°C and stops at ${WARM_C}${NB}°C, so there is no demo to show. The results below still work.`);
      element.replaceChildren(el('div', { class: 'story' }, heading, ...sample,
        el('p', { class: 'story-none' }, `This story needs a nerve whose signal arrives at ${COOL_C}${NB}°C and fails at ${WARM_C}${NB}°C. None of the myelin-loss values we tested does this, so there is no story to show. You can still explore the results below.`),
        safety));
      return true;
    }

    heroCleanup = mountHero(map, loss);
    closingCleanup = mountClosing(map, loss);
    let step = 0;
    // Progress: one pip per step beside the words (the pips are decoration; the words say it).
    const pips = STEPS.map(() => el('span', { class: 'story-pip' }));
    const countText = el('span', {});
    const count = el('p', { class: 'story-count' }, el('span', { class: 'story-pips', 'aria-hidden': 'true' }, ...pips), countText);
    const title = el('h3', { class: 'story-title' });
    // The outcome comes straight under the title, before the explanation.
    const result = el('p', { class: 'story-result' });
    const body = el('p', { class: 'story-body' });
    // Every step's text, invisible and out of the accessibility tree, stacked in the same grid cell as
    // the live one: the block is always as tall as the longest step, so the buttons never move.
    const ghosts = STEPS.map((s) => el('p', { class: 'story-body story-ghost', 'aria-hidden': 'true' }, stepText(s)));
    const text = el('div', { class: 'story-text', 'aria-live': 'polite', 'aria-atomic': 'true' },
      count, title, result, el('div', { class: 'story-bodies' }, body, ...ghosts));
    const art = el('div', { class: 'story-art' });
    const mini = el('div', { class: 'story-mini' });
    const scene = el('div', { class: 'story-scene' }, art, mini);
    // Decorative: the result line beside it says the same thing in words.
    const strip = createFiberStrip(mini);
    stripCleanup = strip.destroy;
    const about = el('p', { class: 'story-about' }, 'Simplified: one thick fiber, not exactly the eye.');
    const more = el('details', { class: 'story-more' },
      el('summary', {}, 'Why not exactly the eye?'),
      el('p', {},
        `Maya's nerve: ${loss}% of the myelin is stripped from each of three neighboring segments. The temperatures are those of the nerve, not of the water. ` +
        'This model uses one thick fiber. Many fibers in the optic nerve are far thinner, and when we made the model fiber much thinner, the same damage did not stop the signal at body temperature. So this shows how heat can stop a signal, not exactly what happens in the eye. ' +
        'When the same share of myelin is lost evenly instead, the signal gets through at every temperature we tested (see About).'));
    const back = el('button', { type: 'button', class: 'story-button' }, 'Back');
    const next = el('button', { type: 'button', class: 'story-button story-button-main' }, 'Next');
    const explore = el('button', { type: 'button', class: 'story-button story-button-main' }, "Try Maya's nerve");
    const done = el('p', { class: 'story-done', role: 'status' });

    function render() {
      const s = STEPS[step];
      const arrives = resultAt(map, loss, s.tempC);
      countText.textContent = `Step ${step + 1} of ${STEPS.length}`;
      pips.forEach((p, i) => { p.className = `story-pip${i < step ? ' is-done' : ''}${i === step ? ' is-now' : ''}`; });
      title.textContent = s.title;
      body.replaceChildren(...cited(stepText(s)));
      // The words carry the outcome; the mark and the colour only repeat it.
      result.replaceChildren(icon(arrives ? 'check' : 'x', { className: 'icon-lead' }),
        `Nerve at ${s.tempC}${NB}°C: the signal ${arrives ? 'arrives' : 'fails'}.`);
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
      const controls = document.getElementById('controls');
      if (controls) {
        const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
        controls.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'start' });
        const warm = [...controls.querySelectorAll('button')].find((b) => /warm/i.test(b.textContent));
        (warm || controls).focus({ preventScroll: true });
      }
    });

    // Once the visitor moves a control, the nerve below is no longer Maya's: take the line down.
    unsubscribe = store.subscribe((state) => {
      if (Object.keys(target).some((k) => state[k] !== target[k])) done.textContent = '';
    });

    // Fill the live region before it joins the page, so loading it announces nothing.
    render();
    element.replaceChildren(el('div', { class: 'story' }, heading, lead, ...sample, scene, text,
      el('div', { class: 'story-row' }, back, next, explore), done, about, more, safety));
    return true;
  }

  await load();
  return cleanup;
}
