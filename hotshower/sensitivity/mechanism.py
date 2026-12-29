"""Sensitivity cases: which processes feel heat, how strongly, and the potassium channels at the nodes.

One change at a time from the default Params. cases() returns dicts in the sensitivity.json format:
id, label, change, loss_pct, failure_temp_c, loss_at_37_5c, plus
  status           per loss: ok | conducts_to_max | fails_at_min, as in failure_map.json
  falls_with_loss  False if the failure temperature ever fails to drop as loss grows
  justification    why the change has the size it has

Every heat factor equals 1 at 37 C, so cases that only change heating all agree there. Their
loss_at_37_5c, half a degree away, therefore hardly moves; compare their failure temperatures instead.

Print the table (a few minutes): python -m hotshower.sensitivity.mechanism
"""

from concurrent.futures import ThreadPoolExecutor

from hotshower.model import Params, failure_temperature

LOSS_PCT = tuple(range(8, 21, 2))
# 28 C, not the model's default 33, because the n^2 case fails below 33. A failure outside this range is null.
T_MIN_C, T_MAX_C = 28.0, 45.0
TARGET_C = 37.5

# Abstracts only were read for Schwarz 1986 (doi:10.1007/BF00590943, rat nodes) and Schwarz, Reid &
# Bostock 1995 (doi:10.1007/BF00374660, human nodes), through PubMed. Other sources: hotshower/model/NOTES.md.
_FIXED_STEP = "Assumption: 20% above or below the default, a fixed step and not a measured error."

# id, label, change, mechanism, parameters, justification
SPECS = (
    ("baseline", "Main settings", "Heat acts on everything. Speed-up per 10 °C: sodium opening 2.2, sodium closing 2.9, "
     "potassium 3.0, conductances 1.4", "all", {},
     "The factors are those of Howells 2013. This is also the case with conductance factor 1.4 and gate power 4."),
    ("heat_na_inactivation", "Heat on sodium closing only", "Heat speeds only the closing (inactivation) of sodium channels",
     "na_inactivation", {}, "Isolates one of the two mechanisms the proposal compares. A thought experiment, not a real nerve."),
    ("heat_k_channels", "Heat on potassium channels only", "Heat speeds only the potassium channels",
     "k_channels", {}, "Isolates the other mechanism the proposal compares. A thought experiment, not a real nerve."),
    ("q10_na_activation_low", "Sodium opening: weaker heat effect", "Speed-up per 10 °C: 1.8 instead of 2.2",
     "all", {"q10_na_activation": 1.8},
     "Schwarz 1986 (abstract) measured 1.8-2.1 for sodium kinetics in rat nodes at 20-40 C; this is the low end."),
    ("q10_na_activation_high", "Sodium opening: stronger heat effect", "Speed-up per 10 °C: 2.6 instead of 2.2",
     "all", {"q10_na_activation": 2.6}, _FIXED_STEP),
    ("q10_na_inactivation_low", "Sodium closing: weaker heat effect", "Speed-up per 10 °C: 1.8 instead of 2.9",
     "all", {"q10_na_inactivation": 1.8},
     "Schwarz 1986 (abstract) measured 1.8-2.1 for sodium kinetics in rat nodes at 20-40 C, well below the default 2.9; "
     "this is the low end."),
    ("q10_na_inactivation_high", "Sodium closing: stronger heat effect", "Speed-up per 10 °C: 3.5 instead of 2.9",
     "all", {"q10_na_inactivation": 3.5}, _FIXED_STEP),
    ("q10_k_low", "Potassium channels: weaker heat effect", "Speed-up per 10 °C: 2.4 instead of 3.0",
     "all", {"q10_k_activation": 2.4}, _FIXED_STEP),
    ("q10_k_high", "Potassium channels: stronger heat effect", "Speed-up per 10 °C: 3.6 instead of 3.0",
     "all", {"q10_k_activation": 3.6}, _FIXED_STEP),
    ("q10_conductance_1_1", "Conductances: heat factor 1.1", "Increase per 10 °C: 1.1 instead of 1.4",
     "all", {"q10_conductance": 1.1},
     "Schwarz 1986 (abstract) measured 1.1 for peak sodium current in rat nodes at 20-40 C. "
     "Applying it to every conductance is an assumption."),
    ("q10_conductance_1_2", "Conductances: heat factor 1.2", "Increase per 10 °C: 1.2 instead of 1.4",
     "all", {"q10_conductance": 1.2}, "Requested step between the measured 1.1 and the default 1.4."),
    ("q10_conductance_1_3", "Conductances: heat factor 1.3", "Increase per 10 °C: 1.3 instead of 1.4",
     "all", {"q10_conductance": 1.3}, "Requested step between the measured 1.1 and the default 1.4."),
    ("q10_conductance_1_7", "Conductances: heat factor 1.7", "Increase per 10 °C: 1.7 instead of 1.4",
     "all", {"q10_conductance": 1.7}, _FIXED_STEP),
    ("q10_axial_resistivity", "Heat also lowers resistance inside the fiber",
     "Resistance inside the fiber falls 1.3-fold per 10 °C instead of staying fixed",
     "all", {"q10_axial_resistivity": 1 / 1.3}, "The value in Frijns 1995. The default follows the proposal, which leaves it out."),
    ("k_gate_power_2", "Potassium gate power 2", "Potassium current follows n² instead of n⁴, everywhere on the fiber",
     "all", {"node_k_power": 2, "exposed_k_power": 2},
     "The potassium rates come from a family of models that uses n^2; the exposed-membrane density was defined with n^4. "
     "The sources do not settle which is right."),
    ("node_gk_0", "No potassium channels at the nodes", "Node potassium density 0 instead of 0.08 S/cm²",
     "all", {"node_g_k": 0.0},
     "Lower limit. Schwarz, Reid & Bostock 1995 (abstract) found very small potassium currents in intact human nodes."),
    ("node_gk_double", "Twice the potassium channels at the nodes", "Node potassium density 0.16 instead of 0.08 S/cm²",
     "all", {"node_g_k": 0.16}, "Assumption: doubling. The default density was published for a different, slow channel."),
    ("node_gk_x4", "Four times the potassium channels at the nodes", "Node potassium density 0.32 instead of 0.08 S/cm²",
     "all", {"node_g_k": 0.32}, "Assumption: a deliberately wide upper limit, since the default density is poorly known."),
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
    """All cases, baseline first, or only those with the given ids. Takes a few minutes for all."""
    chosen = [s for s in SPECS if ids is None or s[0] in ids]
    jobs = [(loss, mechanism, Params(**changes)) for _, _, _, mechanism, changes, _ in chosen for loss in LOSS_PCT]
    with ThreadPoolExecutor(2) as pool:
        found = list(pool.map(lambda j: failure_temperature(j[0], 0, j[1], j[2], t_min=T_MIN_C, t_max=T_MAX_C), jobs))
    out = []
    for i, (id_, label, change, _, _, justification) in enumerate(chosen):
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
