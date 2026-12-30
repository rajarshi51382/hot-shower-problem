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

// ---------- from the site fix pass: the story's nerve must be a reliable one ----------
const TEMPS = Array.from({ length: 25 }, (_, i) => 33 + i * 0.5);
// One curve with an arrives grid. rows: per loss, a function saying at which temperatures it fails.
const gridMap = (rows, { fails = rows.map(() => null), status = rows.map(() => 'ok') } = {}) => ({
  meta: { fixture: true, t_min_c: 33, t_max_c: 45 },
  loss_pct: rows.map((_, i) => i), temps_c: TEMPS,
  k_block_pct: [0], mechanisms: ['all'],
  curves: [{ mechanism: 'all', k_block_pct: 0, failure_temp_c: fails, status,
    arrives: rows.map((failing) => TEMPS.map((t) => !failing(t))) }],
});
const never = () => false;
const from = (ft) => (t) => t >= ft;

test('with an arrives grid, the grid decides, not failure_temp_c', () => {
  // failure_temp_c says 1% fails from 40 and 2% from 37.5; the grid says the opposite.
  const map = gridMap([never, from(37.5), from(40)], { fails: [null, 40, 37.5], status: ['conducts_to_max', 'ok', 'ok'] });
  assert.equal(pickLoss(map), 1);
  assert.equal(resultAt(map, 1, COOL_C), true);
  assert.equal(resultAt(map, 1, WARM_C), false);
  assert.equal(resultAt(map, 2, WARM_C), true);
});

test('a nerve that already failed at a cooler temperature is not Maya\'s nerve', () => {
  // Fails 35.5-36.5, gets through again at 37-37.5, fails from 38.
  const band = (t) => (t >= 35.5 && t <= 36.5) || t >= 38;
  assert.equal(pickLoss(gridMap([never, band], { fails: [null, 35.5], status: ['conducts_to_max', 'ok'] })), null);
  // A clean neighbor is used even when the middle of the candidates is a band nerve.
  const mixed = gridMap([never, from(37.5), band, band], { fails: [null, 37.5, 35.5, 35.5], status: ['conducts_to_max', 'ok', 'ok', 'ok'] });
  assert.equal(pickLoss(mixed), 1);
  assert.equal(resultAt(mixed, 2, COOL_C), true); // the grid still reports what happens at 37
});

test('a nerve that fails at the coldest temperature tested is not Maya\'s nerve', () => {
  const band = (t) => t < 37 || t >= 38; // arrives only at 37 and 37.5
  assert.equal(pickLoss(gridMap([never, band], { fails: [null, null], status: ['conducts_to_max', 'fails_at_min'] })), null);
});

test('a file with the wrong shape throws in pickLoss (mount turns that into its error message)', () => {
  assert.throws(() => pickLoss({}));
  assert.throws(() => pickLoss(null));
});

test('in the current data, the story nerve has not failed at any cooler tested temperature', () => {
  const loss = pickLoss(real);
  if (loss === null || !Array.isArray(real.temps_c)) return;
  for (const t of real.temps_c.filter((x) => x <= COOL_C)) assert.equal(resultAt(real, loss, t), true, `${loss}% at ${t}`);
});

test('hero wording: caption from the chosen loss, button labels with non-breaking spaces', async () => {
  const { heroCaption, heroButtonLabel, HERO_WARM_NOTE } = await import('../../web/js/story.js');
  assert.equal(heroCaption(12), 'One model nerve with MS-like damage: 3 segments, each with 12% of its myelin peeled back. Try one degree warmer:');
  assert.equal(heroButtonLabel(COOL_C), '37\u00a0°C (body)');
  assert.equal(heroButtonLabel(WARM_C), '38\u00a0°C (1° warmer)');
  assert.equal(HERO_WARM_NOTE, 'Same nerve, same damage, one degree warmer. Nothing new is broken in this model.');
});

test('closing captions follow the model outcome', async () => {
  const { closingCaption, CLOSING_TEXT } = await import('../../web/js/story.js');
  assert.equal(closingCaption(37, true), '37\u00a0°C: arrives');
  assert.equal(closingCaption(38, false), '38\u00a0°C: fails');
  assert.match(CLOSING_TEXT, /^Same nerve\. Same missing myelin\. Only the temperature changed\. In this model, cooling brought the signal back\.$/);
  const loss = pickLoss(real);
  if (loss === null) return;
  assert.deepEqual([COOL_C, WARM_C].map((t) => closingCaption(t, resultAt(real, loss, t))), ['37\u00a0°C: arrives', '38\u00a0°C: fails']);
});

test('story copy: why warmth stops the signal, slower cooling, and the name of the effect', () => {
  assert.match(STEPS[2].body, /^The letters in front of Maya go soft\. Her nerve is now one degree warmer, and in this model its signal no longer gets through\. Warmth makes each electrical pulse a little shorter/);
  assert.match(STEPS[2].body, /Blurred sight is one example/);
  assert.match(STEPS[3].body, /gets through again\. Cooler, each pulse lasts longer.*takes longer than in the model\.$/);
  assert.match(STEPS[4].body, /^Maya can read the letters again\. It is the same nerve, with the same myelin missing\. In this story the heat caused no new damage\. Only the temperature changed\. Doctors call this Uhthoff\u2019s phenomenon$/);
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

test('impact first: the lead gives both estimates with their sources, and the name of the effect carries its source', async () => {
  const { STORY_LEAD, stepText } = await import('../../web/js/story.js');
  assert.equal(STORY_LEAD, 'Heat sensitivity is common in MS: estimates range from about 60% to 80% of people with MS [1, 2, 23]. Here is how one such morning could go.');
  // The source number is shown after the body, not typed into it (the bodies state no number).
  assert.match(stepText(STEPS[4]), /Doctors call this Uhthoff\u2019s phenomenon \[22\]\.$/);
  for (const s of STEPS.slice(0, 4)) assert.equal(stepText(s), s.body);
  // Every source number used exists in the reference list on the About page.
  const about = await readFile(new URL('../../web/about.html', import.meta.url), 'utf8');
  for (const n of [1, 2, 22, 23]) assert.match(about, new RegExp(`id="ref-${n}"`));
});

test('closing: the person first, then scope and the safety advice in words', async () => {
  const { CLOSING_LEAD, CLOSING_SCOPE } = await import('../../web/js/story.js');
  assert.equal(CLOSING_LEAD, "In Maya's made-up story, one degree was the difference between clear sight and blurred.");
  assert.equal(CLOSING_SCOPE, 'This is one model fiber, not a person. Do not use heat to test your symptoms.');
});

test('page order: lead before the picture, outcome before the explanation, safety box in every state', async () => {
  const js = await readFile(new URL('../../web/js/story.js', import.meta.url), 'utf8');
  assert.match(js, /heading, lead, \.\.\.sample, scene, text,/);
  assert.match(js, /count, title, result, el\('div', \{ class: 'story-bodies' \}, body, \.\.\.ghosts\)/);
  // Loading, failed, no story, and the story itself: each ends with the safety box, outside any details.
  assert.equal((js.match(/safety\)\);/g) || []).length, 4);
  assert.match(js, /role: 'alert'/);
  assert.match(js, /'Try again'/);
  // The hidden copies that hold the height are out of the accessibility tree and hold nothing focusable.
  assert.match(js, /class: 'story-body story-ghost', 'aria-hidden': 'true' \}, stepText\(s\)\)/);
  const css = await readFile(new URL('../../web/css/story.css', import.meta.url), 'utf8');
  assert.match(css, /\.story-ghost \{ visibility: hidden;/);
});
