# Hosting

The site is plain static files in `web/`: HTML, CSS, JavaScript modules and JSON. There is no build step and no server code, so any static host works. This page covers GitHub Pages, which is free for public repositories.

**Nothing here is switched on.** Raj decides when the site goes public. Until then, no Pages setting is enabled and no workflow runs.

## Before publishing

All commands need Node 22 or newer; the browser check also needs Chrome or Edge. `node scripts/check-final-data.mjs` runs items 1 to 4 in one go and lists what is still to do.

1. Final data is in `web/data/` (no file has `meta.fixture: true`), and the sample-data banner no longer shows. Decide whether data still marked `meta.provisional` may go out: the page shows a "Provisional results" notice for it.
2. Tests pass: `node --test "tests/web/*.test.mjs"` and `uv run --extra dev pytest -n 4`. (pytest is in the `dev` extra, so a plain `uv run pytest` does not find it in a fresh clone.)
3. The page passes the browser checks without `--allow-missing`: `node tests/e2e/run.mjs` (see `docs/qa.md`). This fails while any section listed in `web/index.html` has no component file.
4. The site works from a subfolder, as Pages will serve it: `node scripts/check-site.mjs --self-test`. This also fails on sample data and on a component in `COMPONENTS` (`web/js/main.js`) that has no file.
5. The safety statement, limits, references and AI disclosure are final and approved, and `web/about.html` has no placeholder left.
6. `hotshower/model/NOTES.md` is committed and pushed: the about page sends readers to it in the public repository.

## Where it will live

For this repository, GitHub Pages serves the site at:

    https://rajarshi51382.github.io/hot-shower-problem/

The site is served from the subfolder `/hot-shower-problem/`, not the root of the domain. Every path in the site must therefore be relative: `css/base.css`, `./map.js`, `new URL('../data/x.json', import.meta.url)`. A path starting with `/`, such as `/css/base.css`, points at `rajarshi51382.github.io/css/base.css` and breaks. `scripts/check-site.mjs` looks for these.

## Option A (recommended): GitHub Actions, started by hand

Pages can publish only the repository root or `docs/` from a branch, but our site is in `web/`. A workflow can upload `web/` directly:

1. Copy `docs/pages-workflow.yml` to `.github/workflows/pages.yml` and merge it. It runs only when started by hand (`workflow_dispatch`), never on push.
2. In the repository, go to **Settings → Pages → Build and deployment → Source** and choose **GitHub Actions**. Only a repository admin can do this.
3. Go to **Actions → Deploy site to GitHub Pages (manual) → Run workflow**. The workflow runs the web tests and the subfolder check, then publishes `web/`. It stops without publishing if a test fails, a component file is missing or any data file is sample data.
4. Check the live site (below).

To update the site later, run the workflow again. To take the site down, go to **Settings → Pages** and unpublish it.

## Option B: a `gh-pages` branch

Without Actions, publish the contents of `web/` as the root of a branch:

    git subtree split --prefix web -b gh-pages-build
    git push origin gh-pages-build:gh-pages

Then set **Settings → Pages → Source** to "Deploy from a branch", branch `gh-pages`, folder `/ (root)`. Add an empty `web/.nojekyll` first, so that Pages serves every file as-is. Option A is simpler to repeat, because the branch must be rebuilt by hand after every change.

## Check the live site

After publishing (and again after every update):

    node scripts/check-site.mjs https://rajarshi51382.github.io/hot-shower-problem/

It checks that the page loads, and that every stylesheet, script, component, data file and precomputed trace loads. It also checks that nothing uses a root path and that no data file is sample data. It changes nothing. Pages can take a minute or two to show a new version, and its cache holds files for about 10 minutes.

Then run the real-device checks in `docs/qa.md` against the live URL.

## Other hosts

Any static host works the same way: publish the contents of `web/` as the site root (Netlify, Cloudflare Pages, or a university web space). If the host serves from a subfolder, the relative paths already handle it. The local equivalent is:

    python -m http.server 8000 --directory web

On macOS and Linux the command is `python3`.
