// Section entrances: each section's contents fade up a few pixels the first time it scrolls into view.
// Safety nets, so text is never left hidden:
// - Nothing is hidden unless this script runs, motion is allowed and IntersectionObserver exists
//   (the hiding CSS only applies under html.reveal-ready).
// - A section is shown once 10% of it is on screen, or as soon as it is reached by a jump link.
// - FALLBACK_MS after mounting, and on every check after that, any section at or above the screen is shown.
// - If motion is turned off later, everything is shown at once.
const FALLBACK_MS = 1500;
const STAGGER_MAX = 8; // children after this share the last delay

export function mount(root = document, { win = globalThis } = {}) {
  const doc = root.documentElement ? root : document;
  const html = doc.documentElement;
  const reduced = win.matchMedia?.('(prefers-reduced-motion: reduce)');
  if (!('IntersectionObserver' in win) || !reduced || reduced.matches) return () => {};

  const sections = [...doc.querySelectorAll('main > section, footer')];
  const show = (s) => {
    if (s.classList.contains('is-in')) return;
    [...s.children].forEach((c, i) => c.style.setProperty('--reveal-i', String(Math.min(i, STAGGER_MAX))));
    s.classList.add('is-in');
    observer.unobserve(s);
  };
  const showAll = () => sections.forEach(show);
  const showReached = () => {
    const h = win.innerHeight || html.clientHeight;
    for (const s of sections) if (s.getBoundingClientRect().top < h) show(s);
  };

  const observer = new win.IntersectionObserver((entries) => {
    for (const e of entries) if (e.isIntersecting) show(e.target);
  }, { threshold: 0.1 });
  // Sections already on screen when the page opens are shown right away, without waiting for a frame.
  html.classList.add('reveal-ready');
  sections.forEach((s) => observer.observe(s));
  showReached();

  const timer = win.setTimeout(() => { showReached(); win.addEventListener('scroll', onScroll, { passive: true }); }, FALLBACK_MS);
  // Cheap backstop for very tall sections whose 10% never fits on screen at once.
  let ticking = false;
  function onScroll() {
    if (ticking) return;
    ticking = true;
    win.requestAnimationFrame(() => { ticking = false; showReached(); });
  }
  const onMotion = () => { if (reduced.matches) showAll(); };
  reduced.addEventListener?.('change', onMotion);
  win.addEventListener('beforeprint', showAll);

  return () => {
    win.clearTimeout(timer);
    observer.disconnect();
    win.removeEventListener('scroll', onScroll);
    win.removeEventListener('beforeprint', showAll);
    reduced.removeEventListener?.('change', onMotion);
    showAll();
    html.classList.remove('reveal-ready');
  };
}

// ---------- loading skeletons ----------
// Grey shapes in the geometry of what is coming, plus a status line that screen readers hear.
const SHAPES = {
  nerve: () => `<div class="skel-bars">${'<span class="skel-block"></span>'.repeat(9)}</div>
    <div class="skel-player"><span class="skel-block"></span><span class="skel-block"></span></div>`,
  map: () => '<div class="skel-plot"><span class="skel-block"></span></div>',
  chart: () => '<div class="skel-plot"><span class="skel-block"></span></div><span class="skel-block skel-line"></span><span class="skel-block skel-line is-short"></span>',
  controls: () => '<div class="skel-row"><span class="skel-block"></span><span class="skel-block"></span></div>'.repeat(3),
};

/** HTML for a skeleton of the given kind ('nerve' | 'map' | 'chart' | 'controls') with hidden status text. */
export function skeletonHTML(kind, label) {
  const shape = SHAPES[kind];
  if (!shape) throw new Error(`skeleton: unknown kind "${kind}"`);
  const safe = String(label).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  return `<div class="skel skel-${kind}" role="status"><span class="skel-sr">${safe}</span>` +
    `<div class="skel-shape" aria-hidden="true">${shape()}</div></div>`;
}
