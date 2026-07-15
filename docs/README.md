# Aveline Rose — Bridal & Editorial Makeup Artist

A single-file, static HTML/CSS/JS site: no build step, no dependencies to install.

## Deploy to GitHub Pages

1. Create a new **public** repo on GitHub.
2. Upload this whole `docs` folder to the repo (keep the folder name `docs`).
3. Go to **Settings → Pages** → Source: **Deploy from a branch** → Branch: `main`, folder: **`/docs`** → Save.
4. Your site goes live at `https://<your-username>.github.io/<repo-name>/` within a minute or two.

See the top-level `README.md` (one folder up) for the full repo layout.

## Notes

- All images currently point to Unsplash placeholders. Each `<img>` has a built-in
  fallback (`onerror`) to a placeholder service, so nothing will ever show as a broken
  image icon even if a specific Unsplash photo ever goes down.
- To use your own photos: either replace the `src="https://images.unsplash.com/..."` URLs
  with links to images hosted in an `/images` folder in this repo (e.g. `images/hero-1.jpg`),
  or keep using external URLs.
- The first hero image is set to `loading="eager"` / `fetchpriority="high"` since it's the
  largest visible element on load (LCP); every other image is `loading="lazy"` so the page
  stays fast.
- Animations respect `prefers-reduced-motion` for accessibility.
