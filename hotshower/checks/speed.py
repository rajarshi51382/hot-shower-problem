"""Check 1: does the healthy fiber conduct at a normal speed at 37 C?

Pass rule: simulate(0, 37) must arrive, and its speed divided by the outer fiber diameter must
lie within the published 4.6 to 5.7 m/s per um, ends included. For the default 15 um fiber
that is 69.0 to 85.5 m/s. No extra tolerance is added.

The rule was fixed before this check was run, but not blind: the model's notes already gave
about 58 m/s, so it was known that this rule would fail. The range comes from the source, and
was not widened to fit. It is already lenient: 4.6 is the factor for small fibers, while a
15 um fiber belongs to the large class, where the source gives 5.6 to 5.7.

Source: Boyd IA, Kalu KU. J Physiol 1979;289:277-297, doi:10.1113/jphysiol.1979.sp012737.
Cat hind limb; speed over total diameter was 5.7 for group I muscle afferents, 5.6 for large
skin afferents and 4.6 for smaller myelinated fibers.
Restated in Arbuthnott ER, Boyd IA, Kalu KU. J Physiol 1980;308:125-157,
doi:10.1113/jphysiol.1980.sp013465, which also gives speed = about 2.5 x axon perimeter (um)
"in rat, cat and man".
Access: abstracts only, through PubMed. Neither paper was read in full. The abstracts do not
state the recording temperature, so treating the factors as body-temperature values is an
assumption.

Two limits, neither used to move the rule. The factors divide speed by diameters measured in
fixed, embedded tissue (the 1979 abstract says so); if living fibers are wider, the factor for a
living 15 um fiber would be lower, which would favor the model. The 1980 axon-perimeter relation
gives about 2.5 x pi x 10.5 = 82 m/s for this model's 10.5 um axon, inside the range used here.
"""

from hotshower.model import Params, simulate

FACTOR_RANGE = (4.6, 5.7)  # m/s per um of outer diameter


def judge(arrives, velocity_m_s, diameter_um):
    low, high = (f * diameter_um for f in FACTOR_RANGE)
    return "pass" if arrives and low <= velocity_m_s <= high else "fail"


def run():
    params = Params()
    d = params.fiber_diameter_um
    r = simulate(0, 37, params=params)
    low, high = (f * d for f in FACTOR_RANGE)
    if r.arrives:
        v = r.velocity_m_s
        result = f"{v:.1f} m/s, or {v / d:.2f} m/s per um"
        if v < low:
            result += f". This is {100 * (1 - v / low):.0f}% below the bottom of the published range"
        elif v > high:
            result += f". This is {100 * (v / high - 1):.0f}% above the top of the published range"
    else:
        result = "The signal did not arrive"
    return {
        "id": "speed",
        "title": "Healthy fiber conducts at normal speed at 37 °C",
        "expectation": (
            f"{low:.1f} to {high:.1f} m/s for a {d:g} um fiber: 4.6 to 5.7 m/s per um of diameter, "
            "measured in cat nerve (Boyd & Kalu 1979, abstract only)"
        ),
        "result": result,
        "status": judge(r.arrives, r.velocity_m_s, d),
        "evidence": "hotshower/checks/speed.py",
    }
