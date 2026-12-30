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

// ---------- challenges: the two scoring rules fixed on top of the round-3 rewrite ----------
const CH = await import('../../web/js/challenges.js');
const chSrc = await readFile(new URL('../../web/js/challenges.js', import.meta.url), 'utf8');

test('challenges: a potassium-block rescue counts only at the temperature where the nerve failed', () => {
  const start = { lossPct: 13, tempC: 38, kBlockPct: 0, mechanism: 'all' };
  assert.equal(CH.rescueCredit(start, 25, 38, true), 'block');
  assert.equal(CH.rescueCredit(start, 25, 38.5, true), null, 'a 38.5 °C rescue is not credited for the 38 °C nerve');
  assert.equal(CH.rescueCredit(start, 25, 37.5, true), null, 'cooler and blocked at once: two things changed');
  assert.equal(CH.rescueCredit(start, 0, 37.5, true), 'cooling');
  assert.equal(CH.rescueCredit(start, 0, 38, true), null);
  assert.equal(CH.rescueCredit(start, 0, 38.5, true), null);
  for (const ok of [false, null, undefined]) {
    assert.equal(CH.rescueCredit(start, 25, 38, ok), null);
    assert.equal(CH.rescueCredit(start, 0, 37, ok), null);
  }
  // the card uses the rule, and the old "at least this warm" rule and hint are gone
  assert.match(chSrc, /const credit = rescueCredit\(start, st\.kBlockPct, t, ok\);/);
  assert.doesNotMatch(chSrc, /t >= start\.tempC/);
  assert.match(chSrc, /rescueProgress\(ok, got, ok && st\.kBlockPct > start\.kBlockPct && !credit\)/);
});

test('challenges: the heat-effect comparison counts only two looks at the same nerve', () => {
  const looks = CH.effectLooks();
  assert.equal(looks.see(13, 0, 'all', false).size, 0);
  assert.equal(looks.see(13, 0, 'na_inactivation', true).size, 1);
  // second effect, but with other damage: the first look no longer counts
  assert.deepEqual([...looks.see(9, 0, 'k_channels', true)], ['k_channels']);
  // back on the first nerve: starts again there too
  assert.deepEqual([...looks.see(13, 0, 'k_channels', true)], ['k_channels']);
  // another potassium block is another nerve
  assert.deepEqual([...looks.see(13, 25, 'na_inactivation', true)], ['na_inactivation']);
  assert.equal(looks.see(13, 25, 'all', false).size, 1); // "all" on the same nerve forgets nothing
  assert.deepEqual([...looks.see(13, 25, 'k_channels', true)].sort(), ['k_channels', 'na_inactivation']);
  assert.match(chSrc, /looks\.see\(snap\(st\.lossPct, index\.loss_pct\), st\.kBlockPct, st\.mechanism, mechs\.includes\(st\.mechanism\)\);/);
  assert.doesNotMatch(chSrc, /if \(mechs\.includes\(st\.mechanism\)\) seen\.add/);
});
