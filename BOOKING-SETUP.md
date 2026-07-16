# Booking + Payment Setup

This adds real-time-slot booking with a Stripe deposit to the static site,
using a Cloudflare Worker + D1 as the backend. No local installs needed —
this all runs from GitHub Codespaces or the Cloudflare dashboard.

## 0. What you need

- A Cloudflare account (free tier is fine)
- A Stripe account (use **test mode** while building — Dashboard → toggle "Test mode")

## 1. Install Wrangler (Cloudflare's CLI) in a Codespace

Open a GitHub Codespace on your repo, then in the terminal:

```bash
npm install -g wrangler
wrangler login
```

This opens a browser tab to authorize — approve it.

## 2. Create the D1 database

```bash
cd cloudflare
wrangler d1 create aveline-rose-db
```

This prints a `database_id`. Copy it into `wrangler.toml`, replacing
`REPLACE_WITH_YOUR_D1_DATABASE_ID`.

## 3. Load the schema

```bash
wrangler d1 execute aveline-rose-db --remote --file=./schema.sql
```

This creates the tables and seeds your 5 services with placeholder pricing —
edit the `INSERT INTO services` block in `schema.sql` first if you want
different prices/durations before running this.

## 4. Set your secrets

```bash
wrangler secret put STRIPE_SECRET_KEY
# paste your Stripe secret key (starts with sk_test_... while testing)

wrangler secret put ADMIN_PASSWORD
# choose a password for the /admin.html page

wrangler secret put STRIPE_WEBHOOK_SECRET
# you'll get this in step 6 below — you can set it after step 6 too

wrangler secret put RESEND_API_KEY
# see step 4a below to get this
```

### 4a. Set up Resend (free email sending)

1. Sign up at [resend.com](https://resend.com) — free tier is 3,000 emails/month,
   100/day, no credit card required.
2. **Dashboard → API Keys → Create API Key** → copy it → paste it into the
   `wrangler secret put RESEND_API_KEY` prompt above.
3. In `wrangler.toml`, set `NOTIFY_EMAIL` to your real inbox — this is where
   contact-form enquiries and new-booking alerts land.
4. **About the "from" address** — two options:
   - **Fastest to set up:** leave `FROM_EMAIL` as the default
     `Aveline Rose <onboarding@resend.dev>`. This works immediately, but
     Resend's sandbox domain will only actually deliver to the email address
     you signed up to Resend with — fine for testing, not for real client
     confirmation emails.
   - **For real use (still free):** Resend Dashboard → **Domains → Add
     Domain**, enter a domain you own, add the 3 DNS records it gives you
     (at wherever you manage your domain's DNS — e.g. your registrar).
     Verification usually takes a few minutes to a few hours. Once verified,
     set `FROM_EMAIL = "Aveline Rose <hello@yourdomain.com>"` and you can
     email any client.
   - If you don't have a custom domain yet, contact-form enquiries and
     booking alerts to *your own inbox* still work fine on the sandbox
     domain — it's only client-facing confirmation emails that need the
     verified domain.

## 5. Update `wrangler.toml`

Set `SITE_ORIGIN` to your real GitHub Pages URL, e.g.:

```toml
SITE_ORIGIN = "https://melvinasc.github.io/your-repo-name"
```

## 6. Deploy the Worker

```bash
wrangler deploy
```

This prints your live Worker URL, something like:
`https://aveline-rose-booking.your-subdomain.workers.dev`

Copy that URL into **all three**:
- `booking.html` → the `API_BASE` constant near the bottom
- `admin.html` → the `API_BASE` constant near the bottom
- `script.js` → the `API_BASE` constant (used by the contact form on the main site)

## 7. Connect Stripe's webhook

1. In the Stripe Dashboard → **Developers → Webhooks → Add endpoint**
2. Endpoint URL: `https://your-worker-url.workers.dev/api/stripe-webhook`
3. Event to send: `checkout.session.completed`
4. Stripe shows you a **signing secret** (starts with `whsec_...`) — run:
   ```bash
   wrangler secret put STRIPE_WEBHOOK_SECRET
   ```
   and paste it in.

## 8. Generate bookable time slots

Open `admin.html` (after uploading it — see step 9), log in with your
`ADMIN_PASSWORD`, and click **"Generate next 60 days of slots"**. This
creates open slots for every service based on the default 9am–4pm,
Monday-off schedule in the Worker. To change working hours or days off,
edit `adminGenerateSlots` in `cloudflare/worker/index.js` and redeploy.

## 8a. Managing services (add, edit, hide) — no code required

`admin.html` has a **Services** tab where you can add new services,
edit existing ones, or hide one without deleting it (hidden services stay
in the database, keeping any past bookings intact, but disappear from the
site and booking page).

- Adding a service here makes it show up on `index.html`'s services
  section and in `booking.html`'s dropdown automatically — no HTML editing.
- After adding a new service, go back to the **Bookings** tab and click
  **"Generate next 60 days of slots"** again — it's safe to re-run, it only
  adds slots for services that don't have any yet.

**If you set up your database before this feature existed:** run the
migration once so your existing `services` table gets the new columns
without losing any data:

```bash
cd cloudflare
wrangler d1 execute aveline-rose-db --remote --file=./migration_001_service_management.sql
```

(Setting up fresh right now? Skip this — `schema.sql` already includes
everything needed.)

## 9. Upload everything to GitHub

Upload the whole project structure as-is — `docs/` (containing `index.html`,
`booking.html`, `admin.html`, etc.) and `cloudflare/` (Worker source, not
served by Pages, only used by `wrangler deploy`). See the top-level
`README.md` for the exact layout and how to point GitHub Pages at `/docs`.

GitHub Pages will then serve `booking.html` and `admin.html` as real pages.

## 10. Test end-to-end

1. Visit `yoursite.com/booking.html`
2. Pick a service, date, time, fill in details, submit
3. You'll land on Stripe's test checkout — use card `4242 4242 4242 4242`,
   any future expiry, any CVC
4. After payment, you're redirected back with a success message
5. Check `admin.html` — the booking should show as **confirmed / paid**
6. Check your inbox (`NOTIFY_EMAIL`) — you should get a "new booking" email,
   and if you tested with your own email as the client, a confirmation too
7. On the main site, fill in and submit the **Contact** form — check
   `NOTIFY_EMAIL` for the enquiry email (replying to it goes straight back
   to the person who filled the form, via the `reply_to` header)

## 11. Go live

When you're ready for real payments:
1. Stripe Dashboard → turn off test mode
2. Get your **live** secret key and run `wrangler secret put STRIPE_SECRET_KEY` again with it
3. Set up a live webhook endpoint (same steps as #7) and update `STRIPE_WEBHOOK_SECRET`
4. Double check `schema.sql` prices are your real prices before re-seeding, or update via D1 directly:
   ```bash
   wrangler d1 execute aveline-rose-db --remote --command="UPDATE services SET price_cents=30000 WHERE id=1"
   ```

## Notes on how it works

- **Held slots**: when someone starts checkout, their slot is marked `held`
  so nobody else can double-book it. If they abandon payment, a cron job
  (runs every 10 minutes) releases it back to `open` after 15 minutes.
- **Deposits only**: Stripe Checkout charges the `deposit_cents` amount per
  service. The balance is something you collect separately (cash, bank
  transfer, or a second Stripe link) — this build doesn't automate the
  final payment yet.
- **Admin page isn't linked from the public nav** on purpose — access it
  directly at `/admin.html`. It's protected by password but not by a real
  login system, so don't treat the password like a strong secret; rotate it
  if you ever suspect it leaked (`wrangler secret put ADMIN_PASSWORD`).
