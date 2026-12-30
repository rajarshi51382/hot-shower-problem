// T7 — the nerve drawing (web/js/nerve.js), tested in headless Chrome.
//
// nerve.js only exports mount(), so these tests run the real component in a browser. A small server
// serves web/ under /s/<mode>/ and can change the trace data on the way out:
//   flip     invert arrives and move last_node, keeping every voltage (outcome must follow the fields)
//   slow     delay one trace file (later answers must not be overtaken by older ones)
//   damaged  give every trace damaged nodes, even at 0% loss (0% must still draw none)
//   missing  404 once; malformed: a run without one row of voltages once; badjson: broken JSON once
// Run with the other web tests:  node --test "tests/web/*.test.mjs"
// Chrome or Edge must be installed (or set CHROME=/path/to/chrome); without one these tests are skipped.

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, extname, resolve, sep, posix } from 'node:path';
import { fileURLToPath } from 'node:url';

const WEB = fileURLToPath(new URL('../../web/', import.meta.url));
const TRACES = new URL('../../web/data/traces/', import.meta.url);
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

const SLOW_MS = 1500;
const LOADING = 'Loading the nerve’s results…';
const ERROR_TEXT = 'We couldn’t load the nerve’s results. Try again. If that doesn’t help, check your connection.';
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json' };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---------- data helpers (read straight from the trace files) ----------
const trace = (name) => JSON.parse(readFileSync(new URL(`${name}.json`, TRACES), 'utf8'));
const runAt = (file, temp) => file.runs.find((r) => Math.abs(r.temp_c - temp) < 1e-9);
// Written out independently of nerve.js: "stops after node N of M, in / just before / before / after the damaged stretch".
const expectedText = (run, file, loss) => {
  if (run.arrives) return 'The signal arrives.';
  if (!run.last_node) return 'The signal did not start.';
  const n = run.last_node, head = `The signal stops after node\u00a0${n} of ${file.nodes.length}`;
  const d = loss === 0 ? [] : file.damaged_nodes;
  if (!d.length) return `${head}.`;
  const a = Math.min(...d), b = Math.max(...d);
  const where = n > b ? 'after' : n >= a ? 'in' : n === a - 1 ? 'just before' : 'before';
  return `${head}, ${where} the damaged stretch (nodes\u00a0${a}–${b}).`;
};
// Every setting below is chosen from index.json and the trace files, so real data cannot break a test
// for the wrong reason. Heat effect "all" and no potassium block when the index has them.
const INDEX = JSON.parse(readFileSync(new URL('index.json', TRACES), 'utf8'));
const MECH = INDEX.mechanisms.includes('all') ? 'all' : INDEX.mechanisms[0];
const K = INDEX.k_block_pct.includes(0) ? 0 : INDEX.k_block_pct[0];
const LOSSES = [...INDEX.loss_pct].sort((a, b) => a - b);
const fileName = (loss) => `${MECH}_k${K}_l${loss}`;
const files = new Map(LOSSES.map((l) => [l, trace(fileName(l))]));
const traceAt = (loss) => files.get(loss);
const tempsOf = (loss) => traceAt(loss).runs.map((r) => r.temp_c).sort((a, b) => a - b);
// Three different losses: where the page starts (a damaged one), one served slowly, one served at once.
const damagedLosses = LOSSES.filter((l) => l > 0);
const START = damagedLosses[Math.floor(damagedLosses.length / 2)];
const START_TEMP = tempsOf(START)[Math.floor(tempsOf(START).length / 2)];
const others = LOSSES.filter((l) => l !== START);
const SLOW = others.at(-1);
const FAST = others[0];
const ALL_RUNS = LOSSES.flatMap((loss) => traceAt(loss).runs.map((run) => ({ loss, temp: run.temp_c, run })));
const ARRIVING = ALL_RUNS.find((x) => x.run.arrives);
const FAILING = ALL_RUNS.find((x) => !x.run.arrives);
if (others.length < 2 || START === undefined) throw new Error('nerve tests need at least three losses, one above 0%');
const flipRun = (run, nodes) => (run.arrives
  ? { ...run, arrives: false, last_node: nodes[2] } // stops early, though the voltages show it arriving
  : { ...run, arrives: true, last_node: nodes.at(-1) });

// ---------- server ----------
const hits = new Map();
const harness = `<!doctype html><html lang="en"><head><meta charset="utf-8">
<link rel="stylesheet" href="css/nerve.css"></head><body><main><section id="nerve"></section></main>
<script type="module">
import { createStore } from './js/store.js';
import { mount } from './js/nerve.js';
const q = new URLSearchParams(location.search);
window.store = createStore({ lossPct: +q.get('loss'), tempC: +q.get('temp'), kBlockPct: +q.get('k'), mechanism: q.get('mech') });
window.seen = [];
const el = document.getElementById('nerve');
const watch = () => { const o = el.querySelector('.nv-outcome'), s = el.querySelector('.nv-settings');
  if (o) window.seen.push(o.textContent + ' | ' + (s?.textContent ?? '')); };
new MutationObserver(watch).observe(el, { subtree: true, childList: true, characterData: true });
await mount(el, window.store);
window.ready = true;
</script></body></html>`;

const server = createServer(async (req, res) => {
  const path = posix.normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname));
  const m = path.match(/^\/s\/([^/]+)\/(.*)$/);
  if (!m) { res.writeHead(404).end(); return; }
  const [, mode, rest] = m;
  const [kind, target = 'any'] = mode.split('.');
  if (rest === 'harness.html') { res.writeHead(200, { 'content-type': 'text/html' }).end(harness); return; }
  const file = resolve(WEB, ...rest.split('/').filter(Boolean));
  if (!file.startsWith(resolve(WEB) + sep)) { res.writeHead(403).end(); return; }
  let body;
  try { body = await readFile(file); } catch { res.writeHead(404).end(); return; }
  const name = rest.match(/^data\/traces\/(.+)\.json$/)?.[1];
  const aimed = name && (target === name || (target === 'any' && name !== 'index'));
  const first = aimed && !hits.has(mode + rest);
  if (aimed) hits.set(mode + rest, true);
  if (aimed && kind === 'slow') await sleep(SLOW_MS);
  if (first && kind === 'missing') { res.writeHead(404).end(); return; }
  if (first && kind === 'badjson') body = '{"runs": [';
  if (first && kind === 'malformed') {
    const d = JSON.parse(body); d.runs[0].v_mv.pop(); body = JSON.stringify(d);
  }
  if (aimed && kind === 'damaged') {
    const d = JSON.parse(body); const n = d.nodes.length; d.damaged_nodes = d.nodes.slice(Math.floor(n / 3), Math.floor(n / 3) + 3); body = JSON.stringify(d);
  }
  if (aimed && kind === 'flip') {
    const d = JSON.parse(body); d.runs = d.runs.map((r) => flipRun(r, d.nodes)); body = JSON.stringify(d);
  }
  res.writeHead(200, { 'content-type': TYPES[extname(file)] || 'application/octet-stream' }).end(body);
});

// ---------- Chrome over the DevTools protocol ----------
let chrome, ws, profile, base, seq = 0;
const pending = new Map();
let exceptions = [];
const send = (method, params = {}) => new Promise((r) => {
  const id = ++seq; pending.set(id, r); ws.send(JSON.stringify({ id, method, params }));
});
const ev = async (expression) => {
  const d = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
  if (d.result?.exceptionDetails) throw new Error(d.result.exceptionDetails.exception?.description || 'evaluate failed');
  return d.result?.result?.value;
};
async function until(expression, what, ms = 5000) {
  const end = Date.now() + ms;
  while (Date.now() < end) { if (await ev(expression)) return; await sleep(25); }
  throw new Error(`timed out waiting for ${what}; outcome now: ${await ev('document.querySelector(".nv-outcome")?.textContent')}`);
}
const outcome = () => ev('document.querySelector(".nv-outcome").textContent');
const settings = () => ev('document.querySelector(".nv-settings").textContent');
const settled = `(() => { const t = document.querySelector('.nv-outcome')?.textContent;
  return window.ready && t && t !== '${LOADING}' && t !== 'Signal travelling…'; })()`;

async function open(mode, { loss = START, temp = START_TEMP, reduced = true } = {}) {
  exceptions = [];
  await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: reduced ? 'reduce' : 'no-preference' }] });
  await send('Page.navigate', { url: `${base}s/${mode}/harness.html?loss=${loss}&temp=${temp}&k=${K}&mech=${MECH}` });
  await until('window.ready === true', 'the nerve to mount');
}
// Same rounding as nerve.js, which shows grid values such as 37.300000000000061 as 37.3.
const tidy = (x) => Number(x.toFixed(2));
const degrees = (t) => `${Number.isInteger(tidy(t)) ? tidy(t).toFixed(1) : tidy(t)}\u00a0°C`;
const settingText = (loss, temp) => `nerve at ${degrees(temp)}, ${loss === 0 ? 'no myelin stripped' : `${tidy(loss)}% of myelin`}`;
const showing = (loss, temp) => `(document.querySelector('.nv-settings')?.textContent || '').includes(${JSON.stringify(settingText(loss, temp))})`;

before(async () => {
  if (skip) return;
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}/`;
  profile = mkdtempSync(join(tmpdir(), 'hotshower-nerve-'));
  const port = 9800 + Math.floor(Math.random() * 150);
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
    if (d.method === 'Runtime.exceptionThrown') exceptions.push(d.params.exceptionDetails.exception?.description || d.params.exceptionDetails.text);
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

// ---------- 1. outcome from arrives and last_node, never from the voltages ----------
test('outcome follows arrives and last_node for unmodified data', { skip }, async () => {
  await open('plain');
  // Every loss in the index; per loss the ends of the range and the last arriving / first failing step.
  for (const loss of LOSSES) {
    const runs = traceAt(loss).runs;
    const picks = [runs[0], runs.at(-1), runs.findLast((r) => r.arrives), runs.find((r) => !r.arrives)].filter(Boolean);
    for (const temp of [...new Set(picks.map((r) => r.temp_c))]) {
      await ev(`store.set({ lossPct: ${loss}, tempC: ${temp} })`);
      await until(`${showing(loss, temp)} && ${settled}`, `${loss}% at ${temp} °C`);
      assert.equal(await outcome(), expectedText(runAt(traceAt(loss), temp), traceAt(loss), loss), `${loss}% at ${temp} °C`);
    }
  }
  assert.deepEqual(exceptions, []);
});

test('a run that arrives, doctored to stop, shows it stopping', { skip: skip || (!ARRIVING && 'no arriving run in the data') }, async () => {
  const { loss, temp, run } = ARRIVING;
  await open('flip', { loss, temp });
  await until(`${showing(loss, temp)} && ${settled}`, 'the doctored result');
  assert.equal(await outcome(), expectedText(flipRun(run, traceAt(loss).nodes), traceAt(loss), loss));
  assert.ok(await ev('[...document.querySelectorAll(".nv-mark text")].some(t => t.textContent === "Stopped here")'));
  assert.ok(!(await ev('!!document.querySelector(".nv-mark .nv-ring")')), 'no arrival ring');
});

test('a run that fails, doctored to arrive, shows it arriving', { skip: skip || (!FAILING && 'no failing run in the data') }, async () => {
  const { loss, temp } = FAILING;
  await open('flip', { loss, temp });
  await until(`${showing(loss, temp)} && ${settled}`, 'the doctored result');
  assert.equal(await outcome(), 'The signal arrives.');
  assert.ok(await ev('!!document.querySelector(".nv-mark .nv-ring")'), 'arrival ring drawn');
  assert.ok(!(await ev('!!document.querySelector(".nv-mark .nv-cross")')), 'no cross');
});

// ---------- 2. quick slider changes never show an older result ----------
const neverDrawn = async (loss) => assert.deepEqual(
  (await ev('window.seen')).filter((s) => s.includes(settingText(loss, START_TEMP))), [], `the ${loss}% result was never drawn`);

test('a slow older file never replaces a newer result', { skip }, async () => {
  await open(`slow.${fileName(SLOW)}`);
  await until(settled, 'first result');
  await ev(`window.seen = []; store.set({ lossPct: ${SLOW} }); setTimeout(() => store.set({ lossPct: ${FAST} }), 30)`);
  await until(`${showing(FAST, START_TEMP)} && ${settled}`, 'the newer result');
  await sleep(SLOW_MS + 600); // the slow file has now arrived, and the announcement delay has passed
  assert.ok(await ev(showing(FAST, START_TEMP)), 'still the newer setting');
  assert.equal(await outcome(), expectedText(runAt(traceAt(FAST), START_TEMP), traceAt(FAST), FAST));
  await neverDrawn(SLOW);
  assert.ok(!(await ev('document.querySelector(".nv-live").textContent')).includes(settingText(SLOW, START_TEMP).split(',')[1]));
});

test('an older file still downloading after the loading pause is ignored', { skip }, async () => {
  await open(`slow.${fileName(SLOW)}`);
  await until(settled, 'first result');
  // 300 ms: past the 150 ms pause, so the slow file is already being fetched when the next one is chosen.
  await ev(`window.seen = []; store.set({ lossPct: ${SLOW} }); setTimeout(() => store.set({ lossPct: ${FAST} }), 300)`);
  await until(`${showing(FAST, START_TEMP)} && ${settled}`, 'the newer result');
  await sleep(SLOW_MS + 300);
  assert.ok(await ev(showing(FAST, START_TEMP)), 'still the newer setting');
  await neverDrawn(SLOW);
});

test('going back to a setting that is still loading shows that setting', { skip }, async () => {
  await open(`slow.${fileName(SLOW)}`);
  await until(settled, 'first result');
  await ev(`store.set({ lossPct: ${SLOW} }); setTimeout(() => store.set({ lossPct: ${FAST} }), 30); setTimeout(() => store.set({ lossPct: ${SLOW} }), 300)`);
  await until(`${showing(SLOW, START_TEMP)} && ${settled}`, 'the slow result', SLOW_MS + 3000);
  await sleep(400);
  assert.ok(await ev(showing(SLOW, START_TEMP)));
  assert.equal(await outcome(), expectedText(runAt(traceAt(SLOW), START_TEMP), traceAt(SLOW), SLOW));
});

test('quick temperature changes end on the last one', { skip }, async () => {
  const t = tempsOf(START);
  const sequence = [t[0], t.at(-1), t[1], t[Math.floor(t.length * 0.6)]];
  const last = sequence.at(-1);
  await open('plain');
  await until(settled, 'first result');
  await ev(`${JSON.stringify(sequence)}.forEach((t, i) => setTimeout(() => store.set({ tempC: t }), i * 10))`);
  await until(`${showing(START, last)} && ${settled}`, `${last} °C`);
  await sleep(300);
  assert.ok(await ev(showing(START, last)));
  assert.equal(await outcome(), expectedText(runAt(traceAt(START), last), traceAt(START), START));
});

// ---------- 3. 0% loss shows no damaged stretch ----------
test('0% loss draws no damaged stretch, even if the file lists damaged nodes', { skip: skip || (!LOSSES.includes(0) && 'no 0% loss in the index') }, async () => {
  await open('damaged');
  await until(settled, 'first result');
  assert.ok(await ev('!!document.querySelector(".nv-band")'), `sanity: ${START}% draws a damaged stretch`);
  await ev('store.set({ lossPct: 0 })');
  await until(`${showing(0, START_TEMP)} && ${settled}`, '0% result');
  assert.equal(await ev('document.querySelectorAll(".nv-band, .nv-bare, .is-hurt").length'), 0);
  assert.ok(!(await ev('[...document.querySelectorAll(".nv-figure text")].some(t => /Damaged/.test(t.textContent))')));
  assert.deepEqual(await ev('[...new Set([...document.querySelectorAll(".nv-details tbody tr td:first-of-type")].map(td => td.textContent))]'), ['No']);
  assert.match(await settings(), /no myelin stripped/);
});

// ---------- 4. missing or malformed trace: error and retry ----------
const showsError = `document.querySelector('.nv-outcome')?.textContent === ${JSON.stringify(ERROR_TEXT)}`;
for (const kind of ['missing', 'malformed', 'badjson']) {
  test(`${kind} trace shows the error and a working retry`, { skip }, async () => {
    await open(`${kind}.any.${Date.now()}`);
    await until(showsError, 'the error');
    assert.equal(await ev('document.querySelector(".nv-retry").hidden'), false, 'retry shown');
    assert.equal(await ev('document.querySelector(".nv-body").hidden'), true, 'old drawing hidden');
    await ev('document.querySelector(".nv-retry").click()');
    assert.equal(await ev('document.activeElement.className'), 'nv-result', 'focus moves off the vanishing button');
    await until(settled, 'the retried result');
    assert.equal(await outcome(), expectedText(runAt(traceAt(START), START_TEMP), traceAt(START), START));
    assert.equal(await ev('document.querySelector(".nv-retry").hidden'), true, 'retry hidden again');
  });
}

test('a failure after a good result replaces it, not leaves it on screen', { skip }, async () => {
  await open(`missing.${fileName(SLOW)}.${Date.now()}`);
  await until(settled, 'first result');
  await ev(`store.set({ lossPct: ${SLOW} })`);
  await until(showsError, 'the error');
  assert.equal(await ev('document.querySelector(".nv-body").hidden'), true);
  assert.equal(await ev('document.querySelector(".nv-live").textContent'), ERROR_TEXT, 'announced');
});

test('missing index shows the error and a working retry', { skip }, async () => {
  await open(`missing.index.${Date.now()}`);
  await until(showsError, 'the error');
  await ev('document.querySelector(".nv-retry").click()');
  await until(settled, 'the retried result');
});

// ---------- 5. reduced motion shows the finished result ----------
const finished = expectedText(runAt(traceAt(START), START_TEMP), traceAt(START), START);

test('reduced motion: finished result at once, no playback', { skip }, async () => {
  await open('plain', { reduced: true });
  await until(settled, 'result');
  assert.ok(!(await ev('window.seen')).some((s) => s.startsWith('Signal travelling')), 'never shown mid-flight');
  assert.equal(await outcome(), finished);
  assert.equal(await ev('document.querySelector(".nv-play").hidden'), true, 'no play button');
  assert.ok(await ev('document.querySelector(".nv-figure").classList.contains("is-revealed")'), 'outcome mark shown');
  assert.equal(await ev('document.querySelector("#nv-time").value'), await ev('document.querySelector("#nv-time").max'), 'time at the end');
  assert.doesNotMatch(await ev('document.querySelector(".nv-caption").textContent'), /Slowed/);
});

test('without reduced motion the signal plays first (contrast)', { skip }, async () => {
  await open('plain', { reduced: false });
  await until(`document.querySelector('.nv-outcome')?.textContent === 'Signal travelling…'`, 'playback');
  assert.ok(!(await ev('document.querySelector(".nv-figure").classList.contains("is-revealed")')), 'mark hidden while travelling');
  assert.equal(await ev('document.querySelector(".nv-play").hidden'), false);
});

test('turning on reduced motion mid-playback jumps to the finished result', { skip }, async () => {
  await open('plain', { reduced: false });
  await until(`document.querySelector('.nv-outcome')?.textContent === 'Signal travelling…'`, 'playback');
  await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
  await until(settled, 'the finished result', 1500);
  assert.equal(await outcome(), finished);
  assert.equal(await ev('document.querySelector(".nv-play").hidden'), true);
});

// ---------- heat effect: same names as the switch; an unknown one gets no pointless retry ----------
const OTHER_MECH = INDEX.mechanisms.find((m) => m !== MECH);

test('heat-effect wording matches the switch in mechanism.js', { skip: skip || (!OTHER_MECH && 'only one heat effect in the index') }, async () => {
  const { textFor } = await import(new URL('../../web/js/mechanism.js', import.meta.url).href);
  const label = textFor(OTHER_MECH).label;
  await open('plain');
  await until(settled, 'first result');
  await ev(`store.set({ mechanism: ${JSON.stringify(OTHER_MECH)} })`);
  await until(`(document.querySelector('.nv-settings')?.textContent || '').includes('heat effect:') && ${settled}`, 'the heat-effect result');
  assert.ok((await settings()).includes(`heat effect: ${label[0].toLowerCase()}${label.slice(1)} only`), await settings());
});

test('a heat effect with no computed results says so, with no retry button', { skip }, async () => {
  await open('plain');
  await until(settled, 'first result');
  await ev('store.set({ mechanism: "not_computed" })');
  await until(`document.querySelector('.nv-outcome')?.textContent === 'There are no computed results for this heat effect. Pick another one under “Which heat effect?” below.'`, 'the message');
  assert.equal(await ev('document.querySelector(".nv-retry").hidden'), true, 'no retry');
  assert.equal(await ev('document.querySelector(".nv-body").hidden'), true, 'no stale drawing');
  assert.match(await ev('document.querySelector(".nv-live").textContent'), /no computed results/);
  await ev(`store.set({ mechanism: ${JSON.stringify(MECH)} })`);
  await until(settled, 'recovery');
  assert.equal(await outcome(), expectedText(runAt(traceAt(START), START_TEMP), traceAt(START), START));
  assert.deepEqual(exceptions, []);
});

// ---------- round 2: failed state, before and after, announcements, drawing in proportion ----------
test('the result box is marked failing or arriving, never while loading', { skip: skip || ((!FAILING || !ARRIVING) && 'need both outcomes') }, async () => {
  for (const { loss, temp, run } of [FAILING, ARRIVING]) {
    await open('plain', { loss, temp });
    await until(`${showing(loss, temp)} && ${settled}`, 'result');
    const cls = await ev('document.querySelector(".nv-result").className');
    assert.equal(cls.includes('is-failing'), !run.arrives, cls);
    assert.equal(cls.includes('is-arriving'), run.arrives, cls);
  }
});

test('after a temperature change, ticks show the last run\'s peaks and the key names its temperature', { skip }, async () => {
  const t = tempsOf(START);
  const [a, b] = [t[Math.floor(t.length / 2)], t[Math.floor(t.length / 2) + 1]];
  await open('plain', { temp: a });
  await until(settled, 'first result');
  assert.equal(await ev('document.querySelectorAll(".nv-prev").length'), 0, 'no ticks on the first result');
  assert.equal(await ev('document.querySelector(".nv-key-prev").hidden'), true);
  await sleep(700); // the first result is settled as "before"
  await ev(`store.set({ tempC: ${b} })`);
  await until(`${showing(START, b)} && ${settled}`, 'second result');
  const nodes = traceAt(START).nodes.length;
  assert.equal(await ev('document.querySelectorAll(".nv-prev").length'), nodes);
  assert.equal(await ev('document.querySelector(".nv-key-prev").hidden'), false);
  assert.equal(await ev('document.querySelector(".nv-key-prev-text").textContent'), `peak at ${degrees(a)}`);
  assert.doesNotMatch(await ev('document.querySelector(".nv-caption").textContent'), /dark is now/);
  // A loss change is not a before/after pair.
  await sleep(700);
  await ev(`store.set({ lossPct: ${FAST} })`);
  await until(`${showing(FAST, b)} && ${settled}`, 'third result');
  assert.equal(await ev('document.querySelectorAll(".nv-prev").length'), 0);
});

test('announcements name the loss when it changed, and stay quiet while challenges speak', { skip }, async () => {
  await open('plain');
  await until(settled, 'first result');
  await ev(`store.set({ lossPct: ${FAST} })`);
  await until(`document.querySelector('.nv-live').textContent.startsWith('Nerve, ${FAST}% stripped, at ${degrees(START_TEMP)}:')`, 'loss announcement');
  const t = tempsOf(FAST).find((x) => Math.abs(x - START_TEMP) > 1e-9);
  await ev(`store.set({ tempC: ${t} })`);
  await until(`document.querySelector('.nv-live').textContent.startsWith('Nerve at ${degrees(t)}:')`, 'temperature announcement');
  await ev(`document.querySelector('.nv-live').textContent = ''; document.body.dataset.chSpeaking = '1'; store.set({ tempC: ${START_TEMP} })`);
  await until(`${showing(FAST, START_TEMP)} && ${settled}`, 'quiet result');
  await sleep(800);
  assert.equal(await ev('document.querySelector(".nv-live").textContent'), '');
  await ev('delete document.body.dataset.chSpeaking');
});

test('bare axon is drawn in proportion to the share stripped', { skip }, async () => {
  await open('plain', { loss: START });
  await until(settled, 'result');
  const r = await ev(`(() => { const bare = [...document.querySelectorAll('.nv-bare')].reduce((s, l) => s + (+l.getAttribute('x2') - +l.getAttribute('x1')), 0);
    const hurt = document.querySelectorAll('.nv-sleeve.is-hurt');
    const sleeve = [...hurt].reduce((s, r) => s + +r.getAttribute('width'), 0);
    return { bare, sleeve }; })()`);
  const share = r.bare / (r.bare + r.sleeve);
  assert.ok(Math.abs(share - START / 100) < 0.03, `bare share ${share.toFixed(3)} for ${START}%`);
});

// ---------- slowing before block: pure helpers, checked against real trace files (no browser needed) ----------
test('arrival time and the slowing line are computed correctly from real traces', async () => {
  const { arrivalTimes, restOf, slowingParts, slowingText, ARRIVAL_RISE_MV } = await import('../../web/js/nerve.js');
  const base = trace(`${INDEX.mechanisms.includes('all') ? 'all' : MECH}_k0_l0`);
  // Independent reference: scan the last node for the first sample at or above rest + 50 mV, interpolate linearly.
  const crossing = (file, run) => {
    const starts = run.v_mv.map((r) => r[0]).sort((a, b) => a - b);
    const th = starts[starts.length >> 1] + 50;
    const row = run.v_mv.at(-1), t = file.time_ms;
    const i = row.findIndex((v) => v >= th);
    if (i < 0) return null;
    return i === 0 ? t[0] : t[i - 1] + (th - row[i - 1]) * (t[i] - t[i - 1]) / (row[i] - row[i - 1]);
  };
  assert.equal(ARRIVAL_RISE_MV, 50);
  let checked = 0;
  for (const loss of damagedLosses) {
    const file = traceAt(loss);
    for (const run of file.runs.filter((r) => r.arrives)) {
      const times = arrivalTimes(file, run, restOf(run));
      const want = crossing(file, run);
      assert.ok(Math.abs(times.at(-1) - want) < 1e-9, `${loss}% at ${run.temp_c}`);
      // Reached times rise along the fiber (or stay level) when the signal gets through.
      times.reduce((prev, x) => { assert.ok(x !== null && x >= prev - 1e-9); return x; }, -Infinity);
      const ref = runAt(base, run.temp_c);
      const baseMs = crossing(base, ref);
      const parts = slowingParts(file, run, new Set(file.damaged_nodes));
      const text = slowingText(parts, baseMs);
      const ratio = Number((want / baseMs).toPrecision(2));
      assert.ok(text.startsWith(`End to end in ${want.toFixed(2)}\u00a0ms, about `), text);
      if (Math.abs(want / baseMs - 1) >= 0.05) assert.ok(text.includes(`about ${ratio} times as long as an undamaged fiber in this model at the same temperature.`), text);
      const peaks = file.damaged_nodes.map((n) => ({ n, p: Math.max(...run.v_mv[file.nodes.indexOf(n)]) }));
      const weakest = peaks.reduce((a, b) => (b.p < a.p ? b : a));
      const mv = Math.round(weakest.p);
      assert.ok(text.includes(`Weakest damaged node: node\u00a0${weakest.n}, peak ${mv < 0 ? '−' : '+'}${Math.abs(mv)}\u00a0mV.`), text);
      assert.doesNotMatch(text, /m\/s|NaN|undefined|Infinity/);
      checked++;
    }
  }
  assert.ok(checked > 0, 'at least one arriving damaged run');
  // A run that fails has no slowing line, and nodes after the block are never "reached".
  if (FAILING) {
    const file = traceAt(FAILING.loss);
    assert.equal(slowingParts(file, FAILING.run, new Set(file.damaged_nodes)), null);
    assert.equal(arrivalTimes(file, FAILING.run).at(-1), null);
  }
});

test('one real case, worked by hand: 13% stripped at 37 °C', async () => {
  const { arrivalTimes, restOf, slowingParts, slowingText } = await import('../../web/js/nerve.js');
  if (!INDEX.loss_pct.includes(13) || MECH !== 'all') return;
  const file = trace('all_k0_l13'), run = runAt(file, 37);
  if (!run?.arrives) return;
  const end = arrivalTimes(file, run).at(-1);
  // Last node: the two samples either side of rest + 50 mV, read from the file.
  const level = restOf(run) + 50;
  const row = run.v_mv.at(-1), i = row.findIndex((v) => v >= level);
  assert.equal(file.time_ms.length, row.length);
  assert.ok(end > file.time_ms[i - 1] && end <= file.time_ms[i]);
  const base = arrivalTimes(trace('all_k0_l0'), runAt(trace('all_k0_l0'), 37)).at(-1);
  assert.ok(end / base > 2 && end / base < 5, `ratio ${end / base}`);
  assert.match(slowingText(slowingParts(file, run, new Set(file.damaged_nodes)), base), /^End to end in \d\.\d\d\u00a0ms, about \d(\.\d)? times as long/);
});

// ---------- impact first: the takeaway sits under the outcome, above the drawing ----------
test('stoppedText says where a failing signal gave out, from last_node and the stored voltages', async () => {
  const { stoppedText } = await import('../../web/js/nerve.js');
  const mvText = (v) => { const mv = Math.round(v); return `${mv < 0 ? '−' : '+'}${Math.abs(mv)}\u00a0mV`; };
  let checked = 0;
  for (const { loss, run } of ALL_RUNS) {
    const file = traceAt(loss);
    if (run.arrives) { assert.equal(stoppedText(file, run), ''); continue; }
    const text = stoppedText(file, run);
    const i = file.nodes.indexOf(run.last_node);
    assert.ok(text.startsWith('In this model nerve, '), text); // a model result, said so
    assert.doesNotMatch(text, /NaN|undefined|Infinity|null/);
    if (i >= 0 && i < file.nodes.length - 1) {
      const here = Math.max(...run.v_mv[i]), next = Math.max(...run.v_mv[i + 1]);
      assert.equal(text, `In this model nerve, node\u00a0${file.nodes[i]} peaked at ${mvText(here)}. The next node, node\u00a0${file.nodes[i + 1]}, `
        + `reached ${next < here ? 'only ' : ''}${mvText(next)}, and the signal went no further.`);
    }
    checked++;
  }
  if (FAILING) assert.ok(checked > 0);
  // Made-up runs for the two edges: never started, and stopped at the last node.
  const file = { nodes: [1, 2, 3] };
  const v = [[-70, -60], [-70, -65], [-70, -68]];
  assert.equal(stoppedText(file, { arrives: false, last_node: 0, v_mv: v }), 'In this model nerve, node\u00a01 reached only −60\u00a0mV, and the signal did not start.');
  assert.equal(stoppedText(file, { arrives: false, last_node: 3, v_mv: v }), 'In this model nerve, node\u00a03 peaked at −68\u00a0mV, and the signal went no further.');
});

test('the takeaway is inside the result block, above the drawing, in both outcomes', { skip }, async () => {
  const { stoppedText, slowingParts } = await import('../../web/js/nerve.js');
  const order = `(() => { const r = document.querySelector('.nv-result'), s = document.querySelector('.nv-slow'), f = document.querySelector('.nv-figure');
    return r.contains(s) && !!(s.compareDocumentPosition(f) & Node.DOCUMENT_POSITION_FOLLOWING) && !s.hidden; })()`;
  const slow = () => ev('document.querySelector(".nv-slow").textContent');
  if (FAILING) {
    await open('plain', { loss: FAILING.loss, temp: FAILING.temp });
    await until(settled, 'failing result');
    assert.equal(await slow(), stoppedText(traceAt(FAILING.loss), FAILING.run));
    assert.ok(await ev(order), 'failing: takeaway under the outcome, before the figure');
  }
  const arriving = ALL_RUNS.find((x) => x.run.arrives && x.loss > 0 && slowingParts(traceAt(x.loss), x.run, new Set(traceAt(x.loss).damaged_nodes)));
  if (arriving) {
    await open('plain', { loss: arriving.loss, temp: arriving.temp });
    await until(`${settled} && document.querySelector('.nv-slow').textContent.startsWith('End to end in')`, 'arriving takeaway');
    assert.ok(await ev(order), 'arriving: takeaway under the outcome, before the figure');
    assert.match(await slow(), /in this model/);
  }
  assert.deepEqual(exceptions, []);
});

test('heading, model label, table header and the way on to the map', { skip }, async () => {
  await open('plain');
  await until(settled, 'result');
  assert.equal(await ev('document.querySelector("#nerve h2").textContent'), 'Does this nerve deliver its signal?');
  assert.equal(await ev('document.querySelector(".nv-kicker").textContent'), 'Model output, not a measurement');
  assert.deepEqual(await ev('[...document.querySelectorAll(".nv-details thead th")].map((t) => t.textContent)'),
    ['Node', 'Damaged', 'Highest voltage', 'Reached at (ms)']);
  // The last thing in the section that takes space is the link to the next part; it is a real link, 44 px tall or more.
  const next = await ev(`(() => { const a = document.querySelector('.nv-next'); const kids = [...document.querySelector('.nv').children].filter((k) => !k.hidden && getComputedStyle(k).position !== 'fixed' && k.offsetHeight > 0);
    return { href: a.getAttribute('href'), text: a.textContent, last: kids.at(-1).contains(a), h: a.offsetHeight, tab: a.tabIndex }; })()`);
  assert.deepEqual({ href: next.href, text: next.text, last: next.last, tab: next.tab }, { href: '#map', text: 'Next: when does this nerve fail?', last: true, tab: 0 });
  assert.ok(next.h >= 44, `next link is ${next.h}px tall`);
  // Still there when the data fails: the reader is never left at a dead end.
  await open(`missing.any.${Date.now()}x`);
  await until(showsError, 'the error');
  assert.equal(await ev('document.querySelector(".nv-next").offsetHeight >= 44'), true);
});

test('the result block keeps its height while the next signal travels', { skip }, async () => {
  await open('plain', { reduced: false });
  await until(settled, 'first result', 9000);
  const h = await ev('document.querySelector(".nv-result").offsetHeight');
  const t = tempsOf(START).find((x) => Math.abs(x - START_TEMP) > 1e-9);
  await ev(`store.set({ tempC: ${t} })`);
  await until(`document.querySelector('.nv-outcome').textContent === 'Signal travelling…'`, 'the signal to set off', 9000);
  assert.equal(await ev('document.querySelector(".nv-result").style.minHeight'), `${h}px`);
  assert.ok(await ev('document.querySelector(".nv-result").offsetHeight') >= h, 'no shorter while travelling');
  assert.equal(await ev('document.querySelector(".nv-slow").hidden'), true, 'no stale takeaway while travelling');
  await until(settled, 'second result', 9000);
  assert.equal(await ev('document.querySelector(".nv-result").style.minHeight'), '', 'released with the result');
});
