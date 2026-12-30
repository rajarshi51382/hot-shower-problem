// Print every headline number from web/data as Markdown, so copy is never typed by hand.
//   node scripts/facts.mjs [--web <folder>]
import { readFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
const i = process.argv.indexOf('--web');
const WEB = i > 0 ? resolve(process.argv[i + 1]) : fileURLToPath(new URL('../web/', import.meta.url));
const rj = async (f) => JSON.parse(await readFile(join(WEB, 'data', f), 'utf8'));
const [map, index, sens, checks] = await Promise.all(['failure_map.json', 'traces/index.json', 'sensitivity.json', 'checks.json'].map(rj));
const { findCurve } = await import(pathToFileURL(join(WEB, 'js/map.js')).href);
const ch = await import(pathToFileURL(join(WEB, 'js/challenges.js')).href).catch(() => null);
const st = await import(pathToFileURL(join(WEB, 'js/story.js')).href).catch(() => null);
const f2 = (x) => (x == null ? '—' : (Math.round(x * 100) / 100).toFixed(2));
const NAME = { all: 'everything', na_inactivation: 'sodium closing only', k_channels: 'potassium channels only' };
const cell = (c, j) => c.status[j] === 'ok' ? f2(c.failure_temp_c[j]) : c.status[j] === 'conducts_to_max' ? `> ${map.meta.t_max_c}` : `≤ ${map.meta.t_min_c}`;
const out = [];
const p = (s = '') => out.push(s);
p(`# Numbers from the data (${map.meta.model_version}${map.meta.fixture ? ', SAMPLE DATA' : ''})`);
p(`Generated from web/data by scripts/facts.mjs. Temperatures are of the nerve, in °C; loss is % of myelin stripped from each of three damaged segments. Tested range ${map.meta.t_min_c}–${map.meta.t_max_c} °C.`);
p('\n## Failure temperature (lowest temperature at which the signal fails)\n');
const losses = map.loss_pct.filter((l) => l % 2 === 0 && l >= 6);
for (const m of map.mechanisms) {
  p(`**Heat on ${NAME[m] || m}**\n`);
  p(`| Block | ${losses.map((l) => l + '%').join(' | ')} |`); p(`|---|${losses.map(() => '---').join('|')}|`);
  for (const k of map.k_block_pct) { const c = findCurve(map, m, k); if (c) p(`| ${k}% | ${losses.map((l) => cell(c, map.loss_pct.indexOf(l))).join(' | ')} |`); }
  p();
}
const base = findCurve(map, 'all', Math.min(...map.k_block_pct));
if (ch) {
  const one = ch.oneDegreeLosses(map, index, 'all', Math.min(...map.k_block_pct));
  p(`## Headline\n\n- Arrives at 37 °C but fails at 38 °C (everything, no block): **${one.join('%, ')}%** loss.`);
}
if (st?.pickLoss) { try { const s = st.pickLoss(map, index); p(`- Story nerve: ${JSON.stringify(s)}`); } catch {} }
if (base) {
  const j = map.loss_pct.indexOf(12);
  if (j >= 0) p(`- 12% loss fails at **${f2(base.failure_temp_c[j])} °C** (so 12% still conducts at 38 °C: ${base.failure_temp_c[j] > 38 ? 'yes' : 'no'}).`);
  const at = (k, l) => { const c = findCurve(map, 'all', k); const jj = map.loss_pct.indexOf(l); return c && c.status[jj] === 'ok' ? c.failure_temp_c[jj] : null; };
  for (const k of map.k_block_pct.filter((k) => k > 0)) {
    const g = losses.filter((l) => l >= 8 && l <= 20).map((l) => (at(k, l) != null && at(0, l) != null ? at(k, l) - at(0, l) : null)).filter((x) => x != null);
    if (g.length) p(`- ${k}% potassium block raises the failure temperature by ${f2(Math.min(...g))} to ${f2(Math.max(...g))} °C (8–20% loss, even losses, everything).`);
  }
}
const bands = [];
for (const c of map.curves) if (c.arrives) c.arrives.forEach((row, li) => { const ft = c.failure_temp_c[li]; if (ft == null && c.status[li] !== 'fails_at_min') return; row.forEach((a, ti) => { const t = map.temps_c[ti]; if (a && (ft == null || t >= ft)) bands.push(`${NAME[c.mechanism] || c.mechanism}, ${c.k_block_pct}% block, ${map.loss_pct[li]}% loss, ${t} °C`); }); });
p(`- Grid cells where the signal gets through again above its failure temperature: **${bands.length}**${bands.length ? ` (e.g. ${bands.slice(0, 4).join('; ')})` : ''}.`);
p('\n## Release checks\n');
p('| Check | Status | Result |'); p('|---|---|---|');
for (const c of checks.checks) p(`| ${c.title} (\`${c.id}\`) | **${c.status}** | ${String(c.result).replace(/\|/g, '/')} |`);
const thin = checks.checks.find((c) => c.id === 'thin');
if (thin?.fibers) {
  p('\n## Thinner fibers (check `thin`; whole fiber scaled; everything, no block)\n');
  p(`| Fiber | Healthy speed at 37 °C | ${thin.losses_pct.map((l) => l + '%').join(' | ')} |`); p(`|---|---|${thin.losses_pct.map(() => '---').join('|')}|`);
  for (const f of thin.fibers) p(`| ${f.fiber_diameter_um} µm | ${f.healthy_velocity_m_s_at_37c?.toFixed(1)} m/s | ${f.failure_c.map((x, j) => (f.failure_status[j] === 'ok' ? f2(x) : f.failure_status[j])).join(' | ')} |`);
  const below42 = thin.fibers.filter((f) => f.failure_c.some((x, j) => f.failure_status[j] === 'ok' && x <= 42)).map((f) => f.fiber_diameter_um + ' µm');
  p(`\nFibers with any loss up to ${Math.max(...thin.losses_pct)}% failing at or below 42 °C: ${below42.join(', ') || 'none'}. Use a size from the others for "much thinner".`);
}
const even = checks.checks.find((c) => c.id === 'even');
if (even?.blocking_loss_pct) {
  p('\n## Evenly spread damage (check `even`, status reported)\n');
  p('Loss (%) that first blocks the signal, by temperature (lower = easier to block):\n');
  p(`| Damage | ${even.temps_c.map((t) => t + ' °C').join(' | ')} |`); p(`|---|${even.temps_c.map(() => '---').join('|')}|`);
  const NM = { paranodal: 'Local (3 segments, the main model)', even_three: 'Even, same 3 segments', even_all: 'Even, all 14 segments' };
  for (const [k, v] of Object.entries(even.blocking_loss_pct)) p(`| ${NM[k] || k} | ${v.map((x) => (x == null ? '> 99' : x.toFixed(1))).join(' | ')} |`);
  if (even.failure_c) p(`\nWith the same 8/12/16/20% loss spread evenly over the same three segments: ${Object.entries(even.failure_c.even_three || {}).map(([l, [t, st]]) => `${l}% ${st === 'ok' ? f2(t) + ' °C' : st.replace(/_/g, ' ')}`).join(', ') || 'see result text'}.`);
}
p('\n## Sensitivity (no drug; loss at which the nerve fails at 37.5 °C)\n');
const sm = sens.meta.summary || {};
const b = sens.cases.find((c) => c.id === 'baseline') || sens.cases[0];
p(`- Main settings: **${b.loss_at_37_5c}%**. Range across ${sm.cases_with_loss_at_37_5c ?? '?'} cases with a value: ${sm.loss_at_37_5c_min?.value}% (\`${sm.loss_at_37_5c_min?.id}\`) to ${sm.loss_at_37_5c_max?.value}% (\`${sm.loss_at_37_5c_max?.id}\`).`);
p(`- More damage always lowers the failure temperature on the grid: ${sm.more_damage_always_lowers_failure_temp_on_grid}.`);
const g2 = sens.cases.find((c) => c.id === 'k_gate_power_2');
if (g2) { const j = g2.loss_pct.indexOf(12), jb = b.loss_pct.indexOf(12); if (j >= 0 && jb >= 0) p(`- Potassium gate n² instead of n⁴: 12% loss fails at **${f2(g2.failure_temp_c[j])} °C** instead of ${f2(b.failure_temp_c[jb])} °C; loss at 37.5 °C ${g2.loss_at_37_5c}%. Failure temperatures at ${g2.loss_pct.join('/')}%: ${g2.failure_temp_c.map(f2).join(' / ')}.`); }
const nulls = sm.loss_at_37_5c_null || {};
if (Object.keys(nulls).length) p(`- No crossing of 37.5 °C within 8–20%: ${Object.entries(nulls).map(([k, v]) => `\`${k}\` (${v === 'never_falls_to_37_5c' ? 'more than 20%' : 'less than 8%'})`).join(', ')}.`);
p('\n| Case | Change | Loss at 37.5 °C | Fails at 12% |'); p('|---|---|---|---|');
for (const c of sens.cases) { const j = c.loss_pct.indexOf(12); p(`| ${c.label} | ${c.change} | ${c.loss_at_37_5c ?? (nulls[c.id] === 'never_falls_to_37_5c' ? '> 20' : nulls[c.id] ? '< 8' : '—')} | ${j >= 0 ? ((c.status?.[j] ?? (c.failure_temp_c[j] != null ? 'ok' : '—')) === 'ok' ? f2(c.failure_temp_c[j]) : c.status?.[j] ?? '—') : '—'} |`); }
console.log(out.join('\n'));
