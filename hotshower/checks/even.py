"""Evenly spread damage: does warming help or hurt?

    python -m hotshower.checks.even

What "even" means here
    x% loss removes x% of the myelin layers along the whole length of a damaged segment. No axon
    membrane is laid bare. "Paranodal" x% loss strips all layers from x% of the segment's length,
    half from each end. Both therefore remove the same amount, counted as layers times length.
    Three placements are run: the three segments used for paranodal damage (the equal-amount
    comparison); segments 2 to 14, which is a uniformly demyelinated fiber (the case in Zlochiver
    2010) except for the segment next to the stimulated node; and all 14 segments.

Measures
    1. Equal amount: failure temperature from 20 to 45 C at the same percentage and segments.
    2. Tolerated damage: the smallest loss, scanning up in 1% steps and then halving, that blocks the
       signal at each temperature. Zlochiver's abstract states its result this way: warming "enabled
       successful propagation with no blocks in more severe conditions of demyelination".
       Only the abstract was read (PubMed 20238485, doi:10.1007/s00422-009-0361-2); that paper's
       model and parameters were not compared with this one. The scan ends at 99% (1.45 of 145
       layers) and reports the first block met going up, so it assumes block does not come and go
       with loss below that point.

Rule, written before this check was first run. The author already knew the scan in model/NOTES.md:
even damage in three segments, 12-50% conducts to 60 C, 80/90/95% fail at 53.8/45.5/36.0 C.
The rule, temperatures and margin below were not changed after the first run.

Changed after the first run, and why
    The first version judged the all-14-segments case and reported "warming mixed" (loss that first
    blocks rising from 78.99% at 21 C to 91.04% at 42 C). A review then found that in every one of
    those blocked runs from 21 to 42 C no node fired at all: the standard 5 nA, 0.05 ms stimulus
    failed to start a signal, because the segment next to the stimulated node was itself thinned.
    That is a failed start, not conduction block, and the old arrival-window control could not see
    it. The fix does not touch the rule or the stimulus:
    - the segments 2-14 placement was added, which leaves the stimulated end intact;
    - a fourth control was added: in every blocked run behind a judged curve at least one node
      fired. A curve that does not meet it gets no direction ("not judged");
    - the all-14 numbers are still reported, with the furthest node that fired, so the artifact
      stays visible.
    The reviewer's reruns (not part of this check) gave "hurts" for all 14 segments with a 20, 40
    or 80 nA stimulus.
    - Warming HURTS if the tolerated loss is lower at the hottest temperature than at the coldest by
      more than 0.1 percentage points and never rises by more than that between neighboring
      temperatures. HELPS is the mirror image. Anything else is MIXED or, if flat, NO EFFECT.
    - No direction counts as a success, so the status is never "pass". It is "reported" if the
      controls hold and "fail" if one does not, since the comparison would then mean nothing.
    - Controls: the undamaged fiber conducts at every temperature tested; paranodal damage of 12%
      has a failure temperature; giving the signal twice as long to arrive changes no tolerated
      loss, so slow arrival is not mistaken for block; and (added later, see above) a signal starts
      in every blocked run of the paranodal, three-segment and segments 2-14 cases.
"""

import json
from concurrent.futures import ThreadPoolExecutor
from dataclasses import replace

from hotshower.model import Params, failure_temperature, simulate

TEMPS_C = tuple(range(21, 46, 3))
EQUAL_LOSSES = (8, 12, 16, 20)
MARGIN = 0.1  # percentage points of loss
MAX_LOSS = 99
WINDOW_MS = 40.0  # thin myelin conducts slowly, so wait longer than the default 12 ms

PARANODAL = Params(t_stop_ms=WINDOW_MS)
EVEN_THREE = replace(PARANODAL, damage_pattern="even")
EVEN_ALL = replace(EVEN_THREE, lesion_segments=tuple(range(1, PARANODAL.n_nodes)))
EVEN_REST = replace(EVEN_THREE, lesion_segments=tuple(range(2, PARANODAL.n_nodes)))  # stimulated end left intact
CASES = {"paranodal": PARANODAL, "even_three": EVEN_THREE, "even_rest": EVEN_REST, "even_all": EVEN_ALL}
JUDGED = ("paranodal", "even_three", "even_rest")  # even_all is reported but a failed start is expected there
LABELS = {"paranodal": "paranodal", "even_three": "even, three segments",
          "even_rest": f"even, segments 2-{PARANODAL.n_nodes - 1}",
          "even_all": f"even, all {PARANODAL.n_nodes - 1} segments"}  # fmt: skip
STEP_PAST = 0.02  # percentage points above the reported loss at which the blocked run is examined
NOT_JUDGED = "not judged"


def tolerated_loss(temp_c, params, tol=0.01):
    """Smallest loss that blocks the signal at this temperature, or None if none up to MAX_LOSS does."""

    def arrives(loss):
        return simulate(loss, temp_c, params=params).arrives

    good = 0.0
    if not arrives(good):
        return 0.0
    for bad in range(1, MAX_LOSS + 1):
        if not arrives(bad):
            break
        good = bad
    else:
        return None
    while bad - good > tol:
        mid = (good + bad) / 2
        good, bad = (mid, bad) if arrives(mid) else (good, mid)
    return round((good + bad) / 2, 2)


def tolerated_losses(params):
    with ThreadPoolExecutor(2) as pool:
        return list(pool.map(lambda t: tolerated_loss(t, params), TEMPS_C))


def furthest_nodes(losses, params):
    """Furthest node that fired in the blocked run just above each reported loss. 0: no signal started."""

    def furthest(pair):
        temp_c, loss = pair
        return None if loss is None else simulate(loss + STEP_PAST, temp_c, params=params).last_node

    with ThreadPoolExecutor(2) as pool:
        return list(pool.map(furthest, zip(TEMPS_C, losses)))


def started(nodes):
    """True if a signal started (at least one node fired) in every blocked run."""
    return all(n is None or n >= 1 for n in nodes)


def direction(losses):
    """Apply the rule to tolerated losses ordered from cold to hot. None means more than MAX_LOSS."""
    x = [MAX_LOSS if v is None else v for v in losses]
    steps = [b - a for a, b in zip(x, x[1:])]
    rises, falls = max(steps) > MARGIN, min(steps) < -MARGIN
    change = x[-1] - x[0]
    if change < -MARGIN and not rises:
        return "hurts"
    if change > MARGIN and not falls:
        return "helps"
    return "mixed" if rises or falls else "no effect"


def measure():
    """Every number the check reports."""
    curves = {n: tolerated_losses(p) for n, p in CASES.items()}
    longer = {n: tolerated_losses(replace(p, t_stop_ms=2 * WINDOW_MS)) for n, p in CASES.items()}
    nodes = {n: furthest_nodes(curves[n], p) for n, p in CASES.items()}
    equal = {n: {x: failure_temperature(x, params=p, t_min=20.0) for x in EQUAL_LOSSES} for n, p in CASES.items()}
    controls = {
        "healthy fiber conducts": all(simulate(0, t, params=PARANODAL).arrives for t in TEMPS_C),
        "paranodal damage fails with heat": equal["paranodal"][12][1] == "ok",
        "arrival window long enough": curves == longer,
        "a signal starts in every blocked run that is judged": all(started(nodes[n]) for n in JUDGED),
    }
    return {"curves": curves, "equal": equal, "controls": controls, "furthest_node": nodes,
            "directions": {n: direction(c) if started(nodes[n]) else NOT_JUDGED for n, c in curves.items()}}  # fmt: skip


def report(m):
    """Turn the numbers from measure() into the check's report. Kept apart so the rule can be tested."""
    curves, equal, directions = m["curves"], m["equal"], m["directions"]
    failed = [name for name, ok in m["controls"].items() if not ok]

    def losses(name):
        return ", ".join(f">{MAX_LOSS}" if v is None else f"{v:.2f}" for v in curves[name])

    def failures(name):
        return ", ".join(
            f"{x}% " + (f"{t:.2f} C" if status == "ok" else status.replace("_", " "))
            for x, (t, status) in equal[name].items()
        )

    def unstarted(name):
        temps = [t for t, n in zip(TEMPS_C, m["furthest_node"][name]) if n == 0]
        if not temps:
            return ""
        return (
            f"In the blocked runs of {LABELS[name]} at {', '.join(str(t) for t in temps)} C no node fired: "
            f"the stimulus did not start a signal, so those numbers are not conduction block and no direction is drawn. "
        )

    result = (
        f"Equal amount, 20-45 C. Paranodal fails at {failures('paranodal')}. "
        f"Even damage in the same three segments: {failures('even_three')}. "
        f"Loss that first blocks (%), at {TEMPS_C[0]} to {TEMPS_C[-1]} C in steps of {TEMPS_C[1] - TEMPS_C[0]}: "
        + "; ".join(f"{LABELS[n]} {losses(n)} (warming {directions[n]})" for n in CASES)
        + ". "
        + "".join(unstarted(n) for n in CASES)
        + (f"Controls failed: {'; '.join(failed)}." if failed else "All controls held.")
    )
    return {
        "id": "even",
        "title": "Evenly spread damage: does warming help or hurt?",
        "expectation": "None is judged: either direction is reported. Warming hurts if the loss that first blocks "
        f"is lower at {TEMPS_C[-1]} C than at {TEMPS_C[0]} C by more than {MARGIN:g} points and never rises by more "
        "than that between neighboring temperatures; helps is the reverse; otherwise mixed or no effect. "
        f"The status is reported if the {len(m['controls'])} controls hold and fail if one does not. A curve whose blocked runs "
        "include one where no node fired is not judged.",
        "result": result,
        "status": "fail" if failed else "reported",
        "evidence": "python -m hotshower.checks.even",
        "temps_c": list(TEMPS_C),
        "blocking_loss_pct": {name: list(curve) for name, curve in curves.items()},
        "failure_c": {n: {str(x): list(v) for x, v in rows.items()} for n, rows in equal.items()},
        "furthest_node_fired": {name: list(nodes) for name, nodes in m["furthest_node"].items()},
        "directions": dict(directions),
        "controls": dict(m["controls"]),
    }


def run():
    return report(measure())


if __name__ == "__main__":
    print(json.dumps(run(), indent=1))
