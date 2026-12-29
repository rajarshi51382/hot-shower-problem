"""Rescue by cooling: does a damaged fiber that is blocked when warm conduct when cooled?

Pass rule, written before this check was first run. For every loss in LOSSES_PCT:
  1. the signal is blocked at WARM_C (42 C) and arrives at COOL_C (30 C); and
  2. going down from 42 to 30 C in 0.5 C steps, it switches from blocked to arriving once and
     never blocks again.
The undamaged fiber must arrive at every one of those temperatures, so that damage is what blocks it.
Anything else is a fail.

The rule was not blind. The baseline failure temperatures in hotshower/model/NOTES.md (34.6 to 41.5 C
for these losses) were already known, so a pass at the two end temperatures was foreseeable.

30 C is the cool temperature in the rat experiment the proposal cites as [6] (Smith 1994), as the
proposal describes it; that paper was not read here. 42 C is an assumption: a round value hot enough to
block the mildest loss. The experiment's own pair, 37 and 30 C, is reported but is not part of the rule.
So are two parameter variants that lower the failure line.

Limits: each temperature is a separate run of a fiber that starts at rest. The model has no injury and
no memory, so recovery cannot depend on having been warm. The check shows that cooler fibers conduct,
not that real tissue recovers.
"""

from dataclasses import replace

from hotshower.model import Params, simulate

LOSSES_PCT = (8, 10, 12, 14, 16, 18, 20)
WARM_C, BODY_C, COOL_C = 42.0, 37.0, 30.0
STEP_C = 0.5
TEMPS_C = tuple(WARM_C - i * STEP_C for i in range(round((WARM_C - COOL_C) / STEP_C) + 1))
VARIANTS = {
    "potassium gate n^2": replace(Params(), node_k_power=2, exposed_k_power=2),
    "exposed capacitance 2 uF/cm2": replace(Params(), exposed_capacitance=2.0),
}


def rescued(arrivals):
    """Arrivals ordered from warm to cool: blocked first, then arriving, with a single switch."""
    switches = sum(a != b for a, b in zip(arrivals, arrivals[1:]))
    return not arrivals[0] and arrivals[-1] and switches == 1


def _list(losses):
    return ", ".join(map(str, losses)) + "%" if losses else "none"


def run() -> dict:
    healthy_ok = all(simulate(0, t).arrives for t in TEMPS_C)
    sweeps = {x: [simulate(x, t).arrives for t in TEMPS_C] for x in LOSSES_PCT}
    good = [x for x in LOSSES_PCT if rescued(sweeps[x])]
    bad = [x for x in LOSSES_PCT if x not in good]

    warmest = [f"{x}%: {next((t for t, a in zip(TEMPS_C, sweeps[x]) if a), None)}" for x in good]
    body, cool = TEMPS_C.index(BODY_C), TEMPS_C.index(COOL_C)
    blocked_at_body = [x for x in LOSSES_PCT if not sweeps[x][body]]
    text = [
        f"{len(good)} of {len(LOSSES_PCT)} loss values were rescued (not rescued: {_list(bad)}).",
        f"The undamaged fiber {'conducted' if healthy_ok else 'did not conduct'} at every temperature.",
        f"Warmest tested temperature that conducts, in C: {'; '.join(warmest) or 'none'}.",
        f"Blocked at 37 C: {_list(blocked_at_body)}; "
        f"of these, conducting at 30 C: {_list([x for x in blocked_at_body if sweeps[x][cool]])}.",
    ]
    for name, p in VARIANTS.items():
        stuck = [x for x in LOSSES_PCT if not simulate(x, COOL_C, params=p).arrives]
        text.append(f"With {name} (not part of the rule), still blocked at 30 C: {_list(stuck)}.")
    text.append("Each temperature is a separate run, and the model contains no injury process.")

    return {
        "id": "rescue_by_cooling",
        "title": "Cooling restores a blocked signal",
        "expectation": f"At {LOSSES_PCT[0]}-{LOSSES_PCT[-1]}% loss, a fiber blocked at {WARM_C:g} C conducts at "
        f"{COOL_C:g} C, switching once on the way down; an undamaged fiber conducts throughout.",
        "result": " ".join(text),
        "status": "pass" if healthy_ok and not bad else "fail",
        "evidence": "python -m hotshower.checks.cooling",
    }


if __name__ == "__main__":
    for key, value in run().items():
        print(f"{key}: {value}")
