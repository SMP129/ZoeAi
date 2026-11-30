# ZoeAi

Local-first chat UI. No build step.

## Files
- `index.html` — structure
- `style.css` — all styling
- `app.js` — all logic
- `.nojekyll` — tells GitHub Pages to skip Jekyll

## Deploy
GitHub Pages, branch `main`, root folder. Live at `/ZoeAi/`.

## Cache
Every CSS or JS change: bump `?v=` in `index.html` (both the `style.css` and `app.js` links) to the next number, then commit. Pages caches hard for ~10 minutes.

## API
Settings ⚙ → paste a Gemini key → Save. Without a key the app runs on the local stub.
