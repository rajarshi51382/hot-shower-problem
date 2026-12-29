// T13 — Browser checks for the whole page: phone and laptop sizes, keyboard focus,
// reduced motion, touch scrolling, sample-data label and console errors; and, so a restyle
// cannot quietly break them: nothing loaded from other sites, no photos or generated images,
// readable text contrast and size, content not left hidden by scroll effects, and a 320 px reflow.
//
// Run:   node tests/e2e/run.mjs            (uses installed Chrome; no npm packages)
//        CHROME=/path/to/chrome node tests/e2e/run.mjs
//        node tests/e2e/run.mjs --allow-missing   (ignore components not written yet)
//        node tests/e2e/run.mjs --web <folder>      (test another copy of the site, e.g. a revamp worktree's web/)
//        node tests/e2e/run.mjs --url <url>         (test a site that is already being served)
// Screenshots go to the system temp folder; the path is printed at the end.

import { createServer } from 'node:http';
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, extname, resolve, sep, posix } from 'node:path';
import { fileURLToPath } from 'node:url';

const argOf = name => { const i = process.argv.indexOf(name); return i > 0 ? process.argv[i + 1] : undefined; };
const WEB = argOf('--web') ? resolve(argOf('--web')) : fileURLToPath(new URL('../../web/', import.meta.url));
const URL_ARG = argOf('--url');
if (!URL_ARG && !existsSync(join(WEB, 'index.html'))) { console.error(`No index.html in ${WEB}`); process.exit(2); }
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
  let path;
  try { path = posix.normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname)); } catch { res.writeHead(400).end(); return; }
  if (path.endsWith('/')) path += 'index.html';
  const file = resolve(WEB, ...path.split('/').filter(Boolean));
  if (!file.startsWith(resolve(WEB) + sep)) { res.writeHead(403).end(); return; }
  let body;
  try { body = await readFile(file); } catch { res.writeHead(404).end(); return; }
  res.writeHead(200, { 'content-type': TYPES[extname(file)] || 'application/octet-stream' }).end(req.method === 'HEAD' ? undefined : body);
});
if (!URL_ARG) await new Promise(r => server.listen(0, '127.0.0.1', r));
const BASE = URL_ARG ? (URL_ARG.endsWith('/') || /\.html?$/.test(URL_ARG) ? URL_ARG : URL_ARG + '/') : `http://127.0.0.1:${server.address().port}/`;

// ---------- Chrome over the DevTools protocol ----------
const sleep = ms => new Promise(r => setTimeout(r, ms));
const chromePath = CHROME_PATHS.find(p => existsSync(p));
if (!chromePath) { console.error('Chrome not found; set CHROME=/path/to/chrome'); if (server.listening) server.close(); process.exit(2); }
// Own profile folder, deleted at the end. Port 0 lets Chrome pick a free port and write it to
// DevToolsActivePort, so we can never attach to some other Chrome that happens to use a port.
const PROFILE = mkdtempSync(join(tmpdir(), 'hotshower-e2e-profile-'));
const chrome = spawn(chromePath, ['--headless=new', '--disable-gpu', '--remote-debugging-port=0',
  '--remote-allow-origins=*', `--user-data-dir=${PROFILE}`, 'about:blank'], { stdio: 'ignore' });
let ws;
let finished = false;
function cleanup() {
  if (finished) return;
  finished = true;
  try { ws?.close(); } catch { /* already closed */ }
  try { chrome.kill(); } catch { /* already gone */ }
  if (server.listening) server.close();
  // Chrome may hold files for a moment after it exits (Windows), so retry briefly.
  try { rmSync(PROFILE, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch { /* left in the temp folder */ }
}
const fail = (msg) => { console.error(`FAIL  ${msg}`); cleanup(); process.exit(1); };
for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => { cleanup(); process.exit(130); });
process.on('uncaughtException', (err) => fail(`runner error: ${err?.stack || err}`));
process.on('unhandledRejection', (err) => fail(`runner error: ${err?.stack || err}`));
chrome.on('exit', (code) => { if (!finished) fail(`Chrome exited early (code ${code})`); });

let port;
for (let i = 0; i < 100 && !port; i++) {
  await sleep(150);
  try { port = Number(readFileSync(join(PROFILE, 'DevToolsActivePort'), 'utf8').split('\n')[0]); } catch { /* not written yet */ }
}
if (!port) fail('Chrome did not open a DevTools port within 15 s');
const targets = await (await fetch(`http://127.0.0.1:${port}/json/list`, { signal: AbortSignal.timeout(10000) })).json();
ws = new WebSocket(targets.find(t => t.type === 'page').webSocketDebuggerUrl);
await new Promise((ok, no) => {
  const t = setTimeout(() => no(new Error('DevTools connection timed out')), 10000);
  ws.onopen = () => { clearTimeout(t); ok(); };
  ws.onerror = () => { clearTimeout(t); no(new Error('DevTools connection failed')); };
});
let seq = 0; const pending = new Map(); let consoleErrors = []; let requests = [];
// A component file that is not written yet, allowed with --allow-missing: main.js asks for it and gets a 404.
const MISSING_OK = /\/js\/[a-z]+\.js$/;
ws.onmessage = m => {
  const d = JSON.parse(m.data);
  if (d.method === 'Runtime.exceptionThrown') consoleErrors.push(d.params.exceptionDetails.exception?.description || d.params.exceptionDetails.text);
  if (d.method === 'Runtime.consoleAPICalled' && d.params.type === 'error') consoleErrors.push(d.params.args.map(a => a.value ?? a.description).join(' '));
  // Failed file loads (a missing stylesheet, script or data file) are reported here, not by Runtime.
  if (d.method === 'Network.responseReceived' && d.params.response.status >= 400) {
    const { url, status } = d.params.response;
    if (!(ALLOW_MISSING && status === 404 && MISSING_OK.test(url))) consoleErrors.push(`HTTP ${status} ${url}`);
  }
  if (d.method === 'Network.requestWillBeSent') requests.push(d.params.request.url);
  if (d.method === 'Network.responseReceived') requests.push({ url: d.params.response.url, mime: d.params.response.mimeType, type: d.params.type });
  if (d.method === 'Network.loadingFailed' && !d.params.canceled) consoleErrors.push(`load failed: ${d.params.errorText}`);
  if (d.id && pending.has(d.id)) { pending.get(d.id)(d); pending.delete(d.id); }
};
ws.onclose = () => { if (!finished) fail('DevTools connection closed unexpectedly'); };
const send = (method, params = {}) => new Promise((ok, no) => {
  const id = ++seq;
  const t = setTimeout(() => { pending.delete(id); no(new Error(`DevTools call ${method} timed out`)); }, 30000);
  pending.set(id, (d) => { clearTimeout(t); ok(d); });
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

async function load(vp, { reducedMotion = false } = {}) {
  consoleErrors = []; requests = [];
  await send('Emulation.setDeviceMetricsOverride', { width: vp.width, height: vp.height, deviceScaleFactor: vp.scale, mobile: vp.mobile });
  await send('Emulation.setTouchEmulationEnabled', { enabled: vp.mobile, maxTouchPoints: vp.mobile ? 1 : 0 });
  await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: reducedMotion ? 'reduce' : 'no-preference' }] });
  await send('Page.navigate', { url: BASE });
  // Wait until every section is either hidden or filled in by its component (at most 15 s).
  for (let i = 0; i < 60; i++) {
    await sleep(250);
    if (await ev("document.readyState === 'complete' && [...document.querySelectorAll('main > section')].every(s => s.hidden || s.children.length || s.textContent.trim())")) break;
  }
  await sleep(500); // let first draws and announcements settle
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
    fail(`[${vp.name}] not testing our page: ${problems.join('; ')}`);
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
  // Expected Tab stops: every visible focusable element, each radio group counted once. Each one is
  // tagged first, so the check compares WHICH stops are reached, not just how many.
  const expected = await ev(`(()=>{const sel='a[href],button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),summary,[tabindex]';
    const native=e=>e.matches('a[href],button,input,select,textarea,summary');
    // A visible native control must be reachable even if someone set tabindex=-1 on it (that is the bug
    // to catch); other elements with tabindex=-1 are focus targets for scripts, not Tab stops.
    const els=[...document.querySelectorAll(sel)].filter(e=>(native(e)||e.getAttribute('tabindex')!=='-1')&&e.getClientRects().length&&!e.closest('fieldset:disabled,[inert]'));
    const keys=new Set();els.forEach((e,i)=>{const k=e.type==='radio'?'radio:'+e.name:'stop:'+i;e.dataset.e2eStop=k;keys.add(k)});
    return [...keys]})()`);
  const seen = new Map();
  await ev('document.activeElement && document.activeElement.blur(); window.scrollTo(0,0)');
  for (let i = 0; i < expected.length + 10; i++) {
    await key('Tab', 9);
    const info = await ev(`(()=>{const a=document.activeElement;if(!a||a===document.body)return null;
      const host=a.closest('label,.mech-option,.ch-option')||a;const s=getComputedStyle(a),h=getComputedStyle(host);
      const seen=st=>st.outlineStyle!=='none'&&parseFloat(st.outlineWidth)>0&&!/rgba\\(.*,\\s*0\\)$|transparent/.test(st.outlineColor);
      const ring=seen(s)||seen(h)||(s.boxShadow!=='none'&&!/rgba\\(.*,\\s*0\\)/.test(s.boxShadow));
      const sec=a.closest('section[id]')?.id||'page';return {key:a.dataset.e2eStop||'untagged:'+a.tagName,label:sec+':'+a.tagName+':'+(a.textContent||a.name||a.className||'').trim().slice(0,30),ring}})()`);
    if (info && !seen.has(info.key)) seen.set(info.key, info);
  }
  const missed = expected.filter(k => !seen.has(k));
  const missedLabels = missed.length ? await ev(`${JSON.stringify(missed)}.map(k=>{const e=document.querySelector('[data-e2e-stop="'+k+'"]');return (e?.closest('section[id]')?.id||'page')+':'+e?.tagName+':'+(e?.textContent||e?.name||'').trim().slice(0,30)})`) : [];
  const noRing = [...seen.values()].filter(x => !x.ring);
  check(vp.name, 'every Tab stop is reachable', expected.length > 0 && missed.length === 0,
    expected.length ? `${expected.length - missed.length} of ${expected.length} reached${missed.length ? `; not reached: ${missedLabels.slice(0, 5).join(', ')}` : ''}` : 'no focusable controls on the page');
  check(vp.name, 'visible focus ring on every focused element', noRing.length === 0, noRing.map(x => x.label).slice(0, 5).join(', '));

  // 8. nothing from other sites: the page must work offline from its own folder
  const own = new URL(BASE).origin;
  const foreign = [...new Set(requests.filter(r => typeof r === 'string').filter(u => !/^(data|blob|about):/.test(u) && new URL(u).origin !== own))];
  check(vp.name, 'nothing loaded from other sites', foreign.length === 0, foreign.slice(0, 5).join(', '));
  // 9. no photos or generated pictures: every image is SVG drawn by us (team rule for the revamp)
  const raster = [...new Set(requests.filter(r => typeof r === 'object' && /^image\//.test(r.mime) && r.mime !== 'image/svg+xml').map(r => r.url.replace(own, '')))];
  const cssRaster = await ev(`[...document.querySelectorAll('*')].flatMap(e=>{const b=getComputedStyle(e).backgroundImage;return [...b.matchAll(/url\\("?([^")]+)"?\\)/g)].map(m=>m[1])}).filter(u=>!/\\.svg(\\?|#|$)|^data:image\\/svg/.test(u))`);
  const rasters = [...new Set([...raster, ...cssRaster])];
  check(vp.name, 'no photos or generated images (SVG only)', rasters.length === 0, rasters.slice(0, 5).join(', '));
  // 10-12 need every scroll-triggered effect to have run: scroll through the page first.
  await ev(`(async()=>{const h=document.documentElement.scrollHeight;for(let y=0;y<=h;y+=Math.max(200,innerHeight/2)){scrollTo(0,y);await new Promise(r=>setTimeout(r,60))}scrollTo(0,0)})()`);
  await sleep(1500);
  // 10. nothing left invisible: text that a reader should see is not stuck at opacity 0 or hidden by a reveal effect
  const ghosts = await ev(`(()=>{const out=[];for(const e of document.querySelectorAll('main *, header *, footer *')){
    if(!e.childNodes.length||![...e.childNodes].some(n=>n.nodeType===3&&n.textContent.trim()))continue;
    if(e.closest('[hidden],[aria-hidden="true"],.visually-hidden,.sr-only,details:not([open])'))continue;
    if(!e.getClientRects().length)continue;
    let o=1,el=e;while(el&&el!==document.documentElement){const s=getComputedStyle(el);o*=parseFloat(s.opacity);if(s.visibility==='hidden'){o=0;break}el=el.parentElement}
    if(o<0.2)out.push((e.closest('section[id]')?.id||'page')+':'+e.tagName+':'+e.textContent.trim().slice(0,30))}return out.slice(0,8)})()`);
  check(vp.name, 'no text left invisible after scrolling', ghosts.length === 0, ghosts.join(', '));
  // 11. text contrast meets WCAG AA (4.5:1, or 3:1 for large text) on a solid background.
  // Text over a picture or gradient cannot be measured this way; it is listed, not failed.
  const contrast = await ev(`(()=>{const parse=c=>{const m=c.match(/rgba?\\(([^)]+)\\)/);if(!m)return null;const p=m[1].split(/[ ,\\/]+/).filter(Boolean).map(Number);return {r:p[0],g:p[1],b:p[2],a:p.length>3?p[3]:1}};
    const lum=c=>{const f=v=>{v/=255;return v<=0.03928?v/12.92:((v+0.055)/1.055)**2.4};return 0.2126*f(c.r)+0.7152*f(c.g)+0.0722*f(c.b)};
    const over=(t,b)=>({r:t.r*t.a+b.r*(1-t.a),g:t.g*t.a+b.g*(1-t.a),b:t.b*t.a+b.b*(1-t.a),a:1});
    const bgOf=e=>{const layers=[];for(let el=e;el;el=el.parentElement){const s=getComputedStyle(el);if(s.backgroundImage!=='none')return null;const c=parse(s.backgroundColor);if(c&&c.a>0){layers.push(c);if(c.a>=1)break}}
      let bg={r:255,g:255,b:255,a:1};for(const c of layers.reverse())bg=over(c,bg);return bg};
    const bad=[],unknown=[];for(const e of document.querySelectorAll('body *')){
      if(!e.getClientRects().length||![...e.childNodes].some(n=>n.nodeType===3&&n.textContent.trim()))continue;
      if(e.closest('[hidden],[aria-hidden="true"],svg'))continue;
      const s=getComputedStyle(e);const bg=bgOf(e);const label=(e.closest('section[id]')?.id||'page')+':'+e.tagName+':'+e.textContent.trim().slice(0,25);
      if(!bg){unknown.push(label);continue}
      let fg=parse(s.color);let op=1;for(let el=e;el;el=el.parentElement)op*=parseFloat(getComputedStyle(el).opacity);if(op<0.2)continue;fg={...fg,a:fg.a*op};fg=over(fg,bg);
      const L1=lum(fg),L2=lum(bg),ratio=(Math.max(L1,L2)+0.05)/(Math.min(L1,L2)+0.05);
      const px=parseFloat(s.fontSize),large=px>=24||(px>=18.66&&parseInt(s.fontWeight)>=700);
      if(ratio<(large?3:4.5))bad.push(label+' '+ratio.toFixed(2)+':1')}
    return {bad:bad.slice(0,8),badCount:bad.length,unknown:unknown.length}})()`);
  check(vp.name, 'text contrast meets WCAG AA', contrast.badCount === 0,
    `${contrast.badCount ? contrast.bad.join(' | ') : 'all measured text passes'}${contrast.unknown ? `; ${contrast.unknown} over a picture or gradient, not measured` : ''}`);
  // 12. readable size: no visible text smaller than 12 px (chart labels included)
  const tiny = await ev(`[...document.querySelectorAll('body *')].filter(e=>e.getClientRects().length&&[...e.childNodes].some(n=>n.nodeType===3&&n.textContent.trim())&&!e.closest('[hidden],[aria-hidden="true"]')&&parseFloat(getComputedStyle(e).fontSize)*(e.closest('svg')?(e.closest('svg').getBoundingClientRect().width/(e.closest('svg').viewBox?.baseVal?.width||e.closest('svg').getBoundingClientRect().width)):1)<11.5)
    .map(e=>(e.closest('section[id]')?.id||'page')+':'+e.tagName+':'+e.textContent.trim().slice(0,20)).slice(0,8)`);
  check(vp.name, 'no text smaller than 12 px', tiny.length === 0, tiny.join(', '));
  // screenshot
  const shot = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true });
  await writeFile(join(OUT, `${vp.name}.png`), Buffer.from(shot.result.data, 'base64'));

  // 14. outcomes in words, never by colour alone: warm the nerve until it fails; the nerve result and
  // the map status must say so in words, and the map legend must name both outcomes.
  if (!(await ev("!!document.querySelector('#controls') && !!document.querySelector('.nv-outcome')"))) skip(vp.name, 'outcomes are given in words, not colour alone', 'controls or nerve not on the page');
  else {
    const words = () => ev(`[document.querySelector('.nv-outcome')?.textContent||'', document.querySelector('#map [role=status]')?.textContent||'']`);
    const FAILS = /fail|stop|block|does not|doesn't|no longer/i, ARRIVES = /arriv|gets through|reach/i;
    let before = await words();
    for (let i = 0; i < 20 && !ARRIVES.test(before[0]) && !FAILS.test(before[0]); i++) { await sleep(300); before = await words(); }
    let after = before;
    for (let i = 0; i < 12 && !FAILS.test(after[0]); i++) {
      const clicked = await ev(`(()=>{const b=[...document.querySelectorAll('#controls button')].find(b=>/warm/i.test(b.textContent)&&!b.disabled);if(b)b.click();return !!b})()`);
      if (!clicked) break;
      await sleep(700); after = await words();
    }
    const legend = await ev(`(document.querySelector('#map')?.textContent||'')`);
    const ok = ARRIVES.test(before[0]) && FAILS.test(after[0]) && (!after[1] || FAILS.test(after[1])) && ARRIVES.test(legend) && FAILS.test(legend);
    check(vp.name, 'outcomes are given in words, not colour alone', ok, `start: "${before[0].slice(0, 40)}"; after warming: "${after[0].slice(0, 40)}" / map: "${after[1].slice(0, 120)}"`);
  }

  // 6. reduced motion: no running transitions or animations longer than 0.01 s
  await load(vp, { reducedMotion: true });
  const moving = await ev(`[...document.querySelectorAll('*')].filter(e=>{const s=getComputedStyle(e);
    const t=Math.max(...s.transitionDuration.split(',').map(parseFloat)),a=Math.max(...s.animationDuration.split(',').map(parseFloat));
    return (t>0.01 && s.transitionProperty!=='none') || (a>0.01 && s.animationName!=='none')}).map(e=>(e.closest('section[id]')?.id||'page')+':'+(e.className?.baseVal??e.className))
    .concat(document.getAnimations().filter(an=>an.playState==='running'&&(an.effect?.getTiming().duration||0)>10).map(an=>'script animation:'+(an.effect?.target?.className?.baseVal??an.effect?.target?.className??'')))
    .slice(0,8)`);
  check(vp.name, 'reduced motion turns off transitions and animations', moving.length === 0, moving.join(', '));
  // ...and no scroll pinning or smooth scrolling: nothing tall stuck to the screen while the page scrolls.
  const pinned = await ev(`(async()=>{const out=new Set();const h=document.documentElement.scrollHeight;
    for(let y=0;y<=h;y+=innerHeight){scrollTo(0,y);await new Promise(r=>setTimeout(r,80));
      for(const e of document.querySelectorAll('body *')){const s=getComputedStyle(e);if((s.position==='fixed'||s.position==='sticky')&&e.getBoundingClientRect().height>innerHeight*0.4&&e.getBoundingClientRect().bottom>0&&e.getBoundingClientRect().top<innerHeight)out.add((e.closest('section[id]')?.id||'page')+':'+e.tagName+'.'+(e.className?.baseVal??e.className))}}
    scrollTo(0,0);if(getComputedStyle(document.documentElement).scrollBehavior==='smooth')out.add('html: scroll-behavior smooth');return [...out].slice(0,6)})()`);
  check(vp.name, 'reduced motion: no scroll pinning or smooth scrolling', pinned.length === 0, pinned.join(', '));


  // 13. reflow at 320 px (WCAG 1.4.10): the phone layout must still fit the narrowest common screen
  if (vp.mobile) {
    await load({ ...vp, width: 320 });
    const sw320 = await ev('document.documentElement.scrollWidth');
    check(vp.name, 'no horizontal overflow at 320 px', sw320 <= 320, `page is ${sw320}px wide`);
  }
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

cleanup();
const failed = results.filter(r => !r.pass);
for (const r of results) console.log(`${r.skipped ? 'SKIP' : r.pass ? 'PASS' : 'FAIL'}  [${r.viewport}] ${r.name}${r.detail ? ` — ${r.detail}` : ''}`);
const skipped = results.filter(r => r.skipped).length;
console.log(`\n${results.length - failed.length - skipped}/${results.length - skipped} passed${skipped ? `, ${skipped} skipped` : ''}. Screenshots: ${OUT}`);
await mkdir(OUT, { recursive: true });
await writeFile(join(OUT, 'results.json'), JSON.stringify(results, null, 1));
process.exit(failed.length ? 1 : 0);
