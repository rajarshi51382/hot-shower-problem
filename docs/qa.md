# QA: phone, laptop and accessibility (T13)

Status: **final pass done on main 28373e7** (real data, model-11d197d4), in headless Chrome only. See the last row of the results log, and "Not tested" below.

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
| Nothing from other sites | no request leaves the site's own origin (fonts, CDNs, analytics) |
| SVG only | no PNG, JPEG or WebP, loaded directly or as a CSS background |
| No text left invisible | every piece of text is readable (opacity 0.2 or more) at some scroll position |
| Text contrast | WCAG AA (4.5:1, or 3:1 for large text) against what is really under the text; text over a canvas, image or gradient is counted, not failed |
| Text size | no visible text under 12 px, chart labels included |
| 320 px reflow | no sideways scrolling at 320 px (phone) |
| Outcomes in words | warming the nerve until it fails changes the nerve result and map status to "fails"/"stops"; the map legend names both outcomes |
| Reduced motion, scrolling | no fixed or sticky box with text taller than 40% of the screen, no CSS or script smooth scrolling |

Test another copy of the site with `node tests/e2e/run.mjs --web <folder>` (e.g. a revamp worktree) or `--url <url>`.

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
| 2026-12-29 | `merge-site-pass`: main ac7ee0d with the fixes and tests of the site fix pass (fff8ce6); real model data | Headless browser 360 px (touch) and 1280 px, Windows 11 | 36/36 automated checks pass without `--allow-missing` (again after merging main 959ff21 and 9fd958c) | New checks: no section broken, every section built, section links. Not yet checked on a real phone or laptop. |
| 2026-12-29 | **main 28373e7** (final data, evidence panel, round-3 fixes, methods, references) | Headless Chrome 159 on macOS, Node 24: 320 px, 360 px (touch, 2x) and 1280 px | **All pass.** 141/141 web tests; 30/30 browser checks; check-site 34/34; check-final-data 14/14 (0 of 4,725 outcomes changed) | No sideways scroll at 320 or 360 px (scrollWidth equals viewport width). Keyboard: every Tab stop reachable, visible focus ring on each, radio groups count once (browser checks). Reduced motion: no transition or animation over 0.01 s, no scroll pinning or smooth scrolling. Walk-through by script at 1280 px: hero 37/38 °C toggle; challenge 1 lock-in reveal, part 2, solved at 13% with 37 °C arriving and 38 °C failing; bottom dock shows status and ±1 buttons. First-load weight: 34 files, 613 KB raw, about 137 KB gzipped (HTML, all CSS and JS, map, index, checks, sensitivity, and the two traces the first view needs). Only open gap: the About page placeholder "[other AI tools to be confirmed]" and two draft labels, waiting on Raj. |

## Not tested

Said plainly so no one assumes otherwise:

- **No real phone.** Phone results come from headless Chrome emulating a 360 px touch screen, not from an actual iPhone or Android device, so real Safari behaviour, real touch scrolling and real device speed are untested.
- **No real screen reader.** Accessibility was checked through the accessibility tree, live-region text and keyboard checks in scripts, not with VoiceOver, NVDA or JAWS.
- **No Windows high-contrast mode** on a real machine; forced-colors styles exist but were only read, not seen in Windows.
- **Browsers:** Chrome only in this pass (Edge on Windows was tested on an earlier build). Firefox and Safari were not run.
- **No person** has used this final build for this pass; the 20 reviews behind the round-3 and round-4 fixes were AI reviews, not people.

## Revamp ("Plate 13") merged with main 9fd958c — 2026-12-29

Branch `revamp`: the Plate 13 look merged with main 9fd958c (round-3 and round-4 work). Main's markup, text, scripts, tests and data are kept; the revamp supplies the look and the drawn opening figure. Everything below was run on Windows with headless Edge only.

**One hero.** The header holds main's hero demo unchanged (eyebrow, hook, qualifier, caption, the 37 / 38 °C buttons, eye chart, note, live line, "Step into the shower"), run by `story.js` as on main. The figure beside it is the plate (`js/plate.js`, `js/plate-draw.js`), drawn from the stored voltages; it follows those same two buttons. Once the plate is drawn, the demo's small pulse strip and its key ("Blue: myelin wrapping…") are not displayed, because the plate is the figure and no part of it is blue. If the plate cannot be drawn they stay, and the demo works as on main. On screens where the whole sheet fits (1280 × 800 does), scrolling the pinned sheet crosses from 37 to 38 °C and presses the matching button, so the buttons, eye chart and live sentence stay in step.

| Run | Result |
|---|---|
| `node --test "tests/web/*.test.mjs"` | 162 of 162 pass, 0 skipped |
| `node tests/e2e/run.mjs` | 30 of 30 pass (16 at phone 360 × 740 with the 320 px check, 14 at laptop 1280 × 800); Tab reached 55 of 55 controls at both sizes. Run twice after the merge, 30 of 30 both times |
| `node scripts/check-final-data.mjs` | 14 passed, 0 skipped; 0 of 4725 outcomes changed. Prints one TODO: `about.html` still has "[other AI tools to be confirmed]" |
| `node scripts/check-site.mjs --self-test` | 36 of 36 pass |
| Screenshots by eye | 1280 × 800 and 360 × 740: top at 37 and 38 °C, the pinned sheet at five scroll positions, every section closed and with details open, challenge 1 solved ("What you found"), closing section, about page |

Known and accepted:

- **Scroll does not drive the opening sheet on phones.** At 360 × 740 the sheet does not fit one screen, so it is not pinned; the two buttons change it, and nothing stays fixed or sticky after the header.
- At 360 × 740 the outcome sentence is above the fold and the two buttons end at 739 px, just inside it.
- When scrolling crosses the cut, the live region speaks the new outcome (main's button handler does it); on main it spoke on button presses only.
- The demo's strip and key are hidden while the plate is shown (see above). The key's wording is unchanged in the HTML.
- In "How sure are we?" the "our main settings" line is heavy ink and the picked case is dashed ink (red on main). No copy names those colours.
- Under 1100 px the nerve section keeps an ink rule under the controls pane.

Not tested: a real phone or tablet, any screen reader, Safari, Firefox, forced colours (styles written, not seen), print, 200% text zoom, JavaScript off, and the plate-failed fallback (strip and key shown) in a browser.
