import pytest

from hotshower.checks import converge

POINT, OTHER = (12, 0), (20, 50)


def table(**changed):
    """All numerics agree at 38 C, except the named ones at POINT."""
    names = {name: name.replace(" ", "_") for name in converge.NUMERICS}
    return {name: {POINT: changed.get(key, (38.0, "ok")), OTHER: (37.0, "ok")} for name, key in names.items()}


def test_run_passes_and_has_the_agreed_fields():
    d = converge.run()
    assert set(d) == {"id", "title", "expectation", "result", "status", "evidence"}
    assert all(isinstance(v, str) and v for v in d.values())
    assert d["status"] == "pass", d["result"]


def test_numerics_are_really_finer():
    base, both = converge.NUMERICS["default"], converge.NUMERICS["both"]
    assert both.dt_ms == base.dt_ms / 2
    assert (both.exposed_cells, both.myelin_cells) == (2 * base.exposed_cells, 2 * base.myelin_cells)
    assert converge.NUMERICS["half time step"].exposed_cells == base.exposed_cells
    assert converge.NUMERICS["double spatial detail"].dt_ms == base.dt_ms


@pytest.mark.parametrize("name", ["half_time_step", "double_spatial_detail", "both"])
@pytest.mark.parametrize("shift,status", [(0.09, "pass"), (-0.09, "pass"), (0.11, "fail"), (-0.11, "fail")])
def test_rule_applies_to_every_refinement(name, shift, status):
    found, text = converge.judge(table(**{name: (38.0 + shift, "ok")}))
    assert found == status
    assert f"{shift:+.4f} C (at 12% loss, 0% block)" in text


@pytest.mark.parametrize("name", ["default", "both"])
@pytest.mark.parametrize("status", ["conducts_to_max", "fails_at_min"])
def test_missing_failure_temperature_fails(name, status):
    found, text = converge.judge(table(**{name: (None, status)}))
    assert found == "fail" and status in text
