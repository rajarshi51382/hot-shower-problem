"""Write MADE-UP sample data in the agreed format, so the site can be built before the model is ready.

Run: python tests/contracts/make_fixtures.py. Refuses to overwrite real results.
"""
import json
import math
from pathlib import Path

DATA = Path(__file__).resolve().parents[2] / "web" / "data"
META = {"fixture": True, "model_version": "sample", "t_min_c": 33.0, "t_max_c": 45.0}
LOSS = [0, 4, 8, 12, 16, 20]
KBLOCK = [0, 25, 50]
MECH = ["all", "na_inactivation", "k_channels"]
TEMPS = [33 + 0.5 * i for i in range(25)]
TIME = [round(0.05 * i, 3) for i in range(61)]
NODES = list(range(1, 16))
DAMAGED = [7, 8, 9, 10]


def fail_temp(mech, k, loss):
    if loss == 0:
        return None
    t = 43.3 - 0.5 * loss + 0.04 * k + {"all": 0, "na_inactivation": 0.8, "k_channels": 0.4}[mech]
    return round(t, 2) if t < 45 else None


def write(name, obj):
    path = DATA / name
    if path.exists() and not json.loads(path.read_text(encoding="utf-8"))["meta"]["fixture"]:
        raise SystemExit(f"{path} holds real results; not overwriting")
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(obj, separators=(",", ":")) + "\n", encoding="utf-8")


def run(temp, ft):
    arrives = ft is None or temp < ft
    last = 15 if arrives else 8
    v = [[round(100 * math.exp(-(((t - 0.12 * n) / 0.12) ** 2)) - 80, 1) if n <= last else -80.0 for t in TIME] for n in NODES]
    return {"temp_c": temp, "arrives": arrives, "last_node": last, "v_mv": v}


def main():
    curves = []
    for m in MECH:
        for k in KBLOCK:
            f = [fail_temp(m, k, x) for x in LOSS]
            curves.append({"mechanism": m, "k_block_pct": k, "failure_temp_c": f,
                           "status": ["conducts_to_max" if t is None else "ok" for t in f]})
            for x, t in zip(LOSS, f):
                write(f"traces/{m}_k{k}_l{x}.json", {"meta": META, "temps_c": TEMPS, "time_ms": TIME, "nodes": NODES,
                      "damaged_nodes": DAMAGED if x else [], "runs": [run(c, t) for c in TEMPS]})
    write("traces/index.json", {"meta": META, "loss_pct": LOSS, "temps_c": TEMPS, "k_block_pct": KBLOCK, "mechanisms": MECH})
    write("failure_map.json", {"meta": META, "loss_pct": LOSS, "k_block_pct": KBLOCK, "mechanisms": MECH, "curves": curves})
    write("sensitivity.json", {"meta": META, "cases": [
        {"id": f"sample_{i}", "label": f"Sample case {i}", "change": "made up", "loss_pct": LOSS[2:],
         "failure_temp_c": [round(43.3 + d - 0.5 * x, 2) for x in LOSS[2:]], "loss_at_37_5c": round((5.8 + d) / 0.5, 2)}
        for i, d in enumerate([0, -1.5, 1.5], 1)]})
    write("checks.json", {"meta": META, "checks": [
        {"id": "sample", "title": "Sample check", "expectation": "made up", "result": "made up", "status": "reported", "evidence": "none"}]})


if __name__ == "__main__":
    main()
