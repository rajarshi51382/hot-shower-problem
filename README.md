# The Hot Shower Problem

How one degree of warmth can silence a nerve damaged by multiple sclerosis. An interactive, precomputed simulation for NeuroQuest 2026.

This is an educational model of one simplified nerve fiber. It cannot predict anyone's safe temperature or response to treatment.

## Run it

    uv venv && uv pip install -e ".[dev]"
    uv run pytest -n 4
    python -m http.server 8000 --directory web

Then open http://localhost:8000.

## Layout

- `hotshower/`: the model, checks, sensitivity runs and data export
- `web/`: the static site. Components are `web/js/<name>.js`, each exporting `mount(element, store)`
- `web/data/`: JSON written by the model. Files with `meta.fixture: true` are made-up sample data
- `docs/`: methods, parameters, references
- `tests/contracts/`: checks on the data format; `make_fixtures.py` writes the sample data

Slider positions come from `web/data/traces/index.json`, so every position has a precomputed result.
