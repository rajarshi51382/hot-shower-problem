# The Hot Shower Problem

For many people with MS, getting warm can bring symptoms back for a while, and cooling down usually eases them [1, 2, 23]. This site shows one way that can happen: in our model nerve, one degree of warmth stops the signal and one degree of cooling brings it back. An interactive, precomputed simulation for NeuroQuest 2026. Reference numbers are those in `docs/references.md`.

This is an educational model of one simplified nerve fiber. It cannot predict anyone's safe temperature or response to treatment. Do not use heat to test your symptoms.

## Run it

The site is plain static files and needs no install. From this folder:

    python -m http.server 8000 --directory web

Then open http://localhost:8000. On macOS and Linux the command is `python3`. Any static file server works. (Opening index.html straight from disk will not work: the page uses ES modules, which browsers only load over http.)

To run the model and its tests you need [uv](https://docs.astral.sh/uv/). Run these one line at a time (they work as written in PowerShell, cmd and bash):

    uv venv
    uv pip install -e ".[dev]"
    uv run pytest -n 4

## Check it

These need Node 22 or newer and no npm packages. The browser check also needs Chrome or Edge.

    node --test "tests/web/*.test.mjs"
    uv run --extra dev pytest tests/contracts
    node tests/e2e/run.mjs
    node scripts/check-site.mjs --self-test
    node scripts/check-final-data.mjs

- `node --test ...`: unit tests for the page components, including agreement between the failure map and every precomputed trace.
- `pytest tests/contracts`: data format checks.
- `tests/e2e/run.mjs`: browser checks in headless Chrome or Edge at 360/320 px and 1280 px: keyboard, contrast, reduced motion, no external requests. See `docs/qa.md`.
- `scripts/check-site.mjs`: every file, import and trace URL loads, also when the site is served from a subfolder. It fails on sample data. See `docs/hosting.md`.
- `scripts/check-final-data.mjs`: the release check. It checks the data files, runs all of the above and lists what is still to do.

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
- `web/about.html`: safety statement, limits of the model, references and AI disclosure
- `hotshower/model/NOTES.md`: methods, equations and every parameter with its source
- `docs/`: methods (`methods.md`), parameters (`parameters.csv`, `coefficients.md`), references, model results (`model-results.md`), hosting (`hosting.md`), QA checklist and log (`qa.md`), a GitHub Pages workflow template and the proposal
- `tests/web/`, `tests/e2e/`, `scripts/`: the Node checks listed above
- `tests/contracts/`: checks on the data format; `make_fixtures.py` writes the sample data

Slider positions come from `web/data/traces/index.json`, so every position has a precomputed result.
