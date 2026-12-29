"""Check: blocking exposed potassium channels raises the temperature at which the signal fails.

    python -m hotshower.checks.kblock

Pass rule, written before this check was run. For every whole-percent myelin loss from 8 to 20, and for
both 25% and 50% block, with the default parameters and all heat effects on:

1. The undrugged fiber has a failure temperature inside the 33-45 C scan.
2. The drugged fiber fails at least MIN_GAIN_C higher, or still conducts at 45 C.
3. On a grid of 33-45 C in GRID_STEP_C steps, the drug never stops a signal that arrives without it.
   Rule 2 compares first failures only; rule 3 would expose a drugged signal lost in some other range.

MIN_GAIN_C is 0.1, five times the 0.02 C scan step, so a pass cannot come from the scan's resolution.

The rule was not chosen blind: the model's author had already reported gains of about 0.8-2.3 C at 8-16%
loss, and NOTES.md lists settings where the gain vanishes. So the threshold comes from the scan step, the
size of the gain is reported but not judged, and those other settings are rerun and named in the result.
They do not decide the status, which covers the default parameters only.

A pass is about direction in this model. It is not evidence about a clinical dose of 4-aminopyridine.
"""

import json
from concurrent.futures import ThreadPoolExecutor

import numpy as np

from hotshower.model import Params, failure_temperature, simulate

LOSSES = tuple(range(8, 21))
BLOCKS = (25, 50)
MIN_GAIN_C = 0.1
GRID_STEP_C = 0.25
GRID_C = tuple(float(t) for t in np.arange(33, 45 + GRID_STEP_C / 2, GRID_STEP_C))

# Other defensible node and geometry choices; values and their origins are in hotshower/model/NOTES.md
OTHER_LOSS = 12
OTHER_SETTINGS = {
    "node leak 0.0728 S/cm2": dict(node_g_leak=0.0728),
    "node leak 0.130 S/cm2": dict(node_g_leak=0.130),
    "node sodium conductance 1.0 S/cm2": dict(node_g_na=1.0),
    "MRG 15 um geometry": dict(axon_diameter_um=11.5, node_diameter_um=5.0, internode_length_um=1450.0),
}


def _map(function, jobs):
    with ThreadPoolExecutor(2) as pool:
        return dict(zip(jobs, pool.map(lambda job: function(*job), jobs)))


def measure():
    """(failures, arrivals): (loss, block) -> (temperature, status), and (loss, temperature, block) -> bool."""
    blocks = (0, *BLOCKS)
    failures = _map(failure_temperature, [(x, k) for x in LOSSES for k in blocks])
    arrivals = _map(lambda *job: simulate(*job).arrives, [(x, t, k) for x in LOSSES for t in GRID_C for k in blocks])
    return failures, arrivals


def gain(plain, drugged):
    """Rise in failure temperature; inf if the drugged fiber never fails, None if there is nothing to compare."""
    if plain[1] != "ok" or drugged[1] == "fails_at_min":
        return None
    return float("inf") if drugged[1] == "conducts_to_max" else drugged[0] - plain[0]


def violations(failures, arrivals):
    """Every breach of the pass rule, in words. An empty list is a pass."""
    found = []
    for x in LOSSES:
        for k in BLOCKS:
            g = gain(failures[x, 0], failures[x, k])
            if g is None:
                found.append(f"{x}% loss, {k}% block: no comparison ({failures[x, 0][1]}, {failures[x, k][1]})")
            elif g < MIN_GAIN_C:
                found.append(f"{x}% loss, {k}% block: gain {g:+.2f} C")
            lost = [t for t in GRID_C if arrivals[x, t, 0] and not arrivals[x, t, k]]
            if lost:
                found.append(f"{x}% loss, {k}% block: drug stops the signal at {lost} C")
    return found


def other_gains():
    """Setting -> gain at OTHER_LOSS for each block. Scans from 20 C, since some of these fail when cool."""
    jobs = [(name, k) for name in OTHER_SETTINGS for k in (0, *BLOCKS)]
    found = _map(
        lambda name, k: failure_temperature(OTHER_LOSS, k, params=Params(**OTHER_SETTINGS[name]), t_min=20.0), jobs
    )
    return {name: [gain(found[name, 0], found[name, k]) for k in BLOCKS] for name in OTHER_SETTINGS}


def _number(g):
    return "not comparable" if g is None else "no failure by 45" if g == float("inf") else f"{g:+.2f}"


def summarize(failures, arrivals, others):
    broken = violations(failures, arrivals)
    text = []
    for k in BLOCKS:
        gains = [g for x in LOSSES if (g := gain(failures[x, 0], failures[x, k])) is not None]
        if gains:
            text.append(f"{k}% block: {_number(min(gains))} to {_number(max(gains))} C.")
    if broken:
        text.append("Rule broken at " + "; ".join(broken) + ".")
    text.append(
        "hotshower/model/NOTES.md puts the 50%-block line at 18-20% loss as uncertain by about 0.6 C, "
        "because the signal there can fail, conduct again and fail."
    )
    listed = "; ".join(f"{name} {' / '.join(map(_number, gains))}" for name, gains in others.items())
    text.append(
        f"The gain depends on the parameters. At {OTHER_LOSS}% loss, 25% / 50% block under other settings, in C: {listed}."
    )
    return {
        "id": "kblock",
        "title": "Potassium block raises the failure temperature",
        "expectation": f"At every whole-percent loss from {LOSSES[0]} to {LOSSES[-1]}%, 25% and 50% block each raise the "
        f"failure temperature by at least {MIN_GAIN_C} C and never stop a signal that arrives without block",
        "result": " ".join(text),
        "status": "fail" if broken else "pass",
        "evidence": "python -m hotshower.checks.kblock",
    }


def run():
    return summarize(*measure(), other_gains())


if __name__ == "__main__":
    measured = measure()
    print("loss %  " + "".join(f"{f'{k}% block':>18}" for k in (0, *BLOCKS)) + "   (failure temperature, C)")
    for loss in LOSSES:
        cells = (measured[0][loss, k] for k in (0, *BLOCKS))
        print(f"{loss:<8}" + "".join(f"{s if t is None else f'{t:.2f}':>18}" for t, s in cells))
    print(json.dumps(summarize(*measured, other_gains()), indent=2))
