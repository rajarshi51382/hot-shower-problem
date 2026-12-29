# The Hot Shower Problem

How one degree of warmth can silence a nerve damaged by multiple sclerosis. An interactive, precomputed simulation for NeuroQuest 2026.

This is an educational model of one simplified nerve fiber. It cannot predict anyone's safe temperature or response to treatment.

## Run it

    uv venv && uv pip install -e ".[dev]"
    uv run pytest -n 4
    python -m http.server 8000 --directory web

Then open http://localhost:8000. (Opening index.html straight from disk will not work: the page uses ES modules, which browsers only load over http.)

## Check it

    node --test "tests/web/*.test.mjs"        # component tests, including agreement with every trace file
    uv run --extra dev pytest tests/contracts  # data format checks
    node tests/e2e/run.mjs                     # browser checks at 360/320 px and 1280 px: keyboard, contrast, reduced motion, no external requests
    node scripts/check-site.mjs                # every file, import and trace URL loads

## Rebuild the data

The site only reads precomputed JSON in `web/data/`. To regenerate it from the model:

    python -m hotshower.checks        # release checks -> hotshower/checks/results.json (about 2 minutes)
    python -m hotshower.sensitivity   # 50 sensitivity cases -> hotshower/sensitivity/results.json (about 3 minutes)
    python -m hotshower.export        # failure map, traces, and copies of the two files above -> web/data/

Then run `node scripts/check-final-data.mjs` before publishing.

## Layout

- `hotshower/`: the model, checks, sensitivity runs and data export
- `web/`: the static site. Components are `web/js/<name>.js`, each exporting `mount(element, store)`
- `web/data/`: JSON written by the model. Files with `meta.fixture: true` are made-up sample data
- `docs/`: methods, parameters, references
- `tests/contracts/`: checks on the data format; `make_fixtures.py` writes the sample data

Slider positions come from `web/data/traces/index.json`, so every position has a precomputed result.
