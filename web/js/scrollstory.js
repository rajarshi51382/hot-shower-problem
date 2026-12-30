// The opening scroll story: scrolling is the playhead. One dark stage stays on screen while the page scrolls;
// a canvas shows the story's model nerve from the stored traces, and the words of each scene rise and leave.
// The timeline is data (js/story-timeline.js); this file reads the scroll position, eases it and draws.
// It holds no result of its own: every temperature, percentage, node number and outcome is read from the data
// files, and the scenes that state a model result stay hidden unless those files support them.
// Reduced motion, no data or a skipped story leave plain sections (see css/scrollstory.css).
import { pickLoss, COOL_C, WARM_C, resultAt } from './story.js';
import { getJSON } from './data.js';
import { pickRuns } from './plate-draw.js';
import { SCENES, STORY_SCREENS, RESTS, presence, sceneAt, restFrom, shotAt, tempAt, signalAt, pictureAt, fiberAt } from './story-timeline.js';

const EASE_MS = 120;          // the picture follows the scroll with this time constant
const SETTLED = 0.0004;
const RISE_PX = 44;           // how far a scene's words travel while they arrive or leave
const TAIL_MS = 0.35;         // model time shown after the last node's peak
const SPEAK_MS = 450;
const NB = '\u00a0';
const COUNT_WORDS = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine'];
const INK = '#0A151C', LINE = '#EEF2F1', SOFT = '#C3D0D3', GHOST = '#8FA3AB', RED = '#E8604A', RED_TEXT = '#FFB4A6';
const CHART_ROWS = ['E', 'F P', 'T O Z', 'L P E D', 'P E C F D'];
const CHART_SIZES = [0.25, 0.165, 0.118, 0.086, 0.064];

const root = document.documentElement;
const reduce = window.matchMedia('(prefers-reduced-motion: reduce)');
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const degrees = (t) => `${t}${NB}°C`;

/** The story's nerve, its runs and everything the drawing needs, or null when the files do not support the claim. */
async function loadModel() {
  const map = await getJSON('data/failure_map.json');
  const loss = pickLoss(map);
  if (loss === null || loss === undefined) return null;
  const trace = await getJSON(`data/traces/all_k0_l${loss}.json`);
  const pair = pickRuns(trace, COOL_C, WARM_C);
  if (!pair) return null;
  if (pair.cool.arrives !== resultAt(map, loss, COOL_C) || pair.warm.arrives !== resultAt(map, loss, WARM_C)) return null;
  if (!pair.cool.arrives || pair.warm.arrives) return null;
  const T = trace.time_ms, nodes = trace.nodes, n = nodes.length;
  const dmg = new Set(trace.damaged_nodes || []);
  const hurt = nodes.map((node, i) => (dmg.has(node) ? i : -1)).filter((i) => i >= 0);
  if (!hurt.length) return null;
  let segments = 0;
  for (let i = 0; i + 1 < n; i++) if (dmg.has(nodes[i]) && dmg.has(nodes[i + 1])) segments += 1;
  const rest = pair.cool.v_mv[0][0];
  const prepare = (run) => {
    const peakAt = [], peak = [], most = [];
    for (const row of run.v_mv) {
      let at = 0;
      const upTo = new Float32Array(row.length);
      for (let k = 0; k < row.length; k++) { if (row[k] > row[at]) at = k; upTo[k] = row[at]; }
      peakAt.push(T[at]); peak.push(row[at]); most.push(upTo);
    }
    const last = run.arrives ? n - 1 : nodes.indexOf(run.last_node);
    return { run, temp: run.temp_c, arrives: run.arrives, peakAt, peak, most, last };
  };
  const cool = prepare(pair.cool), warm = prepare(pair.warm);
  if (warm.last < 0) return null;
  // Stored temperatures strictly between the two, coolest first.
  const steps = (trace.temps_c || trace.runs.map((r) => r.temp_c))
    .filter((t) => t > COOL_C && t < WARM_C).sort((a, b) => a - b)
    .map((t) => pickRuns(trace, COOL_C, t)).filter(Boolean).map((p) => prepare(p.warm)).filter((s) => s.last >= 0);
  const span = Math.max(...cool.peak) - rest;
  if (!(span > 0)) return null;
  const arriving = [cool, ...steps.filter((s) => s.arrives)];
  const tEnd = Math.min(T[T.length - 1], Math.max(...arriving.map((r) => r.peakAt[n - 1])) + TAIL_MS);
  return { loss, T, nodes, n, hurt, segments, rest, span, cool, warm, steps, tEnd };
}

/** Voltage of one node at model time t: a straight line between the two stored samples around t. */
function voltage(model, row, t) {
  const T = model.T;
  let hi = T.length - 1;
  if (t <= T[0]) return row[0];
  if (t >= T[hi]) return row[hi];
  let lo = 0;
  while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (T[mid] <= t) lo = mid; else hi = mid; }
  return row[lo] + (row[hi] - row[lo]) * (t - T[lo]) / (T[hi] - T[lo]);
}
function sampleBefore(T, t) {
  let lo = 0, hi = T.length - 1;
  if (t >= T[hi]) return hi;
  while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (T[mid] <= t) lo = mid; else hi = mid; }
  return lo;
}
/** How far along the fiber the signal has come at model time t, as a node index with a fraction. */
function front(r, t) {
  const p = r.peakAt;
  if (r.last <= 0 || t <= p[0]) return 0;
  for (let i = 0; i < r.last; i++) {
    if (t < p[i + 1]) return p[i + 1] > p[i] ? i + (t - p[i]) / (p[i + 1] - p[i]) : i + 1;
  }
  return r.last;
}

function fillSlots(film, model, checks) {
  const set = (name, text) => { for (const node of film.querySelectorAll(`[data-slot="${name}"]`)) node.textContent = text; };
  if (model) {
    const { nodes, hurt, loss, segments, cool, warm } = model;
    set('cool', degrees(cool.temp));
    set('warm', degrees(warm.temp));
    set('loss', `${loss}%`);
    const count = COUNT_WORDS[segments] || String(segments);
    set('where', segments === 1 ? 'one segment' : `each of ${count} neighboring segments`);
    set('first', String(nodes[hurt[0]]));
    set('last', String(nodes[hurt[hurt.length - 1]]));
    set('stop', `It stops after node ${nodes[warm.last]}.`);
    for (const scene of film.querySelectorAll('.film-scene[hidden]')) scene.hidden = false;
  }
  const box = film.querySelector('[data-slot="checks"]');
  let counts = checks && checks.meta && checks.meta.counts;
  if (!counts && checks && Array.isArray(checks.checks)) {
    counts = { pass: 0, fail: 0, reported: 0 };
    for (const c of checks.checks) if (c && c.status in counts) counts[c.status] += 1;
  }
  if (box && counts) {
    const cell = (key, word) => {
      const span = document.createElement('span'), num = document.createElement('b');
      num.textContent = String(Number.isFinite(Number(counts[key])) ? Number(counts[key]) : 0);
      span.append(num, ` ${word}`);
      return span;
    };
    const label = document.createElement('span');
    label.className = 'film-checks-label';
    label.textContent = 'Release checks:';
    box.replaceChildren(label, cell('pass', 'Pass'), cell('fail', 'Fail'), cell('reported', 'Reported'));
    box.hidden = false;
  }
}

function mount() {
  const film = document.getElementById('film');
  if (!film) return;
  const stage = film.querySelector('.film-stage'), canvas = film.querySelector('.film-canvas');
  const el = {
    skip: film.querySelector('.film-skip'), brand: film.querySelector('.film-brand'), cue: film.querySelector('.film-cue'),
    gauge: film.querySelector('.film-gauge'), fill: film.querySelector('.film-gauge-fill'), track: film.querySelector('.film-gauge-track'),
    temp: document.getElementById('film-temp'), count: document.getElementById('film-count'), strip: film.querySelector('.film-strip'),
    time: document.getElementById('film-time'), live: document.getElementById('film-live'), play: film.querySelector('.film-play'),
    again: film.querySelector('.film-again'),
  };
  if (!stage || !canvas || Object.values(el).some((node) => !node)) return;
  root.setAttribute('data-film', 'up');   // tells the inline script in index.html that the story has a driver
  const ctx = canvas.getContext('2d');
  const scenes = new Map([...film.querySelectorAll('.film-scene')].map((node) => [node.dataset.scene, node]));
  const header = document.querySelector('header.hero');
  const din = getComputedStyle(root).getPropertyValue('--din').trim() || 'sans-serif';

  let model = null;
  let playing = false, raf = 0, shown = 0, lastAt = 0, keyGoal = null, speakTimer = 0, spoken = '';
  let W = 0, H = 0, top = 0, dpr = 1, portrait = false, box = { x: 0, y: 0, w: 1, h: 1 };
  const put = new Map();   // last style written per node, so a still frame writes nothing

  const write = (node, key, value) => {
    const id = node.__film || (node.__film = `${put.size}:${Math.random()}`);
    const k = `${id}|${key}`;
    if (put.get(k) === value) return;
    put.set(k, value);
    if (key === 'text') node.textContent = value;
    else if (key.startsWith('class:')) node.classList.toggle(key.slice(6), value);
    else node.style[key] = value;
  };

  function measure() {
    W = stage.clientWidth; H = stage.clientHeight; top = film.offsetTop;
    if (!W || !H) return;
    portrait = W <= H;
    dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = Math.round(W * dpr), h = Math.round(H * dpr);
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
    const edge = clamp(W * 0.044, 20, 72);
    // Where the picture sits: beside the words on a wide screen, above them on a tall one.
    // "from"/"to" are the picture's left and right limits: it fades out before the words and before the thermometer.
    box = portrait
      ? { x: edge, y: 116, w: W - 2 * edge - 84, h: Math.max(150, H * 0.47 - 116), from: -1, to: W - edge - 78 }
      : { x: W * 0.5, y: H * 0.2, w: W * 0.5 - edge - 86, h: H * 0.68, from: W * 0.435, to: W - edge - 78 };
  }

  const goal = () => clamp((window.scrollY - top) / (H || 1), 0, STORY_SCREENS);
  const inTrack = () => window.scrollY < top + (STORY_SCREENS + 0.5) * H;

  // ---------- drawing ----------
  function drawChart(pic) {
    const h = portrait ? Math.min(box.h, box.w * 0.9) : Math.min(H * 0.74, box.w * 1.15);
    const cx = box.x + box.w / 2, y0 = box.y + box.h / 2 - h * 0.5;
    ctx.save();
    ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic';
    if (pic.water > 0.01) {
      ctx.strokeStyle = LINE; ctx.lineWidth = 1.25;
      const reach = box.h + 160;
      for (let i = 0; i < 46; i++) {
        const seed = Math.sin(i * 12.9898) * 43758.5453, r = seed - Math.floor(seed);
        const x = box.x - 30 + (box.w + 60) * ((i + r * 0.8) / 46), len = 26 + r * 46;
        const y = box.y - 80 + ((r * reach + shown * H * (0.9 + r * 0.9)) % reach);
        ctx.globalAlpha = pic.chart * pic.water * (0.1 + r * 0.22);
        ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x, y + len); ctx.stroke();
      }
    }
    let y = y0;
    CHART_ROWS.forEach((row, i) => {
      const size = Math.max(13, h * CHART_SIZES[i]);
      y += size * 1.12;
      ctx.font = `700 ${size}px ${din}`;
      ctx.fillStyle = LINE;
      const letters = row.split(' '), gap = size * (1.05 + i * 0.05);
      letters.forEach((ch, j) => {
        const x = cx + (j - (letters.length - 1) / 2) * gap;
        const spread = pic.blur * Math.max(3.2, size * 0.2);
        if (spread < 0.3) { ctx.globalAlpha = pic.chart; ctx.fillText(ch, x, y); return; }
        // Blurred sight: the letter is drawn many times around its place. No filter, so every browser shows the same.
        ctx.globalAlpha = pic.chart * (1 - pic.blur * 0.82);
        ctx.fillText(ch, x, y);
        ctx.globalAlpha = pic.chart * pic.blur * 0.085;
        for (let ring = 1; ring <= 2; ring++) {
          for (let a = 0; a < 10; a++) {
            const ang = a / 10 * Math.PI * 2 + ring;
            ctx.fillText(ch, x + Math.cos(ang) * spread * ring / 2, y + Math.sin(ang) * spread * ring / 2);
          }
        }
      });
      y += size * 0.14;
    });
    ctx.restore();
  }

  function label(text, x, y, { color = LINE, align = 'center', size = 13, weight = 600, alpha = 1 } = {}) {
    ctx.font = `${weight} ${size}px ${din}`;
    ctx.textAlign = align; ctx.textBaseline = 'alphabetic';
    ctx.lineJoin = 'round'; ctx.lineWidth = 5; ctx.strokeStyle = INK;
    ctx.globalAlpha = alpha * 0.9; ctx.strokeText(text, x, y);
    ctx.globalAlpha = alpha; ctx.fillStyle = color; ctx.fillText(text, x, y);
  }

  function pill(x, y, w, h, r) {
    ctx.beginPath();
    if (ctx.roundRect) ctx.roundRect(x, y, w, h, Math.min(r, w / 2, h / 2));
    else ctx.rect(x, y, w, h);
  }

  function drawFiber(at, show) {
    const { n, nodes, hurt, rest, span, loss, tEnd } = model;
    const sig = signalAt(at, model.steps.length);
    const r = sig.run === 'warm' ? model.warm : sig.run === 'step' ? model.steps[sig.step] : model.cool;
    const t = sig.until * tEnd;
    const shot = shotAt(at);
    const aside = presence('honesty', at);   // the picture steps back while the limits are read
    const A = show.fiber * (1 - 0.55 * aside);
    const AL = portrait ? A * (1 - aside) : A;   // labels under the fiber, where the words come up on a tall screen

    // Camera: world x is 100 per segment; zoom 1 fits the whole fiber in the picture box.
    const world = (n - 1) * 100 + 130, mid = (n - 1) * 50;
    const s = box.w / world * shot.zoom, view = world / shot.zoom;
    const lesionMid = (hurt[0] + hurt[hurt.length - 1]) * 50;
    let centre = mid + (lesionMid - mid) * shot.lesion;
    const lo = -65 + view / 2, hi = (n - 1) * 100 + 65 - view / 2;
    const frontX = lo < hi ? clamp(front(r, t) * 100, lo, hi) : mid;
    centre += (frontX - centre) * shot.follow;
    const X = (wx) => box.x + box.w / 2 + (wx - centre) * s;
    const base = box.y + box.h * 0.8, amp = box.h * 0.6;
    const Y = (mv) => base - (mv - rest) / span * amp;
    const hh = clamp(s * 17, 6, 32), nr = clamp(s * 5, 3, 8);
    const seg = s * 100;

    ctx.save();
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';

    // Drafting grid, fixed to the fiber so the camera's travel can be seen: one line per node, rest and 100 mV.
    ctx.strokeStyle = SOFT; ctx.lineWidth = 1;
    ctx.globalAlpha = A * 0.13;
    for (let i = 0; i < n; i++) { ctx.beginPath(); ctx.moveTo(X(i * 100), base - amp * 1.12); ctx.lineTo(X(i * 100), base + hh + 6); ctx.stroke(); }
    const y100 = base - 100 / span * amp;
    ctx.setLineDash([2, 6]); ctx.globalAlpha = A * 0.3;
    ctx.beginPath(); ctx.moveTo(X(-50), y100); ctx.lineTo(X((n - 1) * 100 + 50), y100); ctx.stroke();
    ctx.setLineDash([]);
    if (shot.zoom <= 1.25) label('voltage ↑ 100 mV', Math.min(X((n - 1) * 100 + 50), box.to - 8), y100 + 16, { color: SOFT, align: 'right', size: 12.5, alpha: A * 0.9 });

    // The damaged stretch.
    const bx0 = X(hurt[0] * 100 - 50), bx1 = X(hurt[hurt.length - 1] * 100 + 50);
    if (show.lesion > 0.01) {
      ctx.globalAlpha = A * show.lesion * 0.34; ctx.fillStyle = '#A62F1F';
      ctx.fillRect(bx0, base - amp * 1.12, bx1 - bx0, amp * 1.12 + hh + 10);
      const long = `Damaged stretch: ${loss}% of the myelin stripped`;
      ctx.font = `700 13px ${din}`;
      const fits = ctx.measureText(long).width < bx1 - bx0 - 12;
      const lx = clamp((bx0 + bx1) / 2, Math.max(8, box.from + 40) + 60, box.to - 70);
      label(fits ? long : 'Damaged stretch', lx, base - amp * 1.12 - 9, { color: RED_TEXT, weight: 700, alpha: A * show.lesion });
    }

    // The fiber: axon, myelin sleeves, nodes. Damaged segments lose sleeve from both ends (the nerve figure's rule)
    // and keep a dashed outline of the sleeve that was there.
    ctx.globalAlpha = A; ctx.strokeStyle = LINE; ctx.lineWidth = Math.max(2, s * 5);
    ctx.beginPath(); ctx.moveTo(X(-50), base); ctx.lineTo(X((n - 1) * 100 + 50), base); ctx.stroke();
    const dmg = new Set(hurt);
    for (let i = 0; i < n - 1; i++) {
      const x0 = X(i * 100 + 9), full = 82 * s;
      if (x0 + full < -20 || x0 > W + 20) continue;
      const isHurt = dmg.has(i) && dmg.has(i + 1);
      const strip = isHurt ? Math.min(full * 0.45, (2 + 82 * loss / 200) * s) : 0;
      if (isHurt) {
        ctx.globalAlpha = A; ctx.strokeStyle = RED; ctx.lineWidth = 1.25; ctx.setLineDash([5, 3]);
        pill(x0, base - hh, full, hh * 2, 6); ctx.stroke(); ctx.setLineDash([]);
      }
      pill(x0 + strip, base - hh, full - 2 * strip, hh * 2, 6);
      ctx.globalAlpha = A; ctx.fillStyle = '#31505E'; ctx.fill();
      ctx.strokeStyle = LINE; ctx.lineWidth = 1.25; ctx.globalAlpha = A * 0.85; ctx.stroke();
    }

    // The 37 °C run as a ghost: its peak at every node, dashed.
    if (sig.ghost) {
      ctx.globalAlpha = A * 0.9; ctx.strokeStyle = GHOST; ctx.lineWidth = 1.5; ctx.setLineDash([5, 5]);
      ctx.beginPath();
      model.cool.peak.forEach((mv, i) => { if (i) ctx.lineTo(X(i * 100), Y(mv)); else ctx.moveTo(X(0), Y(mv)); });
      ctx.stroke(); ctx.setLineDash([]);
      const gx = Math.min(X((n - 1) * 100), box.to - 8);
      label(`Dashed: the same nerve at ${degrees(model.cool.temp)}`, gx, Y(model.cool.peak[n - 1]) - 12, { color: SOFT, align: 'right', size: 12.5, alpha: A });
    }

    // What the signal has done so far (each node's highest stored voltage up to now) and what it is doing now.
    const k = sampleBefore(model.T, t);
    const now = [], most = [];
    for (let i = 0; i < n; i++) {
      const v = voltage(model, r.run.v_mv[i], t);
      now.push(v); most.push(Math.max(r.most[i][k], v));
    }
    if (t > 0) {
      // The shape the signal has left behind: full height where it passed, flat where it never came.
      ctx.beginPath(); ctx.moveTo(X(0), base);
      most.forEach((mv, i) => ctx.lineTo(X(i * 100), Y(mv)));
      ctx.lineTo(X((n - 1) * 100), base); ctx.closePath();
      ctx.globalAlpha = A * 0.11; ctx.fillStyle = LINE; ctx.fill();
      ctx.globalAlpha = A * 0.5; ctx.strokeStyle = LINE; ctx.lineWidth = 1.25;
      ctx.beginPath(); most.forEach((mv, i) => { if (i) ctx.lineTo(X(i * 100), Y(mv)); else ctx.moveTo(X(0), Y(mv)); }); ctx.stroke();
    }
    for (let i = 0; i < n; i++) {
      const x = X(i * 100);
      if (x < -30 || x > W + 30) continue;
      const lost = !r.arrives && i > r.last;
      const up = most[i] - rest;
      if (t > 0 && up > 1.5) {
        ctx.strokeStyle = lost ? RED : LINE;
        ctx.globalAlpha = A * 0.3; ctx.lineWidth = 1;
        ctx.beginPath(); ctx.moveTo(x, base - hh); ctx.lineTo(x, Y(most[i])); ctx.stroke();
        ctx.globalAlpha = A * 0.85; ctx.lineWidth = 2;
        const half = clamp(seg * 0.16, 4, 12);
        ctx.beginPath(); ctx.moveTo(x - half, Y(most[i])); ctx.lineTo(x + half, Y(most[i])); ctx.stroke();
      }
      const lit = clamp((now[i] - rest) / span, 0, 1);
      if (lit > 0.02) {
        ctx.globalAlpha = A * lit * 0.3; ctx.fillStyle = LINE;
        ctx.beginPath(); ctx.arc(x, base, nr + lit * hh * 1.25, 0, Math.PI * 2); ctx.fill();
      }
      ctx.globalAlpha = A; ctx.fillStyle = dmg.has(i) ? RED : LINE;
      ctx.beginPath(); ctx.arc(x, base, nr, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = INK; ctx.lineWidth = 1.5; ctx.stroke();
    }
    if (t > 0) {
      const path = () => { ctx.beginPath(); now.forEach((mv, i) => { if (i) ctx.lineTo(X(i * 100), Y(mv)); else ctx.moveTo(X(0), Y(mv)); }); };
      ctx.strokeStyle = LINE;
      ctx.globalAlpha = A * 0.16; ctx.lineWidth = 9; path(); ctx.stroke();
      ctx.globalAlpha = A; ctx.lineWidth = 2.5; path(); ctx.stroke();
      for (let i = 0; i < n; i++) {
        if (now[i] - rest < 3) continue;
        ctx.globalAlpha = A; ctx.fillStyle = LINE;
        ctx.beginPath(); ctx.arc(X(i * 100), Y(now[i]), 3.5, 0, Math.PI * 2); ctx.fill();
      }
    }

    // Node numbers: all of them when there is room, otherwise the two ends and the ends of the damaged stretch.
    const ny = base + hh + 20;
    for (let i = 0; i < n; i++) {
      const x = X(i * 100);
      if (x < 10 || x > W - 10) continue;
      const key = i === 0 || i === n - 1 || i === hurt[0] || i === hurt[hurt.length - 1];
      if (seg < 34 && !key) continue;
      label(String(nodes[i]), x, ny, { color: dmg.has(i) ? RED_TEXT : key ? LINE : SOFT, size: 13, weight: key ? 700 : 600, alpha: AL });
      if (i === 0) label('Start', x, ny + 17, { color: SOFT, size: 12.5, alpha: AL });
      if (i === n - 1) label('End', x, ny + 17, { color: SOFT, size: 12.5, alpha: AL });
    }

    // The outcome, as a shape and a word, once the stored run has reached it.
    if (r.arrives && t >= r.peakAt[n - 1]) {
      const x = X((n - 1) * 100);
      ctx.globalAlpha = A; ctx.strokeStyle = LINE; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.arc(x, base, nr + 9, 0, Math.PI * 2); ctx.stroke();
      label('Arrived', Math.min(x + 26, box.to - 6), base - hh - 16, { weight: 700, size: 15, align: 'right', alpha: A });
    } else if (!r.arrives && t >= Math.min(tEnd, r.peakAt[r.last] + 0.25)) {
      const x = X(r.last * 100 + 50), c = Math.max(9, hh * 0.8);
      ctx.globalAlpha = A; ctx.lineWidth = 9; ctx.strokeStyle = INK;
      const cross = () => { ctx.beginPath(); ctx.moveTo(x - c, base - c); ctx.lineTo(x + c, base + c); ctx.moveTo(x + c, base - c); ctx.lineTo(x - c, base + c); ctx.stroke(); };
      cross(); ctx.lineWidth = 4; ctx.strokeStyle = RED; cross();
      label('Stopped here', clamp(x, Math.max(8, box.from + 40) + 50, box.to - 50), base - hh - 16, { color: RED_TEXT, weight: 700, size: 15, alpha: A });
    }
    // The picture ends before the words and before the thermometer.
    ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'destination-out';
    const fade = (x0, x1, x2) => {   // gone from x0 to x1, back by x2
      const g = ctx.createLinearGradient(x1, 0, x2, 0);
      g.addColorStop(0, '#000'); g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = g; ctx.fillRect(Math.min(x0, x2), 0, Math.abs(x2 - x0), H);
    };
    if (box.from > 0) fade(0, box.from, box.from + 46);
    fade(W, box.to + 4, box.to - 22);
    ctx.restore();
    return { r, t };
  }

  function draw(at) {
    if (!W || !H) return;
    const hero = presence('hero', at);
    for (const name of SCENES) {
      const node = scenes.get(name);
      if (!node || node.hidden) continue;
      const p = presence(name, at);
      write(node, 'opacity', p.toFixed(3));
      write(node, 'transform', p >= 1 ? 'none' : `translate3d(0,${((1 - p) * RISE_PX * (at > RESTS[name] ? -1 : 1)).toFixed(1)}px,0)`);
      write(node, 'class:is-live', p > 0.5);
    }
    write(el.cue, 'opacity', hero.toFixed(3));
    write(el.brand, 'opacity', (1 - hero).toFixed(3));

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);
    const pic = pictureAt(at);
    const show = fiberAt(at);
    const chrome = model ? show.fiber : 0;
    write(el.gauge, 'opacity', chrome.toFixed(3));
    write(el.strip, 'opacity', chrome.toFixed(3));
    const fiber = model && show.fiber > 0.01 ? drawFiber(at, show) : null;
    if (pic.chart > 0.01) drawChart(pic);
    if (fiber) {
      const { r, t } = fiber;
      write(el.fill, 'transform', `scaleY(${(0.06 + 0.94 * tempAt(at)).toFixed(4)})`);
      write(el.temp, 'text', `${r.temp.toFixed(1)}${NB}°C`);
      write(el.gauge, 'class:is-fail', !r.arrives);
      write(el.time, 'text', `Model time ${t.toFixed(2)}${NB}ms`);
    }
    const scene = sceneAt(at);
    write(el.count, 'text', `Scene ${SCENES.indexOf(scene) + 1} of ${SCENES.length}`);
    if (scene !== spoken && Math.abs(at - RESTS[scene]) < 0.25) speak(scene);
  }

  // Each scene's words are said once when the scroll comes to rest on it (the words themselves are always in the page).
  function speak(scene) {
    spoken = scene;
    clearTimeout(speakTimer);
    speakTimer = setTimeout(() => {
      const node = scenes.get(scene);
      if (!playing || !node || node.hidden) return;
      const words = [...node.querySelectorAll('.film-title, .film-line, .film-figure, .film-word')].map((part) => part.textContent.trim().replace(/\s+/g, ' ')).join(' ');
      el.live.textContent = `Scene ${SCENES.indexOf(scene) + 1} of ${SCENES.length}: ${words}`;
    }, SPEAK_MS);
  }

  // ---------- the one animation loop: runs while the picture is catching up with the scroll ----------
  function tick(now) {
    raf = 0;
    if (!playing) return;
    const elapsed = clamp(now - lastAt, 0, 100);
    lastAt = now;
    const target = goal();
    shown += (target - shown) * (1 - Math.exp(-elapsed / EASE_MS));
    if (Math.abs(target - shown) < SETTLED) shown = target;
    draw(shown);
    if (shown !== target) raf = requestAnimationFrame(tick);
  }
  function wake() {
    if (!playing || raf) return;
    lastAt = performance.now();
    raf = requestAnimationFrame(tick);
  }
  function jump(at) {   // no easing: used when focus moves into a scene
    shown = at;
    draw(at);
  }
  const scrollToAt = (at, smooth) => window.scrollTo({ top: top + at * H, behavior: smooth ? 'smooth' : 'instant' });

  // ---------- entering and leaving ----------
  function clearStyles() {
    for (const node of [...scenes.values(), el.cue, el.brand, el.gauge, el.strip, el.fill]) { node.removeAttribute('style'); node.classList.remove('is-live'); }
    put.clear();
  }
  function remember(value) { try { if (value) sessionStorage.setItem('film', value); else sessionStorage.removeItem('film'); } catch { /* private mode */ } }

  function play() {
    if (reduce.matches) return;
    root.classList.remove('film-off', 'film-still');
    root.classList.add('is-story');
    remember('');
    if (film.previousElementSibling === header && header) header.before(film);
    playing = true; spoken = ''; keyGoal = null;
    measure();
    window.scrollTo({ top, behavior: 'instant' });
    shown = 0;
    draw(0);
    wake();
  }

  /** Close the story and show the page. to: where to go (an element); focus: what to focus there. */
  function leave({ to = null, focus = null, still = false } = {}) {
    const wasInTrack = inTrack();
    playing = false;
    if (raf) cancelAnimationFrame(raf);
    raf = 0;
    clearTimeout(speakTimer);
    el.live.textContent = '';
    root.classList.remove('is-story');
    if (still) { root.classList.add('film-still'); if (header) header.after(film); } else { root.classList.add('film-off'); remember('off'); }
    clearStyles();
    if (to) to.scrollIntoView({ behavior: 'instant', block: 'start' });
    else if (wasInTrack) window.scrollTo({ top: 0, behavior: 'instant' });
    if (focus) focus.focus({ preventScroll: true });
  }

  el.skip.addEventListener('click', () => leave({ focus: document.querySelector('header.hero h1') }));
  el.play.addEventListener('click', () => { play(); el.skip.focus({ preventScroll: true }); });
  el.again.addEventListener('click', () => { if (playing) { keyGoal = 0; scrollToAt(0, true); el.skip.focus({ preventScroll: true }); } });

  // In-page links leave the story: the page opens with the story off and goes to the section.
  document.addEventListener('click', (event) => {
    if (!playing || event.defaultPrevented || event.button > 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    const link = event.target instanceof Element ? event.target.closest('a[href^="#"]') : null;
    if (!link || !inTrack()) return;
    let target = null;
    try {
      target = (link.dataset.filmTo && document.querySelector(link.dataset.filmTo)) || document.getElementById(decodeURIComponent(link.getAttribute('href').slice(1)));
    } catch { target = null; }
    if (!target || film.contains(target)) return;
    event.preventDefault();
    leave({ to: target, focus: target.matches('[tabindex]') ? target : null });
    try { history.replaceState(null, '', `#${target.id || link.getAttribute('href').slice(1)}`); } catch { /* file: pages */ }
  });

  // A control reached with Tab may belong to a scene that is not on screen: go to that scene's rest.
  film.addEventListener('focusin', (event) => {
    if (!playing || !(event.target instanceof Element)) return;
    const scene = event.target.closest('.film-scene');
    if (!scene) return;
    const name = scene.dataset.scene;
    if (presence(name, goal()) >= 0.99) return;
    keyGoal = null;
    scrollToAt(RESTS[name], false);
    jump(RESTS[name]);
  });

  // Keys step between the scenes' rests. At the last rest the keys scroll on into the page as usual.
  window.addEventListener('keydown', (event) => {
    if (!playing || event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey || !inTrack()) return;
    const target = event.target instanceof Element ? event.target : null;
    if (target && target.closest('input, textarea, select, [contenteditable=""], [contenteditable="true"]')) return;
    const space = event.key === ' ' || event.key === 'Spacebar';
    if (space && target && target.closest('button, a, summary')) return;
    const from = keyGoal === null ? goal() : keyGoal;
    let to = null;
    if (event.key === 'ArrowDown' || event.key === 'PageDown' || (space && !event.shiftKey)) to = restFrom(from, 1);
    else if (event.key === 'ArrowUp' || event.key === 'PageUp' || (space && event.shiftKey)) to = restFrom(from, -1);
    else if (event.key === 'Home') to = 0;
    else if (event.key === 'End') to = STORY_SCREENS;
    else return;
    if (to === null) { keyGoal = null; return; }
    event.preventDefault();
    keyGoal = to;
    scrollToAt(to, true);
  });
  for (const type of ['wheel', 'touchstart', 'pointerdown']) window.addEventListener(type, () => { keyGoal = null; }, { passive: true });

  window.addEventListener('scroll', () => { if (playing && (raf === 0) && window.scrollY < top + (STORY_SCREENS + 1.2) * H) wake(); }, { passive: true });
  const resized = () => { if (!playing) return; measure(); draw(shown); wake(); };
  window.addEventListener('resize', resized);
  if (typeof ResizeObserver === 'function') new ResizeObserver(resized).observe(stage);
  const onMotion = () => { if (reduce.matches && playing) leave({ still: true }); };
  if (reduce.addEventListener) reduce.addEventListener('change', onMotion);

  // ---------- start ----------
  if (root.classList.contains('is-story') && !reduce.matches) {
    playing = true;
    measure();
    shown = goal();
    draw(shown);
  } else if (root.classList.contains('is-story')) {
    leave({ still: true });
  }

  const checks = getJSON('data/checks.json').catch(() => null);
  loadModel().catch(() => null).then(async (loaded) => {
    model = loaded;
    fillSlots(film, model, await checks);
    if (!model) {
      // No claim: no picture and no result. The scenes that do not depend on the data stay, as plain sections.
      if (playing) leave({ still: true });
      return;
    }
    // The thermometer's marks: the stored temperatures the story visits.
    const marks = [model.cool, ...model.steps, model.warm];
    for (const r of marks) {
      const mark = document.createElement('span');
      mark.className = 'film-gauge-mark';
      mark.textContent = r.temp.toFixed(1);
      mark.style.bottom = `${((r.temp - COOL_C) / (WARM_C - COOL_C) * 94 + 6).toFixed(1)}%`;
      el.track.append(mark);
    }
    if (playing) { measure(); draw(shown); wake(); }
  });
}

try { mount(); } catch (err) { console.warn('scroll story:', err); document.documentElement.classList.remove('is-story'); }
