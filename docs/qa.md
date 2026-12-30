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

## Revamp ("Plate 13") — 2026-12-29

Branch `revamp` on main a0029e4, real (final) data, uncommitted worktree. Everything below was run on Windows with headless Edge only.

What changed: a new look for every section, and a new opening sheet (`css/plate.css`, `js/plate.js`, `js/plate-draw.js`, `js/playhead.js`) in place of the old hero. No existing script, `store.js`, `main.js` or data file was edited. The cinematic-ui kit was read for reference only: nothing from it is vendored, there is no `web/vendor/`, and the scroll pin is our own `playhead.js`.

| Run | Result |
|---|---|
| `node --test "tests/web/*.test.mjs"` | 125 of 125 pass, 0 skipped (109 on main, plus 16 new in `plate.test.mjs`). One earlier run hung in `nerve.test.mjs` (headless browser never answered) and was stopped; the rerun passed |
| `node tests/e2e/run.mjs` | 30 of 30 pass: 16 at phone 360 × 740 (touch, with the 320 px check), 14 at laptop 1280 × 800; Tab reached 51 of 51 controls at both sizes |
| `node scripts/check-final-data.mjs` | 14 passed, 0 skipped; 0 of 4725 outcomes changed since origin/main. Prints one TODO: `about.html` still has "[other AI tools to be confirmed]" |
| `node scripts/check-site.mjs --self-test` | 36 of 36 pass |
| Screenshots by eye | Home page at 1280 × 800 and 360 × 740: top at 37 and 38 °C, scroll through the pinned sheet, every section closed and with all details open |

Fixed after the review pass: sections that had lost their top gap (Challenges, Which heat effect?, How sure are we?); the controls pane cut off its "Now …" line at 1280 × 800; the dark outcome bar was 606 px wide on laptops; "Node" broke mid-word in the node table at 360 px; the "voltage ↑ 100 mV" label sat on row 1's line on phones and row 1's spike touched the top of the sheet; scrolling did not end the opening sweep on phones; the ring animated on a backward scroll across the cut; "Nerve temperature" was hidden from screen readers under 900 px (now visually hidden only); the `window.__reel` test hook was removed.

Known and accepted:

- **Scroll does not drive the opening sheet on phones.** The pinned sheet must fit one screen; at 360 × 740, 390 × 844 and 412 × 915 it does not, so the sheet is not pinned and the button ("Warm the nerve by one degree") is the only way to change it. The pin works at 1280 × 800, 1280 × 620, 1024 × 768 and 768 × 1024. Under reduced motion there is no pin and no sweep at any size.
- Pressing the hero button and then scrolling on keeps the reader's choice: the sheet stays on what the button chose.
- On laptops shorter than about 795 px the sticky controls pane scrolls inside itself.
- The hero no longer has the eyebrow "Interactive model · Multiple sclerosis" or the "Step into the shower" link; multiple sclerosis is first named in story step 1.
- In "How sure are we?" the "our main settings" line is heavy ink and the picked case is dashed ink (they were told apart by red before). No copy names those colours.

Not tested: a real phone or tablet, any screen reader, Safari, Firefox, forced colours, print, 200% text zoom, JavaScript turned off. `about.html` is not covered by the e2e script; it was looked at by hand at 320, 360 and 1280 px before the fix pass and not again after it (it was not changed in the fix pass).
