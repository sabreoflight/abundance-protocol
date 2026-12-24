// The Abundance Protocol — course microsite.
// Sales page, Stripe Checkout, student accounts, protected lesson player, progress and downloads.
const express = require('express');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const config = require('./lib/config');
const db = require('./lib/db');
const auth = require('./lib/auth');
const mail = require('./lib/mail');
const views = require('./lib/views');
const { lessons, bySlug, nextLesson, allowedDownloads, allowedAudio, CONTENT_DIR } = require('./lib/content');
const { grantFromSession, purchaseBySession } = require('./lib/fulfill');
const billing = require('./lib/billing');
const pricing = require('./lib/pricing');
const daily = require('./lib/daily');
const dailyViews = require('./lib/dailyViews');
const dailyEmail = require('./lib/dailyEmail');
const traffic = require('./lib/traffic');
const adminViews = require('./lib/adminViews');
const { parseCookies, headers, sameOrigin, rateLimit } = require('./lib/security');

const stripe = require('./lib/stripe');
const app = express();
app.set('trust proxy', 1);
app.disable('x-powered-by');
app.use(headers);

// ---------- Stripe webhook (raw body; must come before the form parser) ----------
app.post('/stripe/webhook', express.raw({ type: 'application/json', limit: '1mb' }), async (req, res) => {
  if (!stripe || !config.STRIPE_WEBHOOK_SECRET) return res.status(503).send('Stripe not configured');
  let event;
  try {
    event = stripe.webhooks.constructEvent(req.body, req.headers['stripe-signature'], config.STRIPE_WEBHOOK_SECRET);
  } catch (err) {
    console.warn('[webhook] bad signature:', err.message);
    return res.status(400).send('Bad signature');
  }
  // The Stripe account is shared with Human Planet Media: every handler ignores what isn't ours.
  try {
    const obj = event.data.object;
    switch (event.type) {
      case 'checkout.session.completed':
      case 'checkout.session.async_payment_succeeded': {
        const r = await billing.applyCheckoutSession(obj);
        if (r?.created) await sendAccessEmail(r.user, r.purchase);
        break;
      }
      case 'invoice.paid': {
        // First payments and yearly renewals. Re-fetched, because the event may use an older API shape.
        if (!config.SUBSCRIPTIONS) break;
        const r = billing.applyPaidInvoice(await billing.loadInvoice(obj.id));
        if (r?.created) await sendAccessEmail(r.user, r.purchase);
        break;
      }
      case 'customer.subscription.updated':
      case 'customer.subscription.deleted':
        billing.applySubscription(obj);
        break;
      case 'charge.refunded': {
        const r = await billing.applyRefund(obj);
        if (r?.changed) {
          if (!r.user.access) auth.destroyAllSessions(r.user.id);
          const amount = pricing.formatAmount(obj.amount_refunded, obj.currency);
          await mail.sendTemplate(billing.grantsProtocol(r.purchase.kind) ? 'C7' : 'C7R', r.user, { amount });
        }
        break;
      }
      case 'charge.dispute.created': {
        const r = await billing.applyDispute(obj);
        if (r?.changed && !r.user.access) auth.destroyAllSessions(r.user.id);
        break;
      }
      case 'charge.dispute.closed':
        billing.applyDisputeClosed(obj);
        break;
      case 'radar.early_fraud_warning.created':
        await billing.applyEarlyFraudWarning(obj); // refunds; charge.refunded then closes access
        break;
      default:
    }
    res.json({ received: true });
  } catch (err) {
    console.error('[webhook] handler error:', err);
    res.status(500).send('Webhook handler error');
  }
});

app.use(express.urlencoded({ extended: false, limit: '20kb' }));
app.use(parseCookies);
app.use(sameOrigin);
app.use(auth.loadUser);
// Outside production, ?cur=cad / ?cur=usd previews the other currency (remembered for checkout).
if (!config.PROD) app.use((req, res, next) => {
  const c = String(req.query.cur || '').toLowerCase();
  if (pricing.CODES[c]) { res.cookie('ma_cur', c, { path: '/', sameSite: 'lax' }); req.cookies.ma_cur = c; }
  next();
});
app.use(express.static(path.join(__dirname, 'public'), { maxAge: '7d', index: false,
  // robots.txt changes with policy, so Cloudflare and crawlers may keep it an hour, not a week.
  setHeaders: (res, file) => { if (path.basename(file) === 'robots.txt') res.set('Cache-Control', 'public, max-age=3600'); } }));
// Visits and where they came from (public pages only; never members' pages). See lib/traffic.js.
app.use(traffic.shortLink); // missionabundance.ca/ig, /tt, /yt, /fb … → /?src=…
app.use(traffic.track);
// What people do on the homepage: video plays, how far they scroll, what they click (sent by public/app.js).
const eventLimit = rateLimit({ windowMs: 60 * 60e3, max: 200 });
app.post('/e', eventLimit, (req, res) => {
  const b = req.body || {};
  traffic.recordEvent(req, String(b.p || ''), String(b.k || ''), String(b.n || ''));
  res.status(204).end();
});
// "This browser ran the page": sent once per page by public/app.js. Visits without it are counted as robots.
const humanLimit = rateLimit({ windowMs: 60 * 60e3, max: 300 });
app.post('/hi', humanLimit, (req, res) => {
  traffic.recordHuman(req);
  res.status(204).end();
});

// The access email (C1), sent once, for purchases that open the lessons.
// "New sale" to the owner, once per buyer (it rides on the access email's once-only log), never for gifts.
async function notifySale(user, purchase) {
  if (!config.SALE_NOTIFY_TO || !purchase || !['first', 'legacy'].includes(purchase.kind)) return;
  const amt = purchase.amount != null ? `$${(purchase.amount / 100).toFixed(2)} ${(purchase.currency || '').toUpperCase()}` : 'a sale';
  // The source is kept with the Checkout Session. Stripe's invoice event can arrive before the checkout event, and
  // then the purchase has no session yet: ask Stripe for the subscription's session (its metadata carries src too).
  let sid = purchase.stripe_session_id;
  if (!sid && stripe && user.stripe_subscription_id) {
    try { sid = (await stripe.checkout.sessions.list({ subscription: user.stripe_subscription_id, limit: 1 })).data[0]?.id; } catch (e) { console.error('[sale notice] source lookup', e.message); }
  }
  const src = sid && db.prepare('SELECT source FROM checkouts WHERE session_id = ?').get(sid)?.source;
  const when = new Date(purchase.created_at || Date.now()).toLocaleString('en-CA', { timeZone: 'America/Toronto', dateStyle: 'medium', timeStyle: 'short' });
  const who = user.name ? `${user.name} <${user.email}>` : user.email;
  await mail.sendMessage({ to: config.SALE_NOTIFY_TO, subject: `New sale: ${amt} · Mission Abundance`,
    text: `Someone just began the practice.\n\nBuyer: ${who}\nPaid: ${amt}\nCame from: ${src || 'unknown'}\nWhen: ${when} (Toronto)\n\nTraffic and sales: ${config.SITE_URL}/admin/traffic?days=7` });
}
async function sendAccessEmail(user, purchase, { notify = true } = {}) {
  if (purchase && !billing.grantsProtocol(purchase.kind)) return;
  if (db.prepare("SELECT 1 FROM email_log WHERE user_id = ? AND email_id = 'C1'").get(user.id)) return;
  db.prepare('INSERT OR IGNORE INTO email_log (user_id, email_id, sent_at) VALUES (?, ?, ?)').run(user.id, 'C1', Date.now());
  if (notify) notifySale(user, purchase).catch((e) => console.error('[sale notice]', e.message));
  // If they haven't chosen a password yet, include a 7-day set-password link.
  const setPasswordUrl = user.password_hash ? null : `${config.SITE_URL}/set-password?token=${auth.issueToken(user.id, 'set', 7 * 24 * 60)}`;
  const renews = purchase?.kind === 'first' ? pricing.labels(purchase.currency || user.currency || 'usd') : null;
  return mail.sendTemplate('C1', user, { setPasswordUrl, renews, gift: purchase?.kind === 'gift' }); // true only if the mail server accepted it
}

// Members land on Today (the Daily Mission) after signing in.
const safeNext = (n) => (typeof n === 'string' && n.startsWith('/app') && !n.startsWith('//') ? n : '/app/today');
const loginLimit = rateLimit({ windowMs: 15 * 60e3, max: 10 });

// ---------- Public ----------
// Free guided meditations (lead magnet): public page, email unlock, uninterrupted editions. See lib/meditations.js.
const meditations = require('./lib/meditations');
app.use(meditations);
app.get('/', (req, res) => res.send(views.sales({ user: req.user, canceled: req.query.canceled === '1', price: pricing.labels(pricing.currencyFor(req)), medConsent: meditations.consentText() })));
app.get('/how-it-works', (req, res) => res.send(views.howItWorks({ user: req.user, price: pricing.labels(pricing.currencyFor(req)) })));
for (const key of ['terms', 'refund', 'disclaimer']) app.get(`/${key}`, (req, res) => res.send(views.legalPage(key, req.user)));
// cc and ipk say what the app sees of the visitor (country, and a short hash of the address, never the address),
// to prove a Cloudflare Worker in front still passes them through: the currency and the visit counts depend on them.
app.get('/healthz', (req, res) => res.set('Cache-Control', 'no-store').json({ ok: true, cc: String(req.headers['cf-ipcountry'] || ''),
  ipk: crypto.createHash('sha256').update(String(req.headers['cf-connecting-ip'] || '')).digest('hex').slice(0, 8) }));
// The library: free guides to the public-domain books behind the Protocol (lib/library.js).
const library = require('./lib/library');
app.get('/library', (req, res) => res.send(library.indexPage(req.user)));
app.get('/abundance-frequencies', (req, res) => res.send(library.frequenciesPage(req.user, meditations.catalog())));
app.get(`/library/${library.quotesSlug}`, (req, res) => res.send(library.quotesPage(req.user)));
app.get('/library/:slug', (req, res, next) => (library.guideSlugs().includes(req.params.slug) ? res.send(library.guidePage(req.params.slug, req.user)) : next()));
// Sitemap for search engines: the public pages only (named in public/robots.txt).
app.get('/sitemap.xml', (_req, res) => {
  let tracks = [];
  try { tracks = meditations.catalog().filter((t) => t.seo).map((t) => `/meditations/${t.slug}`); } catch { /* no catalog */ }
  const urls = ['/', '/how-it-works', '/meditations', ...tracks, ...library.pagePaths(), '/terms', '/refund', '/disclaimer'];
  res.type('application/xml').set('Cache-Control', 'public, max-age=3600').send(`<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls.map((u) => `  <url><loc>${config.SITE_URL}${u}</loc></url>`).join('\n')}
</urlset>
`);
});

// ---------- Morning email: one-click stop (no sign-in) ----------
// GET from the link in the email; POST from mail apps' own unsubscribe button (RFC 8058).
const prefsByToken = (t) => (typeof t === 'string' && t.length >= 16 ? db.prepare('SELECT * FROM daily_prefs WHERE stop_token = ?').get(t) : null);
const stopPage = (token, stopped) => views.message({ title: 'Morning emails', heading: stopped ? 'Morning emails stopped.' : 'Morning emails are back on.',
  body: stopped
    ? `<p>You won't get the morning email any more. Your daily page still opens each morning when you sign in.</p>
       <form method="post" action="/daily/resume"><input type="hidden" name="token" value="${views.esc(token)}"><button class="btn ghost" type="submit">Turn them back on</button></form>
       <p class="alt"><a href="/app/reminders">Change the time instead</a></p>`
    : `<p>Your morning email will arrive again from tomorrow.</p><p class="alt"><a href="/app/today">Open today's mission</a></p>` });
app.get('/daily/stop', (req, res) => {
  const p = prefsByToken(req.query.token);
  if (!p) return res.status(404).send(views.message({ title: 'Link not recognised', heading: "That link didn't work.", body: '<p>Sign in and turn morning emails off on the Reminders page.</p><a class="btn" href="/app/reminders">Reminders</a>' }));
  db.prepare('UPDATE daily_prefs SET email_on = 0 WHERE user_id = ?').run(p.user_id);
  res.send(stopPage(req.query.token, true));
});
app.post('/daily/stop', (req, res) => {
  const p = prefsByToken(req.query.token || req.body.token);
  if (p) db.prepare('UPDATE daily_prefs SET email_on = 0 WHERE user_id = ?').run(p.user_id);
  res.status(p ? 200 : 404).send(p ? 'Unsubscribed' : 'Not found');
});
app.post('/daily/resume', (req, res) => {
  const p = prefsByToken(req.body.token);
  if (!p) return res.redirect(303, '/app/reminders');
  db.prepare('UPDATE daily_prefs SET email_on = 1 WHERE user_id = ?').run(p.user_id);
  res.send(stopPage(req.body.token, false));
});

// ---------- Onboarding emails (C2-C6): one-click unsubscribe (no sign-in), same pattern as above ----------
const tipsPage = (token, stopped) => views.message({ title: 'Emails', heading: stopped ? "You're unsubscribed." : 'Those emails are back on.',
  body: stopped
    ? `<p>You won't get any more of the getting-started emails. Your lessons, account and receipts are unaffected.</p>
       <form method="post" action="/email/resume"><input type="hidden" name="u" value="${views.esc(token)}"><button class="btn ghost" type="submit">Turn them back on</button></form>`
    : `<p>The getting-started emails will continue.</p><p class="alt"><a href="/app">Open the lessons</a></p>` });
const tipsNotFound = () => views.message({ title: 'Link not recognised', heading: "That link didn't work.", body: `<p>Reply to any of our emails with "unsubscribe" and we'll take you off by hand.</p>` });
app.get('/email/stop', (req, res) => {
  const id = mail.tipsUser(req.query.u);
  if (!id) return res.status(404).send(tipsNotFound());
  db.prepare('UPDATE users SET tips_off = COALESCE(tips_off, ?) WHERE id = ?').run(Date.now(), id);
  res.set('Cache-Control', 'no-store').send(tipsPage(req.query.u, true));
});
app.post('/email/stop', (req, res) => {
  const id = mail.tipsUser(req.query.u || req.body.u);
  if (id) db.prepare('UPDATE users SET tips_off = COALESCE(tips_off, ?) WHERE id = ?').run(Date.now(), id);
  res.status(id ? 200 : 404).send(id ? 'Unsubscribed' : 'Not found');
});
app.post('/email/resume', (req, res) => {
  const id = mail.tipsUser(req.body.u);
  if (!id) return res.status(404).send(tipsNotFound());
  db.prepare('UPDATE users SET tips_off = NULL WHERE id = ?').run(id);
  res.send(tipsPage(req.body.u, false));
});

// ---------- Private traffic page ----------
// Browser password prompt (HTTP Basic, any username). Without ADMIN_PASSWORD set, the page doesn't exist.
const adminLimit = rateLimit({ windowMs: 15 * 60e3, max: 30 });
const sha = (s) => crypto.createHash('sha256').update(String(s)).digest();
function requireAdmin(req, res, next) {
  if (!config.ADMIN_PASSWORD) return res.status(404).send(views.notFound(req.user));
  res.set({ 'Cache-Control': 'private, no-store', 'X-Robots-Tag': 'noindex, nofollow' });
  const m = String(req.headers.authorization || '').match(/^Basic\s+(.+)$/i);
  const pass = m ? Buffer.from(m[1], 'base64').toString('utf8').replace(/^[^:]*:/, '') : '';
  if (m && crypto.timingSafeEqual(sha(pass), sha(config.ADMIN_PASSWORD))) {
    // This browser is the owner's: its visits are kept apart from the real ones (renewed each time the page is opened).
    res.cookie(traffic.OWNER_COOKIE, '1', { maxAge: 365 * 864e5, path: '/', sameSite: 'lax', httpOnly: true, secure: config.SECURE_COOKIES });
    try { traffic.markOwner(req); } catch (e) { console.error('[traffic owner]', e.message); }
    return next();
  }
  res.set('WWW-Authenticate', 'Basic realm="Mission Abundance admin", charset="UTF-8"').status(401).send('Password required.');
}
app.get('/admin/traffic', adminLimit, requireAdmin, (req, res) => {
  const days = [1, 7, 30, 90].includes(Number(req.query.days)) ? Number(req.query.days) : 7;
  const rep = traffic.report(days, { archive: req.query.archive === '1' });
  let titles = {};
  try { titles = Object.fromEntries(meditations.catalog().map((t) => [t.slug, { title: t.title, kind: t.kind }])); } catch { /* no catalog */ }
  rep.plays.titles = titles;
  res.send(adminViews.trafficPage(rep));
});

// Who has an account and what they've done with it. Journal text is never shown.
app.get('/admin/members', adminLimit, requireAdmin, (req, res) => res.send(adminViews.membersPage(require('./lib/members').list())));

// Give someone access by hand: the records and emails of a purchase, at $0 (kind 'gift', so no "New sale" notice
// and nothing in the sales numbers). "Lifetime" keeps the Daily Mission on for good, with no renewal.
const LIFETIME_MS = 100 * 365 * 864e5;
app.get('/admin/grant', adminLimit, requireAdmin, (req, res) => res.send(adminViews.grantPage({ email: req.query.email, name: req.query.name })));
app.post('/admin/grant', adminLimit, requireAdmin, async (req, res) => {
  const email = auth.normEmail(req.body.email), name = String(req.body.name || '').trim().slice(0, 80);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return res.status(400).send(adminViews.grantPage({ email, name, error: "That email address doesn't look right." }));
  const t = Date.now(), id = `cs_comp_${t.toString(36)}${crypto.randomBytes(3).toString('hex')}`, lifetime = req.body.lifetime === '1';
  // Pressing it again for someone who already has access adds no second purchase and doesn't restart their series.
  const had = auth.findUserByEmail(email);
  const prior = had && had.access ? db.prepare("SELECT * FROM purchases WHERE user_id = ? AND kind IN ('first', 'legacy', 'gift') ORDER BY created_at DESC").get(had.id) : null;
  let user = had;
  if (!prior) {
    ({ user } = grantFromSession({ id, email, name: name || null, payment_intent: null, amount_total: 0, currency: 'cad', status: 'paid', kind: 'gift', dailyYear: !lifetime }));
    // The welcome series counts from today, as if they had just paid.
    db.prepare('UPDATE users SET purchased_at = ? WHERE id = ?').run(t, user.id);
  }
  if (lifetime) db.prepare('UPDATE users SET daily_until = MAX(COALESCE(daily_until, 0), ?) WHERE id = ?').run(t + LIFETIME_MS, user.id);
  const sentBefore = Boolean(db.prepare("SELECT 1 FROM email_log WHERE user_id = ? AND email_id = 'C1'").get(user.id));
  const r = req.body.send === '1' && !sentBefore ? await grantEmail(user.id, prior || purchaseBySession(id), !prior) : { sent: false, error: '' };
  res.send(adminViews.grantPage({ done: { email, lifetime, sentBefore, already: Boolean(prior), ...r } }));
});
// The access email, sent from the grant page: says honestly whether the mail server took it, and if not,
// forgets that it was sent so the next try goes out.
async function grantEmail(userId, purchase, notify = true) {
  if (!mail.enabled()) return { sent: false, error: 'Email is not configured on this server.' };
  let ok = false;
  try { ok = await sendAccessEmail(auth.findUser(userId), purchase, { notify }); } catch (e) { console.error('[grant]', e.message); }
  if (ok === true) return { sent: true, error: '' };
  db.prepare("DELETE FROM email_log WHERE user_id = ? AND email_id = 'C1'").run(userId);
  return { sent: false, error: "The mail server didn't accept it, so nothing went out. Try the button again in a minute; if it fails again, the reason is in Render's logs (look for [mail error])." };
}
// Send the access email again (a new 7-day set-password link if they have no password yet).
app.post('/admin/grant/resend', adminLimit, requireAdmin, async (req, res) => {
  const email = auth.normEmail(req.body.email), user = auth.findUserByEmail(email);
  if (!user || !user.access) return res.status(404).send(adminViews.grantPage({ email, error: 'No account with access for that address. Give access first.' }));
  db.prepare("DELETE FROM email_log WHERE user_id = ? AND email_id = 'C1'").run(user.id);
  const purchase = db.prepare("SELECT * FROM purchases WHERE user_id = ? AND kind IN ('first', 'legacy', 'gift') ORDER BY created_at DESC").get(user.id);
  const r = await grantEmail(user.id, purchase || null, false); // a resend never repeats the "New sale" notice
  res.send(adminViews.grantPage({ done: { email, resent: true, lifetime: user.daily_until - Date.now() > 50 * 365 * 864e5, sentBefore: false, ...r } }));
});

// ---------- Checkout ----------
app.post('/checkout', async (req, res, next) => {
  try {
    if (!config.SALES_OPEN) return res.redirect(303, '/'); // not selling yet: no checkout at all
    if (config.DEV_FAKE_CHECKOUT) return res.redirect(303, '/dev/checkout');
    if (!stripe || !(config.SUBSCRIPTIONS || config.STRIPE_PRICE_ID)) return res.status(503).send(views.errorPage(req.user));
    const common = {
      success_url: `${config.SITE_URL}/welcome?session_id={CHECKOUT_SESSION_ID}`,
      cancel_url: `${config.SITE_URL}/?canceled=1`,
      allow_promotion_codes: true,
      metadata: { course_id: billing.COURSE_ID, src: traffic.sourceOf(req) },
      integration_identifier: 'mission-abundance-checkout-qmvtxkra', // groups these checkouts in Stripe's Dashboard
    };
    let params;
    if (config.SUBSCRIPTIONS) {
      // One charge of $19 shown as two lines: the Protocol ($10, once) + the Daily Mission ($9/year).
      // Stripe bills the one-time line on the first invoice only, so each renewal is $9.
      const cur = pricing.currencyFor(req);
      const p = pricing.labels(cur);
      // A member who already owns the lessons can restart just the Daily Mission.
      const dailyOnly = Boolean(req.user?.access) && req.body.plan === 'daily';
      params = {
        ...common,
        mode: 'subscription',
        currency: cur,
        line_items: [
          ...(dailyOnly ? [] : [{ price: config.STRIPE_PRICE_PROTOCOL_ONCE, quantity: 1 }]),
          { price: config.STRIPE_PRICE_DAILY_YEARLY, quantity: 1 },
        ],
        ...(dailyOnly ? { cancel_url: `${config.SITE_URL}/account` } : {}),
        subscription_data: { metadata: { course_id: billing.COURSE_ID } },
        branding_settings: { display_name: 'Mission Abundance' },
        custom_text: { submit: { message: dailyOnly
          ? `The Daily Mission renews at ${p.renew} ${p.code} a year; cancel anytime from your account. All sales are final.`
          : `The lessons are yours for life. The Daily Mission renews at ${p.renew} ${p.code} a year; cancel anytime from your account. You'll set your password right after paying. All sales are final.` } },
      };
      if (req.user?.stripe_customer_id) params.customer = req.user.stripe_customer_id;
      else if (req.user) params.customer_email = req.user.email;
    } else {
      params = {
        ...common,
        mode: 'payment',
        line_items: [{ price: config.STRIPE_PRICE_ID, quantity: 1 }],
        customer_creation: 'always',
        custom_text: { submit: { message: "Lifetime access. You'll set your password right after paying. All sales are final." } },
      };
      if (req.user) params.customer_email = req.user.email;
    }
    if (config.STRIPE_REQUIRE_TOS) params.consent_collection = { terms_of_service: 'required' };
    const cs = await stripe.checkout.sessions.create(params);
    traffic.recordCheckout(cs.id, traffic.sourceOf(req));
    res.redirect(303, cs.url);
  } catch (err) { next(err); }
});

// Development-only stand-in for Stripe Checkout (never available in production).
if (config.DEV_FAKE_CHECKOUT) {
  console.log('DEV_FAKE_CHECKOUT is on: purchases are simulated. Never enable this in production.');
  app.get('/dev/checkout', (req, res) => {
    const p = pricing.labels(pricing.currencyFor(req));
    res.send(views.message({ title: 'Test checkout', heading: 'Test checkout', user: req.user,
      body: `<p class="note">Development mode. No card is charged.</p><form method="post" action="/dev/checkout" class="stack">
      <label for="name">Name</label><input id="name" name="name" required value="Test Buyer">
      <label for="email">Email</label><input id="email" name="email" type="email" required value="buyer@example.com">
      <button class="btn" type="submit">Complete test purchase · ${views.esc(`${p.first} ${p.code}`.trim())}</button></form>` }));
  });
  app.post('/dev/checkout', async (req, res) => {
    let id, user, created, purchase;
    if (config.SUBSCRIPTIONS) {
      ({ user, created, purchase } = billing.grantDev({ email: req.body.email, name: req.body.name, currency: pricing.currencyFor(req) }));
      id = purchase.stripe_session_id;
    } else {
      id = `cs_dev_${crypto.randomBytes(12).toString('hex')}`;
      ({ user, created } = grantFromSession({ id, email: req.body.email, name: req.body.name, payment_intent: `pi_dev_${crypto.randomBytes(8).toString('hex')}`, amount_total: 900, currency: 'usd' }));
      purchase = purchaseBySession(id);
    }
    if (created) await sendAccessEmail(user, purchase);
    res.redirect(303, `/welcome?session_id=${id}`);
  });
}

// Outside production: preview the Daily Mission morning email for the signed-in member (Checkpoint 2).
if (!config.PROD) app.get('/dev/email/daily', auth.requireAccess, (req, res) => {
  res.set('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'"); // emails need inline styles; dev preview only
  const t = daily.tomorrow(req.user), s = daily.sky(req.user), p = s.prefs;
  const info = daily.THEMES[s.theme];
  const m = mail.dailyMorning(req.user, { info, stars: s.lit, todayUrl: `${config.SITE_URL}/app/today`, prefsUrl: `${config.SITE_URL}/app/reminders`,
    stopUrl: `${config.SITE_URL}/daily/stop?token=${p.stop_token}` });
  res.send(m.html.replace('<body style="', `<body data-subject="${views.esc(m.subject)}" style="`).replace('<div style="max-width:560px', `<p style="max-width:560px;margin:0 auto 12px;font:14px Helvetica,Arial,sans-serif;color:#55524b"><b>Subject:</b> ${views.esc(m.subject)} · arrives ${views.esc(dailyViews.sendTime(p))} (${views.esc(p.tz)}) · tomorrow: ${views.esc(t.info.day)}</p><div style="max-width:560px`));
});

// After payment: confirm the purchase and let the buyer set a password immediately.
app.get('/welcome', async (req, res, next) => {
  try {
    const sid = String(req.query.session_id || '');
    if (!/^cs_[A-Za-z0-9_]+$/.test(sid)) return res.redirect(303, '/');
    let purchase = purchaseBySession(sid);
    if (!purchase && stripe && !sid.startsWith('cs_dev_')) {
      const cs = await stripe.checkout.sessions.retrieve(sid);
      if (!['paid', 'no_payment_required'].includes(cs.payment_status)) {
        return res.send(views.message({ title: 'Almost there', heading: 'Almost there.', user: req.user,
          body: `<p>Your payment is still being confirmed. Refresh this page in a minute. If it doesn't update, write to <strong>${views.esc(config.SUPPORT_EMAIL)}</strong>.</p>` }));
      }
      const r = await billing.applyCheckoutSession(cs);
      if (r?.created) await sendAccessEmail(r.user, r.purchase);
      purchase = purchaseBySession(sid);
    }
    if (!purchase) return res.redirect(303, '/');
    const user = auth.findUser(purchase.user_id);
    // The session id is only a short-lived key to set a first password.
    const fresh = Date.now() - purchase.created_at < 24 * 3600e3;
    if (!user.password_hash && fresh) {
      const token = auth.issueToken(user.id, 'set', 60);
      return res.send(views.setPassword({ token, action: '/set-password', heading: "You're in.", email: user.email,
        sub: 'Choose a password to finish setting up your account. You just stepped off the race.' }));
    }
    res.send(views.welcomeDone({ user: req.user, email: user.email }));
  } catch (err) { next(err); }
});

// ---------- Passwords ----------
async function savePassword(req, res, kind) {
  const { token, password, confirm } = req.body;
  const row = auth.peekToken(String(token || ''), kind);
  const heading = kind === 'set' ? "You're in." : 'Choose a new password.';
  const action = kind === 'set' ? '/set-password' : '/reset';
  if (!row) return res.status(400).send(views.message({ title: 'Link expired', heading: 'This link has expired.', user: req.user,
    body: `<p>Request a fresh one and you'll be back in a moment.</p><a class="btn" href="/forgot">Send a new link</a>` }));
  const err = !auth.validPassword(password) ? 'Please choose a password of at least 8 characters.' : password !== confirm ? "Those passwords don't match." : null;
  if (err) return res.status(400).send(views.setPassword({ token, action, heading, error: err }));
  auth.consumeToken(token, kind);
  db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(await auth.hashPassword(password), row.user_id);
  auth.destroyAllSessions(row.user_id);
  auth.createSession(res, row.user_id);
  res.redirect(303, '/app/today');
}
app.get('/set-password', (req, res) => {
  const token = String(req.query.token || '');
  const row = auth.peekToken(token, 'set');
  if (!row) return res.redirect(303, '/forgot');
  const user = auth.findUser(row.user_id);
  if (user.password_hash) return res.redirect(303, '/login');
  res.send(views.setPassword({ token, action: '/set-password', heading: "You're in.", email: user.email, sub: 'Choose a password to finish setting up your account.' }));
});
app.post('/set-password', (req, res, next) => savePassword(req, res, 'set').catch(next));
app.get('/reset', (req, res) => {
  const token = String(req.query.token || '');
  if (!auth.peekToken(token, 'reset')) return res.redirect(303, '/forgot');
  res.send(views.setPassword({ token, action: '/reset', heading: 'Choose a new password.' }));
});
app.post('/reset', (req, res, next) => savePassword(req, res, 'reset').catch(next));

app.get('/forgot', (req, res) => res.send(views.forgot({})));
app.post('/forgot', loginLimit, async (req, res, next) => {
  try {
    const user = auth.findUserByEmail(req.body.email);
    if (user) {
      const resetUrl = `${config.SITE_URL}/reset?token=${auth.issueToken(user.id, 'reset', 60)}`;
      await mail.sendTemplate('RESET', user, { resetUrl });
    }
    res.send(views.forgot({ sent: true }));
  } catch (err) { next(err); }
});

// ---------- Sign in / out ----------
app.get('/login', (req, res) => {
  if (req.user) return res.redirect(303, safeNext(req.query.next));
  res.send(views.login({ next: req.query.next || '' }));
});
app.post('/login', loginLimit, async (req, res, next) => {
  try {
    const user = auth.findUserByEmail(req.body.email);
    if (!(await auth.checkPassword(user, req.body.password))) {
      return res.status(401).send(views.login({ error: "That email and password don't match.", next: req.body.next, email: req.body.email }));
    }
    auth.createSession(res, user.id);
    res.redirect(303, safeNext(req.body.next));
  } catch (err) { next(err); }
});
app.post('/logout', (req, res) => { auth.destroySession(req, res); res.redirect(303, '/'); });

// ---------- Course area ----------
const progressFor = (uid) => new Set(db.prepare('SELECT lesson_id FROM progress WHERE user_id = ?').all(uid).map((r) => r.lesson_id));

app.get('/account', auth.requireLogin, (req, res) => {
  const purchase = db.prepare("SELECT * FROM purchases WHERE user_id = ? AND status IN ('paid', 'gift') ORDER BY created_at LIMIT 1").get(req.user.id);
  res.send(views.account({ user: req.user, purchase, daily: billing.dailyState(req.user),
    price: pricing.labels(req.user.currency || pricing.currencyFor(req)), canManage: Boolean(stripe && req.user.stripe_customer_id) }));
});
// Stripe's Customer Portal: update the card, cancel the Daily Mission, see receipts.
app.post('/account/billing', auth.requireLogin, async (req, res, next) => {
  try {
    if (!stripe || !req.user.stripe_customer_id) return res.redirect(303, '/account');
    const ps = await stripe.billingPortal.sessions.create({
      customer: req.user.stripe_customer_id,
      return_url: `${config.SITE_URL}/account`,
      ...(config.STRIPE_PORTAL_CONFIG ? { configuration: config.STRIPE_PORTAL_CONFIG } : {}),
    });
    res.redirect(303, ps.url);
  } catch (err) { next(err); }
});
app.get('/app', auth.requireAccess, (req, res) => res.send(views.dashboard({ user: req.user, done: progressFor(req.user.id) })));
app.get('/app/lesson/:slug', auth.requireAccess, (req, res) => {
  const l = bySlug[req.params.slug];
  if (!l) return res.status(404).send(views.notFound(req.user));
  res.send(views.lesson({ user: req.user, l, isDone: progressFor(req.user.id).has(l.slug), next: nextLesson(l.slug) }));
});
app.post('/app/lesson/:slug/complete', auth.requireAccess, (req, res) => {
  const l = bySlug[req.params.slug];
  if (!l) return res.status(404).send(views.notFound(req.user));
  db.prepare('INSERT OR IGNORE INTO progress (user_id, lesson_id, completed_at) VALUES (?, ?, ?)').run(req.user.id, l.slug, Date.now());
  const n = nextLesson(l.slug);
  res.redirect(303, n ? `/app/lesson/${n.slug}` : '/app');
});

// ---------- The Daily Mission (build brief §3.4) ----------
// The server enforces "look back, never ahead": a day after today never returns its content.
const nextLessonFor = (uid) => { const done = progressFor(uid); return lessons.find((l) => !done.has(l.slug)) || null; };
const dailyCtx = (req) => {
  const sk = daily.sky(req.user);
  return { user: req.user, sk, prefs: sk.prefs, nextLesson: nextLessonFor(req.user.id), price: pricing.labels(req.user.currency || pricing.currencyFor(req)) };
};
app.get('/app/today', auth.requireAccess, (req, res) => {
  const c = dailyCtx(req);
  // Past the paid year: a calm renewal card instead of a new page (earlier pages stay readable).
  const d = c.sk.lapsed ? { status: 'lapsed', n: c.sk.n } : daily.day(req.user, c.sk.n);
  res.send(dailyViews.today({ ...c, d, tom: daily.tomorrow(req.user), saved: req.query.saved === '1' }));
});
app.get('/app/day/:n', auth.requireAccess, (req, res) => {
  const n = Number(req.params.n);
  if (!Number.isInteger(n) || n < 1) return res.status(404).send(views.notFound(req.user));
  const c = dailyCtx(req);
  if (n === c.sk.n) return res.redirect(303, `/app/today${req.query.saved === '1' ? '?saved=1' : ''}`);
  const d = daily.day(req.user, n);
  if (d.status === 'future') return res.send(dailyViews.notYet({ ...c, d }));
  if (d.status !== 'past') return res.redirect(303, '/app/today'); // lapsed: Today shows the renewal card
  daily.readLater(req.user, n); // a missed morning, read now: its star lights softly
  res.send(dailyViews.dayPage({ ...c, d, saved: req.query.saved === '1' }));
});
// Save the journal note, and (today only) light the star.
app.post('/app/day/:n', auth.requireAccess, (req, res) => {
  const n = Number(req.params.n);
  const s = daily.status(req.user);
  if (!Number.isInteger(n) || n < 1 || n > s.n) return res.redirect(303, '/app/today');
  daily.saveJournal(req.user, n, req.body.body);
  if (req.body.light === '1' && n === s.n) daily.lightToday(req.user);
  res.redirect(303, n === s.n ? '/app/today?saved=1' : `/app/day/${n}?saved=1`);
});
app.get('/app/sky', auth.requireAccess, (req, res) => res.send(dailyViews.sky({ user: req.user, sk: daily.sky(req.user) })));
app.get('/app/journal', auth.requireAccess, (req, res) => {
  const q = String(req.query.q || '').slice(0, 100);
  const theme = daily.THEMES[req.query.theme] ? String(req.query.theme) : '';
  const s = daily.status(req.user);
  res.send(dailyViews.journal({ user: req.user, entries: daily.journalEntries(req.user, { q, theme }), first: daily.firstMorning(req.user), q, theme, start: s.start }));
});
app.get('/app/reminders', auth.requireAccess, (req, res) =>
  res.send(dailyViews.reminders({ user: req.user, prefs: daily.ensurePrefs(req.user), saved: ['1', 'begin'].includes(req.query.saved) ? req.query.saved : '' })));
app.post('/app/reminders', auth.requireAccess, (req, res) => {
  const [h, m] = String(req.body.send_time || '').split(':');
  daily.setPrefs(req.user, { tz: String(req.body.tz || ''), emailOn: req.body.email_on === '1', sendHour: h, sendMinute: m });
  res.redirect(303, '/app/reminders?saved=1');
});
app.get('/app/begin-again', auth.requireAccess, (req, res) => res.send(dailyViews.beginAgain({ user: req.user, sk: daily.sky(req.user) })));
app.post('/app/begin-again', auth.requireAccess, (req, res) => { daily.beginAgain(req.user); res.redirect(303, '/app/reminders?saved=begin'); });
// The browser's own time zone, until the member picks one on Reminders.
app.post('/app/tz', auth.requireAccess, (req, res) => { daily.setPrefs(req.user, { tz: String(req.body.tz || '').slice(0, 64), auto: true }); res.status(204).end(); });

// Protected media: streamed with range support, never exposed at a public URL.
const privateFile = (res) => res.set({ 'Cache-Control': 'private, no-store', 'Content-Disposition': 'inline' });
app.get('/media/lesson/:slug', auth.requireAccess, (req, res) => {
  const l = bySlug[req.params.slug];
  if (!l) return res.status(404).end();
  privateFile(res);
  res.sendFile(path.join(CONTENT_DIR, 'media', l.video), { acceptRanges: true }, (err) => { if (err && !res.headersSent) res.status(404).end(); });
});
app.get('/download/:file', auth.requireAccess, (req, res) => {
  const f = req.params.file;
  if (!allowedDownloads.has(f)) return res.status(404).send(views.notFound(req.user));
  res.download(path.join(CONTENT_DIR, 'downloads', f), f, (err) => { if (err && !res.headersSent) res.status(404).end(); });
});
app.get('/audio/:file', auth.requireAccess, (req, res) => {
  const f = req.params.file;
  if (!allowedAudio.has(f)) return res.status(404).end();
  res.download(path.join(CONTENT_DIR, 'audio', f), f, (err) => { if (err && !res.headersSent) res.status(404).end(); });
});

// ---------- Errors ----------
app.use((req, res) => res.status(404).send(views.notFound(req.user)));
app.use((err, req, res, _next) => {
  console.error('[error]', err);
  res.status(500).send(views.errorPage(req.user));
});

// ---------- Background jobs ----------
// Onboarding emails C2–C6, sent once each, only when email is configured.
const DRIP = [['C2', 1], ['C3', 3], ['C4', 7], ['C5', 14], ['C6', 30]];
async function runDrip() {
  if (!mail.enabled()) return;
  const users = db.prepare('SELECT * FROM users WHERE access = 1 AND purchased_at IS NOT NULL').all();
  for (const u of users) {
    if (u.tips_off) continue; // unsubscribed from these (/email/stop)
    const days = (Date.now() - u.purchased_at) / 864e5;
    for (const [id, day] of DRIP) {
      if (days < day || days > day + 3) continue; // don't backfill old emails
      const sent = db.prepare('SELECT 1 FROM email_log WHERE user_id = ? AND email_id = ?').get(u.id, id);
      if (sent) continue;
      db.prepare('INSERT OR IGNORE INTO email_log (user_id, email_id, sent_at) VALUES (?, ?, ?)').run(u.id, id, Date.now());
      await mail.sendTemplate(id, u);
    }
  }
}
setInterval(() => { auth.cleanup(); traffic.cleanup(); runDrip().catch((e) => console.error('[drip]', e));
  meditations.runFollowups().catch((e) => console.error('[med-followup]', e)); }, 60 * 60e3).unref();
// The Daily Mission's morning emails and renewal reminders: checked every 10 minutes.
// (On Render's free plan the server sleeps when idle and these stop; the paid compute plan keeps it awake.)
const runDailyEmails = () => {
  dailyEmail.runMorningEmails().catch((e) => console.error('[daily-email]', e.message));
  dailyEmail.runRenewalReminders().catch((e) => console.error('[renewal-reminder]', e.message));
};
if (require.main === module) { setInterval(runDailyEmails, 10 * 60e3).unref(); setTimeout(runDailyEmails, 30e3).unref(); }

// ---------- Start ----------
const missingMedia = lessons.filter((l) => !fs.existsSync(path.join(CONTENT_DIR, 'media', l.video))).map((l) => l.video);
if (missingMedia.length) console.warn(`Missing lesson videos in content/media: ${missingMedia.join(', ')}`);
if (require.main === module) {
  app.listen(config.PORT, () => {
    console.log(`The Abundance Protocol is running at ${config.SITE_URL} (port ${config.PORT})`);
    if (!stripe) console.log('Stripe is not configured: set STRIPE_SECRET_KEY, STRIPE_PRICE_ID and STRIPE_WEBHOOK_SECRET.');
    if (!mail.enabled()) console.log('Email is not configured (SMTP_URL): emails are printed here instead of sent.');
    if (config.PROD && mail.configProblem()) console.error(`[mail error] ${mail.configProblem()}`);
    if (config.PROD) mail.checkOnStart();
  });
}
module.exports = app;
