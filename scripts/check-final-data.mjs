// Check the site the moment the final data (T6) lands in web/data/.
//
//   node scripts/check-final-data.mjs                  compare against origin/main's data
//   node scripts/check-final-data.mjs --base <ref>     compare against another git ref
//   node scripts/check-final-data.mjs --base-dir <dir> compare against a folder laid out like web/data/
//   node scripts/check-final-data.mjs --allow-sample   don't fail on sample (fixture) data, for a dry run
//
// 1. Data: no sample files left (the four top-level files and every trace), one model version, the
//    lists agree, every trace file is present and no other file sits in traces/. Data still marked
//    provisional is printed as TODO.
// 2. Every check: web tests (including the agreement test over every trace), the contract tests if
//    pytest is available, the browser check (tests/e2e/run.mjs) and check-site, none of them with
//    --allow-missing.
// 3. Headline results the page copy depends on (story nerve, one-degree losses, sensitivity summary).
// 4. Every outcome (heat effect x potassium block x loss x temperature) that changed since the base.
// Exits 1 if anything fails. TODO and SKIP lines do not change the exit code, but the last line
// names them and then does not say "All checks passed". Writes nothing.
// Needs Node 22 or newer, and Chrome or Edge for the browser check.

import { readFile, readdir } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { execFileSync, spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const DATA = join(ROOT, 'web', 'data');
const args = process.argv.slice(2);
const opt = (name) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : undefined; };
const ALLOW_SAMPLE = args.includes('--allow-sample');
const BASE_DIR = opt('--base-dir');
const BASE_REF = BASE_DIR ? null : (opt('--base') ?? 'origin/main');
const FILES = ['traces/index.json', 'failure_map.json', 'sensitivity.json', 'checks.json'];

const { findCurve, outcome } = await import(pathToFileURL(join(ROOT, 'web/js/map.js')).href);
const optional = async (file) => { try { return await import(pathToFileURL(join(ROOT, file)).href); } catch { return null; } };
const challenges = await optional('web/js/challenges.js');
const story = await optional('web/js/story.js');
const sensitivity = await optional('web/js/sensitivity.js');

const results = [];
const report = (status, name, detail = '') => {
  results.push({ status, name, detail });
  console.log(`${status.padEnd(4)}  ${name}${detail ? ` — ${detail}` : ''}`);
};
const check = (ok, name, detail) => report(ok ? 'PASS' : 'FAIL', name, detail);

async function loadCurrent() {
  const out = {};
  for (const f of FILES) out[f] = JSON.parse(await readFile(join(DATA, f), 'utf8'));
  return out;
}
async function loadBase() {
  const out = {};
  for (const f of FILES) {
    try {
      out[f] = JSON.parse(BASE_DIR ? await readFile(join(BASE_DIR, f), 'utf8')
        : execFileSync('git', ['show', `${BASE_REF}:web/data/${f}`], { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }));
    } catch { return null; }
  }
  return out;
}

// ---------- 1. data ----------
console.log('\n1. Data files');
const now = await loadCurrent();
const index = now['traces/index.json'];
const map = now['failure_map.json'];
const fixtures = FILES.filter((f) => now[f].meta?.fixture);
if (fixtures.length && ALLOW_SAMPLE) report('SKIP', 'no sample data left', `still sample: ${fixtures.join(', ')} (--allow-sample)`);
else check(!fixtures.length, 'no sample data left', fixtures.length ? `still sample: ${fixtures.join(', ')}` : '');
const versions = [...new Set(FILES.map((f) => now[f].meta?.model_version))];
check(versions.length === 1 && versions[0] !== undefined, 'one model version across the four files', versions.join(', '));
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
for (const key of ['loss_pct', 'k_block_pct', 'mechanisms', 'temps_c']) {
  if (map[key] === undefined && key === 'temps_c') { report('SKIP', 'temps_c agrees', 'failure_map.json has no temps_c (no arrives grid)'); continue; }
  check(same(index[key], map[key]), `${key} agrees between traces/index.json and failure_map.json`);
}
const curvesMissing = index.mechanisms.flatMap((m) => index.k_block_pct.filter((k) => !findCurve(map, m, k)).map((k) => `${m} k${k}`));
check(!curvesMissing.length, 'a failure-map curve for every heat effect and potassium block', curvesMissing.slice(0, 5).join(', '));
const traceNames = index.mechanisms.flatMap((m) => index.k_block_pct.flatMap((k) => index.loss_pct.map((l) => `${m}_k${k}_l${l}.json`)));
const few = (list) => `${list.length}: ${list.slice(0, 3).join(', ')}${list.length > 3 ? ', …' : ''}`;
const absent = [], unreadable = [], sampleTraces = [], otherVersion = [], provisionalTraces = [];
for (const n of traceNames) {
  let text;
  try { text = await readFile(join(DATA, 'traces', n), 'utf8'); } catch { absent.push(n); continue; }
  let meta;
  try { meta = JSON.parse(text).meta ?? {}; } catch { unreadable.push(n); continue; }
  if (meta.fixture) sampleTraces.push(n);
  if (meta.model_version !== index.meta?.model_version) otherVersion.push(`${n} (${meta.model_version})`);
  if (meta.provisional) provisionalTraces.push(n);
}
check(!absent.length, `all ${traceNames.length} trace files present`, absent.length ? `${absent.length} missing, e.g. ${absent.slice(0, 3).join(', ')}` : '');
check(!unreadable.length, 'every trace file is valid JSON', unreadable.length ? few(unreadable) : '');
if (sampleTraces.length && ALLOW_SAMPLE) report('SKIP', 'no sample data left in the trace files', `still sample, ${few(sampleTraces)} (--allow-sample)`);
else check(!sampleTraces.length, 'no sample data left in the trace files', sampleTraces.length ? `still sample, ${few(sampleTraces)}` : '');
check(!otherVersion.length, `every trace file has the model version of traces/index.json (${index.meta?.model_version})`, otherVersion.length ? few(otherVersion) : '');
const listed = new Set([...traceNames, 'index.json']);
const stray = (await readdir(join(DATA, 'traces'))).filter((n) => !listed.has(n));
check(!stray.length, 'no file in traces/ that traces/index.json does not list', stray.length ? few(stray) : '');
const provisional = FILES.filter((f) => now[f].meta?.provisional);
if (provisional.length || provisionalTraces.length) {
  report('TODO', 'data is still marked provisional', [...provisional, ...(provisionalTraces.length ? [`${provisionalTraces.length} trace files`] : [])].join(', ')
    + (index.meta?.provisional_reason ? `. Reason given: ${index.meta.provisional_reason}` : ''));
}

// ---------- 2. every check ----------
console.log('\n2. Tests and checks (none with --allow-missing)');
function run(name, cmd, cmdArgs, { optionalFile } = {}) {
  if (optionalFile && !existsSync(join(ROOT, optionalFile))) { report('SKIP', name, `${optionalFile} not on this branch`); return; }
  const r = spawnSync(cmd, cmdArgs, { cwd: ROOT, encoding: 'utf8', timeout: 10 * 60 * 1000 });
  const tail = `${r.stdout || ''}${r.stderr || ''}`.trim().split('\n').filter((l) => /^((ℹ|#) (pass|fail)|FAIL|\d+\/\d+ passed|=+.*(passed|failed)|\d+ (passed|failed))/.test(l.trim())).join('; ');
  check(r.status === 0, name, tail || (r.error ? r.error.message : `exit ${r.status}`));
}
run('web tests, including agreement with every trace', process.execPath, ['--test', 'tests/web/*.test.mjs']);
const hasCmd = (c, a) => spawnSync(c, a, { encoding: 'utf8' }).status === 0;
// pytest is in the "dev" extra, which a plain "uv run" does not install. Use the project's own
// .venv when it already has pytest; otherwise let uv add the extra; otherwise any Python with pytest.
// ("python3" on Windows is usually the Store stub, so "python" is tried as well.)
const venvPython = [join(ROOT, '.venv', 'Scripts', 'python.exe'), join(ROOT, '.venv', 'bin', 'python')].find((p) => existsSync(p));
const python = [venvPython, 'python', 'python3'].filter(Boolean).find((p) => hasCmd(p, ['-c', 'import pytest']));
if (venvPython && python === venvPython) run('contract tests', venvPython, ['-m', 'pytest', '-q', 'tests/contracts']);
else if (hasCmd('uv', ['--version'])) run('contract tests', 'uv', ['run', '--extra', 'dev', 'pytest', '-q', 'tests/contracts']);
else if (python) run('contract tests', python, ['-m', 'pytest', '-q', 'tests/contracts']);
else report('SKIP', 'contract tests', 'neither uv nor a Python with pytest is installed here');
run('browser check at 360 px and 1280 px', process.execPath, ['tests/e2e/run.mjs'], { optionalFile: 'tests/e2e/run.mjs' });
run('check-site (files, imports, every trace URL)', process.execPath, ['scripts/check-site.mjs', '--self-test'], { optionalFile: 'scripts/check-site.mjs' });

// ---------- 3. headline results ----------
function headlines(d) {
  const idx = d['traces/index.json'];
  const m = d['failure_map.json'];
  const h = {};
  if (story) {
    const loss = story.pickLoss(m);
    h['story nerve (arrives 37 °C, fails 38 °C)'] = loss === null ? 'none qualifies' : `${loss}% stripped`;
    if (loss !== null && challenges) {
      const f = challenges.effectiveFailure(m, 'all', 0, loss);
      h['story nerve fails at'] = f == null ? 'n/a' : `${f.bound === 'above' ? 'above ' : f.bound === 'below' ? 'below ' : ''}${f.tempC} °C`;
    }
  }
  if (challenges) h['one-degree losses (all, no block)'] = JSON.stringify(challenges.oneDegreeLosses(m, idx, 'all', 0));
  if (sensitivity) h['sensitivity summary'] = sensitivity.summary(d['sensitivity.json'].cases);
  return h;
}
console.log('\n3. Headline results (check the page copy still fits these)');
const base = await loadBase();
const hNow = headlines(now);
const hBase = base ? headlines(base) : {};
for (const [k, v] of Object.entries(hNow)) {
  const was = hBase[k];
  console.log(`      ${k}: ${v}${base && was !== v ? `   (was: ${was})` : ''}`);
}
const aboutHtml = await readFile(join(ROOT, 'web/about.html'), 'utf8').catch(() => '');
const gaps = [...aboutHtml.matchAll(/class="placeholder"[^>]*>([^<]*)|\{[a-z_]+\}/g)].map((x) => x[1] ?? x[0]);
if (gaps.length) report('TODO', 'gaps left in about.html', gaps.join(', '));

// ---------- 4. outcome changes ----------
console.log(`\n4. Outcomes changed since ${BASE_DIR ?? BASE_REF}`);
if (!base) report('SKIP', 'outcome comparison', `could not read the base data from ${BASE_DIR ?? BASE_REF}`);
else {
  const bMap = base['failure_map.json'];
  const bIdx = base['traces/index.json'];
  const common = (key) => index[key].filter((v) => bIdx[key].some((w) => Math.abs(w - v) < 1e-9 || w === v));
  const temps = common('temps_c');
  const changed = [];
  let compared = 0;
  for (const mech of common('mechanisms')) for (const k of common('k_block_pct')) {
    const c = findCurve(map, mech, k);
    const bc = findCurve(bMap, mech, k);
    if (!c || !bc) continue;
    for (const loss of common('loss_pct')) for (const t of temps) {
      const a = outcome(map, c, loss, t)?.arrives;
      const b = outcome(bMap, bc, loss, t)?.arrives;
      compared++;
      if (a !== b) changed.push(`${mech}, ${k}% block, ${loss}% stripped, ${t} °C: ${b ? 'arrived' : 'failed'} → ${a ? 'arrives' : 'fails'}`);
    }
  }
  const onlyNow = ['loss_pct', 'k_block_pct', 'mechanisms', 'temps_c'].filter((key) => !same(index[key], bIdx[key]));
  if (onlyNow.length) console.log(`      grid changed (${onlyNow.join(', ')}); comparing only the settings in both`);
  console.log(`      ${changed.length} of ${compared} outcomes changed`);
  for (const line of changed.slice(0, 25)) console.log(`        ${line}`);
  if (changed.length > 25) console.log(`        … and ${changed.length - 25} more`);
}

const failed = results.filter((r) => r.status === 'FAIL');
const todo = results.filter((r) => r.status === 'TODO');
const skippedChecks = results.filter((r) => r.status === 'SKIP');
const open = [
  ...(todo.length ? [`${todo.length} TODO: ${todo.map((r) => r.name).join('; ')}`] : []),
  ...(skippedChecks.length ? [`${skippedChecks.length} SKIPPED: ${skippedChecks.map((r) => r.name).join('; ')}`] : []),
];
const verdict = failed.length ? `${failed.length} FAILED: ${failed.map((r) => r.name).join('; ')}`
  : open.length ? 'No check failed, but this is NOT a complete pass.' : 'All checks passed.';
console.log(`\n${[verdict, ...open].join('\n')}\n(${results.filter((r) => r.status === 'PASS').length} passed, ${failed.length} failed, ${todo.length} to do, ${skippedChecks.length} skipped)`);
process.exit(failed.length ? 1 : 0);
