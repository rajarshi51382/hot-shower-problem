"""Builds the fiber, runs it, and finds the temperature at which the signal stops arriving.

Internal units: mV above rest, ms, nF, uS, nA.
"""

import math
from dataclasses import dataclass
from functools import lru_cache

import numpy as np

from .kinetics import rate_table, steady_state
from .params import Params
from .solver import run

# Which processes feel temperature: (m rates, h rates, n rates, conductances)
MECHANISMS = {
    "all": (True, True, True, True),
    "na_inactivation": (False, True, False, False),
    "k_channels": (False, False, True, False),
    # Extra controls, not part of the web data
    "na_activation": (True, False, False, False),
    "conductances": (False, False, False, True),
}

REFERENCE_C = 37.0


@dataclass(frozen=True, eq=False)
class Result:
    arrives: bool  # the last node fired
    last_node: int  # furthest node that fired, counting from 1; 0 if none
    velocity_m_s: float | None  # node 4 to the fourth from last, lesion included; None if blocked
    time_ms: np.ndarray | None  # only when recorded
    node_v_mv: np.ndarray | None  # membrane voltage, shape (nodes, times); only when recorded


@lru_cache(maxsize=64)
def _build(loss_pct, k_block_pct, p):
    """Compartment arrays: capacitance, gNa, gK, n-gate power, leak, leak current at rest, axial g, node indices."""
    lengths, diameters, props, nodes = [], [], [], []

    def add(length, cells, diameter, *membrane):
        for _ in range(cells):
            lengths.append(length / cells)
            diameters.append(diameter)
            props.append(membrane)

    def myelin(fraction):
        """Concentric membranes in series, as (capacitance, leak) per area of axon surface."""
        d, outer = p.axon_diameter_um, p.axon_diameter_um + fraction * (p.fiber_diameter_um - p.axon_diameter_um)
        per_membrane = (outer - d) / math.log(outer / d) / d / (2 * p.myelin_layers * fraction)
        return p.myelin_membrane_capacitance * per_membrane, 0.0, 0.0, p.myelin_membrane_g * per_membrane

    node = (p.node_capacitance, p.node_g_na, p.node_g_k, p.node_g_leak)
    bare = (p.exposed_capacitance, p.exposed_g_na, p.exposed_g_k, p.exposed_g_leak)
    is_exposed = []
    for k in range(1, p.n_nodes + 1):
        nodes.append(len(lengths))
        add(p.node_length_um, 1, p.node_diameter_um, *node)
        is_exposed.append(False)
        if k == p.n_nodes:
            break
        loss = loss_pct / 100 if k in p.lesion_segments else 0.0
        stripped = loss * p.internode_length_um / 2 if p.damage_pattern == "paranodal" else 0.0
        layers = 1 - loss if p.damage_pattern == "even" else 1.0
        if stripped:
            add(stripped, p.exposed_cells, p.axon_diameter_um, *bare)
            is_exposed += [True] * p.exposed_cells
        add(p.internode_length_um - 2 * stripped, p.myelin_cells, p.axon_diameter_um, *myelin(layers))
        is_exposed += [False] * p.myelin_cells
        if stripped:
            add(stripped, p.exposed_cells, p.axon_diameter_um, *bare)
            is_exposed += [True] * p.exposed_cells

    length_cm, d_cm = np.array(lengths) * 1e-4, np.array(diameters) * 1e-4
    area = math.pi * d_cm * length_cm
    cap, g_na, g_k, g_leak = np.array(props).T * area * np.array([1e3, 1e6, 1e6, 1e6])[:, None]
    exposed = np.array(is_exposed)
    k_power = np.where(exposed, p.exposed_k_power, p.node_k_power)
    # The leak balances the undrugged channels, so an undrugged fiber rests at v_rest at every temperature.
    m, h, n = steady_state(0.0, p.coefficient_set)
    rest_current = g_na * m**3 * h * (p.v_rest_mv - p.e_na_mv) + g_k * n**k_power * (p.v_rest_mv - p.e_k_mv)
    g_k = np.where(exposed, g_k * (1 - k_block_pct / 100), g_k)
    half = p.axial_resistivity_ohm_cm * length_cm / 2 / (math.pi * d_cm**2 / 4)  # ohm
    axial = 1e6 / (half[:-1] + half[1:])
    return cap, g_na, g_k, k_power, g_leak, rest_current, axial, np.array(nodes)


def _run(loss_pct, temp_c, k_block_pct, mechanism, p, record_every):
    if not math.isfinite(temp_c):
        raise ValueError("temperature must be a finite number")
    if not 0 <= loss_pct < 100:
        raise ValueError("loss_pct must be at least 0 and below 100")
    if not 0 <= k_block_pct <= 100:
        raise ValueError("k_block_pct must be between 0 and 100")
    if mechanism not in MECHANISMS:
        raise ValueError(f"mechanism must be one of {tuple(MECHANISMS)}")
    q10 = (p.q10_na_activation, p.q10_na_inactivation, p.q10_k_activation, p.q10_conductance, p.q10_axial_resistivity)
    heated = (*MECHANISMS[mechanism], MECHANISMS[mechanism][3])  # axial resistivity goes with conductances
    f = [q ** ((temp_c - REFERENCE_C) / 10) if on else 1.0 for q, on in zip(q10, heated)]
    cap, g_na, g_k, k_power, g_leak, rest_current, axial, nodes = _build(float(loss_pct), float(k_block_pct), p)
    x_inf, rate = rate_table(p.coefficient_set)
    return run(
        cap, g_na * f[3], g_k * f[3], k_power, g_leak * f[3], rest_current * f[3], axial / f[4], nodes,
        p.e_na_mv - p.v_rest_mv, p.e_k_mv - p.v_rest_mv,
        x_inf, np.exp(-p.dt_ms * np.array(f[:3])[:, None] * rate),
        p.stim_na, p.stim_ms, p.spike_threshold_mv, p.dt_ms, round(p.t_stop_ms / p.dt_ms), record_every,
    )  # fmt: skip


def simulate(loss_pct, temp_c, k_block_pct=0, mechanism="all", params=Params(), record=False) -> Result:
    """Send one signal from node 1. With record=True, also return the voltage at every node."""
    p = params
    every = max(1, round(p.record_every_ms / p.dt_ms)) if record else 0
    crossed, trace = _run(loss_pct, temp_c, k_block_pct, mechanism, p, every)
    fired = np.flatnonzero(~np.isnan(crossed))
    last = int(fired[-1]) + 1 if fired.size else 0
    arrives = last == p.n_nodes
    a, b = 3, p.n_nodes - 4
    velocity = None
    if arrives and crossed[b] > crossed[a]:
        mm = (b - a) * (p.internode_length_um + p.node_length_um) / 1000
        velocity = float(mm / (crossed[b] - crossed[a]))
    if not record:
        return Result(arrives, last, velocity, None, None)
    return Result(arrives, last, velocity, np.arange(trace.shape[1]) * every * p.dt_ms, trace + p.v_rest_mv)


def failure_temperature(
    loss_pct, k_block_pct=0, mechanism="all", params=Params(), t_min=33.0, t_max=45.0, tol=0.001
) -> tuple[float | None, str]:
    """First temperature at which the signal stops arriving, at the resolution of the scan.

    Scans up from t_min in steps of params.scan_step_c until a run fails, then halves that step to
    within tol. In some cases the signal fails, conducts again over a narrow range, then fails for
    good. A failing range narrower than the scan step can be stepped over, and the later one reported.
    Returns (temperature, "ok"), (None, "conducts_to_max") or (None, "fails_at_min").
    """

    def arrives(t):
        return not np.isnan(_run(loss_pct, t, k_block_pct, mechanism, params, 0)[0][-1])

    if not (math.isfinite(t_max) and t_min < t_max and tol > 0):
        raise ValueError("need a finite t_max above t_min, and a positive tol")
    if not arrives(t_min):
        return None, "fails_at_min"
    good = t_min
    for i in range(1, math.ceil((t_max - t_min) / params.scan_step_c) + 1):
        bad = min(t_min + i * params.scan_step_c, t_max)
        if not arrives(bad):
            break
        good = bad
    else:
        return None, "conducts_to_max"
    while bad - good > tol:
        mid = (good + bad) / 2
        if arrives(mid):
            good = mid
        else:
            bad = mid
    return (good + bad) / 2, "ok"
