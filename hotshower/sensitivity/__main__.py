import json
import sys

from . import run_all, write

if __name__ == "__main__":
    document = run_all()
    meta = document["meta"]
    print(f"wrote {write(document)}: {len(document['cases'])} cases, {meta['total_seconds']} s")
    print(json.dumps(meta["summary"], indent=1, ensure_ascii=True))
    for problem in meta["disagreements"]:
        print("DISAGREEMENT", json.dumps(problem, ensure_ascii=True))
    for name, error in meta["crashed"].items():
        print(f"CRASHED {name}:\n{error}")
    sys.exit(1 if meta["crashed"] or meta["disagreements"] else 0)
