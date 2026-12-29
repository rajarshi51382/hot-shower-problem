import test from 'node:test';
import assert from 'node:assert/strict';

class FakeElement {
  constructor(tag) {
    this.tag = tag; this.children = []; this.textContent = ''; this.className = '';
    this.classList = { add() {} };
  }
  append(...kids) { this.children.push(...kids); }
  prepend(...kids) { this.children.unshift(...kids); }
  replaceChildren(...kids) { this.children = kids; }
  setAttribute() {}
  text() { return [this.textContent, ...this.children.map((c) => c.text())].join('\n'); }
}
globalThis.document = { createElement: (tag) => new FakeElement(tag) };

const { mount, readChecks, summarize } = await import('../../web/js/evidence.js');

const checks = ['pass', 'fail', 'reported'].map((status, i) => ({
  id: `c${i}`, title: `Title ${i}`, expectation: `Expected ${i}`,
  result: i, status, evidence: `Evidence ${i}`,
}));
const json = (data) => async () => ({ ok: true, json: async () => data });

async function render(fetchStub) {
  globalThis.fetch = fetchStub;
  const root = new FakeElement('section');
  await mount(root, {});
  return root.text();
}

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
    assert.ok(text.includes('could not be loaded'));
    assert.ok(text.includes('safe temperature'));
  }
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
