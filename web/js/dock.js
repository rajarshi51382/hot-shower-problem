// A small bar fixed to the bottom of the screen, so the nerve can be changed while reading the map,
// the challenges and the heat-effect switch. It shows only while the controls and the nerve are both
// off screen and the reader is between the top of #map and the bottom of #mechanism.
// No live region: the nerve already announces each result. The status line uses the failure map's rule.
import { findCurve, outcome, snap } from './map.js';
import { getJSON } from './data.js';
import { icon, iconHTML } from './icons.js';

const RANGE = ['map', 'mechanism']; // first and last section of the stretch where the dock may show

// One step: the stop nearest to value + delta, but always at least one stop in that direction.
// Returns null at the end of the range.
export function stepTo(stops, value, delta) {
  const i = stops.indexOf(snap(value, stops));
  let j = stops.indexOf(snap(value + delta, stops));
  if (j === i) j = i + Math.sign(delta);
  return j < 0 || j >= stops.length ? null : stops[j];
}

// "38.0 °C · 13% stripped · Signal fails" (short: "38.0 °C · 13% · Fails"); arrives is null when the map has no answer.
export function statusText(map, state) {
  const losses = [...map.loss_pct].sort((a, b) => a - b);
  const o = outcome(map, findCurve(map, state.mechanism, state.kBlockPct), snap(state.lossPct, losses), state.tempC);
  const arrives = o ? o.arrives : null;
  const temp = `${(Math.round(state.tempC * 10 + 1e-9) / 10).toFixed(1)}\u00a0°C`;
  const words = arrives === null ? 'No result on the map' : arrives ? 'Signal arrives' : 'Signal fails';
  const word = arrives === null ? 'No result' : arrives ? 'Arrives' : 'Fails';
  const loss = Number(state.lossPct.toFixed(2));
  return { text: `${temp} · ${loss}% stripped · ${words}`, short: `${temp} · ${loss}% · ${word}`, arrives };
}

export async function mount(parent, store) {
  const [index, map] = await Promise.all(['data/traces/index.json', 'data/failure_map.json'].map((u) => getJSON(u)));
  const temps = [...index.temps_c].sort((a, b) => a - b);
  const losses = [...index.loss_pct].sort((a, b) => a - b);

  const dock = document.createElement('div');
  dock.className = 'dock';
  dock.hidden = true;
  dock.setAttribute('role', 'region');
  dock.setAttribute('aria-label', 'Quick controls');
  dock.innerHTML = `
    <div class="dock-inner">
      <p class="dock-status"></p>
      <a class="dock-link" href="#controls"><span class="dock-link-text">Back to controls</span>${iconHTML('arrow-up', { className: 'icon-trail' })}</a>
      <div class="dock-btns"></div>
    </div>`;
  const status = dock.querySelector('.dock-status');
  const btns = dock.querySelector('.dock-btns');
  const buttons = [
    ['tempC', temps, -1, '−1\u00a0°C', '', 'Cool the nerve 1 degree'],
    ['tempC', temps, 1, '+1\u00a0°C', '', 'Warm the nerve 1 degree'],
    // The noun stays on phones too (a second, smaller line there: nerve.css), so "+1%" always says of what.
    // "stripped", not "myelin": "+1% myelin" would read as more myelin, the opposite of what the button does.
    ['lossPct', losses, -1, '−1%', 'stripped', 'Strip 1 percent less myelin'],
    ['lossPct', losses, 1, '+1%', 'stripped', 'Strip 1 percent more myelin'],
  ].map(([key, stops, delta, text, unit, label]) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'dock-btn';
    b.textContent = text;
    if (unit) b.append(' ', Object.assign(document.createElement('span'), { className: 'dock-noun', textContent: unit }));
    b.setAttribute('aria-label', label);
    const target = () => stepTo(stops, store.get()[key], delta);
    b.addEventListener('click', () => {
      const v = target();
      if (v !== null) store.set({ [key]: v });
    });
    btns.append(b);
    // aria-disabled, not disabled, so focus is not lost at the end of a range
    return () => b.setAttribute('aria-disabled', String(target() === null));
  });
  // Right after the map in the page, so Tab goes map, then the bar, then the challenges. Still fixed on screen.
  const mapSection = document.getElementById('map');
  if (mapSection && parent.contains(mapSection)) mapSection.after(dock); else parent.append(dock);

  function render(state) {
    const s = statusText(map, state);
    const span = (className, text) => Object.assign(document.createElement('span'), { className, textContent: text });
    // Only one of the two is displayed (motion.css), so screen readers hear one.
    status.replaceChildren(...(s.arrives === null ? [] : [span('result-icon', '')]), span('dock-long', s.text), span('dock-short', s.short));
    status.querySelector('.result-icon')?.append(icon(s.arrives ? 'check' : 'x'));
    status.classList.toggle('is-failing', s.arrives === false);
    status.classList.toggle('is-arriving', s.arrives === true);
    buttons.forEach((f) => f());
  }
  render(store.get());
  const unsubscribe = store.subscribe(render);

  // Which sections are on screen. The range is every section from #map to #mechanism, in page order.
  const controls = document.getElementById('controls');
  const nerve = document.getElementById('nerve');
  const sections = [...document.querySelectorAll('main > section')];
  const [a, z] = RANGE.map((id) => sections.findIndex((s) => s.id === id));
  const range = a >= 0 && z >= a ? sections.slice(a, z + 1) : [];
  const seen = new Map();
  const update = () => {
    if (dock.contains(document.activeElement)) return; // never hide the bar from under keyboard focus
    const show = range.some((s) => seen.get(s)) && ![controls, nerve].some((s) => s && seen.get(s));
    if (show === !dock.hidden) return;
    dock.hidden = !show;
  };
  const onFocusOut = () => setTimeout(update);
  // The link jumps to the controls: take focus there too, so the bar can hide behind the reader.
  dock.querySelector('.dock-link').addEventListener('click', () => {
    setTimeout(() => controls?.querySelector('h2[tabindex]')?.focus({ preventScroll: true }));
  });
  dock.addEventListener('focusout', onFocusOut);
  const observer = new IntersectionObserver((entries) => {
    for (const e of entries) seen.set(e.target, e.isIntersecting);
    update();
  });
  [controls, nerve, ...range].filter(Boolean).forEach((s) => observer.observe(s));
  // The bar's height, for the page's bottom padding and scroll-padding (motion.css).
  const html = document.documentElement;
  const resize = new ResizeObserver(() => { if (!dock.hidden) html.style.setProperty('--dock-h', `${dock.offsetHeight}px`); });
  resize.observe(dock);

  return () => {
    unsubscribe();
    observer.disconnect();
    resize.disconnect();
    dock.removeEventListener('focusout', onFocusOut);
    dock.remove();
    html.style.removeProperty('--dock-h');
  };
}
