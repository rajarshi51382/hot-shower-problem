"""Sensitivity cases: how many neighboring segments are damaged, and which rate coefficients are used.

One change at a time from the default Params, no drug, heat on everything. cases() returns dicts in
the sensitivity.json format: id, label, change, loss_pct, failure_temp_c, loss_at_37_5c, plus
  status           per loss: ok | conducts_to_max | fails_at_min, as in failure_map.json
  falls_with_loss  False if the failure temperature ever fails to drop as loss grows
  justification    why the change has the size it has

"Loss" is the share of EACH damaged segment that is stripped, so more damaged segments at the same
loss means more stripped membrane in total.

Print the table (about a minute): python -m hotshower.sensitivity.lesion
"""

from concurrent.futures import ThreadPoolExecutor

from hotshower.model import Params, failure_temperature

LOSS_PCT = tuple(range(8, 21, 2))
# The same search range as hotshower/sensitivity/mechanism.py. A failure outside it is null.
T_MIN_C, T_MAX_C = 28.0, 45.0
TARGET_C = 37.5

_COUNT = (
    "Assumption: the proposal says three neighboring segments and gives no range, and no measured "
    "number of damaged segments was looked up. One to five is a whole-number bracket around three "
    "that keeps the damage at least four nodes away from both ends of the 15-node fiber. "
)

# id, label, change, parameters, justification
SPECS = (
    ("baseline", "Main settings", "Three damaged segments in a row (7 to 9 of 14); the proposal's rate coefficients", {},
     "The proposal's lesion and its coefficients."),
    ("segments_1", "One damaged segment", "1 damaged segment (number 8) instead of 3",
     {"lesion_segments": (8,)}, _COUNT + "One is the smallest possible lesion."),
    ("segments_2", "Two damaged segments", "2 damaged segments (7 and 8) instead of 3",
     {"lesion_segments": (7, 8)}, _COUNT + "One fewer than the default. Which end to drop is arbitrary; 9 was dropped."),
    ("segments_4", "Four damaged segments", "4 damaged segments (7 to 10) instead of 3",
     {"lesion_segments": (7, 8, 9, 10)},
     _COUNT + "One more than the default. Which end to extend is arbitrary; 10 was added."),
    ("segments_5", "Five damaged segments", "5 damaged segments (6 to 10) instead of 3",
     {"lesion_segments": (6, 7, 8, 9, 10)}, _COUNT + "Two more than the default, one at each end."),
    ("coefficients_woo2010", "Rate coefficients as printed in Woo 2010",
     "Two rate coefficients as printed in Woo 2010 (3.793 in sodium opening, 35 mV offset in potassium closing) "
     "instead of the proposal's",
     {"coefficient_set": "woo2010"},
     "Not a chosen step: these are the only two coefficient sets the model has, and the proposal promised this "
     "comparison. Which two numbers differ is partly inferred; see hotshower/model/NOTES.md."),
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
    """All cases, baseline first, or only those with the given ids."""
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
    print(f"{'case':22}", *(f"{x:>5}%" for x in LOSS_PCT), "  loss at 37.5 C, falls with loss")
    for c in cases():
        temps = (f"{t:6.2f}" if t is not None else f"{'>45' if s == 'conducts_to_max' else '<28':>6}"
                 for t, s in zip(c["failure_temp_c"], c["status"]))  # fmt: skip
        print(f"{c['id']:22}", *temps, "  ", c["loss_at_37_5c"], c["falls_with_loss"])
