// Run: node --test "tests/web/*.test.mjs"
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { pickLoss, resultAt, STEPS, SAFETY, COOL_C, WARM_C, mount } from '../../web/js/story.js';

const real = JSON.parse(await readFile(new URL('../../web/data/failure_map.json', import.meta.url), 'utf8'));

// One curve (all mechanisms, no potassium block) from a list of failure temperatures.
const makeMap = (fails) => ({
  meta: { fixture: true, t_min_c: 33, t_max_c: 45 },
  loss_pct: fails.map((_, i) => i * 4),
  k_block_pct: [0], mechanisms: ['all'],
  curves: [{ mechanism: 'all', k_block_pct: 0, failure_temp_c: fails, status: fails.map((f) => (f === null ? 'conducts_to_max' : 'ok')) }],
});

test('exports mount(element, store)', () => {
  assert.equal(typeof mount, 'function');
  assert.equal(mount.length, 2);
});

test('in the current data, the chosen nerve arrives when cool and fails one degree warmer', () => {
  const loss = pickLoss(real);
  if (loss === null) return; // real results may have no such nerve; the page then says so
  assert.ok(real.loss_pct.includes(loss));
  assert.equal(resultAt(real, loss, COOL_C), true);
  assert.equal(resultAt(real, loss, WARM_C), false);
});

test('the nerve is chosen from the data, not fixed', () => {
  assert.equal(pickLoss(makeMap([null, 37.5, 35])), 4);
  assert.equal(pickLoss(makeMap([null, 41, 37.5, 35])), 8);
});

test('if several qualify, the middle one is used', () => {
  assert.equal(pickLoss(makeMap([null, 37.9, 37.5, 37.2, 35])), 8);
});

test('failing exactly at 38 counts as failing; failing exactly at 37 does not qualify', () => {
  assert.equal(pickLoss(makeMap([null, 38])), 4);
  assert.equal(pickLoss(makeMap([null, 37])), null);
});

test('no qualifying nerve, or no matching curve, gives null rather than an invented one', () => {
  assert.equal(pickLoss(makeMap([null, 40, 36])), null);
  assert.equal(pickLoss({ ...makeMap([null, 37.5]), curves: [] }), null);
});

test('the story warms once by one degree, then cools back', () => {
  assert.deepEqual(STEPS.map((s) => s.tempC), [37, 37, 38, 37, 37]);
  assert.equal(WARM_C - COOL_C, 1);
});

test('wording: a made-up person, no myelin number in the text, safety line present', () => {
  assert.match(STEPS[0].body, /made-up person/);
  for (const s of STEPS) assert.doesNotMatch(s.title + s.body, /\d/);
  assert.match(SAFETY, /Do not use heat to test your symptoms/);
});

test('hero sentence comes from the outcome and uses a non-breaking space before °C', async () => {
  const { heroSentence } = await import('../../web/js/story.js');
  assert.equal(heroSentence(38, false), 'Model nerve at 38\u00a0°C: the signal stops in the damaged stretch.');
  assert.match(heroSentence(37, true), /arrives/);
});

test('in the current data, the hero buttons show arrive at 37 and stop at 38', () => {
  const loss = pickLoss(real);
  if (loss === null) return;
  assert.deepEqual([COOL_C, WARM_C].map((t) => resultAt(real, loss, t)), [true, false]);
});

test('fiber strip: damaged sleeves are shortened at both ends, with bare axon at each end', async () => {
  const { geometry, endX, HURT, END_X, COUNT } = await import('../../web/js/fiberstrip.js');
  const g = geometry();
  assert.equal(g.length, COUNT);
  const healthy = g.find((s) => !s.hurt);
  for (const i of HURT) {
    const s = g[i];
    assert.ok(s.hurt && s.width < healthy.width);
    assert.equal(s.bare.length, 2);
    const [[a1, a2], [b1, b2]] = s.bare;
    assert.equal(a2, s.x); // bare stretch meets the sleeve at its left end
    assert.equal(b1, s.x + s.width); // and at its right end
    assert.ok(a1 < a2 && b1 < b2);
  }
  assert.equal(endX(true), END_X);
  const stop = endX(false);
  const first = g[Math.min(...HURT)];
  assert.ok(stop > first.x && stop < first.x + first.width, 'stops inside the first damaged segment');
});

test('hero wording: caption from the chosen loss, button labels with non-breaking spaces', async () => {
  const { heroCaption, heroButtonLabel, HERO_WARM_NOTE } = await import('../../web/js/story.js');
  assert.equal(heroCaption(12), 'Model nerve: 3 damaged segments, each with 12% of its myelin peeled back. Try one degree warmer:');
  assert.equal(heroButtonLabel(COOL_C), '37\u00a0°C (body)');
  assert.equal(heroButtonLabel(WARM_C), '38\u00a0°C (1° warmer)');
  assert.equal(HERO_WARM_NOTE, 'Same nerve, same damage, one degree warmer.');
});

test('closing captions follow the model outcome', async () => {
  const { closingCaption, CLOSING_TEXT } = await import('../../web/js/story.js');
  assert.equal(closingCaption(37, true), '37\u00a0°C: arrives');
  assert.equal(closingCaption(38, false), '38\u00a0°C: stops');
  assert.match(CLOSING_TEXT, /^Same nerve\. Same missing myelin\. Only the temperature changed\. In this model, cooling brought the signal back\.$/);
  const loss = pickLoss(real);
  if (loss === null) return;
  assert.deepEqual([COOL_C, WARM_C].map((t) => closingCaption(t, resultAt(real, loss, t))), ['37\u00a0°C: arrives', '38\u00a0°C: stops']);
});

test('story copy: why warmth stops the signal, slower cooling, and the name of the effect', () => {
  assert.match(STEPS[2].body, /^Her nerve is now one degree warmer, and its signal no longer gets through\. Warmth makes each electrical pulse a little shorter/);
  assert.match(STEPS[2].body, /Blurred sight is one example/);
  assert.match(STEPS[3].body, /gets through again\. Cooler, each pulse lasts longer.*takes longer than in the model\.$/);
  assert.match(STEPS[4].body, /Only the temperature changed\. Doctors call this Uhthoff\u2019s phenomenon\.$/);
});

test('page: static hero demo has the boxes the script fills, the qualifier, and a hidden closing section', async () => {
  const html = await readFile(new URL('../../web/index.html', import.meta.url), 'utf8');
  for (const cls of ['hero-caption', 'hero-toggle', 'hero-picture', 'hero-strip-box', 'hero-loading', 'hero-after', 'hero-key', 'hero-live', 'hero-qualifier']) {
    assert.match(html, new RegExp(`class="${cls}[" ]`), cls);
  }
  assert.match(html, /Loading the model nerve… <span class="hero-loading-hint">\(if this stays, open the page through a web server; see README\)<\/span>/);
  // The README hint stays hidden for the first 8 s, but reduced motion (no animation) shows it at once.
  const css = await readFile(new URL('../../web/css/story.css', import.meta.url), 'utf8');
  assert.match(css, /\.hero-loading-hint \{ opacity: 0; animation: hint-in 0s 8s forwards; \}/);
  assert.match(css, /prefers-reduced-motion: reduce\) \{[^}]*\}\s*\.hero-loading-hint \{ opacity: 1; \}/);
  assert.match(html, /<a href="#sensitivity">How sure are we\?<\/a>/);
  assert.equal((html.match(/class="story-button hero-temp"[^>]*disabled/g) || []).length, 2);
  assert.match(html, /<section id="closing"[^>]*hidden><\/section>\s*<\/main>/);
});
