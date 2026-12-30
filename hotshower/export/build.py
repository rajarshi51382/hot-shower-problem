"""Compute the failure map and the voltage traces, and write them in the agreed format.

What is computed, for every heat effect x potassium block x myelin loss:

1. failure_temp_c: the LOWEST failing temperature found. Temperatures are stepped upward from t_min in
   steps of Params.scan_step_c (0.02 C) until a run fails, then the gap is halved down to 0.001 C. The
   value written is a temperature that was itself simulated and failed; 0.001 C below it the signal
   arrived. A failing range narrower than the scan step can be stepped over.
   hotshower.model.failure_temperature (used by the sensitivity runs) searches the same way but returns the
   middle of its last bracket, under 0.001 C wide, which is then rounded. So for the same nerve the value
   here is equal to the sensitivity value or 0.001 C above it. Neither is wrong at the stated resolution.
2. arrives: one direct simulation at every temperature on the slider grid. The signal can fail, get
   through again over a narrow range and fail again, so this grid, not failure_temp_c, is the outcome.
   The scan in step 1 visits every grid temperature, so the grid is true below failure_temp_c.
3. traces: the same grid run again with recording on. The export stops if a recorded run disagrees
   with the grid from step 2. The data is never edited to make them agree.

Voltages are recorded every 0.01 ms and thinned to one value per 0.05 ms, keeping every local peak and
trough (see thin), so spike peaks are exact and the gap between two firings of one node is not filled in.
Each trace file ends 0.5 ms or more after the last moment any node is over 5 mV from rest in any of its
runs, so later firings of the same node (echo spikes) stay in. Voltages are rounded to 0.1 mV.
"""

import hashlib
import json
import math
import os
import shutil
from concurrent.futures import ProcessPoolExecutor
from dataclasses import replace
from pathlib import Path

import numpy as np

from hotshower.model import Params, simulate

ROOT = Path(__file__).resolve().parents[2]
WEB_DATA = ROOT / "web" / "data"
RESULT_COPIES = {"checks": "checks.json", "sensitivity": "sensitivity.json"}  # hotshower/<name>/results.json -> web/data/<file>

LOSS_PCT = list(range(0, 21))
TEMPS_C = [round(33 + 0.5 * i, 3) for i in range(25)]
K_BLOCK_PCT = [0, 25, 50]
MECHANISMS = ["all", "na_inactivation", "k_channels"]

TRACE_STEP_MS = 0.05
QUIET_MV = 5.0  # a node this close to rest counts as quiet when choosing where a trace file ends
TAIL_MS = 0.5  # kept after the last activity, then rounded up to a multiple of this
MIN_WINDOW_MS = 2.0
PROVISIONAL_REASON = "A separate check of the model's parameters against their sources is not finished."


def model_version():
    """Identifies the model code: a hash of the files in hotshower/model."""
    h = hashlib.sha256()
    for path in sorted((ROOT / "hotshower" / "model").glob("*.py")):
        h.update(path.name.encode())
        h.update(path.read_bytes().replace(b"\r\n", b"\n"))
    return "model-" + h.hexdigest()[:8]


def milli(temp_c):
    return round(temp_c * 1000)


def sweep(arrives, t_min_m, t_max_m, step_m):
    """Lowest failing temperature found, in thousandths of a degree.

    arrives(m) -> bool for a temperature of m/1000 C. Steps up from t_min_m by step_m (the last step is
    cut to end on t_max_m), stops at the first failure and halves the gap to 0.001 C.
    Returns (m, "ok"), (None, "conducts_to_max") or (None, "fails_at_min").
    """
    if not (t_min_m < t_max_m and step_m >= 1):
        raise ValueError("need t_max above t_min and a positive step")
    if not arrives(t_min_m):
        return None, "fails_at_min"
    good = t_min_m
    while good < t_max_m:
        bad = min(good + step_m, t_max_m)
        if not arrives(bad):
            break
        good = bad
    else:
        return None, "conducts_to_max"
    while bad - good > 1:
        mid = (good + bad) // 2
        if arrives(mid):
            good = mid
        else:
            bad = mid
    return bad, "ok"


def thin(v, factor):
    """Keep sample 0, then one value for each further `factor` samples. Last axis is time.

    The value is the highest local peak in those samples if they hold one, else the lowest local trough if
    they hold one, else the last of them. So every node's highest voltage is exact, and the gap between two
    spikes is not filled in unless it is narrower than one stored step. A peak or trough can be drawn up to
    one stored step away from when it happened.
    """
    v = np.asarray(v, dtype=float)
    bins = (v.shape[-1] - 1) // factor
    stop = 1 + bins * factor
    before = v[..., 0 : stop - 1]
    here = v[..., 1:stop]
    after = np.concatenate([v[..., 2:stop], v[..., stop - 1 : stop] if stop >= v.shape[-1] else v[..., stop : stop + 1]], axis=-1)
    shape = (*v.shape[:-1], bins, factor)
    peaks = np.where((here > before) & (here >= after), here, -np.inf).reshape(shape).max(axis=-1)
    troughs = np.where((here < before) & (here <= after), here, np.inf).reshape(shape).min(axis=-1)
    last = here.reshape(shape)[..., -1]
    out = np.where(np.isfinite(peaks), peaks, np.where(np.isfinite(troughs), troughs, last))
    return np.concatenate([v[..., :1], out], axis=-1)


def firings(above_rest, threshold):
    """How many times each row fires: rises above threshold, counted again only after falling below half of it."""
    a = np.asarray(above_rest)
    counts = np.zeros(a.shape[:-1], dtype=int)
    armed = np.ones(a.shape[:-1], dtype=bool)
    for i in range(a.shape[-1]):
        col = a[..., i]
        fire = armed & (col > threshold)
        counts += fire
        armed = (armed & ~fire) | (col < threshold / 2)
    return counts


def format_number(x, decimals=1):
    """Shortest JSON text for x rounded to `decimals`: -78.0 -> "-78", 12.34 -> "12.3"."""
    s = f"{x:.{decimals}f}"
    if "." in s:
        s = s.rstrip("0").rstrip(".")
    return "0" if s in ("-0", "") else s


def dumps(obj):
    return json.dumps(obj, separators=(",", ":"), allow_nan=False)


def write_text(path, text):
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_name(path.name + ".tmp")
    tmp.write_text(text + "\n", encoding="utf-8", newline="\n")
    os.replace(tmp, path)


def trace_name(mechanism, k_block, loss):
    return f"{mechanism}_k{k_block}_l{loss}.json"


def one_nerve(job):
    """Everything for one heat effect, potassium block and myelin loss. Writes its trace file."""
    mechanism, k_block, loss, temps_c, params, meta, out_dir = job
    p = params
    cache = {}

    def arrives(m):
        if m not in cache:
            cache[m] = simulate(loss, m / 1000, k_block, mechanism, p).arrives
        return cache[m]

    grid_m = [milli(t) for t in temps_c]
    fail_m, status = sweep(arrives, grid_m[0], grid_m[-1], milli(p.scan_step_c))
    scanned = set(cache)
    row = [bool(arrives(m)) for m in grid_m]  # direct simulation; reuses scan runs at the same temperature
    if status == "ok":
        below = [m for m in grid_m if m < fail_m]
        unscanned = [m / 1000 for m in below if m not in scanned]
        if unscanned:
            raise RuntimeError(f"{mechanism} k{k_block} l{loss}: the scan skipped grid temperatures {unscanned}")
        if not all(cache[m] for m in below):
            raise RuntimeError(f"{mechanism} k{k_block} l{loss}: a grid run fails below the failure temperature")

    factor = round(TRACE_STEP_MS / p.record_every_ms)
    runs, volts = [], []
    for t, m, expected in zip(temps_c, grid_m, row):
        r = simulate(loss, m / 1000, k_block, mechanism, p, record=True)
        if r.arrives != expected:
            raise RuntimeError(
                f"{mechanism} k{k_block} l{loss} at {t} C: the recorded run {'arrives' if r.arrives else 'fails'} "
                "but the unrecorded run does not agree. Find the cause; do not edit the data."
            )
        if not np.all(np.abs(r.node_v_mv[:, 0] - p.v_rest_mv) < 0.05):
            raise RuntimeError(f"{mechanism} k{k_block} l{loss} at {t} C: the trace does not start at rest")
        runs.append((t, r.arrives, r.last_node))
        volts.append(r.node_v_mv)
    volts = np.array(volts)  # runs x nodes x recorded times
    raw_step = p.record_every_ms
    busy = np.flatnonzero((np.abs(volts - p.v_rest_mv) > QUIET_MV).any(axis=(0, 1)))
    last_busy_ms = float(busy[-1] * raw_step) if busy.size else 0.0
    full_ms = (volts.shape[-1] - 1) // factor * TRACE_STEP_MS
    window_ms = min(full_ms, max(MIN_WINDOW_MS, math.ceil((last_busy_ms + TAIL_MS) / TAIL_MS - 1e-9) * TAIL_MS))
    keep = round(window_ms / TRACE_STEP_MS) + 1
    cut = (keep - 1) * factor + 1  # recorded samples that fall inside the window
    thinned = thin(volts, factor)[..., :keep]
    left_out = float(np.abs(volts[..., cut:] - p.v_rest_mv).max()) if cut < volts.shape[-1] else 0.0
    peak_error = float(np.abs(thinned.max(axis=-1) - volts[..., :cut].max(axis=-1)).max())

    lesion = sorted({n for k in p.lesion_segments for n in (k, k + 1)})
    time_ms = [round(i * TRACE_STEP_MS, 3) for i in range(keep)]
    run_text = ",".join(
        '{"temp_c":%s,"arrives":%s,"last_node":%d,"v_mv":[%s]}'
        % (dumps(t), dumps(a), last, ",".join("[" + ",".join(format_number(x) for x in node) + "]" for node in v))
        for (t, a, last), v in zip(runs, thinned.tolist())
    )
    text = '{"meta":%s,"temps_c":%s,"time_ms":%s,"nodes":%s,"damaged_nodes":%s,"runs":[%s]}' % (
        dumps(meta), dumps(temps_c), dumps(time_ms), dumps(list(range(1, p.n_nodes + 1))),
        dumps(lesion if loss > 0 else []), run_text,
    )  # fmt: skip
    name = trace_name(mechanism, k_block, loss)
    write_text(Path(out_dir) / name, text)
    spikes = firings(np.round(volts[..., :cut], 1) - p.v_rest_mv, p.spike_threshold_mv)  # runs x nodes
    stored = firings(np.round(thinned, 1) - p.v_rest_mv, p.spike_threshold_mv)
    return {
        "key": (mechanism, k_block, loss), "name": name, "bytes": len(text) + 1,
        "failure_temp_c": None if fail_m is None else round(fail_m / 1000, 3), "status": status, "arrives": row,
        "window_ms": window_ms, "last_busy_ms": last_busy_ms, "left_out_mv": left_out, "peak_error_mv": peak_error,
        "runs_with_repeat_firing": int((spikes > 1).any(axis=1).sum()),
        "max_firings_at_one_node": int(spikes.max()), "runs_where_thinning_changed_firing_count": int((spikes != stored).any(axis=1).sum()),
        "simulations": len(cache) + len(row),
    }  # fmt: skip


def is_fixture(path):
    try:
        return json.loads(path.read_text(encoding="utf-8"))["meta"]["fixture"] is True
    except (OSError, ValueError, KeyError, TypeError):
        return False


def copy_results(out_dir=WEB_DATA, root=ROOT, log=print):
    """Copy the checks and sensitivity results to the site's data folder, unchanged, when they exist."""
    copied = []
    for package, target in RESULT_COPIES.items():
        source = Path(root) / "hotshower" / package / "results.json"
        if not source.exists():
            log(f"skipped {target}: {source} does not exist yet")
            continue
        meta = json.loads(source.read_text(encoding="utf-8")).get("meta") or {}  # also proves it is JSON
        Path(out_dir).mkdir(parents=True, exist_ok=True)
        shutil.copyfile(source, Path(out_dir) / target)
        copied.append(target)
        note = "" if meta.get("model_version") == model_version() else (
            f"  WARNING: its meta.model_version is {meta.get('model_version')!r}, the model here is {model_version()!r}")
        log(f"copied {source} -> {Path(out_dir) / target}{note}")
    return copied


def export(out_dir=WEB_DATA, coefficient_set="proposal", processes=8, loss_pct=LOSS_PCT, temps_c=TEMPS_C,
           k_block_pct=K_BLOCK_PCT, mechanisms=MECHANISMS, provisional=True, log=print):  # fmt: skip
    """Compute and write failure_map.json and traces/**. Returns a summary dict."""
    out_dir = Path(out_dir)
    params = replace(Params(), coefficient_set=coefficient_set)
    temps_c = [round(float(t), 3) for t in temps_c]
    loss_pct = [int(x) for x in loss_pct]
    if temps_c != sorted(set(temps_c)) or len(temps_c) < 2:
        raise ValueError("temperatures must be increasing")
    step_m = milli(params.scan_step_c)
    if any((milli(t) - milli(temps_c[0])) % step_m for t in temps_c):
        raise ValueError("every grid temperature must be a whole number of scan steps above the lowest")
    meta = {
        "fixture": False,
        "provisional": bool(provisional),
        "model_version": model_version(),
        "coefficient_set": coefficient_set,
        "t_min_c": temps_c[0],
        "t_max_c": temps_c[-1],
        "scan_step_c": params.scan_step_c,
        "failure_temp_resolution_c": 0.001,
        "trace_step_ms": TRACE_STEP_MS,
        "trace_voltage_decimals": 1,
    }
    if provisional:
        meta["provisional_reason"] = PROVISIONAL_REASON
    map_meta = {
        **meta,
        "failure_temp_definition": "Lowest failing temperature found: stepped up from t_min_c by scan_step_c until a "
        "run failed, then halved to failure_temp_resolution_c. A failing range narrower than the scan step can be missed. "
        "The value is the lowest temperature, in steps of failure_temp_resolution_c, at which a run failed. "
        "sensitivity.json reports the middle of its last search bracket instead, so its value for the same nerve "
        "can be failure_temp_resolution_c lower.",
        "arrives_definition": "arrives[loss index][temperature index]: one direct simulation at each temps_c value. "
        "It can be true above failure_temp_c, where the signal gets through again over a narrow range.",
        "trace_thinning": "Recorded every %g ms, stored every %g ms. A stored value is the local peak or trough "
        "within its %g ms if there is one, so peaks are exact but can be drawn up to %g ms late or early; otherwise "
        "it is the value at that time. Each file ends at least %g ms after the last time any node is more than %g mV "
        "from rest." % (params.record_every_ms, TRACE_STEP_MS, TRACE_STEP_MS, TRACE_STEP_MS, TAIL_MS, QUIET_MV),
    }  # fmt: skip

    staging = out_dir / ".export_tmp"
    if staging.exists():
        shutil.rmtree(staging)  # only ever holds this exporter's unfinished output
    jobs = [(m, k, x, temps_c, params, meta, str(staging / "traces")) for m in mechanisms for k in k_block_pct for x in loss_pct]
    simulate(0, 37.0, params=params)  # compile once before the workers start
    if processes > 1:
        with ProcessPoolExecutor(max_workers=processes) as pool:
            done = list(pool.map(one_nerve, jobs, chunksize=1))
    else:
        done = [one_nerve(j) for j in jobs]
    by_key = {d["key"]: d for d in done}

    curves = [
        {
            "mechanism": m,
            "k_block_pct": k,
            "failure_temp_c": [by_key[m, k, x]["failure_temp_c"] for x in loss_pct],
            "status": [by_key[m, k, x]["status"] for x in loss_pct],
            "arrives": [by_key[m, k, x]["arrives"] for x in loss_pct],
        }
        for m in mechanisms
        for k in k_block_pct
    ]
    grid = {"loss_pct": loss_pct, "temps_c": temps_c, "k_block_pct": k_block_pct, "mechanisms": mechanisms}
    write_text(staging / "failure_map.json", dumps({"meta": map_meta, **grid, "curves": curves}))
    write_text(staging / "traces" / "index.json", dumps({"meta": map_meta, **grid}))

    # Publish: new traces first, the index and the map last. Sample traces the new grid no longer names go.
    (out_dir / "traces").mkdir(parents=True, exist_ok=True)
    names = {d["name"] for d in done} | {"index.json"}
    removed, kept = [], []
    for old in sorted((out_dir / "traces").glob("*.json")):
        if old.name not in names:
            if is_fixture(old):
                old.unlink()
                removed.append(old.name)
            else:
                kept.append(old.name)
    for d in done:
        os.replace(staging / "traces" / d["name"], out_dir / "traces" / d["name"])
    os.replace(staging / "traces" / "index.json", out_dir / "traces" / "index.json")
    os.replace(staging / "failure_map.json", out_dir / "failure_map.json")
    shutil.rmtree(staging)

    returns = [
        {"mechanism": m, "k_block_pct": k, "loss_pct": x, "temp_c": t}
        for (m, k, x), d in by_key.items()
        if d["status"] == "ok"
        for t, a in zip(temps_c, d["arrives"])
        if a and t >= d["failure_temp_c"]
    ]
    trace_bytes = sum(d["bytes"] for d in done)
    summary = {
        "model_version": meta["model_version"],
        "coefficient_set": coefficient_set,
        "trace_files": len(done),
        "runs": len(done) * len(temps_c),
        "trace_bytes": trace_bytes,
        "total_bytes": trace_bytes + sum((out_dir / f).stat().st_size for f in ("failure_map.json", "traces/index.json")),
        "largest_trace_bytes": max(d["bytes"] for d in done),
        "window_ms_min_max": [min(d["window_ms"] for d in done), max(d["window_ms"] for d in done)],
        "max_left_out_mv": max(d["left_out_mv"] for d in done),
        "max_peak_error_mv": max(d["peak_error_mv"] for d in done),
        "runs_with_repeat_firing": sum(d["runs_with_repeat_firing"] for d in done),
        "max_firings_at_one_node": max(d["max_firings_at_one_node"] for d in done),
        "runs_where_thinning_changed_firing_count": sum(d["runs_where_thinning_changed_firing_count"] for d in done),
        "simulations": sum(d["simulations"] for d in done),
        "status_counts": {s: sum(d["status"] == s for d in done) for s in ("ok", "conducts_to_max", "fails_at_min")},
        "arrives_above_failure_temp": returns,
        "stale_sample_traces_removed": removed,
        "unlisted_traces_left_alone": kept,
    }
    log(f"wrote {len(done)} trace files, {trace_bytes / 1e6:.2f} MB; total with map and index {summary['total_bytes'] / 1e6:.2f} MB")
    return summary
