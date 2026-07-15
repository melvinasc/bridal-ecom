# Aveline Rose — Project Files

## Folder structure

```
aveline-rose-site/
├── docs/                   → Upload this WHOLE folder to your repo, as "docs"
│   ├── index.html
│   ├── booking.html
│   ├── admin.html
│   ├── styles.css
│   ├── script.js
│   ├── .nojekyll
│   └── README.md
│
├── cloudflare/             → Also upload as-is (not served by Pages,
│   │                          only used by Wrangler to deploy the Worker)
│   ├── wrangler.toml
│   ├── schema.sql
│   └── worker/
│       └── index.js
│
└── BOOKING-SETUP.md        → Full walkthrough: D1, Stripe, Resend, deploying the Worker
```

## Uploading to GitHub

Unlike before, you can now upload the **whole `aveline-rose-site` folder
structure exactly as-is** — no flattening needed. Your repo should end up
looking like:

```
your-repo/
├── BOOKING-SETUP.md
├── README.md
├── docs/
│   ├── index.html
│   ├── booking.html
│   ├── admin.html
│   ├── styles.css
│   ├── script.js
│   └── .nojekyll
└── cloudflare/
    ├── wrangler.toml
    ├── schema.sql
    └── worker/
        └── index.js
```

**To upload:** GitHub repo → "Add file → Upload files" → drag in the
`docs` folder, the `cloudflare` folder, `BOOKING-SETUP.md`, and this
`README.md` together. GitHub preserves folder structure when you drag
whole folders in (just not when you drag files that were *inside* a
folder without the folder itself).

## Turning on GitHub Pages (the key change)

GitHub Pages only lets you pick **two** source options: the repo root, or
a folder literally named **`docs`**. That's why the site files live in a
folder called `docs` here instead of `site`.

1. **Settings → Pages**
2. Source: **Deploy from a branch**
3. Branch: `main`, folder: **`/docs`** ← select this, not "/ (root)"
4. Save

Your site will be live at `https://<username>.github.io/<repo-name>/`
within a minute or two — GitHub serves everything inside `docs/` as if it
were the root, so all the relative links (`styles.css`, `booking.html`,
etc.) work exactly as before.

## Where to start

1. Read `BOOKING-SETUP.md` for the full Cloudflare + Stripe + Resend setup
2. Read `docs/README.md` for a few extra notes on the static site itself
