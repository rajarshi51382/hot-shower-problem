// One small set of stroke icons, drawn inline so the page needs no icon font or image.
// Each icon is decorative: it always sits next to words that say the same thing.
const SVG_NS = 'http://www.w3.org/2000/svg';

const PATHS = {
  check: ['M20 6 9 17l-5-5'],
  x: ['M18 6 6 18', 'M6 6l12 12'],
  'arrow-down': ['M12 5v14', 'm19 12-7 7-7-7'],
  'arrow-up': ['M12 19V5', 'm5 12 7-7 7 7'],
  'arrow-right': ['M5 12h14', 'm12 5 7 7-7 7'],
  'chevron-down': ['m6 9 6 6 6-6'],
  info: ['M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20Z', 'M12 16v-4', 'M12 8h.01'],
  thermometer: ['M14 4v10.54a4 4 0 1 1-4 0V4a2 2 0 0 1 4 0Z'],
  'rotate-ccw': ['M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8', 'M3 3v5h5'],
};

export const ICON_NAMES = Object.keys(PATHS);

/** An aria-hidden inline SVG icon (24 viewBox, stroke 1.75, currentColor). */
export function icon(name, { className = '' } = {}) {
  const paths = PATHS[name];
  if (!paths) throw new Error(`icon: unknown name "${name}"`);
  const svg = document.createElementNS(SVG_NS, 'svg');
  const attrs = {
    viewBox: '0 0 24 24', width: '1em', height: '1em', fill: 'none', stroke: 'currentColor',
    'stroke-width': '1.75', 'stroke-linecap': 'round', 'stroke-linejoin': 'round',
    'aria-hidden': 'true', focusable: 'false', class: `icon icon-${name}${className ? ` ${className}` : ''}`,
  };
  for (const [k, v] of Object.entries(attrs)) svg.setAttribute(k, v);
  for (const d of paths) {
    const p = document.createElementNS(SVG_NS, 'path');
    p.setAttribute('d', d);
    svg.append(p);
  }
  return svg;
}

/** The same icon as an HTML string, for components that build markup with innerHTML. */
export function iconHTML(name, { className = '' } = {}) {
  const paths = PATHS[name];
  if (!paths) throw new Error(`icon: unknown name "${name}"`);
  return `<svg viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="1.75" ` +
    `stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false" ` +
    `class="icon icon-${name}${className ? ` ${className}` : ''}">${paths.map((d) => `<path d="${d}"/>`).join('')}</svg>`;
}
