"""Write the model's results as the JSON files the site reads (web/data/).

Run: python -m hotshower.export            full export (failure map, traces, then the copy step)
     python -m hotshower.export --results-only   only copy the checks and sensitivity results
See build.py for what is computed and how the voltages are thinned.
"""

import os

os.environ.setdefault("NUMBA_NUM_THREADS", "1")  # each worker process runs one fiber at a time

from .build import (  # noqa: E402
    K_BLOCK_PCT,
    LOSS_PCT,
    MECHANISMS,
    TEMPS_C,
    copy_results,
    export,
    firings,
    format_number,
    model_version,
    sweep,
    thin,
)

__all__ = [
    "K_BLOCK_PCT", "LOSS_PCT", "MECHANISMS", "TEMPS_C",
    "copy_results", "export", "firings", "format_number", "model_version", "sweep", "thin",
]  # fmt: skip
