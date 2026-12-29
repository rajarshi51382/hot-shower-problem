"""Runs four of the nine cases in full; the full table is printed by python -m hotshower.sensitivity.channels."""

import json
from dataclasses import asdict

import pytest

from hotshower.model import Params, failure_temperature, simulate
from hotshower.sensitivity import channels
from hotshower.sensitivity.channels import SPECS, TARGET_C, falls_with_loss, loss_at

RUN = ("baseline", "node_g_na_half", "exposed_g_na_double", "exposed_g_k_half")
SPEC = {s[0]: s for s in SPECS}
DENSITIES = ("node_g_na", "node_g_k", "exposed_g_na", "exposed_g_k")


@pytest.fixture(scope="module")
def found():
    return {c["id"]: c for c in channels.cases(RUN)}


def test_specs_are_one_change_each_up_and_down():
    assert len(SPEC) == len(SPECS) == 9 and SPECS[0][0] == "baseline" and SPECS[0][3] == {}
    default = asdict(Params())
    ratios = {}
    for id_, label, change, changes, why in SPECS[1:]:
        assert label and why and len(changes) == 1
        ((name, value),) = changes.items()
        assert id_.startswith(name)
        # the text shown to readers names the values actually used
        assert f"{value:g} instead of {default[name]:g} S/cm²" in change
        different = {k for k, v in asdict(Params(**changes)).items() if v != default[k]}
        assert different == {name}
        ratios.setdefault(name, []).append(value / default[name])
    assert set(ratios) == set(DENSITIES)
    assert all(r == pytest.approx([0.5, 2.0]) for r in ratios.values())
    assert len({s[1] for s in SPECS}) == len({s[2] for s in SPECS}) == 9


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
        assert c["loss_at_37_5c"] is None or 8 <= c["loss_at_37_5c"] <= 20


@pytest.mark.parametrize("id_", RUN)
def test_temperatures_and_crossing_match_direct_runs(found, id_):
    c, p = found[id_], Params(**SPEC[id_][3])
    ends = {"conducts_to_max": (channels.T_MAX_C, True), "fails_at_min": (channels.T_MIN_C, False)}
    for loss, t, s in zip(c["loss_pct"], c["failure_temp_c"], c["status"]):
        if t is None:
            temp, conducts = ends[s]
            assert simulate(loss, temp, 0, "all", p).arrives == conducts
        else:
            assert simulate(loss, t - 0.002, 0, "all", p).arrives
            assert not simulate(loss, t + 0.002, 0, "all", p).arrives


@pytest.mark.parametrize("id_", RUN)
def test_crossing_is_checked_against_direct_runs(found, id_):
    """The interpolated loss either matches direct runs at 37.5 C or the case carries a flag saying it does not."""
    c, p = found[id_], Params(**SPEC[id_][3])
    x, switches = c["loss_at_37_5c"], c["switches_at_37_5c"]
    half = channels.FINE_STEP_PCT / 2
    for s in switches:  # each reported change is real
        assert simulate(s - half, TARGET_C, 0, "all", p).arrives != simulate(s + half, TARGET_C, 0, "all", p).arrives
    # an independent, coarser look: between reported changes the outcome must not change
    edges = [8, *switches, 20]
    for lo, hi in zip(edges, edges[1:]):
        inside = [lo + (hi - lo) * f for f in (0.2, 0.5, 0.8)]
        assert len({simulate(v, TARGET_C, 0, "all", p).arrives for v in inside}) == 1
    clean = len(switches) == (x is not None) and (x is None or abs(x - switches[0]) <= channels.AGREE_PCT)
    if len(switches) <= 1 and clean and c["falls_with_loss"]:
        assert c["flag"] is None
    else:
        assert c["flag"]
    if x is not None and switches:
        assert switches[0] - 1 <= x <= switches[-1] + 1  # even a flagged value lies near the true changes


def test_flag_for():
    ok, flag_for = ["ok"] * 3, channels.flag_for
    assert flag_for([39.0, 38.0, 37.0], ok, 11.0, [11.05]) is None
    assert flag_for([39.0, 38.5, 38.0], ok, None, []) is None
    assert "does not fall" in flag_for([39.0, 37.0, 38.0], ok, 9.5, [9.5])
    assert "3 times" in flag_for([39.0, 38.0, 37.0], ok, 11.0, [10.5, 10.7, 11.0])
    assert "disagree" in flag_for([39.0, 38.5, 38.0], ok, None, [11.0])
    assert "disagree" in flag_for([39.0, 38.0, 37.0], ok, 11.0, [])
    assert "more than" in flag_for([39.0, 38.0, 37.0], ok, 11.0, [11.4])


def test_baseline_is_the_default_model(found):
    for loss, t in zip((8, 14, 20), found["baseline"]["failure_temp_c"][::3]):
        assert failure_temperature(loss, t_min=channels.T_MIN_C, t_max=channels.T_MAX_C)[0] == pytest.approx(t, abs=0.001)


def test_halving_exposed_potassium_equals_half_block(found):
    """The drug scales exposed-membrane potassium density, so a 50% block is the same model by another route."""
    c = found["exposed_g_k_half"]
    for loss, t in zip(c["loss_pct"], c["failure_temp_c"]):
        blocked, status = failure_temperature(loss, 50, t_min=channels.T_MIN_C, t_max=channels.T_MAX_C)
        assert status == "ok" and blocked == pytest.approx(t, abs=0.001)
    assert all(a > b for a, b in zip(c["failure_temp_c"], found["baseline"]["failure_temp_c"]))


def test_loss_at():
    assert loss_at(37.5, (8, 10, 12), (39.0, 38.0, 37.0)) == pytest.approx(11.0)
    assert loss_at(37.5, (8, 10), (37.5, 36.0)) == 8
    assert loss_at(37.5, (8, 10), (39.0, 37.5)) == 10
    assert loss_at(37.5, (8, 10), (39.0, 38.0)) is None  # never gets that low
    assert loss_at(37.5, (8, 10), (37.0, 36.0)) is None  # already below at the start
    assert loss_at(37.5, (8, 10), (None, 37.0)) is None  # one side unknown
    assert loss_at(37.5, (8, 10, 12), (None, 38.0, 37.0)) == pytest.approx(11.0)
    assert loss_at(37.5, (8, 10, 12, 14), (38.0, 37.0, 38.0, 37.0)) == pytest.approx(9.0)  # first crossing


def test_non_monotonic_lines_are_flagged():
    ok = ["ok"] * 3
    assert falls_with_loss([39.0, 38.0, 37.0], ok)
    assert not falls_with_loss([39.0, 37.0, 38.0], ok)
    assert not falls_with_loss([39.0, 38.0, 38.0], ok)
    assert falls_with_loss([None, None, 40.0], ["conducts_to_max"] * 2 + ["ok"])
    assert falls_with_loss([30.0, None, None], ["ok"] + ["fails_at_min"] * 2)
    assert not falls_with_loss([None, 30.0], ["fails_at_min", "ok"])
    assert not falls_with_loss([40.0, None], ["ok", "conducts_to_max"])
