// Behaviour fixes brought over from the site fix pass that have no test file of their own on main:
// the store, the heat-effect switch, the nerve's "warmer than before" sentence, the one-degree buttons.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createStore } from '../../web/js/store.js';
import { pickMechanism } from '../../web/js/mechanism.js';
import { changeText } from '../../web/js/nerve.js';

test('store: one subscriber throwing does not stop the others from hearing the change', (t) => {
  const errors = t.mock.method(console, 'error', () => {});
  const store = createStore({ a: 1 });
  const heard = [];
  store.subscribe(() => { throw new Error('redraw failed'); });
  store.subscribe((s) => heard.push(s.a));
  store.set({ a: 2 });
  assert.deepEqual(heard, [2]);
  assert.equal(store.get().a, 2);
  assert.equal(errors.mock.callCount(), 1);
});

test('mechanism: a value the data does not offer falls back to "all", else the first offered', () => {
  const ids = ['all', 'na_inactivation', 'k_channels'];
  assert.equal(pickMechanism('k_channels', ids), 'k_channels');
  assert.equal(pickMechanism('conductances', ids), 'all');
  assert.equal(pickMechanism('zzz', ['b', 'c']), 'b');
});

const at = (temp, over = {}) => ({ loss: 14, k: 0, temp, state: { mechanism: 'all' }, ...over });
const run = (arrives) => ({ arrives });
test('nerve: a signal that warming brings back is not explained as cooling', () => {
  const runs = [{ temp_c: 37, arrives: false }, { temp_c: 38, arrives: true }, { temp_c: 39, arrives: false }];
  const before = { at: at(37), run: run(false) };
  // warmed by one degree into a band where the model lets the signal through again
  const back = changeText(before, at(38), run(true), runs);
  assert.equal(back, '1\u00a0°C warmer than before, and the signal gets through again. Warmer still, it stops again.');
  assert.doesNotMatch(back, /Heat injures nothing/);
  // no hotter failure stored: no second sentence
  assert.equal(changeText(before, at(38), run(true), runs.slice(0, 2)), '1\u00a0°C warmer than before, and the signal gets through again.');
  // the ordinary cases keep main's wording
  assert.equal(changeText({ at: at(38), run: run(false) }, at(37), run(true), runs),
    '1\u00a0°C cooler than before, and the signal gets through. Heat injures nothing in this model.');
  assert.equal(changeText({ at: at(37), run: run(true) }, at(38), run(false), runs),
    '1\u00a0°C warmer than before, and the signal no longer gets through.');
  // nothing when the outcome did not flip, or when something other than temperature changed
  assert.equal(changeText({ at: at(37), run: run(true) }, at(38), run(true), runs), '');
  assert.equal(changeText({ at: at(37, { loss: 12 }), run: run(false) }, at(38), run(true), runs), '');
  assert.equal(changeText(null, at(38), run(true), runs), '');
});

test('controls: Warm and Cool switch off only at the ends of the range', async () => {
  // The buttons are built inside mount(), so this checks the rule in the source: the old rule switched
  // a button off whenever a whole degree did not fit, although the press still lands on the end stop.
  const src = await readFile(new URL('../../web/js/controls.js', import.meta.url), 'utf8');
  assert.match(src, /delta < 0 \? now <= temps\[0\] \+ 1e-9 : now >= temps\.at\(-1\) - 1e-9/);
  assert.doesNotMatch(src, /target\(\) < temps\[0\] - 1e-9 \|\| target\(\) > temps\.at\(-1\)/);
});
