"""Sensitivity cases: the passive electrical properties of the fiber.

Capacitance (node, exposed membrane, myelin), leak (the same three) and the resistance inside the fiber,
each raised and lowered, one change at a time from the default Params. No drug, heat acts on everything.
cases() returns dicts in the sensitivity.json format, with the same extra keys as mechanism.py:
id, label, change, loss_pct, failure_temp_c, loss_at_37_5c, plus
  status           per loss: ok | conducts_to_max | fails_at_min, as in failure_map.json
  falls_with_loss  False if the failure temperature ever fails to drop as loss grows
  justification    why the change has the size it has

The unchanged model is not repeated here; it is the "baseline" case of mechanism.py.

Sizes are of two kinds, and each justification says which. Some are values that a source read for
hotshower/model/NOTES.md gives for the same quantity. The rest are fixed factors of two, labelled as
assumptions: they show the direction and steepness of the effect, not a measured uncertainty.

Print the table (a few minutes): python -m hotshower.sensitivity.passive
"""

from concurrent.futures import ThreadPoolExecutor

from hotshower.model import Params, failure_temperature

LOSS_PCT = tuple(range(8, 21, 2))
# 28 C, not the model's default 33: several cases here fail below 33. A failure outside this range is null.
T_MIN_C, T_MAX_C = 28.0, 45.0
TARGET_C = 37.5

_HALF = "Assumption: half the default, a fixed factor of two and not a measured error."
_DOUBLE = "Assumption: twice the default, a fixed factor of two and not a measured error."

# id, label, change, parameters, justification
SPECS = (
    # Capacitance
    ("node_capacitance_1", "Nodes: lower capacitance", "Node capacitance 1 instead of 2 µF/cm²",
     {"node_capacitance": 1.0},
     _HALF + " It is also the value the model uses for bare axon membrane."),
    ("node_capacitance_4_2", "Nodes: higher capacitance", "Node capacitance 4.2 instead of 2 µF/cm²",
     {"node_capacitance": 4.2},
     "Schwarz & Eikhof 1987 give 1.4 pF per node, against 0.66 pF in this model (hotshower/model/NOTES.md). "
     "On this model's node area that is 4.2 µF/cm²."),
    ("exposed_capacitance_0_5", "Bare membrane: lower capacitance", "Capacitance of stripped membrane 0.5 instead of 1 µF/cm²",
     {"exposed_capacitance": 0.5}, _HALF + " The default is itself an assumption (the squid value)."),
    ("exposed_capacitance_1_5", "Bare membrane: higher capacitance", "Capacitance of stripped membrane 1.5 instead of 1 µF/cm²",
     {"exposed_capacitance": 1.5},
     "Assumption: halfway between the default and the node value of 2. This is the strongest single lever in the model."),
    ("exposed_capacitance_2", "Bare membrane: capacitance of a node", "Capacitance of stripped membrane 2 instead of 1 µF/cm²",
     {"exposed_capacitance": 2.0},
     "The value Frijns 1995 gives for node membrane of the same axon. Using it for stripped membrane is an assumption."),
    ("myelin_capacitance_0_1", "Myelin: much lower capacitance", "Myelin capacitance 0.1 instead of 1 µF/cm² per membrane",
     {"myelin_membrane_capacitance": 0.1},
     "The value in the MRG model code. It belongs to a model with a separate space under the myelin; in this "
     "single cable it makes healthy conduction too fast (about 129 m/s). A lower limit, not a likely value."),
    ("myelin_capacitance_0_5", "Myelin: lower capacitance", "Myelin capacitance 0.5 instead of 1 µF/cm² per membrane",
     {"myelin_membrane_capacitance": 0.5}, _HALF),
    ("myelin_capacitance_1_17", "Myelin: capacitance from Frijns", "Myelin capacitance 1.17 instead of 1 µF/cm² per membrane",
     {"myelin_membrane_capacitance": 1.17},
     "Frijns 1995 quotes 2.4 pF per segment, against 2.05 pF in this model; that ratio gives 1.17."),
    ("myelin_capacitance_2", "Myelin: higher capacitance", "Myelin capacitance 2 instead of 1 µF/cm² per membrane",
     {"myelin_membrane_capacitance": 2.0}, _DOUBLE),
    # Leak
    ("node_leak_half", "Nodes: less leak", "Node leak 0.0035 instead of 0.007 S/cm²",
     {"node_g_leak": 0.0035}, _HALF),
    ("node_leak_0_0728", "Nodes: leak measured at 20 °C", "Node leak 0.0728 instead of 0.007 S/cm²",
     {"node_g_leak": 0.0728},
     "Schwarz & Eikhof 1987 measured 24 nS per node at 20 °C, ten times this model's value. They read such high "
     "values as damage to the dissected fiber, so this is an upper limit."),
    ("node_leak_0_130", "Nodes: leak measured at 37 °C", "Node leak 0.13 instead of 0.007 S/cm²",
     {"node_g_leak": 0.130},
     "Schwarz & Eikhof 1987 give 43 nS per node at 37 °C, 19 times this model's value. An upper limit, as above."),
    ("exposed_leak_half", "Bare membrane: less leak", "Leak of stripped membrane 0.00015 instead of 0.0003 S/cm²",
     {"exposed_g_leak": 0.00015}, _HALF + " The default is itself an assumption (the squid value)."),
    ("exposed_leak_double", "Bare membrane: more leak", "Leak of stripped membrane 0.0006 instead of 0.0003 S/cm²",
     {"exposed_g_leak": 0.0006}, _DOUBLE + " The default is itself an assumption (the squid value)."),
    ("exposed_leak_x10", "Bare membrane: ten times the leak", "Leak of stripped membrane 0.003 instead of 0.0003 S/cm²",
     {"exposed_g_leak": 0.003},
     "Assumption: a deliberately wide upper limit, because node leak in the sources spans a similar tenfold range."),
    ("myelin_leak_half", "Myelin: less leak", "Myelin leak 0.0005 instead of 0.001 S/cm² per membrane",
     {"myelin_membrane_g": 0.0005}, _HALF),
    ("myelin_leak_frijns", "Myelin: leak from Frijns", "Myelin leak 0.0035 instead of 0.001 S/cm² per membrane",
     {"myelin_membrane_g": 0.0035},
     "Frijns 1995 quotes 139 MΩ per segment, against 488 MΩ in this model; that ratio is 3.5."),
    # Resistance inside the fiber
    ("axial_resistivity_35", "Inside the fiber: lower resistance", "Resistivity inside the fiber 35 instead of 70 Ω·cm",
     {"axial_resistivity_ohm_cm": 35.0},
     _HALF + " It is close to the usual squid-axon figure, quoted from general knowledge, not from a paper read here."),
    ("axial_resistivity_100", "Inside the fiber: higher resistance", "Resistivity inside the fiber 100 instead of 70 Ω·cm",
     {"axial_resistivity_ohm_cm": 100.0},
     "Assumption: a round value 43% above the default. It is the value one of this project's earlier prototypes used, "
     "and that value was not traced to a source."),
    ("axial_resistivity_140", "Inside the fiber: twice the resistance", "Resistivity inside the fiber 140 instead of 70 Ω·cm",
     {"axial_resistivity_ohm_cm": 140.0}, _DOUBLE),
)  # fmt: skip


def loss_at(target_c, loss_pct, failure_temp_c):
    """Smallest loss at which the line falls to target_c, by straight lines between neighbors.

    None if it does not cross inside the range, or if a neighbor it would need has no temperature.
    """
    points = list(zip(loss_pct, failure_temp_c))
    if points[0][1] == target_c:
        return points[0][0]
    for (x0, t0), (x1, t1) in zip(points, points[1:]):
        if t0 is not None and t1 is not None and t0 > target_c >= t1:
            return x0 + (x1 - x0) * (t0 - target_c) / (t0 - t1)
    return None


def falls_with_loss(failure_temp_c, status):
    """True if each step in loss lowers the failure temperature. Steps between two unknowns cannot be judged and pass."""
    ends = {"conducts_to_max": float("inf"), "fails_at_min": float("-inf")}
    t = [ends.get(s, v) for v, s in zip(failure_temp_c, status)]
    return all(b < a or (a == b and s != "ok") for a, b, s in zip(t, t[1:], status[1:]))


def cases(ids=None):
    """All cases, or only those with the given ids. Takes a few minutes for all."""
    chosen = [s for s in SPECS if ids is None or s[0] in ids]
    jobs = [(loss, Params(**changes)) for _, _, _, changes, _ in chosen for loss in LOSS_PCT]
    with ThreadPoolExecutor(2) as pool:
        found = list(pool.map(lambda j: failure_temperature(j[0], 0, "all", j[1], t_min=T_MIN_C, t_max=T_MAX_C), jobs))
    out = []
    for i, (id_, label, change, _, justification) in enumerate(chosen):
        temps, status = map(list, zip(*found[i * len(LOSS_PCT) : (i + 1) * len(LOSS_PCT)]))
        crossing = loss_at(TARGET_C, LOSS_PCT, temps)
        out.append(
            {
                "id": id_,
                "label": label,
                "change": change,
                "loss_pct": list(LOSS_PCT),
                "failure_temp_c": [None if t is None else round(t, 3) for t in temps],
                "loss_at_37_5c": None if crossing is None else round(crossing, 2),
                "status": status,
                "falls_with_loss": falls_with_loss(temps, status),
                "justification": justification,
            }
        )
    return out


if __name__ == "__main__":
    print(f"{'case':26}", *(f"{x:>5}%" for x in LOSS_PCT), "  loss at 37.5 C, falls with loss")
    for c in cases():
        temps = (f"{t:6.2f}" if t is not None else f"{'>45' if s == 'conducts_to_max' else '<28':>6}"
                 for t, s in zip(c["failure_temp_c"], c["status"]))  # fmt: skip
        print(f"{c['id']:26}", *temps, "  ", c["loss_at_37_5c"], c["falls_with_loss"])
