// Evidence panel: the model's own checks, with the failed ones shown as plainly as the passed ones.
// Site contract: export mount(element, store). Reads web/data/checks.json and failure_map.json.
// Every number on the panel comes from those files. The short notes in NOTES hold no numbers and
// are shown only for the model version and status they were written for, so a changed model can
// never be described by a stale note.

const CHECKS_URL = new URL('../data/checks.json', import.meta.url);
const MAP_URL = new URL('../data/failure_map.json', import.meta.url);

export const STATUS = {
  pass: { label: 'Passed', cls: 'ev-pass' },
  fail: { label: 'Failed', cls: 'ev-fail' },
  reported: { label: 'Reported: no pass or fail rule', cls: 'ev-reported' },
};
export function statusOf(check) {
  if (check?.crashed) return { label: 'Did not run', cls: 'ev-fail' };
  return STATUS[check?.status] || { label: `Status: ${check?.status ?? 'unknown'}`, cls: 'ev-reported' };
}

// Plain-language reading of each result, hand-written for one model version. No numbers here.
export const NOTES_FOR = 'model-11d197d4';
export const NOTES = {
  'speed:fail': 'The healthy model fiber is slower than real nerve fibers of its size, as measured in cats. We did not adjust the model to make this pass.',
  'rescue_by_cooling:pass': 'Every damaged fiber that heat had blocked conducted again when it was cooled. The model has no injury process, so it could not have shown lasting harm.',
  'kblock:pass': 'With our main settings, blocking potassium channels raised the failure temperature at every amount of damage tested. With two other plausible settings for the nodes the gain was zero, so this is not evidence that a drug would help.',
  'even:reported': 'When the myelin is thinned evenly instead of stripped, the fiber tolerates far more loss. This check had no pass or fail rule; the direction found in each case is listed below.',
  'thin:fail': 'The model fiber is large. When we scaled it down, thin fibers failed only well above body temperature, and at the thinnest size the failure line changed shape. So the model does not show that thin fibers, such as those in the nerve of the eye, fail in this way.',
  'converge:pass': 'Running the model with finer steps in time and space did not change the answers.',
};
export function noteFor(check, modelVersion) {
  return modelVersion === NOTES_FOR ? NOTES[`${check.id}:${check.status}`] || '' : '';
}

export function countsText(checks) {
  const n = (s) => checks.filter((c) => c.status === s).length;
  const parts = [`${n('pass')} passed`, `${n('fail')} failed`];
  if (n('reported')) parts.push(`${n('reported')} had no pass or fail rule`);
  return `We ran ${checks.length} ${checks.length === 1 ? 'check' : 'checks'} on the model: ${parts.join(', ').replace(/, ([^,]*)$/, ' and $1')}.`;
}

const CASE_LABEL = {
  paranodal: 'Myelin stripped from three segments (the damage used on this site)',
  even_three: 'Myelin thinned evenly in the same three segments',
  even_rest: 'Myelin thinned evenly in every segment but the first',
  even_all: 'Myelin thinned evenly in every segment',
};
const DIRECTION = {
  hurts: 'warming hurts: the warmer the fiber, the less loss it tolerates',
  helps: 'warming helps: the warmer the fiber, the more loss it tolerates',
  mixed: 'mixed: warming helps over part of the range and hurts over the rest',
  'no effect': 'warming makes no difference',
  'not judged': 'not judged: in some runs the test signal never started, so they do not show a blocked signal',
};
/** Lines for the even-damage check, from its "directions" field. Empty when the field is absent. */
export function directionLines(check) {
  const d = check?.directions;
  if (!d || typeof d !== 'object') return [];
  return Object.entries(d).map(([id, dir]) => `${CASE_LABEL[id] || id.replace(/_/g, ' ')}: ${DIRECTION[dir] || dir}.`);
}

const deg = (x) => (Math.round(x * 10) / 10).toFixed(1);
/** How the map differs from the proposal's example nerve (12% stripped, failing by 38 °C). */
export function proposalText(map) {
  const curve = map?.curves?.find((c) => c.mechanism === 'all' && c.k_block_pct === 0);
  const i = map?.loss_pct?.indexOf(12);
  if (!curve || i == null || i < 0) return '';
  const t = curve.failure_temp_c?.[i];
  if (typeof t !== 'number') return 'Our proposal expected a nerve with 12% of its myelin stripped to fail between 37 and 38 °C. In this version of the model it does not fail in the range we tested.';
  if (t > 37 && t <= 38) return `Our proposal expected a nerve with 12% of its myelin stripped to fail between 37 and 38 °C. In this version of the model it fails at ${deg(t)} °C.`;
  return `Our proposal expected a nerve with 12% of its myelin stripped to fail between 37 and 38 °C. In this version of the model it fails at ${deg(t)} °C, so the story uses a nerve with slightly more damage.`;
}

function el(tag, attrs = {}, ...kids) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
  node.append(...kids.filter((k) => k != null && k !== ''));
  return node;
}

async function getJson(url) {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return r.json();
}

export async function mount(element) {
  element.classList.add('ev');
  const heading = el('h2', { class: 'ev-heading' }, element.getAttribute('aria-label') || 'Checks on the model');
  element.replaceChildren(heading, el('p', {}, 'Loading the checks…'));
  let doc;
  try {
    doc = await getJson(CHECKS_URL);
  } catch (err) {
    console.error('evidence.js: data load failed', err);
    element.replaceChildren(heading, el('p', { role: 'status' }, 'The results of the checks could not be loaded.'));
    return;
  }
  const map = await getJson(MAP_URL).catch(() => null);
  const checks = Array.isArray(doc.checks) ? doc.checks : [];
  const version = doc.meta?.model_version;

  const list = el('ul', { class: 'ev-list' });
  for (const c of checks) {
    const st = statusOf(c);
    const lines = directionLines(c);
    list.append(el('li', { class: `ev-check ${st.cls}` },
      el('h3', { class: 'ev-title' }, c.title),
      el('p', { class: 'ev-status' }, st.label),
      el('p', { class: 'ev-note' }, noteFor(c, version)),
      lines.length ? el('ul', { class: 'ev-directions' }, ...lines.map((t) => el('li', {}, t))) : null,
      el('details', { class: 'ev-details' },
        el('summary', {}, 'The rule and the numbers'),
        el('p', {}, el('strong', {}, 'Rule: '), c.expectation),
        el('p', {}, el('strong', {}, 'Result: '), c.result),
        el('p', { class: 'ev-command' }, el('strong', {}, 'How to rerun it: '), el('code', {}, c.evidence)))));
  }

  const about = el('a', { href: 'about.html#limits' }, 'the limits of this model');
  element.replaceChildren(
    heading,
    el('p', { class: 'ev-intro' }, `${countsText(checks)} A failed check is a place where this model does not match what we expected. We report those and did not tune the model to pass them.`),
    doc.meta?.fixture ? el('p', { class: 'sample-label' }, 'Sample data: these checks are made up.') : null,
    list,
    el('p', { class: 'ev-proposal' }, proposalText(map)),
    el('p', { class: 'ev-more' }, 'Read more about ', about, '.'),
  );
}
