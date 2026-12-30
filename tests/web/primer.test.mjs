// Run: node --test "tests/web/*.test.mjs"
import test from "node:test";
import assert from "node:assert/strict";
import { STEPS, SCENES, STOPS, NEEDED, DAMAGED, arrives, lastStop, sceneFor, outcomeText, mount, SAFETY } from "../../web/js/primer.js";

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

test("primer science wording (round 2)", () => {
  assert.match(STEPS[1].body, /Each sodium gate then shuts itself off for a moment\./);
  assert.match(STEPS[1].body, /help reset the nerve after each signal/);
  assert.match(STEPS[3].body, /node edges \(paranodes\) uncovers bare membrane/);
  assert.match(STEPS[4].body, /sodium gates shut off sooner and potassium gates open sooner/);
  assert.doesNotMatch(STEPS[4].body, /channels work faster/);
});

test("impact first: the closed summary says why to open it, and the lead cites its source", async () => {
  const { SUMMARY, LEAD } = await import("../../web/js/primer.js");
  assert.equal(SUMMARY, "Why can symptoms fade again after cooling down? 60-second primer (5 steps)");
  assert.equal(LEAD, "Heat-related worsening is not usually due to new MS damage [23]. These five steps show how a stopped signal can start again.");
});

test("a link to #primer opens the closed primer, and mount cleans its listeners up", async () => {
  const { readFile } = await import("node:fs/promises");
  const js = await readFile(new URL("../../web/js/primer.js", import.meta.url), "utf8");
  assert.match(js, /location\?\.hash === "#primer"\) root\.open = true/);
  assert.match(js, /addEventListener\?\.\("hashchange", openForHash\)/);
  assert.match(js, /removeEventListener\?\.\("hashchange", openForHash\)/);
});
