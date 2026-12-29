"""Compares the model with a plain explicit solver written from the equations in NOTES.md.

It shares no code with the model: rates are evaluated directly, time steps are forward Euler, and the
grid differs. Agreement checks the arithmetic, not the biology.
"""

import math

import numpy as np
import pytest
from numba import njit

from hotshower.model import Params, failure_temperature

NODE, BARE, MYELIN = 0, 1, 2
D, OUTER, SEGMENT = 10.5e-4, 15e-4, 0.15  # cm


def layout(loss):
    lengths, kinds, nodes = [], [], []
    for k in range(1, 16):
        nodes.append(len(lengths))
        lengths.append(1e-4)
        kinds.append(NODE)
        if k == 15:
            break
        bare = loss / 200 * SEGMENT if k in (7, 8, 9) else 0.0
        end = [bare / 8] * 8 if bare else []
        lengths += [*end, *[(SEGMENT - 2 * bare) / 15] * 15, *end]
        kinds += [BARE] * len(end) + [MYELIN] * 15 + [BARE] * len(end)
    return np.array(lengths), np.array(kinds), np.array(nodes)


@njit(cache=False)
def arrives(length, kind, nodes, temp, blocked, power, dt):
    n_cells, q = length.size, (temp - 37) / 10
    fm, fh, fn, fg = 2.2**q, 2.9**q, 3.0**q, 1.4**q
    wrap = (OUTER - D) / (D * math.log(OUTER / D) * 290)
    v, dv, el = np.full(n_cells, -78.0), np.zeros(n_cells), np.full(n_cells, -78.0)
    gate = np.zeros((n_cells, 3))
    for step in range(int(8 / dt)):
        for i in range(n_cells):
            if kind[i] == MYELIN:
                continue
            u = v[i] + 78
            am = 1.872 * (u - 25.41) / (1 - math.exp((25.41 - u) / 6.06))
            bm = 3.973 * (21.001 - u) / (1 - math.exp((u - 21.001) / 9.41))
            ah = -0.549 * (u + 27.74) / (1 - math.exp((u + 27.74) / 9.06))
            bh = 22.57 / (1 + math.exp((56 - u) / 12.5))
            an = 0.129 * (u - 35) / (1 - math.exp((35 - u) / 10))
            bn = 0.324 * (10 - u) / (1 - math.exp((u - 10) / 10))
            if step == 0:
                m, h, n = am / (am + bm), ah / (ah + bh), an / (an + bn)
                gate[i] = np.array([m, h, n])
                na, k, leak = (3.0, 0.08, 0.007) if kind[i] == NODE else (0.12, 0.036, 0.0003)
                el[i] = -78 + (na * m**3 * h * (-78 - 66) + k * n**power * (-78 + 88)) / leak
            else:
                gate[i, 0] += dt * fm * (am * (1 - gate[i, 0]) - bm * gate[i, 0])
                gate[i, 1] += dt * fh * (ah * (1 - gate[i, 1]) - bh * gate[i, 1])
                gate[i, 2] += dt * fn * (an * (1 - gate[i, 2]) - bn * gate[i, 2])
        for i in range(n_cells):
            if kind[i] == NODE:
                c, na, k, leak = 2.0, 3.0, 0.08, 0.007
            elif kind[i] == BARE:
                c, na, k, leak = 1.0, 0.12, 0.036 * (1 - blocked), 0.0003
            else:
                c, na, k, leak = wrap, 0.0, 0.0, 0.001 * wrap
            m, h, n = gate[i]
            out = na * m**3 * h * (v[i] - 66) + k * n**power * (v[i] + 88) + leak * (v[i] - el[i])
            along = 0.0  # mA through 70 ohm cm
            for j in (i - 1, i + 1):
                if 0 <= j < n_cells:
                    along += (v[j] - v[i]) * math.pi * D**2 / 4 / (70 * (length[i] + length[j]) / 2)
            if i == 0 and step * dt < 0.05:
                along += 5e-6
            dv[i] = 1e3 * (along / (math.pi * D * length[i]) - fg * out) / c
        v += dt * dv
        if v[nodes[14]] > -28:
            return True
        if step % 5000 == 0 and step * dt > 1.5 and v.max() < -75:
            return False
    return False


@pytest.mark.parametrize("loss,k_block,power", [(12, 0, 4), (12, 50, 4), (20, 0, 4), (12, 0, 2)])
def test_separate_solver_fails_at_the_same_temperature(loss, k_block, power):
    params = Params(node_k_power=power, exposed_k_power=power)
    temp, _ = failure_temperature(loss, k_block, params=params)
    cells = layout(loss)
    assert arrives(*cells, temp - 0.04, k_block / 100, power, 1.5e-5)
    assert not arrives(*cells, temp + 0.04, k_block / 100, power, 1.5e-5)
