import json

import pytest

from hotshower.checks import speed
from hotshower.model import Params, simulate


def test_report_matches_model_and_rule():
    out = speed.run()
    assert set(out) == {"id", "title", "expectation", "result", "status", "evidence"}
    json.dumps(out)
    r = simulate(0, 37)
    assert out["result"].startswith(f"{r.velocity_m_s:.1f} m/s")
    assert out["status"] == speed.judge(r.arrives, r.velocity_m_s, Params().fiber_diameter_um)


@pytest.mark.parametrize(
    "arrives,velocity,expected",
    [(True, 68.9, "fail"), (True, 69.1, "pass"), (True, 85.4, "pass"), (True, 85.6, "fail"), (False, None, "fail")],
)
def test_rule(arrives, velocity, expected):
    assert speed.judge(arrives, velocity, 15.0) == expected
