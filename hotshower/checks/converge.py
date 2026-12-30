"""Convergence: does the failure temperature depend on the time step or the compartment size?

The failure temperature is found with the default numerics, then again with half the time step,
with twice as many compartments, and with both, at LOSSES x K_BLOCKS.

Pass rule, written before this check was first run: every case must have a failure temperature
within the search range (status "ok") under all four numerics, and every shift from the default
must be smaller than LIMIT_C = 0.1 C. The limit is the proposal's own claim ("moved it by less than
0.1 C in our tests"). The model author's similar study (NOTES.md, "Numerical accuracy") had already
reported much smaller shifts, so this rule was not chosen blind to the likely outcome.

The points include 18% and 20% loss with 50% block, where the signal can fail, conduct again and
fail for good as it warms. A shift there could be a jump between bands; it counts the same.

Each failure temperature is located only to within RESOLUTION_C = 0.001 C (the default tolerance of
failure_temperature), so shifts come in steps of about 0.0006 C and "+0.0000" means "below that".

This tests numerical error only. It says nothing about whether the model's parameters are right.
"""

from concurrent.futures import ThreadPoolExecutor
from dataclasses import replace

from hotshower.model import Params, failure_temperature

LIMIT_C = 0.1
RESOLUTION_C = 0.001  # default tol of failure_temperature
LOSSES = (8, 10, 12, 14, 16, 18, 20)
K_BLOCKS = (0, 50)
BASE = Params()
HALF_STEP = {"dt_ms": BASE.dt_ms / 2}
DOUBLE_GRID = {"exposed_cells": BASE.exposed_cells * 2, "myelin_cells": BASE.myelin_cells * 2}
NUMERICS = {
    "default": BASE,
    "half time step": replace(BASE, **HALF_STEP),
    "double spatial detail": replace(BASE, **DOUBLE_GRID),
    "both": replace(BASE, **HALF_STEP, **DOUBLE_GRID),
}


def measure(losses=LOSSES, k_blocks=K_BLOCKS):
    """{numerics name: {(loss, block): (failure temperature or None, status)}}"""
    points = [(x, k) for k in k_blocks for x in losses]
    jobs = [(name, point) for name in NUMERICS for point in points]
    with ThreadPoolExecutor(2) as pool:
        found = list(pool.map(lambda j: failure_temperature(*j[1], params=NUMERICS[j[0]]), jobs))
    table = {name: {} for name in NUMERICS}
    for (name, point), value in zip(jobs, found):
        table[name][point] = value
    return table


def judge(table):
    """Apply the pass rule. Returns (status, result text)."""
    default, parts = table["default"], []
    missing = [
        f"{name} at {loss}% loss, {k}% block: {status}"
        for name, row in table.items()
        for (loss, k), (_, status) in row.items()
        if status != "ok"
    ]
    passed = not missing
    for name, row in table.items():
        if name == "default":
            continue
        shifts = {p: t - default[p][0] for p, (t, _) in row.items() if t is not None and default[p][0] is not None}
        if not shifts:
            continue
        passed &= all(abs(d) < LIMIT_C for d in shifts.values())
        (loss, k), worst = max(shifts.items(), key=lambda item: abs(item[1]))
        parts.append(f"{name}: largest shift {worst:+.4f} C (at {loss}% loss, {k}% block)")
    if missing:
        parts.append("no failure temperature for " + ", ".join(missing))
    parts.append(f"each failure temperature is located to within {RESOLUTION_C} C, so smaller shifts are not resolved")
    return "pass" if passed else "fail", "; ".join(parts) + "."


def run():
    status, result = judge(measure())
    return {
        "id": "converge",
        "title": "Finer time steps and finer spatial detail",
        "expectation": f"Halving the time step, doubling the spatial detail, or both, moves the failure "
        f"temperature by less than {LIMIT_C} C at {LOSSES[0]}-{LOSSES[-1]}% loss, with 0% and 50% potassium block.",
        "result": result,
        "status": status,
        "evidence": "python -m hotshower.checks.converge",
    }


if __name__ == "__main__":
    measured = measure()
    print("Failure temperature, C (shift from default)")
    for point, (base_t, base_status) in measured["default"].items():
        print(f"{point[0]}% loss, {point[1]}% block: default", base_status if base_t is None else f"{base_t:.4f}", end="")
        for label in list(NUMERICS)[1:]:
            t, s = measured[label][point]
            print(f" | {label}", s if t is None or base_t is None else f"{t:.4f} ({t - base_t:+.4f})", end="")
        print()
    print(*judge(measured), sep=": ")
