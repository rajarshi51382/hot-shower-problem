import json
from pathlib import Path

import pytest

DATA = Path(__file__).resolve().parents[2] / "web" / "data"
STATUSES = {"ok", "conducts_to_max", "fails_at_min"}


def load(name):
    return json.loads((DATA / name).read_text(encoding="utf-8"))


INDEX = load("traces/index.json")
COMBOS = [(m, k, x) for m in INDEX["mechanisms"] for k in INDEX["k_block_pct"] for x in INDEX["loss_pct"]]


@pytest.mark.parametrize("name", ["traces/index.json", "failure_map.json", "sensitivity.json", "checks.json"])
def test_meta(name):
    meta = load(name)["meta"]
    assert isinstance(meta["fixture"], bool) and meta["model_version"]


def curves():
    return {(c["mechanism"], c["k_block_pct"]): c for c in load("failure_map.json")["curves"]}


def test_failure_map():
    d = load("failure_map.json")
    found = curves()
    assert set(found) == {(m, k) for m in d["mechanisms"] for k in d["k_block_pct"]}
    for c in found.values():
        assert len(c["failure_temp_c"]) == len(c["status"]) == len(d["loss_pct"])
        for t, s in zip(c["failure_temp_c"], c["status"]):
            assert s in STATUSES and (t is not None) == (s == "ok")
    # Optional arrives grid (13:12 contract change). failure_temp_c is then the LOWEST failing
    # temperature: everything below it arrives; above it the signal may come back briefly.
    if "temps_c" in d:
        assert d["temps_c"] == load("traces/index.json")["temps_c"]
        for c in found.values():
            grid = c["arrives"]
            assert len(grid) == len(d["loss_pct"]) and all(len(row) == len(d["temps_c"]) for row in grid)
            assert all(isinstance(v, bool) for row in grid for v in row)
            for row, t, s in zip(grid, c["failure_temp_c"], c["status"]):
                if s == "conducts_to_max":
                    assert all(row)
                if s == "fails_at_min":
                    assert not row[0]
                if s == "ok":
                    assert all(a for a, temp in zip(row, d["temps_c"]) if temp < t)


@pytest.mark.parametrize("mech,k,loss", COMBOS)
def test_trace_matches_map(mech, k, loss):
    d = load(f"traces/{mech}_k{k}_l{loss}.json")
    assert d["temps_c"] == INDEX["temps_c"] == [r["temp_c"] for r in d["runs"]]
    fm = load("failure_map.json")
    i = fm["loss_pct"].index(loss)
    c = curves()[mech, k]
    ft, status = c["failure_temp_c"][i], c["status"][i]
    grid, temps = c.get("arrives"), fm.get("temps_c")
    for r in d["runs"]:
        assert len(r["v_mv"]) == len(d["nodes"]) == 15
        assert all(len(row) == len(d["time_ms"]) for row in r["v_mv"])
        assert r["arrives"] == (r["last_node"] == 15)
        if grid is not None and temps is not None and r["temp_c"] in temps:
            expected = grid[i][temps.index(r["temp_c"])]  # the grid decides, return bands included
        else:
            expected = status == "conducts_to_max" or (status == "ok" and r["temp_c"] < ft)
        assert r["arrives"] == expected, f"{r['temp_c']} C disagrees with the map"


def test_sensitivity_and_checks():
    for c in load("sensitivity.json")["cases"]:
        assert {"id", "label", "change", "loss_at_37_5c"} <= set(c)
        assert len(c["loss_pct"]) == len(c["failure_temp_c"])
    for c in load("checks.json")["checks"]:
        assert {"id", "title", "expectation", "result", "evidence"} <= set(c)
        assert c["status"] in {"pass", "fail", "reported"}
