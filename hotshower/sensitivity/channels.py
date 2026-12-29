"""Sensitivity cases: how many sodium and potassium channels sit at the nodes and on exposed membrane.

One change at a time from the default Params: each of the four densities halved and doubled.
cases() returns dicts in the sensitivity.json format:
id, label, change, loss_pct, failure_temp_c, loss_at_37_5c, plus
  status           per loss: ok | conducts_to_max | fails_at_min, as in failure_map.json
  falls_with_loss  False if the failure temperature ever fails to drop as loss grows (a non-monotonic line)
  justification    why the change has the size it has
  switches_at_37_5c  losses where the outcome at 37.5 C changes, from direct runs every 0.05% of loss
  flag             None, or a sentence saying what is irregular about this line

loss_at_37_5c is interpolated between the 2% steps, as specified. Straight lines can hide wiggles
between the steps, so each case is also run directly at 37.5 C in steps of 0.05% loss. If the outcome
changes more than once, or the interpolated value is more than 0.15 from the single change, the case
is flagged. The interpolated value is never replaced.

The first case is the unchanged model, with id "baseline", the same id other sensitivity modules use.

Why a factor of two. None of the four densities was measured on the membrane this model applies it to
(see hotshower/model/NOTES.md): the node values are those of the MRG model of a human node, published
with different channel kinetics, and the exposed-membrane values are squid values assumed for a human
axon. No error bar exists for any of them, so the step is an assumption: the same factor of two up and
down for all four, which keeps the cases comparable. It is not a measured uncertainty.

Print the table (about two minutes): python -m hotshower.sensitivity.channels
"""

from concurrent.futures import ThreadPoolExecutor

from hotshower.model import Params, failure_temperature, simulate

LOSS_PCT = tuple(range(8, 21, 2))
# 28 C, not the model's default 33, so that lines lowered by a change still get a temperature.
# A failure outside this range is null.
T_MIN_C, T_MAX_C = 28.0, 45.0
TARGET_C = 37.5
FINE_STEP_PCT = 0.05  # step of the direct runs at 37.5 C
AGREE_PCT = 0.15  # how far the interpolated loss may lie from the directly found one before it is flagged
FACTORS = (("half", 0.5, "Half"), ("double", 2.0, "Twice"))

_NODE = ("Assumption: a factor of two, not a measured error. The default is the value in the MRG model of a human node, "
         "which was published with different channel kinetics from the ones used here.")  # fmt: skip
_EXPOSED = ("Assumption: a factor of two, not a measured error. The default is the squid value, assumed for human "
            "membrane that has lost its myelin; the real density there is not known to this model's authors.")  # fmt: skip

# parameter, what it is called in labels, where, justification
DENSITIES = (
    ("node_g_na", "sodium channels", "at the nodes", "Node sodium density", _NODE),
    ("node_g_k", "potassium channels", "at the nodes", "Node potassium density",
     _NODE + " That value belongs to a slow potassium channel; here it drives a fast one."),
    ("exposed_g_na", "sodium channels", "on exposed membrane", "Exposed-membrane sodium density", _EXPOSED),
    ("exposed_g_k", "potassium channels", "on exposed membrane", "Exposed-membrane potassium density",
     _EXPOSED + " Halving it is the same as a 50% potassium block."),
)  # fmt: skip


def _specs():
    """id, label, change, parameter changes, justification; baseline first."""
    default = Params()
    out = [("baseline", "Main settings", "Channel densities as in the main model", {},
            "The unchanged model, for comparison.")]  # fmt: skip
    for name, what, where, quantity, why in DENSITIES:
        old = getattr(default, name)
        for tag, factor, word in FACTORS:
            new = round(old * factor, 6)
            out.append((f"{name}_{tag}", f"{word} the {what} {where}", f"{quantity} {new:g} instead of {old:g} S/cm²",
                        {name: new}, why))  # fmt: skip
    return tuple(out)


SPECS = _specs()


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


def switches_at(target_c, params, lo=LOSS_PCT[0], hi=LOSS_PCT[-1], step=FINE_STEP_PCT):
    """Losses (midpoints of neighboring runs) where the outcome at target_c changes, and whether the first run conducts."""
    n = round((hi - lo) / step)
    arrives = [simulate(lo + i * step, target_c, 0, "all", params).arrives for i in range(n + 1)]
    return [round(lo + (i + 0.5) * step, 3) for i in range(n) if arrives[i] != arrives[i + 1]], arrives[0]


def flag_for(temps, status, crossing, switches):
    """A sentence for anything irregular, or None."""
    notes = []
    if not falls_with_loss(temps, status):
        notes.append("The failure temperature does not fall at every 2% step of loss.")
    at = ", ".join(f"{x:g}" for x in switches)
    if len(switches) > 1:
        notes.append(f"Not a single threshold: in direct runs at {TARGET_C:g} °C the outcome changes {len(switches)} times "
                     f"as loss grows (near {at}% loss), so the line wiggles between the 2% steps and the interpolated "
                     "loss is only approximate.")  # fmt: skip
    elif (crossing is None) != (not switches):
        notes.append(f"Interpolation and direct runs at {TARGET_C:g} °C disagree on whether the line crosses within the "
                     f"range (direct changes: {at or 'none'}).")  # fmt: skip
    elif switches and abs(crossing - switches[0]) > AGREE_PCT:
        notes.append(f"Direct runs at {TARGET_C:g} °C put the threshold at {at}% loss, more than {AGREE_PCT:g} from the "
                     "interpolated value.")  # fmt: skip
    return " ".join(notes) or None


def cases(ids=None):
    """All cases, baseline first, or only those with the given ids. About two minutes for all."""
    chosen = [s for s in SPECS if ids is None or s[0] in ids]
    jobs = [(loss, Params(**changes)) for _, _, _, changes, _ in chosen for loss in LOSS_PCT]
    with ThreadPoolExecutor(2) as pool:
        found = list(pool.map(lambda j: failure_temperature(j[0], 0, "all", j[1], t_min=T_MIN_C, t_max=T_MAX_C), jobs))
        direct = list(pool.map(lambda s: switches_at(TARGET_C, Params(**s[3]))[0], chosen))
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
                "switches_at_37_5c": direct[i],
                "flag": flag_for(temps, status, crossing, direct[i]),
            }
        )
    return out


if __name__ == "__main__":
    print(f"{'case':22}", *(f"{x:>5}%" for x in LOSS_PCT), "  loss at 37.5 C, falls with loss, changes at 37.5 C")
    all_cases = cases()
    for c in all_cases:
        temps = (f"{t:6.2f}" if t is not None else f"{'>45' if s == 'conducts_to_max' else '<28':>6}"
                 for t, s in zip(c["failure_temp_c"], c["status"]))  # fmt: skip
        print(f"{c['id']:22}", *temps, "  ", c["loss_at_37_5c"], c["falls_with_loss"], c["switches_at_37_5c"])
    for c in all_cases:
        if c["flag"]:
            print(f"FLAG {c['id']}: {c['flag']}".encode("ascii", "replace").decode())
