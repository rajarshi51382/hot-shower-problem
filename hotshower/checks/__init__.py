"""Runs every check and writes results.json: python -m hotshower.checks

Each check is a module here with a run() that returns a dict with id, title, expectation, result, status
and evidence. This package only collects those dicts. It never changes one: whatever run() returns is
written as it is, extra keys included.

If a check raises instead of returning, it is recorded with status "fail", the error as its result and
"crashed": true, and the command exits with code 1. A crash is not a judgement of the model.

meta.model_version is the same hash of hotshower/model/*.py that hotshower.export.build.model_version
computes, repeated here so that the checks do not depend on the export code.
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
CHECKS = ["speed", "cooling", "kblock", "even", "thin", "converge"]  # order in the output
REQUIRED = ("id", "title", "expectation", "result", "status", "evidence")
STATUSES = ("pass", "fail", "reported")
THREADS_PER_CHECK = "2"


def model_version():
    h = hashlib.sha256()
    for path in sorted((ROOT / "hotshower" / "model").glob("*.py")):
        h.update(path.name.encode())
        h.update(path.read_bytes().replace(b"\r\n", b"\n"))
    return "model-" + h.hexdigest()[:8]


def _worker_setup():
    os.environ["NUMBA_NUM_THREADS"] = THREADS_PER_CHECK  # before numba is imported in this process


def run_one(name):
    """Run one check in this process. Returns (name, its dict or None, error text or None, seconds)."""
    start = time.perf_counter()
    try:
        check = importlib.import_module(f"{__name__}.{name}").run()
        missing = [key for key in REQUIRED if key not in check]
        if missing:
            raise ValueError(f"run() returned no {', '.join(missing)}")
        if check["status"] not in STATUSES:
            raise ValueError(f"run() returned status {check['status']!r}")
        json.dumps(check, allow_nan=False)  # must be plain JSON
        return name, check, None, time.perf_counter() - start
    except Exception:
        return name, None, traceback.format_exc(), time.perf_counter() - start


def crashed(name, error):
    return {
        "id": name,
        "title": f"Check {name}",
        "expectation": "The check runs to the end and reports a status",
        "result": "The check raised an error and judged nothing: " + error.strip().splitlines()[-1],
        "status": "fail",
        "evidence": f"hotshower/checks/{name}.py",
        "crashed": True,
        "error": error,
    }


def run_all(names=CHECKS, processes=4, log=print):
    """Run the named checks, at most `processes` at a time. Returns the document for results.json."""
    start = time.perf_counter()
    version = model_version()
    found = {}
    with ProcessPoolExecutor(min(processes, len(names)), initializer=_worker_setup) as pool:
        for name, check, error, seconds in pool.map(run_one, names):
            found[name] = (check if error is None else crashed(name, error)), error, seconds
            log(f"{name}: {found[name][0]['status']}{' (crashed)' if error else ''} in {seconds:.0f} s")
    if model_version() != version:
        raise RuntimeError("hotshower/model changed while the checks ran; run them again")
    checks = [found[name][0] for name in names]
    return {
        "meta": {
            "fixture": False,
            "model_version": version,
            "generated_utc": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
            "command": "python -m hotshower.checks",
            "counts": {s: sum(c["status"] == s for c in checks) for s in STATUSES},
            "crashed": [name for name in names if found[name][1] is not None],
            "seconds": {name: round(found[name][2], 1) for name in names},
            "total_seconds": round(time.perf_counter() - start, 1),
        },
        "checks": checks,
    }


def write(document, path=RESULTS):
    path = Path(path)
    temporary = path.with_name(path.name + ".tmp")
    temporary.write_text(json.dumps(document, indent=1, ensure_ascii=False, allow_nan=False) + "\n", encoding="utf-8")
    os.replace(temporary, path)
    return path
