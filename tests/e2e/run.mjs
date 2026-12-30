// T13 — Browser checks for the whole page: phone and laptop sizes, keyboard focus,
// reduced motion, touch scrolling, sample-data label and console errors.
//
// Run:   node tests/e2e/run.mjs            (uses installed Chrome; no npm packages)
//        CHROME=/path/to/chrome node tests/e2e/run.mjs
//        node tests/e2e/run.mjs --allow-missing   (a component whose file does not exist yet is a SKIP,
//                                                  not a failure; a component that exists but breaks still fails)
// Needs Node 22 or newer (built-in WebSocket) and Chrome or Edge.
// Screenshots go to the system temp folder; the path is printed at the end.

import { createServer } from 'node:http';
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, extname, resolve, sep, posix } from 'node:path';
import { fileURLToPath } from 'node:url';

if (typeof WebSocket === 'undefined') { console.error(`This check needs Node 22 or newer (this is ${process.version}).`); process.exit(2); }

// E2E_WEB_DIR points the check at a copy of web/ (used to test this script against a broken page).
const WEB = process.env.E2E_WEB_DIR || fileURLToPath(new URL('../../web/', import.meta.url));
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
const DELAY_MS = Number(process.env.E2E_DATA_DELAY_MS) || 0; // testing aid: answer data/ requests late
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png' };
const server = createServer(async (req, res) => {
  // URL paths always use "/", so normalize them with posix rules on every OS (Windows included).
  let path = posix.normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname));
  if (path.endsWith('/')) path += 'index.html';
  const file = resolve(WEB, ...path.split('/').filter(Boolean));
  if (!file.startsWith(resolve(WEB) + sep)) { res.writeHead(403).end(); return; }
  if (DELAY_MS && path.startsWith('/data/')) await new Promise(r => setTimeout(r, DELAY_MS));
  let body;
  try { body = await readFile(file); } catch { res.writeHead(404).end(); return; }
  res.writeHead(200, { 'content-type': TYPES[extname(file)] || 'application/octet-stream' }).end(body);
});
await new Promise(r => server.listen(0, '127.0.0.1', r));
const BASE = `http://127.0.0.1:${server.address().port}/`;

// ---------- Chrome over the DevTools protocol ----------
const chromePath = CHROME_PATHS.find(p => existsSync(p));
if (!chromePath) { console.error('Chrome not found; set CHROME=/path/to/chrome'); process.exit(2); }
// Port 0 lets the browser pick a free port, so two runs at the same time never share a browser.
// The browser writes the port it chose to <profile>/DevToolsActivePort.
const PROFILE = join(OUT, 'profile');
const chrome = spawn(chromePath, ['--headless=new', '--disable-gpu', '--remote-debugging-port=0',
  '--remote-allow-origins=*', `--user-data-dir=${PROFILE}`, 'about:blank'], { stdio: 'ignore' });
const sleep = ms => new Promise(r => setTimeout(r, ms));
let ws = null; let finishing = false;
/** Close everything we started and delete the browser profile (about 100 MB a run). */
async function cleanup() {
  finishing = true;
  try { ws?.close(); } catch { /* already closed */ }
  server.close();
  if (chrome.exitCode === null && chrome.signalCode === null) {
    const gone = new Promise(r => chrome.once('exit', r));
    chrome.kill();
    await Promise.race([gone, sleep(3000)]);
  }
  await sleep(300); // the browser's helper processes let go of the profile files
  try { rmSync(PROFILE, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); } catch { /* left in the temp folder */ }
}
async function fatal(message, code = 1) {
  if (finishing) return;
  console.error(`FAIL  ${message}`);
  await cleanup();
  process.exit(code);
}

let port;
for (let i = 0; i < 150 && !port; i++) {
  await sleep(200);
  try { port = Number(readFileSync(join(PROFILE, 'DevToolsActivePort'), 'utf8').split('\n')[0]) || undefined; } catch { /* not up yet */ }
}
let targets;
for (let i = 0; port && i < 50 && !targets; i++) {
  try { targets = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json(); } catch { await sleep(200); }
}
const pageTarget = targets?.find(t => t.type === 'page');
if (!pageTarget) await fatal(`the browser did not start (${chromePath})`, 2);

ws = new WebSocket(pageTarget.webSocketDebuggerUrl);
await new Promise((r, rej) => { ws.onopen = r; ws.onerror = () => rej(new Error('no connection')); }).catch(() => fatal('could not connect to the browser', 2));
ws.onclose = () => fatal('the browser closed before the checks finished');
ws.onerror = () => fatal('the connection to the browser failed');
let seq = 0; const pending = new Map();
let consoleErrors = []; let httpErrors = []; const inflight = new Set();
ws.onmessage = m => {
  const d = JSON.parse(m.data);
  if (d.method === 'Runtime.exceptionThrown') consoleErrors.push(d.params.exceptionDetails.exception?.description || d.params.exceptionDetails.text);
  if (d.method === 'Runtime.consoleAPICalled' && d.params.type === 'error') consoleErrors.push(d.params.args.map(a => a.value ?? a.description).join(' '));
  if (d.method === 'Network.requestWillBeSent') inflight.add(d.params.requestId);
  if (d.method === 'Network.loadingFinished' || d.method === 'Network.loadingFailed') inflight.delete(d.params.requestId);
  if (d.method === 'Network.responseReceived' && d.params.response.status >= 400) httpErrors.push({ status: d.params.response.status, url: d.params.response.url });
  if (d.id && pending.has(d.id)) { pending.get(d.id)(d); pending.delete(d.id); }
};
const COMMAND_TIMEOUT_MS = 30000;
const send = (method, params = {}) => new Promise(r => {
  const id = ++seq;
  const timer = setTimeout(() => fatal(`the browser did not answer ${method} within ${COMMAND_TIMEOUT_MS / 1000} s`), COMMAND_TIMEOUT_MS);
  pending.set(id, d => { clearTimeout(timer); r(d); });
  ws.send(JSON.stringify({ id, method, params }));
});
const ev = async expr => (await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true })).result?.result?.value;
const key = async (k, code) => {
  await send('Input.dispatchKeyEvent', { type: 'keyDown', key: k, code: k, windowsVirtualKeyCode: code });
  await send('Input.dispatchKeyEvent', { type: 'keyUp', key: k, code: k, windowsVirtualKeyCode: code });
};
await send('Runtime.enable'); await send('Page.enable'); await send('Network.enable');

const results = [];
const check = (viewport, name, pass, detail = '') => results.push({ viewport, name, pass, detail });
const skip = (viewport, name, detail) => results.push({ viewport, name, pass: true, skipped: true, detail });

// The page is ready when the document has loaded, the "Loading" line is gone, no request is in
// flight and the page has stopped changing for a second. A fixed wait gave false passes and false
// failures on a slow machine.
const READY_TIMEOUT_MS = 30000;
const SETTLE_MS = 1000;
async function waitReady() {
  const t0 = Date.now(); let last = null; let since = Date.now();
  while (Date.now() - t0 < READY_TIMEOUT_MS) {
    await sleep(200);
    const sig = await ev(`(()=>{if(document.readyState!=='complete'||document.getElementById('loading'))return null;
      const vis=id=>{const e=document.getElementById(id);return e?String(e.hidden):'-'};
      return [document.body.querySelectorAll('*').length,document.querySelectorAll('[hidden]').length,vis('sample-banner'),vis('data-notice')].join('|')})()`);
    if (sig == null || inflight.size > 0 || sig !== last) { last = sig ?? null; since = Date.now(); continue; }
    if (Date.now() - since >= SETTLE_MS) return true;
  }
  return false;
}

async function load(vp, { reducedMotion = false, page = '' } = {}) {
  inflight.clear();
  await send('Emulation.setDeviceMetricsOverride', { width: vp.width, height: vp.height, deviceScaleFactor: vp.scale, mobile: vp.mobile });
  await send('Emulation.setTouchEmulationEnabled', { enabled: vp.mobile, maxTouchPoints: vp.mobile ? 1 : 0 });
  await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: reducedMotion ? 'reduce' : 'no-preference' }] });
  await send('Page.navigate', { url: BASE + page });
  const ready = await waitReady();
  await assertOurPage(vp, page);
  if (!ready) check(vp.name, `${page || 'home page'} finished loading`, false, `still loading or changing after ${READY_TIMEOUT_MS / 1000} s`);
}

/** Stop at once, with a failure, unless the page is ours: HTTP 200, our h1 and the expected sections. */
async function assertOurPage(vp, page = '') {
  const status = (await fetch(BASE + page)).status;
  const h1 = await ev("document.querySelector('h1')?.textContent || ''");
  const missing = page ? [] : await ev(`${JSON.stringify(EXPECTED_SECTIONS)}.filter(id => !document.getElementById(id))`);
  const problems = [];
  if (status !== 200) problems.push(`${page || 'home page'} returned HTTP ${status}`);
  if (page ? !h1.trim() : !EXPECTED_H1.test(h1)) problems.push(`h1 is "${h1}", not the ${page ? 'page' : 'site'} title`);
  if (missing?.length) problems.push(`missing sections: ${missing.join(', ')}`);
  if (problems.length) await fatal(`[${vp.name}] not testing our page: ${problems.join('; ')}`);
}

/** Checks that apply to any page: sideways scrolling, one h1, Tab order and focus rings. */
async function pageChecks(vp, label) {
  const tag = label ? ` (${label})` : '';
  // no sideways scrolling
  const sw = await ev('document.documentElement.scrollWidth');
  check(vp.name, `no horizontal overflow${tag}`, sw <= vp.width, `page is ${sw}px wide`);
  // one h1, components start at h2
  const h1 = await ev("document.querySelectorAll('h1').length");
  check(vp.name, `exactly one h1${tag}`, h1 === 1, `${h1} found`);
  // keyboard: every focusable element can be reached with Tab and shows a visible focus ring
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
  check(vp.name, `every Tab stop is reachable${tag}`, total > 0 && seen.size >= total, total ? `${seen.size} reached, ${total} expected` : 'no focusable controls on the page');
  check(vp.name, `visible focus ring on every focused element${tag}`, noRing.length === 0, noRing.map(x => x.id).slice(0, 5).join(', '));
}

for (const vp of VIEWPORTS) {
  consoleErrors = []; httpErrors = []; // collected over every load at this size, read at the end
  await load(vp);
  // 1. every section is built. A component that exists but broke always fails. A section hidden
  //    because its file does not exist fails too, unless --allow-missing.
  const sections = await ev(`[...document.querySelectorAll('main > section')].map(s=>({id:s.id,hidden:s.hidden,empty:!s.children.length,broken:/This part of the page is not available/.test(s.textContent)}))`);
  const broken = sections.filter(s => s.broken).map(s => s.id);
  const notBuilt = sections.filter(s => !s.broken && (s.hidden || s.empty)).map(s => s.id);
  check(vp.name, 'no section is broken', broken.length === 0, broken.join(', '));
  if (notBuilt.length && ALLOW_MISSING) skip(vp.name, 'every section is built', `not built: ${notBuilt.join(', ')} (--allow-missing)`);
  else check(vp.name, 'every section is built', notBuilt.length === 0, notBuilt.length ? `hidden or empty: ${notBuilt.join(', ')}` : `${sections.length} sections`);
  // 2. sample-data label shown whenever a data file is a fixture; provisional notice likewise
  const metas = await ev("Promise.all(['failure_map.json','sensitivity.json','checks.json','traces/index.json'].map(f=>fetch('data/'+f).then(r=>r.json()).then(d=>({fixture:!!d.meta?.fixture,provisional:!d.meta?.fixture&&!!d.meta?.provisional})).catch(()=>({}))))");
  const fixture = metas.some(m => m.fixture), provisional = metas.some(m => m.provisional);
  const shown = id => ev(`(()=>{const b=document.getElementById('${id}');return !!b && !b.hidden && b.offsetParent!==null})()`);
  check(vp.name, 'sample-data label visible when data is made up', !fixture || await shown('sample-banner'), fixture ? 'fixture data present' : 'real data');
  check(vp.name, 'provisional notice visible when results are provisional', !provisional || await shown('data-notice'), provisional ? 'provisional data present' : 'no provisional data');
  // 3. overflow, h1, keyboard
  await pageChecks(vp, '');
  // screenshot
  const shot = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true });
  await writeFile(join(OUT, `${vp.name}.png`), Buffer.from(shot.result.data, 'base64'));

  // 3b. the components work when used, not only when looked at
  const until = async (expr, ms = 6000) => { const t0 = Date.now(); let v; while (Date.now() - t0 < ms) { v = await ev(expr); if (v) return v; await sleep(150); } return v; };
  const has = sel => ev(`!!document.querySelector(${JSON.stringify(sel)})`);
  const primerBtn = label => `[...document.querySelectorAll('#primer button')].find(b=>b.textContent.trim()===${JSON.stringify(label)})`;
  if (!(await has('#primer button'))) skip(vp.name, 'primer: warm fails, cooler arrives', 'primer not on the page');
  else {
    for (let i = 0; i < 4; i++) await ev(`${primerBtn('Next')}?.click()`);
    const warm = await until("(t=>/fails/.test(t)&&t)(document.querySelector('#primer [role=status]')?.textContent||'')");
    await ev(`${primerBtn('Cooler')}?.click()`);
    const cool = await until("(t=>t.trim()==='The signal arrives.'&&t)(document.querySelector('#primer [role=status]')?.textContent||'')");
    check(vp.name, 'primer: warm fails, cooler arrives', !!warm && !!cool, `warm: "${warm || ''}", cooler: "${cool || ''}"`);
  }
  if (!(await ev("document.querySelectorAll('#mechanism input').length>1"))) skip(vp.name, 'heat-effect switch changes the page', 'switch not on the page');
  else {
    await ev("document.querySelectorAll('#mechanism input')[1].click()");
    const m = await until("(()=>{const i=document.querySelectorAll('#mechanism input')[1];const n=document.querySelector('#mechanism .panel-note')?.textContent.trim();return i.checked&&n?n:''})()", 3000);
    check(vp.name, 'heat-effect switch changes the page', !!m, m ? '' : 'second option not checked or no note under the switch');
    await ev("document.querySelectorAll('#mechanism input')[0].click()");
  }
  if (!(await has('#ctl-loss')) || !(await has('#sensitivity .sens-you'))) skip(vp.name, 'loss slider moves the "How sure are we?" marker and column', 'slider or panel not on the page');
  else {
    const at = async v => { await ev(`(()=>{const e=document.getElementById('ctl-loss');e.value=Math.round(Number(e.max)*${v});e.dispatchEvent(new Event('input',{bubbles:true}));e.dispatchEvent(new Event('change',{bubbles:true}))})()`); await sleep(300);
      return ev("document.querySelector('#sensitivity .sens-live-head').textContent+'|'+document.querySelector('#sensitivity .sens-you').getAttribute('x1')"); };
    const [h1a, x1a] = (await at(0.5)).split('|'), [h1b, x1b] = (await at(0.8)).split('|');
    check(vp.name, 'loss slider moves the "How sure are we?" marker and column', h1a !== h1b && x1a !== x1b, `"${h1a}" x ${x1a}; "${h1b}" x ${x1b}`);
  }
  // 3c. a link to a section from another page lands on that section
  await load(vp, { page: 'index.html#sensitivity' });
  const top = await until("(()=>{const t=document.getElementById('sensitivity')?.getBoundingClientRect().top;return t!=null&&Math.abs(t)<300?String(Math.round(t)):''})()", 3000);
  check(vp.name, 'index.html#sensitivity opens at that section', top !== '' && top != null && top !== false, `section top ${top || await ev("Math.round(document.getElementById('sensitivity')?.getBoundingClientRect().top)")}px, scrollY ${await ev('Math.round(scrollY)')}`);

  // 4. the about page (safety statement, limits, references, AI disclosure)
  await load(vp, { page: 'about.html' });
  await pageChecks(vp, 'about page');

  // 5. reduced motion: no running transitions or animations longer than 0.01 s
  await load(vp, { reducedMotion: true });
  const moving = await ev(`[...document.querySelectorAll('*')].filter(e=>{const s=getComputedStyle(e);
    const t=Math.max(...s.transitionDuration.split(',').map(parseFloat)),a=Math.max(...s.animationDuration.split(',').map(parseFloat));
    return (t>0.01 && s.transitionProperty!=='none') || (a>0.01 && s.animationName!=='none')}).map(e=>(e.closest('section[id]')?.id||'page')+':'+(e.className?.baseVal??e.className)).slice(0,8)`);
  check(vp.name, 'reduced motion turns off transitions and animations', moving.length === 0, moving.join(', '));

  // 6. touch: a vertical swipe over the map scrolls the page (phone only)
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

  // 7. console errors and failed requests, over every load above. --allow-missing forgives only the
  //    404 for the script or stylesheet of a section that is not built; it never hides an error.
  check(vp.name, 'no console errors', consoleErrors.length === 0, [...new Set(consoleErrors)].slice(0, 5).join(' | '));
  const forgiven = u => ALLOW_MISSING && notBuilt.some(id => new RegExp(`/(js|css)/${id}\\.(js|css)$`).test(new URL(u).pathname));
  const failedUrls = [...new Set(httpErrors.filter(e => !forgiven(e.url)).map(e => `${e.status} ${new URL(e.url).pathname}`))];
  check(vp.name, 'every request succeeds', failedUrls.length === 0, failedUrls.slice(0, 5).join(', '));
}

const failed = results.filter(r => !r.pass);
for (const r of results) console.log(`${r.skipped ? 'SKIP' : r.pass ? 'PASS' : 'FAIL'}  [${r.viewport}] ${r.name}${r.detail ? ` — ${r.detail}` : ''}`);
const skipped = results.filter(r => r.skipped).length;
console.log(`\n${results.length - failed.length - skipped}/${results.length - skipped} passed${skipped ? `, ${skipped} skipped` : ''}. Screenshots: ${OUT}`);
await mkdir(OUT, { recursive: true });
await writeFile(join(OUT, 'results.json'), JSON.stringify(results, null, 1));
await cleanup();
process.exit(failed.length ? 1 : 0);
