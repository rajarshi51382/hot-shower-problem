"""Runs a few cases in full; the full table is printed by python -m hotshower.sensitivity.passive."""

import json
import math

import pytest

from hotshower.model import Params, simulate
from hotshower.sensitivity import passive
from hotshower.sensitivity.passive import SPECS, TARGET_C, falls_with_loss, loss_at

# one capacitance, one leak, one resistance case, and one that leaves the temperature range
RUN = ("node_capacitance_1", "exposed_capacitance_2", "myelin_leak_frijns", "axial_resistivity_100")  # in SPECS order
SPEC = {s[0]: s for s in SPECS}
PARAMETERS = {
    "node_capacitance", "exposed_capacitance", "myelin_membrane_capacitance",
    "node_g_leak", "exposed_g_leak", "myelin_membrane_g", "axial_resistivity_ohm_cm",
}  # fmt: skip


@pytest.fixture(scope="module")
def found():
    return {c["id"]: c for c in passive.cases(RUN)}


def test_specs_vary_each_parameter_up_and_down_one_at_a_time():
    assert len(SPEC) == len(SPECS)
    default = Params()
    varied = {}
    for id_, label, change, changes, why in SPECS:
        assert label and change and why
        ((name, value),) = changes.items()  # exactly one difference from the default
        varied.setdefault(name, []).append(value)
        # the text shown to readers names the same numbers the run uses
        assert f"{value:g} instead of {getattr(default, name):g} " in change, id_
        factor = value / getattr(default, name)
        if "Assumption: half the default" in why or "Assumption: twice the default" in why:
            assert factor == (0.5 if "half the default" in why else 2.0), id_
    assert set(varied) == PARAMETERS
    for name, values in varied.items():
        assert min(values) < getattr(default, name) < max(values), f"{name} is not varied both ways"


def test_sizes_taken_from_sources_follow_from_the_numbers_quoted():
    p = Params()
    node_area_cm2 = math.pi * p.node_diameter_um * p.node_length_um * 1e-8
    assert node_area_cm2 * p.node_capacitance * 1e6 == pytest.approx(0.66, abs=0.005)  # pF, as NOTES.md says
    assert 1.4e-6 / node_area_cm2 == pytest.approx(SPEC["node_capacitance_4_2"][3]["node_capacitance"], rel=0.02)
    assert 24e-9 / node_area_cm2 == pytest.approx(SPEC["node_leak_0_0728"][3]["node_g_leak"], rel=0.01)
    assert 43e-9 / node_area_cm2 == pytest.approx(SPEC["node_leak_0_130"][3]["node_g_leak"], rel=0.01)
    assert 2.4 / 2.05 == pytest.approx(SPEC["myelin_capacitance_1_17"][3]["myelin_membrane_capacitance"], abs=0.005)
    assert p.myelin_membrane_g * 488 / 139 == pytest.approx(SPEC["myelin_leak_frijns"][3]["myelin_membrane_g"], rel=0.01)


def test_format(found):
    assert tuple(found) == RUN
    json.dumps(list(found.values()), allow_nan=False)
    for c in found.values():
        assert {"id", "label", "change", "loss_at_37_5c", "justification", "falls_with_loss"} <= set(c)
        assert c["loss_pct"] == [8, 10, 12, 14, 16, 18, 20]
        assert len(c["failure_temp_c"]) == len(c["status"]) == 7
        for t, s in zip(c["failure_temp_c"], c["status"]):
            assert (t is not None) == (s == "ok")
        assert c["falls_with_loss"] == falls_with_loss(c["failure_temp_c"], c["status"])


@pytest.mark.parametrize("id_", RUN)
def test_temperatures_and_crossing_match_direct_runs(found, id_):
    c, p = found[id_], Params(**SPEC[id_][3])
    ends = {"conducts_to_max": (passive.T_MAX_C, True), "fails_at_min": (passive.T_MIN_C, False)}
    for loss, t, s in zip(c["loss_pct"], c["failure_temp_c"], c["status"]):
        if t is None:
            temp, conducts = ends[s]
            assert simulate(loss, temp, 0, "all", p).arrives == conducts
        else:
            assert simulate(loss, t - 0.002, 0, "all", p).arrives
            assert not simulate(loss, t + 0.002, 0, "all", p).arrives
    x = c["loss_at_37_5c"]
    if x is None:  # null must mean the line never reaches 37.5 C inside 8-20% loss
        assert simulate(8, TARGET_C, 0, "all", p).arrives == simulate(20, TARGET_C, 0, "all", p).arrives
    else:
        assert 8 <= x <= 20
        assert simulate(x - 0.15, TARGET_C, 0, "all", p).arrives
        assert not simulate(x + 0.15, TARGET_C, 0, "all", p).arrives


def test_the_changes_reach_the_model(found):
    """Each run case must differ from the default at 12% loss, so a parameter that is silently ignored is caught.

    The smallest real shift here is 0.02 C (node capacitance), so the window is 0.004 C either side.
    """
    for c in found.values():
        t = c["failure_temp_c"][2]
        base = simulate(12, (t if t is not None else passive.T_MIN_C) - 0.004, 0, "all", Params()).arrives
        moved = simulate(12, (t if t is not None else passive.T_MIN_C) + 0.004, 0, "all", Params()).arrives
        assert base == moved, f"{c['id']} fails at the same temperature as the default"


def test_loss_at():
    assert loss_at(37.5, (8, 10, 12), (39.0, 38.0, 37.0)) == pytest.approx(11.0)
    assert loss_at(37.5, (8, 10), (37.5, 36.0)) == 8
    assert loss_at(37.5, (8, 10), (39.0, 37.5)) == 10
    assert loss_at(37.5, (8, 10), (39.0, 38.0)) is None  # never gets that low
    assert loss_at(37.5, (8, 10), (37.0, 36.0)) is None  # already below at the start
    assert loss_at(37.5, (8, 10), (None, 37.0)) is None  # one side unknown
    assert loss_at(37.5, (8, 10, 12), (None, 38.0, 37.0)) == pytest.approx(11.0)


def test_non_monotonic_lines_are_flagged():
    ok = ["ok"] * 3
    assert falls_with_loss([39.0, 38.0, 37.0], ok)
    assert not falls_with_loss([39.0, 37.0, 38.0], ok)
    assert not falls_with_loss([39.0, 38.0, 38.0], ok)
    assert falls_with_loss([None, None, 40.0], ["conducts_to_max"] * 2 + ["ok"])
    assert falls_with_loss([30.0, None, None], ["ok"] + ["fails_at_min"] * 2)
    assert not falls_with_loss([None, 30.0], ["fails_at_min", "ok"])
    assert not falls_with_loss([40.0, None], ["ok", "conducts_to_max"])
