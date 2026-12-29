"""Rates against the printed tables they come from."""

import math

import pytest

from hotshower.model.kinetics import rates

# Schwarz & Eikhof 1987, Table 1, 20 C: gate -> (A per ms, B mV, C mV), and the factor per 10 C
SE_TABLE = {
    "a_m": (0.49, 25.41, 6.06, 2.2),
    "b_m": (1.04, 21.00, 9.41, 2.2),
    "a_h": (0.09, -27.74, 9.06, 2.9),
    "b_h": (3.70, 56.00, 12.50, 2.9),
    "a_n": (0.02, 35.00, 10.00, 3.0),
    "b_n": (0.05, 10.00, 10.00, 3.0),
}


def printed(name, v, table):
    a, b, c, factor = table[name]
    a *= factor**1.7  # 20 to 37 C
    if name == "b_h":
        return a / (1 + math.exp((b - v) / c))
    x = v - b if name in ("a_m", "a_n") else b - v
    return a * x / (1 - math.exp(-x / c))


@pytest.mark.parametrize("v", [-20.0, 0.0, 30.0, 70.0, 120.0])
def test_default_rates_match_the_1987_table(v):
    found = [float(r) for pair in rates(v, "proposal") for r in pair]
    # The table has one or two digits for some amplitudes, hence 1.5%
    assert found == pytest.approx([printed(name, v, SE_TABLE) for name in SE_TABLE], rel=0.015)


@pytest.mark.parametrize("v", [-20.0, 0.0, 30.0, 70.0, 120.0])
def test_woo_set_uses_the_values_printed_in_woo_2010(v):
    table = SE_TABLE | {"b_m": (3.793 / 2.2**1.7, 21.001, 9.41, 2.2), "b_n": (0.324 / 3**1.7, 35.0, 10.0, 3.0)}
    (_, b_m), _, (_, b_n) = rates(v, "woo2010")
    assert float(b_m) == pytest.approx(printed("b_m", v, table), rel=1e-6)
    assert float(b_n) == pytest.approx(printed("b_n", v, table), rel=1e-6)
    same = [r for i in (0, 1, 2) for r in (rates(v, "woo2010")[i][0], rates(v, "proposal")[i][0])]
    assert same[::2] == same[1::2]
