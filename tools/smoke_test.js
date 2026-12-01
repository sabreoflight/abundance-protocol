#!/usr/bin/env node
// End-to-end test against a throwaway database. No network and no real Stripe account needed:
// webhooks are signed locally with a test secret, exactly as Stripe signs them, and the few
// Stripe API calls the app makes are answered by local stand-ins.
//
//   node tools/smoke_test.js            new pricing: $19 first (Protocol + Daily year), then $9/year
//   node tools/smoke_test.js --legacy   old pricing: $9 one-time (what runs until both new prices are set)
const fs = require('fs');
const os = require('os');
const path = require('path');
const LEGACY = process.argv.includes('--legacy');
const ONCE = 'price_test_once', DAILY = 'price_test_daily';
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ma-test-'));
Object.assign(process.env, {
  NODE_ENV: 'test', DATA_DIR: tmp, PORT: '0', SITE_URL: 'http://127.0.0.1', DEV_FAKE_CHECKOUT: '1',
  STRIPE_SECRET_KEY: 'sk_test_dummy', STRIPE_WEBHOOK_SECRET: 'whsec_test_local', STRIPE_PRICE_ID: 'price_test', SALES_OPEN: '1',
  // Set explicitly (even to '') so values in a local .env can't leak into the test.
  STRIPE_PRICE_PROTOCOL_ONCE: LEGACY ? '' : ONCE, STRIPE_PRICE_DAILY_YEARLY: LEGACY ? '' : DAILY, STRIPE_PORTAL_CONFIG: '', SMTP_URL: '',
});
// Keep the "[mail disabled]" printouts out of the test output, but remember what was sent.
const sent = [];
const log = console.log;
console.log = (...a) => { const s = a.join(' '); if (s.startsWith('[mail disabled]')) sent.push(s); else if (!s.startsWith('DEV_FAKE_CHECKOUT')) log(...a); };

const app = require('../server');
const config = require('../lib/config');
const db = require('../lib/db');
const stripeApp = require('../lib/stripe');
const stripe = require('stripe')('sk_test_dummy');

// ---- Local stand-ins for the Stripe API calls the app makes ----
const fake = { invoices: {}, created: [], canceled: [], portal: [] };
stripeApp.invoices.retrieve = async (id) => { if (!fake.invoices[id]) throw Object.assign(new Error('No such invoice'), { code: 'resource_missing' }); return fake.invoices[id]; };
stripeApp.invoicePayments.list = async () => ({ data: [] });
stripeApp.subscriptions.cancel = async (id) => { fake.canceled.push(id); return { id, status: 'canceled' }; };
stripeApp.checkout.sessions.create = async (params) => { fake.created.push(params); return { id: 'cs_test_fake', url: 'https://checkout.stripe.test/pay' }; };
stripeApp.billingPortal.sessions.create = async (params) => { fake.portal.push(params); return { url: 'https://billing.stripe.test/portal' }; };
const sec = (ms) => Math.floor(ms / 1000);
const YEAR = 365 * 864e5;
const invoice = ({ id, email, customer, sub, pi, lines, reason = 'subscription_create', currency = 'cad', amount = 1900, end = Date.now() + YEAR }) => ({
  id, object: 'invoice', status: 'paid', customer, customer_email: email, customer_name: 'Grace Hopper', currency, amount_paid: amount, billing_reason: reason,
  parent: { type: 'subscription_details', subscription_details: { subscription: sub } },
  payments: { data: [{ status: 'paid', payment: { type: 'payment_intent', payment_intent: pi } }] },
  lines: { data: lines.map((p) => ({ pricing: { price_details: { price: p } }, period: { start: sec(Date.now()), end: sec(end) } })) },
});

let pass = 0, fail = 0;
const ok = (cond, msg) => { if (cond) { pass++; log('  ✓', msg); } else { fail++; log('  ✗', msg); } };

(async () => {
  log(`Mode: ${LEGACY ? 'legacy ($9 one-time)' : 'subscription ($19, then $9/year)'}`);
  const server = app.listen(0);
  const base = `http://127.0.0.1:${server.address().port}`;
  let cookie = '';
  const req = async (p, opts = {}) => {
    const r = await fetch(base + p, { redirect: 'manual', ...opts, headers: { ...(opts.headers || {}), ...(cookie ? { cookie } : {}) } });
    const sc = r.headers.get('set-cookie'); if (sc && sc.startsWith('ma_session=')) cookie = sc.split(';')[0];
    return r;
  };
  const form = (o, headers = {}) => ({ method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded', ...headers }, body: new URLSearchParams(o).toString() });
  const send = async (event) => {
    const payload = JSON.stringify(event);
    const header = stripe.webhooks.generateTestHeaderString({ payload, secret: 'whsec_test_local' });
    return fetch(base + '/stripe/webhook', { method: 'POST', headers: { 'content-type': 'application/json', 'stripe-signature': header }, body: payload });
  };
  const userBy = (email) => db.prepare('SELECT * FROM users WHERE email = ?').get(email);

  log('Public pages');
  let r = await req('/'); const home = await r.text(); ok(r.status === 200 && home.includes('Abundance is a practice'), 'sales page renders');
  ok(home.includes('property="og:image"') && home.includes('twitter:card'), 'social share tags present');
  ok(!/poster="\//.test(home), 'video posters use base-path-safe relative URLs');
  if (LEGACY) {
    ok(home.includes('Begin the Protocol — $9') && home.includes('One payment · Lifetime access'), 'legacy price shown ($9, one payment)');
    ok(!home.includes('$19') && !home.includes('Daily Mission'), 'no new pricing copy in legacy mode');
  } else {
    ok(home.includes('Begin the Protocol — $19') && home.includes('<small>USD</small>'), 'price shows $19 USD by default');
    ok(home.includes('Then $9 USD a year to keep the Daily Mission coming'), 'renewal is disclosed beside the price');
    ok(home.includes('then $9/year · 7-day refund'), 'button fine print discloses the renewal');
    ok(home.includes('What happens after the first year?') && home.includes('What is the Daily Mission?'), 'new FAQ entries present');
    ok(!home.includes('One payment · Lifetime access') && !home.includes('One-time payment'), 'no "one payment" copy left');
    r = await req('/', { headers: { 'cf-ipcountry': 'CA' } }); const ca = await r.text();
    ok(ca.includes('<small>CAD</small>') && ca.includes('Then $9 CAD a year'), 'visitors in Canada see CAD');
    r = await req('/refund'); ok((await r.text()).includes('within 7 days of a yearly renewal'), 'refund policy covers renewals');
    r = await req('/terms'); ok((await r.text()).includes('renews automatically at $9 a year'), 'terms describe the yearly renewal');
  }
  r = await req('/media/preview-lesson-2-v2.mp4', { headers: { range: 'bytes=0-99' } }); ok(r.status === 206, 'free preview lesson is public');
  r = await req('/og.jpg'); ok(r.status === 200 && r.headers.get('content-type').includes('image'), 'share image served');
  for (const p of ['/terms', '/refund', '/disclaimer', '/login', '/forgot']) { r = await req(p); ok(r.status === 200, `${p} renders`); }
  r = await req('/app'); ok(r.status === 303 && r.headers.get('location').startsWith('/login'), 'course area requires sign-in');
  r = await req('/media/lesson/the-foundation'); ok(r.status === 303, 'lesson video is protected');
  r = await req('/download/worksheet_ep0_the_foundation.pdf'); ok(r.status === 303, 'downloads are protected');
  r = await req('/', { method: 'POST', headers: { origin: 'https://evil.example' } }); ok(r.status === 403, 'cross-site POST rejected');

  log('Purchase (simulated checkout)');
  r = await req('/dev/checkout', form({ name: 'Ada Lovelace', email: 'ada@example.com' }));
  const welcome = r.headers.get('location'); ok(welcome.startsWith('/welcome?session_id=cs_dev_'), 'checkout redirects to welcome');
  r = await req(welcome); let html = await r.text();
  ok(html.includes('Choose a password'), 'welcome asks for a password');
  const token = html.match(/name="token" value="([^"]+)"/)[1];
  r = await req('/set-password', form({ token, password: 'short', confirm: 'short' })); ok(r.status === 400, 'short password rejected');
  r = await req('/set-password', form({ token, password: 'abundance123', confirm: 'abundance123' }));
  ok(r.status === 303 && r.headers.get('location') === '/app' && cookie, 'password set and signed in');
  r = await req('/set-password', form({ token, password: 'abundance123', confirm: 'abundance123' })); ok(r.status === 400, 'set-password link is one-time');
  ok(sent.some((m) => m.includes('To: ada@example.com') && m.includes('access is ready')), 'access email (C1) sent');
  if (!LEGACY) {
    const ada = userBy('ada@example.com');
    ok(ada.access === 1 && ada.daily_until > Date.now() + YEAR - 864e5, 'purchase grants the lessons and a year of the Daily Mission');
    ok(sent.some((m) => m.includes('To: ada@example.com') && m.includes('renews at $9 USD a year')), 'C1 mentions the $9/year renewal');
  }

  log('Course area');
  r = await req('/app'); html = await r.text(); ok(r.status === 200 && html.includes('0 of 8 lessons'), 'dashboard shows 8 lessons');
  r = await req('/app/lesson/the-foundation'); ok(r.status === 200 && (await r.text()).includes('Three takeaways'), 'lesson page renders');
  r = await req('/media/lesson/the-foundation', { headers: { range: 'bytes=0-1023' } }); ok(r.status === 206 && r.headers.get('content-range'), 'video streams with range requests');
  r = await req('/download/worksheet_ep0_the_foundation.pdf'); ok(r.status === 200 && r.headers.get('content-type').includes('pdf'), 'worksheet downloads');
  r = await req('/download/..%2F..%2Fdata%2Fapp.db'); ok(r.status === 404, 'path traversal blocked');
  r = await req('/app/lesson/the-foundation/complete', { method: 'POST' }); ok(r.headers.get('location') === '/app/lesson/choosing-abundance', 'mark complete moves to next lesson');
  r = await req('/app'); ok((await r.text()).includes('1 of 8 lessons'), 'progress recorded');
  r = await req('/account'); html = await r.text();
  if (LEGACY) ok(html.includes('Lifetime · Purchased'), 'account shows lifetime access');
  else {
    ok(html.includes('Yours for life') && html.includes('Active · Renews'), 'account shows lessons for life + Daily Mission renewal');
    db.prepare('UPDATE users SET stripe_customer_id = ? WHERE email = ?').run('cus_ada', 'ada@example.com');
    r = await req('/account'); ok((await r.text()).includes('Manage billing'), 'account offers Manage billing for Stripe customers');
    r = await req('/account/billing', { method: 'POST' });
    ok(r.status === 303 && r.headers.get('location') === 'https://billing.stripe.test/portal' && fake.portal[0]?.customer === 'cus_ada', 'Manage billing opens the Stripe Customer Portal');
  }

  log('Sign out and back in');
  r = await req('/logout', { method: 'POST' }); cookie = '';
  r = await req('/login', form({ email: 'ada@example.com', password: 'wrong-password' })); ok(r.status === 401, 'wrong password rejected');
  r = await req('/login', form({ email: 'ADA@example.com', password: 'abundance123', next: '/app' })); ok(r.status === 303 && cookie, 'sign in works (email case-insensitive)');

  log('Real checkout (Stripe Checkout Session parameters)');
  config.DEV_FAKE_CHECKOUT = false; cookie = '';
  r = await req('/checkout', form({}, { 'cf-ipcountry': 'CA' }));
  const params = fake.created.at(-1);
  ok(r.status === 303 && r.headers.get('location') === 'https://checkout.stripe.test/pay', 'checkout redirects to Stripe');
  if (LEGACY) ok(params.mode === 'payment' && params.line_items[0].price === 'price_test', 'legacy checkout: one-time $9');
  else {
    ok(params.mode === 'subscription' && params.line_items.map((l) => l.price).join() === `${ONCE},${DAILY}`, 'checkout: subscription with the one-time + yearly lines');
    ok(params.currency === 'cad', 'checkout charges visitors in Canada in CAD');
    ok(params.metadata.course_id === 'abundance-protocol' && params.branding_settings.display_name === 'Mission Abundance', 'checkout is tagged ours and shows "Mission Abundance"');
    ok(/renews at \$9 CAD a year/.test(params.custom_text.submit.message), 'checkout text discloses the renewal');
    await req('/checkout', form({})); ok(fake.created.at(-1).currency === 'usd', 'checkout charges everyone else in USD');
  }

  log('Stripe webhooks (signed locally)');
  r = await fetch(base + '/stripe/webhook', { method: 'POST', headers: { 'content-type': 'application/json', 'stripe-signature': 't=1,v1=bad' }, body: '{}' });
  ok(r.status === 400, 'unsigned webhook rejected');
  const hpm = { id: 'cs_test_hpm', object: 'checkout.session', mode: 'payment', payment_status: 'paid', amount_total: 50000, currency: 'cad', payment_intent: 'pi_hpm', customer_details: { email: 'client@example.com' }, metadata: {} };
  r = await send({ id: 'evt_hpm', type: 'checkout.session.completed', data: { object: hpm } });
  ok(r.status === 200 && !userBy('client@example.com'), "another app's checkout on the shared Stripe account is ignored");

  if (LEGACY) {
    const cs = { id: 'cs_test_webhook1', object: 'checkout.session', mode: 'payment', payment_status: 'paid', amount_total: 900, currency: 'usd', payment_intent: 'pi_test_123', customer_details: { email: 'grace@example.com', name: 'Grace Hopper' }, metadata: { course_id: 'abundance-protocol' } };
    r = await send({ id: 'evt_1', type: 'checkout.session.completed', data: { object: cs } }); ok(r.status === 200, 'checkout.session.completed accepted');
    r = await send({ id: 'evt_1b', type: 'checkout.session.completed', data: { object: cs } }); ok(r.status === 200, 'duplicate webhook is harmless');
    ok(userBy('grace@example.com')?.access === 1, 'webhook granted access');
    ok(db.prepare('SELECT COUNT(*) n FROM purchases WHERE stripe_session_id = ?').get('cs_test_webhook1').n === 1, 'only one purchase recorded');
    r = await send({ id: 'evt_2', type: 'charge.refunded', data: { object: { id: 'ch_1', object: 'charge', refunded: true, payment_intent: 'pi_test_123', amount_refunded: 900, currency: 'usd' } } });
    ok(r.status === 200 && userBy('grace@example.com').access === 0, 'refund revokes access');
  } else {
    const end1 = Date.now() + YEAR;
    fake.invoices.in_first = invoice({ id: 'in_first', email: 'grace@example.com', customer: 'cus_grace', sub: 'sub_grace', pi: 'pi_first', lines: [ONCE, DAILY], end: end1 });
    const cs = { id: 'cs_test_sub1', object: 'checkout.session', mode: 'subscription', payment_status: 'paid', invoice: 'in_first', metadata: { course_id: 'abundance-protocol' } };
    r = await send({ id: 'evt_1', type: 'checkout.session.completed', data: { object: cs } }); ok(r.status === 200, 'checkout.session.completed (subscription) accepted');
    r = await send({ id: 'evt_1b', type: 'invoice.paid', data: { object: { id: 'in_first', object: 'invoice' } } }); ok(r.status === 200, 'invoice.paid for the same first invoice is harmless');
    let g = userBy('grace@example.com');
    ok(g?.access === 1, 'first payment grants the lessons for life');
    ok(Math.abs(g.daily_until - end1) < 2000, 'daily_until set to the end of the paid year');
    ok(g.stripe_customer_id === 'cus_grace' && g.stripe_subscription_id === 'sub_grace' && g.currency === 'cad', 'Stripe customer, subscription and currency stored');
    ok(db.prepare("SELECT COUNT(*) n FROM purchases WHERE user_id = ? AND kind = 'first'").get(g.id).n === 1, 'only one purchase recorded');
    ok(sent.filter((m) => m.includes('To: grace@example.com') && m.includes('access is ready')).length === 1, 'access email sent once');

    fake.invoices.in_other = invoice({ id: 'in_other', email: 'client@example.com', customer: 'cus_x', sub: 'sub_x', pi: 'pi_x', lines: ['price_someone_else'] });
    r = await send({ id: 'evt_o', type: 'invoice.paid', data: { object: { id: 'in_other' } } });
    ok(r.status === 200 && !userBy('client@example.com'), "another app's invoice is ignored");

    const end2 = end1 + YEAR;
    fake.invoices.in_renew = invoice({ id: 'in_renew', email: 'grace@example.com', customer: 'cus_grace', sub: 'sub_grace', pi: 'pi_renew', lines: [DAILY], reason: 'subscription_cycle', amount: 900, end: end2 });
    r = await send({ id: 'evt_3', type: 'invoice.paid', data: { object: { id: 'in_renew' } } });
    g = userBy('grace@example.com');
    ok(r.status === 200 && Math.abs(g.daily_until - end2) < 2000 && g.access === 1, 'renewal extends the Daily Mission by a year');

    r = await send({ id: 'evt_4', type: 'customer.subscription.updated', data: { object: { id: 'sub_grace', object: 'subscription', status: 'active', cancel_at_period_end: true, cancel_at: sec(end2), items: { data: [{ current_period_end: sec(end2) }] } } } });
    g = userBy('grace@example.com'); ok(r.status === 200 && g.sub_cancel_at && require('../lib/billing').dailyState(g).state === 'ending', 'cancelling in the portal marks it "won\'t renew"');

    r = await send({ id: 'evt_5', type: 'charge.refunded', data: { object: { id: 'ch_r', object: 'charge', refunded: true, payment_intent: 'pi_renew', amount_refunded: 900, currency: 'cad' } } });
    g = userBy('grace@example.com');
    ok(r.status === 200 && g.access === 1 && g.daily_until <= Date.now(), 'refunded renewal ends only the Daily Mission');
    ok(fake.canceled.includes('sub_grace'), 'refund cancels the subscription so nothing renews');
    ok(sent.some((m) => m.includes('To: grace@example.com') && m.includes("Daily Mission has ended and won't renew") && m.includes('$9 CAD')), 'renewal refund email (C7R) sent');

    r = await send({ id: 'evt_6', type: 'charge.refunded', data: { object: { id: 'ch_f', object: 'charge', refunded: true, payment_intent: 'pi_first', amount_refunded: 1900, currency: 'cad' } } });
    ok(r.status === 200 && userBy('grace@example.com').access === 0, 'refunded first payment closes the lessons too');
    r = await send({ id: 'evt_6b', type: 'charge.refunded', data: { object: { id: 'ch_f', object: 'charge', refunded: true, payment_intent: 'pi_first', amount_refunded: 1900, currency: 'cad' } } });
    ok(r.status === 200 && sent.filter((m) => m.includes('To: grace@example.com') && m.includes('Your refund of $19 CAD')).length === 1, 'duplicate refund webhook is harmless');
  }

  log('Opening soon (SALES_OPEN off)');
  config.SALES_OPEN = false; cookie = '';
  r = await req('/'); const soon = await r.text();
  ok(r.status === 200 && soon.includes('Opening soon') && soon.includes('preview-lesson-2-v2.mp4'), 'sales page shows "Opening soon" and keeps the free lesson');
  ok(!soon.includes('action="/checkout"') && !/\$(9|19)/.test(soon) && !soon.includes('stickybar'), 'no price, no buy buttons, no sticky bar');
  ok(!soon.includes('full refund') && !soon.includes('One payment') && !soon.includes('Daily Mission'), 'no refund, payment or new-offer wording');
  ok(soon.includes('Tell%20me%20when%20the%20Abundance%20Protocol%20opens'), 'offers a "tell me when it opens" email link');
  r = await req('/checkout', { method: 'POST' }); ok(r.status === 303 && r.headers.get('location') === '/', 'checkout is switched off');
  config.SALES_OPEN = true;

  server.close();
  db.close();
  try { fs.rmSync(tmp, { recursive: true, force: true }); } catch { /* Windows may hold the file a moment longer; it's in the temp folder */ }
  log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
