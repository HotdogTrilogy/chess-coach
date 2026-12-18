# Developer tools

Not part of the app. These let changes be tested in a real browser before they go live.

- `harness.py`: serves the site locally, answers CDN requests from local copies, swaps Supabase
  for a stand-in (`supabase-stub.js`, guest mode only), and loads two sample games as a guest.
- `test_*.py`: one script per feature. Run `python3 dev/test_playon.py 393` (phone width) or `1280` (desktop).
  Screenshots land in `dev/out/` (not committed).
- `deploy.sh "message"`: pulls the latest (other chats may push too), stamps a fresh version on file links, commits and pushes. GitHub Pages publishes it.
- Opening the site with `?dev` exposes the puzzle state as `window.__cc` for the tests. Nothing changes otherwise.

Setup: `cd dev && npm install` (the harness does this itself the first time). Needs Python Playwright and Chrome.
