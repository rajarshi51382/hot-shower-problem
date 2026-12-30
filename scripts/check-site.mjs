// Check that a deployed copy of the site works: the page, every stylesheet, script,
// component and data file loads, and nothing uses a root path ("/js/...") that would
// break when the site is served from a subfolder such as /hot-shower-problem/.
//
//   node scripts/check-site.mjs https://<user>.github.io/hot-shower-problem/
//   node scripts/check-site.mjs --self-test     (serves web/ under /hot-shower-problem/ locally)
//   add --allow-missing while the site is unfinished: a component not written yet, or sample data,
//   is then a SKIP, not a failure. --allow-sample forgives sample data only.
//
// Without those flags it fails if any data file is made-up sample data (meta.fixture: true),
// so sample data cannot be published by accident.
//
// Uses only Node built-ins (Node 22 or newer, like the other checks). It never deploys or changes anything.

import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { resolve, sep, posix, extname } from 'node:path';
import { fileURLToPath } from 'node:url';

const args = process.argv.slice(2);
const ALLOW_MISSING = args.includes('--allow-missing');
const SELF_TEST = args.includes('--self-test');
const ALLOW_SAMPLE = args.includes('--allow-sample') || ALLOW_MISSING;
const SUBFOLDER = '/hot-shower-problem/';

let server = null;
let base = args.find(a => !a.startsWith('--'));
if (SELF_TEST) {
  const WEB = resolve(fileURLToPath(new URL('../web/', import.meta.url)));
  const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json' };
  server = createServer(async (req, res) => {
    let p;
    try { p = posix.normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname)); } catch { res.writeHead(400).end(); return; }
    if (!p.startsWith(SUBFOLDER)) { res.writeHead(404).end(); return; } // like Pages: nothing at the root
    p = p.slice(SUBFOLDER.length - 1);
    if (p.endsWith('/')) p += 'index.html';
    const file = resolve(WEB, ...p.split('/').filter(Boolean));
    if (!file.startsWith(WEB + sep)) { res.writeHead(403).end(); return; }
    let body;
    try { body = await readFile(file); } catch { res.writeHead(404).end(); return; }
    res.writeHead(200, { 'content-type': TYPES[extname(file)] || 'application/octet-stream' });
    res.end(req.method === 'HEAD' ? undefined : body);
  });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}${SUBFOLDER}`;
}
if (!base) {
  console.error('Usage: node scripts/check-site.mjs <site URL> | --self-test   [--allow-missing] [--allow-sample]');
  process.exit(2);
}
if (!base.endsWith('/')) base += '/';

const results = [];
const importsChecked = new Set(); // URLs whose imports were already followed
const pass = (name, detail = '') => results.push({ ok: true, name, detail });
const fail = (name, detail = '') => results.push({ ok: false, name, detail });
const note = (name, detail = '') => results.push({ ok: true, skipped: true, name, detail });

async function get(url, method = 'GET') {
  try {
    // A stalled host must not hang the check.
    const r = await fetch(url, { method, redirect: 'follow', signal: AbortSignal.timeout(15000) });
    return { status: r.status, type: r.headers.get('content-type') || '', text: method === 'GET' ? await r.text() : '' };
  } catch (err) {
    return { status: 0, type: '', text: '', error: err.message };
  }
}

// Root paths ignore the subfolder: "/js/main.js" points at <host>/js/main.js, not <host>/hot-shower-problem/js/main.js.
const ROOT_PATH = /(?:href|src)\s*=\s*["']\/(?!\/)|(?:fetch|import)\s*\(\s*[`'"]\/(?!\/)|from\s+["']\/(?!\/)|url\(\s*["']?\/(?!\/)|new URL\(\s*[`'"]\/(?!\/)|[`'"]\/(?:js|css|data)\//;
function checkRootPaths(label, text) {
  const lines = text.split('\n').map((l, i) => [i + 1, l]).filter(([, l]) => ROOT_PATH.test(l));
  if (lines.length) fail(`no root-relative paths in ${label}`, lines.slice(0, 3).map(([n, l]) => `line ${n}: ${l.trim().slice(0, 80)}`).join(' | '));
}

// 1. The page itself
const page = await get(base);
if (page.status !== 200 || !/Hot Shower Problem/.test(page.text)) {
  fail('home page loads', page.error || `HTTP ${page.status}${page.status === 200 ? ', but it is not our page' : ''}`);
  report();
}
pass('home page loads', base);
if (!/text\/html/.test(page.type)) fail('home page is served as HTML', page.type);
checkRootPaths('index.html', page.text);

// 2. Stylesheets and scripts named in the page, plus other local pages it links to
const refs = [...page.text.matchAll(/<(?:link|script|a)\b[^>]*?(?:href|src)\s*=\s*["']([^"'#]+)["']/g)].map(m => m[1])
  .filter(u => !/^(data:|mailto:|https?:)/.test(u));
const mainJs = new Set();
for (const ref of new Set(refs)) {
  const url = new URL(ref, base);
  const r = await get(url);
  if (r.status !== 200) {
    // a component's stylesheet may not exist yet, like its script
    if (ALLOW_MISSING && /^css\/[\w-]+\.css$/.test(ref) && r.status === 404) note(`loads ${ref}`, 'not deployed yet');
    else fail(`loads ${ref}`, `HTTP ${r.status}`);
    continue;
  }
  const expect = { '.css': /css/, '.js': /javascript|ecmascript/, '.html': /html/ }[extname(url.pathname)];
  if (expect && !expect.test(r.type)) fail(`${ref} has the right type`, r.type);
  else pass(`loads ${ref}`);
  if (/\.(js|css|html)$/.test(url.pathname)) checkRootPaths(ref, r.text);
  if (/\.js$/.test(url.pathname)) mainJs.add([url, r.text]);
}

// 3. Components and data that main.js loads at run time
for (const [url, text] of mainJs) {
  await checkImports(url, text); // main.js's own imports (store.js), and theirs
  const list = name => (text.match(new RegExp(`const ${name}\\s*=\\s*\\[([^\\]]*)\\]`)) || [, ''])[1].match(/['"][^'"]+['"]/g)?.map(s => s.slice(1, -1)) || [];
  for (const name of list('COMPONENTS')) {
    const u = new URL(`./${name}.js`, url);
    const r = await get(u);
    if (r.status === 200) { pass(`component ${name}.js loads`); checkRootPaths(`${name}.js`, r.text); await checkImports(u, r.text); }
    else if (ALLOW_MISSING) note(`component ${name}.js`, 'not deployed yet');
    else fail(`component ${name}.js loads`, `HTTP ${r.status}`);
  }
  for (const f of list('DATA')) {
    const u = new URL(`data/${f}`, base);
    const r = await get(u);
    let ok = r.status === 200;
    let json = null;
    if (ok) { try { json = JSON.parse(r.text); } catch { ok = false; } }
    if (ok) pass(`data/${f} loads and is valid JSON`); else fail(`data/${f} loads and is valid JSON`, `HTTP ${r.status}`);
    if (json?.meta?.fixture) {
      if (ALLOW_SAMPLE) note(`data/${f} is model output`, 'it is made-up sample data (allowed by flag)');
      else fail(`data/${f} is model output`, 'it is made-up sample data (meta.fixture is true); do not publish it');
    }
  }
}

// Static imports, followed through every file (main.js -> store.js, challenges.js -> map.js -> ...).
async function checkImports(fromUrl, text) {
  const specs = [...text.matchAll(/^\s*(?:import|export)\s[^'"]*?['"](\.{1,2}\/[^'"]+)['"]/gm)].map(m => m[1]);
  for (const spec of specs) {
    const u = new URL(spec, fromUrl);
    if (importsChecked.has(u.href)) continue;
    importsChecked.add(u.href);
    const r = await get(u);
    if (r.status !== 200) { fail(`import ${spec} from ${posix.basename(fromUrl.pathname)}`, `HTTP ${r.status}`); continue; }
    checkRootPaths(posix.basename(u.pathname), r.text);
    await checkImports(u, r.text);
  }
}

// 4. Every precomputed trace the sliders can reach
const idx = await get(new URL('data/traces/index.json', base));
if (idx.status === 200) {
  let parsed = {};
  try { parsed = JSON.parse(idx.text); } catch { /* reported below as no trace names */ }
  const { mechanisms = [], k_block_pct: ks = [], loss_pct: ls = [] } = parsed;
  const names = mechanisms.flatMap(m => ks.flatMap(k => ls.map(l => `${m}_k${k}_l${l}.json`)));
  if (!names.length) fail('traces/index.json lists the slider values', 'no mechanisms, potassium blocks or losses: no traces to check');
  const missing = [];
  for (let i = 0; i < names.length; i += 16) {
    const batch = await Promise.all(names.slice(i, i + 16).map(async n => [n, (await get(new URL(`data/traces/${n}`, base), 'HEAD')).status]));
    for (const [n, s] of batch) if (s !== 200) missing.push(n);
  }
  if (!names.length) { /* already failed above */ } else if (missing.length) fail(`all ${names.length} trace files load`, `${missing.length} missing, e.g. ${missing.slice(0, 3).join(', ')}`);
  else pass(`all ${names.length} trace files load`);
}

report();

function report() {
  server?.close();
  for (const r of results) console.log(`${r.skipped ? 'SKIP' : r.ok ? 'PASS' : 'FAIL'}  ${r.name}${r.detail ? ` — ${r.detail}` : ''}`);
  const failed = results.filter(r => !r.ok).length, skipped = results.filter(r => r.skipped).length;
  console.log(`\n${results.length - failed - skipped}/${results.length - skipped} passed${skipped ? `, ${skipped} skipped` : ''} for ${base}`);
  process.exit(failed ? 1 : 0);
}
