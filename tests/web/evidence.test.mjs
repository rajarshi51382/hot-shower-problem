import test from 'node:test';
import assert from 'node:assert/strict';

class FakeElement {
  constructor(tag) {
    this.tag = tag; this.children = []; this.textContent = ''; this.className = '';
    this.classList = { add() {} };
    this.ownerDocument = fakeDocument;
  }
  append(...kids) { this.children.push(...kids); }
  prepend(...kids) { this.children.unshift(...kids); }
  replaceChildren(...kids) { this.children = kids; }
  setAttribute(k, v) { (this.attrs ??= {})[k] = v; }
  removeAttribute(k) { if (this.attrs) delete this.attrs[k]; }
  addEventListener(type, fn) { (this.listeners ??= {})[type] = fn; }
  all(out = []) { for (const c of this.children) { out.push(c); c.all(out); } return out; }
  text() { return [this.textContent, ...this.children.map((c) => c.text())].join('\n'); }
}
// No global document: like any non-browser caller, data.js then fetches fresh each time.
const fakeDocument = { createElement: (tag) => new FakeElement(tag) };

const { mount, readChecks, summarize } = await import('../../web/js/evidence.js');

const checks = ['pass', 'fail', 'reported'].map((status, i) => ({
  id: `c${i}`, title: `Title ${i}`, expectation: `Expected ${i}`,
  result: i, status, evidence: `Evidence ${i}`,
}));
const json = (data) => async () => ({ ok: true, json: async () => data });

async function renderRoot(fetchStub) {
  globalThis.fetch = fetchStub;
  const root = new FakeElement('section');
  await mount(root, {});
  return root;
}
const render = async (fetchStub) => (await renderRoot(fetchStub)).text();

test('every check is shown, including failures and a result of 0', async () => {
  const text = await render(json({ meta: { fixture: false }, checks }));
  for (const c of checks) {
    assert.ok(text.includes(c.title));
    assert.ok(text.includes(c.evidence));
  }
  assert.ok(text.includes('1 passed, 1 failed, 1 reported'));
  assert.ok(!text.includes('Not given'));
});

test('the sample label appears only for sample data', async () => {
  assert.ok((await render(json({ meta: { fixture: true }, checks }))).includes('Sample data'));
  assert.ok(!(await render(json({ meta: { fixture: false }, checks }))).includes('Sample data'));
});

test('an unknown status is an error, not a silently missing check', () => {
  assert.throws(() => readChecks({ checks: [{ status: 'skipped' }] }), /unknown status/);
  assert.throws(() => readChecks({}), /no list of checks/);
});

test('failed loads show an error and keep the limits visible', async (t) => {
  t.mock.method(console, 'error', () => {});
  const stubs = [
    async () => ({ ok: false, status: 404 }),
    async () => { throw new Error('offline'); },
    json({}),
  ];
  for (const stub of stubs) {
    const text = await render(stub);
    assert.ok(text.includes('We couldn\u2019t load the model\u2019s checks. Try again.'));
    assert.ok(text.includes('safe temperature'));
  }
});

test('a failed load is an alert with a Try again button that fetches again', async (t) => {
  t.mock.method(console, 'error', () => {});
  const root = await renderRoot(async () => { throw new Error('offline'); });
  const status = root.all().find((n) => n.className === 'evidence__summary');
  assert.equal(status.attrs.role, 'alert');
  const retry = root.all().find((n) => n.tag === 'button');
  assert.equal(retry.textContent, 'Try again');
  globalThis.fetch = json({ meta: { fixture: false }, checks });
  await retry.listeners.click();
  const text = root.text();
  assert.ok(text.includes('1 passed, 1 failed, 1 reported'));
  assert.ok(!text.includes('Try again'));
  assert.equal(status.attrs.role, undefined);
  for (const c of checks) assert.ok(text.includes(c.title));
});

test('impact lead comes first; limits come before the groups; Fail is shown before Pass', async () => {
  const root = await renderRoot(json({ meta: { fixture: false }, checks }));
  const text = root.text();
  const at = (needle) => { const i = text.indexOf(needle); assert.ok(i >= 0, needle); return i; };
  const lead = 'A model about living with MS should show where it falls short. Every check is listed here, including the ones it failed.';
  assert.equal(root.children[1].textContent, lead);
  assert.ok(at(lead) < at('3 checks: 1 passed'));
  assert.ok(at('3 checks: 1 passed') < at('What the model cannot tell you'));
  assert.ok(at('What the model cannot tell you') < at('What the model does not get right'));
  assert.ok(at('What the model does not get right') < at('\nWhat the model gets right\n'));
  assert.ok(at('\nWhat the model gets right\n') < at('Reported, with no pass mark'));
  assert.ok(at('Reported, with no pass mark') < at('Published work behind the main idea'));
});

test('every status keeps its word; the marks are a tick, a cross and a bar, never a ring', async () => {
  const root = await renderRoot(json({ meta: { fixture: false }, checks }));
  const rows = root.all().filter((n) => n.className.startsWith('evidence-check evidence-check--'));
  assert.equal(rows.length, 3 + 6); // three checks and six published findings
  const seen = {};
  for (const status of ['pass', 'fail', 'reported']) {
    const row = rows.find((n) => n.className.endsWith(`--${status}`));
    const word = row.children[0];
    assert.equal(word.className, 'evidence-check__status');
    assert.equal(word.text().trim(), { pass: 'Pass', fail: 'Fail', reported: 'Reported' }[status]);
    const mark = word.children[0];
    assert.equal(mark.attrs['aria-hidden'], 'true');
    seen[status] = mark.innerHTML;
  }
  assert.match(seen.pass, /icon-check/);
  assert.match(seen.fail, /icon-x/);
  assert.match(seen.reported, /icon-bar/);
  // Same drawing box and weight for all three: only the path differs.
  const strip = (h) => h.replace(/class="[^"]*"/, '').replace(/<path[^>]*\/>/g, '').replace(/ stroke-linejoin="round"/, '');
  assert.equal(strip(seen.pass), strip(seen.fail));
  assert.equal(strip(seen.fail), strip(seen.reported));
  const css = await (await import('node:fs/promises')).readFile(new URL('../../web/css/evidence.css', import.meta.url), 'utf8');
  assert.doesNotMatch(css, /evidence-check--pass[^{]*\{[^}]*border-radius:\s*50%/);
  // No rule makes a failing row smaller, lighter or hidden.
  assert.doesNotMatch(css, /evidence-(check|group|tally__link)--fail[^{]*\{[^}]*(font-size|opacity|display:\s*none|font-weight)/);
});

test('three tallies link to the three groups, Fail first, and only when there are checks', async () => {
  const root = await renderRoot(json({ meta: { fixture: false }, checks }));
  const links = root.all().filter((n) => n.tag === 'a' && String(n.href).startsWith('#evidence-'));
  assert.deepEqual(links.map((a) => a.href), ['#evidence-fail', '#evidence-pass', '#evidence-reported']);
  assert.deepEqual(links.map((a) => a.text().replace(/\s+/g, ' ').trim()), ['1 Fail', '1 Pass', '1 Reported']);
  const ids = root.all().filter((n) => n.tag === 'section' && n.id).map((n) => n.id);
  assert.deepEqual(ids, ['evidence-fail', 'evidence-pass', 'evidence-reported']);
  const empty = await renderRoot(json({ checks: [] }));
  assert.equal(empty.all().filter((n) => n.tag === 'nav').length, 0);
  assert.ok(empty.text().includes('No checks have been run yet.'));
});

test('an empty list says no checks have been run', () => {
  assert.equal(summarize([]), 'No checks have been run yet.');
});

test('a plain explanation is shown only for the status it was written for', async () => {
  const check = { id: 'speed', title: 'Speed', expectation: 'x', result: 'y', evidence: 'z' };
  const failed = await render(json({ checks: [{ ...check, status: 'fail' }] }));
  const passed = await render(json({ checks: [{ ...check, status: 'pass' }] }));
  assert.ok(failed.includes('do not rely on this model for timing'));
  assert.ok(!passed.includes('do not rely on this model for timing'));
});

test('fetches through data.js, has no live region, and names each details disclosure', async () => {
  const { readFile } = await import('node:fs/promises');
  const src = await readFile(new URL('../../web/js/evidence.js', import.meta.url), 'utf8');
  assert.match(src, /import \{ getJSON \} from "\.\/data\.js"/);
  assert.doesNotMatch(src, /await fetch\(/);
  assert.doesNotMatch(src, /role", "status"/);
  const text = await render(json({ checks: [{ id: 'kblock', title: 'K block', status: 'pass', expectation: 'x', result: 'y', evidence: 'z' }] }));
  assert.ok(text.includes('Technical details\n: K block'));
  assert.ok(text.includes('with our main settings. How much it helps, and with some node settings whether it helps at all, depends on uncertain inputs.'));
});
