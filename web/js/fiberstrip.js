// A small drawing of the story's model fiber: myelin sleeves between nodes, with a damaged
// stretch in the middle. A highlight pulse runs along it and either reaches the end ("Signal
// arrives") or stops in the first damaged segment ("Signal fails"). The caller decides which,
// from model data; this file only draws. Styles live in story.css (.fs-*).
//
// Damage is drawn the way the model applies it (and the way nerve.js draws it): myelin is
// stripped from both ENDS of each damaged segment, next to the nodes, so the sleeve is shorter
// and bare axon shows at both ends. It is a picture, not to scale.

const SVG_NS = 'http://www.w3.org/2000/svg';

export const W = 310;
const Y = 16;
const X0 = 6;
const PITCH = 38;
const SLEEVE = 30;
const STRIP = 4; // bare axon drawn at each end of a damaged sleeve
export const COUNT = 8;
export const HURT = [3, 4, 5]; // three neighboring damaged segments, as in the story text
export const START_X = 2;
export const END_X = W - 8;
const DURATION_MS = 1400; // start to end; a stop partway takes a share of it

/** Sleeves to draw: { x, width, hurt, bare: [[x1, x2], ...] }. */
export function geometry(hurt = HURT) {
  return Array.from({ length: COUNT }, (_, i) => {
    const x = X0 + i * PITCH;
    const isHurt = hurt.includes(i);
    return isHurt
      ? { x: x + STRIP, width: SLEEVE - 2 * STRIP, hurt: true, bare: [[x, x + STRIP], [x + SLEEVE - STRIP, x + SLEEVE]] }
      : { x, width: SLEEVE, hurt: false, bare: [] };
  });
}

/** Where the pulse ends: the far end if the signal arrives, else the middle of the first damaged segment. */
export function endX(arrives, hurt = HURT) {
  if (arrives || !hurt.length) return END_X;
  return X0 + Math.min(...hurt) * PITCH + SLEEVE / 2;
}

function svg(tag, attrs = {}) {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
  return node;
}

/**
 * Draw the strip into container. Returns { update({ arrives, animate }), destroy() }.
 * The whole drawing is aria-hidden: callers state the outcome in words elsewhere.
 */
export function createFiberStrip(container, { hurt = HURT } = {}) {
  const box = document.createElement('div');
  box.className = 'fs';
  box.setAttribute('aria-hidden', 'true');
  const pic = svg('svg', { class: 'fs-svg', viewBox: `0 0 ${W} 32`, focusable: 'false' });
  pic.append(svg('line', { class: 'fs-axon', x1: START_X, y1: Y, x2: END_X, y2: Y }));
  const trail = svg('line', { class: 'fs-trail', x1: START_X, y1: Y, x2: START_X, y2: Y });
  pic.append(trail);
  for (const s of geometry(hurt)) {
    for (const [a, b] of s.bare) pic.append(svg('line', { class: 'fs-bare', x1: a, y1: Y, x2: b, y2: Y }));
    pic.append(svg('rect', { class: s.hurt ? 'fs-sleeve is-hurt' : 'fs-sleeve', x: s.x, y: Y - 8, width: s.width, height: 16, rx: s.hurt ? 6 : 8 }));
  }
  for (let i = 0; i < COUNT - 1; i++) {
    pic.append(svg('circle', { class: 'fs-node', cx: X0 + i * PITCH + SLEEVE + (PITCH - SLEEVE) / 2, cy: Y, r: 2.5 }));
  }
  const end = svg('circle', { class: 'fs-end', cx: END_X, cy: Y, r: 4 });
  const pulse = svg('circle', { class: 'fs-pulse', cx: START_X, cy: Y, r: 5 });
  const stopX = endX(false, hurt);
  const cross = svg('g', { class: 'fs-cross' });
  cross.append(
    svg('path', { class: 'fs-cross-halo', d: `M${stopX - 6} ${Y - 6}l12 12M${stopX + 6} ${Y - 6}l-12 12` }),
    svg('path', { class: 'fs-cross-line', d: `M${stopX - 6} ${Y - 6}l12 12M${stopX + 6} ${Y - 6}l-12 12` }),
  );
  pic.append(end, pulse, cross);
  const label = document.createElement('p');
  label.className = 'fs-label';
  box.append(pic, label);
  container.append(box);

  let frame = 0;
  const reduced = () => globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

  function place(x) {
    pulse.setAttribute('cx', x);
    trail.setAttribute('x2', x);
  }

  function finish(arrives) {
    place(endX(arrives, hurt));
    box.classList.toggle('is-arrived', arrives);
    box.classList.toggle('is-stopped', !arrives);
    box.classList.remove('is-moving');
    label.textContent = arrives ? 'Signal arrives' : 'Signal fails'; // the page's two outcome words: arrives, fails
    // Line the label up under the end dot or under the cross.
    label.style.textAlign = arrives ? 'right' : 'left';
    label.style.paddingLeft = arrives ? '0' : `calc(${(stopX / W) * 100}% - 2.5em)`;
  }

  function update({ arrives, animate = true }) {
    cancelAnimationFrame(frame);
    const target = endX(arrives, hurt);
    if (!animate || reduced() || typeof requestAnimationFrame !== 'function') return finish(arrives);
    box.classList.remove('is-arrived', 'is-stopped');
    box.classList.add('is-moving');
    label.textContent = '';
    const ms = DURATION_MS * (target - START_X) / (END_X - START_X);
    let t0 = null;
    const tick = (now) => {
      if (t0 === null) t0 = now;
      const p = Math.min(1, (now - t0) / ms);
      if (p >= 1 || reduced()) return finish(arrives);
      place(START_X + (target - START_X) * p);
      frame = requestAnimationFrame(tick);
    };
    place(START_X);
    frame = requestAnimationFrame(tick);
  }

  return {
    update,
    destroy() { cancelAnimationFrame(frame); box.remove(); },
  };
}
