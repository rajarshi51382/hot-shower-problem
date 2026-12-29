# QA: phone, laptop and accessibility (T13)

Status: **preliminary**. The final pass runs after T12 assembles the site with real data.

## Automated browser checks

    node tests/e2e/run.mjs                  # whole page; fails on any console error
    node tests/e2e/run.mjs --allow-missing  # while some components are not written yet

Needs Chrome or Edge on macOS, Windows or Linux (or set `CHROME=/path/to/browser`); no npm packages. Before testing anything it checks that the home page returned 200 and has the site title and the expected sections, and stops with a failure otherwise. Checks that cannot run (for example, no map on the page yet) are printed as SKIP, not counted as passes. The script serves `web/` itself and runs at 360 × 740 (phone, touch) and 1280 × 800 (laptop). Screenshots and `results.json` go to a temp folder printed at the end.

| Check | How |
|---|---|
| No sideways scrolling | `scrollWidth` is no wider than the viewport |
| No console errors | exceptions and `console.error` while loading |
| Sample-data label | visible whenever any data file has `meta.fixture: true` |
| One `h1` | components start at `h2` |
| Every Tab stop is reachable | Tab through the page; each radio group counts once |
| Visible focus ring | outline or box-shadow on each focused element |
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
| 2026-12-29 | T8, T9, T17 branches on the T1 page, sample data | Headless Chrome 360 px (touch) and 1280 px, macOS | 15/15 automated checks pass |
| 2026-12-29 | main + PR #3 + unpushed T7 (rajarshi51382) | Edge, Windows | 15/15 after the path fix | Found the Windows 404 / false-pass bug fixed in this PR. | Story, primer, controls, nerve and evidence not written yet (run with `--allow-missing`). Not yet on a real phone. |
| 2026-12-29 | `integration` 639afb8: main + T7, #9, #11, #3, #5, #6, #8, #10, #7, #4, #12, layout and theme; sample data | Headless Chrome 360 px (touch) and 1280 px, macOS | 15/15 automated checks pass **without** `--allow-missing`; 65 web tests; check-site 26/27 | Only failure: evidence.js not built (T18). Keyboard walk-through of the story (Enter/Space, focus kept on Next). Accessibility-tree pass: no unnamed controls, no duplicate ids, nothing focusable under aria-hidden, no HTML text below AA contrast; "Which heat effect?" was not a heading (fixed in #12). Not yet on a real phone or with a real screen reader. |
