# Channel coefficients: what the sources say

Status: checked against the model at commit 0079072 (branch `t2-model`). `parameters.csv` compares its other values with sources.

## The two disputed coefficients

The proposal says two coefficients in Woo, Miller & Abbas (2010) differ from Schwarz & Eikhof (1987). It does not name them. We compared Woo's Table 1 with two later copies of the 1987 equations. Only two values differ by more than rounding:

| Coefficient | Woo 2010 | Both copies of the 1987 model |
|---|---|---|
| beta_m, factor A | 3.793 | **3.97** |
| beta_n, midpoint B (mV) | 35 | **10** |

The first looks like swapped digits (3.973 and 3.793). That is our inference.

**Confirmed in the original.** rajarshi51382 read Table 1 (p. 575) of the 1987 paper and reports beta_m A = 3.97 and a beta_n midpoint of 10 mV. The two later copies are Madzak (2010, TU Wien thesis, section 7.4) and Tarnaud et al. (2018, appendix A.4). Woo's two values are now a sensitivity case.

The paper's 20 °C values, as reported by rajarshi51382:

| Rate | A | B (mV) | C (mV) | Q10 implied by the 37 °C value |
|---|---|---|---|---|
| alpha_m | 0.49 | 25.41 | 6.06 | 2.20 |
| beta_m | 1.04 | 21.00 | 9.41 | 2.20 |
| alpha_h | 0.09 | -27.74 | 9.06 | 2.90 |
| beta_h | 3.70 | 56.00 | 12.50 | 2.90 |
| alpha_n | 0.02 | 35 | 10 | 3.01 |
| beta_n | 0.05 | 10 | 10 | 2.98 |

The implied factors match the plan's 2.2, 2.9 and 3, so the 20 and 37 °C sets are consistent.

**The potassium rates in that table come from the frog *Xenopus*, not rat.**

### A second check

The thesis also lists each gate's resting value. We recalculated them at V = 0:

| Gate at rest | Thesis | Copies' values | Woo's table |
|---|---|---|---|
| m | 0.0077 | 0.0077 | 0.0081 |
| n | 0.0267 | 0.0272 | 0.0119 |
| h | 0.76 | 0.747 | 0.747 |

The n gate clearly supports a midpoint of 10 mV. Woo's extra digits (0.129 and 0.324) with that midpoint give 0.0267 exactly. The h gate matches neither version exactly; we do not know why.

## Recommended equations

Rates are per ms at 37 °C. V is in mV relative to rest (-78 mV).

```
alpha_m =  1.87 (V - 25.41) / (1 - exp((25.41 - V) / 6.06))
beta_m  =  3.97 (21 - V)    / (1 - exp((V - 21) / 9.41))
alpha_h = -0.55 (V + 27.74) / (1 - exp((V + 27.74) / 9.06))
beta_h  =  22.6             / (1 + exp((56 - V) / 12.5))
alpha_n =  0.13 (V - 35)    / (1 - exp((35 - V) / 10))
beta_n  =  0.32 (10 - V)    / (1 - exp((V - 10) / 10))
```

Sodium current uses m³h and potassium current uses n². Both copies use permeabilities with the Goldman-Hodgkin-Katz current equation, not conductances. The rebuilt model uses conductances and n⁴. With these rates, that is a departure from the source: 20 mV above rest, n² is 0.053 but n⁴ is 0.003.

The model code uses Woo's extra digits (for example 1.872, not 1.87) with the 1987 values for the two disputed coefficients. This hardly matters: with the rounded values above, failure at 12% stripped moves from 38.21 to 38.15 °C.

## Temperature factors (Q10)

| Factor | Plan | Finding |
|---|---|---|
| Sodium activation | 2.2 | Confirmed in the 1987 abstract (rat, 20 to 37 °C) |
| Sodium inactivation | 2.9 | Confirmed in the 1987 abstract |
| Potassium | 3 | Supported by Madzak 2010 and Hennings 2005 |
| Conductances | 1.4 | Confirmed in Howells et al. 2013 (human nerve model) |

Howells et al. (2013, PMC3832120) give all four factors, in the Methods and again in the Results. The factor 1.4 was applied to every maximal conductance: voltage-gated channels, leak and the Barrett-Barrett pathways (the leak routes under and through the myelin). Another of our agent sessions read these passages in the full text.

Three points for the model:

- Applying 1.4 only to sodium and potassium channels would not match Howells.
- Evidence for a rise in conductance with heat is mixed. In the 1987 study, leak rose from 24 to 43 nS between 20 and 37 °C, a Q10 of about 1.41. The authors read that as fiber deterioration. rajarshi51382 also reports that sodium permeability did not rise.
- Measured permeability factors in *Xenopus* are lower: 1.3 for sodium and 1.2 for potassium (Frankenhaeuser & Moore 1963, p. 436).

## Suggested runs

1. Main model: the recommended equations above.
2. Woo's two values, separately and together.
3. Conductance factor at 1.2, 1.3 and 1.4.
4. *Xenopus* gating factors: 1.8 and 1.7 (m), 2.8 and 2.9 (h), 3.2 and 2.8 (n).

## Still open

- **Power of the potassium gate.** The model uses n⁴ as a named assumption. With n², failure at 12% stripped is 34.74 °C, not 38.21 °C, so that signal is already blocked at 37 °C. Both results should be shown.
- **Myelin capacitance.** 1 µF/cm² per membrane is an assumption. McIntyre's code uses 0.1, in a different kind of model.
- **Node conductances** match McIntyre's code, which pairs them with other channel rates.

Settled: the model applies the 1.4 factor to channels, leak and myelin. Factors of 1.2 and 1.3 leave the 12% result at 38.21 °C.

## What was read

| Source | Read |
|---|---|
| Woo 2010 | Table 1 and part of the methods |
| Madzak 2010 | Sections 7.3 to 7.5, in part |
| Tarnaud 2018 | Appendix A.4 and part of A.5 |
| Frankenhaeuser & Moore 1963 | Page 436 and the reference list |
| Koles & Rasminsky 1972 | Pages 352 to 354 |
| Schauf & Davis 1974 | Pages 153 and 154 |
| Hennings 2005 | Methods and tables |
| Schwarz & Eikhof 1987 | Abstract; Table 1 read by rajarshi51382 |
| Howells 2013 | Abstract and the Q10 passages |
