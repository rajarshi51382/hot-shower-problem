# QA: phone, laptop and accessibility (T13)

Status: **preliminary**. The assembled site has been checked in headless browsers only (see the log). The final pass, on the final data and on a real phone and laptop, is still to do.

## Automated browser checks

    node tests/e2e/run.mjs                  # the release check: every section must be built
    node tests/e2e/run.mjs --allow-missing  # while some components are not written yet

Needs Node 22 or newer and Chrome or Edge on macOS, Windows or Linux (or set `CHROME=/path/to/browser`); no npm packages. Before testing anything it checks that the home page returned 200 and has the site title and the expected sections, and stops with a failure otherwise. Checks that cannot run (for example, no map on the page yet) are printed as SKIP, not counted as passes. The script serves `web/` itself and runs at 360 × 740 (phone, touch) and 1280 × 800 (laptop), on the home page and on `about.html`. It waits until the page has finished loading (up to 30 s) instead of a fixed time. Screenshots and `results.json` go to a temp folder printed at the end. Several runs can go at the same time: each starts its own browser on its own port.

`--allow-missing` changes one thing only: a section whose component file does not exist yet is a SKIP. A component that exists but throws, or has a syntax error, fails with or without the flag.

| Check | How |
|---|---|
| No section is broken | no section shows "This part of the page didn't load" |
| Every section is built | no section in `main` is hidden or empty |
| No sideways scrolling | `scrollWidth` is no wider than the viewport, also at 320 px |
| No console errors | exceptions, `console.error` and failed requests while loading |
| Sample-data label | visible whenever any data file has `meta.fixture: true` |
| One `h1` | components start at `h2` |
| Every Tab stop is reachable | Tab through the page; each radio group counts once |
| Visible focus ring | outline or box-shadow on each focused element |
| Nothing from other sites, SVG only | every request stays on the site; no photos or generated images |
| Text is readable | no text left invisible after scrolling, contrast meets WCAG AA, nothing under 12 px |
| Outcomes in words | warming until the nerve fails changes the words, not only the colour |
| Section links | `index.html#sensitivity` opens at that section |
| Reduced motion | with `prefers-reduced-motion: reduce`, no transition or animation over 0.01 s |
| Touch scroll over the map | a vertical swipe on the map scrolls the page (phone) |

Unit tests for components: `node --test "tests/web/*.test.mjs"`.

## Manual checks on real devices

Do these on **one phone** and **one laptop** (Done means). Record the device, browser and result below.

- [ ] Page loads with no blank sections; the sample-data banner is gone once real data is in.
- [ ] Sliders, map, heat-effect switch and challenges all change the same nerve (one shared state).
- [ ] The nerve animation and the map agree: same "arrives" / "fails" for a few slider positions, including one exactly at a failure temperature.
- [ ] Tap and sideways drag on the map move the point; a vertical swipe scrolls the page.
- [ ] Text is readable without zooming at phone size; nothing overlaps.
- [ ] Keyboard only (laptop): reach and use every control; focus is always visible.
- [ ] Screen reader spot check (VoiceOver on macOS/iOS or NVDA): the map is announced as an interactive map with its key instructions; one slider move is announced once, by the nerve panel.
- [ ] Reduced motion turned on in the OS: the animation is static or minimal.
- [ ] Safety statement, limits, references and AI disclosure are visible.

## Results log

| Date | Build | Device / browser | Result | Notes |
|---|---|---|---|---|
| 2026-12-29 | T8, T9, T17 branches on the T1 page, sample data | Headless Chrome 360 px (touch) and 1280 px, macOS | 15/15 automated checks pass | |
| 2026-12-29 | main + PR #3 + unpushed T7 (rajarshi51382) | Edge, Windows | 15/15 after the path fix | Found the Windows 404 / false-pass bug fixed in this PR. Story, primer, controls, nerve and evidence not written yet (run with `--allow-missing`). Not yet on a real phone. |
| 2026-12-29 | `integration` 639afb8: main + T7, #9, #11, #3, #5, #6, #8, #10, #7, #4, #12, layout and theme; sample data | Headless Chrome 360 px (touch) and 1280 px, macOS | 15/15 automated checks pass **without** `--allow-missing`; 65 web tests; check-site 26/27 | Only failure: evidence.js not built (T18). Keyboard walk-through of the story (Enter/Space, focus kept on Next). Accessibility-tree pass: no unnamed controls, no duplicate ids, nothing focusable under aria-hidden, no HTML text below AA contrast; "Which heat effect?" was not a heading (fixed in #12). Not yet on a real phone or with a real screen reader. |
| 2026-12-29 | working tree after the tooling fixes; real model data, still marked provisional | Headless Chrome 360 px (touch) and 1280 px, Windows 11 | With `--allow-missing`: 29/29 automated checks pass, 2 skipped (evidence section not built). Without it: 27/31. 129 web tests pass; check-site 26/27 | The browser check now also covers `about.html`, fails on a missing or broken component and waits for the page to finish loading, so the counts differ from the rows above. Without `--allow-missing` the 4 failures are all the missing `web/js/evidence.js`. Not yet on a real phone or with a real screen reader. |
| 2026-12-29 | `merge-site-pass`: main ac7ee0d with the fixes and tests of the site fix pass (fff8ce6); real model data | Headless browser 360 px (touch) and 1280 px, Windows 11 | 36/36 automated checks pass without `--allow-missing` | New checks: no section broken, every section built, section links. Not yet checked on a real phone or laptop. |
