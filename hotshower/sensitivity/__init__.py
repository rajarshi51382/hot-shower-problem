"""Runs every sensitivity case and writes results.json: python -m hotshower.sensitivity

Each group is a module here with a cases() that returns a list of dicts with id, label, change, loss_pct,
failure_temp_c and loss_at_37_5c, plus extras (status, falls_with_loss, justification, sometimes
switches_at_37_5c and flag). This package only collects them. It never changes a number. It adds one
key to each case, "group", the module it came from.

Several groups run the unchanged model under the id "baseline", and two groups run the same doubled
node potassium density under different ids (DUPLICATE_IDS). One copy of each is kept: the first, in the
order of GROUPS. The copies are compared, and any difference in their numbers is listed in
meta.disagreements and makes the command exit with code 1. Extra keys that only a dropped copy has
(for example the baseline's switches_at_37_5c from the channels group) are carried onto the kept case.

A group that raises is listed in meta.crashed with its error, its cases are missing, and the command
exits with code 1.

meta.summary is computed from the cases as they are; nothing in it is typed in by hand.
meta.model_version is the same hash of hotshower/model/*.py that hotshower.export.build.model_version
computes, repeated here so that this package does not depend on the export code.
"""

import hashlib
import importlib
import json
import os
import time
import traceback
from concurrent.futures import ProcessPoolExecutor
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
RESULTS = Path(__file__).with_name("results.json")
GROUPS = ["mechanism", "channels", "passive", "lesion"]  # order in the output; the first baseline is kept
REQUIRED = ("id", "label", "change", "loss_pct", "failure_temp_c", "loss_at_37_5c")
COMPARED = ("loss_pct", "failure_temp_c", "loss_at_37_5c", "status", "falls_with_loss")  # between copies
DUPLICATE_IDS = {"node_g_k_double": "node_gk_double"}  # channels id -> the mechanism id with the same parameters
THREADS_PER_GROUP = "2"
TARGET_C = 37.5


def model_version():
    h = hashlib.sha256()
    for path in sorted((ROOT / "hotshower" / "model").glob("*.py")):
        h.update(path.name.encode())
        h.update(path.read_bytes().replace(b"\r\n", b"\n"))
    return "model-" + h.hexdigest()[:8]


def _worker_setup():
    os.environ["NUMBA_NUM_THREADS"] = THREADS_PER_GROUP  # before numba is imported in this process


def run_group(name):
    """Run one group in this process. Returns (name, its cases or None, search range, error or None, seconds)."""
    start = time.perf_counter()
    try:
        module = importlib.import_module(f"{__name__}.{name}")
        found = module.cases()
        for case in found:
            missing = [key for key in REQUIRED if key not in case]
            if missing:
                raise ValueError(f"case {case.get('id')!r} has no {', '.join(missing)}")
            if len(case["loss_pct"]) != len(case["failure_temp_c"]):
                raise ValueError(f"case {case['id']!r}: loss_pct and failure_temp_c differ in length")
        json.dumps(found, allow_nan=False)  # must be plain JSON
        return name, found, (module.T_MIN_C, module.T_MAX_C), None, time.perf_counter() - start
    except Exception:
        return name, None, None, traceback.format_exc(), time.perf_counter() - start


def merge(by_group):
    """One list from {group: cases}, in the order given. Returns (cases, dropped, disagreements).

    A case is a copy when its id, or the id DUPLICATE_IDS maps it to, is already in the list.
    """
    out, index, dropped, disagreements = [], {}, [], []
    for group, found in by_group.items():
        for case in found:
            kept_id = case["id"] if case["id"] in index else DUPLICATE_IDS.get(case["id"])
            if kept_id not in index:
                index[case["id"]] = len(out)
                out.append({**case, "group": group})
                continue
            kept = out[index[kept_id]]
            differs = [key for key in COMPARED if key in case and key in kept and case[key] != kept[key]]
            dropped.append({"id": case["id"], "group": group, "kept_id": kept_id, "kept_group": kept["group"],
                            "same_numbers": not differs})  # fmt: skip
            for key in differs:
                disagreements.append({"id": case["id"], "group": group, "kept_id": kept_id,
                                      "kept_group": kept["group"], "key": key, "kept": kept[key], "dropped": case[key]})  # fmt: skip
            for key, value in case.items():
                kept.setdefault(key, value)
    return out, dropped, disagreements


def _falls(case):
    """True when each step of more loss lowers the failure temperature, on this case's own grid.

    Uses the group's falls_with_loss when it gave one. Otherwise: strictly lower at each step, with
    a null read from status (or, without status, a null cannot be ordered and the answer is None).
    """
    if "falls_with_loss" in case:
        return case["falls_with_loss"]
    temps = case["failure_temp_c"]
    if any(t is None for t in temps):
        return None
    return all(b < a for a, b in zip(temps, temps[1:]))


def _why_null(case):
    """Why a case has no loss at 37.5 C: which side of 37.5 C its whole line lies on."""
    status = case.get("status") or ["ok" if t is not None else "unknown" for t in case["failure_temp_c"]]
    side = [("above" if s == "conducts_to_max" else "below" if s == "fails_at_min" else "unknown") if t is None
            else ("above" if t > TARGET_C else "below") for t, s in zip(case["failure_temp_c"], status)]  # fmt: skip
    if all(s == "above" for s in side):
        return "never_falls_to_37_5c"  # still conducts at 37.5 C at the largest loss tested
    if all(s == "below" for s in side):
        return "already_below_37_5c"  # already fails below 37.5 C at the smallest loss tested
    return "no_clean_crossing"


def summarize(cases):
    """What the task asks to be stated, computed from the cases."""
    falls = {c["id"]: _falls(c) for c in cases}
    crossings = {c["id"]: c["loss_at_37_5c"] for c in cases if c["loss_at_37_5c"] is not None}
    base = next((c for c in cases if c["id"] == "baseline"), None)
    low, high = (min(crossings, key=crossings.get), max(crossings, key=crossings.get)) if crossings else (None, None)
    steps = sorted({b - a for c in cases for a, b in zip(c["loss_pct"], c["loss_pct"][1:])})
    return {
        "cases": len(cases),
        "loss_grid_step_pct": steps,
        "more_damage_always_lowers_failure_temp_on_grid": all(v is True for v in falls.values()),
        "cases_not_falling_on_grid": [i for i, v in falls.items() if v is not True],
        "flagged": {c["id"]: c["flag"] for c in cases if c.get("flag")},
        "cases_with_several_outcome_changes_at_37_5c": [c["id"] for c in cases if len(c.get("switches_at_37_5c") or []) > 1],
        "baseline_loss_at_37_5c": base["loss_at_37_5c"] if base else None,
        "loss_at_37_5c_min": {"id": low, "value": crossings[low]} if crossings else None,
        "loss_at_37_5c_max": {"id": high, "value": crossings[high]} if crossings else None,
        "cases_with_loss_at_37_5c": len(crossings),
        "loss_at_37_5c_null": {c["id"]: _why_null(c) for c in cases if c["loss_at_37_5c"] is None},
    }  # fmt: skip


def run_all(groups=GROUPS, processes=4, log=print):
    """Run the named groups, at most `processes` at a time. Returns the document for results.json."""
    start = time.perf_counter()
    version = model_version()
    by_group, ranges, errors, seconds = {}, {}, {}, {}
    with ProcessPoolExecutor(min(processes, len(groups)), initializer=_worker_setup) as pool:
        for name, found, t_range, error, took in pool.map(run_group, groups):
            seconds[name] = round(took, 1)
            if error is None:
                by_group[name], ranges[name] = found, t_range
            else:
                errors[name] = error
            log(f"{name}: {'crashed' if error else f'{len(found)} cases'} in {took:.0f} s")
    if model_version() != version:
        raise RuntimeError("hotshower/model changed while the cases ran; run them again")
    if len(set(ranges.values())) > 1:
        raise RuntimeError(f"groups searched different temperature ranges: {ranges}")
    cases, dropped, disagreements = merge(by_group)
    t_min, t_max = next(iter(ranges.values()), (None, None))
    return {
        "meta": {
            "fixture": False,
            "model_version": version,
            "generated_utc": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
            "command": "python -m hotshower.sensitivity",
            "t_min_c": t_min,
            "t_max_c": t_max,
            "target_c": TARGET_C,
            "k_block_pct": 0,
            "note": "No drug in any case. A null failure_temp_c means the failure lies outside t_min_c to t_max_c; "
                    "status says on which side. loss_at_37_5c is a straight-line interpolation between tested losses.",
            "groups": {name: sum(c["group"] == name for c in cases) for name in by_group},
            "dropped_copies": dropped,
            "disagreements": disagreements,
            "crashed": errors,
            "summary": summarize(cases),
            "seconds": seconds,
            "total_seconds": round(time.perf_counter() - start, 1),
        },
        "cases": cases,
    }  # fmt: skip


def write(document, path=RESULTS):
    path = Path(path)
    temporary = path.with_name(path.name + ".tmp")
    temporary.write_text(json.dumps(document, indent=1, ensure_ascii=False, allow_nan=False) + "\n", encoding="utf-8")
    os.replace(temporary, path)
    return path
