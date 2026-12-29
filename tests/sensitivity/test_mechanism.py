"""Runs a few cases in full; the full table is printed by python -m hotshower.sensitivity.mechanism."""

import json
from dataclasses import fields

import pytest

from hotshower.model import Params, simulate
from hotshower.sensitivity import mechanism
from hotshower.sensitivity.mechanism import SPECS, TARGET_C, falls_with_loss, loss_at

RUN = ("baseline", "heat_na_inactivation", "heat_k_channels", "q10_na_inactivation_low", "k_gate_power_2")
SPEC = {s[0]: s for s in SPECS}


@pytest.fixture(scope="module")
def found():
    return {c["id"]: c for c in mechanism.cases(RUN)}


def test_specs_cover_the_requested_changes():
    assert len(SPEC) == len(SPECS) and SPECS[0][0] == "baseline"
    assert {s[3] for s in SPECS} == {"all", "na_inactivation", "k_channels"}
    default = Params()
    varied = {}
    for id_, label, change, mech, changes, why in SPECS:
        assert label and change and why
        # exactly one difference from the baseline; the gate power is one choice stored for two membranes
        assert id_ == "baseline" or (mech != "all") + len({k.replace("exposed_k", "node_k") for k in changes}) == 1
        for name, value in changes.items():
            assert value != getattr(default, name), f"{id_} changes nothing"
            varied.setdefault(name, {getattr(default, name)}).add(value)
    assert {f.name for f in fields(Params) if f.name.startswith("q10_")} <= set(varied)
    assert {1.2, 1.3, 1.4} <= varied["q10_conductance"]
    assert varied["node_k_power"] == varied["exposed_k_power"] == {2, 4}
    assert len(varied["node_g_k"]) >= 3


def test_format(found):
    assert tuple(found) == RUN
    json.dumps(list(found.values()), allow_nan=False)
    for c in found.values():
        assert c["loss_pct"] == [8, 10, 12, 14, 16, 18, 20]
        assert len(c["failure_temp_c"]) == len(c["status"]) == 7
        for t, s in zip(c["failure_temp_c"], c["status"]):
            assert (t is not None) == (s == "ok")


@pytest.mark.parametrize("id_", RUN)
def test_temperatures_and_crossing_match_direct_runs(found, id_):
    c, (_, _, _, mech, changes, _) = found[id_], SPEC[id_]
    p = Params(**changes)
    ends = {"conducts_to_max": (mechanism.T_MAX_C, True), "fails_at_min": (mechanism.T_MIN_C, False)}
    for loss, t, s in zip(c["loss_pct"], c["failure_temp_c"], c["status"]):
        if t is None:
            temp, conducts = ends[s]
            assert simulate(loss, temp, 0, mech, p).arrives == conducts
        else:
            assert simulate(loss, t - 0.002, 0, mech, p).arrives
            assert not simulate(loss, t + 0.002, 0, mech, p).arrives
    x = c["loss_at_37_5c"]
    if x is not None:
        assert simulate(x - 0.15, TARGET_C, 0, mech, p).arrives
        assert not simulate(x + 0.15, TARGET_C, 0, mech, p).arrives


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
