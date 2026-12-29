"""Channel opening and closing rates at 37 C, tabulated against voltage above rest."""

from functools import lru_cache

import numpy as np

V_MIN, V_MAX, DV = -100.0, 400.0, 0.1  # mV above rest


def _linoid(x, c):
    """x / (1 - exp(-x/c)), with its limit c at x = 0."""
    y = np.asarray(x, dtype=float) / c
    small = np.abs(y) < 1e-6
    safe = np.where(small, 1.0, y)
    return c * np.where(small, 1 + y / 2, safe / -np.expm1(-safe))


def rates(v, coefficient_set):
    """(opening, closing) rates in 1/ms for the m, h and n gates; v is mV above rest."""
    beta_m, beta_n_offset = {"proposal": (3.973, 10.0), "woo2010": (3.793, 35.0)}[coefficient_set]
    v = np.asarray(v, dtype=float)
    return (
        (1.872 * _linoid(v - 25.41, 6.06), beta_m * _linoid(21.001 - v, 9.41)),
        (0.549 * _linoid(-27.74 - v, 9.06), 22.57 / (1 + np.exp((56.0 - v) / 12.5))),
        (0.129 * _linoid(v - 35.0, 10.0), 0.324 * _linoid(beta_n_offset - v, 10.0)),
    )


def steady_state(v, coefficient_set):
    return [a / (a + b) for a, b in rates(v, coefficient_set)]


@lru_cache
def rate_table(coefficient_set):
    """Arrays of shape (3 gates, voltages): steady state, and total rate in 1/ms."""
    v = V_MIN + DV * np.arange(round((V_MAX - V_MIN) / DV) + 1)
    pairs = rates(v, coefficient_set)
    return np.array([a / (a + b) for a, b in pairs]), np.array([a + b for a, b in pairs])
