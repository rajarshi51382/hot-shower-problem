// The opening scroll story's timeline (web/js/story-timeline.js): pure data and pure functions.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import {
  SCENES, STORY_SCREENS, WINDOWS, RESTS, SHOTS, presence, sceneAt, restFrom, shotAt, tempAt, signalAt, pictureAt, fiberAt,
} from '../../web/js/story-timeline.js';
import { SAFETY } from '../../web/js/story.js';

const text = (path) => readFile(new URL(`../../web/${path}`, import.meta.url), 'utf8');
const positions = [];
for (let at = 0; at <= STORY_SCREENS + 1e-9; at += 0.01) positions.push(Math.round(at * 100) / 100);

test('timeline: eight scenes, each with a window and a rest, in order', () => {
  assert.equal(SCENES.length, 8);
  assert.deepEqual(Object.keys(WINDOWS), [...SCENES]);
  assert.deepEqual(Object.keys(RESTS), [...SCENES]);
  const rests = SCENES.map((name) => RESTS[name]);
  assert.deepEqual([...rests].sort((a, b) => a - b), rests);
  assert.equal(rests[0], 0);
  assert.equal(rests[rests.length - 1], STORY_SCREENS);
  assert.ok(STORY_SCREENS >= 8 && STORY_SCREENS <= 11, 'about 8 to 10 screens of scrolling, plus the finale');
  for (const name of SCENES) {
    const [from, full, fade, gone] = WINDOWS[name];
    assert.ok(from <= full && full < fade && fade < gone, name);
  }
});

test('timeline: every scene is fully shown at its rest, and for at least half a screen around it', () => {
  for (const name of SCENES) {
    assert.equal(presence(name, RESTS[name]), 1, name);
    const [, full, fade] = WINDOWS[name];
    if (name !== 'hero' && name !== 'finale') assert.ok(fade - full >= 0.55, `${name} is readable for ${fade - full} screens`);
  }
});

test('timeline: the words of two scenes are never both more than half shown, and presence stays in 0..1', () => {
  for (const at of positions) {
    const strong = SCENES.filter((name) => presence(name, at) > 0.5);
    assert.ok(strong.length <= 1, `${at}: ${strong.join(' + ')}`);
    for (const name of SCENES) {
      const p = presence(name, at);
      assert.ok(p >= 0 && p <= 1, `${name} at ${at}: ${p}`);
    }
  }
});

test('timeline: a scene rises once and leaves once (monotone on each side of its rest)', () => {
  for (const name of SCENES) {
    let last = -1;
    for (const at of positions.filter((p) => p <= RESTS[name])) { const p = presence(name, at); assert.ok(p >= last - 1e-12, `${name} rising at ${at}`); last = p; }
    last = 2;
    for (const at of positions.filter((p) => p >= RESTS[name])) { const p = presence(name, at); assert.ok(p <= last + 1e-12, `${name} leaving at ${at}`); last = p; }
  }
});

test('timeline: reversible, the same position always gives the same frame', () => {
  const frame = (at) => JSON.stringify([SCENES.map((n) => presence(n, at)), shotAt(at), tempAt(at), signalAt(at, 1), pictureAt(at), fiberAt(at), sceneAt(at)]);
  const down = positions.map(frame);
  const up = [...positions].reverse().map(frame).reverse();
  assert.deepEqual(up, down);
  assert.throws(() => presence('hero', NaN), RangeError);
  assert.throws(() => shotAt(Infinity), RangeError);
});

test('timeline: the camera is still at every rest and moves without jumps', () => {
  for (const name of SCENES) {
    const a = shotAt(RESTS[name] - 0.02), b = shotAt(Math.min(STORY_SCREENS, RESTS[name] + 0.02));
    if (name === 'hero' || name === 'finale' || name === 'honesty') continue;   // the first and last shots drift; the picture is dimmed for the limits
    assert.deepEqual(a, b, `camera moves at the rest of ${name}`);
  }
  let last = shotAt(0);
  for (const at of positions) {
    const shot = shotAt(at);
    assert.ok(Math.abs(shot.zoom - last.zoom) < 0.12 && Math.abs(shot.lesion - last.lesion) < 0.06 && Math.abs(shot.follow - last.follow) < 0.06, `jump at ${at}`);
    assert.ok(shot.zoom > 0.5 && shot.zoom <= 3 && shot.lesion >= 0 && shot.lesion <= 1 && shot.follow >= 0 && shot.follow <= 1);
    last = shot;
  }
  assert.equal(SHOTS[0][0], 0);
  assert.ok(shotAt(RESTS.damage).zoom > 2 && shotAt(RESTS.damage).lesion === 1, 'the damage scene pushes in on the damaged stretch');
});

test('timeline: the thermometer rises once to one degree warmer and falls back once', () => {
  assert.equal(tempAt(0), 0);
  assert.equal(tempAt(RESTS.nerve), 0);
  assert.equal(tempAt(RESTS.damage), 0);
  assert.equal(tempAt(RESTS.degree), 1);
  assert.equal(tempAt(RESTS.cool), 0);
  assert.equal(tempAt(STORY_SCREENS), 0);
  let turns = 0, dir = 0, last = 0;
  for (const at of positions) {
    const t = tempAt(at);
    assert.ok(t >= 0 && t <= 1);
    const d = Math.sign(t - last);
    if (d && d !== dir) { turns += 1; dir = d; }
    last = t;
  }
  assert.equal(turns, 2, 'up once, down once');
});

test('timeline: the signal names only cool, step or warm; a run is never unwritten as the scroll goes on', () => {
  for (const steps of [0, 1, 3]) {
    let last = null;
    const seen = [];
    for (const at of positions) {
      const s = signalAt(at, steps);
      assert.ok(['cool', 'step', 'warm'].includes(s.run));
      assert.ok(s.until >= 0 && s.until <= 1);
      assert.ok(s.step >= 0 && s.step < Math.max(1, steps));
      const key = `${s.run}${s.step}`;
      if (last && last.key === key) assert.ok(s.until >= last.until - 1e-12, `until went back at ${at}`);
      else seen.push(key);
      last = { key, until: s.until };
      assert.equal(s.ghost, s.run !== 'cool', 'the body-temperature run is the ghost of every other run');
    }
    const want = ['cool0', ...Array.from({ length: steps }, (_, i) => `step${i}`), 'warm0', 'cool0'];
    assert.deepEqual(seen, want, `order of runs with ${steps} temperatures in between`);
  }
});

test('timeline: at each rest the picture is finished and matches the words', () => {
  assert.deepEqual(signalAt(RESTS.nerve), { run: 'cool', step: 0, until: 1, ghost: false });
  assert.deepEqual(signalAt(RESTS.damage), { run: 'cool', step: 0, until: 1, ghost: false });
  assert.deepEqual(signalAt(RESTS.degree), { run: 'warm', step: 0, until: 1, ghost: true });
  assert.deepEqual(signalAt(RESTS.cool), { run: 'cool', step: 0, until: 1, ghost: false });
  assert.deepEqual(signalAt(RESTS.finale), { run: 'cool', step: 0, until: 1, ghost: false });
  // The warm run is on show only while the thermometer is above body temperature.
  for (const at of positions) if (signalAt(at).run === 'warm') assert.ok(tempAt(at) > 0.4, `warm run at ${at} with a cool thermometer`);
  // The person first: the eye chart is the picture until the fiber takes over, and it is blurred at the person's rest.
  assert.deepEqual(pictureAt(0), { chart: 1, blur: 0, water: 0 });
  assert.equal(pictureAt(RESTS.person).blur, 1);
  assert.equal(pictureAt(RESTS.nerve).chart, 0);
  assert.equal(fiberAt(RESTS.person).fiber, 0);
  assert.equal(fiberAt(RESTS.nerve).fiber, 1);
  assert.equal(fiberAt(RESTS.nerve).lesion, 0);
  assert.equal(fiberAt(RESTS.damage).lesion, 1);
});

test('timeline: keys step between rests', () => {
  assert.equal(restFrom(0, 1), RESTS.person);
  assert.equal(restFrom(RESTS.person, 1), RESTS.nerve);
  assert.equal(restFrom(RESTS.person + 0.3, -1), RESTS.person);
  assert.equal(restFrom(0, -1), null);
  assert.equal(restFrom(STORY_SCREENS, 1), null);
  assert.equal(sceneAt(RESTS.degree + 0.1), 'degree');
});

test('page: the story markup, its length in CSS and its safety wording', async () => {
  const html = await text('index.html');
  const css = await text('css/scrollstory.css');
  const film = html.slice(html.indexOf('<section class="film"'), html.indexOf('</section>', html.indexOf('<section class="film"')));
  for (const name of SCENES) assert.match(film, new RegExp(`class="film-scene" data-scene="${name}"`), name);
  assert.equal((film.match(/class="film-scene"/g) || []).length, SCENES.length);
  // Scenes that state a model result are hidden in the HTML and carry no typed-in number: the script fills them from the data.
  for (const name of ['nerve', 'damage', 'degree', 'cool']) {
    const scene = film.slice(film.indexOf(`data-scene="${name}"`), film.indexOf('</article>', film.indexOf(`data-scene="${name}"`)));
    assert.match(scene, /^data-scene="\w+" hidden>/, `${name} starts hidden`);
    assert.doesNotMatch(scene.replace(/<[^>]*>/g, " "), /\d/, `${name} has a number typed into the HTML`);
  }
  assert.match(film, /Maya is a made-up person with MS/);
  assert.match(film, /can bring symptoms back for a while/);
  assert.match(film, /It cannot predict anyone's safe temperature or response to treatment\./);
  assert.match(film, /This is a model result, not medical advice\./);
  assert.match(film, /If it doesn't settle, or symptoms are new, contact your GP or MS care team/);
  assert.match(film, /Do not use heat to test your symptoms\./);
  assert.match(film, /<button type="button" class="film-skip">Skip to the model<\/button>/);
  assert.ok(film.indexOf('film-skip') < film.indexOf('film-scenes'), 'the skip button is the first control of the story');
  assert.doesNotMatch(film, /<h1/);
  assert.equal((html.match(/<h1[\s>]/g) || []).length, 1);
  assert.doesNotMatch(film, /potassium|drug|dose/i);
  // The safety statement is in the page at load, word for word, outside the story's stage.
  assert.ok(html.includes(`<p class="plate-safety">${SAFETY}</p>`));
  assert.ok(html.indexOf('plate-safety') > html.indexOf('</section>', html.indexOf('<section class="film"')));
  // The scroll track is (STORY_SCREENS + 1) screens long.
  const track = /height: calc\(([\d.]+) \* 100svh\)/.exec(css);
  assert.ok(track, 'track height in css/scrollstory.css');
  assert.equal(Number(track[1]), Math.round((STORY_SCREENS + 1) * 100) / 100);
  // Everything that pins or moves is inside the no-preference query: the first is-story rule comes after it opens.
  assert.ok(css.indexOf('@media screen and (prefers-reduced-motion: no-preference)') > 0);
  assert.ok(css.indexOf('html.is-story') > css.indexOf('@media screen and (prefers-reduced-motion: no-preference)'));
  assert.doesNotMatch(css, /https?:|url\(/);
});
