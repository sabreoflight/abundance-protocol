# The Abundance Protocol — Course Microsite

A complete, self-contained course site for **Mission Abundance**:

- **Sales page** with both trailers, the eight steps, pricing, guarantee and FAQ
- **Stripe Checkout:** $19 first payment (the lessons for life + the first year of the Daily Mission), then $9/year for the Daily Mission. CAD for visitors in Canada, USD for everyone else. Promotion codes enabled.
- **Stripe Customer Portal** ("Manage billing" on /account): members update their card, cancel or see receipts
- **Instant access:** buyers choose their password right after paying, with no email required
- **Student accounts:** sign in, sign out, password reset, account page
- **Protected lesson player:** 8 lessons streamed only to paying students (no public video URLs)
- **Progress tracking**, downloads (worksheets, 30-day tracker, optional audio), and "next lesson" flow
- **Stripe webhooks:** grant access on payment, extend the Daily Mission on renewal, and handle cancellations and refunds (idempotent; ignores other apps on the same Stripe account)
- **Onboarding emails** (day 1, 3, 7, 14, 30) when SMTP is configured
- **Admin tools:** list students, grant gift access, revoke, generate reset links
- **Voice-over pipeline:** one command mixes your recordings into the videos and exports MP3s
- No database server and no native modules. It uses Node's built-in SQLite.

Everything is in this folder: code, the eight lesson videos, worksheets, trailers, posters, the course copy and the voice-over scripts.

---

## 1. Run it locally (5 minutes)

Requires **Node.js 22.13 or newer**.

```bash
npm install
npm run dev
```

Open http://localhost:3000. In dev mode, purchases are simulated (`DEV_FAKE_CHECKOUT=1`), so you can click **Begin the Protocol**, "buy", set a password and walk through every lesson without Stripe.

Run the automated end-to-end test (both pricing modes, including signed Stripe webhooks and refunds):

```bash
npm run smoke
```

Once Stripe test mode is set up (section 2), run the full member-lifetime test against real Stripe: checkout pages in CAD and USD, the $19 first payment, morning email and renewal reminder, cancel and un-cancel, a renewal one year later (Stripe test clock), refunds and the lapsed state. It uses a throwaway database, sends no email, refuses a live key, and deletes its test customers afterwards (about two minutes):

```bash
npm run e2e
```

## 2. Set up Stripe

Test mode first. Put a test secret key (`sk_test_…`, the standard key, not a restricted `rk_` key) in `.env`, then:

```bash
npm run stripe-setup
```

It creates (or finds, if they already exist) the two prices and the Customer Portal settings, and prints the three ids for `.env`:
`STRIPE_PRICE_PROTOCOL_ONCE` ($10 one-time), `STRIPE_PRICE_DAILY_YEARLY` ($9/year) and `STRIPE_PORTAL_CONFIG`.
Checkout shows them as one charge: $19 today, then $9 per year. Each price is USD with a CAD option at the same numbers;
the app picks CAD for visitors Cloudflare places in Canada (`CF-IPCountry`). Run it again with the live key for live mode.

The webhook endpoint needs these nine events (the setup script creates it with exactly these, see Live mode below):
`checkout.session.completed`, `checkout.session.async_payment_succeeded`, `invoice.paid`, `customer.subscription.updated`,
`customer.subscription.deleted`, `charge.refunded`, `charge.dispute.created`, `charge.dispute.closed`, `radar.early_fraud_warning.created`.

**Live mode.** Put the live key in a file `.env.live` (git-ignored; one line, `STRIPE_SECRET_KEY=sk_live_…`), then:

```bash
node tools/stripe_setup.js --env .env.live --account acct_YOUR_LIVE_ACCOUNT --look      # report only, change nothing
node tools/stripe_setup.js --env .env.live --account acct_YOUR_LIVE_ACCOUNT --webhook https://YOUR-SITE/stripe/webhook
```

It refuses a key from any other account, adopts prices copied from a sandbox (adding the lookup key and CA$ option)
instead of duplicating them, creates the billing page and webhook endpoint, and writes the ids and the webhook signing
secret into `.env.live` without printing the secret. Those values go on the host. For the host, use a **restricted** key;
`npm run check-key -- --env .env.live` confirms a key has every permission the site needs (and nothing is charged).

To test webhooks locally:

```bash
stripe listen --forward-to localhost:3000/stripe/webhook
```

`stripe listen --print-secret` gives the local signing secret for `STRIPE_WEBHOOK_SECRET`. To preview the other currency locally, add `?cur=cad` or `?cur=usd` to any URL (ignored in production).

## 3. Configure

```bash
cp .env.example .env
```

Fill in `SITE_URL`, `SESSION_SECRET` (`openssl rand -hex 32`), the Stripe values and `SUPPORT_EMAIL`. In production the app refuses to start if any of these are missing.

**Email is optional.** Without `SMTP_URL`, buyers still set their password on the page right after checkout, and emails are printed to the server log. With it, buyers also get the access email, password resets and the onboarding sequence. Any SMTP provider works, for example `smtp://USER:PASS@smtp.resend.com:587`.

## 4. Deploy

The site is one Node process plus one folder that must persist (`DATA_DIR`, the SQLite database). Videos ship inside the app (about 270 MB).

**Option A: Docker on any server**

```bash
docker compose up -d --build
```

Put HTTPS in front. With Caddy, a two-line `Caddyfile` does it:

```
missionabundance.ca {
  reverse_proxy localhost:3000
}
```

**Option B: a platform that runs Dockerfiles** (Fly.io, Render, Railway, DigitalOcean App Platform). Deploy this folder, set the environment variables from `.env.example`, attach a persistent volume at `/data`, and point your domain at it. The health check is at `/healthz`.

**Option C: plain Node** on a VPS: `npm ci --omit=dev && NODE_ENV=production npm start` behind a reverse proxy, with `DATA_DIR` on persistent disk. Use a process manager such as systemd or pm2.

**Back up `DATA_DIR`.** It holds every student account and purchase. A daily copy of `app.db` is enough.

## 5. Go-live checklist

- [ ] Test-mode purchase: checkout, set password, dashboard, a lesson plays
- [ ] Test refund in the Stripe Dashboard: access is revoked
- [ ] `/terms`, `/refund`, `/disclaimer` reviewed for your country (they are plain-language templates)
- [ ] Switch to live keys, create the live product, price and webhook, and update `.env`
- [ ] One real $19 purchase by you, then refund it
- [ ] Optional: add your Terms URL in Stripe Dashboard → Settings → Public details, then set `STRIPE_REQUIRE_TOS=1`

## 6. Operate

```bash
npm run admin -- list                      # students, access, progress
npm run admin -- stats                     # totals
npm run admin -- grant friend@example.com "Their Name"   # gift access (e.g. creator review copies)
npm run admin -- revoke someone@example.com
npm run admin -- reset-link someone@example.com          # when email isn't configured
```

In Docker: `docker compose exec site node --no-warnings tools/admin.js list`

Promotion codes: create coupons in Stripe (for example 100% off for creators). Checkout already shows the "Add promotion code" field.

## 7. Add your voice-over

1. Record each script block from `docs/voiceover-scripts/`.
2. Name each file by the block's timecode, for example `voice/the-foundation/0-14.wav` for the block at 0:14. Alternatively, record one continuous file per lesson: `voice/the-foundation.wav`.
3. Run:

```bash
tools/mix_voiceover.sh            # every lesson with recordings
tools/mix_voiceover.sh unhurried  # just one
```

The script keeps the music-only originals in `content/media-original/`, ducks the music under your voice, writes the new videos into `content/media/`, and exports `content/audio/<lesson>.mp3`. The site shows the audio download automatically once the file exists. It needs `ffmpeg`.

Lesson slugs: `the-foundation`, `choosing-abundance`, `the-clear-vision`, `release-the-contest`, `the-daily-work`, `give-first`, `unhurried`, `the-morning-practice`.

## 8. Edit the copy

All words come from `docs/course_copy.md`. Lesson text is generated into `content/course.json`:

```bash
python3 tools/build_content.py
```

Sales page, legal pages and emails live in `lib/views.js` and `lib/mail.js`, using the same copy.

---

## Project map

```
server.js            routes: sales, checkout, welcome, auth, course, media, webhooks
lib/                 config, database, auth, fulfillment, email, security, views
public/              styles, posters, public trailers, favicon
content/media/       lesson videos (served only to students)
content/downloads/   worksheets and tracker (students only)
content/audio/       audio versions (created by the voice-over pipeline)
content/course.json  lesson data (generated from docs/course_copy.md)
docs/                course copy, Stripe setup, voice-over scripts
tools/               admin, smoke test, voice-over mixer, content builder
data/                SQLite database (keep on a persistent volume, back it up)
```

## Security notes

- Passwords are hashed with bcrypt. Session and one-time tokens are stored only as SHA-256 hashes.
- Cookies are HttpOnly and SameSite=Lax, and Secure when `SITE_URL` is https. Cross-site form posts are rejected.
- A strict Content-Security-Policy is applied. Sign-in and reset are rate limited.
- Media and downloads are served only to signed-in students with access, and only for files listed in `course.json`.
- Webhooks are verified with Stripe's signature. Fulfillment is idempotent.
- Video "protection" is deterrence. Anyone who can watch a stream can record it. At this price, that is an accepted trade-off.

---

## Also in this repository

- `production/`: sources for every video, worksheet and the project hub (see `production/README.md`)
- `marketing/`: sample vertical social clips and the Abundance Protocol draft
- `docs/voiceover-scripts/`: the eight narration scripts, timed to each lesson
