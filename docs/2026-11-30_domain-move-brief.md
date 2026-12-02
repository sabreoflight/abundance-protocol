# Mission Abundance: move to missionabundance.ca (technical brief, 2026-11-30)

Context for a Claude chat session. This records what changed on 2026-11-30, the current production setup, and what is still open. No secrets are included; keys and signing secrets live in Render and Stripe only.

## 1. Summary

The Abundance Protocol course ($9, Stripe Checkout) moved from `https://humanplanetmedia.com/abundance/` to its own domain, **`https://missionabundance.ca`**. The app and its data did not move. DNS now points the new domain at the existing Render service, and the old path permanently redirects (301) to the new domain. The customer-facing support address changed from a personal Gmail to `info@missionabundance.ca`.

All items below were verified against the live site on 2026-11-30.

## 2. Architecture (current)

| Piece | Where | Notes |
|---|---|---|
| Domain | `missionabundance.ca`, registered at GoDaddy | DNS managed in **Cloudflare** (nameservers moved 2026-11-30) |
| App | Node.js (22.13+) on **Render**, service `abundance-protocol` (`abundance-protocol.onrender.com`) | Single process; Node's built-in SQLite in `DATA_DIR`; ~270 MB of lesson video ships inside the app |
| Source | Local: `com_humanplanetmedia/abundance/`; GitHub: `sabreoflight/abundance` (private) | Render deploys from `main` |
| Payments | Stripe Checkout, one-time $9 | Webhook grants access on payment and revokes it on refund |
| Old path | Cloudflare Worker `abundance-proxy` on the `humanplanetmedia.com` zone | Now a 301 redirect only (see §3.3) |
| Mailbox | `info@missionabundance.ca`, GoDaddy cPanel | Read and sent from Thunderbird |

There is **no files-on-GoDaddy hosting and no cron job** for this site. The onboarding email drip (day 1/3/7/14/30) and session cleanup run on an hourly `setInterval` in `server.js`.

## 3. Changes made

### 3.1 DNS (Cloudflare, `missionabundance.ca` zone)
- `@` and `www` are CNAMEs to `abundance-protocol.onrender.com`. Cloudflare flattens the CNAME at the root (apex).
- Custom domains `missionabundance.ca` and `www.missionabundance.ca` were added in Render, and Render issued the certificate.
- `www` returns a 301 to the root (apex) domain.
- MX and mail records were left pointing at GoDaddy, so the info@ mailbox keeps working. Mail records must stay **DNS only (grey cloud)**.

### 3.2 Render environment (service `abundance-protocol`)
| Variable | Old | New |
|---|---|---|
| `SITE_URL` | `https://humanplanetmedia.com/abundance` | `https://missionabundance.ca` |
| `SUPPORT_EMAIL` | personal Gmail | `info@missionabundance.ca` |
| `MAIL_FROM` | `Mission Abundance <hello@missionabundance.com>` (wrong TLD, mailbox doesn't exist) | `Mission Abundance <info@missionabundance.ca>` |

- `SITE_URL` controls the `og:url`/`og:image` tags and Stripe's `success_url` (`/welcome?session_id=…`).
- `SUPPORT_EMAIL` appears in the footer of every page and on the refund, terms and disclaimer pages, plus the payment-pending, password-reset and no-access messages.
- Cloudflare's email obfuscation is on, so the address appears in raw HTML as `data-cfemail`. Visitors see it normally.
- `MAIL_FROM` has no effect until `SMTP_URL` is set (see §5).

### 3.3 Cloudflare Worker `abundance-proxy` (old URL)
- **Before:** reverse proxy. It stripped `/abundance`, forwarded the request to Render, and rewrote `href`/`src`/`action` and `Location` headers in the HTML.
- **After:** `humanplanetmedia.com/abundance` and `/abundance/*` return a **301** to the same path on `https://missionabundance.ca`, keeping the query string. Example: `/abundance/login?x=1` → `https://missionabundance.ca/login?x=1`.
- Code: `abundance/worker/src/worker.js`. Committed as `697540f`, **not pushed to GitHub**. The old proxy code is in commit `f500983`.
- Deployed with `npx wrangler deploy` from `abundance/worker/`, version `9adc4d7d-deb8-4a7c-b8bd-f90502a3bd0d`. Wrangler's login token expires; renewing it needs `npx wrangler login` in an interactive terminal.
- The rest of `humanplanetmedia.com` is unaffected.

### 3.4 Stripe
- Webhook destination `we_1UYHS2Cnbn09BAYM9WGIa6nZ` points to `https://missionabundance.ca/stripe/webhook`. API version `2026-01-28.clover`.
- It listens for 3 events: `checkout.session.completed`, `checkout.session.async_payment_succeeded`, `charge.refunded`.
- The signing secret did not change.
- An unsigned test POST to the endpoint returns 400. That is correct: the app is reachable and rejects unsigned requests. No real deliveries have happened since the move, because there have been no purchases yet.

## 4. Verification results (2026-11-30)
- `https://missionabundance.ca/` returns 200, served by Render through Cloudflare. `/healthz` returns 200.
- `og:url` and `og:image` both use `https://missionabundance.ca/`.
- Old URLs: `/abundance`, `/abundance/`, `/abundance/login` and `/abundance/og.jpg?x=1&y=2` all 301 to the matching new URL. Following `/abundance/login` through the redirect ends at 200.
- The footer, `/refund`, `/terms` and `/disclaimer` show `info@missionabundance.ca`. The personal Gmail address no longer appears in the app's output.

## 5. Email deliverability (decided, not yet done)

**Constraints:**
- GoDaddy shared hosting blocks all outbound SMTP from the hosting server.
- cPanel's Email Deliverability feature isn't available on this plan, so GoDaddy's mail server can't DKIM-sign mail for this domain.
- Mail sent from Thunderbird through GoDaddy can still pass DMARC through SPF alignment alone, but it has no DKIM signature. That makes it fragile when a recipient forwards it.

**Decision:** route outgoing mail for **all** of Kennon's GoDaddy-domain Thunderbird accounts through his existing **SMTP2GO** account, as one sender domain per domain. Incoming mail stays on GoDaddy IMAP.

SMTP2GO free plan limits: 5 verified senders in total (domains plus single addresses), and 1,000 emails a month / 200 a day shared across the account. Paid plans have no domain limit.

**Steps still to do for missionabundance.ca:**
1. In SMTP2GO, go to Sending → Verified Senders → Add Sender Domain and add `missionabundance.ca`.
2. Add the CNAMEs SMTP2GO lists in Cloudflare, set to **DNS only**, then click Verify.
3. In SMTP2GO, create an SMTP user for info@.
4. In Thunderbird, set info@'s outgoing server to `mail.smtp2go.com`, port 587, STARTTLS.
5. Add a DMARC record in Cloudflare: `_dmarc` TXT `v=DMARC1; p=none; rua=mailto:<an address that is read>`. Raise it to `p=quarantine` once the reports come back clean.
6. Test with mail-tester.com (score and SPF/DKIM/DMARC pass), then with a Gmail address that has never received mail from Kennon's domains (inbox placement). Don't judge placement from Kennon's own inbox.
7. Optional: set `SMTP_URL` in Render to SMTP2GO credentials, so access emails, password resets and the drip sequence actually send. Without it they only go to the server log; buyers still set their password on the page right after checkout. SMTP2GO signs this mail, so the app's own `DKIM_*` variables can stay empty.

## 6. Open items
- [ ] SMTP2GO sender domain, Thunderbird outgoing server, and DMARC (§5).
- [ ] Decide whether to set `SMTP_URL` on Render (§5, step 7).
- [ ] Check the Render plan. A free instance sleeps when idle, and the hourly drip timer doesn't run while it's asleep.
- [ ] Push commit `697540f` (Worker redirect) to `sabreoflight/abundance`.
- [ ] Update the Instagram bio (`@abund4nc3`) and any other links to `missionabundance.ca`. Old links still work through the 301.
- [ ] The README and `.env.example` still use `missionabundance.com` (wrong TLD) in their examples. This is cosmetic.
- [ ] Optional: add the new domain to Google Search Console. The 301s carry the old path's search rankings over.
