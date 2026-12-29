"""Time stepping for the cable equation.

Voltage: Crank-Nicolson (half a backward-Euler step, then extrapolation) with a tridiagonal solve.
Gates: held half a step ahead of voltage and updated with the exact exponential.
"""

import math

import numpy as np
from numba import njit

from .kinetics import DV, V_MIN

QUIET_MV = 3.0  # with every compartment below this, nothing can fire again


@njit(cache=True, nogil=True)
def run(cap, g_na, g_k, k_power, g_leak, i_rest, axial, nodes, e_na, e_k, x_inf, decay,
        stim, stim_ms, threshold, dt, steps, record_every):  # fmt: skip
    """Voltages are above rest. Returns threshold-crossing time per node (nan if none) and the trace.

    record_every = 0 stores nothing and stops as soon as the outcome is known.
    """
    n, n_nodes, top = cap.size, nodes.size, x_inf.shape[1] - 2
    active = np.flatnonzero(g_na + g_k)
    v, cp, dp = np.zeros(n), np.empty(n), np.empty(n)
    g, src = np.empty(n), np.empty(n)
    rest = -V_MIN / DV
    j0 = int(round(rest))
    gate = np.empty((active.size, 3))
    for q in range(3):
        gate[:, q] = x_inf[q, j0]
    crossed = np.full(n_nodes, np.nan)
    before = np.zeros(n_nodes)
    trace = np.zeros((n_nodes, steps // record_every + 1 if record_every else 0))
    for s in range(steps):
        t = s * dt
        if record_every and s % record_every == 0:
            for q in range(n_nodes):
                trace[q, s // record_every] = v[nodes[q]]
        for i in range(n):
            g[i] = g_leak[i]
            src[i] = i_rest[i]
        for a in range(active.size):
            i = active[a]
            x = (v[i] - V_MIN) / DV
            j = min(max(int(x), 0), top)
            w = min(max(x - j, 0.0), 1.0)
            for q in range(3):
                target = x_inf[q, j] + w * (x_inf[q, j + 1] - x_inf[q, j])
                keep = decay[q, j] + w * (decay[q, j + 1] - decay[q, j])
                gate[a, q] = target + (gate[a, q] - target) * keep
            na = g_na[i] * gate[a, 0] ** 3 * gate[a, 1]
            k = g_k[i] * gate[a, 2] ** k_power[i]
            g[i] += na + k
            src[i] += na * e_na + k * e_k
        # Overlap of the pulse with this step, so every dt delivers the same charge
        src[nodes[0]] += stim * max(0.0, min(t + dt, stim_ms) - t) / dt
        for i in range(n):
            left = axial[i - 1] if i > 0 else 0.0
            right = axial[i] if i < n - 1 else 0.0
            c = 2 * cap[i] / dt
            diag = c + g[i] + left + right
            rhs = c * v[i] + src[i]
            if i > 0:
                diag -= left * cp[i - 1]
                rhs += left * dp[i - 1]
            cp[i] = right / diag
            dp[i] = rhs / diag
        half = 0.0
        biggest = 0.0
        for i in range(n - 1, -1, -1):
            half = dp[i] + cp[i] * half
            old = v[i]
            v[i] = 2 * half - old
            biggest = max(biggest, v[i])
        for q in range(n_nodes):
            now = v[nodes[q]]
            if math.isnan(crossed[q]) and now >= threshold:
                crossed[q] = t + dt * (threshold - before[q]) / (now - before[q])
            before[q] = now
        if not record_every and (not math.isnan(crossed[-1]) or (t > 1.0 and biggest < QUIET_MV)):
            break
    if record_every and steps % record_every == 0:
        for q in range(n_nodes):
            trace[q, steps // record_every] = v[nodes[q]]
    return crossed, trace
