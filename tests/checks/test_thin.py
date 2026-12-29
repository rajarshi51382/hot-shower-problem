import json

import pytest

from hotshower.checks import thin
from hotshower.model import Params, failure_temperature, simulate


@pytest.fixture(scope="module")
def report():
    return thin.run()


def test_report_is_complete_and_serializable(report):
    assert {"id", "title", "expectation", "result", "status", "evidence"} <= set(report)
    assert report["id"] == "thin"
    json.dumps(report, allow_nan=False)


def test_status_follows_the_written_rule(report):
    """Recomputed here from the reported temperatures. The outcome itself is not pinned."""
    reference = report["fibers"][0]["failure_c"]
    at = report["losses_pct"].index(12)
    ok = True
    for fiber in report["fibers"]:
        line = fiber["failure_c"]
        if None in line:
            ok = False
            continue
        drops = [a - b for a, b in zip(line, line[1:])]
        ok &= all(d > 0 for d in drops) and drops == sorted(set(drops), reverse=True)
        ok &= all(abs(t - line[at] - r + reference[at]) <= 1.0 for t, r in zip(line, reference))
        ok &= simulate(0, max(line), params=Params().scaled_to(fiber["fiber_diameter_um"])).arrives
    assert report["status"] == ("pass" if ok else "fail")


def test_reported_temperature_separates_conduction_from_block(report):
    for fiber in report["fibers"]:
        params = Params().scaled_to(fiber["fiber_diameter_um"])
        for loss, temp in zip(report["losses_pct"], fiber["failure_c"]):
            if temp is not None:
                assert simulate(loss, temp - 0.01, params=params).arrives
                assert not simulate(loss, temp + 0.01, params=params).arrives


def test_reference_is_the_default_fiber(report):
    first = report["fibers"][0]
    assert Params().scaled_to(first["fiber_diameter_um"]) == Params()
    assert first["failure_c"][2] == failure_temperature(12)[0]


CURVE = [41.0, 39.0, 37.5, 36.4, 35.6, 35.0, 34.6]


@pytest.mark.parametrize(
    "line, problem",
    [
        (CURVE, None),
        ([t + 20 for t in CURVE], None),  # a shift keeps the shape
        ([None, *CURVE[1:]], "no failure temperature"),
        ([*CURVE[:-1], CURVE[-2] + 0.1], "does not fall"),
        ([41.0, 40.0, 39.0, 38.0, 37.0, 36.0, 35.0], "does not flatten"),
        ([37.5 + 1.5 * (t - 37.5) for t in CURVE], "shape differs"),
    ],
)
def test_judge_catches_each_kind_of_failure(line, problem):
    problems, _ = thin.judge(line, CURVE)
    assert any(problem in p for p in problems) if problem else problems == []
