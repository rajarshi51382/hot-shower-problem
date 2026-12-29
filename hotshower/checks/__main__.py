import sys

from . import run_all, write

if __name__ == "__main__":
    document = run_all()
    print(f"wrote {write(document)}: {document['meta']['counts']}")
    sys.exit(1 if document["meta"]["crashed"] else 0)
