"""Does a thinner fiber keep the shape of the failure line?

Pass rule, written before this check was first run. At each diameter in DIAMETERS_UM:
  1. a failure temperature exists at every loss in LOSSES_PCT;
  2. it falls at every step of loss;
  3. it flattens: each step falls by less than the step before;
  4. moved up or down to meet the 15 um line at 12% loss, it stays within 1 C of that line;
  5. the undamaged fiber still conducts at the highest failure temperature found.
Otherwise the check fails. The rule covers shape only, not position, which is reported in the result.

The rule was not blind. The 15, 10 and 2 um lines at 8, 12, 16 and 20% loss were already in the model
notes, and they satisfy it. The 5 and 1 um lines and the other losses were not known.

Scaling assumptions (`Params.scaled_to`): axon and node diameter, segment length and number of myelin
layers shrink in proportion to fiber diameter. Node length, membrane properties, axial resistivity,
temperature factors and stimulus stay the same. Loss is a percentage of segment length, so a thinner
fiber loses fewer micrometers. Real thin fibers may differ in all of these.

The search runs to 80 C only to find where the line went. Nothing above about 45 C is physiological.
"""

import json
from concurrent.futures import ThreadPoolExecutor

from hotshower.model import Params, failure_temperature, simulate

DIAMETERS_UM = (15.0, 10.0, 5.0, 2.0, 1.0)  # the first is the reference
LOSSES_PCT = (8, 10, 12, 14, 16, 18, 20)
ALIGN_AT_PCT = 12
MAX_SHAPE_DIFFERENCE_C = 1.0
T_MIN_C, T_MAX_C = 33.0, 80.0
BODY_MAX_C = 42.0  # assumption: generous upper end of human core temperature


def judge(line, reference):
    """Apply rules 1-4 to one line of temperatures. Returns (problems, largest shape difference in C)."""
    if None in line:
        return ["no failure temperature at some losses"], None
    drops = [a - b for a, b in zip(line, line[1:])]
    at = LOSSES_PCT.index(ALIGN_AT_PCT)
    difference = max(abs((t - line[at]) - (r - reference[at])) for t, r in zip(line, reference))
    problems = []
    if min(drops) <= 0:
        problems.append("does not fall at every step")
    if any(later >= earlier for earlier, later in zip(drops, drops[1:])):
        problems.append("does not flatten at every step")
    if difference > MAX_SHAPE_DIFFERENCE_C:
        problems.append(f"shape differs by {difference:.2f} C")
    return problems, difference


def run():
    fibers = {d: Params().scaled_to(d) for d in DIAMETERS_UM}
    reference_um = DIAMETERS_UM[0]

    def failure(job):
        diameter, loss = job
        return failure_temperature(loss, params=fibers[diameter], t_min=T_MIN_C, t_max=T_MAX_C)

    # The length constant of bare membrane goes as the square root of diameter, so this loss strips the same
    # number of length constants as ALIGN_AT_PCT does in the reference fiber.
    matched_loss = {d: ALIGN_AT_PCT * (reference_um / d) ** 0.5 for d in DIAMETERS_UM}
    jobs = [(d, loss) for d in DIAMETERS_UM for loss in (*LOSSES_PCT, matched_loss[d])]
    with ThreadPoolExecutor(2) as pool:  # the solver releases Python's lock
        found = dict(zip(jobs, pool.map(failure, jobs)))

    reference = [found[reference_um, loss][0] for loss in LOSSES_PCT]
    rows, problems = [], []
    for d, params in fibers.items():
        line = [found[d, loss][0] for loss in LOSSES_PCT]
        issues, difference = judge(line, reference)
        hottest = max((t for t in line if t is not None), default=T_MAX_C)
        if not simulate(0, hottest, params=params).arrives:
            issues.append(f"undamaged fiber is blocked at {hottest:.2f} C")
        problems += [f"{d:g} um: {issue}" for issue in issues]
        rows.append({
            "fiber_diameter_um": d,
            "axon_diameter_um": round(params.axon_diameter_um, 3),
            "segment_length_um": round(params.internode_length_um, 1),
            "myelin_layers": round(params.myelin_layers, 1),
            "healthy_velocity_m_s_at_37c": simulate(0, 37.0, params=params).velocity_m_s,
            "failure_c": line,
            "failure_status": [found[d, loss][1] for loss in LOSSES_PCT],
            "max_shape_difference_c": difference,
            "matched_loss_pct": matched_loss[d],
            "matched_failure_c": found[d, matched_loss[d]][0],
            "matched_failure_status": found[d, matched_loss[d]][1],
        })  # fmt: skip

    def show(t):
        return "none" if t is None else f"{t:.2f}"

    at = LOSSES_PCT.index(ALIGN_AT_PCT)
    out_of_range = [
        f"{r['fiber_diameter_um']:g}" for r in rows if not any(t and t <= BODY_MAX_C for t in r["failure_c"])
    ]
    result = (
        f"Failure at {ALIGN_AT_PCT}% loss: "
        + ", ".join(f"{r['fiber_diameter_um']:g} um {show(r['failure_c'][at])} C" for r in rows)
        + f". Largest shape difference from {reference_um:g} um: "
        + ", ".join(f"{r['fiber_diameter_um']:g} um {show(r['max_shape_difference_c'])} C" for r in rows[1:])
        + ". "
        + (f"Rule not met: {'; '.join(problems)}. " if problems else "Every line falls and flattens. ")
        + (
            f"At {', '.join(out_of_range)} um no loss up to {LOSSES_PCT[-1]}% fails at or below {BODY_MAX_C:g} C, "
            "so those lines lie above any body temperature."
            if out_of_range
            else ""
        )
    )
    return {
        "id": "thin",
        "title": "A thinner fiber: does the failure line keep its shape?",
        "expectation": "At every diameter the failure temperature falls with loss, flattens, and stays within "
        f"{MAX_SHAPE_DIFFERENCE_C:g} C of the {reference_um:g} um line once both are lined up at {ALIGN_AT_PCT}% loss. "
        "Position is reported, not judged.",
        "result": result.strip(),
        "status": "fail" if problems else "pass",
        "evidence": "python -m hotshower.checks.thin",
        "losses_pct": list(LOSSES_PCT),
        "fibers": rows,
    }


if __name__ == "__main__":
    print(json.dumps(run(), indent=1))
