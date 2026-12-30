# Model results: headline numbers and how to reproduce them

For the methods report and the evidence panel. Every model number here was copied from one of these
files, or is a difference or count worked out from them. Proposal numbers are from the proposal.

| Short name | File | Written by |
|---|---|---|
| map | `web/data/failure_map.json` | `python -m hotshower.export` |
| checks | `hotshower/checks/results.json` (identical copy: `web/data/checks.json`) | `python -m hotshower.checks` |
| sensitivity | `hotshower/sensitivity/results.json` (identical copy: `web/data/sensitivity.json`) | `python -m hotshower.sensitivity` |
| NOTES | `hotshower/model/NOTES.md` | by hand; its tables are printed by `python -m hotshower.model.studies <name>` |

- **Version.** The map, checks and sensitivity files all carry `fixture: false` and
  `model_version: "model-11d197d4"`. Checks were generated 2026-12-29 21:53 UTC (rerun after the even-damage check was corrected; the other five results did not change), sensitivity 21:09 UTC.
- **The map is still marked provisional.** `meta.provisional` is `true`, with the reason "A separate
  check of the model's parameters against their sources is not finished."
- **Commands.** Run from the project folder with the project's Python (`.venv/Scripts/python.exe`, or
  `uv run python`). `python -m hotshower.export --results-only` copies the checks and sensitivity
  results into `web/data` without re-running the model.
- **Not re-run for this document.** The numbers were read from the files; the commands were not run
  again here.
- **Windows.** The sensitivity file contains non-ASCII text. Open it with `encoding="utf-8"`.

**How to state any of this.** These are results of one simplified, deterministic model fiber. The
proposal's numbers were preliminary targets. Nothing was adjusted to match them (NOTES, "Free choices").
The exact temperatures are not findings: changing one uncertain setting moves the failure temperature
at 12% loss between 31.7 and 44.4 C in the sensitivity file.

## 1. The failure line

"Loss" is the percentage of each of three neighboring segments (7-8, 8-9, 9-10) stripped of myelin,
half from each end. "Block" is the share of potassium channels blocked on exposed membrane only.

Failure temperature in C, heat acting on everything (map, `curves`, `mechanism: "all"`):

| Loss | No block | 25% block | 50% block | Gain, 25% | Gain, 50% |
|---|---|---|---|---|---|
| 0-5% | conducts to 45 | conducts to 45 | conducts to 45 | | |
| 6% | 43.860 | 44.645 | conducts to 45 | +0.785 | |
| 7% | 42.579 | 43.385 | 44.510 | +0.806 | +1.931 |
| 8% | 41.476 | 42.298 | 43.457 | +0.822 | +1.981 |
| 9% | 40.510 | 41.346 | 42.535 | +0.836 | +2.025 |
| 10% | 39.656 | 40.503 | 41.718 | +0.847 | +2.062 |
| 11% | 38.892 | 39.749 | 40.989 | +0.857 | +2.097 |
| 12% | 38.206 | 39.072 | 40.334 | +0.866 | +2.128 |
| 13% | 37.587 | 38.461 | 39.746 | +0.874 | +2.159 |
| 14% | 37.027 | 37.908 | 39.217 | +0.881 | +2.190 |
| 15% | 36.519 | 37.407 | 38.744 | +0.888 | +2.225 |
| 16% | 36.059 | 36.954 | 38.324 | +0.895 | +2.265 |
| 17% | 35.643 | 36.546 | 37.959 | +0.903 | +2.316 |
| 18% | 35.268 | 36.181 | 37.674 | +0.913 | +2.406 |
| 19% | 34.933 | 35.856 | 37.501 | +0.923 | +2.568 |
| 20% | 34.635 | 35.572 | 37.469 | +0.937 | +2.834 |

- **Reproduce:** `python -m hotshower.export` (full export, slow), or
  `python -m hotshower.model.studies results` for the 8, 10, 12, 14, 16 and 20% rows.
- **Definition** (map, `meta.failure_temp_definition`): the lowest failing temperature found by
  stepping up from 33 C in 0.02 C steps until a run fails, then halving to 0.001 C. A failing range
  narrower than 0.02 C can be missed.
- **Range searched:** 33 to 45 C. "Conducts to 45" means no failure was found in that range.
- **Arrival** (NOTES): node 15 rises 50 mV above rest within 12 ms after one stimulus.
- **The line falls with loss** at every step in all three columns.
- **The 50% column at 18-20% loss is uncertain by about 0.6 C** (NOTES, "Known quirks"): there the
  signal can fail, conduct again over a narrow range, and fail again. One such cell is in the map: at
  18% loss, 50% block and 38.5 C the signal arrives although the failure temperature is 37.674 C.
- **Rounding:** the sensitivity file reports the middle of its last search bracket, so its value for
  the same nerve can be 0.001 C lower than the map's (38.206 in both at 12%; 41.475 against 41.476
  at 8%).

### Single heat mechanisms

Failure temperature in C at 12% loss (map, `mechanism` `na_inactivation` and `k_channels`):

| Heat acts on | No block | 25% block | 50% block |
|---|---|---|---|
| Everything | 38.206 | 39.072 | 40.334 |
| Sodium closing only | 39.934 | 41.645 | 42.654 |
| Potassium channels only | 38.990 | 40.615 | 43.545 |

- **Do not present the ranking of the two mechanisms as a finding** (NOTES, "Known quirks"). At 12%
  potassium-only heating blocks sooner; at 8% the two are nearly equal (45.3 against 45.1 in NOTES,
  outside the map's range); with another geometry the order reverses.
- In the single-mechanism runs everything else stays at its 37 C value, so above about 14% loss, where
  the fiber already fails at 37 C, these numbers describe cooling, not heating.
- With sodium closing only and no block, 18-20% loss already fails at 33 C (`status: fails_at_min`).

## 2. The one-degree window

Which nerves arrive at 37 C and fail at 38 C? From the map's `arrives` grid (one direct run per cell,
whole-percent losses, heat on everything):

| Block | Losses that arrive at 37.0 C and fail at 38.0 C |
|---|---|
| None | 13%, 14% |
| 25% | 14%, 15% |
| 50% | 17%, 18%, 19%, 20% |

- **Story nerve:** 13% loss, no block. It arrives at 37 C and fails at 37.587 C, 0.587 C above 37.
- 14% loss fails at 37.027 C, only 0.027 C above 37.
- 12% loss still arrives at 38.0 C and fails at 38.206 C. This is the proposal's Figure 1 case, and it
  does not fail at 38 C in this model (see section 8).
- Between whole percentages, NOTES gives 12.3 to 14.0% as the losses that conduct at 37 C but fail by
  38 C (`python -m hotshower.model.studies results`).
- **Reproduce:** `node scripts/check-final-data.mjs` prints the story nerve and this list; the grid
  itself comes from `python -m hotshower.export`.

## 3. Release checks

`python -m hotshower.checks` runs all six and writes the checks file (92 s when it was generated).
Counts in the file: 3 pass, 2 fail, 1 reported, none crashed. The pass rules below are the file's
`expectation` text, shortened.

| Check | Pass rule | Outcome | Reproduce |
|---|---|---|---|
| Healthy speed at 37 C | 69.0 to 85.5 m/s for a 15 um fiber | **Fail** | `python -m hotshower.checks.speed` |
| Rescue by cooling | At 8-20% loss, a fiber blocked at 42 C conducts at 30 C, switching once on the way down; an undamaged fiber conducts throughout | **Pass** | `python -m hotshower.checks.cooling` |
| Potassium block | At every whole-percent loss from 8 to 20%, 25% and 50% block each raise the failure temperature by at least 0.1 C and never stop a signal that arrives without block | **Pass**, in the main settings only | `python -m hotshower.checks.kblock` |
| Evenly spread damage | None: either direction is reported. Status is "reported" if four controls hold | **Reported** | `python -m hotshower.checks.even` |
| Thinner fiber | At every diameter the line falls with loss, flattens, and stays within 1 C of the 15 um line once both are lined up at 12% loss | **Fail** | `python -m hotshower.checks.thin` |
| Convergence | Halving the time step, doubling the spatial detail, or both, moves the failure temperature by less than 0.1 C at 8-20% loss, with 0% and 50% block | **Pass** | `python -m hotshower.checks.converge` |

### Healthy speed (fail)

- 57.7 m/s, or 3.85 m/s per um of fiber diameter. That is 16% below the bottom of the range.
- The range is 4.6 to 5.7 m/s per um, measured in cat nerve (Boyd & Kalu 1979). **Only the abstract of
  that paper was read**, as the checks file says.
- The proposal promised "normal speed" without a number. The model was not changed to pass.

### Rescue by cooling (pass)

- 7 of 7 loss values (8 to 20% in steps of 2) were rescued. The undamaged fiber conducted at every
  temperature.
- Warmest tested temperature that conducts: 8% 41.0 C, 10% 39.5, 12% 38.0, 14% 37.0, 16% 36.0,
  18% 35.0, 20% 34.5.
- 16, 18 and 20% loss are blocked at 37 C and conduct at 30 C.
- Outside the pass rule: with exposed capacitance 2 uF/cm2, 16, 18 and 20% are still blocked at
  30 C. With the potassium gate at n^2, none are.
- Each temperature is a separate run. The model contains no injury process, so "rescue" here only means
  that the cooler run conducts.

### Potassium block (pass, with a strong caveat)

- 25% block raises the failure temperature by 0.82 to 0.94 C, and 50% block by 1.98 to 2.83 C, over
  8 to 20% loss. Section 1 lists the gain at each loss.
- **The gain depends on the node settings and can vanish.** At 12% loss, gain with 25% / 50% block:

  | Setting | 25% | 50% |
  |---|---|---|
  | Main settings | +0.87 | +2.13 |
  | Node leak 0.0728 S/cm2 | +0.97 | +1.22 |
  | Node leak 0.130 S/cm2 | +0.00 | +0.00 |
  | Node sodium conductance 1.0 S/cm2 | +0.00 | +0.01 |
  | MRG 15 um geometry | +1.30 | +1.31 |

- The two leak values are those measured in the paper that supplies the sodium kinetics (NOTES), so
  the zero-gain case is not exotic. NOTES says: do not present the benefit as a firm finding.
- The model blocks a chosen share of channels on exposed membrane. It does not model a dose. Node
  channels are not blocked.
- Full table of gains by setting: `python -m hotshower.model.studies block_gain`.

### Evenly spread damage (reported)

Even damage removes x% of the myelin layers along the whole segment and exposes no membrane.

- **Equal amounts, 20-45 C:** paranodal damage fails at 41.48 C (8%), 38.21 (12%), 36.06 (16%) and
  34.63 (20%). The same amounts spread evenly, in the same three segments, in segments 2-14 or in all
  14, conduct to the top of the range.
- **Loss that first blocks, in %, from 21 to 45 C in steps of 3:**

  | Damage | 21 | 24 | 27 | 30 | 33 | 36 | 39 | 42 | 45 | Warming |
  |---|---|---|---|---|---|---|---|---|---|---|
  | Paranodal | >99 | >99 | 63.15 | 43.54 | 29.34 | 16.14 | 10.85 | 7.50 | 5.23 | hurts |
  | Even, three segments | 98.07 | 97.70 | 97.24 | 96.66 | 95.93 | 95.01 | 93.83 | 92.32 | 90.36 | hurts |
  | Even, segments 2-14 | 97.64 | 97.22 | 96.71 | 96.07 | 95.26 | 94.24 | 92.93 | 91.26 | 89.09 | hurts |
  | Even, all 14 segments | 78.99 | 81.92 | 84.30 | 86.25 | 87.83 | 89.13 | 90.19 | 91.04 | 89.07 | not judged |

- **What it says.** Warming hurts in every case that is judged: paranodal, even in three segments,
  and even in segments 2-14 (a uniformly thinned fiber except for the segment next to the stimulated
  node). In those blocked runs the signal starts and stops further along (furthest node fired: 6-8,
  8 and 10-11).
- **The all-14 row is a stimulus artifact, not conduction block.** In its blocked runs from 21 to
  42 C no node fired at all: the standard 5 nA, 0.05 ms stimulus did not start a signal, because the
  segment next to the stimulated node was itself thinned. Only at 45 C did a signal start (it stopped
  at node 11). An earlier version of this check judged that row and labelled it "mixed", which read as
  "warming helps a uniformly thinned fiber from 21 to 42 C". That reading is withdrawn. A reviewer's
  reruns with a 20, 40 or 80 nA stimulus (not part of the check, not rerun here) gave "hurts" for all
  14 segments, with numbers within 0.03 points of the segments 2-14 row.
- **The check was changed after its first run**, to add the segments 2-14 case and a fourth control (a
  signal starts in every blocked run that is judged). The rule, temperatures, margin and stimulus were
  not changed. The change is described at the top of `hotshower/checks/even.py`.
- The four controls held: healthy fiber conducts, paranodal damage fails with heat, arrival window
  long enough, a signal starts in every judged blocked run.
- The proposal's reference [11] (Zlochiver 2010) was cited from its abstract. This check does not
  reproduce that paper's model, so it neither confirms nor refutes it.
- NOTES (`studies even`) adds: 12-50% layer loss conducts to 60 C; 80, 90 and 95% fail at 53.8, 45.5
  and 36.0 C.

### Thinner fiber (fail)

The whole fiber is scaled down, segments included, so the same percentage strips a shorter length.

| Fiber diameter | Healthy speed at 37 C | Failure at 12% loss | Largest shape difference from 15 um |
|---|---|---|---|
| 15 um | 57.7 m/s | 38.21 C | 0 |
| 10 um | 38.5 m/s | 41.78 C | 0.04 C |
| 5 um | 19.2 m/s | 47.72 C | 0.14 C |
| 2 um | 7.7 m/s | 55.12 C | 0.56 C |
| 1 um | 3.9 m/s | 59.93 C | 1.25 C |

- **Rule not met at 1 um** (1.25 C against a limit of 1 C). The shape holds from 10 to 2 um.
- **Thin fibers fail later, not sooner, here.** At 5, 2 and 1 um no loss up to 20% fails at or below
  42 C, so those lines lie above any body temperature.
- This limits what the model says about thin fibers in the brain and optic nerve, which the proposal
  names as a limit. It is a result of how the lesion is scaled, not a claim about real thin fibers.

### Convergence (pass)

- Half the time step: largest shift -0.0006 C (20% loss, 50% block).
- Double the spatial detail: largest shift +0.0025 C (20% loss, no block). Both together: +0.0025 C.
- Each failure temperature is located to 0.001 C, so smaller shifts are not resolved.
- Defaults (NOTES): time step 1 us, 12 compartments per stripped end, 20 per myelinated stretch.
- A separate plain solver that shares no code with the model (`tests/model/test_separate_solver.py`)
  fails within 0.04 C of the same temperature in four cases (NOTES). This checks the arithmetic, not
  the biology.

## 4. Sensitivity

`python -m hotshower.sensitivity` (185 s when it was generated). No block in any case. Each case
changes one setting and finds the failure temperature at 8, 10, 12, 14, 16, 18 and 20% loss, searching
28 to 45 C.

- **Cases:** 50 unique, in four groups: mechanism 18, channels 7, passive 20, lesion 5. Three repeated
  copies were dropped (`meta.dropped_copies`), each with the same numbers as the one kept.
- **Direction:** more damage lowers the failure temperature in all 50 cases on the 2% grid
  (`more_damage_always_lowers_failure_temp_on_grid: true`). Nothing crashed and nothing disagreed.
- **Loss that gives failure at 37.5 C:** 13.2% in the main settings. This is a straight-line
  interpolation between the 2% steps; direct runs put the switch at 13.125%.
- **Range:** in the 43 cases where it can be read, it runs from 8.37% (exposed capacitance 1.5 uF/cm2)
  to 19.69% (half the potassium channels on exposed membrane).
- **The top end is approximate.** The 19.69% case is flagged: at 37.5 C its outcome changes three times
  as loss grows (near 19.025, 19.125 and 19.925%). The next highest value is 15.92% (Woo 2010
  coefficients). Half the sodium channels at the nodes (13.95%) is flagged for the same reason.
- **Seven cases have no value** because failure at 37.5 C lies outside the 8 to 20% tested:

  | Case | Why | Failure at 12% loss |
  |---|---|---|
  | Twice the sodium channels on exposed membrane | never falls to 37.5 C | 40.950 |
  | Exposed capacitance 0.5 uF/cm2 | never falls to 37.5 C | 44.312 |
  | Axial resistivity 35 ohm cm | never falls to 37.5 C | 44.426 |
  | One damaged segment | never falls to 37.5 C | 42.717 |
  | Exposed capacitance 2 uF/cm2 | already below 37.5 C at 8% | 31.986 |
  | Ten times the leak on exposed membrane | already below 37.5 C at 8% | 31.720 |
  | Axial resistivity 140 ohm cm | already below 37.5 C at 8% | 31.716 |

  So the true spread is wider than 8.37 to 19.69%. Say "between about 8% and 20% in 43 of 50 cases,
  and outside that range in 7".
- **These are test changes we chose, not measured error bars.**

### Which cases matter most

Main settings fail at 38.206 C at 12% loss. Shift at 12% loss, largest first:

| Case | Failure at 12% | Shift | Loss at 37.5 C |
|---|---|---|---|
| Axial resistivity 140 ohm cm (main: 70) | 31.716 | -6.49 | none |
| Ten times the leak on exposed membrane | 31.720 | -6.49 | none |
| Exposed capacitance 2 uF/cm2 (main: 1) | 31.986 | -6.22 | none |
| Axial resistivity 35 ohm cm | 44.426 | +6.22 | none |
| Exposed capacitance 0.5 uF/cm2 | 44.312 | +6.11 | none |
| One damaged segment (main: 3) | 42.717 | +4.51 | none |
| Exposed capacitance 1.5 uF/cm2 | 34.577 | -3.63 | 8.37% |
| Potassium gate power 2 (main: 4) | 34.743 | -3.46 | 8.66% |
| Axial resistivity 100 ohm cm | 34.887 | -3.32 | 8.78% |
| Twice the sodium channels on exposed membrane | 40.950 | +2.74 | none |
| Half the sodium channels on exposed membrane | 35.635 | -2.57 | 9.64% |
| Node leak 0.130 S/cm2 (main: 0.007) | 35.902 | -2.30 | 9.83% |
| Half the potassium channels on exposed membrane | 40.334 | +2.13 | 19.69% (flagged) |
| Twice the potassium channels on exposed membrane | 36.193 | -2.01 | 10.22% |
| Heat on sodium closing only | 39.933 | +1.73 | 13.70% |
| Woo 2010 coefficients | 39.679 | +1.47 | 15.92% |
| Node leak 0.0728 S/cm2 | 37.287 | -0.92 | 11.65% |
| Twice the leak on exposed membrane | 37.383 | -0.82 | 11.84% |
| Heat on potassium channels only | 38.989 | +0.78 | 13.53% |

- **What matters:** the properties of the exposed membrane (capacitance, leak, channel densities, gate
  power), the resistance inside the fiber, the node leak, and whether one segment or several are
  damaged. Exposed capacitance, exposed densities and gate power are assumptions (section 6).
- **What hardly matters:** the other 30 cases each move failure at 12% loss by less than 0.5 C. They
  include every heat factor (Q10) tested, node and myelin capacitance, myelin leak, node potassium
  density, and two, four or five damaged segments.
- **Heat factors:** at 12% loss the gate Q10 cases shift failure by at most 0.27 C (sodium closing
  1.8 instead of 2.9). The four conductance-factor cases (1.1 to 1.7) shift it by less than 0.005 C.
  Letting heat also lower the resistance inside the fiber shifts it by +0.38 C at 12% loss, and by
  +1.37 C at 8% and -0.77 C at 20%, so it steepens the line.
- "Half the potassium channels on exposed membrane" is the same nerve as 50% block, and gives the
  same numbers as the 50% column in section 1.
- The n^2 case (potassium gate power 2) must be shown wherever sensitivity is shown (NOTES).

Further one-at-a-time changes that are not in the sensitivity file are tabulated in NOTES
(`python -m hotshower.model.studies variants`), including geometry: segment length 1000 um gives
45.42 C at 12% loss, and the whole fiber scaled to 2 um gives 55.12 C.

## 5. Other results worth a sentence

All from NOTES, "Known quirks".

- **Echo spikes** (`studies echoes`): one signal is sent, but near failure the nodes before the damage
  can fire two or three times. This happens in 305 of 1,350 runs on the 0-20% loss, 33-45 C grid.
  Node 15 never fires twice.
- **Conduction can return in a narrow band** (`studies bands`, over ten minutes): seen at 27-29% loss
  with no block, 23.75-28.5% with 25% block and 17.75-19.25% with 50% block. Only the 50% case reaches
  the losses shown on the site. Above about 23% loss the line is ragged.
- **Stimulus** (`studies stimulus`): size from 5 to 40 nA moves failure by at most 0.02 C. Duration
  and lesion position move it by at most 0.17 C up to 16% loss, and by more beyond that with the drug.
- **Undamaged fiber:** conducts at 45 C, and also at 60 C.

## 6. Assumptions

NOTES lists every parameter with its origin ("Parameters and origin") and eleven judgment calls
("Free choices"). The ones a reader must be told:

- **Exposed membrane uses squid values** (gNa 0.12, gK 0.036, leak 0.0003 S/cm2, capacitance
  1 uF/cm2). The numbers are from general knowledge of Hodgkin & Huxley 1952, which was not read. No
  measurement for demyelinated human fibers was found. Section 4 shows these are the strongest levers.
- **Potassium gate power n^4** on both membranes. Neither n^4 nor n^2 is clean; n^2 lowers the line by
  about 3.5 C.
- **Potassium rates are from the toad Xenopus**, not a mammal (Schwarz & Eikhof's table takes them
  from Frankenhaeuser & Huxley 1964).
- **Node membrane is a mixed set:** rat sodium kinetics with densities from the MRG model of a human
  node. The node leak is 10 to 19 times smaller than the value measured with those kinetics.
- **Myelin and geometry are mixed:** 145 layers from MRG's 15 um fiber, diameters and segment length
  from Frijns. Myelin capacitance and leak per membrane are assumptions.
- **Heat:** rates and all conductances are heated. Capacitance, axial resistivity and reversal voltages
  are not. Heating axial resistivity moves 12% loss from 38.21 to 38.59 C.
- **Lesion:** three segments at 7-8, 8-9, 9-10, position read from the proposal's Figure 1.
- **Stimulus and threshold:** 5 nA for 0.05 ms; arrival is +50 mV at node 15 within 12 ms.
- **Not fitted, but not blind:** no parameter was fitted, but results from three prototypes were known
  when the set was chosen.
- **Left out:** the space under the myelin and the paranodal seal, slow potassium and persistent sodium
  channels, ion build-up, repeated signals, channel noise, and any injury process.

## 7. What was not checked

- **Parameters against their sources:** the separate check is not finished, which is why the map is
  marked provisional.
- **Papers not read:** Hodgkin & Huxley 1952, Frankenhaeuser & Huxley 1964, Koles & Rasminsky 1972
  (NOTES). Boyd & Kalu 1979 was read as an abstract only (checks file). Howells 2013 was read only for
  the passages on its model, which is a single patch and does not simulate a traveling signal: it
  supports the heat factors, not the failure temperatures.
- **The speed range** is from cat nerve, not human.
- **One fiber, one signal.** No repeated firing, no population of fibers, no noise.
- **Sensitivity is one change at a time.** No combinations were run, and no block was applied in any
  case in the sensitivity file. With block, NOTES has failure temperatures at 12% loss for 28 changed
  settings (`studies variants`) and gains across 8-16% loss for five (`studies block_gain`). Nothing
  wider was run.
- **Sensitivity between the 2% steps** was checked by direct runs at 37.5 C only for some cases (those
  with `switches_at_37_5c`); two of them are not single thresholds.
- **Failing ranges narrower than 0.02 C** can be stepped over by the search.
- **"One-off" results in NOTES** came from code that is not in the repository and cannot be rebuilt
  (the prototype comparison, the cause of the conduction band, the mechanism order with MRG geometry).
- **Even damage:** cases already blocked at 20 C were not examined (NOTES).
- **Clinical meaning:** none was tested. The model cannot predict anyone's safe temperature or response
  to treatment.

## 8. Differences from the proposal

Proposal values marked ~ were read from its Figure 1c by eye (NOTES). Model values are from the map
unless marked.

| Measure | Proposal | Model | Note |
|---|---|---|---|
| Failure at 12% loss | 37.4 C | 38.206 C | 0.8 C higher |
| Figure 1: 12% loss at 38 C | dies out | arrives; fails at 38.206 C | The site's story nerve is 13%, which fails at 37.587 C |
| Losses that conduct at 37 C and fail by 38 C | about 11.2-12.6% | 12.3-14.0% (NOTES); 13 and 14% on the map grid | Shifted up |
| Failure at 8 / 10 / 14 / 16 / 20% | ~40.9 / ~39.0 / ~36.2 / ~35.1 / ~33.6 | 41.476 / 39.656 / 37.027 / 36.059 / 34.635 | 0.6 to 1.0 C higher |
| Sodium closing only, 12% | 38.0 C | 39.934 C | 1.9 C higher |
| Potassium only, 12% | 37.7 C | 38.990 C | 1.3 C higher |
| 25% block, 8-16% loss | +0.8 to 0.9 C | +0.82 to +0.90 C | Agrees, in the main settings only |
| 50% block, 8-16% loss | +2.0 to 2.1 C | +1.98 to +2.27 C | Nearly; main settings only |
| Loss giving failure at 37.5 C | about 6-22% over ten tests | 8.37-19.69% in 43 of 50 cases, outside 8-20% in 7 | Same message, different tests |
| Woo 2010 coefficients | +1.2 to 1.5 C | +1.39 to +1.67 C (sensitivity; +1.47 at 12%) | Nearly |
| Undamaged fiber at 45 C | conducts | conducts | Agrees |
| Healthy speed | "normal" | 57.7 m/s; check fails | Proposal gave no number |
| Cooling rescue | to be reproduced | pass | |
| Potassium block raises failure temperature | to be reproduced | pass | Gain can vanish with other node settings |
| Evenly spread damage | report either way | hurts in three segments and in segments 2-14; all 14 not judged (the stimulus failed to start a signal) | Does not reproduce the Zlochiver direction |
| Thinner fiber | named as a limit | shape holds to 2 um, not at 1 um; thin fibers do not fail at body temperature | |
| Convergence | under 0.1 C | at most 0.0025 C | Agrees |

**Reasons.**

- **The 0.8 C gap cannot be traced.** The proposal does not give its geometry, node densities, gate
  power or myelin values, so the cause cannot be identified (NOTES). Nothing was adjusted to close it.
- **The gap is small beside the model's own uncertainty.** Single changes in section 4 move the same
  number by up to 6.5 C either way.
- **Measurement differs.** The proposal halves an interval between a conducting and a failing
  temperature. The model first scans up from the bottom in 0.02 C steps and then halves, and it
  reports the first failure found (NOTES). The two can differ where conduction returns in a narrow
  band.
- **The coefficient question was resolved against Woo 2010's printed values.** The two coefficients in
  doubt were checked against Schwarz & Eikhof 1987, Table 1, which supports the proposal's values
  (NOTES, "The `woo2010` coefficients"). The Woo values are kept as a sensitivity case only.
- **More sensitivity cases** (50 against ten) with different choices explain the different range.
- **The proposal's "both mechanisms contribute"** still holds in the sense that each alone blocks the
  signal, but each alone blocks it later than both together, and their ranking is not settled.

## 9. Things in the files that do not agree exactly

- **Loss at 37.5 C in the main settings:** NOTES says 13.1%; the sensitivity file says 13.2%
  (interpolated) and 13.125% (direct runs). Use "about 13%".
- **Spread of the 12% failure temperature:** the NOTES summary says "about 32 and 45 C"; the
  sensitivity file's extremes are 31.716 and 44.426 C; NOTES's own geometry rows go higher (55.12 C
  for a 2 um fiber).
- **Healthy speed:** NOTES rounds to 58 m/s; the checks file has 57.7 m/s.
- NOTES was not rebuilt for this document, and it carries no model version. Apart from the three
  items above, where NOTES and a JSON file give the same quantity they agree to the rounding shown.
