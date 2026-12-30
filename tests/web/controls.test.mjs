// Controls (web/js/controls.js), the quick-controls bar's labels (web/js/dock.js) and the story strip's
// label (web/js/fiberstrip.js): copy and order, read from the source. Behaviour is covered in the browser
// by tests/web/nerve.test.mjs and tests/e2e/run.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (name) => readFileSync(new URL(`../../web/${name}`, import.meta.url), 'utf8');
const controls = read('js/controls.js');
const dock = read('js/dock.js');
const strip = read('js/fiberstrip.js');
const css = read('css/nerve.css');

test('controls open with the person, then the model: impact line, then the lead, word for word', () => {
  const impact = 'When enough signals like this one slow down or fail, symptoms can return for a while <a href="about.html#ref-2" aria-label="Reference 2">[2]</a>.';
  const lead = 'Myelin insulates a nerve. In this model, where some of it is lost, a little warmth can stop the signal.';
  const h = controls.indexOf('<h2 tabindex="-1">Can the signal get through?</h2>');
  const i = controls.indexOf(`<p class="ctl-impact">${impact}</p>`);
  const l = controls.indexOf(`<p class="ctl-lead">${lead}</p>`);
  assert.ok(h > 0 && i > h && l > i, 'heading, impact, lead in that order');
  assert.match(read('about.html'), /id="ref-2"/, 'the cited reference exists on the about page');
  assert.doesNotMatch(impact, /https?:|^\//, 'relative link only');
});

test('help text that must not change is still there, word for word', () => {
  assert.ok(controls.includes("'Potassium channels help reset the nerve after each signal. Blocking some makes each pulse last longer. A share of channels, not a drug dose.'"));
  assert.ok(controls.includes("'Temperature of the nerve itself, not of the water.'"));
});

test('the readout names the model and uses the two outcome words', () => {
  assert.ok(controls.includes('`Model nerve at ${degrees(state.tempC)}, ${tidy(state.lossPct)}% stripped: `'));
  assert.ok(controls.includes("arrives ? 'the signal arrives.' : 'the signal fails.'"));
  assert.doesNotMatch(controls, /the signal gets through\.'/);
  // Not by colour alone: a check or a cross goes with the word.
  assert.ok(controls.includes("icon(arrives ? 'check' : 'x')"));
});

test('quick-controls myelin buttons keep a visible noun at every width, and it cannot read as "more myelin"', () => {
  assert.ok(dock.includes("['lossPct', losses, -1, '−1%', 'stripped', 'Strip 1 percent less myelin']"));
  assert.ok(dock.includes("['lossPct', losses, 1, '+1%', 'stripped', 'Strip 1 percent more myelin']"));
  assert.ok(dock.includes("className: 'dock-noun'"));
  assert.doesNotMatch(dock, /dock-unit/, 'the class that narrow screens hide is no longer used');
  const narrow = css.match(/\.dock-btn \.dock-noun \{([^}]*)\}/)?.[1] ?? '';
  assert.match(narrow, /display: block/);
  assert.match(narrow, /font-size: \.75rem/, '12 px, the smallest text allowed');
});

test('the story strip uses the page\'s outcome words', () => {
  assert.ok(strip.includes("'Signal arrives' : 'Signal fails'"));
  assert.doesNotMatch(strip, /'Signal stops'/);
});

test('one bar language: the phone result bar is lifted white under an ink rule and reserves its own room', () => {
  const bar = css.match(/\n\.nv-bar \{([^}]*)\}/)?.[1] ?? '';
  assert.match(bar, /background: var\(--lift/);
  assert.match(bar, /border-top: var\(--rule-w[^;]*solid var\(--ink\)/);
  assert.match(bar, /pointer-events: none/);
  assert.match(css, /html:has\(\.nv-bar:not\(\[hidden\]\)\) body \{ padding-bottom: 4rem; \}/);
});

test('motion in nerve.css sits inside prefers-reduced-motion: no-preference', () => {
  // Strip every no-preference block, then nothing that moves may be left.
  let rest = css, at;
  while ((at = rest.indexOf('@media (prefers-reduced-motion: no-preference)')) >= 0) {
    let depth = 0, i = rest.indexOf('{', at);
    do { if (rest[i] === '{') depth++; if (rest[i] === '}') depth--; i++; } while (depth > 0);
    rest = rest.slice(0, at) + rest.slice(i);
  }
  assert.doesNotMatch(rest, /\b(animation|transition)\s*:/);
});
