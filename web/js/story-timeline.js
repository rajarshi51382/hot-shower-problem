// The opening scroll story as data: what is on screen at each point of the scroll.
// Pure module: no DOM, no clock, no data files. Every function returns the same thing for the same position,
// so scrolling back plays the story in reverse. js/scrollstory.js turns these numbers into pictures.
// Positions ("at") are in screens of scrolling, from 0 at the top of the story.

/** Scene names, in order. */
export const SCENES = Object.freeze(['hero', 'person', 'nerve', 'damage', 'degree', 'cool', 'honesty', 'finale']);

/** Length of the story in screens. css/scrollstory.css makes the scroll track this many screens plus one. */
export const STORY_SCREENS = 10.8;

/** [from, full, fade, gone]: a scene's words rise between from and full, and leave between fade and gone. */
export const WINDOWS = Object.freeze({
  hero: [-1, -1, 0.4, 0.8],
  person: [0.95, 1.3, 2.0, 2.3],
  nerve: [2.45, 2.8, 3.65, 3.95],
  damage: [4.1, 4.45, 5.15, 5.45],
  degree: [5.6, 5.95, 6.85, 7.15],
  cool: [7.3, 7.65, 8.35, 8.65],
  honesty: [8.8, 9.15, 9.75, 10.05],
  finale: [10.2, 10.5, 99, 100],
});

/** Where the scroll rests for each scene: its words are fully shown and its picture is finished. */
export const RESTS = Object.freeze({ hero: 0, person: 1.65, nerve: 3.3, damage: 4.8, degree: 6.5, cool: 8.05, honesty: 9.45, finale: STORY_SCREENS });

// The signal. Three stretches of scroll write a stored run from its first sample to the end of the story's time window.
const COOL_RUN = [2.5, 3.15];      // the body-temperature run, in the "nerve" scene
const STEP_RUN = [5.5, 5.85];      // the stored temperatures between the two, shared equally (often one: 37.5)
const WARM_RUN = [5.85, 6.4];      // one degree warmer
const BACK_RUN = [7.3, 7.95];      // cooled again: the body-temperature run once more

// The thermometer: 0 is the body temperature, 1 is one degree warmer. Flat where people read.
const TEMP = [[5.4, 0], [5.55, 0.5], [5.8, 0.5], [5.9, 1], [7.2, 1], [7.4, 0]];

// The eye chart of the made-up person, then the fiber.
const CHART = [[2.0, 1], [2.35, 0]];
const BLUR = [[0.9, 0], [1.5, 1]];
const WATER = [[0.3, 0], [1.0, 1], [1.9, 1], [2.3, 0]];
const FIBER = [[2.1, 0], [2.5, 1]];
const LESION = [[4.0, 0], [4.4, 1]];   // the damaged stretch is named from the "damage" scene on

/**
 * The camera, relative to the shot that fits the whole fiber. Flat where people read, moving in between.
 *   zoom    1 fits the whole fiber; 3 is three times closer
 *   lesion  0 looks at the middle of the fiber, 1 at the middle of the damaged stretch
 *   follow  0 stays put, 1 travels with the front of the signal
 */
export const SHOTS = Object.freeze([
  [0, { zoom: 1, lesion: 0, follow: 0 }],
  [2.1, { zoom: 1, lesion: 0, follow: 0 }],
  [2.5, { zoom: 1.9, lesion: 0, follow: 1 }],
  [2.92, { zoom: 1.9, lesion: 0, follow: 1 }],
  [3.2, { zoom: 1, lesion: 0, follow: 0 }],
  [3.9, { zoom: 1, lesion: 0, follow: 0 }],
  [4.45, { zoom: 3, lesion: 1, follow: 0 }],
  [5.15, { zoom: 3, lesion: 1, follow: 0 }],
  [5.7, { zoom: 1.7, lesion: 1, follow: 0 }],
  [7.2, { zoom: 1.7, lesion: 1, follow: 0 }],
  [7.6, { zoom: 1, lesion: 0, follow: 0 }],
  [9.0, { zoom: 1, lesion: 0, follow: 0 }],
  [9.45, { zoom: 0.86, lesion: 0, follow: 0 }],
  [STORY_SCREENS, { zoom: 1.08, lesion: 0, follow: 0 }],
]);

const clamp01 = (v) => Math.min(1, Math.max(0, v));
const ease = (s) => s * s * (3 - 2 * s);
const check = (at) => { if (!Number.isFinite(at)) throw new RangeError(`Invalid story position: ${at}`); };

/** A value from a list of [position, value] points: flat outside, eased in between. */
function along(points, at) {
  check(at);
  if (at <= points[0][0]) return points[0][1];
  for (let i = 1; i < points.length; i++) {
    const [p1, v1] = points[i], [p0, v0] = points[i - 1];
    if (at <= p1) return v0 + (v1 - v0) * ease((at - p0) / (p1 - p0));
  }
  return points[points.length - 1][1];
}

/** How much of a scene's words is shown: 0 hidden to 1 fully shown. */
export function presence(name, at) {
  check(at);
  const [from, full, fade, gone] = WINDOWS[name];
  if (at < full) return ease(clamp01((at - from) / (full - from)));
  return 1 - ease(clamp01((at - fade) / (gone - fade)));
}

/** The scene whose rest is nearest. */
export function sceneAt(at) {
  check(at);
  return SCENES.reduce((best, name) => (Math.abs(RESTS[name] - at) < Math.abs(RESTS[best] - at) ? name : best));
}

/** The rest after (step 1) or before (step -1) this position; null when there is none. */
export function restFrom(at, step) {
  check(at);
  const rests = SCENES.map((name) => RESTS[name]);
  const EPS = 0.02;
  if (step > 0) { const next = rests.find((r) => r > at + EPS); return next === undefined ? null : next; }
  const before = rests.filter((r) => r < at - EPS);
  return before.length ? before[before.length - 1] : null;
}

/** The camera at this position. */
export function shotAt(at) {
  check(at);
  const next = SHOTS.findIndex(([position]) => position > at);
  if (next === -1) return { ...SHOTS[SHOTS.length - 1][1] };
  if (next === 0) return { ...SHOTS[0][1] };
  const [p0, a] = SHOTS[next - 1], [p1, b] = SHOTS[next];
  const share = ease((at - p0) / (p1 - p0));
  const mix = (key) => a[key] + (b[key] - a[key]) * share;
  return { zoom: mix('zoom'), lesion: mix('lesion'), follow: mix('follow') };
}

/** The thermometer: 0 at body temperature, 1 one degree warmer. */
export const tempAt = (at) => along(TEMP, at);

/**
 * Which stored run is on show and how much of it is written.
 *   run    'cool' | 'step' | 'warm'   body temperature, a stored temperature in between, one degree warmer
 *   step   which in-between temperature (0 is the coolest); only for run 'step'
 *   until  0..1 of the story's time window
 *   ghost  the body-temperature run stays on the picture, dashed, for comparison
 * steps: how many temperatures are stored strictly between the two. With none, the cool picture holds until the cut.
 */
export function signalAt(at, steps = 1) {
  check(at);
  const part = ([from, to]) => clamp01((at - from) / (to - from));
  if (at < STEP_RUN[0]) return { run: 'cool', step: 0, until: part(COOL_RUN), ghost: false };
  if (at < WARM_RUN[0]) {
    const count = Math.max(0, Math.floor(steps));
    if (!count) return { run: 'cool', step: 0, until: 1, ghost: false };
    const share = part(STEP_RUN) * count;
    const step = Math.min(count - 1, Math.floor(share));
    return { run: 'step', step, until: clamp01((share - step) / 0.9), ghost: true };
  }
  if (at < BACK_RUN[0]) return { run: 'warm', step: 0, until: part(WARM_RUN), ghost: true };
  return { run: 'cool', step: 0, until: part(BACK_RUN), ghost: false };
}

/** The eye chart and the shower: { chart, blur, water } each 0..1. */
export function pictureAt(at) {
  return { chart: along(CHART, at), blur: along(BLUR, at), water: along(WATER, at) };
}

/** How much of the fiber is shown, and how much of the damaged stretch's label. */
export function fiberAt(at) {
  return { fiber: along(FIBER, at), lesion: along(LESION, at) };
}
