# Methods report: The Hot Shower Problem

All results come from model version `model-11d197d4`. The data files published in `web/data/` have the same model version and the same results as the ones this report was written from.

Reference numbers match `docs/references.md`.

## 1. Question

How much warming stops a signal in a nerve fiber that has lost some of its myelin, and how does that temperature depend on the amount lost?

Earlier work already established the central effect [4, 7, 8]. This project combines temperature, damage and potassium-channel block in one public map, and shows how far the answer depends on uncertain inputs.

## 2. Model

- **Fiber:** one fiber with 15 nodes, the gaps in the myelin where the signal is renewed. It is 15 µm wide with a 10.5 µm axon, 1500 µm segments and 1 µm nodes.
- **Channels:** sodium and potassium, with equations of the Hodgkin-Huxley type [16] and rates from Schwarz and Eikhof [17]. The sodium rates were measured in rat. The potassium rates in that paper come from the frog *Xenopus*.
- **Rate equations:** checked against Table 1 of the 1987 paper [17] and two later copies [25, 26]. `docs/coefficients.md` gives the equations and the evidence.
- **Damage:** myelin is stripped from both ends of three neighboring segments. The exposed membrane has potassium channels and a few sodium channels. Its channel densities are standard squid values, which is an assumption.
- **Potassium block:** a chosen share of potassium channels is removed. This is not a drug dose.
- **Current equation:** conductances, not the permeabilities of the source model. The potassium gate is raised to the fourth power (n⁴), as in the squid model. The source of these rates uses n². We kept n⁴ because the exposed potassium conductance is the squid value, which is defined with n⁴, and because the proposal specifies Hodgkin-Huxley equations. Neither choice is clean, and it matters a great deal; see section 7.
- **Mixed sources:** the node conductances match McIntyre's 2002 model, which pairs them with different channel rates.

## 3. Temperature

Each rate is multiplied by Q10^((T - 37)/10), where T is in °C.

| Process | Q10 | Support |
|---|---|---|
| Sodium activation | 2.2 | Measured in rat, 20 to 37 °C [17, abstract] |
| Sodium inactivation | 2.9 | Measured in rat, 20 to 37 °C [17, abstract] |
| Potassium gating | 3 | Used in other models [21, 26] |
| Conductances | 1.4 | Used in a human nerve model, for leak as well as channels [5]. Here it scales channels, leak and myelin; in the runs with one heat effect it is off. Frog permeabilities gave 1.3 and 1.2 [20] |

The conductance factor has the weakest support. In the 1987 study, leak conductance rose by a factor of about 1.41 per 10 °C, but the authors read that as fiber deterioration [17].

Using these factors above 37 °C is an extrapolation.

## 4. Finding the failure temperature

A signal arrives if the last node rises 50 mV above rest within 12 ms. For each level of damage, the model scans up from 33 °C (up to 45 °C) in steps of 0.02 °C until the signal first fails, then halves that step to within 0.001 °C.

At some high damage levels the signal fails, returns over a narrow range, then fails again. The reported value is the first failure. A failing range narrower than 0.02 °C could be missed.

## 5. Parameters

Every parameter, its source and its status are in `docs/parameters.csv`. Rows marked "DIFFERS", "ASSUMPTION" or "mixed set" need the most caution.

## 6. Checks

Three checks passed, two failed and one was reported without a pass or fail rule.

| Check | Outcome | Result |
|---|---|---|
| Normal conduction speed when healthy | **Failed** | 57.7 m/s. Published cat-nerve values imply 69.0 to 85.5 m/s for a 15 µm fiber, so the model is 16% too slow |
| Cooling restores the signal | Passed | At 8 to 20% stripped, a fiber blocked at 42 °C conducts at 30 °C. Exception outside the rule: with exposed capacitance at 2 µF/cm², 16% and above stay blocked at 30 °C |
| Potassium block raises the failure temperature | Passed | 25% block: +0.82 to +0.94 °C. 50% block: +1.98 to +2.83 °C. This holds for the main settings only; see section 7 |
| Evenly spread damage | Reported | At up to 20% loss, the signal got through at every temperature tested, up to 45 °C. In the same three segments, blocking took about 90 to 98% loss, and warming lowered that amount slightly. The same held with segments 2 to 14 damaged evenly (about 89 to 98%), so the model does not reproduce the opposite result in [11]. The case with all 14 segments damaged is not judged: from 21 to 42 °C the starting pulse was too weak to start a signal in the blocked runs |
| Thinner fiber | **Failed** | The curve kept its shape down to 2 µm but not at 1 µm (1.25 °C off; the limit was 1 °C). At 5 µm and thinner, no loss up to 20% blocked the signal at or below 42 °C |
| Numerical convergence | Passed | Finer time steps and spatial detail moved the failure temperature by at most 0.0025 °C |

Full results are in `web/data/checks.json`.

## 7. Sensitivity

Failure temperature with 12% stripped and no potassium block, changing one input at a time:

| Change | Failure temperature |
|---|---|
| Main model | 38.21 °C |
| Potassium gate n², as in the source of the rates | 34.74 °C |
| Exposed membrane capacitance 1.5, not 1 µF/cm² | 34.58 °C |
| Exposed membrane capacitance 2 µF/cm² | 31.99 °C |
| Woo's two values [18]: beta_m at 3.793 and the beta_n midpoint at 35 mV | 39.68 °C |
| Segments 1380 µm and nodes 2.5 µm | 39.82 °C |
| Whole fiber scaled to 10 µm | 41.78 °C |
| Conductance factor 1.2 or 1.3, not 1.4 | 38.21 °C |

Across all 50 cases in `web/data/sensitivity.json`, the failure temperature at 12% stripped ranged from 31.7 to 44.4 °C. The exact temperature is therefore not a finding. The direction is steadier: in every case, more damage lowered the failure temperature across the losses tested (8 to 20%, in steps of 2). With n², the fiber with 12% stripped is already blocked at 37 °C; it takes 8.1 to 9.1% stripped, not 12.3 to 14.0%, to conduct at 37 °C but fail by 38 °C.

**The benefit of potassium block is uncertain.** At 12 and 16% stripped it disappears if the node leak is 0.130 S/cm² (the 1987 study's 37 °C value, for our node area) instead of 0.007, and nearly disappears (at most 0.01 °C remains) if node sodium conductance is 1.0 S/cm² instead of 3.0. At 8% the gain is then at most 0.2 °C.

**Which heat effect is stronger is not settled.** At 12% stripped, the signal fails at 39.0 °C with heat on potassium channels only and 39.9 °C with heat on sodium inactivation only. With McIntyre's fiber geometry the order reverses: 41.8 and 41.0 °C.

The model notes (`hotshower/model/NOTES.md`) list more cases. The frog gating factors [20] were not run as a set.

## 8. Comparison with the proposal

The proposal (`docs/proposal.pdf`) reported preliminary results from an earlier model, whose code we do not have. They are targets to test, not facts. Disagreements are reported here.

| Preliminary result | Proposal | Rebuilt model |
|---|---|---|
| Failure temperature at 12% stripped, all heat effects | 37.4 °C | 38.2 °C |
| Same, heat on sodium inactivation only | 38.0 °C | 39.9 °C |
| Same, heat on potassium channels only | 37.7 °C | 39.0 °C |
| Share stripped that conducts at 37 °C but fails by 38 °C | about 11.2 to 12.6% | about 12.3 to 14.0% |
| Undamaged fiber at 45 °C | Conducts | Conducts |
| Rise in failure temperature, 25% potassium block, 8 to 16% stripped | 0.8 to 0.9 °C | 0.8 to 0.9 °C |
| Same, 50% potassium block | 2.0 to 2.1 °C | 2.0 to 2.3 °C |
| Rise when using Woo's two tabulated values | 1.2 to 1.5 °C | 1.4 to 1.7 °C |
| Share stripped that gives failure at 37.5 °C, across ten sensitivity tests | about 6 to 22% | 13.2% in the main model; 8.4 to 19.7% in 43 of 50 cases. In the other seven the answer lies outside 8 to 20% |
| Change from halving the time step or doubling spatial detail | Less than 0.1 °C | At most 0.0025 °C |

The rebuilt model fails 0.8 °C higher than the proposal at 12% stripped. At 38 °C that signal still arrives; the proposal shows it blocked. The proposal does not list every input, so we cannot say why. Nothing was adjusted to close the gap.

"Stripped" means the share of myelin removed from each of the three damaged segments, not from the whole fiber.

## 9. Limits

- The model covers one fiber, without inflammation or repeated signals.
- It combines rat sodium rates, frog potassium rates and squid channel densities.
- It uses a large fiber. Many fibers in the brain and optic nerve are far thinner. Scaled down to 2 µm, the model fiber with 20% stripped does not block until 51.6 °C, above any body temperature.
- It gives no clinical threshold and cannot predict anyone's safe temperature or response to treatment.
- At clinical doses, 4-AP had no consistent effect in restoring conduction to demyelinated axons [13]. The potassium setting does not explain how that drug helps people.
- Most sources were read as abstracts or in part. `docs/references.md` lists what was read.

## 10. AI disclosure

AI tools, including Claude (Anthropic) and OpenAI ChatGPT and Codex, were used to plan the work, write code and text, and search the literature. The team is responsible for the final work.
