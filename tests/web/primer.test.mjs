// Run: node --test "tests/web/*.test.mjs"
import test from "node:test";
import assert from "node:assert/strict";
import { STEPS, SCENES, STOPS, NEEDED, DAMAGED, arrives, lastStop, sceneFor, outcomeText, keyText, mount, SAFETY } from "../../web/js/primer.js";

test("exports mount(element, store)", () => {
  assert.equal(typeof mount, "function");
  assert.equal(mount.length, 2);
});

test("every step has text and a known, well-formed scene", () => {
  for (const s of STEPS) {
    assert.ok(s.title && s.body);
    assert.ok(SCENES[s.scene], s.scene);
  }
  for (const { push } of Object.values(SCENES)) {
    if (push) assert.ok(push.length === STOPS && push.every((p) => p >= 0 && p <= 1));
  }
});

test("only the warm damaged fiber fails", () => {
  for (const name of ["bare", "wrapped", "damaged"]) assert.equal(arrives(SCENES[name].push), true, name);
  assert.equal(arrives(SCENES.damagedWarm.push), false);
  assert.ok(DAMAGED.includes(lastStop(SCENES.damagedWarm.push) + 1), "it fails inside the damage");
});

test("damage leaves a smaller margin than healthy myelin, and heat shrinks it everywhere", () => {
  const margin = (n) => Math.min(...SCENES[n].push) - NEEDED;
  assert.ok(margin("damaged") > 0 && margin("damaged") < margin("wrapped"));
  SCENES.damagedWarm.push.forEach((p, i) => assert.ok(p < SCENES.damaged.push[i]));
});

test("cooling the last step lets the signal through again", () => {
  const last = STEPS.length - 1;
  assert.equal(outcomeText(sceneFor(last, false)), "The signal arrives.");
  assert.match(outcomeText(sceneFor(last, true)), /^The signal fails: .* gap 5 of 7\.$/);
});

test("a push exactly at the needed level passes; nothing starts at rest", () => {
  assert.equal(arrives(Array(STOPS).fill(NEEDED)), true);
  assert.equal(lastStop(null), -1);
  assert.equal(arrives(null), false);
});

test("the text states no temperatures or percentages", () => {
  for (const s of STEPS) assert.doesNotMatch(s.title + s.body, /\d|°|percent/);
});

test("the warmth step hedges recovery and the safety line warns about hot water", () => {
  assert.match(STEPS.at(-1).body, /may get through again/);
  assert.match(SAFETY, /dangerous/);
  assert.match(SAFETY, /Do not use heat to test your symptoms/);
});

// ---- mount() on a small stand-in for document, so a primer that is broken in the browser fails here ----

class FakeNode {
  constructor(tag) {
    this.tagName = tag;
    this.attrs = {};
    this.children = [];
    this.listeners = {};
    this.hidden = false;
    this.parent = null;
    const node = this;
    this.classList = {
      toggle(name, on) {
        const set = new Set((node.attrs.class || "").split(" ").filter(Boolean));
        if (on) set.add(name); else set.delete(name);
        node.attrs.class = [...set].join(" ");
      },
      contains: (name) => (node.attrs.class || "").split(" ").includes(name),
    };
  }
  setAttribute(k, v) { this.attrs[k] = String(v); }
  getAttribute(k) { return k in this.attrs ? this.attrs[k] : null; }
  append(...kids) {
    for (const k of kids) {
      if (k instanceof FakeNode) k.parent = this;
      this.children.push(k);
    }
  }
  replaceChildren(...kids) { this.children = []; this.append(...kids); }
  remove() { if (this.parent) this.parent.children = this.parent.children.filter((c) => c !== this); }
  addEventListener(type, fn) { (this.listeners[type] ||= []).push(fn); }
  click() { for (const fn of this.listeners.click || []) fn({}); }
  get textContent() { return this.children.map((c) => (c instanceof FakeNode ? c.textContent : String(c))).join(""); }
  set textContent(v) { this.children = v === "" ? [] : [String(v)]; }
  all(cls) {
    const out = [];
    (function walk(n) {
      if (!(n instanceof FakeNode)) return;
      if (n.classList.contains(cls)) out.push(n);
      n.children.forEach(walk);
    })(this);
    return out;
  }
  one(cls) { return this.all(cls)[0]; }
  button(label) { return this.all("primer-button").find((b) => b.textContent === label); }
}

function mounted(t, reducedMotion = true) {
  const saved = { document: globalThis.document, matchMedia: globalThis.matchMedia };
  globalThis.document = { createElement: (tag) => new FakeNode(tag), createElementNS: (_ns, tag) => new FakeNode(tag) };
  globalThis.matchMedia = () => ({ matches: reducedMotion });
  const host = new FakeNode("section");
  const unmount = mount(host, {});
  t.after(() => { unmount(); globalThis.document = saved.document; globalThis.matchMedia = saved.matchMedia; });
  return host;
}

const visibleGaps = (host) => host.all("primer-gap-lit").length;

test("mounted: the first step shows a resting fiber and no signal controls", (t) => {
  const host = mounted(t);
  assert.equal(host.one("primer-count").textContent, "Step 1 of 5");
  assert.equal(host.one("primer-title").textContent, STEPS[0].title);
  assert.match(host.one("primer-status").textContent, /No signal yet/);
  assert.equal(visibleGaps(host), 0);
  assert.equal(host.button("Send a signal").hidden, true);
  assert.equal(host.button("Cooler").parent.hidden, true);
  assert.equal(host.one("primer-safety").hidden, true);
  assert.equal(host.button("Back").getAttribute("aria-disabled"), "true");
});

test("mounted: Next walks one step at a time to the failing warm fiber, and Cooler rescues it", (t) => {
  const host = mounted(t);
  const next = host.button("Next");
  for (let i = 1; i < STEPS.length; i++) {
    next.click();
    assert.equal(host.one("primer-count").textContent, `Step ${i + 1} of ${STEPS.length}`);
    assert.equal(host.one("primer-body").textContent, STEPS[i].body);
    if (i < STEPS.length - 1) {
      assert.equal(host.one("primer-status").textContent, "The signal arrives.");
      assert.equal(visibleGaps(host), STOPS);
    }
  }
  const status = host.one("primer-status");
  assert.match(status.textContent, /fails.*gap 5 of 7/);
  assert.equal(status.classList.contains("primer-status-fail"), true);
  assert.equal(visibleGaps(host), 4);
  assert.equal(host.all("primer-bar-short").length, 1);
  assert.equal(host.all("primer-mark").length, 1);
  assert.equal(host.one("primer-safety").hidden, false);
  assert.equal(host.button("Warmer").getAttribute("aria-pressed"), "true");
  assert.equal(next.getAttribute("aria-disabled"), "true");

  next.click(); // nothing beyond the last step
  assert.equal(host.one("primer-count").textContent, "Step 5 of 5");

  host.button("Cooler").click();
  assert.equal(status.textContent, "The signal arrives.");
  assert.equal(status.classList.contains("primer-status-fail"), false);
  assert.equal(visibleGaps(host), STOPS);
  assert.equal(host.all("primer-bar-short").length, 0);
  assert.equal(host.button("Cooler").getAttribute("aria-pressed"), "true");
  assert.equal(host.button("Warmer").getAttribute("aria-pressed"), "false");

  host.button("Warmer").click();
  assert.match(status.textContent, /fails/);

  // Leaving and coming back starts the last step warm again.
  host.button("Cooler").click();
  host.button("Back").click();
  assert.equal(host.one("primer-count").textContent, "Step 4 of 5");
  next.click();
  assert.equal(host.button("Warmer").getAttribute("aria-pressed"), "true");
  assert.match(status.textContent, /fails/);
});

test("mounted: Back at the first step changes nothing", (t) => {
  const host = mounted(t);
  host.button("Back").click();
  assert.equal(host.one("primer-count").textContent, "Step 1 of 5");
  assert.equal(host.one("primer-title").textContent, STEPS[0].title);
});

test("mounted: the key names the parts of each drawing and the picture's description differs by step", (t) => {
  const host = mounted(t);
  const next = host.button("Next");
  const labels = [host.one("primer-svg").getAttribute("aria-label")];
  next.click();
  assert.match(host.one("primer-key").textContent, /patch/);
  assert.doesNotMatch(host.one("primer-key").textContent, /myelin/);
  labels.push(host.one("primer-svg").getAttribute("aria-label"));
  next.click();
  assert.match(host.one("primer-key").textContent, /Dark blocks are myelin; circles are the gaps/);
  assert.doesNotMatch(host.one("primer-key").textContent, /lost/);
  labels.push(host.one("primer-svg").getAttribute("aria-label"));
  next.click();
  assert.match(host.one("primer-key").textContent, /Dashed outlines mark sections that have lost most of their myelin/);
  assert.equal(host.all("primer-myelin-damaged").length, DAMAGED.length);
  labels.push(host.one("primer-svg").getAttribute("aria-label"));
  next.click();
  labels.push(host.one("primer-svg").getAttribute("aria-label"));
  assert.equal(new Set(labels).size, STEPS.length, "each step's picture has its own description");
  assert.match(labels[4], /below the level needed at the fifth gap\. The signal fails/);
  for (const name of Object.keys(SCENES)) {
    assert.ok(SCENES[name].alt, name);
    assert.doesNotMatch(keyText(name) + SCENES[name].alt, /\d|°|percent/);
  }
});

test("mounted: Next sits before 'Send a signal', so it does not move sideways between steps", (t) => {
  const host = mounted(t);
  const labels = host.button("Next").parent.children.map((b) => b.textContent);
  assert.deepEqual(labels, ["Back", "Next", "Send a signal"]);
});

test("mounted, reduced motion: 'Send a signal' blanks the outcome, then states it again", (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const host = mounted(t);
  for (let i = 1; i < STEPS.length; i++) host.button("Next").click();
  const status = host.one("primer-status");
  assert.match(status.textContent, /fails/); // step changes show the outcome at once
  host.button("Send a signal").click();
  assert.equal(status.textContent, "");
  t.mock.timers.tick(200);
  assert.match(status.textContent, /fails.*gap 5 of 7/);
});

test("mounted, with motion: the signal travels gap by gap and the outcome appears only at the end", (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const host = mounted(t, false);
  host.button("Next").click();
  host.button("Next").click(); // step 3, healthy myelin
  const status = host.one("primer-status");
  assert.equal(status.textContent, "");
  assert.equal(visibleGaps(host), 1);
  t.mock.timers.tick(SCENES.wrapped.stepMs);
  assert.equal(visibleGaps(host), 2);
  for (let i = 0; i < STOPS; i++) t.mock.timers.tick(SCENES.wrapped.stepMs);
  assert.equal(visibleGaps(host), STOPS);
  assert.equal(status.textContent, "The signal arrives.");
});

test("the warmth step does not state one heat mechanism as settled", () => {
  assert.match(STEPS.at(-1).body, /is thought to give less push/);
  assert.match(STEPS.at(-1).body, /test further down/);
});
