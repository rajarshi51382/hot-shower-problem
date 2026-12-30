// T7 — the nerve drawing (web/js/nerve.js) and the sliders (web/js/controls.js), tested in headless Chrome.
//
// nerve.js only exports mount(), so these tests run the real component in a browser. A small server
// serves web/ under /s/<mode>/ and can change the trace data on the way out:
//   flip     invert arrives and move last_node, keeping every voltage (outcome must follow the fields)
//   slow     delay one trace file (later answers must not be overtaken by older ones)
//   damaged  give every trace damaged nodes, even at 0% loss (0% must still draw none)
//   missing  404 once; malformed: a run without one row of voltages once; badjson: broken JSON once
//   echo     add a late second rise at the second node of every run (the echo note must come from the voltages)
//   nostart  every run fails with last_node 0; slowmissing: delay one trace file, then 404 every time
// harness.html mounts the nerve alone; controls.html mounts the sliders above it, as the page does.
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
const LOADING = 'Loading…';
const ERROR_TEXT = 'This result could not be loaded.';
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json' };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---------- data helpers (read straight from the trace files) ----------
const trace = (name) => JSON.parse(readFileSync(new URL(`${name}.json`, TRACES), 'utf8'));
const runAt = (file, temp) => file.runs.find((r) => Math.abs(r.temp_c - temp) < 1e-9);
const expectedText = (run) => (run.arrives ? 'The signal arrives.'
  : run.last_node ? `The signal stops after node\u00a0${run.last_node}.` : 'The signal did not start.');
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
const harness = (withControls) => `<!doctype html><html lang="en"><head><meta charset="utf-8">
<link rel="stylesheet" href="css/nerve.css"></head><body><main>${withControls ? '<section id="controls"></section>' : ''}<section id="nerve"></section></main>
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
${withControls ? `const controls = await import('./js/controls.js');
await controls.mount(document.getElementById('controls'), window.store);` : ''}
await mount(el, window.store);
window.ready = true;
</script></body></html>`;

const server = createServer(async (req, res) => {
  const path = posix.normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname));
  const m = path.match(/^\/s\/([^/]+)\/(.*)$/);
  if (!m) { res.writeHead(404).end(); return; }
  const [, mode, rest] = m;
  const [kind, target = 'any'] = mode.split('.');
  if (rest === 'harness.html' || rest === 'controls.html') { res.writeHead(200, { 'content-type': 'text/html' }).end(harness(rest === 'controls.html')); return; }
  const file = resolve(WEB, ...rest.split('/').filter(Boolean));
  if (!file.startsWith(resolve(WEB) + sep)) { res.writeHead(403).end(); return; }
  let body;
  try { body = await readFile(file); } catch { res.writeHead(404).end(); return; }
  const name = rest.match(/^data\/traces\/(.+)\.json$/)?.[1];
  const aimed = name && (target === name || (target === 'any' && name !== 'index'));
  const first = aimed && !hits.has(mode + rest);
  if (aimed) hits.set(mode + rest, true);
  if (aimed && (kind === 'slow' || kind === 'slowmissing')) await sleep(SLOW_MS);
  if (aimed && kind === 'slowmissing') { res.writeHead(404).end(); return; }
  if (first && kind === 'missing') { res.writeHead(404).end(); return; }
  if (first && kind === 'badjson') body = '{"runs": [';
  if (first && kind === 'malformed') {
    const d = JSON.parse(body); d.runs[0].v_mv.pop(); body = JSON.stringify(d);
  }
  if (aimed && kind === 'damaged') {
    const d = JSON.parse(body); const n = d.nodes.length; d.damaged_nodes = d.nodes.slice(Math.floor(n / 3), Math.floor(n / 3) + 3); body = JSON.stringify(d);
  }
  if (aimed && kind === 'nostart') {
    const d = JSON.parse(body); d.runs = d.runs.map((r) => ({ ...r, arrives: false, last_node: 0 })); body = JSON.stringify(d);
  }
  if (aimed && kind === 'echo') {
    const d = JSON.parse(body);
    d.runs.forEach((r) => { const row = r.v_mv[1]; [0, 30, 70, 30, 0].forEach((up, j) => { row[row.length - 5 + j] = row[0] + up; }); });
    body = JSON.stringify(d);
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

async function open(mode, { loss = START, temp = START_TEMP, reduced = true, page = 'harness.html' } = {}) {
  exceptions = [];
  await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: reduced ? 'reduce' : 'no-preference' }] });
  await send('Page.navigate', { url: `${base}s/${mode}/${page}?loss=${loss}&temp=${temp}&k=${K}&mech=${MECH}` });
  await until('window.ready === true', 'the nerve to mount');
}
// Same rounding as nerve.js, which shows grid values such as 37.300000000000061 as 37.3.
const tidy = (x) => Number(x.toFixed(2));
const degrees = (t) => `${Number.isInteger(tidy(t)) ? tidy(t).toFixed(1) : tidy(t)} °C`;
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
      assert.equal(await outcome(), expectedText(runAt(traceAt(loss), temp)), `${loss}% at ${temp} °C`);
    }
  }
  assert.deepEqual(exceptions, []);
});

test('a run that arrives, doctored to stop, shows it stopping', { skip: skip || (!ARRIVING && 'no arriving run in the data') }, async () => {
  const { loss, temp, run } = ARRIVING;
  await open('flip', { loss, temp });
  await until(`${showing(loss, temp)} && ${settled}`, 'the doctored result');
  assert.equal(await outcome(), expectedText(flipRun(run, traceAt(loss).nodes)));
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
  assert.equal(await outcome(), expectedText(runAt(traceAt(FAST), START_TEMP)));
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
  assert.equal(await outcome(), expectedText(runAt(traceAt(SLOW), START_TEMP)));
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
  assert.equal(await outcome(), expectedText(runAt(traceAt(START), last)));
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
    assert.equal(await outcome(), expectedText(runAt(traceAt(START), START_TEMP)));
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
const finished = expectedText(runAt(traceAt(START), START_TEMP));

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
  await until(`document.querySelector('.nv-outcome')?.textContent === 'No results were computed for this heat effect.'`, 'the message');
  assert.equal(await ev('document.querySelector(".nv-retry").hidden'), true, 'no retry');
  assert.equal(await ev('document.querySelector(".nv-body").hidden'), true, 'no stale drawing');
  assert.match(await ev('document.querySelector(".nv-live").textContent'), /No results/);
  await ev(`store.set({ mechanism: ${JSON.stringify(MECH)} })`);
  await until(settled, 'recovery');
  assert.equal(await outcome(), expectedText(runAt(traceAt(START), START_TEMP)));
  assert.deepEqual(exceptions, []);
});

// ---------- 6. what the drawing, the player and the sentences show ----------
const input = (sel, value) => ev(`(() => { const e = document.querySelector(${JSON.stringify(sel)}); e.value = ${value}; e.dispatchEvent(new Event('input', { bubbles: true })); })()`);
const text = (sel) => ev(`document.querySelector(${JSON.stringify(sel)}).textContent`);
// A loss where one temperature step up turns arriving into failing.
const FLIP = LOSSES.flatMap((loss) => {
  const runs = [...traceAt(loss).runs].sort((a, b) => a.temp_c - b.temp_c);
  return runs.slice(1).map((hot, i) => ({ loss, cool: runs[i], hot }));
}).find((p) => p.cool.arrives && !p.hot.arrives);

test('a temperature step that flips the outcome says warmer or cooler, at once and in the live region', { skip: skip || (!FLIP && 'no arriving-to-failing step in the data') }, async () => {
  const { loss, cool, hot } = FLIP;
  const step = `${Number((hot.temp_c - cool.temp_c).toFixed(3))} °C`;
  await open('plain', { loss, temp: cool.temp_c });
  await until(`${showing(loss, cool.temp_c)} && ${settled}`, 'the arriving result');
  assert.equal(await text('.nv-change'), '', 'nothing to compare with on load');
  assert.equal(await text('.nv-live'), '', 'silent on load');
  // No pause before either change: the sentence must not depend on the announcement delay.
  await ev(`store.set({ tempC: ${hot.temp_c} })`);
  await until(`${showing(loss, hot.temp_c)} && ${settled}`, 'the failing result');
  assert.equal(await text('.nv-change'), `${step} warmer than before, and the signal no longer gets through.`);
  await ev(`store.set({ tempC: ${cool.temp_c} })`);
  await until(`${showing(loss, cool.temp_c)} && ${settled}`, 'the arriving result again');
  const back = await text('.nv-change');
  assert.ok(back.startsWith(`${step} cooler than before, and the signal gets through.`), back);
  await sleep(800);
  const said = await text('.nv-live');
  assert.ok(said.includes(expectedText(cool)) && said.includes(`${step} cooler`) && said.includes(degrees(cool.temp_c)), said);
});

test('changing the loss gives no warmer or cooler sentence', { skip: skip || (!FLIP && 'no arriving-to-failing step in the data') }, async () => {
  const { loss, cool } = FLIP;
  const other = LOSSES.find((l) => l !== loss && !runAt(traceAt(l), cool.temp_c).arrives);
  if (other === undefined) return;
  await open('plain', { loss, temp: cool.temp_c });
  await until(`${showing(loss, cool.temp_c)} && ${settled}`, 'the arriving result');
  await ev(`store.set({ lossPct: ${other} })`);
  await until(`${showing(other, cool.temp_c)} && ${settled}`, 'the failing result');
  assert.equal(await text('.nv-change'), '');
});

const STOPPED = ALL_RUNS.find((x) => !x.run.arrives && traceAt(x.loss).nodes.indexOf(x.run.last_node) >= 0
  && traceAt(x.loss).nodes.indexOf(x.run.last_node) < traceAt(x.loss).nodes.length - 1);

test('the cross sits between the last node reached and the next', { skip: skip || (!STOPPED && 'no run that stops part-way') }, async () => {
  const { loss, temp, run } = STOPPED;
  await open('plain', { loss, temp });
  await until(`${showing(loss, temp)} && ${settled}`, 'the failing result');
  const i = traceAt(loss).nodes.indexOf(run.last_node);
  const xs = await ev('[...document.querySelectorAll(".nv-node")].map((c) => +c.getAttribute("cx"))');
  const cross = await ev('(() => { const b = document.querySelector(".nv-cross").getBBox(); return b.x + b.width / 2; })()');
  assert.ok(cross > xs[i] && cross < xs[i + 1], `cross at ${cross}, nodes at ${xs[i]} and ${xs[i + 1]}`);
});

test('each dark bar is the stored voltage at the chosen time', { skip: skip || (!ARRIVING && 'no arriving run in the data') }, async () => {
  const { loss, temp, run } = ARRIVING;
  const file = traceAt(loss);
  await open('plain', { loss, temp });
  await until(`${showing(loss, temp)} && ${settled}`, 'the result');
  // The sample where the nodes differ most, so a bar that ignores its voltage cannot pass.
  const spread = (i) => Math.max(...run.v_mv.map((r) => r[i])) - Math.min(...run.v_mv.map((r) => r[i]));
  const at = file.time_ms.map((_, i) => i).reduce((best, i) => (spread(i) > spread(best) ? i : best));
  await input('#nv-time', at);
  assert.equal(await text('.nv-player output'), `${file.time_ms[at].toFixed(2)} ms`, 'the clock follows the time slider');
  // Pixels per millivolt and the 0 mV line, read from the drawn grid lines (ticks 40, 0, -40, -80).
  const grid = await ev('[...document.querySelectorAll(".nv-grid")].map((l) => +l.getAttribute("y1"))');
  const perMv = (grid[3] - grid[0]) / 120;
  const y = (mv) => grid[1] - mv * perMv;
  const starts = run.v_mv.map((r) => r[0]).sort((a, b) => a - b);
  const rest = starts[starts.length >> 1];
  const bars = await ev('[...document.querySelectorAll(".nv-now")].map((r) => [+r.getAttribute("y"), +r.getAttribute("height")])');
  assert.equal(bars.length, file.nodes.length);
  let checked = 0;
  run.v_mv.forEach((row, n) => {
    const v = row[at];
    if (v < -80 || v > 40) return; // between the outer grid lines nothing can be clipped
    checked++;
    assert.ok(Math.abs(bars[n][1] - Math.abs(v - rest) * perMv) < 0.6, `node ${file.nodes[n]}: height ${bars[n][1]} for ${v} mV`);
    assert.ok(Math.abs(bars[n][0] - Math.min(y(v), y(rest))) < 0.6, `node ${file.nodes[n]}: top ${bars[n][0]} for ${v} mV`);
  });
  assert.ok(checked >= 3, `only ${checked} bars could be checked`);
  assert.ok(new Set(bars.map((b) => b[1].toFixed(1))).size > 1, 'bars differ');
});

test('the play button and the time slider move the clock', { skip }, async () => {
  const file = traceAt(START);
  await open('plain', { reduced: false });
  await until(settled, 'the end of the first playback', 9000);
  assert.equal(await text('.nv-play'), 'Send signal again');
  assert.equal(await text('.nv-player output'), `${file.time_ms.at(-1).toFixed(2)} ms`, 'held at the last moment');
  await input('#nv-time', 1);
  assert.equal(await text('.nv-player output'), `${file.time_ms[1].toFixed(2)} ms`);
  assert.equal(await text('.nv-play'), 'Continue');
  await ev('document.querySelector(".nv-play").click()');
  assert.equal(await text('.nv-play'), 'Pause');
  await until(`parseFloat(document.querySelector('.nv-player output').textContent) > ${file.time_ms[1]}`, 'the clock to advance');
  await ev('document.querySelector(".nv-play").click()');
  const paused = await text('.nv-player output');
  await sleep(200);
  assert.equal(await text('.nv-player output'), paused, 'paused');
  assert.equal(await outcome(), finished, 'the outcome stays in view');
});

test('automatic playback ends soon after the last activity, not at the end of the stored window', { skip }, async () => {
  // The run whose activity ends earliest in its window, with the same rule of thumb as nerve.js (5 mV from rest).
  const quiet = ALL_RUNS.map((x) => {
    const starts = x.run.v_mv.map((r) => r[0]).sort((a, b) => a - b);
    const rest = starts[starts.length >> 1];
    const t = traceAt(x.loss).time_ms;
    let last = 0;
    x.run.v_mv.forEach((row) => row.forEach((v, i) => { if (Math.abs(v - rest) > 5 && i > last) last = i; }));
    return { ...x, active: t[last] - t[0], span: t.at(-1) - t[0] };
  }).reduce((best, x) => (x.active / x.span < best.active / best.span ? x : best));
  if (quiet.active + 0.3 > quiet.span * 0.7) return; // every run fills its window: nothing to shorten
  await open('plain', { loss: quiet.loss, temp: quiet.temp, reduced: false });
  await until(`document.querySelector('.nv-outcome')?.textContent === 'Signal travelling…'`, 'playback');
  const began = Date.now();
  await until(settled, 'the outcome', 9000);
  const took = Date.now() - began;
  // 1 ms plays in 1 s or faster, so the outcome is due about (active + 0.3) seconds in.
  assert.ok(took < (quiet.active + 0.3) * 1000 + 700, `outcome after ${took} ms for ${quiet.active.toFixed(2)} ms of activity`);
  assert.equal(await outcome(), expectedText(quiet.run));
});

test('a value between stops is labelled as the nearest computed result', { skip }, async () => {
  const t = tempsOf(START);
  const between = t[0] + (t[1] - t[0]) / 4;
  await open('plain', { temp: t[1] });
  await until(`${showing(START, t[1])} && ${settled}`, 'an exact stop');
  assert.match(await settings(), /^Shown: /);
  await ev(`store.set({ tempC: ${between} })`);
  await until(`${showing(START, t[0])} && ${settled}`, 'the nearest stop');
  assert.match(await settings(), /^Nearest computed result: /);
  assert.equal(await outcome(), expectedText(runAt(traceAt(START), t[0])));
});

// ---------- echoes: a node that rises twice is explained, from the voltages alone ----------
// Counted here on its own: rises more than 40 mV above rest, with a fall below 20 mV above rest between them.
const risesTwice = (run) => {
  const starts = run.v_mv.map((r) => r[0]).sort((a, b) => a - b);
  const rest = starts[starts.length >> 1];
  return run.v_mv.map((row, n) => {
    let count = 0;
    let wasUp = false;
    row.forEach((v) => {
      if (!wasUp && v - rest > 40) { wasUp = true; count += 1; }
      if (wasUp && v - rest < 20) wasUp = false;
    });
    return count > 1 ? n : -1;
  }).filter((n) => n >= 0);
};
const echoNote = () => ev('(() => { const p = document.querySelector(".nv-echo"); return p.hidden ? null : p.textContent; })()');
const nodeWords = (nodes) => (nodes.length === 1 ? `Node\u00a0${nodes[0]} rises`
  : nodes.every((n, i) => i === 0 || n === nodes[i - 1] + 1) ? `Nodes ${nodes[0]} to ${nodes.at(-1)} rise`
    : `Nodes ${nodes.slice(0, -1).join(', ')} and ${nodes.at(-1)} rise`);
const ECHOING = ALL_RUNS.find((x) => risesTwice(x.run).length);
const CALM = ALL_RUNS.find((x) => !risesTwice(x.run).length && Math.abs(x.run.v_mv[1].at(-1) - x.run.v_mv[1][0]) < 15
  && x.run.v_mv[1].slice(-7).every((v) => v - x.run.v_mv[1][0] < 20));

test('a run where nodes rise twice names them in a note; a run without has no note', { skip: skip || (!ECHOING && 'no run with a second rise in the data') || (!CALM && 'every run has a second rise') }, async () => {
  const { loss, temp, run } = ECHOING;
  const file = traceAt(loss);
  await open('plain', { loss, temp });
  await until(`${showing(loss, temp)} && ${settled}`, 'the echoing run');
  const note = await echoNote();
  assert.ok(note, 'a note is shown');
  assert.ok(note.startsWith(`${nodeWords(risesTwice(run).map((i) => file.nodes[i]))} a second time in this run.`), note);
  assert.match(note, /Only one signal was sent/);
  assert.equal(await outcome(), expectedText(run), 'the outcome still follows arrives and last_node');
  await ev(`store.set({ lossPct: ${CALM.loss}, tempC: ${CALM.temp} })`);
  await until(`${showing(CALM.loss, CALM.temp)} && ${settled}`, 'the run without echoes');
  assert.equal(await echoNote(), null, 'the note goes away with the echoes');
  assert.equal(await outcome(), expectedText(CALM.run));
});

test('a second rise added to the voltages brings the note, and leaves the outcome alone', { skip: skip || (!CALM && 'every run has a second rise') }, async () => {
  const { loss, temp, run } = CALM;
  const file = traceAt(loss);
  await open('plain', { loss, temp });
  await until(`${showing(loss, temp)} && ${settled}`, 'the unchanged run');
  assert.equal(await echoNote(), null);
  await open('echo', { loss, temp });
  await until(`${showing(loss, temp)} && ${settled}`, 'the doctored run');
  assert.ok((await echoNote()).startsWith(`Node\u00a0${file.nodes[1]} rises a second time in this run.`), await echoNote());
  assert.equal(await outcome(), expectedText(run), 'same arrives and last_node, same outcome');
});

test('the echo note does not follow a doctored outcome', { skip: skip || (!ECHOING && 'no run with a second rise in the data') }, async () => {
  const { loss, temp, run } = ECHOING;
  const file = traceAt(loss);
  await open('flip', { loss, temp });
  await until(`${showing(loss, temp)} && ${settled}`, 'the flipped run');
  assert.equal(await outcome(), expectedText(flipRun(run, file.nodes)));
  assert.ok((await echoNote()).startsWith(nodeWords(risesTwice(run).map((i) => file.nodes[i]))), 'same voltages, same note');
});

test('a run doctored to never start says so', { skip }, async () => {
  await open('nostart');
  await until(settled, 'the doctored result');
  assert.equal(await outcome(), 'The signal did not start.');
  assert.ok(await ev('[...document.querySelectorAll(".nv-mark text")].some(t => t.textContent === "Did not start")'));
  const first = await ev('+document.querySelector(".nv-node").getAttribute("cx")');
  assert.ok(await ev('document.querySelector(".nv-cross").getBBox().x') < first, 'cross before the first node');
});

test('a slow file that then fails does not replace a newer result with the error', { skip }, async () => {
  await open(`slowmissing.${fileName(SLOW)}`);
  await until(settled, 'first result');
  await ev(`window.seen = []; store.set({ lossPct: ${SLOW} }); setTimeout(() => store.set({ lossPct: ${FAST} }), 300)`);
  await until(`${showing(FAST, START_TEMP)} && ${settled}`, 'the newer result');
  await sleep(SLOW_MS + 300);
  assert.equal(await outcome(), expectedText(runAt(traceAt(FAST), START_TEMP)));
  assert.ok(!(await ev('window.seen')).some((s) => s.startsWith(ERROR_TEXT)), 'the error was never shown');
  assert.equal(await ev('document.querySelector(".nv-retry").hidden'), true);
});

// ---------- 7. the sliders and the one-degree buttons (web/js/controls.js) ----------
const asc = (a) => [...a].sort((x, y) => x - y);
const closest = (stops, v) => stops.reduce((best, s) => (Math.abs(s - v) < Math.abs(best - v) - 1e-9 ? s : best));
const SLIDERS = [
  { id: 'ctl-loss', key: 'lossPct', stops: asc(INDEX.loss_pct), shown: (v) => `${tidy(v)}%`, said: (v) => `${tidy(v)} percent of each damaged segment` },
  { id: 'ctl-k', key: 'kBlockPct', stops: asc(INDEX.k_block_pct), shown: (v) => (v === 0 ? 'None' : `${tidy(v)}%`), said: (v) => (v === 0 ? 'None' : `${tidy(v)} percent of channels`) },
  { id: 'ctl-temp', key: 'tempC', stops: asc(INDEX.temps_c), shown: null, said: null },
];
const slider = (id) => ev(`(() => { const r = document.querySelector('.${id}'), i = r.querySelector('input');
  return { value: +i.value, max: +i.max, shown: r.querySelector('output').textContent, said: i.getAttribute('aria-valuetext') }; })()`);
const stepButtons = () => ev('[...document.querySelectorAll(".ctl-steps button")].map((b) => [b.textContent, b.getAttribute("aria-disabled")])');
const press = (i) => ev(`document.querySelectorAll('.ctl-steps button')[${i}].click()`); // 0 cools, 1 warms
const tempNow = () => ev('store.get().tempC');

test('every slider position stores that stop from index.json and shows it', { skip }, async () => {
  await open('plain', { page: 'controls.html' });
  await until('!document.querySelector(".ctl-grid").hidden', 'the sliders');
  for (const { id, key, stops, shown, said } of SLIDERS) {
    assert.equal((await slider(id)).max, stops.length - 1, `${id}: one position per stop`);
    for (const i of [...new Set([0, stops.length - 1, stops.length >> 1, 1].filter((j) => j < stops.length))]) {
      await input(`#${id}`, i);
      assert.equal(await ev(`store.get().${key}`), stops[i], `${id} position ${i}`);
      const now = await slider(id);
      assert.equal(now.value, i);
      if (shown) {
        assert.equal(now.shown, shown(stops[i]));
        assert.equal(now.said, said(stops[i]));
      } else {
        assert.match(now.shown, /^-?[\d.]+ °C$/);
        assert.match(now.said, /^-?[\d.]+ degrees Celsius$/);
        assert.ok(Math.abs(parseFloat(now.shown) - stops[i]) < 0.006 && Math.abs(parseFloat(now.said) - stops[i]) < 0.006, `${now.shown} / ${now.said} for ${stops[i]}`);
      }
    }
  }
  // The nerve below follows the sliders.
  const last = { loss: SLIDERS[0].stops[1] ?? SLIDERS[0].stops[0], temp: SLIDERS[2].stops[1] ?? SLIDERS[2].stops[0] };
  assert.equal(await ev('store.get().lossPct'), last.loss);
  assert.equal(await tempNow(), last.temp);
  // A value set elsewhere moves the thumb and the read-out.
  const stops = SLIDERS[0].stops;
  await ev(`store.set({ lossPct: ${stops.at(-1)} })`);
  assert.deepEqual(await slider('ctl-loss'), { value: stops.length - 1, max: stops.length - 1, shown: `${tidy(stops.at(-1))}%`, said: `${tidy(stops.at(-1))} percent of each damaged segment` });
  assert.deepEqual(exceptions, []);
});

test('Warm and Cool change the temperature by one degree and stop only at the ends', { skip }, async () => {
  const temps = SLIDERS[2].stops;
  const [lo, hi] = [temps[0], temps.at(-1)];
  const mid = closest(temps, (lo + hi) / 2);
  await open('plain', { page: 'controls.html', temp: mid });
  await until('!document.querySelector(".ctl-grid").hidden', 'the sliders');
  assert.deepEqual(await stepButtons(), [['Cool 1 °C', 'false'], ['Warm 1 °C', 'false']]);
  await press(1);
  const warmed = await tempNow();
  assert.equal(warmed, closest(temps, mid + 1), 'Warm');
  assert.ok(warmed > mid);
  await press(0);
  assert.equal(await tempNow(), closest(temps, warmed - 1), 'Cool');
  assert.ok(await tempNow() < warmed);
  assert.equal((await slider('ctl-temp')).value, temps.indexOf(await tempNow()), 'the thumb follows the buttons');

  // Less than a degree from the top: Warm still works and lands on the top stop.
  const nearTop = temps.findLast((t) => t < hi);
  const nearBottom = temps.find((t) => t > lo);
  if (nearTop !== undefined && nearTop > lo) {
    await ev(`store.set({ tempC: ${nearTop} })`);
    assert.equal((await stepButtons())[1][1], 'false', `Warm available at ${nearTop}`);
    await press(1);
    assert.equal(await tempNow(), closest(temps, nearTop + 1));
  }
  await ev(`store.set({ tempC: ${hi} })`);
  assert.deepEqual((await stepButtons()).map((b) => b[1]), ['false', 'true'], 'at the top only Warm is off');
  await press(1);
  assert.equal(await tempNow(), hi, 'Warm does nothing at the top');
  if (nearBottom !== undefined && nearBottom < hi) {
    await ev(`store.set({ tempC: ${nearBottom} })`);
    assert.equal((await stepButtons())[0][1], 'false', `Cool available at ${nearBottom}`);
    await press(0);
    assert.equal(await tempNow(), closest(temps, nearBottom - 1));
  }
  await ev(`store.set({ tempC: ${lo} })`);
  assert.deepEqual((await stepButtons()).map((b) => b[1]), ['true', 'false'], 'at the bottom only Cool is off');
  await press(0);
  assert.equal(await tempNow(), lo, 'Cool does nothing at the bottom');
  // Above the range (set from elsewhere): Cool must still bring the reader back.
  await ev(`store.set({ tempC: ${hi + 5} })`);
  assert.deepEqual((await stepButtons()).map((b) => b[1]), ['false', 'true']);
  await press(0);
  assert.equal(await tempNow(), hi);
});

test('missing index: the controls show an error and a working Try again', { skip }, async () => {
  await open(`missing.index.${Date.now()}`, { page: 'controls.html' });
  await until('document.querySelector(".ctl-status").textContent === "The controls could not be loaded."', 'the error');
  assert.equal(await ev('document.querySelector(".ctl-retry").hidden'), false);
  assert.equal(await ev('document.querySelector(".ctl-grid").hidden'), true);
  await ev('document.querySelector(".ctl-retry").click()');
  await until('!document.querySelector(".ctl-grid").hidden', 'the sliders after retrying');
  assert.equal(await ev('document.querySelector(".ctl-retry").hidden'), true);
  assert.equal(await ev('document.querySelector(".ctl-status").hidden'), true);
  assert.equal(await ev('document.querySelectorAll(".ctl-grid input[type=range]").length'), 3);
  await input('#ctl-loss', 0);
  assert.equal(await ev('store.get().lossPct'), SLIDERS[0].stops[0]);
});
