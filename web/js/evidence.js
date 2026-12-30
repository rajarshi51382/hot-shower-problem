// Evidence panel: what the model gets right, and what it does not.
// Every model result shown here comes from web/data/checks.json.
// Published findings and their numbers come from docs/references.md.

import { getJSON } from "./data.js";
import { iconHTML } from "./icons.js";

const CHECKS_URL = new URL("../data/checks.json", import.meta.url);

// Shown in this order: what the model gets wrong comes before what it gets right.
const GROUPS = [
  {
    status: "fail",
    title: "What the model does not get right",
    label: "Fail",
    empty: "No check failed. That does not prove the model is correct.",
  },
  {
    status: "pass",
    title: "What the model gets right",
    label: "Pass",
    empty: "No check passed.",
  },
  {
    status: "reported",
    title: "Reported, with no pass mark",
    label: "Reported",
    empty: "No results in this group.",
  },
];

// Plain explanations, with no numbers, for a check that ended with this status.
// If the status changes, the explanation disappears instead of becoming wrong.
const MEANING = {
  speed: { fail: "Healthy signals travel more slowly here than in the published measurements, so do not rely on this model for timing." },
  rescue_by_cooling: { pass: "Every damaged nerve we tested that failed when hot worked again when cool. With one uncertain setting changed, the most damaged nerves stayed blocked." },
  kblock: { pass: "Blocking potassium channels let the damaged nerve get hotter before it failed with our main settings. How much it helps, and with some node settings whether it helps at all, depends on uncertain inputs." },
  even: { reported: "Where the myelin is lost matters. The same loss spread evenly did not stop the signal in the range of the map. Only very severe even loss stopped it, and warming then made failure slightly easier, not harder." },
  thin: { fail: "The pattern held for most fiber sizes but not the thinnest one. Thinner fibers also failed at much higher temperatures, so our main result applies to a thick fiber." },
  converge: { pass: "Calculating in finer steps barely changed the answer." },
};

const LIMITS = [
  "It models one nerve fiber, not a whole nerve, an eye or a person.",
  "It cannot tell anyone their safe temperature. Symptoms can worsen quickly and severely with warming. A person may need support to prevent drowning in a hot bath, and one fatal scalding in a hot bath has been reported [6].",
  "Its potassium-channel setting is a share of channels blocked, not a drug dose.",
  "It does not include inflammation or repeated signals.",
];

const PUBLISHED = [
  {
    title: "Published work behind the main idea",
    findings: [
      {
        text: "In rats, warming by 0.5 °C reversibly blocked signals at some segments of damaged nerve fibers.",
        limit: "This was an animal experiment. Less damaged segments sped up instead.",
        ref: 4,
        source: "Rasminsky 1973",
        url: "https://doi.org/10.1001/archneur.1973.00490230023001",
      },
      {
        text: "In an earlier computer model, the temperature that blocked signals depended steeply on how much myelin was lost.",
        limit: "This was a simulation, not a measurement.",
        ref: 8,
        source: "Schauf and Davis 1974",
        url: "https://doi.org/10.1136/jnnp.37.2.152",
      },
      {
        text: "In rat fibers, potassium-channel blockers raised the temperature at which most damaged fibers failed.",
        limit: "Most fibers, not all. The experiment used laboratory concentrations.",
        ref: 12,
        source: "Bostock and colleagues 1981",
        url: "https://doi.org/10.1113/jphysiol.1981.sp013666",
      },
    ],
  },
  {
    title: "Published work that limits our story",
    findings: [
      {
        text: "At clinical doses, the potassium-channel blocker 4-AP did not consistently restore signals in damaged rat fibers.",
        limit: "Our potassium slider does not explain how the drug helps people.",
        ref: 13,
        source: "Smith and colleagues 2000",
        url: "https://doi.org/10.1093/brain/123.1.171",
      },
      {
        text: "In another computer model, with myelin spread evenly, warming helped signals get through when myelin loss was more severe.",
        limit: "Our model did not reproduce this: with evenly spread damage, warming made failure slightly easier.",
        ref: 11,
        source: "Zlochiver 2010",
        url: "https://doi.org/10.1007/s00422-009-0361-2",
      },
      {
        text: "Researchers disagree about which heat effect matters most. This review points mainly to sodium channels shutting off faster.",
        limit: "Other studies point to potassium channels [5, 9]. Our model cannot settle this.",
        ref: 6,
        source: "Smith 1994",
        url: "https://doi.org/10.1038/eye.1994.51",
      },
    ],
  },
];

export const LEAD =
  "A model about living with MS should show where it falls short. Every check is listed here, including the ones it failed.";
export const LOADING_TEXT = "Loading results…";
export const ERROR_TEXT =
  "We couldn\u2019t load the model\u2019s checks. Try again. If that doesn\u2019t help, check your connection.";

// The drawn mark beside each status word: tick = Pass, cross = Fail, bar = Reported (no pass mark).
// All three are the same stroke icon in the same box (evidence.css sets one size and weight), and
// each only repeats the word next to it. A ring is not used: on this page a ring means "not done yet".
const BAR =
  '<svg viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="1.75" ' +
  'stroke-linecap="round" aria-hidden="true" focusable="false" class="icon icon-bar"><path d="M5 12h14"/></svg>';
const MARK = { pass: () => iconHTML("check"), fail: () => iconHTML("x"), reported: () => BAR };

// The document to build in: the mounted element's own, so tests can pass a stand-in element.
let doc = typeof document === "undefined" ? null : document;

function el(tag, className, text) {
  const node = doc.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function mark(status) {
  const node = el("span", "evidence-mark");
  node.setAttribute("aria-hidden", "true");
  node.innerHTML = MARK[status]();
  return node;
}

/** The status word with its mark in front. The word is always there; the mark is decoration. */
function statusWord(tag, className, group, text = group.label) {
  const node = el(tag, className);
  node.append(mark(group.status), el("span", "evidence-word", text));
  return node;
}

// Returns the checks, or throws if the file does not follow the data contract.
// An unknown status must not vanish from the page, so it is an error.
export function readChecks(data) {
  if (!data || !Array.isArray(data.checks)) {
    throw new Error("checks.json has no list of checks");
  }
  const known = GROUPS.map((group) => group.status);
  for (const check of data.checks) {
    if (!check || !known.includes(check.status)) {
      throw new Error(`checks.json has an unknown status: ${check && check.status}`);
    }
  }
  return data.checks;
}

export function summarize(checks) {
  if (checks.length === 0) return "No checks have been run yet.";
  const count = (status) => checks.filter((check) => check.status === status).length;
  const noun = checks.length === 1 ? "check" : "checks";
  return (
    `${checks.length} ${noun}: ${count("pass")} passed, ` +
    `${count("fail")} failed, ${count("reported")} reported with no pass mark.`
  );
}

function renderCheck(check, group) {
  const item = el("li", `evidence-check evidence-check--${group.status}`);
  const heading = el("h4", "evidence-check__title", check.title);
  item.append(statusWord("p", "evidence-check__status", group), heading);

  const meaning = MEANING[check.id]?.[check.status];
  if (meaning) item.append(el("p", "evidence-check__finding", meaning));

  const facts = el("dl", "evidence-check__facts");
  const rows = [
    ["Expected", check.expectation],
    ["Model result", check.result],
    ["Evidence", check.evidence],
  ];
  for (const [term, value] of rows) {
    const missing = value === undefined || value === null || value === "";
    facts.append(el("dt", "", term), el("dd", "", missing ? "Not given" : String(value)));
  }
  if (meaning) {
    const details = el("details", "evidence-check__details");
    // Each disclosure gets its own name ("Technical details: <check title>"); the title part is for
    // screen readers only, since the card's heading already shows it.
    const summary = el("summary", "", "Technical details");
    summary.append(el("span", "evidence-check__details-name", `: ${check.title}`));
    details.append(summary, facts);
    item.append(details);
  } else {
    item.append(facts);
  }
  return item;
}

function renderGroup(group, checks) {
  const section = el("section", `evidence-group evidence-group--${group.status}`);
  section.id = `evidence-${group.status}`;
  section.append(el("h3", "evidence-group__title", group.title));
  const matching = checks.filter((check) => check.status === group.status);
  if (matching.length === 0) {
    section.append(el("p", "evidence-group__empty", group.empty));
    return section;
  }
  const list = el("ul", "evidence-list");
  list.append(...matching.map((check) => renderCheck(check, group)));
  section.append(list);
  return section;
}

function renderPublished({ title, findings }) {
  const section = el("section", "evidence-group");
  section.append(el("h3", "evidence-group__title", title));
  const list = el("ul", "evidence-list");
  for (const finding of findings) {
    const item = el("li", "evidence-check evidence-check--published");
    const link = el("a", "", `${finding.source} [${finding.ref}]`);
    link.href = finding.url;
    const source = el("p", "evidence-check__source", "Source: ");
    source.append(link);
    item.append(el("p", "evidence-check__finding", finding.text), el("p", "", finding.limit), source);
    list.append(item);
  }
  section.append(list);
  return section;
}

// One tally per group, each a link to that group. Same box, size and weight for all three, in the
// order the groups are shown. The sentence above gives the same counts in words.
function renderTally(checks) {
  const nav = el("nav", "evidence-tally");
  nav.setAttribute("aria-label", "Jump to a group of checks");
  const list = el("ul", "evidence-tally__list");
  for (const group of GROUPS) {
    const n = checks.filter((check) => check.status === group.status).length;
    const link = el("a", `evidence-tally__link evidence-tally__link--${group.status}`);
    link.href = `#evidence-${group.status}`;
    link.append(el("span", "evidence-tally__count", String(n)), statusWord("span", "evidence-tally__label", group));
    const item = el("li", "evidence-tally__item");
    item.append(link);
    list.append(item);
  }
  nav.append(list);
  return nav;
}

function renderLimits() {
  const section = el("section", "evidence-group evidence-group--limits");
  section.append(el("h3", "evidence-group__title", "What the model cannot tell you"));
  const list = el("ul", "evidence-limits");
  list.append(...LIMITS.map((text) => el("li", "", text)));
  section.append(list);
  return section;
}

// The checks are fixed results, so this panel does not depend on the sliders
// and leaves the store alone.
export async function mount(element, _store) {
  doc = element.ownerDocument || doc;
  const body = el("div", "evidence__body");
  // No live region while loading: this text is set once and never changes. Only a failed load is an alert.
  const status = el("p", "evidence__summary", LOADING_TEXT);
  // Built once and kept in every state: what the model cannot tell you never waits on the data.
  const limits = renderLimits();
  const published = PUBLISHED.map(renderPublished);
  const retry = el("button", "ch-button evidence__retry", "Try again");
  retry.type = "button";
  element.classList.add("evidence");
  element.replaceChildren(
    el("h2", "evidence__title", "What the model gets right, and what it does not"),
    el("p", "evidence__lead", LEAD),
    body,
  );

  // Order: count line, what the model cannot tell you, Fail, Pass, Reported, published work.
  async function load() {
    status.removeAttribute("role");
    status.textContent = LOADING_TEXT;
    body.replaceChildren(status, limits, ...published);
    try {
      const data = await getJSON(CHECKS_URL);
      const checks = readChecks(data);
      const groups = checks.length ? GROUPS.map((group) => renderGroup(group, checks)) : [];
      const head = [];
      if (data.meta && data.meta.fixture) {
        head.push(el("p", "sample-label", "Sample data. These numbers are made up for testing and are not results."));
      }
      status.textContent = summarize(checks);
      head.push(status);
      if (checks.length) head.push(renderTally(checks));
      body.replaceChildren(...head, limits, ...groups, ...published);
    } catch (error) {
      console.error("Evidence panel:", error);
      status.setAttribute("role", "alert");
      status.textContent = ERROR_TEXT;
      body.replaceChildren(status, retry, limits, ...published);
    }
  }
  retry.addEventListener("click", async () => {
    await load();
    // Rebuilding the body drops focus. Put it back on the button if the load failed again, or on
    // the count line once the button is gone, so keyboard users stay in the section.
    const target = body.children && [...body.children].includes(retry) ? retry : status;
    if (target === status) status.setAttribute("tabindex", "-1");
    if (typeof target.focus === "function") target.focus();
  });
  await load();
}
