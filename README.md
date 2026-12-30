# The Hot Shower Problem

How one degree of warmth can silence a nerve damaged by multiple sclerosis. An interactive, precomputed simulation for NeuroQuest 2026.

This is an educational model of one simplified nerve fiber. It cannot predict anyone's safe temperature or response to treatment.

## Run it

The site is plain static files and needs no install. From this folder:

    python -m http.server 8000 --directory web

Then open http://localhost:8000. On macOS and Linux the command is `python3`. Any static file server works.

To run the model and its tests you need [uv](https://docs.astral.sh/uv/). Run these one line at a time (they work as written in PowerShell, cmd and bash):

    uv venv
    uv pip install -e ".[dev]"
    uv run pytest -n 4

## Check it

These need Node 22 or newer and no npm packages. The browser check also needs Chrome or Edge.

    node --test "tests/web/*.test.mjs"
    node tests/e2e/run.mjs
    node scripts/check-site.mjs --self-test
    node scripts/check-final-data.mjs

- `node --test ...`: unit tests for the page components, including agreement between the failure map and every precomputed trace.
- `tests/e2e/run.mjs`: opens the home page and `about.html` in headless Chrome or Edge at 360 px and 1280 px. See `docs/qa.md`.
- `scripts/check-site.mjs`: every file the page needs loads, also when the site is served from a subfolder. It fails on sample data. See `docs/hosting.md`.
- `scripts/check-final-data.mjs`: the release check. It checks the data files, runs all of the above and lists what is still to do.

While a component is not written yet, add `--allow-missing` to the second and third commands.

## Layout

- `hotshower/`: the model, checks, sensitivity runs and data export
- `web/`: the static site. Components are `web/js/<name>.js`, each exporting `mount(element, store)`
- `web/data/`: JSON written by the model. Files with `meta.fixture: true` are made-up sample data
- `web/about.html`: safety statement, limits of the model, references and AI disclosure
- `hotshower/model/NOTES.md`: methods, equations and every parameter with its source
- `docs/`: hosting (`hosting.md`), QA checklist and log (`qa.md`), a GitHub Pages workflow template and the proposal
- `tests/web/`, `tests/e2e/`, `scripts/`: the Node checks listed above
- `tests/contracts/`: checks on the data format; `make_fixtures.py` writes the sample data

Slider positions come from `web/data/traces/index.json`, so every position has a precomputed result.
