import math
from functools import lru_cache

import numpy as np
import pytest

from hotshower.model import MECHANISMS, Params, failure_temperature, simulate

BLOCKS = (0, 25, 50)


# Repeat runs are identical (tested below), so equal calls are computed once
solve = lru_cache(maxsize=None)(failure_temperature)


def failure(*args, **kwargs):
    temp, status = solve(*args, **kwargs)
    assert status == "ok"
    return temp


def test_healthy_fiber_conducts_from_cool_to_hot():
    runs = [simulate(0, t) for t in (25, 37, 45)]
    assert all(r.arrives and r.last_node == 15 for r in runs)
    speeds = [r.velocity_m_s for r in runs]
    assert speeds == sorted(speeds)
    assert failure_temperature(0) == (None, "conducts_to_max")


def test_healthy_speed_is_plausible_for_a_large_fiber():
    # Broad range for large mammalian fibers; not a fit target
    assert 30 < simulate(0, 37).velocity_m_s < 120


def test_more_loss_lowers_failure_temperature():
    temps = [failure(loss) for loss in range(8, 21)]
    assert all(b < a - 0.1 for a, b in zip(temps, temps[1:]))


@pytest.mark.parametrize("loss", [8, 10, 12, 14, 16, 18, 20])
def test_potassium_block_raises_failure_temperature(loss):
    temps = [solve(loss, k, "all")[0] for k in BLOCKS]
    assert temps[0] + 0.1 < temps[1] < temps[2] - 0.1


@pytest.mark.parametrize("mechanism", ["all", "na_inactivation", "k_channels"])
@pytest.mark.parametrize("loss", [10, 12, 14])
@pytest.mark.parametrize("k_block", BLOCKS)
def test_failure_temperature_agrees_with_direct_runs(mechanism, loss, k_block):
    temp, status = solve(loss, k_block, mechanism)
    if status == "conducts_to_max":
        assert simulate(loss, 45, k_block, mechanism).arrives
        return
    assert status == "ok"
    assert simulate(loss, temp - 0.01, k_block, mechanism).arrives
    assert not simulate(loss, temp + 0.01, k_block, mechanism).arrives


def test_cooling_rescues_a_blocked_signal():
    temp = failure(12)
    assert not simulate(12, temp + 0.5).arrives
    assert simulate(12, temp - 0.5).arrives


def test_statuses_at_the_ends_of_the_range():
    assert failure_temperature(30) == (None, "fails_at_min")
    assert not simulate(30, 33).arrives
    assert failure_temperature(4) == (None, "conducts_to_max")
    assert simulate(4, 45).arrives


def test_reports_the_first_failure_where_conduction_briefly_returns():
    # Known quirk: with 50% block these losses fail, conduct in a narrow band, then fail again.
    # At 19.25% the failing gap is 0.16 C wide, so a coarse scan would step over it.
    assert failure(19, 50) == pytest.approx(37.50, abs=0.02)
    assert simulate(19, 37.93, 50).arrives
    for t_min in (33, 33.05, 33.2):
        assert failure(19.25, 50, t_min=t_min) == pytest.approx(37.52, abs=0.02)
    assert not simulate(19.25, 37.60, 50).arrives
    assert simulate(19.25, 37.75, 50).arrives


def test_default_results_have_not_moved():
    """The current output of this model, pinned to catch accidental changes. Not evidence that it is right."""
    found = [failure(loss, k) for loss, k in ((8, 0), (12, 0), (12, 25), (12, 50), (20, 0))]
    assert found == pytest.approx([41.475, 38.206, 39.072, 40.333, 34.635], abs=0.02)
    assert simulate(0, 37).velocity_m_s == pytest.approx(57.7, abs=0.2)


def test_block_acts_only_on_exposed_membrane():
    a, b = simulate(0, 37, 0, record=True), simulate(0, 37, 100, record=True)
    assert np.array_equal(a.node_v_mv, b.node_v_mv)
    a, b = simulate(12, 37, 0, record=True), simulate(12, 37, 100, record=True)
    assert not np.array_equal(a.node_v_mv, b.node_v_mv)


def test_heat_factors_match_the_documented_values():
    p = Params()
    assert (p.q10_na_activation, p.q10_na_inactivation, p.q10_k_activation, p.q10_conductance) == (2.2, 2.9, 3, 1.4)
    assert p.q10_axial_resistivity == 1


def test_recorded_time_axis_and_speed():
    p = Params()
    r = simulate(0, 37, record=True)
    assert np.allclose(np.diff(r.time_ms), p.record_every_ms)
    assert r.time_ms[0] == 0 and r.time_ms[-1] == pytest.approx(p.t_stop_ms)
    # Speed from the trace itself: node 4 to node 12 is eight segments plus eight nodes
    level = p.v_rest_mv + p.spike_threshold_mv
    cross = []
    for v in r.node_v_mv[[3, 11]]:
        i = np.argmax(v >= level)
        cross.append(np.interp(level, v[i - 1 : i + 1], r.time_ms[i - 1 : i + 1]))
    assert 8 * 1.501 / (cross[1] - cross[0]) == pytest.approx(r.velocity_m_s, rel=0.005)


def test_potassium_gate_power_is_a_strong_lever_on_exposed_membrane_only():
    base = failure(12)
    assert failure(12, params=Params(exposed_k_power=2)) < base - 2
    assert abs(failure(12, params=Params(node_k_power=2)) - base) < 0.2


def test_heated_axial_resistivity():
    p = Params(q10_axial_resistivity=1 / 1.3)
    assert simulate(12, 37, params=p).velocity_m_s == simulate(12, 37).velocity_m_s
    assert failure(12, params=p) > failure(12) + 0.2


def test_repeat_runs_are_identical():
    a, b = (simulate(12, 38, 25, record=True) for _ in range(2))
    assert np.array_equal(a.node_v_mv, b.node_v_mv)
    assert (a.arrives, a.last_node, a.velocity_m_s) == (b.arrives, b.last_node, b.velocity_m_s)
    assert failure_temperature(12) == failure_temperature(12)


@pytest.mark.parametrize("temp", [37, 39])
def test_recording_does_not_change_the_outcome(temp):
    quick, full = simulate(12, temp), simulate(12, temp, record=True)
    assert (quick.arrives, quick.last_node, quick.velocity_m_s) == (full.arrives, full.last_node, full.velocity_m_s)
    assert quick.time_ms is None and quick.node_v_mv is None
    assert full.node_v_mv.shape == (15, full.time_ms.size)
    assert np.allclose(full.node_v_mv[:, 0], -78)
    reached = full.node_v_mv.max(axis=1) >= -78 + 50
    assert np.flatnonzero(reached)[-1] + 1 == full.last_node


def test_fiber_stays_at_rest_without_a_stimulus():
    r = simulate(12, 42, 0, params=Params(stim_na=0), record=True)
    assert np.abs(r.node_v_mv + 78).max() < 1e-6 and r.last_node == 0


@pytest.mark.parametrize("mechanism", MECHANISMS)
def test_mechanisms_agree_at_the_reference_temperature(mechanism):
    a, b = simulate(12, 37), simulate(12, 37, mechanism=mechanism)
    assert a.velocity_m_s == b.velocity_m_s


@pytest.mark.parametrize(
    "mechanism,kept", [("na_inactivation", "q10_na_inactivation"), ("k_channels", "q10_k_activation")]
)
def test_single_mechanism_equals_switching_the_others_off(mechanism, kept):
    names = ("q10_na_activation", "q10_na_inactivation", "q10_k_activation", "q10_conductance")
    others_off = Params(**{q: 1.0 for q in names if q != kept})
    assert failure_temperature(12, mechanism=mechanism) == failure_temperature(12, params=others_off)


@pytest.mark.parametrize("loss,k_block", [(8, 0), (12, 0), (20, 0), (8, 50), (12, 50), (20, 50)])
@pytest.mark.parametrize(
    "finer",
    [
        Params(dt_ms=0.0005),
        Params(exposed_cells=24, myelin_cells=40),
        Params(t_stop_ms=24.0),
    ],
    ids=["half_dt", "double_cells", "double_window"],
)
def test_numerical_convergence(loss, k_block, finer):
    assert abs(failure(loss, k_block, params=finer) - failure(loss, k_block, "all")) < 0.1


def _prototype(outer, axon, length, node_length, ra, na, k, leak, node_cap, layers, cap, g, area_diameter, stim):
    # The prototypes put a flat area in place of the concentric-cylinder formula used here
    scale = area_diameter * math.log(outer / axon) / (outer - axon)
    return Params(
        fiber_diameter_um=outer, axon_diameter_um=axon, node_diameter_um=axon, internode_length_um=length,
        node_length_um=node_length, axial_resistivity_ohm_cm=ra, node_g_na=na, node_g_k=k, node_g_leak=leak,
        node_capacitance=node_cap, myelin_layers=layers, myelin_membrane_capacitance=cap * scale,
        myelin_membrane_g=g * scale, stim_na=stim, stim_ms=0.1,
    )  # fmt: skip


@pytest.mark.parametrize(
    "params,expected",
    [
        (_prototype(15, 10.5, 1500, 1, 70, 3.0, 0.08, 0.007, 2, 145, 0.1, 0.001, 15, 20), {8: 41.57, 12: 38.26, 20: 34.70}),
        (_prototype(10, 7, 1000, 1, 70, 1.812, 0.225, 1 / 1662, 2, 120, 1.0, 0.001, 7, 4), {8: 44.74, 12: 42.11, 20: 37.84}),
    ],
    ids=["literature", "numerics"],
)  # fmt: skip
def test_matches_separately_written_solvers(params, expected):
    """Same inputs as two prototypes with their own code; expected values are their printed results."""
    for loss, temp in expected.items():
        assert failure(loss, params=params, t_max=50) == pytest.approx(temp, abs=0.03)


def test_tabulated_coefficients_raise_the_line():
    assert failure(12, params=Params(coefficient_set="woo2010")) > failure(12) + 0.5


def test_even_damage_runs_and_is_gentler_than_stripping():
    even = Params(damage_pattern="even")
    assert simulate(20, 45, params=even).arrives
    assert not simulate(20, 45).arrives
    # Layers really are removed: speed falls, and near-total loss blocks
    assert simulate(50, 37, params=even).velocity_m_s < 0.9 * simulate(0, 37).velocity_m_s
    assert failure(95, params=even) < 40


def test_scaling_keeps_proportions():
    p = Params().scaled_to(5)
    assert p.axon_diameter_um / p.fiber_diameter_um == pytest.approx(0.7)
    assert p.internode_length_um == pytest.approx(500)
    assert simulate(0, 37, params=p).velocity_m_s < simulate(0, 37).velocity_m_s


@pytest.mark.parametrize("args", [(-1, 37), (100, 37), (12, 37, 101), (12, 37, 0, "heat")])
def test_bad_inputs_are_rejected(args):
    with pytest.raises(ValueError):
        simulate(*args)
    with pytest.raises(ValueError):
        failure_temperature(args[0], *args[2:])


@pytest.mark.parametrize("temp", [math.nan, math.inf])
def test_temperatures_must_be_finite(temp):
    with pytest.raises(ValueError):
        simulate(12, temp)
    for limits in ({"t_min": temp}, {"t_max": temp}):
        with pytest.raises(ValueError):
            failure_temperature(12, **limits)


def test_bad_params_are_rejected():
    for bad in ({"coefficient_set": "x"}, {"damage_pattern": "x"}, {"lesion_segments": (15,)}, {"exposed_k_power": 0}, {"scan_step_c": 0}):
        with pytest.raises(ValueError):
            Params(**bad)
