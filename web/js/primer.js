// Primer (T20): how a nerve signal travels, and what myelin does.
// Everything drawn here is a hand-made schematic, NOT model output. The bar heights in SCENES
// are chosen to explain the idea; they are not measurements and must not be quoted as results.
// The component is self-contained: it does not read or change the shared store.

const SVG_NS = "http://www.w3.org/2000/svg";

export const STOPS = 7;
export const DAMAGED = [2, 3, 4]; // gap indexes whose neighboring myelin is stripped
export const NEEDED = 0.4; // push needed to set off the next stop (drawing units, 0 to 1)

const full = Array(STOPS).fill(0.9);

export const SCENES = {
  // alt: what the drawing shows, for the picture's text alternative only (not shown on the page).
  rest: { myelin: "none", push: null, stepMs: 0,
    alt: "A fiber with no wrapping." },
  bare: { myelin: "none", push: full, stepMs: 420,
    alt: "A fiber with no wrapping. The push is high at every patch along it." },
  wrapped: { myelin: "full", push: full, stepMs: 150,
    alt: "A fiber wrapped in sections of myelin with small gaps between them. The push is high at every gap." },
  damaged: { myelin: "stripped", push: [0.9, 0.9, 0.7, 0.56, 0.5, 0.8, 0.9], stepMs: 210,
    alt: "Three sections in the middle have lost most of their myelin. The push drops across them to just above the level needed, then recovers." },
  damagedWarm: { myelin: "stripped", push: [0.8, 0.8, 0.55, 0.42, 0.28, 0, 0], stepMs: 210,
    alt: "Three sections in the middle have lost most of their myelin. The push drops across them and falls below the level needed at the fifth gap." },
};

export const STEPS = [
  {
    title: "A nerve fiber at rest",
    body: "A nerve fiber is a long, thin cable. Its inside is slightly negative compared with the outside. Tiny gates in its wall, called channels, are mostly shut and waiting.",
    scene: "rest",
  },
  {
    title: "A signal is a chain reaction",
    body: "When sodium gates open, charge rushes in and makes a brief electrical pulse. Each sodium gate then shuts itself off for a moment. That pulse pushes the next patch of fiber until its gates open too. Then potassium gates open: they help reset the nerve after each signal. In a fiber with no wrapping, the signal has to go patch by patch, which is slow.",
    scene: "bare",
  },
  {
    title: "Myelin speeds it up",
    body: "Myelin is a fatty wrapping around the fiber. It cuts down leaks, so the push carries much farther. The signal is renewed only at the small gaps in the wrapping, called nodes, so it moves much faster. The wrapped stretches between nodes are called internodes.",
    scene: "wrapped",
  },
  {
    title: "Losing myelin uses up the spare push",
    body: "In multiple sclerosis, the immune system damages myelin. Damage that starts at the node edges (paranodes) uncovers bare membrane. Charge is lost through the bare stretches, and the bare membrane also takes more charge to fill, so less push reaches the next gap. The signal can still arrive, but with little to spare. Scientists call this spare push the safety factor.",
    scene: "damaged",
  },
  {
    title: "Warmth can tip the balance",
    body: "Warmth makes sodium gates shut off sooner and potassium gates open sooner, so each pulse is shorter and gives less push. A healthy fiber has plenty to spare. A damaged one may not, and the signal can stop. Cool the fiber and the signal may get through again: a stopped signal (called conduction block) does not have to mean new injury. Blocking some potassium channels makes each pulse last a little longer, which gives back some push; researchers have tested this idea in lab experiments.",
    scene: "damagedWarm",
    temperature: true,
  },
];

export const LOCAL_NOTE = "It shows damage in one stretch. Evenly spread damage may respond differently to heat.";
// Same wording as docs/copy.md and web/about.html; keep all three in step.
// Source: Smith 1994, p. 229 (reference 6), except the last sentence, our advice.
export const SAFETY = "Heat can still be dangerous. Symptoms can worsen quickly and severely with warming. A person may need support to prevent drowning in a hot bath, and one fatal scalding in a hot bath has been reported. Do not use heat to test your symptoms.";

// The summary is all a reader sees while the primer is closed, so it carries the reason to open it.
export const SUMMARY = `Why can symptoms fade again after cooling down? 60-second primer (${STEPS.length} steps)`;
const COUNT_WORDS = ["no", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine"];
// Source 23 is the number in docs/references.md and about.html#ref-23.
export const LEAD = `Heat-related worsening is not usually due to new MS damage [23]. These ${COUNT_WORDS[STEPS.length] ?? STEPS.length} steps show how a stopped signal can start again.`;

// Index of the last stop the signal sets off, or -1 if it never starts.
export function lastStop(push) {
  if (!push) return -1;
  const failed = push.findIndex((p) => p < NEEDED);
  return failed === -1 ? push.length - 1 : failed - 1;
}

export function arrives(push) {
  return !!push && lastStop(push) === push.length - 1;
}

export function sceneFor(stepIndex, warm = true) {
  const step = STEPS[stepIndex];
  return step.temperature && !warm ? "damaged" : step.scene;
}

export function outcomeText(sceneName) {
  const { push } = SCENES[sceneName];
  if (!push) return "No signal yet: the fiber is waiting.";
  if (arrives(push)) return "The signal arrives.";
  return `The signal fails: too little push reaches gap ${lastStop(push) + 2} of ${STOPS}.`;
}

function el(tag, attrs = {}, ...children) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
  node.append(...children);
  return node;
}

// A sentence with a source number such as "[23]": the bracket becomes a link to that entry in the
// reference list on the About page.
function cited(text) {
  const out = [];
  let last = 0;
  for (const m of text.matchAll(/\[(\d+)(?:, \d+)*\]/g)) {
    out.push(text.slice(last, m.index), el("a", { class: "cite", href: `about.html#ref-${m[1]}` }, m[0]));
    last = m.index + m[0].length;
  }
  out.push(text.slice(last));
  return out;
}

function svg(tag, attrs = {}, text) {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
  if (text) node.textContent = text;
  return node;
}

const W = 360;
const X0 = 24;
const GAP = (W - 2 * X0) / (STOPS - 1);
const BASE = 92; // bottom of the bars
const BAR = 64; // height of a full bar
const FIBER = 122;
const x = (i) => X0 + i * GAP;

function drawFiber(sceneName, reached) {
  const { myelin, push } = SCENES[sceneName];
  const g = svg("g");
  g.append(svg("rect", { class: "primer-axon", x: 6, y: FIBER - 5, width: W - 12, height: 10, rx: 5 }));

  if (myelin !== "none") {
    for (let i = 0; i < STOPS - 1; i++) {
      // Damage strips both ends of a section, leaving a short piece in the middle.
      const stripped = myelin === "stripped" && DAMAGED.includes(i + 1);
      const inset = stripped ? 17 : 6;
      g.append(svg("rect", {
        class: stripped ? "primer-myelin primer-myelin-damaged" : "primer-myelin",
        x: x(i) + inset, y: FIBER - 13, width: GAP - 2 * inset, height: 26, rx: 7,
      }));
    }
  }

  if (push) {
    const y = BASE - NEEDED * BAR;
    for (let i = 0; i < STOPS; i++) {
      g.append(svg("rect", { class: "primer-slot", x: x(i) - 7, y: BASE - BAR, width: 14, height: BAR, rx: 2 }));
    }
    g.append(svg("line", { class: "primer-needed", x1: 6, x2: W - 6, y1: y, y2: y }));
    push.forEach((p, i) => {
      if (i > reached || p <= 0) return;
      const ok = p >= NEEDED;
      g.append(svg("rect", {
        class: ok ? "primer-bar" : "primer-bar primer-bar-short",
        x: x(i) - 7, y: BASE - p * BAR, width: 14, height: p * BAR, rx: 2,
      }));
      if (!ok) g.append(svg("text", { class: "primer-mark", x: x(i), y: BASE - BAR - 6, "text-anchor": "middle" }, "stops"));
    });
  }

  for (let i = 0; i < STOPS; i++) {
    const lit = push && i <= reached && push[i] >= NEEDED;
    g.append(svg("circle", { class: lit ? "primer-gap primer-gap-lit" : "primer-gap", cx: x(i), cy: FIBER, r: lit ? 6 : 4 }));
  }
  return g;
}

export function mount(element, _store) {
  const reduced = globalThis.matchMedia?.("(prefers-reduced-motion: reduce)");
  let step = 0;
  let warm = true;
  let timer = null;

  const heading = el("h2", { class: "primer-heading" }, "How a nerve signal travels");
  const lead = el("p", { class: "primer-lead" }, ...cited(LEAD));
  // Progress: one pip per step beside the words (the pips are decoration; the words say it).
  const pips = STEPS.map(() => el("span", { class: "primer-pip" }));
  const countText = el("span", {});
  const count = el("p", { class: "primer-count" }, el("span", { class: "primer-pips", "aria-hidden": "true" }, ...pips), countText);
  const title = el("h3", { class: "primer-title" });
  const body = el("p", { class: "primer-body" });
  const text = el("div", { class: "primer-text", "aria-live": "polite", "aria-atomic": "true" }, count, title, body);

  const picture = svg("svg", { class: "primer-svg", role: "img" });
  const key = el("p", { class: "primer-key" },
    "Bars show the push reaching each point. The dashed line is the push needed to keep going.");
  const note = el("p", { class: "primer-note" },
    "This is a simplified drawing, not a result from our model. ");
  const local = el("span", {}, LOCAL_NOTE);
  note.append(local);
  const safety = el("p", { class: "primer-safety" }, SAFETY);
  const status = el("p", { class: "primer-status", role: "status" });

  const cooler = el("button", { type: "button", class: "primer-button" }, "Cooler");
  const warmer = el("button", { type: "button", class: "primer-button" }, "Warmer");
  const temps = el("div", { class: "primer-row", role: "group", "aria-label": "Temperature of the damaged fiber" }, cooler, warmer);

  const back = el("button", { type: "button", class: "primer-button" }, "Back");
  const replay = el("button", { type: "button", class: "primer-button" }, "Send a signal");
  const next = el("button", { type: "button", class: "primer-button primer-button-main" }, "Next");
  const nav = el("div", { class: "primer-row" }, back, replay, next);

  const inner = el("div", { class: "primer" },
    heading, lead, text, el("div", { class: "primer-figure" }, picture, key, note), status, temps, safety, nav);
  // Kept out of the way of the demo: closed until the reader asks for it.
  const root = el("details", { class: "primer-wrap" },
    el("summary", { class: "primer-summary" }, SUMMARY), inner);
  // Replay the signal when the primer is opened, so the reader sees it move.
  root.addEventListener("toggle", () => { if (root.open) play(); else clearTimeout(timer); });

  // A link to #primer (the page's "How a signal travels") would land on a closed disclosure: open it.
  // Focus is not moved. Opening is all this does; the reader can close it again.
  const openForHash = () => { if (globalThis.location?.hash === "#primer") root.open = true; };
  const onLinkClick = (e) => { if (e.target?.closest?.('a[href$="#primer"]')) root.open = true; };
  globalThis.addEventListener?.("hashchange", openForHash);
  globalThis.document?.addEventListener?.("click", onLinkClick);

  function draw(sceneName, reached, done) {
    picture.replaceChildren(drawFiber(sceneName, reached));
    const { push } = SCENES[sceneName];
    // With no bars to show, crop the empty space above the fiber.
    picture.setAttribute("viewBox", push ? `0 0 ${W} 142` : `0 ${FIBER - 24} ${W} 44`);
    const words = done ? outcomeText(sceneName) : "The signal is travelling.";
    picture.setAttribute("aria-label", `Drawing of a nerve fiber. ${SCENES[sceneName].alt} ${words}`);
    // Announce the outcome only, so a screen reader is not interrupted mid-animation.
    status.textContent = done ? words : "";
    status.classList.toggle("primer-status-fail", done && !!push && !arrives(push));
  }

  function play(fromButton) {
    clearTimeout(timer);
    const sceneName = sceneFor(step, warm);
    const { push, stepMs } = SCENES[sceneName];
    // Include the first stop that falls short, so the reader sees where the push runs out.
    const end = push ? Math.min(lastStop(push) + 1, STOPS - 1) : -1;
    if (push && fromButton === true && reduced?.matches) {
      // No moving picture, but blank the outcome briefly so the press visibly does something
      // and a screen reader announces the result afresh.
      status.textContent = "";
      timer = setTimeout(() => draw(sceneName, end, true), 150);
      return;
    }
    if (!push || reduced?.matches) return draw(sceneName, end, true);
    let i = 0;
    (function tick() {
      if (reduced?.matches) i = end; // the preference can change while a signal is moving
      draw(sceneName, i, i >= end);
      if (i++ < end) timer = setTimeout(tick, stepMs);
    })();
  }

  // Only called when the step changes: the text is a live region, so rewriting it on
  // Cooler/Warmer would make screen readers read the whole step again.
  function renderStep() {
    const s = STEPS[step];
    countText.textContent = `Step ${step + 1} of ${STEPS.length}`;
    pips.forEach((p, i) => { p.className = `primer-pip${i < step ? " is-done" : ""}${i === step ? " is-now" : ""}`; });
    title.textContent = s.title;
    body.textContent = s.body;
    key.hidden = replay.hidden = !SCENES[s.scene].push;
    temps.hidden = safety.hidden = !s.temperature;
    local.hidden = SCENES[s.scene].myelin !== "stripped";
    // aria-disabled keeps keyboard focus on the button at either end.
    back.setAttribute("aria-disabled", String(step === 0));
    next.setAttribute("aria-disabled", String(step === STEPS.length - 1));
    setWarm(true);
  }

  function setWarm(value) {
    warm = value;
    cooler.setAttribute("aria-pressed", String(!warm));
    warmer.setAttribute("aria-pressed", String(warm));
    play();
  }

  function go(to) {
    if (to < 0 || to >= STEPS.length) return;
    step = to;
    renderStep();
  }

  // A step can add rows above the buttons and push the focused one off the screen.
  const keepInView = (button) => { if (globalThis.document?.activeElement === button) button.scrollIntoView?.({ block: "nearest" }); };
  back.addEventListener("click", () => { go(step - 1); keepInView(back); });
  next.addEventListener("click", () => { go(step + 1); keepInView(next); });
  replay.addEventListener("click", () => play(true));
  cooler.addEventListener("click", () => setWarm(false));
  warmer.addEventListener("click", () => setWarm(true));

  // Fill the live regions before they join the page, so loading it announces nothing.
  renderStep();
  openForHash();
  element.replaceChildren(root);
  return () => {
    clearTimeout(timer);
    globalThis.removeEventListener?.("hashchange", openForHash);
    globalThis.document?.removeEventListener?.("click", onLinkClick);
    root.remove();
  };
}
