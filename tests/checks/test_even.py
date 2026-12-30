import copy
import json
from dataclasses import replace

import pytest

from hotshower.checks import even
from hotshower.model import Params, simulate


@pytest.fixture(scope="module")
def measured():
    return even.measure()


@pytest.fixture(scope="module")
def report(measured):
    return even.report(measured)


def test_report_is_complete_and_serializable(report):
    assert {"id", "title", "expectation", "result", "status", "evidence"} <= set(report)
    assert report["id"] == "even"
    assert all(isinstance(report[k], str) and report[k] for k in ("title", "expectation", "result", "evidence"))
    json.dumps(report, allow_nan=False)


def test_status_follows_the_written_rule(report):
    """Either direction is acceptable, so the outcome itself is not pinned and "pass" is never used."""
    assert report["status"] == ("reported" if all(report["controls"].values()) else "fail")
    assert len(report["controls"]) == 4
    assert set(report["blocking_loss_pct"]) == set(even.CASES)
    for name, curve in report["blocking_loss_pct"].items():
        assert len(curve) == len(even.TEMPS_C)
        nodes = report["furthest_node_fired"][name]
        assert len(nodes) == len(curve)
        expected = even.direction(curve) if even.started(nodes) else even.NOT_JUDGED
        assert report["directions"][name] == expected
        assert f"warming {expected}" in report["result"]


def test_a_curve_with_a_failed_start_is_not_judged(measured, report):
    """Block counts as conduction block only if a signal started. Judged curves must all pass that."""
    assert even.started([None, 3, 15]) and not even.started([3, 0, 15])
    control = report["controls"]["a signal starts in every blocked run that is judged"]
    assert control == all(even.started(report["furthest_node_fired"][name]) for name in even.JUDGED)
    broken = copy.deepcopy(measured)
    broken["furthest_node"]["even_all"] = [0] * len(even.TEMPS_C)
    broken["directions"]["even_all"] = even.NOT_JUDGED
    out = even.report(broken)
    assert "no node fired" in out["result"] and "warming not judged" in out["result"]


def test_a_failed_control_fails_the_check(measured):
    for name in measured["controls"]:
        broken = copy.deepcopy(measured)
        broken["controls"][name] = False
        out = even.report(broken)
        assert out["status"] == "fail" and name in out["result"]


def test_the_two_patterns_differ_only_as_described():
    """Same segments, same fiber, same waiting time: only the pattern, or the pattern and placement, differ."""
    assert replace(even.EVEN_THREE, damage_pattern="paranodal") == even.PARANODAL
    assert even.PARANODAL == Params(t_stop_ms=even.WINDOW_MS)
    assert even.PARANODAL.lesion_segments == Params().lesion_segments
    assert replace(even.EVEN_ALL, lesion_segments=even.EVEN_THREE.lesion_segments) == even.EVEN_THREE
    assert even.EVEN_ALL.lesion_segments == tuple(range(1, Params().n_nodes))
    assert replace(even.EVEN_REST, lesion_segments=even.EVEN_THREE.lesion_segments) == even.EVEN_THREE
    assert even.EVEN_REST.lesion_segments == tuple(range(2, Params().n_nodes))  # stimulated end intact


def test_reported_loss_separates_conduction_from_block(report):
    params = even.CASES
    for name, curve in report["blocking_loss_pct"].items():
        for temp, loss in list(zip(even.TEMPS_C, curve))[::4]:
            if loss is None:
                assert simulate(even.MAX_LOSS, temp, params=params[name]).arrives
            else:
                assert simulate(loss - 0.02, temp, params=params[name]).arrives
                assert not simulate(loss + 0.02, temp, params=params[name]).arrives


def test_tolerated_loss_search(monkeypatch):
    class Fake:
        def __init__(self, arrives):
            self.arrives = arrives

    monkeypatch.setattr(even, "simulate", lambda loss, temp, params=None: Fake(loss < temp))
    assert even.tolerated_loss(37.3, None) == pytest.approx(37.3, abs=0.01)
    assert even.tolerated_loss(200, None) is None  # nothing up to MAX_LOSS blocks
    assert even.tolerated_loss(0, None) == 0.0  # blocked even when undamaged


@pytest.mark.parametrize(
    "losses, expected",
    [
        ([50, 40, 30], "hurts"),
        ([50, 50.05, 30], "hurts"),  # a rise inside the margin does not count
        ([30, 40, 50], "helps"),
        ([None, None, 90], "hurts"),  # None means above the scan limit
        ([90, None, None], "helps"),
        ([30, 50, 40], "mixed"),
        ([50, 30, 40], "mixed"),
        ([40, 50, 40], "mixed"),
        ([40, 40.05, 40], "no effect"),
        ([None, None, None], "no effect"),
    ],
)
def test_direction_rule(losses, expected):
    assert even.direction(losses) == expected
