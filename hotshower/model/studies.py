"""Prints every table in NOTES.md that is marked with a study name.

    python -m hotshower.model.studies [name ...]     (no name runs them all)

Names are the keys of STUDIES at the end of this file. Two runs go side by side. Nothing is written to disk.
"""

import sys
from concurrent.futures import ThreadPoolExecutor

import numpy as np

from .fiber import failure_temperature, simulate
from .params import Params

LOSSES = (8, 10, 12, 14, 16, 20)
WIDE = {"t_min": 20.0, "t_max": 60.0}
MRG_15UM = dict(axon_diameter_um=11.5, node_diameter_um=5.0, internode_length_um=1450.0)

VARIANTS = {
    "baseline": {},
    "n^2 everywhere": dict(node_k_power=2, exposed_k_power=2),
    "n^2 at nodes only": dict(node_k_power=2),
    "n^2 on exposed membrane only": dict(exposed_k_power=2),
    "Woo 2010 coefficients": dict(coefficient_set="woo2010"),
    "axial resistivity heated": dict(q10_axial_resistivity=1 / 1.3),
    "exposed capacitance 1.5": dict(exposed_capacitance=1.5),
    "exposed capacitance 2": dict(exposed_capacitance=2.0),
    "exposed gNa halved": dict(exposed_g_na=0.06),
    "exposed gNa x1.5": dict(exposed_g_na=0.18),
    "exposed gK halved": dict(exposed_g_k=0.018),
    "exposed gK doubled": dict(exposed_g_k=0.072),
    "node leak 0.0728": dict(node_g_leak=0.0728),
    "node leak 0.130": dict(node_g_leak=0.130),
    "node gNa 1.812": dict(node_g_na=1.812),
    "node gNa 1.0": dict(node_g_na=1.0),
    "node gK 0": dict(node_g_k=0.0),
    "node gK x4": dict(node_g_k=0.32),
    "axial resistivity 100": dict(axial_resistivity_ohm_cm=100.0),
    "myelin capacitance 0.1": dict(myelin_membrane_capacitance=0.1),
    "Frijns internode R and C": dict(myelin_membrane_capacitance=1.17, myelin_membrane_g=0.0035),
    "MRG 15 um geometry": MRG_15UM,
    "node diameter 5 um": dict(node_diameter_um=5.0),
    "segment length 1000 um": dict(internode_length_um=1000.0),
    "segment 1380, node 2.5 um": dict(internode_length_um=1380.0, node_length_um=2.5),
    "two damaged segments": dict(lesion_segments=(7, 8)),
    "five damaged segments": dict(lesion_segments=(6, 7, 8, 9, 10)),
}


def _failures(jobs):
    """Failure temperature for each (loss, block, mechanism, params): -inf if blocked at 20 C, inf if fine at 60 C."""
    ends = {"fails_at_min": -np.inf, "conducts_to_max": np.inf}
    with ThreadPoolExecutor(2) as pool:
        return np.array([ends.get(s, t) for t, s in pool.map(lambda job: failure_temperature(*job, **WIDE), jobs)])


def _table(rows, columns):
    """rows: name -> (mechanism, params); columns: (loss, block). Prints names against temperatures."""
    temps = _failures([(loss, k, mech, p) for mech, p in rows.values() for loss, k in columns])
    print(f"{'% loss/% block':32}", *(f"{loss:>4}/{k:<2}" for loss, k in columns))
    for name, row in zip(rows, temps.reshape(len(rows), -1)):
        print(f"{name:32}", *(f"{t:7.2f}" for t in row), flush=True)


def results():
    for k in (0, 25, 50):
        _table({f"block {k}%": ("all", Params())}, [(x, k) for x in LOSSES])
    mechanisms = ("na_inactivation", "k_channels", "na_activation", "conductances")
    _table({m: (m, Params()) for m in mechanisms}, [(x, 0) for x in LOSSES])
    for t in (37.0, 37.5, 38.0):
        low, high = 5.0, 25.0
        while high - low > 0.005:
            mid = (low + high) / 2
            low, high = (mid, high) if simulate(mid, t).arrives else (low, mid)
        print(f"largest loss that conducts at {t} C: {low:.1f}%")
    print("healthy speed, m/s:", {t: round(simulate(0, t).velocity_m_s, 1) for t in (25, 37, 45, 60)})


def variants():
    rows = {name: ("all", Params(**change)) for name, change in VARIANTS.items()}
    rows |= {f"whole fiber scaled to {d} um": ("all", Params().scaled_to(d)) for d in (10, 2)}
    _table(rows, [(8, 0), (12, 0), (16, 0), (20, 0), (12, 25), (12, 50)])


def block_gain():
    """How much potassium block raises the failure temperature, for the choices it depends on."""
    losses = (8, 10, 12, 14, 16)
    names = ("baseline", "n^2 everywhere", "node leak 0.0728", "node leak 0.130", "node gNa 1.0", "MRG 15 um geometry")
    for name in names:
        p = Params(**VARIANTS[name])
        t = _failures([(x, k, "all", p) for k in (0, 25, 50) for x in losses]).reshape(3, -1)
        print(f"{name:22} 25%:", *(f"{d:5.2f}" for d in t[1] - t[0]), "  50%:", *(f"{d:5.2f}" for d in t[2] - t[0]))
        above = simulate(12, t[2][2] + 0.05, 50, params=p)
        print(f"{'':22} last node to fire just above failure at 12% loss, 50% block: {above.last_node}", flush=True)


def heat():
    """Heating choices that differ from the cited sources."""
    rows = {f"conductance factor {q}": ("all", Params(q10_conductance=q)) for q in (1.4, 1.3, 1.2, 1.0)}
    rows["axial resistivity 1/1.3"] = ("all", Params(q10_axial_resistivity=1 / 1.3))
    _table(rows, [(x, 0) for x in (8, 12, 16, 20)] + [(12, 50)])

    def arrives(loss, k, t):
        scale = (t + 273.15) / 310.15
        return simulate(loss, t, k, params=Params(e_na_mv=66 * scale, e_k_mv=-88 * scale)).arrives

    found = []
    for loss, k in ((8, 0), (12, 0), (16, 0), (20, 0), (12, 50)):
        low = failure_temperature(loss, k)[0] - 0.5
        found.append(next(t for t in np.arange(low, low + 1, 0.005) if not arrives(loss, k, t)))
    print(f"{'ENa and EK follow temperature':32}", *(f"{t:7.2f}" for t in found))


def accuracy():
    columns = [(x, k) for x in (8, 12, 20) for k in (0, 50)]
    changes = {
        "baseline": {},
        "time step / 2": dict(dt_ms=0.0005),
        "time step / 4": dict(dt_ms=0.00025),
        "compartments x 2": dict(exposed_cells=24, myelin_cells=40),
        "compartments x 4": dict(exposed_cells=48, myelin_cells=80),
        "24 ms window": dict(t_stop_ms=24.0),
        "firing threshold 30 mV": dict(spike_threshold_mv=30.0),
        "firing threshold 80 mV": dict(spike_threshold_mv=80.0),
    }
    temps = _failures([(x, k, "all", Params(**c)) for c in changes.values() for x, k in columns]).reshape(-1, 6)
    print("change in failure temperature; loss/block", columns)
    for name, row in zip(changes, temps - temps[0]):
        print(f"{name:32}", *(f"{d:8.4f}" for d in row), flush=True)


def stimulus():
    changes = {
        "5 nA for 0.05 ms": {},
        "20 nA for 0.05 ms": dict(stim_na=20.0),
        "40 nA for 0.05 ms": dict(stim_na=40.0),
        "5 nA for 0.3 ms": dict(stim_ms=0.3),
        "5 nA for 0.5 ms": dict(stim_ms=0.5),
        "damage at segments 3-5": dict(lesion_segments=(3, 4, 5)),
        "damage at segments 12-14": dict(lesion_segments=(12, 13, 14)),
    }
    rows = {name: ("all", Params(**c)) for name, c in changes.items()}
    _table(rows, [(12, 0), (16, 0), (20, 0), (12, 50), (16, 50), (18, 50), (20, 50)])


def even():
    p = Params(damage_pattern="even")
    for loss in (12, 20, 50, 80, 90, 95):
        print(f"{loss}% of layers lost everywhere:", failure_temperature(loss, params=p, **WIDE))


def _switches(loss, k, mechanism, temps, p=Params()):
    on = [simulate(loss, t, k, mechanism, p).arrives for t in temps]
    return [(round(float(temps[i]), 3), on[i]) for i in range(1, len(on)) if on[i] != on[i - 1]]


def bands():
    """Cases that switch more than once: scans in 0.01 C steps, 33 to 42 C."""
    temps = np.arange(3300, 4201) / 100
    jobs = [(x, k, "all") for k in (0, 25, 50) for x in np.arange(16, 30.01, 0.25)]
    jobs += [(float(x), k, m) for m in ("na_inactivation", "k_channels") for k in (0, 25, 50) for x in range(16, 31)]
    with ThreadPoolExecutor(2) as pool:
        for (loss, k, mech), seen in zip(jobs, pool.map(lambda job: _switches(*job, temps), jobs)):
            if len(seen) > 1:
                steps = ", ".join(f"{'conducts' if on else 'fails'} from {t}" for t, on in seen)
                start = "blocked" if seen[0][1] else "conducts"
                print(f"{mech}, {k}% block, {loss}% loss: {start} at 33, {steps};", failure_temperature(loss, k, mech))
                sys.stdout.flush()
    near = np.arange(38450, 38551) / 1000
    for name, p in {"5 nA": Params(), "20 nA": Params(stim_na=20.0), "dt / 4": Params(dt_ms=0.00025)}.items():
        print(f"18% loss, 50% block, {name}, 0.001 C steps:", _switches(18, 50, "all", near, p))


def echoes():
    """How often nodes fire more than once in the runs the site shows."""
    jobs = [(x, t, k, m) for m in ("all", "na_inactivation", "k_channels") for k in (0, 25, 50)
            for x in (0, 4, 8, 12, 16, 20) for t in np.arange(33, 45.01, 0.5)]  # fmt: skip

    def count(job):
        high = simulate(*job, record=True).node_v_mv >= Params().v_rest_mv + Params().spike_threshold_mv
        return (high[:, 1:] & ~high[:, :-1]).sum(axis=1)

    with ThreadPoolExecutor(2) as pool:
        spikes = np.array(list(pool.map(count, jobs)))
    print(f"{(spikes > 1).any(axis=1).sum()} of {len(jobs)} runs have a node that fires more than once")
    print("most spikes at one node:", spikes.max(), " at node 15:", spikes[:, -1].max())
    print("12% loss, 38 C:", count((12, 38.0, 0, "all")), " 37 C:", count((12, 37.0, 0, "all")))


STUDIES = {f.__name__: f for f in (results, variants, block_gain, heat, accuracy, stimulus, even, bands, echoes)}

if __name__ == "__main__":
    names = sys.argv[1:] or list(STUDIES)
    if not set(names) <= set(STUDIES):
        sys.exit(f"choose from: {', '.join(STUDIES)}")
    for name in names:
        print(f"\n== {name}")
        STUDIES[name]()
