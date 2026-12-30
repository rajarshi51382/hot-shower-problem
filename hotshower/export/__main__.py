import argparse
import json
import time
from pathlib import Path

from . import copy_results, export
from .build import WEB_DATA


def main(argv=None):
    ap = argparse.ArgumentParser(prog="python -m hotshower.export", description="Write the site's data files from the model.")
    ap.add_argument("--results-only", action="store_true", help="only copy the checks and sensitivity results")
    ap.add_argument("--coefficient-set", choices=["proposal", "woo2010"], default="proposal", help="rate coefficients (default: proposal)")
    ap.add_argument("--processes", type=int, default=8, help="worker processes (default: 8)")
    ap.add_argument("--provisional", action="store_true", help="mark the files provisional (parameter check not finished)")
    ap.add_argument("--out", type=Path, default=WEB_DATA, help="output folder (default: web/data)")
    args = ap.parse_args(argv)
    if not args.results_only:
        start = time.time()
        summary = export(args.out, coefficient_set=args.coefficient_set, processes=args.processes, provisional=args.provisional)
        summary["seconds"] = round(time.time() - start, 1)
        print(json.dumps(summary, indent=1))
    copy_results(args.out)


if __name__ == "__main__":
    main()
