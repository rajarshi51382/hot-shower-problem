// Run: node --test "tests/web/*.test.mjs"
// The mount() tests at the end run the real component in headless Chrome or Edge (set
// CHROME=/path/to/chrome if it is not found; without a browser they are skipped). They serve their
// own made-up failure map, so they do not depend on web/data.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, extname, resolve, sep, posix } from 'node:path';
import { fileURLToPath } from 'node:url';
import { pickLoss, resultAt, STEPS, SAFETY, COOL_C, WARM_C, mount } from '../../web/js/story.js';

const real = JSON.parse(await readFile(new URL('../../web/data/failure_map.json', import.meta.url), 'utf8'));

// One curve (all mechanisms, no potassium block) from a list of failure temperatures.
const makeMap = (fails) => ({
  meta: { fixture: true, t_min_c: 33, t_max_c: 45 },
  loss_pct: fails.map((_, i) => i * 4),
  k_block_pct: [0], mechanisms: ['all'],
  curves: [{ mechanism: 'all', k_block_pct: 0, failure_temp_c: fails, status: fails.map((f) => (f === null ? 'conducts_to_max' : 'ok')) }],
});

test('exports mount(element, store)', () => {
  assert.equal(typeof mount, 'function');
  assert.equal(mount.length, 2);
});

// The same, with the simulated arrives grid: rows[i] lists the temperatures at which loss i fails.
const TEMPS = Array.from({ length: 25 }, (_, i) => 33 + i * 0.5);
const gridMap = (rows, { fails = rows.map(() => null), status = rows.map(() => 'ok') } = {}) => ({
  meta: { fixture: true, t_min_c: 33, t_max_c: 45 },
  loss_pct: rows.map((_, i) => i), temps_c: TEMPS,
  k_block_pct: [0], mechanisms: ['all'],
  curves: [{ mechanism: 'all', k_block_pct: 0, failure_temp_c: fails, status,
    arrives: rows.map((failing) => TEMPS.map((t) => !failing(t))) }],
});
const never = () => false;
const from = (ft) => (t) => t >= ft;

test('resultAt follows the threshold rule on made-up data (no data file needed)', () => {
  const map = makeMap([null, 37.5, 35]);
  assert.equal(resultAt(map, 4, COOL_C), true);
  assert.equal(resultAt(map, 4, WARM_C), false);
  assert.equal(resultAt(map, 0, WARM_C), true);
  assert.equal(resultAt(map, 8, COOL_C), false);
});

test('with an arrives grid, the grid decides, not failure_temp_c', () => {
  // failure_temp_c says 1% fails from 40 and 2% from 37.5; the grid says the opposite.
  const map = gridMap([never, from(37.5), from(40)], { fails: [null, 40, 37.5], status: ['conducts_to_max', 'ok', 'ok'] });
  assert.equal(pickLoss(map), 1);
  assert.equal(resultAt(map, 1, COOL_C), true);
  assert.equal(resultAt(map, 1, WARM_C), false);
  assert.equal(resultAt(map, 2, WARM_C), true);
});

test('a nerve that already failed at a cooler temperature is not Maya\'s nerve', () => {
  // Fails 35.5-36.5, gets through again at 37-37.5, fails from 38.
  const band = (t) => (t >= 35.5 && t <= 36.5) || t >= 38;
  assert.equal(pickLoss(gridMap([never, band], { fails: [null, 35.5], status: ['conducts_to_max', 'ok'] })), null);
  // A clean neighbor is used even when the middle of the candidates is a band nerve.
  const mixed = gridMap([never, from(37.5), band, band], { fails: [null, 37.5, 35.5, 35.5], status: ['conducts_to_max', 'ok', 'ok', 'ok'] });
  assert.equal(pickLoss(mixed), 1);
  assert.equal(resultAt(mixed, 2, COOL_C), true); // the grid still reports what happens at 37
});

test('a nerve that fails at the coldest temperature tested is not Maya\'s nerve', () => {
  const band = (t) => t < 37 || t >= 38; // arrives only at 37 and 37.5
  assert.equal(pickLoss(gridMap([never, band], { fails: [null, null], status: ['conducts_to_max', 'fails_at_min'] })), null);
});

test('a file with the wrong shape throws in pickLoss (mount turns that into its error message)', () => {
  assert.throws(() => pickLoss({}));
  assert.throws(() => pickLoss(null));
});

test('in the current data, the chosen nerve arrives when cool and fails one degree warmer', () => {
  const loss = pickLoss(real);
  if (loss === null) return; // real results may have no such nerve; the page then says so
  assert.ok(real.loss_pct.includes(loss));
  assert.equal(resultAt(real, loss, COOL_C), true);
  assert.equal(resultAt(real, loss, WARM_C), false);
});

test('the nerve is chosen from the data, not fixed', () => {
  assert.equal(pickLoss(makeMap([null, 37.5, 35])), 4);
  assert.equal(pickLoss(makeMap([null, 41, 37.5, 35])), 8);
});

test('if several qualify, the middle one is used', () => {
  assert.equal(pickLoss(makeMap([null, 37.9, 37.5, 37.2, 35])), 8);
});

test('failing exactly at 38 counts as failing; failing exactly at 37 does not qualify', () => {
  assert.equal(pickLoss(makeMap([null, 38])), 4);
  assert.equal(pickLoss(makeMap([null, 37])), null);
});

test('no qualifying nerve, or no matching curve, gives null rather than an invented one', () => {
  assert.equal(pickLoss(makeMap([null, 40, 36])), null);
  assert.equal(pickLoss({ ...makeMap([null, 37.5]), curves: [] }), null);
});

test('the story warms once by one degree, then cools back', () => {
  assert.deepEqual(STEPS.map((s) => s.tempC), [37, 37, 38, 37, 37]);
  assert.equal(WARM_C - COOL_C, 1);
});

test('wording: a made-up person, no myelin number in the text, safety line present', () => {
  assert.match(STEPS[0].body, /made-up person/);
  for (const s of STEPS) assert.doesNotMatch(s.title + s.body, /\d/);
  assert.match(SAFETY, /Do not use heat to test your symptoms/);
});

// ---------- mount() in a real browser ----------
const WEB = fileURLToPath(new URL('../../web/', import.meta.url));
const WIN_ROOTS = [process.env.PROGRAMFILES, process.env['PROGRAMFILES(X86)'], process.env.LOCALAPPDATA].filter(Boolean);
const CHROME = [
  process.env.CHROME,
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
  '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser', '/usr/bin/microsoft-edge',
  ...WIN_ROOTS.map((r) => join(r, 'Google', 'Chrome', 'Application', 'chrome.exe')),
  ...WIN_ROOTS.map((r) => join(r, 'Microsoft', 'Edge', 'Application', 'msedge.exe')),
].filter(Boolean).find((p) => existsSync(p));
const skip = CHROME ? false : 'Chrome or Edge not found (set CHROME=/path/to/chrome)';
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json' };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Loss 0 never fails, 1 fails from 41, 2 is Maya's (fails from 37.5), 3 fails from 35.
const PAGE_MAP = gridMap([never, from(41), from(37.5), from(35)],
  { fails: [null, 41, 37.5, 35], status: ['conducts_to_max', 'ok', 'ok', 'ok'] });
const MAYA = 2;
const MAPS = {
  ok: JSON.stringify(PAGE_MAP),
  real: JSON.stringify({ ...PAGE_MAP, meta: { ...PAGE_MAP.meta, fixture: false } }),
  none: JSON.stringify(gridMap([never, from(41)], { fails: [null, 41], status: ['conducts_to_max', 'ok'] })),
  shape: '{}',
  badjson: '{"curves": [',
};
const START = { lossPct: 0, tempC: 45, kBlockPct: 50, mechanism: 'k_channels' };
const harness = `<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<link rel="stylesheet" href="css/base.css"><link rel="stylesheet" href="css/story.css"></head>
<body><main><section id="story"></section><section id="controls">controls</section></main>
<script type="module">
import { createStore } from './js/store.js';
import { mount } from './js/story.js';
window.store = createStore(${JSON.stringify(START)});
try { window.cleanup = await mount(document.getElementById('story'), window.store); window.ready = true; }
catch (err) { window.ready = 'threw: ' + err; }
</script></body></html>`;

const server = createServer(async (req, res) => {
  const path = posix.normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname));
  const m = path.match(/^\/s\/([^/]+)\/(.*)$/);
  if (!m) { res.writeHead(404).end(); return; }
  const [, mode, rest] = m;
  if (rest === 'harness.html') { res.writeHead(200, { 'content-type': 'text/html' }).end(harness); return; }
  if (rest === 'data/failure_map.json') {
    if (mode === 'missing') { res.writeHead(404).end(); return; }
    res.writeHead(200, { 'content-type': 'application/json' }).end(MAPS[mode]);
    return;
  }
  const file = resolve(WEB, ...rest.split('/').filter(Boolean));
  if (!file.startsWith(resolve(WEB) + sep)) { res.writeHead(403).end(); return; }
  try {
    const body = await readFile(file);
    res.writeHead(200, { 'content-type': TYPES[extname(file)] || 'application/octet-stream' }).end(body);
  } catch { res.writeHead(404).end(); }
});

let chrome, ws, profile, base, seq = 0;
const pending = new Map();
const send = (method, params = {}) => new Promise((r) => {
  const id = ++seq; pending.set(id, r); ws.send(JSON.stringify({ id, method, params }));
});
const ev = async (expression) => {
  const d = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
  if (d.result?.exceptionDetails) throw new Error(d.result.exceptionDetails.exception?.description || 'evaluate failed');
  return d.result?.result?.value;
};
async function open(mode, width = 1000) {
  await send('Emulation.setDeviceMetricsOverride', { width, height: 900, deviceScaleFactor: 1, mobile: false });
  await send('Page.navigate', { url: `${base}s/${mode}/harness.html` });
  const end = Date.now() + 8000;
  while (Date.now() < end) { if (await ev('window.ready')) break; await sleep(25); }
  assert.equal(await ev('window.ready'), true, 'mount() should resolve without throwing');
}
const text = (sel) => ev(`document.querySelector(${JSON.stringify(sel)})?.textContent ?? null`);
const click = (label) => ev(`[...document.querySelectorAll('#story button')].find((b) => b.textContent === ${JSON.stringify(label)}).click()`);
// What a visitor sees and what a screen reader is told, for the step on show.
const view = () => ev(`(() => { const q = (s) => document.querySelector(s); return {
  count: q('.story-live .story-count').textContent, title: q('.story-live .story-title').textContent,
  body: q('.story-live .story-body').textContent, result: q('.story-live .story-result').textContent,
  fail: q('.story-live .story-result').classList.contains('is-fail'),
  blurred: !!q('.story-scene .is-blurred'), drops: document.querySelectorAll('.story-drop').length > 0,
  back: q('.story-row button:nth-of-type(1)').getAttribute('aria-disabled'),
  next: q('.story-row button:nth-of-type(2)').getAttribute('aria-disabled'),
  explore: !q('.story-row button:nth-of-type(3)').hidden,
  rowTop: Math.round(q('.story-row').getBoundingClientRect().top + scrollY),
}; })()`);

before(async () => {
  if (skip) return;
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}/`;
  profile = mkdtempSync(join(tmpdir(), 'hotshower-story-'));
  const port = 9960 + Math.floor(Math.random() * 30);
  chrome = spawn(CHROME, ['--headless=new', '--disable-gpu', `--remote-debugging-port=${port}`, '--remote-allow-origins=*',
    `--user-data-dir=${profile}`, '--window-size=1000,900', 'about:blank'], { stdio: 'ignore' });
  let targets;
  for (let i = 0; i < 75 && !targets; i++) {
    await sleep(200);
    try { targets = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json(); } catch { /* starting */ }
  }
  ws = new WebSocket(targets.find((t) => t.type === 'page').webSocketDebuggerUrl);
  await new Promise((r) => { ws.onopen = r; });
  ws.onmessage = (msg) => {
    const d = JSON.parse(msg.data);
    if (d.id && pending.has(d.id)) { pending.get(d.id)(d); pending.delete(d.id); }
  };
  await send('Runtime.enable');
  await send('Page.enable');
});

after(() => {
  if (skip) return;
  ws?.close(); chrome?.kill(); server.close();
  try { rmSync(profile, { recursive: true, force: true }); } catch { /* Chrome may still hold files on Windows */ }
});

test('mount: five steps, each showing the result the data gives; blurred only on the warm step', { skip }, async () => {
  await open('ok');
  const seen = [await view()];
  for (let i = 1; i < STEPS.length; i++) { await click('Next'); seen.push(await view()); }
  seen.forEach((v, i) => {
    const warm = STEPS[i].tempC === WARM_C;
    assert.equal(v.count, `Step ${i + 1} of ${STEPS.length}`);
    assert.equal(v.title, STEPS[i].title);
    assert.equal(v.body, STEPS[i].body);
    assert.equal(v.result, `Nerve at ${STEPS[i].tempC} °C: the signal ${warm ? 'fails' : 'arrives'}.`);
    assert.equal(v.fail, warm, `step ${i + 1} fail style`);
    assert.equal(v.blurred, warm, `step ${i + 1} blur`);
    assert.equal(v.drops, STEPS[i].water, `step ${i + 1} water`);
    assert.equal(v.back, String(i === 0));
    assert.equal(v.next, String(i === STEPS.length - 1));
    assert.equal(v.explore, i === STEPS.length - 1, `step ${i + 1} explore button`);
  });
  await click('Next'); // at the end: stays on the last step
  assert.equal((await view()).count, `Step ${STEPS.length} of ${STEPS.length}`);
  await click('Back');
  assert.equal((await view()).count, `Step ${STEPS.length - 1} of ${STEPS.length}`);
  for (let i = 0; i < STEPS.length; i++) await click('Back'); // past the start: stays on the first step
  assert.equal((await view()).count, `Step 1 of ${STEPS.length}`);
  assert.equal(await text('.story-safety'), SAFETY);
  assert.match(await text('.story-about'), new RegExp(`^Maya's nerve: ${MAYA}% of the myelin`));
  assert.match(await text('.sample-label'), /made up/);
  assert.equal(await ev(`document.querySelector('.story-row').getAttribute('aria-label')`), 'Story steps');
  assert.deepEqual(await ev('store.get()'), START, 'reading the story must not move the controls');
});

test('mount: Back and Next stay where they are from step to step, on a phone and on a desktop', { skip }, async () => {
  for (const width of [360, 1280]) {
    await open('ok', width);
    const tops = [(await view()).rowTop];
    for (let i = 1; i < STEPS.length; i++) { await click('Next'); tops.push((await view()).rowTop); }
    assert.deepEqual(tops, tops.map(() => tops[0]), `row position at ${width} px`);
  }
});

test('mount: "Try Maya\'s nerve" sets the nerve below, and its message goes once a control moves', { skip }, async () => {
  await open('ok');
  for (let i = 1; i < STEPS.length; i++) await click('Next');
  assert.equal(await text('.story-done'), '');
  await click("Try Maya's nerve");
  assert.deepEqual(await ev('store.get()'), { mechanism: 'all', kBlockPct: 0, lossPct: MAYA, tempC: COOL_C });
  assert.match(await text('.story-done'), /^The nerve below is now Maya's, at 37 °C/);
  assert.equal(await ev(`document.querySelector('.story-done a').getAttribute('href')`), '#controls');
  await ev('store.set({ tempC: 38 })');
  assert.equal(await text('.story-done'), '', 'the message must not outlive the setting it describes');
  await click("Try Maya's nerve");
  assert.equal(await ev('store.get().tempC'), COOL_C);
  assert.notEqual(await text('.story-done'), '');
  await click('Back');
  assert.equal(await text('.story-done'), '');
  await ev('window.cleanup()');
  assert.equal(await text('#story'), '');
  await ev('store.set({ tempC: 40 })'); // no listener left behind to throw
});

test('mount: real (not sample) data carries no sample label', { skip }, async () => {
  await open('real');
  assert.equal(await text('.sample-label'), null);
  assert.equal(await text('.story-live .story-count'), `Step 1 of ${STEPS.length}`);
});

test('mount: no qualifying nerve says so and keeps the safety line', { skip }, async () => {
  await open('none');
  assert.match(await text('.story-none'), /there is no story to show/);
  assert.equal(await text('.story-safety'), SAFETY);
  assert.equal(await text('.story-row'), null);
});

for (const mode of ['missing', 'shape', 'badjson']) {
  test(`mount: failure map ${mode} shows the story's own error text and the safety line`, { skip }, async () => {
    await open(mode);
    assert.equal(await text('.story p'), 'The story could not be loaded.');
    assert.equal(await text('.story-heading'), 'Step into the shower');
    assert.equal(await text('.story-safety'), SAFETY);
  });
}
