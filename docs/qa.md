# QA: phone, laptop and accessibility (T13)

Status: **preliminary**. The final pass runs after T12 assembles the site with real data.

## Automated browser checks

    node tests/e2e/run.mjs                  # whole page; fails on any console error
    node tests/e2e/run.mjs --allow-missing  # while some components are not written yet

Needs Google Chrome (or set `CHROME=/path/to/chrome`); no npm packages. The script serves `web/` itself and runs at 360 × 740 (phone, touch) and 1280 × 800 (laptop). Screenshots and `results.json` go to a temp folder printed at the end.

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

Unit tests for components: `node --test tests/web/`.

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
| 2026-12-29 | T8, T9, T17 branches on the T1 page, sample data | Headless Chrome 360 px (touch) and 1280 px | 15/15 automated checks pass | Story, primer, controls, nerve and evidence not written yet (run with `--allow-missing`). Not yet on a real phone. |
