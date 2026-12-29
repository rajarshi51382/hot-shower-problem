"""The assembly step: merging groups and the computed summary. Runs no simulation."""

import json

import pytest

from hotshower.sensitivity import GROUPS, RESULTS, merge, model_version, summarize


def case(id_, temps, crossing, **extra):
    return {"id": id_, "label": id_, "change": "x", "loss_pct": [8, 10, 12][: len(temps)], "failure_temp_c": temps,
            "loss_at_37_5c": crossing, **extra}  # fmt: skip


def test_merge_keeps_first_copy_and_reports_differences():
    a = {"mechanism": [case("baseline", [40, 38, 36], 10.5), case("node_gk_double", [39, 37, 35], 9.5)]}
    same = {"channels": [case("baseline", [40, 38, 36], 10.5, flag=None), case("node_g_k_double", [39, 37, 35], 9.5)]}
    cases, dropped, disagreements = merge({**a, **same})
    assert [c["id"] for c in cases] == ["baseline", "node_gk_double"] and cases[0]["group"] == "mechanism"
    assert "flag" in cases[0]  # an extra key from the dropped copy is carried over
    assert [d["same_numbers"] for d in dropped] == [True, True] and disagreements == []
    other = {"channels": [case("baseline", [40, 38.1, 36], 10.5)]}
    cases, dropped, disagreements = merge({**a, **other})
    assert cases[0]["failure_temp_c"] == [40, 38, 36]  # the kept numbers are untouched
    assert dropped[0]["same_numbers"] is False and disagreements[0]["key"] == "failure_temp_c"


def test_summary_is_computed():
    cases = [
        case("baseline", [40, 38, 36], 10.5, falls_with_loss=True),
        case("up", [40, 38, 38.5], 10.6, falls_with_loss=False),
        case("high", [44, 42, 40], None, status=["ok"] * 3, falls_with_loss=True),
        case("low", [None, None, None], None, status=["fails_at_min"] * 3, falls_with_loss=True),
    ]
    s = summarize(cases)
    assert s["more_damage_always_lowers_failure_temp_on_grid"] is False and s["cases_not_falling_on_grid"] == ["up"]
    assert s["loss_at_37_5c_min"] == {"id": "baseline", "value": 10.5} and s["loss_at_37_5c_max"]["id"] == "up"
    assert s["loss_at_37_5c_null"] == {"high": "never_falls_to_37_5c", "low": "already_below_37_5c"}


def test_written_results():
    if not RESULTS.exists():
        pytest.skip("python -m hotshower.sensitivity has not been run")
    d = json.loads(RESULTS.read_text(encoding="utf-8"))
    meta, cases = d["meta"], d["cases"]
    assert meta["fixture"] is False and meta["model_version"] == model_version(), "results.json is from another model"
    assert not meta["crashed"] and not meta["disagreements"] and list(meta["groups"]) == GROUPS
    ids = [c["id"] for c in cases]
    assert ids[0] == "baseline" and len(ids) == len(set(ids))
    assert meta["summary"] == summarize(cases)
    for c in cases:
        assert {"id", "label", "change", "loss_at_37_5c"} <= set(c) and len(c["loss_pct"]) == len(c["failure_temp_c"])
        for t, s in zip(c["failure_temp_c"], c["status"]):
            assert (t is not None) == (s == "ok")
