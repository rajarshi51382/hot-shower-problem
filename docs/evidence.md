# Evidence: what the model gets right, and what it does not

Results are from model version `model-11d197d4`. The model results below were rechecked against `web/data/` on main at commit a0029e4 on 29 December 2026. The segments 2 to 14 result in row 5 comes from the updated `hotshower/checks/even.py` (commit 98215a6) and was rerun separately on the same model. An AI agent did these checks; no person has confirmed them yet.

Reference numbers match `docs/references.md`. Papers were read as abstracts or in part, not in full, unless that file says otherwise.

## Release checks

| Check | Status | Result |
|---|---|---|
| Healthy conduction speed at 37 °C | **Fail** | 57.7 m/s, or 3.85 m/s per um. This is 16% below the bottom of the published range |
| Rescue by cooling | Pass | All seven loss values tested, from 8 to 20%, were blocked at 42 °C and conducted at 30 °C. With a higher capacitance for exposed membrane (2 µF/cm²), losses of 16, 18 and 20% stayed blocked at 30 °C |
| Potassium block raises the failure temperature | Pass | At 8 to 20% loss: up by 0.82 to 0.94 °C with 25% block, and by 1.98 to 2.83 °C with 50% block |
| Evenly spread damage | Reported | At 8 to 20% loss, evenly spread damage did not stop the signal at any temperature up to 45 °C |
| Thinner fibers | **Fail** | The failure line kept its shape down to 2 µm, but at 1 µm it differed by 1.25 °C, over the 1 °C limit |
| Finer time and space steps | Pass | Failure temperatures moved by less than 0.1 °C |

## Comparison with published findings

| # | Published finding | Type of evidence | Model result | Verdict |
|---|---|---|---|---|
| 1 | Warming by 0.5 °C reversibly blocked some segments of demyelinated rat fibers [4] | Experiment, rat | At 12% loss the signal arrives at 38.0 °C and first fails at 38.21 °C | Agrees that a small warming can block a signal. Reversibility is not really tested: each temperature is a separate run, and the model contains no injury process |
| 2 | The blocking temperature depends steeply on the extent of myelin loss [8] | Simulation | Failure temperature falls from 41.48 °C at 8% loss to 34.63 °C at 20% | Agrees in direction. We did not compare the slopes |
| 3 | 4-AP and TEA raised the blocking temperature in most demyelinated fibers [12] | Experiment, rat | Potassium block raises the failure temperature at every loss from 8 to 20% | Agrees in direction, but depends on uncertain settings: with a node leak of 0.130 S/cm², block made no difference at 12% loss |
| 4 | Damage next to the nodes slowed conduction more than an equivalent uniform loss [7] | Simulation | At equal loss, damage at the segment ends blocks the signal, while evenly spread damage does not | Consistent, but indirect: the paper measured speed and we measured failure |
| 5 | In uniformly myelinated fibers, warming let signals through in more severe demyelination [11] | Simulation | Warming hurts. With segments 2 to 14 thinned evenly, the loss needed to block falls from 97.64% at 21 °C to 89.09% at 45 °C. With only three segments thinned, it falls from 98.07% to 90.36% | **Disagrees.** We read only the abstract, so we cannot say why |

Agreement with rows 2 and 4 is agreement between models, not with a measurement.

**Correction to row 5.** An earlier version said our model mostly agreed, based on runs with all 14 segments thinned. In the blocked runs from 21 to 42 °C, no node fired: the starting pulse was too weak to start a signal, so those runs did not measure conduction block. With a pulse four times stronger, the result matches the segments 2 to 14 case, and warming hurts.

## Known mismatches and limits

- **The model does not reproduce the proposal's main number.** The proposal gave failure at 37.4 °C for 12% loss. This model gives 38.21 °C.
- **Healthy signals are too slow.** The speed is below the published range for cat nerve, so the model should not be used for timing.
- **One uncertain setting moves the answer a lot.** If potassium current follows n² instead of n⁴, failure at 12% loss falls from 38.21 to 34.74 °C.
- **Fiber size matters.** At 12% loss, the 15 µm fiber fails at 38.21 °C, but a 2 µm fiber fails only at 55.12 °C, far above any body temperature.
- **4-AP at clinical doses.** It had no consistent effect in restoring conduction to demyelinated axons [13]. Agreement with row 3 does not explain how the drug helps people.
- **Which heat effect matters most is contested.** A review by Smith [6] and a cortex and squid-axon study [10] point to faster sodium inactivation. Work on healthy human axons [5] and squid axons [9] points to potassium channels. Our mechanism switch shows what this model does; it does not settle the question.
- **Heat is not harmless.** Heat-related worsening is not usually due to new MS damage [23], but symptoms can worsen quickly and severely with warming. A person may need support to prevent drowning in a hot bath, and one fatal scalding in a hot bath has been reported [6].
- Finding 3 applies to most fibers, not all, and 4-AP was less consistent than TEA [12]. One simulated fiber cannot show that variation.
- The sodium Q10 values were measured between 20 and 37 °C [17]. Using them above 37 °C is an extrapolation.
- Published versions of some channel rates disagree, and the conductance factor of 1.4 is an input Howells 2013 [5] took from earlier work. See `docs/coefficients.md`.
- The model covers one fiber, without inflammation or repeated signals.
- Failure temperatures are model results, not measurements from people.
