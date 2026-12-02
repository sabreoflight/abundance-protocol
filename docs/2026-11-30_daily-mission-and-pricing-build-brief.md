# Mission Abundance: Daily Mission + new pricing (build brief, 2026-11-30)

For Claude Code, working in this repo (`com_humanplanetmedia/abundance/`). Written from a planning session with Kennon on 2026-11-30.
Read this whole file before writing any code. The hosting/domain context is in `docs/2026-11-30_domain-move-brief.md`.

**Visual reference:** `docs/mockups/daily-mission-mockup.html` (open it in a browser). It is the approved playbox for how the member area should look and behave. The live copy is at https://claude.ai/artifact/C1d5YWp6krLDh5nFTK5ZDJ. Match its behaviour; restyle it into the app's existing night-sky look (`public/site.css`).

---

## 0. Working rules (Kennon's preferences)

- **`main` is live.** Render auto-deploys `main` to https://missionabundance.ca. Work on a branch (`daily-mission`). Never push to `main` or merge without Kennon's explicit OK.
- **Stripe test mode only** until Kennon says go. Use `DEV_FAKE_CHECKOUT=1` locally where possible.
- Build in the phases below and **stop at each checkpoint** to show Kennon what changed (screens, not just code) and get a yes before continuing.
- Plain language when explaining. Explain non-obvious choices briefly.
- Keep the existing stack: Node 22 + Express, built-in `node:sqlite`, server-rendered views in `lib/views.js`, no front-end framework, no new database server.
- Run `npm run smoke` after every phase and extend it for new features.

---

## 1. The product in one line

**A course you finish. A practice you keep.**

| Layer | What it is | Access |
|---|---|---|
| **The Protocol** (existing) | 8 short animated lessons + worksheets. Finite, self-paced, can be binged in one night. | For life, once paid |
| **The Daily Mission** (new) | A fresh page every morning: quote, short reflection, one small mission, private journal prompt. Perpetual, no end date. A morning email invites the member in. | Included for the first year, then renewed yearly |

Naming rule: **"lessons"** belong to the Protocol; **"mission"** means only the daily item ("Today's mission").

---

## 2. Pricing change (decided: Option B)

Nothing has been published or sold at $9 yet, so there is no one to grandfather. Confirm with `npm run admin -- stats` (expect 0 paid purchases) before changing anything.

| | Price | Gets |
|---|---|---|
| First payment | **$19** | The Protocol for life + 12 months of the Daily Mission |
| Renewal | **$9 / year** | Keeps the Daily Mission and morning emails going. Cancel anytime. |
| If they don't renew | — | Lessons, worksheets, journal and sky stay theirs. New daily pages and emails stop. Renewing resumes from where they left off. |

Positioning: $19 is the **founding price** (the sales page already says the price rises as the library grows).

### 2.1 Stripe implementation
- Checkout `mode: 'subscription'` with two line items: a **recurring yearly price of $9** and a **one-time price of $10** (one-time items in subscription mode are added to the first invoice only), so the first charge is $19 and each renewal is $9. Create both prices in test mode first and keep their ids in env vars, e.g. `STRIPE_PRICE_DAILY_YEARLY`, `STRIPE_PRICE_PROTOCOL_ONCE`. Keep `STRIPE_PRICE_ID` working until the switch is confirmed.
- Webhook (`/stripe/webhook`) additions: handle `checkout.session.completed` for `mode === 'subscription'`, plus `invoice.paid`, `customer.subscription.updated` and `customer.subscription.deleted`. Add these events to the Stripe webhook destination (Kennon does this in the dashboard; list the exact events for him).
- Access model:
  - `users.access` (existing) = Protocol access, for life. Unchanged meaning.
  - New `users.daily_until` (ms timestamp) = Daily Mission paid through. Set from the subscription's current period end on `invoice.paid`; cleared or left to expire on cancellation.
  - Store `stripe_customer_id` and `stripe_subscription_id` on the user.
- Refunds (7-day guarantee): a refunded first payment revokes both layers (existing behaviour) and cancels the subscription. A refunded renewal only ends the Daily Mission.
- **Stripe Customer Portal** link on `/account` so members can update their card or cancel without emailing anyone.
- **Renewal reminder email** about 7 days before each yearly charge (good practice, avoids surprise charges and disputes).
- Update all copy that says $9 / one-time: sales page (hero, pricing card, sticky bar, FAQ), `custom_text` on Checkout, `/terms`, `/refund`, email C1, `PRICE_LABEL`. Source copy lives in `docs/course_copy.md`; keep it the single source of truth.

**Checkpoint 1:** show the new sales-page pricing block and a full test-mode purchase (first charge $19, subscription created, `daily_until` set), plus a test refund.

---

## 3. The Daily Mission

### 3.1 Rules (all decided)
1. **Day 1 = the member's own start date** (purchase date), counted in the member's own time zone. A new day opens at local midnight.
2. **Locked sequentially: look back, never ahead.** The server must enforce this. Requests for a day after today return the "not yet" page, never the content. Past and missed days are always readable.
3. **Tomorrow shows only its theme** and a one-line teaser (e.g. "Tuesday: Gratitude. A gratitude practice is waiting for you."). Never the quote, reflection or mission.
4. **Perpetual.** Day numbers keep counting forever. Content never repeats for a member.
5. **The morning email is an invitation, not the content.** It names the day's theme, gives a one-line teaser and a button: "Open today's mission". The quote and mission are only visible after signing in.
6. **No streaks.** Missed days are shown gently, never as failure. A "Begin again" option restarts the sky at Day 1 (journal kept).
7. Quotes come only from **public-domain** writers (Wattles 1910 first; also e.g. James Allen 1903, Emerson, Marcus Aurelius in a public-domain translation, Thoreau). Every quote is checked word for word against the original text before it's used.

### 3.2 The weekly rhythm (by the member's real weekday)
| Day | Theme | From the Protocol |
|---|---|---|
| Mon | Vision | Step 3 · The Clear Vision (Lesson 3) |
| Tue | Gratitude | Step 2 · Choosing Abundance (Lesson 2) |
| Wed | Release the contest | Steps 1 + 4 · The Foundation, Release the Contest (Lessons 1, 4) |
| Thu | The daily work | Step 5 · The Daily Work (Lesson 5) |
| Fri | Give first | Step 6 · Give First (Lesson 6) |
| Sat | Unhurried | Step 7 · Unhurried (Lesson 7) |
| Sun | Look back | Step 8 · The Morning Practice (Lesson 8) |

Each day page ends with "Go deeper: Lesson N, <title>" linking to that lesson, and a link to Lesson 8, The Morning Practice.

### 3.3 One day's content
Rich days: **quote** (+ author, work, year), **reflection** (2–3 sentences), **Today's mission** (one small real-world action), **journal prompt**. Light days are allowed: just a quote and a one-line mission.
The theme comes from the member's **real weekday**, while day numbers come from their own start date. So content is stored as a pool **per theme**, in plain files Kennon can edit (`content/daily/vision.md`, `gratitude.md`, `release.md`, `work.md`, `give.md`, `unhurried.md`, `lookback.md`), one block per entry:

```
## vision-001
quote: You must form a clear and definite mental picture of what you want.
by: Wallace D. Wattles, The Science of Getting Rich (1910)
reflection: A wish is vague. A picture is specific. ...
mission: Write one sentence about a single thing you want, in the present tense. Read it once at lunch.
prompt: What did you picture, and what surprised you about it?
```

Each morning a member gets the next entry from today's theme pool that they haven't had before (tracked in `daily_served`). That keeps "Friday is giving day" true for everyone while never repeating for any one member.

**Content runway rule:** every theme pool must always hold more entries than the longest-standing member will need in the next 30 days. Add `npm run admin -- daily-runway` to show entries left per theme and the date the first pool runs dry. If a pool would run dry, serve a quote-only light day from a reserve list and log a warning (never repeat, never error).

Already-verified Wattles quotes (Project Gutenberg #59844), one per theme to seed the pools:
- Vision: "You must form a clear and definite mental picture of what you want."
- Gratitude: "The grateful mind continually expects good things, and expectation becomes faith."
- Release: "You are to become a creator, not a competitor."
- Daily work: "Do, every day, ALL that can be done that day."
- Give first: "Give every man more in use value than you take from him in cash value."
- Unhurried: "Go as fast as you can, but never hurry."
- Look back: "The grateful mind is constantly fixed upon the best; therefore it tends to become the best."

### 3.4 Screens (see the mockup)
- **Today** (`/app/today`, becomes the first thing a member sees on sign-in): weekday rhythm strip (future days marked "soon"), the day page, journal box, **"Light today's star"** button, this week's mini constellation, and a Tomorrow card (theme + teaser only). Back arrows to earlier days; forward stops at today ("Day 13 opens tomorrow at 7:00 am").
- **Early members:** until all 8 lessons are complete, show a "Continue Lesson N" card next to today's mission. It disappears once the lessons are done.
- **Day N** (`/app/day/:n`): any past or missed day, readable, journal editable. A banner explains they're looking back.
- **My sky** (`/app/sky`): each morning shown up lights a star; each week of their practice is a constellation; missed days are faint rings; future stars are dim dots that only say "opens <date>". Show the most recent 8 weeks plus totals.
- **Journal** (`/app/journal`): all entries newest first, search, filter by theme, and "A note from your first morning" at the top.
- **Reminders** (`/app/reminders`): morning email on/off, send time, time zone, and "Begin again".
- **Lapsed members** (past `daily_until`): Today shows a calm renewal card ($9/year) instead of new pages; past pages, sky and journal stay open.

Open decision (ask Kennon at Checkpoint 2): when a member reads a **missed** day later, does its star stay dim (current mockup), light in a softer colour, or light fully?

### 3.5 Data (new tables, `node:sqlite`, created in `lib/db.js` with `CREATE TABLE IF NOT EXISTS`)
- `daily_prefs` (user_id, email_on, send_hour, send_minute, tz, start_date, stop_token)
- `daily_served` (user_id, day_n, theme, entry_id, served_at): which content each member got on which day, so nothing repeats
- `daily_checkins` (user_id, day_n, lit_at)
- `journal` (user_id, day_n, body, updated_at)
- `daily_email_log` (user_id, local_date, sent_at): one email per member per local day

Journal entries are private. Never put them in emails, logs or analytics.

### 3.6 Morning email
- A job checks every 10 minutes (the existing hourly `setInterval` is too coarse) and sends to members whose local time has passed their send time, who haven't been emailed for that local date, who have `email_on`, and whose `daily_until` hasn't passed.
- Subject: `Your <Weekday> mission is ready`. Body: greeting, one line for the theme ("Today is a giving day."), the teaser, the button, their star count. Plain and short. Never the quote or mission itself.
- Every email has a one-click stop link (`/daily/stop?token=...`, no sign-in needed) and a `List-Unsubscribe` header. Required for CASL; also good for deliverability.
- Uses `SMTP_URL` (SMTP2GO). **Volume warning:** SMTP2GO's free plan is 1,000 emails a month / 200 a day shared across all of Kennon's domains, which is about 30 daily members. Flag this before launch; see §5.

**Checkpoint 2:** show Today, Day N (past and missed), the locked "not yet" page, My sky, Journal, Reminders and a rendered morning email, with 2 weeks of sample content loaded.

---

## 4. Build phases

1. **Prep:** branch `daily-mission`; confirm 0 paid purchases; read `server.js`, `lib/*`, `docs/course_copy.md`.
2. **Pricing + Stripe (test mode)** → Checkpoint 1.
3. **Daily data + content loader + unlock logic**, with unit-style checks in the smoke test: locked future days, look-back, time zones, per-member no-repeat.
4. **Screens:** Today, Day N, My sky, Journal, Reminders, the lapsed state, the "Continue Lesson N" card → Checkpoint 2.
5. **Morning email job + stop link + renewal reminder.**
6. **Content:** the first 30 days of real content (Kennon reviews the first week before the rest is written).
7. **Full test:** extend `npm run smoke`: test purchase, renewal (Stripe test clock), refund, lapse, emails in the log. Then Kennon decides on the merge to `main` (that is the go-live).

---

## 5. Before launch (infrastructure, from the domain brief)
- **Render: upgrade to the Starter plan (~$7/month).** Free instances sleep after 15 minutes idle (the email timer stops) and the SQLite file must sit on a persistent disk so member accounts survive restarts and deploys. Confirm `DATA_DIR` is on persistent storage.
- **Email:** finish the SMTP2GO setup in the domain brief (§5), set `SMTP_URL` on Render, and decide on a paid email tier or a separate sending service for daily mail before membership passes about 30 people.
- Push the Worker redirect commit `697540f`; fix the `.com` typos in README and `.env.example`.

## 6. Out of scope for now
- Branded member email addresses (@missionabundance.ca): parked as a possible later premium option.
- Audio meditations: written guided pauses first; audio later.
- Public YouTube/TikTok version of the stakeholder video (that lives in the Remotion project: `video/remotion/src/clients/abundance`).
