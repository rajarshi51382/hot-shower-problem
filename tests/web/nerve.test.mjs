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
const LOADING = 'Loading…';
const ERROR_TEXT = 'This result could not be loaded.';
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json' };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---------- data helpers (read straight from the trace files) ----------
const trace = (name) => JSON.parse(readFileSync(new URL(`${name}.json`, TRACES), 'utf8'));
const runAt = (file, temp) => file.runs.find((r) => Math.abs(r.temp_c - temp) < 1e-9);
const expectedText = (run) => (run.arrives ? 'The signal arrives.'
  : run.last_node ? `The signal stops after node\u00a0${run.last_node}.` : 'The signal did not start.');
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
window.store = createStore({ lossPct: +(q.get('loss') ?? 12), tempC: +(q.get('temp') ?? 37), kBlockPct: 0, mechanism: 'all' });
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
    const d = JSON.parse(body); d.damaged_nodes = d.nodes.slice(6, 10); body = JSON.stringify(d);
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

async function open(mode, { loss = 12, temp = 37, reduced = true } = {}) {
  exceptions = [];
  await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: reduced ? 'reduce' : 'no-preference' }] });
  await send('Page.navigate', { url: `${base}s/${mode}/harness.html?loss=${loss}&temp=${temp}` });
  await until('window.ready === true', 'the nerve to mount');
}
const degrees = (t) => `${Number.isInteger(t) ? t.toFixed(1) : t} °C`;
const showing = (loss, temp) => `(document.querySelector('.nv-settings')?.textContent || '').includes(${JSON.stringify(
  `nerve at ${degrees(temp)}, ${loss === 0 ? 'no myelin stripped' : `${loss}% of myelin`}`)})`;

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
  for (const [loss, temps] of [[12, [33, 36, 37.5, 45]], [4, [40, 42]], [20, [33, 34.5]]]) {
    const file = trace(`all_k0_l${loss}`);
    for (const temp of temps) {
      await ev(`store.set({ lossPct: ${loss}, tempC: ${temp} })`);
      await until(`${showing(loss, temp)} && ${settled}`, `${loss}% at ${temp} °C`);
      assert.equal(await outcome(), expectedText(runAt(file, temp)), `${loss}% at ${temp} °C`);
    }
  }
  assert.deepEqual(exceptions, []);
});

test('outcome and mark ignore voltages that say otherwise', { skip }, async () => {
  // l0 at 37 °C: voltages show full travel, but the doctored file says it stops at node 3.
  await open('flip', { loss: 0, temp: 37 });
  await until(settled, 'the doctored result');
  const stopped = flipRun(runAt(trace('all_k0_l0'), 37), trace('all_k0_l0').nodes);
  assert.equal(stopped.arrives, false);
  assert.equal(await outcome(), expectedText(stopped));
  assert.ok(await ev('[...document.querySelectorAll(".nv-mark text")].some(t => t.textContent === "Stopped here")'));
  assert.ok(!(await ev('!!document.querySelector(".nv-mark .nv-ring")')), 'no arrival ring');

  // l20 at 40 °C: voltages show it failing at node 8, but the doctored file says it arrives.
  await ev('store.set({ lossPct: 20, tempC: 40 })');
  await until(`${showing(20, 40)} && ${settled}`, 'the second doctored result');
  assert.equal(trace('all_k0_l20').runs.find((r) => r.temp_c === 40).arrives, false, 'the real run fails');
  assert.equal(await outcome(), 'The signal arrives.');
  assert.ok(await ev('!!document.querySelector(".nv-mark .nv-ring")'), 'arrival ring drawn');
  assert.ok(!(await ev('!!document.querySelector(".nv-mark .nv-cross")')), 'no cross');
});

// ---------- 2. quick slider changes never show an older result ----------
test('a slow older file never replaces a newer result', { skip }, async () => {
  await open('slow.all_k0_l20');
  await until(settled, 'first result');
  await ev('window.seen = []; store.set({ lossPct: 20 }); setTimeout(() => store.set({ lossPct: 4 }), 30)');
  await until(`${showing(4, 37)} && ${settled}`, 'the 4% result');
  await sleep(SLOW_MS + 600); // the 20% file has now arrived, and the announcement delay has passed
  assert.match(await settings(), /4% of myelin/);
  assert.equal(await outcome(), expectedText(runAt(trace('all_k0_l4'), 37)));
  const stale = (await ev('window.seen')).filter((s) => s.includes('20% of myelin'));
  assert.deepEqual(stale, [], 'the 20% result was never drawn');
  assert.doesNotMatch(await ev('document.querySelector(".nv-live").textContent'), /20%/);
});

test('an older file still downloading after the loading pause is ignored', { skip }, async () => {
  await open('slow.all_k0_l20');
  await until(settled, 'first result');
  // 300 ms: past the 150 ms pause, so the 20% file is already being fetched when 4% is chosen.
  await ev('window.seen = []; store.set({ lossPct: 20 }); setTimeout(() => store.set({ lossPct: 4 }), 300)');
  await until(`${showing(4, 37)} && ${settled}`, 'the 4% result');
  await sleep(SLOW_MS + 300);
  assert.match(await settings(), /4% of myelin/);
  assert.deepEqual((await ev('window.seen')).filter((s) => s.includes('20% of myelin')), []);
});

test('going back to a setting that is still loading shows that setting', { skip }, async () => {
  await open('slow.all_k0_l20');
  await until(settled, 'first result');
  await ev('store.set({ lossPct: 20 }); setTimeout(() => store.set({ lossPct: 4 }), 30); setTimeout(() => store.set({ lossPct: 20 }), 300)');
  await until(`${showing(20, 37)} && ${settled}`, 'the 20% result', SLOW_MS + 3000);
  await sleep(400);
  assert.match(await settings(), /20% of myelin/);
  assert.equal(await outcome(), expectedText(runAt(trace('all_k0_l20'), 37)));
});

test('quick temperature changes end on the last one', { skip }, async () => {
  await open('plain');
  await until(settled, 'first result');
  await ev('[33, 45, 36, 38.5].forEach((t, i) => setTimeout(() => store.set({ tempC: t }), i * 10))');
  await until(`${showing(12, 38.5)} && ${settled}`, '38.5 °C');
  await sleep(300);
  assert.match(await settings(), /38\.5 °C/);
  assert.equal(await outcome(), expectedText(runAt(trace('all_k0_l12'), 38.5)));
});

// ---------- 3. 0% loss shows no damaged stretch ----------
test('0% loss draws no damaged stretch, even if the file lists damaged nodes', { skip }, async () => {
  await open('damaged', { loss: 12 });
  await until(settled, '12% result');
  assert.ok(await ev('!!document.querySelector(".nv-band")'), 'sanity: 12% draws a damaged stretch');
  await ev('store.set({ lossPct: 0 })');
  await until(`${showing(0, 37)} && ${settled}`, '0% result');
  assert.equal(await ev('document.querySelectorAll(".nv-band, .nv-bare, .is-hurt").length'), 0);
  assert.ok(!(await ev('[...document.querySelectorAll(".nv-figure text")].some(t => /Damaged/.test(t.textContent))')));
  assert.deepEqual(await ev('[...document.querySelectorAll(".nv-details tbody tr td:first-of-type")].map(td => td.textContent)').then((a) => [...new Set(a)]), ['No']);
  assert.match(await settings(), /no myelin stripped/);
});

// ---------- 4. missing or malformed trace: error and retry ----------
for (const kind of ['missing', 'malformed', 'badjson']) {
  test(`${kind} trace shows the error and a working retry`, { skip }, async () => {
    await open(`${kind}.any.${Date.now()}`);
    await until(`document.querySelector('.nv-outcome')?.textContent === ${JSON.stringify(ERROR_TEXT)}`, 'the error');
    assert.equal(await ev('document.querySelector(".nv-retry").hidden'), false, 'retry shown');
    assert.equal(await ev('document.querySelector(".nv-body").hidden'), true, 'old drawing hidden');
    await ev('document.querySelector(".nv-retry").click()');
    assert.equal(await ev('document.activeElement.className'), 'nv-result', 'focus moves off the vanishing button');
    await until(settled, 'the retried result');
    assert.equal(await outcome(), expectedText(runAt(trace('all_k0_l12'), 37)));
    assert.equal(await ev('document.querySelector(".nv-retry").hidden'), true, 'retry hidden again');
  });
}

test('a failure after a good result replaces it, not leaves it on screen', { skip }, async () => {
  await open(`missing.all_k0_l16.${Date.now()}`);
  await until(settled, 'first result');
  await ev('store.set({ lossPct: 16 })');
  await until(`document.querySelector('.nv-outcome')?.textContent === ${JSON.stringify(ERROR_TEXT)}`, 'the error');
  assert.equal(await ev('document.querySelector(".nv-body").hidden'), true);
  assert.equal(await ev('document.querySelector(".nv-live").textContent'), ERROR_TEXT, 'announced');
});

test('missing index shows the error and a working retry', { skip }, async () => {
  await open(`missing.index.${Date.now()}`);
  await until(`document.querySelector('.nv-outcome')?.textContent === ${JSON.stringify(ERROR_TEXT)}`, 'the error');
  await ev('document.querySelector(".nv-retry").click()');
  await until(settled, 'the retried result');
});

// ---------- 5. reduced motion shows the finished result ----------
test('reduced motion: finished result at once, no playback', { skip }, async () => {
  await open('plain', { reduced: true });
  await until(settled, 'result');
  assert.ok(!(await ev('window.seen')).some((s) => s.startsWith('Signal travelling')), 'never shown mid-flight');
  assert.equal(await outcome(), expectedText(runAt(trace('all_k0_l12'), 37)));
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
  assert.equal(await outcome(), expectedText(runAt(trace('all_k0_l12'), 37)));
  assert.equal(await ev('document.querySelector(".nv-play").hidden'), true);
});
