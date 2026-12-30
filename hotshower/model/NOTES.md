# Model notes

One nerve fiber with 15 nodes, solved as an electrical cable. It is deterministic and is stimulated
once. All temperatures are in Celsius.

**Main result.** With 12% of each of three segments stripped, the signal stops at **38.2 C**. The
proposal's preliminary figure is 37.4 C. More loss lowers the failure temperature in every variant
tested between 8 and 20% loss. The temperature itself is not a finding: plausible changes to one
parameter move it between about 32 and 45 C.

**Potassium block.** In the baseline, blocking exposed potassium channels raises the failure
temperature. The size of this benefit, and in some node settings its existence, depends on the
choice of node membrane (see "How robust is the benefit of potassium block?"). Do not present it as
a firm finding.

**Rebuilding the tables.** Each table marked `study: name` is printed by

    python -m hotshower.model.studies name

`bands` is by far the slowest (over ten minutes on a busy machine).

Results marked **one-off** came from code that is not in this repository.

## Equations

V is membrane voltage and u = V + 78 mV is its rise above rest. For each compartment:

    C dV/dt = axial current - gNa m^3 h (V - ENa) - gK n^4 (V - EK) - gL (V - EL) + stimulus
    dx/dt   = a_x (1 - x) - b_x x        for x = m, h, n

Rates at 37 C, per ms:

    a_m = 1.872 (u - 25.41) / (1 - exp((25.41 - u) / 6.06))
    b_m = 3.973 (21.001 - u) / (1 - exp((u - 21.001) / 9.41))
    a_h = -0.549 (u + 27.74) / (1 - exp((u + 27.74) / 9.06))
    b_h = 22.57 / (1 + exp((56 - u) / 12.5))
    a_n = 0.129 (u - 35) / (1 - exp((35 - u) / 10))
    b_n = 0.324 (10 - u) / (1 - exp((u - 10) / 10))

- **Heat.** Each rate is multiplied by Q10^((T - 37)/10). All conductances, including leak and myelin,
  use the conductance factor. Capacitance, axial resistivity and reversal voltages do not change.
- **Single mechanism.** Only the h rates (`na_inactivation`) or n rates (`k_channels`) feel heat.
  Everything else stays at its 37 C value.
- **Rest.** EL is set for each membrane type so the undrugged fiber rests at -78 mV at every temperature.
- **Myelin.** Concentric membranes in series, two per layer. Per membrane c, the value per area of axon
  surface is c (D - d) / (d ln(D/d) 2N), for outer diameter D, axon diameter d and N layers.
- **Paranodal damage.** x% loss strips x/2% of the segment's length from each end.
- **Even damage.** x% loss removes x% of the layers along the whole segment, from the outside. No
  membrane is exposed.
- **Potassium block.** Scales gK on exposed membrane only. Node channels are not blocked.
- **Arrival.** Node 15 rises 50 mV above rest within 12 ms.
- **Failure temperature.** The first failure found scanning up from `t_min` in 0.02 C steps, then
  halved to 0.001 C. A failing range narrower than 0.02 C can be stepped over.

## Parameters and origin

"Read" means the number was seen in the paper's own text or table, or in the model's code.

| Parameter | Value | Origin |
|---|---|---|
| m and h rates | above | Schwarz & Eikhof 1987, Table 1, p. 575 (read): rat nerve at 20 C, scaled to 37 C |
| n rates | above | Same table (read), which takes them from Frankenhaeuser & Huxley 1964. **They are from the toad Xenopus, not a mammal** |
| Power of the n gate | 4 at nodes, 4 on exposed membrane | **Assumption**, see below |
| Q10: m, h, n | 2.2, 2.9, 3 | Howells 2013, p. 3066 (read). The same first two in Schwarz & Eikhof |
| Q10: conductances | 1.4 | Howells 2013, pp. 3066 and 3072-3073 (read): all voltage-gated, leak and myelin-pathway conductances |
| Rest, ENa | -78, +66 mV | Schwarz & Eikhof Table 1 (read; ENa is given as 144 mV above rest at 37 C) |
| EK | -88 mV | Woo 2010, Table 1 (read) |
| Node gNa, gK, gL | 3.0, 0.08, 0.007 S/cm2 | MRG code (read). **Mixed set**, see below |
| Node capacitance | 2 uF/cm2 | Frijns 1995, ch. III Table II (read); same in MRG code |
| Exposed gNa, gK, gL | 0.12, 0.036, 0.0003 S/cm2 | Proposal says standard squid values; numbers from general knowledge of Hodgkin-Huxley 1952. **Assumption** for human axons |
| Exposed capacitance | 1 uF/cm2 | Squid value, as above. **Assumption**, and a very strong lever |
| Fiber, axon, segment, node length | 15, 10.5, 1500, 1 um | Frijns Table II (read) |
| Axial resistivity | 70 ohm cm | Same table (read); same in MRG code |
| Myelin layers | 145 | MRG code, 15 um fiber (read). **Mixed geometry**, see below |
| Myelin capacitance, leak per membrane | 1 uF/cm2, 0.001 S/cm2 | **Assumption**, see below; MRG code (read) |
| Damaged segments | 7-8, 8-9, 9-10 | Proposal says three neighbors; position read from its Figure 1 |
| Stimulus, firing threshold | 5 nA for 0.05 ms; +50 mV | **Assumption**, see "Known quirks" |

### Power of the potassium gate

The model uses n^4 on both membranes. This is a named assumption (`node_k_power`, `exposed_k_power`).
On exposed membrane it is one of the strongest levers in the model.

- **For n^2:** it belongs with these rates. Schwarz & Eikhof (p. 571) compute action potentials the way
  Frankenhaeuser & Huxley 1964 did. They do not print the power. Frijns (eq. A.14), who adopts their
  equations, prints n^2, with a permeability rather than a conductance.
- **For n^4 on exposed membrane:** the value used there, 0.036 S/cm2, is the squid conductance, which
  is defined together with n^4. The proposal also specifies Hodgkin-Huxley equations. Negm & Bruce 2014
  (eqs. 10-11) use n^4 with an ordinary conductance for a channel in the same family of models.
- **For n^4 at nodes:** only consistency with the exposed membrane. The node value comes from a channel
  with a single gate, so no power is right for it. The choice barely matters there (0.03-0.15 C).

Neither option is clean: n^4 pairs squid density with toad rates, and n^2 would pair a squid density
with a power it was not defined for. n^4 was kept on these grounds, not because of the temperatures it
gives. **The n^2 case must be shown wherever sensitivity is shown.** It lowers the line by 3.4-3.6 C,
and at 16% loss and above it falls below the default `t_min` of 33 C.

### Node membrane: a mixed set

Rat sodium kinetics and voltages are combined with densities from the MRG model of a human node. Those
densities were published with different sodium rates, and MRG's 0.08 S/cm2 belongs to a slow potassium
channel with one gate. Here it drives the fast n^4 channel.

| Per node | This model | Schwarz & Eikhof 1987 |
|---|---|---|
| Leak | 2.3 nS (0.007 S/cm2) | 24 nS at 20 C, 43 nS at 37 C (0.073 and 0.130 S/cm2 on this node area) |
| Capacitance | 0.66 pF | 1.4 pF |

The leak is 10-19 times smaller than theirs. They argue (p. 577) that leak in the living animal is
probably small, and read the higher values as fiber deterioration. A low leak is therefore defensible,
but it is an assumption that affects both the failure line and the drug result.

### Myelin and geometry: also mixed

- 145 layers belong to MRG's 15 um fiber, which has an 11.5 um axon, 5 um node and 1450 um segments.
  The diameters and segment length here are Frijns's.
- MRG's 0.1 uF/cm2 per membrane belongs to a model with a separate space under the myelin. In this
  single cable it gives 129 m/s. Frijns quotes 2.4 pF and 139 Mohm per segment, which implies about
  1.17 uF/cm2 and supports a value near 1. This model has 2.05 pF.
- The myelin leak is not supported in the same way: this model has 488 Mohm per segment, 3.5 times
  Frijns's value. **Assumption.** Using both of Frijns's values moves 12% loss from 38.21 to 37.89 C.

### The `woo2010` coefficients

Woo 2010 prints 3.793 for b_m and an offset of 35 mV for b_n. The 1987 table does not support either: its
1.04 per ms at 20 C scales to 3.97, and its offset is 10 mV. The defaults follow the 1987 table.
`woo2010` is kept only as a sensitivity case, because the proposal promised that comparison.

### Heating choices that differ from the sources (`study: heat`)

| Failure temperature | 8% | 12% | 16% | 20% | 12%, 50% block |
|---|---|---|---|---|---|
| Baseline | 41.48 | 38.21 | 36.06 | 34.63 | 40.33 |
| Conductance factor 1.3 | 41.47 | 38.21 | 36.06 | 34.63 | 40.34 |
| Conductance factor 1.2 | 41.46 | 38.21 | 36.05 | 34.62 | 40.34 |
| Conductance factor 1.0 | 41.44 | 38.21 | 36.05 | 34.60 | 40.35 |
| ENa and EK scaled with absolute temperature | 41.47 | 38.21 | 36.06 | 34.64 | 40.32 |
| Axial resistivity falls with heat (Q10 1/1.3) | 42.84 | 38.59 | 35.75 | 33.86 | 41.40 |

- Schwarz & Eikhof (p. 573) found no rise in sodium permeability between 20 and 37 C, so the factor of
  1.4 on gNa rests on Howells alone. It hardly matters.
- Howells (p. 3073) shifts EK with temperature. The model does not. It hardly matters.
- Frijns's table gives axial resistivity a Q10 of 1/1.3. The model leaves it out because the proposal's
  list of heat effects does not include it. **This one matters** and is a sensitivity case.

### Free choices

There are eleven judgment calls:

1. which published node membrane to use
2. fast kinetics for the node potassium channel
3. the power of the potassium gate
4. squid densities on exposed membrane
5. exposed capacitance
6. myelin capacitance and leak
7. fiber size and geometry
8. heating leak and myelin but not axial resistivity
9. fixed reversal voltages
10. lesion position
11. stimulus and firing threshold

None was fitted. They were not blind either: results from three prototypes were known when the set was
chosen. One prototype had been searched against the proposal's curve and was rejected for that reason.
Run through this solver, each prototype's parameters gave back its own answers to 0.02 C (0.1-0.2 C for
one that left the myelin leak unheated), so they disagreed about parameters, not code (**one-off**).

## Results against the proposal (`study: results`, `study: variants`)

Proposal values marked ~ were read from its Figure 1c by eye, good to about 0.2 C.

| Failure temperature | 8% | 10% | 12% | 14% | 16% | 20% |
|---|---|---|---|---|---|---|
| Proposal, no drug | ~40.9 | ~39.0 | 37.4 | ~36.2 | ~35.1 | ~33.6 |
| Model, no drug | 41.48 | 39.66 | 38.21 | 37.03 | 36.06 | 34.63 |
| Model, 25% block | 42.30 | 40.50 | 39.07 | 37.91 | 36.95 | 35.57 |
| Model, 50% block | 43.46 | 41.72 | 40.33 | 39.22 | 38.32 | 37.47 |

| Measure | Proposal | Model | Agrees? |
|---|---|---|---|
| Failure at 12% loss | 37.4 | 38.2 | 0.8 C higher |
| Figure 1b: 12% loss at 38 C | blocked | **conducts**; blocked at 39 C | No |
| Loss that conducts at 37 but fails by 38 C | 11.2-12.6% | 12.3-14.0% | Shifted |
| Loss giving failure at 37.5 C | about 6-22% across tests | 13.1% | Within range |
| 25% block, 8-16% loss | +0.8-0.9 | +0.82-0.90 | Yes, in the baseline only |
| 50% block, 8-16% loss | +2.0-2.1 | +1.98-2.27 | Nearly, in the baseline only |
| Sodium closing only, 12% | 38.0 | 39.9 | 1.9 C higher |
| Potassium only, 12% | 37.7 | 39.0 | 1.3 C higher |
| `woo2010` coefficients | +1.2-1.5 | +1.4-1.7 | Nearly |
| Undamaged fiber at 45 C | conducts | conducts (also at 60 C) | Yes |
| Healthy speed at 37 C | "normal" | 58 m/s | No number to compare |

The proposal does not give its geometry, node densities, gate power or myelin values, so the cause of
the 0.8 C gap cannot be identified. Nothing was adjusted to close it.

## Sensitivity (`study: variants`)

One change at a time. The last two columns are failure temperatures with the drug, not gains.

| Change | 8% | 12% | 16% | 20% | 12%, 25% block | 12%, 50% block |
|---|---|---|---|---|---|---|
| Baseline | 41.48 | 38.21 | 36.06 | 34.63 | 39.07 | 40.33 |
| **n^2 everywhere** | 38.12 | 34.74 | 32.53 | 31.02 | 35.88 | 37.47 |
| n^2 at nodes only | 41.33 | 38.13 | 36.03 | 34.66 | 38.99 | 40.27 |
| n^2 on exposed membrane only | 38.25 | 34.82 | 32.57 | 31.05 | 35.97 | 37.58 |
| Woo 2010 coefficients | 43.14 | 39.68 | 37.46 | 36.02 | 40.78 | 43.19 |
| Axial resistivity heated | 42.84 | 38.59 | 35.75 | 33.86 | 39.73 | 41.40 |
| Exposed capacitance 1.5 | 37.84 | 34.58 | 32.44 | 31.04 | 35.46 | 36.81 |
| Exposed capacitance 2 | 35.22 | 31.99 | 29.88 | 28.54 | 32.89 | 34.70 |
| Exposed gNa halved | 39.06 | 35.63 | 33.36 | 31.78 | 36.38 | 37.42 |
| Exposed gNa x1.5 | 43.02 | 39.79 | 37.70 | 36.39 | 40.75 | 42.27 |
| Exposed gK halved | 43.46 | 40.33 | 38.32 | 37.47 | 41.30 | 42.47 |
| Exposed gK doubled | 39.51 | 36.19 | 34.02 | 32.56 | 37.02 | 38.21 |
| Node leak 0.0728 S/cm2 | 40.06 | 37.29 | 35.66 | 33.96 | 38.26 | 38.50 |
| Node leak 0.130 S/cm2 | 38.96 | 35.90 | 33.52 | 31.62 | 35.90 | 35.90 |
| Node gNa 1.812 S/cm2 | 41.30 | 38.25 | 36.31 | 35.35 | 39.22 | 40.32 |
| Node gNa 1.0 S/cm2 | 41.29 | 37.58 | 34.81 | 32.61 | 37.58 | 37.58 |
| Node gK 0 | 42.01 | 38.55 | 36.28 | 34.75 | 39.46 | 40.78 |
| Node gK x4 | 41.11 | 38.03 | 36.07 | 35.32 | 38.99 | 40.02 |
| Axial resistivity 100 ohm cm | 38.23 | 34.89 | 32.71 | 31.29 | 35.74 | 36.97 |
| Myelin capacitance 0.1 uF/cm2 | 41.60 | 38.28 | 36.12 | 34.71 | 39.17 | 40.69 |
| Frijns segment resistance and capacitance | 41.03 | 37.89 | 35.83 | 34.48 | 38.74 | 39.98 |
| MRG 15 um geometry | 42.99 | 40.02 | 38.46 | 36.19 | 41.32 | 41.33 |
| Node diameter 5 um only | 41.53 | 38.46 | 36.51 | 35.41 | 39.43 | 40.54 |
| Segment length 1000 um only | 48.58 | 45.42 | 43.33 | 41.91 | 46.24 | 47.39 |
| Segment 1380 um, node 2.5 um | 43.33 | 39.82 | 37.49 | 35.91 | 40.63 | 41.77 |
| Two damaged segments | 41.82 | 38.48 | 36.28 | 34.80 | 39.37 | 40.69 |
| Five damaged segments | 41.47 | 38.20 | 36.06 | 34.63 | 39.07 | 40.33 |
| Whole fiber scaled to 10 um | 45.00 | 41.78 | 39.63 | 38.16 | 42.61 | 43.78 |
| Whole fiber scaled to 2 um | 57.83 | 55.12 | 53.13 | 51.63 | 55.66 | 56.32 |

- The segment and node lengths 1380 and 2.5 um were passed on by a teammate as Koles & Rasminsky 1972's.
  That paper was not read here.
- **Thin fibers fail later, not sooner, here.** `scaled_to` shrinks the segments too, so the same
  percentage strips a shorter length. At 2 um, 20% loss does not block at any body temperature. This
  limits what the model says about thin brain and optic-nerve fibers.
- **Even damage barely blocks** (`study: even`). 12-50% layer loss conducts to 60 C; 80%, 90% and 95%
  fail at 53.8, 45.5 and 36.0 C. Warming never helped a signal through in this upward scan from 20 C.
  Cases already blocked at 20 C were not examined.

### How robust is the benefit of potassium block? (`study: block_gain`)

Rise in failure temperature, C:

| Setting | 25% block at 8 / 10 / 12 / 14 / 16% loss | 50% block at 8 / 10 / 12 / 14 / 16% loss |
|---|---|---|
| Baseline | 0.82 / 0.85 / 0.87 / 0.88 / 0.90 | 1.98 / 2.06 / 2.13 / 2.19 / 2.27 |
| n^2 everywhere | 1.10 / 1.12 / 1.14 / 1.15 / 1.16 | 2.61 / 2.68 / 2.72 / 2.76 / 2.79 |
| Node leak 0.0728 S/cm2 | 0.71 / 0.80 / 0.97 / 0.83 / 0.30 | 1.77 / 1.56 / 1.22 / 0.83 / 0.30 |
| Node leak 0.130 S/cm2 | 0.15 / 0 / 0 / 0 / 0 | 0.15 / 0 / 0 / 0 / 0 |
| Node gNa 1.0 S/cm2 | 0 / 0 / 0 / 0 / 0 | 0.01 / 0.01 / 0.01 / 0 / 0 |
| MRG 15 um geometry | 0.87 / 0.96 / 1.30 / 0.78 / 0 | 2.18 / 1.76 / 1.31 / 0.79 / 0.01 |

Where the gain vanishes, the signal dies at node 6, just before the damage: the node cannot charge the
exposed membrane, so freeing current further on does not help. The two leak rows use the values measured
in the paper that supplies the sodium kinetics, so this is not an exotic case.

## Known quirks

- **Which mechanism is stronger is not settled.** At 12% loss, potassium-only heating blocks sooner
  (39.0 against 39.9). At 8% the two are nearly equal (45.3 against 45.1), and with the MRG geometry the
  order reverses (**one-off**: 41.8 against 41.0 at 12%). Above about 14% loss the fiber already fails at
  37 C, so the single-mechanism numbers then describe cooling, not heating. Do not present the ranking
  as a firm finding.
- **Conduction can return in a narrow band** (`study: bands`). The signal fails, conducts again over a
  small range, then fails for good. `failure_temperature` reports the first failure. In 0.01 C scans of
  33-42 C at 16-30% loss:

  | Block | Loss where it happens | Example |
  |---|---|---|
  | none | 27-29% | 27.5%: fails at 33.77, conducts 34.30-34.34, fails |
  | 25% | 23.75-28.5% | 24.75%: fails at 35.10, conducts 35.17-35.37, fails |
  | 50% | 17.75-19.25% | 19.25%: fails at 37.53, conducts 37.69-37.84, fails |

  - Single mechanisms were scanned at whole percentages only. One case appeared: sodium closing, 25%
    block, 30% loss is blocked at 33 C, conducts near 33.35 C and fails again, but is reported as
    `fails_at_min`.
  - **Cause:** slow conduction through the damage re-excites the healthy nodes before it, and those extra
    spikes disturb the crossing. With sodium current at nodes 1-6 switched off 0.5 ms after the start,
    the band at 18% loss and 50% block disappeared, and first failure moved by at most 0.08 C
    (**one-off**).
  - **The band's exact place means nothing physically.** At 18% loss and 50% block it lies at about
    38.50 C with the standard 5 nA stimulus and about 38.48-38.49 C with 20 nA.
  - At 18% loss, 50% block and exactly 38.5 C the signal arrives although the map says it fails above
    37.7 C. Runs shown beside the map should avoid that point or explain it.
  - Above about 23% loss the failure line is ragged and does not always fall with loss (no drug: 33.69 at
    27%, 34.14 at 28%). Treat that region as mixed, not as a clean line.
- **Echo spikes** (`study: echoes`). Only one signal is sent, but near failure the nodes before the
  damage can fire two or three times. This happens in 305 of 1,350 runs on a grid of 0-20% loss and
  33-45 C. Node 15 never fires twice. At 12% loss and 38 C the first seven nodes fire 2, 2, 2, 2, 3, 2
  and 2 times. An animation should follow the first crossing at each node or explain the echoes.
- **Stimulus and lesion position matter at high loss with the drug** (`study: stimulus`). Stimulus size
  (5-40 nA) moves failure by at most 0.02 C. Duration and position do not matter much up to 16% loss
  (at most 0.17 C), but they do beyond that. Treat the 50%-block line at 18-20% loss as uncertain by about 0.6 C.

  | Failure temperature | 12% | 20% | 12%, 50% block | 16%, 50% block | 18%, 50% block | 20%, 50% block |
  |---|---|---|---|---|---|---|
  | 5 nA for 0.05 ms (standard) | 38.21 | 34.63 | 40.33 | 38.32 | 37.67 | 37.47 |
  | 5 nA for 0.3 ms | 38.20 | 34.62 | 40.32 | 38.28 | 37.58 | 37.27 |
  | 5 nA for 0.5 ms | 38.22 | 34.62 | 40.35 | 38.29 | 37.57 | 37.08 |
  | Damage at segments 3-5 | 38.25 | 34.70 | 40.44 | 38.49 | 38.24 | 37.20 |

## Numerical accuracy (`study: accuracy`)

- Time step 1 us; 12 compartments per stripped end and 20 per myelinated stretch.
- Across 8, 12 and 20% loss with 0 and 50% block, a time step 2 or 4 times finer moved failure by less
  than 0.001 C. Two or four times more compartments moved it by at most 0.004 C. A 24 ms window or a
  firing threshold of 30 or 80 mV did not move it.
- `tests/model/test_separate_solver.py` holds a plain explicit solver written from the equations above,
  sharing no code with the model. It fails within 0.04 C of the same temperature in four cases,
  including n^2.
- Agreement between solvers checks the arithmetic, not the biology.

## Left out

The space under the myelin and the paranodal seal, slow potassium and persistent sodium channels, ion
build-up, repeated signals, channel noise, and any injury process.

## Sources

- Schwarz JR, Eikhof G. Pflugers Arch 1987;409:569-577. doi:10.1007/BF00584655 (paper read directly for
  Table 1 and pp. 571, 573 and 577)
- Howells J, et al. J Physiol 2013;591:3063-3080. doi:10.1113/jphysiol.2012.249060 (paper's own text,
  passages on the model only: pp. 3066 and 3072-3073). Its model is a single patch of human axon used to
  study excitability. It does not simulate a traveling signal, so it supports the heat factors and not
  the failure temperatures
- Woo J, Miller CA, Abbas PJ. 2010. doi:10.1007/s10162-009-0199-2 (Table 1 and its notes)
- Negm MH, Bruce IC. IEEE Trans Biomed Eng 2014;61(11) (rate and current equations)
- Frijns JHM. Thesis, 1995 (ch. III: Table II, the appendix equations and the internode test)
- "MRG code": `AXNODE.mod` and `MRGaxon.hoc`, ModelDB 3810
- Not read: Hodgkin & Huxley 1952, Frankenhaeuser & Huxley 1964, Koles & Rasminsky 1972
