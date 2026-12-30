import json

import pytest

from hotshower.checks import kblock
from hotshower.checks.kblock import BLOCKS, GRID_C, LOSSES, summarize, violations


def made_up(gains):
    """Measurements for a clean fiber that fails at 38 C, or that much higher with the drug."""
    temps = {(x, k): 38.0 + gains.get(k, 0) for x in LOSSES for k in (0, *BLOCKS)}
    return (
        {job: (t, "ok") for job, t in temps.items()},
        {(x, t, k): t < temps[x, k] for x in LOSSES for t in GRID_C for k in (0, *BLOCKS)},
    )


def test_rule_accepts_a_clear_gain():
    assert violations(*made_up({25: 0.5, 50: 1.0})) == []


@pytest.mark.parametrize("gains", [{}, {25: 0.05, 50: 1.0}, {25: 0.5, 50: 0.05}, {25: -1.0, 50: -2.0}])
def test_rule_rejects_no_tiny_or_reversed_gain(gains):
    assert len(violations(*made_up(gains))) >= len(LOSSES)


def test_one_bad_point_is_enough_to_fail():
    failures, arrivals = made_up({25: 0.5, 50: 1.0})
    failures[20, 50] = failures[20, 0]
    report = summarize(failures, arrivals, {})
    assert report["status"] == "fail" and "20% loss, 50% block" in report["result"]


def test_signal_lost_away_from_the_first_failure_is_caught():
    failures, arrivals = made_up({25: 0.5, 50: 1.0})
    arrivals[12, 35.0, 25] = False
    assert violations(failures, arrivals) == ["12% loss, 25% block: drug stops the signal at [35.0] C"]


def test_missing_failure_temperatures():
    failures, arrivals = made_up({25: 0.5, 50: 1.0})
    failures[8, 50] = (None, "conducts_to_max")
    assert violations(failures, arrivals) == []
    failures[8, 0] = (None, "conducts_to_max")
    assert len(violations(failures, arrivals)) == 2
    failures[8, 0], failures[8, 50] = (38.0, "ok"), (None, "fails_at_min")
    assert len(violations(failures, arrivals)) == 1


def test_model_result():
    report = kblock.run()
    assert set(report) == {"id", "title", "expectation", "result", "status", "evidence"}
    assert json.loads(json.dumps(report)) == report
    assert report["status"] == "pass", report["result"]
    # The limits of the finding must travel with it
    assert all(name in report["result"] for name in kblock.OTHER_SETTINGS)
