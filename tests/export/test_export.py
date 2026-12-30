import json
import subprocess
import sys

import numpy as np
import pytest

from hotshower.export import copy_results, export, firings, format_number, model_version, sweep, thin
from hotshower.export.build import ROOT
from hotshower.model import Params, failure_temperature, simulate

TEMPS = [37.0, 37.5, 38.0, 38.5, 39.0]
LOSS = [0, 13]


@pytest.fixture(scope="module")
def small(tmp_path_factory):
    out = tmp_path_factory.mktemp("data")
    stale = out / "traces" / "all_k0_l4.json"
    real = out / "traces" / "all_k0_l5.json"
    stale.parent.mkdir()
    stale.write_text(json.dumps({"meta": {"fixture": True}}))
    real.write_text(json.dumps({"meta": {"fixture": False}}))
    summary = export(out, processes=1, loss_pct=LOSS, temps_c=TEMPS, k_block_pct=[0], mechanisms=["all"], log=lambda s: None)
    load = lambda name: json.loads((out / name).read_text(encoding="utf-8"))  # noqa: E731
    return out, summary, load


def test_sweep_returns_lowest_failure_found():
    calls = []

    def arrives(m):  # fails from 37.613, gets through again at 38.5-38.6, then fails
        calls.append(m)
        return m < 37613 or 38500 <= m < 38600

    assert sweep(arrives, 33000, 45000, 20) == (37613, "ok")
    assert max(calls) <= 37620  # stopped at the first failure
    assert sweep(lambda m: True, 33000, 45000, 20) == (None, "conducts_to_max")
    assert sweep(lambda m: False, 33000, 45000, 20) == (None, "fails_at_min")
    assert sweep(lambda m: m < 45000, 33000, 45000, 20) == (45000, "ok")
    assert sweep(lambda m: m < 33001, 33000, 45000, 20) == (33001, "ok")
    seen = []
    sweep(lambda m: seen.append(m) or True, 33000, 34000, 20)
    assert {33500, 34000} <= set(seen)  # the scan visits the half-degree grid


def test_thin_keeps_first_sample_peaks_and_troughs():
    t = np.arange(101) * 0.01
    v = np.stack([-78 + 140 * np.exp(-(((t - c) / 0.04) ** 2)) for c in (0.233, 0.5, 0.871)])  # narrow spikes
    v[1] += 120 * np.exp(-(((t - 0.66) / 0.04) ** 2))  # a second spike 0.16 ms after the first
    v[2, 30] = -95.0  # a one-sample dip below rest
    v = np.stack([v, v[::-1]])
    out = thin(v, 5)
    assert out.shape == (2, 3, 21)
    assert np.array_equal(out[..., 0], v[..., 0])
    assert np.array_equal(out.max(axis=-1), v.max(axis=-1))  # peaks exact, though they fall between stored times
    assert out[0, 2].min() == -95.0
    assert v[0, 1, 50:67].min() in out[0, 1]  # the lowest point between two spikes survives
    assert firings(out[:, 1] + 78, 50.0).tolist() == firings(v[:, 1] + 78, 50.0).tolist() == [2, 2]
    ramp = np.arange(21.0)
    assert np.array_equal(thin(ramp, 5), ramp[::5]) and np.array_equal(thin(-ramp, 5), -ramp[::5])  # no extremes: plain sampling
    assert np.array_equal(thin(v, 1), v)


def test_firings_counts_separate_spikes_not_wobble():
    row = [0, 80, 51, 49, 51, 30, 8, 60, 90, 20, 0, 55]
    assert firings(np.array([row, [0] * 12]), 50.0).tolist() == [3, 0]


def test_format_number():
    assert [format_number(x) for x in (-78.0, 12.34, -0.04, 0.05001, 100.0, -77.96, 30.0)] == ["-78", "12.3", "0", "0.1", "100", "-78", "30"]
    for x in (-78.0, 12.34, -0.04, 63.449):
        assert abs(json.loads(format_number(x)) - x) <= 0.05 + 1e-9


def test_small_export_files(small):
    out, summary, load = small
    index, fmap = load("traces/index.json"), load("failure_map.json")
    for d in (index, fmap):
        assert d["meta"]["fixture"] is False and d["meta"]["provisional"] is False
        assert d["meta"]["coefficient_set"] == "proposal" and d["meta"]["model_version"] == model_version()
        assert (d["meta"]["t_min_c"], d["meta"]["t_max_c"]) == (37.0, 39.0)
        assert d["temps_c"] == TEMPS and d["loss_pct"] == LOSS
    assert not (out / ".export_tmp").exists()
    assert not (out / "traces" / "all_k0_l4.json").exists()  # stale sample file removed
    assert (out / "traces" / "all_k0_l5.json").exists()  # a file not marked as sample is left alone
    assert summary["stale_sample_traces_removed"] == ["all_k0_l4.json"]
    assert summary["unlisted_traces_left_alone"] == ["all_k0_l5.json"]
    assert summary["trace_bytes"] == sum((out / "traces" / f"all_k0_l{x}.json").stat().st_size for x in LOSS)


def test_small_export_matches_the_model(small):
    out, summary, load = small
    (curve,) = load("failure_map.json")["curves"]
    assert curve["status"] == ["conducts_to_max", "ok"] and curve["failure_temp_c"][0] is None
    ft = curve["failure_temp_c"][1]
    # 13% loss is the demonstration nerve: the model's own results, not a target
    assert simulate(13, ft).arrives is False and simulate(13, round(ft - 0.001, 3)).arrives is True
    # the model's own search returns the middle of a bracket under 0.001 C wide; the map gives that bracket's
    # failing end on the 0.001 C grid, so it is the same number or 0.001 C higher (as in sensitivity.json)
    middle, status = failure_temperature(13)
    assert status == "ok" and 0 <= ft - middle <= 0.001 and ft - round(middle, 3) in (0, pytest.approx(0.001))
    p = Params()
    echoes = 0
    for i, loss in enumerate(LOSS):
        d = load(f"traces/all_k0_l{loss}.json")
        assert d["damaged_nodes"] == ([] if loss == 0 else [7, 8, 9, 10])
        assert d["nodes"] == list(range(1, 16)) and d["temps_c"] == TEMPS
        assert d["time_ms"][0] == 0 and np.allclose(np.diff(d["time_ms"]), 0.05)
        assert [r["temp_c"] for r in d["runs"]] == TEMPS
        for j, r in enumerate(d["runs"]):
            full = simulate(loss, r["temp_c"], record=True)
            assert (r["arrives"], r["last_node"]) == (full.arrives, full.last_node)
            assert r["arrives"] == curve["arrives"][i][j]
            if curve["status"][i] == "ok" and r["temp_c"] < ft:
                assert r["arrives"]
            v = np.array(r["v_mv"])
            assert v.shape == (15, len(d["time_ms"]))
            assert np.all(v[:, 0] == p.v_rest_mv)  # starts at rest
            inside = full.time_ms <= d["time_ms"][-1] + 1e-9
            assert np.abs(v.max(axis=1) - full.node_v_mv[:, inside].max(axis=1)).max() <= 0.05 + 1e-9  # peaks kept
            assert np.abs(full.node_v_mv[:, ~inside] - p.v_rest_mv).max() <= 5.0  # nothing left out but the tail
            # same number of firings at each node as in the full recording, echo spikes included
            count = lambda a: firings(a - p.v_rest_mv, p.spike_threshold_mv)  # noqa: E731
            assert np.array_equal(count(v), count(full.node_v_mv[:, inside]))
            echoes += int(count(v).max() > 1)
    assert echoes >= 1  # 13% loss at 37.5 C fires the early nodes twice; the trace must show it


def test_copy_results(tmp_path):
    root, out = tmp_path / "proj", tmp_path / "out"
    (root / "hotshower" / "checks").mkdir(parents=True)
    text = '{"meta": {"fixture": false, "model_version": "x"},\n "checks": []}\n'
    (root / "hotshower" / "checks" / "results.json").write_text(text, encoding="utf-8")
    assert copy_results(out, root=root, log=lambda s: None) == ["checks.json"]
    assert (out / "checks.json").read_text(encoding="utf-8") == text  # unchanged
    assert not (out / "sensitivity.json").exists()  # missing source: nothing written


def test_results_only_command_writes_no_model_output(tmp_path):
    r = subprocess.run([sys.executable, "-m", "hotshower.export", "--results-only", "--out", str(tmp_path)],
                       cwd=ROOT, capture_output=True, text=True)  # fmt: skip
    assert r.returncode == 0, r.stderr
    assert {p.name for p in tmp_path.iterdir()} <= {"checks.json", "sensitivity.json"}
