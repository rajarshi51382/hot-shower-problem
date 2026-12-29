// T13 — Browser checks for the whole page: phone and laptop sizes, keyboard focus,
// reduced motion, touch scrolling, sample-data label and console errors.
//
// Run:   node tests/e2e/run.mjs            (uses installed Chrome; no npm packages)
//        CHROME=/path/to/chrome node tests/e2e/run.mjs
//        node tests/e2e/run.mjs --allow-missing   (ignore components not written yet)
// Screenshots go to the system temp folder; the path is printed at the end.

import { createServer } from 'node:http';
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, extname, resolve, sep, posix } from 'node:path';
import { fileURLToPath } from 'node:url';

const WEB = fileURLToPath(new URL('../../web/', import.meta.url));
const ALLOW_MISSING = process.argv.includes('--allow-missing');
const OUT = mkdtempSync(join(tmpdir(), 'hotshower-e2e-'));
const VIEWPORTS = [
  { name: 'phone-360', width: 360, height: 740, mobile: true, scale: 2 },
  { name: 'laptop-1280', width: 1280, height: 800, mobile: false, scale: 1 },
];
const WIN_ROOTS = [process.env.PROGRAMFILES, process.env['PROGRAMFILES(X86)'], process.env.LOCALAPPDATA].filter(Boolean);
const CHROME_PATHS = [
  process.env.CHROME,
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
  '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser', '/usr/bin/microsoft-edge',
  ...WIN_ROOTS.map(r => join(r, 'Google', 'Chrome', 'Application', 'chrome.exe')),
  ...WIN_ROOTS.map(r => join(r, 'Microsoft', 'Edge', 'Application', 'msedge.exe')),
].filter(Boolean);
// The page must be ours: these are checked before any test runs, so a 404 or error page fails at once.
const EXPECTED_H1 = /Hot Shower Problem/;
const EXPECTED_SECTIONS = ['map', 'mechanism', 'sensitivity', 'challenges'];

// ---------- static server (same as python -m http.server, but in-process) ----------
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png' };
const server = createServer(async (req, res) => {
  // URL paths always use "/", so normalize them with posix rules on every OS (Windows included).
  let path = posix.normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname));
  if (path.endsWith('/')) path += 'index.html';
  const file = resolve(WEB, ...path.split('/').filter(Boolean));
  if (!file.startsWith(resolve(WEB) + sep)) { res.writeHead(403).end(); return; }
  let body;
  try { body = await readFile(file); } catch { res.writeHead(404).end(); return; }
  res.writeHead(200, { 'content-type': TYPES[extname(file)] || 'application/octet-stream' }).end(body);
});
await new Promise(r => server.listen(0, '127.0.0.1', r));
const BASE = `http://127.0.0.1:${server.address().port}/`;

// ---------- Chrome over the DevTools protocol ----------
const chromePath = CHROME_PATHS.find(p => existsSync(p));
if (!chromePath) { console.error('Chrome not found; set CHROME=/path/to/chrome'); process.exit(2); }
const port = 9400 + Math.floor(Math.random() * 400);
const chrome = spawn(chromePath, ['--headless=new', '--disable-gpu', `--remote-debugging-port=${port}`,
  '--remote-allow-origins=*', `--user-data-dir=${join(OUT, 'profile')}`, 'about:blank'], { stdio: 'ignore' });
const sleep = ms => new Promise(r => setTimeout(r, ms));
let targets;
for (let i = 0; i < 50 && !targets; i++) {
  await sleep(200);
  try { targets = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json(); } catch { /* not up yet */ }
}
const ws = new WebSocket(targets.find(t => t.type === 'page').webSocketDebuggerUrl);
await new Promise(r => { ws.onopen = r; });
let seq = 0; const pending = new Map(); let consoleErrors = [];
ws.onmessage = m => {
  const d = JSON.parse(m.data);
  if (d.method === 'Runtime.exceptionThrown') consoleErrors.push(d.params.exceptionDetails.exception?.description || d.params.exceptionDetails.text);
  if (d.method === 'Runtime.consoleAPICalled' && d.params.type === 'error') consoleErrors.push(d.params.args.map(a => a.value ?? a.description).join(' '));
  if (d.id && pending.has(d.id)) { pending.get(d.id)(d); pending.delete(d.id); }
};
const send = (method, params = {}) => new Promise(r => { const id = ++seq; pending.set(id, r); ws.send(JSON.stringify({ id, method, params })); });
const ev = async expr => (await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true })).result?.result?.value;
const key = async (k, code) => {
  await send('Input.dispatchKeyEvent', { type: 'keyDown', key: k, code: k, windowsVirtualKeyCode: code });
  await send('Input.dispatchKeyEvent', { type: 'keyUp', key: k, code: k, windowsVirtualKeyCode: code });
};
await send('Runtime.enable'); await send('Page.enable');

const results = [];
const check = (viewport, name, pass, detail = '') => results.push({ viewport, name, pass, detail });
const skip = (viewport, name, detail) => results.push({ viewport, name, pass: true, skipped: true, detail });

async function load(vp, { reducedMotion = false } = {}) {
  consoleErrors = [];
  await send('Emulation.setDeviceMetricsOverride', { width: vp.width, height: vp.height, deviceScaleFactor: vp.scale, mobile: vp.mobile });
  await send('Emulation.setTouchEmulationEnabled', { enabled: vp.mobile, maxTouchPoints: vp.mobile ? 1 : 0 });
  await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: reducedMotion ? 'reduce' : 'no-preference' }] });
  await send('Page.navigate', { url: BASE });
  await sleep(3000);
  await assertOurPage(vp);
}

/** Stop at once, with a failure, unless the page is ours: HTTP 200, our h1 and the expected sections. */
async function assertOurPage(vp) {
  const status = (await fetch(BASE)).status;
  const h1 = await ev("document.querySelector('h1')?.textContent || ''");
  const missing = await ev(`${JSON.stringify(EXPECTED_SECTIONS)}.filter(id => !document.getElementById(id))`);
  const problems = [];
  if (status !== 200) problems.push(`home page returned HTTP ${status}`);
  if (!EXPECTED_H1.test(h1)) problems.push(`h1 is "${h1}", not the site title`);
  if (missing?.length) problems.push(`missing sections: ${missing.join(', ')}`);
  if (problems.length) {
    console.error(`FAIL  [${vp.name}] not testing our page: ${problems.join('; ')}`);
    ws.close(); chrome.kill(); server.close();
    process.exit(1);
  }
}

for (const vp of VIEWPORTS) {
  await load(vp);
  // 1. no sideways scrolling
  const sw = await ev('document.documentElement.scrollWidth');
  check(vp.name, 'no horizontal overflow', sw <= vp.width, `page is ${sw}px wide`);
  // 2. console errors (missing components are expected until every task lands)
  const errs = consoleErrors.filter(e => !(ALLOW_MISSING && /did not load/.test(e)));
  check(vp.name, 'no console errors', errs.length === 0, errs.slice(0, 5).join(' | '));
  // 3. sample-data label shown whenever a data file is a fixture
  const fixture = await ev("Promise.all(['failure_map.json','sensitivity.json','checks.json','traces/index.json'].map(f=>fetch('data/'+f).then(r=>r.json()).then(d=>!!d.meta?.fixture).catch(()=>false))).then(a=>a.some(Boolean))");
  const banner = await ev("(()=>{const b=document.getElementById('sample-banner');return !!b && !b.hidden && b.offsetParent!==null})()");
  check(vp.name, 'sample-data label visible when data is made up', !fixture || banner, fixture ? 'fixture data present' : 'real data');
  // 4. one h1, components start at h2
  const h1 = await ev("document.querySelectorAll('h1').length");
  check(vp.name, 'exactly one h1', h1 === 1, `${h1} found`);
  // 5. keyboard: every focusable element can be reached with Tab and shows a visible focus ring
  // expected Tab stops: visible focusable elements, counting each radio group once
  const total = await ev(`(()=>{const els=[...document.querySelectorAll('a[href],button:not([disabled]),input:not([disabled]),select,textarea,[tabindex]:not([tabindex="-1"])')]
    .filter(e=>e.getClientRects().length&&!e.closest('fieldset:disabled'));const groups=new Set();let n=0;
    for(const e of els){if(e.type==='radio'){if(!groups.has(e.name)){groups.add(e.name);n++}}else n++}return n})()`);
  const seen = new Map();
  await ev('document.activeElement && document.activeElement.blur(); window.scrollTo(0,0)');
  for (let i = 0; i < total + 10; i++) {
    await key('Tab', 9);
    const info = await ev(`(()=>{const a=document.activeElement;if(!a||a===document.body)return null;
      const host=a.closest('label,.mech-option,.ch-option')||a;const s=getComputedStyle(a),h=getComputedStyle(host);
      const ring=(s.outlineStyle!=='none'&&parseFloat(s.outlineWidth)>0)||(h.outlineStyle!=='none'&&parseFloat(h.outlineWidth)>0)||s.boxShadow!=='none';
      const sec=a.closest('section[id]')?.id||'page';return {id:sec+':'+a.tagName+':'+(a.name||a.value||a.className?.baseVal||a.className||'')+':'+[...document.querySelectorAll('*')].indexOf(a),sec,ring}})()`);
    if (info && !seen.has(info.id)) seen.set(info.id, info);
  }
  const noRing = [...seen.values()].filter(x => !x.ring);
  check(vp.name, 'every Tab stop is reachable', total > 0 && seen.size >= total, total ? `${seen.size} reached, ${total} expected` : 'no focusable controls on the page');
  check(vp.name, 'visible focus ring on every focused element', noRing.length === 0, noRing.map(x => x.id).slice(0, 5).join(', '));
  // screenshot
  const shot = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true });
  await writeFile(join(OUT, `${vp.name}.png`), Buffer.from(shot.result.data, 'base64'));

  // 6. reduced motion: no running transitions or animations longer than 0.01 s
  await load(vp, { reducedMotion: true });
  const moving = await ev(`[...document.querySelectorAll('*')].filter(e=>{const s=getComputedStyle(e);
    const t=Math.max(...s.transitionDuration.split(',').map(parseFloat)),a=Math.max(...s.animationDuration.split(',').map(parseFloat));
    return (t>0.01 && s.transitionProperty!=='none') || (a>0.01 && s.animationName!=='none')}).map(e=>(e.closest('section[id]')?.id||'page')+':'+(e.className?.baseVal??e.className)).slice(0,8)`);
  check(vp.name, 'reduced motion turns off transitions and animations', moving.length === 0, moving.join(', '));

  // 7. touch: a vertical swipe over the map scrolls the page (phone only)
  if (vp.mobile && !(await ev("!!document.querySelector('#map svg')"))) skip(vp.name, 'vertical swipe over the map scrolls the page', 'map not on the page');
  else if (vp.mobile) {
    await load(vp);
    await ev("document.querySelector('#map svg').scrollIntoView({block:'center'})"); await sleep(300);
    const r = JSON.parse(await ev("JSON.stringify(document.querySelector('#map svg').getBoundingClientRect())"));
    const y0 = await ev('scrollY');
    const x = r.x + r.width * 0.6, y = r.y + r.height * 0.7;
    await send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
    for (let k = 1; k <= 10; k++) { await send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y: y - 25 * k }] }); await sleep(16); }
    await send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await sleep(600);
    const dy = (await ev('scrollY')) - y0;
    check(vp.name, 'vertical swipe over the map scrolls the page', dy > 50, `scrolled ${dy}px`);
  }
}

ws.close(); chrome.kill(); server.close();
const failed = results.filter(r => !r.pass);
for (const r of results) console.log(`${r.skipped ? 'SKIP' : r.pass ? 'PASS' : 'FAIL'}  [${r.viewport}] ${r.name}${r.detail ? ` — ${r.detail}` : ''}`);
const skipped = results.filter(r => r.skipped).length;
console.log(`\n${results.length - failed.length - skipped}/${results.length - skipped} passed${skipped ? `, ${skipped} skipped` : ''}. Screenshots: ${OUT}`);
await mkdir(OUT, { recursive: true });
await writeFile(join(OUT, 'results.json'), JSON.stringify(results, null, 1));
process.exit(failed.length ? 1 : 0);
