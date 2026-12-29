from types import SimpleNamespace

import pytest

from hotshower.checks import cooling


def run_with(monkeypatch, arrives):
    fake = lambda loss, temp, params=None: SimpleNamespace(arrives=arrives(loss, temp))  # noqa: E731
    monkeypatch.setattr(cooling, "simulate", fake)
    return cooling.run()


def test_real_model():
    r = cooling.run()
    assert set(r) == {"id", "title", "expectation", "result", "status", "evidence"}
    assert all(isinstance(v, str) and v for v in r.values())
    assert r["status"] == "pass", r["result"]


def test_temperatures_cover_the_stated_range():
    assert (cooling.TEMPS_C[0], cooling.TEMPS_C[-1], len(cooling.TEMPS_C)) == (42.0, 30.0, 25)


def test_rule_accepts_a_simple_failure_line(monkeypatch):
    assert run_with(monkeypatch, lambda x, t: x == 0 or t < 38)["status"] == "pass"


@pytest.mark.parametrize(
    "arrives",
    [
        lambda x, t: True,  # never blocked
        lambda x, t: x == 0,  # cooling never helps
        lambda x, t: x == 0 or t > 38,  # heat helps
        lambda x, t: t < 38,  # undamaged fiber blocks too
        lambda x, t: x == 0 or (t < 38 and t != 34),  # blocks again on the way down
        lambda x, t: x == 0 or (t < 38 and x != 20),  # one loss value is not rescued
    ],
)
def test_rule_rejects(monkeypatch, arrives):
    assert run_with(monkeypatch, arrives)["status"] == "fail"
