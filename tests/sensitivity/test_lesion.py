"""Runs every lesion case in full (about a minute); the table is printed by python -m hotshower.sensitivity.lesion."""

import json

import pytest

from hotshower.model import Params, simulate
from hotshower.sensitivity import lesion
from hotshower.sensitivity.lesion import SPECS, TARGET_C, falls_with_loss, loss_at

SPEC = {s[0]: s for s in SPECS}


@pytest.fixture(scope="module")
def found():
    return {c["id"]: c for c in lesion.cases()}


def test_specs_cover_the_requested_changes():
    assert len(SPEC) == len(SPECS) and SPECS[0][0] == "baseline" and SPECS[0][3] == {}
    default = Params()
    segments, sets = {default.lesion_segments}, {default.coefficient_set}
    for id_, label, change, changes, why in SPECS:
        assert label and change and why
        assert id_ == "baseline" or len(changes) == 1, f"{id_} is not a single change"
        for name, value in changes.items():
            assert value != getattr(default, name), f"{id_} changes nothing"
        segments.add(changes.get("lesion_segments", default.lesion_segments))
        sets.add(changes.get("coefficient_set", default.coefficient_set))
    assert sets == {"proposal", "woo2010"}
    by_count = {len(s): s for s in segments}
    assert sorted(by_count) == [1, 2, 3, 4, 5] and len(segments) == 5
    for n, s in by_count.items():
        assert s == tuple(range(s[0], s[0] + n)), "damaged segments must be neighbors"
        assert n == 1 or set(by_count[n - 1]) < set(s), "each lesion must contain the next smaller one"
        # at least four healthy nodes before and after, so the ends do not interfere
        assert s[0] >= 5 and s[-1] + 1 <= default.n_nodes - 4


def test_format(found):
    assert list(found) == [s[0] for s in SPECS]
    json.dumps(list(found.values()), allow_nan=False)
    for c in found.values():
        assert {"id", "label", "change", "loss_at_37_5c", "justification", "falls_with_loss"} <= set(c)
        assert c["loss_pct"] == [8, 10, 12, 14, 16, 18, 20]
        assert len(c["failure_temp_c"]) == len(c["status"]) == 7
        for t, s in zip(c["failure_temp_c"], c["status"]):
            assert (t is not None) == (s == "ok")
        assert c["falls_with_loss"] == falls_with_loss(c["failure_temp_c"], c["status"])
        if c["loss_at_37_5c"] is None:
            temps = [t for t in c["failure_temp_c"] if t is not None]
            # null only when the line never passes through 37.5 C between two known points
            assert not any(a > TARGET_C >= b for a, b in zip(temps, temps[1:])) or None in c["failure_temp_c"]
        else:
            assert 8 <= c["loss_at_37_5c"] <= 20


@pytest.mark.parametrize("id_", list(SPEC))
def test_temperatures_and_crossing_match_direct_runs(found, id_):
    c, p = found[id_], Params(**SPEC[id_][3])
    ends = {"conducts_to_max": (lesion.T_MAX_C, True), "fails_at_min": (lesion.T_MIN_C, False)}
    for loss, t, s in zip(c["loss_pct"], c["failure_temp_c"], c["status"]):
        if t is None:
            temp, conducts = ends[s]
            assert simulate(loss, temp, 0, "all", p).arrives == conducts
        else:
            assert simulate(loss, t - 0.002, 0, "all", p).arrives
            assert not simulate(loss, t + 0.002, 0, "all", p).arrives
    x = c["loss_at_37_5c"]
    if x is not None:  # the straight-line estimate must be within 0.15 points of loss of the model's own answer
        assert simulate(x - 0.15, TARGET_C, 0, "all", p).arrives
        assert not simulate(x + 0.15, TARGET_C, 0, "all", p).arrives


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
