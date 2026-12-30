// The hero's playhead: scroll position inside the pinned opening sheet becomes one number p (0..1).
// One passive scroll listener and one requestAnimationFrame per scroll event; no wheel capture, no snapping,
// no smooth scrolling. The sheet is pinned (html.reel-ready) only while the fit rule holds; otherwise the
// header is an ordinary block and the hero button is the only way to change state.
// Under reduced motion this adds html.reduced-motion, never pins, and does nothing else.

const root = document.documentElement;
const reduce = window.matchMedia('(prefers-reduced-motion: reduce)');
const MIN_HEIGHT = 620;   // shorter viewports get the still sheet
const AT_TOP = 4;         // px: the pin is only switched on at the top, so the page never jumps under a reader

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

export function motionAllowed() { return !reduce.matches; }

function syncClass() { root.classList.toggle('reduced-motion', reduce.matches); }
syncClass();
if (reduce.addEventListener) reduce.addEventListener('change', syncClass);
else if (reduce.addListener) reduce.addListener(syncClass);

/**
 * run: the tall .plate-run; frame: the sticky .plate-frame inside it.
 * ready(): true once the data is drawn and the two runs differ.
 * worstCase(measure): calls measure() with the sheet's tallest text in place and returns its result.
 * onScroll(p): called with the playhead while pinned. onRelease(): called when the pin is switched off.
 */
export function startPlayhead({ run, frame, ready, worstCase, onScroll, onRelease }) {
  let pinned = false, wanted = false, released = false, raf = 0;

  // The small viewport height (100svh) in px, read from a zero-width probe: the pinned frame is exactly this tall.
  const probe = document.createElement('div');
  probe.className = 'plate-probe';
  probe.setAttribute('aria-hidden', 'true');
  run.append(probe);

  const limit = () => probe.offsetHeight || window.innerHeight;
  const top = () => run.getBoundingClientRect().top + window.scrollY;
  const travel = () => Math.max(1, run.offsetHeight - frame.offsetHeight);
  const progress = () => clamp((window.scrollY - top()) / travel(), 0, 1);
  // The frame's children never shrink, so their heights add up to what the sheet needs.
  const needed = () => [...frame.children].reduce((sum, child) => sum + child.offsetHeight, 0);

  function fits() {
    if (released || reduce.matches || !ready()) return false;
    const room = limit();
    if (room < MIN_HEIGHT) return false;
    if (pinned) return worstCase(needed) <= room + 1;
    // Not pinned: the frame is at least 100svh tall and grows with its content.
    return worstCase(() => Math.max(needed(), frame.scrollHeight)) <= room + 1;
  }

  function pin() {
    pinned = true;
    root.classList.add('reel-ready');
    onScroll(progress());
  }

  function unpin() {
    const inside = window.scrollY < top() + travel();
    const start = top();
    pinned = false;
    root.classList.remove('reel-ready');
    if (inside && window.scrollY > start) window.scrollTo(0, start);   // keep the sheet in view
    onRelease();
  }

  function evaluate() {
    wanted = fits();
    if (!wanted && pinned) unpin();
    else if (wanted && !pinned && window.scrollY <= top() + AT_TOP) pin();
  }

  function update() {
    if (!pinned) {
      if (wanted && window.scrollY <= top() + AT_TOP) pin();
      return;
    }
    onScroll(progress());
  }

  function scrolled() {
    if (raf || (!pinned && !wanted)) return;
    raf = requestAnimationFrame(() => { raf = 0; update(); });
  }

  window.addEventListener('scroll', scrolled, { passive: true });
  window.addEventListener('resize', () => { evaluate(); update(); });
  const onMotionChange = () => evaluate();
  if (reduce.addEventListener) reduce.addEventListener('change', onMotionChange);
  else if (reduce.addListener) reduce.addListener(onMotionChange);
  // A notice appearing (the sample-data band) changes what fits.
  if (typeof MutationObserver === 'function') {
    new MutationObserver(evaluate).observe(frame, { attributes: true, attributeFilter: ['hidden'], subtree: true });
  }

  evaluate();
  return { evaluate, isPinned: () => pinned };
}
