import test from 'node:test';
import assert from 'node:assert/strict';
import { iconHTML, ICON_NAMES } from '../../web/js/icons.js';
import { mount, skeletonHTML } from '../../web/js/motion.js';

test('icons: the agreed set, decorative, stroke 1.75, currentColor', () => {
  for (const n of ['check', 'x', 'arrow-down', 'arrow-up', 'arrow-right', 'chevron-down', 'info', 'thermometer', 'rotate-ccw']) {
    assert.ok(ICON_NAMES.includes(n), n);
    const s = iconHTML(n);
    assert.match(s, /aria-hidden="true"/);
    assert.match(s, /focusable="false"/);
    assert.match(s, /stroke-width="1\.75"/);
    assert.match(s, /stroke="currentColor"/);
    assert.match(s, /viewBox="0 0 24 24"/);
  }
  assert.throws(() => iconHTML('nope'));
});

test('skeletons: geometry is hidden from screen readers, the status text is not', () => {
  for (const k of ['nerve', 'map', 'chart', 'controls']) {
    const s = skeletonHTML(k, 'Drawing <the> map…');
    assert.match(s, /role="status"/);
    assert.match(s, /class="skel-sr">Drawing &lt;the&gt; map…</);
    assert.match(s, /class="skel-shape" aria-hidden="true"/);
  }
  assert.throws(() => skeletonHTML('pie', 'x'));
});

test('motion: hides nothing without IntersectionObserver or with reduced motion', () => {
  const classes = new Set();
  const doc = { documentElement: { classList: { add: (c) => classes.add(c), remove: (c) => classes.delete(c) } }, querySelectorAll: () => [] };
  assert.equal(typeof mount(doc, { win: { matchMedia: () => ({ matches: false }) } }), 'function');
  assert.equal(classes.size, 0, 'no IntersectionObserver: no reveal-ready');
  mount(doc, { win: { IntersectionObserver: class {}, matchMedia: () => ({ matches: true }) } });
  assert.equal(classes.size, 0, 'reduced motion: no reveal-ready');
});
