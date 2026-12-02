#!/usr/bin/env node
// Phase 7 full test: a member's whole life, against REAL Stripe test mode.
//   npm run e2e
//
// Needs the sk_test_ key and the two test price ids in .env. Refuses to run with a live key.
// Uses a throwaway database and sends no email (messages are captured instead).
// Stripe's events are re-sent to the app's real webhook handler, signed with a local secret,
// so no `stripe listen` is needed. Test clocks let a year pass in seconds; they (and the test
// customers on them) are deleted at the end.
//
// What it walks through:
//   1. Checkout pages: CA$19 for Canada, US$19 elsewhere, two lines on one charge
//   2. First payment ($19 CAD): member created, lessons open, Daily Mission for a year, access email
//   3. Morning email at 7:00 their time; renewal reminder 7 days before
//   4. Cancel and un-cancel from the billing page
//   5. One year later: the $9 CAD renewal extends the Daily Mission another year
//   6. Refund of the renewal: Daily Mission ends, subscription cancelled, lessons stay
//   7. Lapsed: the renewal card on Today, no more morning emails
//   8. A US member refunded on day one: lessons closed, signed out, refund email
const fs = require('fs');
const os = require('os');
const path = require('path');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ma-e2e-'));
const SECRET = 'whsec_e2e_local';
Object.assign(process.env, {
  NODE_ENV: 'test', DATA_DIR: tmp, PORT: '0', SITE_URL: 'http://127.0.0.1', SALES_OPEN: '1',
  STRIPE_WEBHOOK_SECRET: SECRET, DEV_FAKE_CHECKOUT: '', SMTP_URL: '', SMTP_HOST: '',
});

const mailed = [];
const log = console.log;
console.log = (...a) => { const s = a.join(' '); if (s.startsWith('[mail disabled]')) mailed.push(s); else log(...a); };

const config = require('../lib/config');
if (!config.STRIPE_SECRET_KEY.startsWith('sk_test_')) { log('Refusing to run: STRIPE_SECRET_KEY in .env is not a test key.'); process.exit(1); }
if (!config.SUBSCRIPTIONS) { log('Refusing to run: set STRIPE_PRICE_PROTOCOL_ONCE and STRIPE_PRICE_DAILY_YEARLY in .env (npm run stripe-setup).'); process.exit(1); }

const app = require('../server');
const db = require('../lib/db');
const auth = require('../lib/auth');
const daily = require('../lib/daily');
const billing = require('../lib/billing');
const dailyEmail = require('../lib/dailyEmail');
const stripe = require('../lib/stripe');

const DAY = 864e5;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
let pass = 0, fail = 0;
const ok = (cond, msg) => { if (cond) { pass++; log('  ✓', msg); } else { fail++; log('  ✗', msg); } };
const userBy = (email) => db.prepare('SELECT * FROM users WHERE email = ?').get(email);
const mailTo = (email, subject) => mailed.find((m) => m.includes(`To: ${email}`) && m.includes(subject));
const clocks = [];

(async () => {
  const server = app.listen(0);
  const base = `http://127.0.0.1:${server.address().port}`;
  const tag = Date.now().toString(36);
  const CA = `e2e-ca-${tag}@example.com`, US = `e2e-us-${tag}@example.com`, DP = `e2e-dispute-${tag}@example.com`;
  try {
    const event = async (type, object) => {
      const payload = JSON.stringify({ id: `evt_e2e_${Math.random().toString(36).slice(2)}`, object: 'event', type, data: { object } });
      const header = stripe.webhooks.generateTestHeaderString({ payload, secret: SECRET });
      const r = await fetch(`${base}/stripe/webhook`, { method: 'POST', headers: { 'content-type': 'application/json', 'stripe-signature': header }, body: payload });
      if (r.status !== 200) throw new Error(`webhook ${type} answered ${r.status}`);
    };
    const signIn = async (user) => {
      const token = auth.issueToken(user.id, 'set', 60);
      const r = await fetch(`${base}/set-password`, { method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ token, password: 'e2e-password-123', confirm: 'e2e-password-123' }).toString() });
      return (r.headers.get('set-cookie') || '').split(';')[0];
    };
    const page = async (p, cookie) => {
      const r = await fetch(base + p, { redirect: 'manual', headers: { cookie } });
      return { status: r.status, location: r.headers.get('location'), html: await r.text() };
    };
    const clockReady = async (id) => {
      for (let i = 0; i < 90; i++) { if ((await stripe.testHelpers.testClocks.retrieve(id)).status === 'ready') return; await wait(2000); }
      throw new Error('test clock did not finish advancing');
    };
    // What Checkout creates: a subscription with the $10 one-time line on the first invoice.
    const buy = async (email, name, currency, pm = 'pm_card_visa') => {
      const clock = await stripe.testHelpers.testClocks.create({ frozen_time: Math.floor(Date.now() / 1000), name: `MA e2e ${currency}` });
      clocks.push(clock.id);
      const customer = await stripe.customers.create({ email, name, test_clock: clock.id, payment_method: pm, invoice_settings: { default_payment_method: pm } });
      const sub = await stripe.subscriptions.create({ customer: customer.id, currency, items: [{ price: config.STRIPE_PRICE_DAILY_YEARLY }],
        add_invoice_items: [{ price: config.STRIPE_PRICE_PROTOCOL_ONCE }], metadata: { course_id: billing.COURSE_ID }, payment_behavior: 'error_if_incomplete' });
      return { clock: clock.id, customer: customer.id, sub: sub.id, invoice: sub.latest_invoice };
    };
    const refundInvoice = async (invoiceId) => {
      const inv = await billing.loadInvoice(invoiceId);
      const pi = inv.payments.data[0].payment.payment_intent;
      await stripe.refunds.create({ payment_intent: pi });
      const charge = (await stripe.charges.list({ payment_intent: pi, limit: 1 })).data[0];
      await event('charge.refunded', charge);
      return charge;
    };

    log('1. Checkout pages');
    for (const [label, headers, cur] of [['Canada', { 'cf-ipcountry': 'CA' }, 'cad'], ['elsewhere', { 'cf-ipcountry': 'GB' }, 'usd']]) {
      const r = await fetch(`${base}/checkout`, { method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/x-www-form-urlencoded', ...headers }, body: '' });
      const id = (r.headers.get('location') || '').match(/cs_test_[A-Za-z0-9]+/)?.[0];
      ok(r.status === 303 && id, `${label}: the Buy button opens Stripe Checkout`);
      if (!id) continue;
      const cs = await stripe.checkout.sessions.retrieve(id, { expand: ['line_items'] });
      const amounts = cs.line_items.data.map((l) => l.amount_total).sort((a, b) => a - b).join('+');
      ok(cs.mode === 'subscription' && cs.currency === cur && cs.amount_total === 1900 && amounts === '900+1000',
        `${label}: ${cur.toUpperCase()} $19 today, as $10 once + $9/year (got ${cs.currency} ${cs.amount_total}, lines ${amounts})`);
      ok(cs.metadata.course_id === billing.COURSE_ID, `${label}: marked as a Mission Abundance checkout`);
      await stripe.checkout.sessions.expire(id);
    }

    log('2. First payment: $19 CAD');
    const ca = await buy(CA, 'Casey Canada', 'cad');
    await event('invoice.paid', { id: ca.invoice });
    await event('invoice.paid', { id: ca.invoice }); // Stripe may send an event twice
    let u = userBy(CA);
    ok(u && u.access === 1, 'member created and the lessons are open');
    ok(u && u.currency === 'cad' && u.stripe_customer_id === ca.customer && u.stripe_subscription_id === ca.sub, 'customer, subscription and currency (CAD) recorded');
    ok(u && Math.abs(u.daily_until - (Date.now() + 365 * DAY)) < 2 * DAY, 'Daily Mission paid through one year from today');
    const firstRows = db.prepare('SELECT * FROM purchases WHERE user_id = ?').all(u.id);
    ok(firstRows.length === 1 && firstRows[0].kind === 'first' && firstRows[0].amount === 1900 && firstRows[0].payment_intent, 'one purchase row: $19.00 CAD, kind "first" (the repeat event added nothing)');
    ok(mailTo(CA, 'Subject:') && db.prepare("SELECT 1 FROM email_log WHERE user_id = ? AND email_id = 'C1'").get(u.id), 'access email sent once, with the set-password link');
    ok(mailed.filter((m) => m.includes(`To: ${CA}`)).length === 1, 'and only once');
    ok(billing.dailyState(u).state === 'renewing', 'account page state: renews yearly');

    log('3. Emails over the year');
    const prefs = daily.ensurePrefs(u);
    const tomorrow = daily.addDays(daily.localDate(prefs.tz, Date.now()), 1);
    const at7 = daily.zonedTime(prefs.tz, tomorrow, prefs.send_hour, prefs.send_minute);
    const morning = [];
    let res = await dailyEmail.runMorningEmails({ now: at7 - 60e3, send: async (m) => morning.push(m) });
    ok(res.sent === 0, 'no morning email before 7:00 their time');
    res = await dailyEmail.runMorningEmails({ now: at7 + 5 * 60e3, send: async (m) => morning.push(m) });
    ok(res.sent === 1 && morning[0].to === CA && /mission is ready/.test(morning[0].subject), `morning email at 7:05: "${morning[0]?.subject}"`);
    ok(!morning[0]?.text.includes(daily.day(u, 2, at7 + 5 * 60e3)?.entry?.quote || '@@none'), 'it invites; it never carries the quote');
    res = await dailyEmail.runMorningEmails({ now: at7 + 15 * 60e3, send: async (m) => morning.push(m) });
    ok(res.sent === 0, 'one per morning: the 7:15 check sends nothing');
    ok(db.prepare('SELECT COUNT(*) n FROM daily_email_log WHERE user_id = ?').get(u.id).n === 1, 'logged in the morning-email log');
    const reminders = [];
    res = await dailyEmail.runRenewalReminders({ now: u.daily_until - 20 * DAY, send: async (to, t) => reminders.push(t) });
    ok(res.sent === 0, 'no renewal reminder 20 days out');
    res = await dailyEmail.runRenewalReminders({ now: u.daily_until - 6.5 * DAY, send: async (to, t) => reminders.push(t) });
    ok(res.sent === 1 && reminders[0].renew === '$9 CAD', `renewal reminder about 7 days before: "${reminders[0]?.renewalDate}, ${reminders[0]?.renew}"`);
    res = await dailyEmail.runRenewalReminders({ now: u.daily_until - 6 * DAY, send: async (to, t) => reminders.push(t) });
    ok(res.sent === 0, 'and only once per renewal');

    log('4. Cancel, then change their mind (billing page)');
    await event('customer.subscription.updated', await stripe.subscriptions.update(ca.sub, { cancel_at_period_end: true }));
    u = userBy(CA);
    ok(billing.dailyState(u).state === 'ending' && u.sub_cancel_at, 'cancelling shows "ends on [date]"; lessons stay');
    res = await dailyEmail.runRenewalReminders({ now: u.daily_until - 5 * DAY, send: async (to, t) => reminders.push(t) });
    ok(res.sent === 0, 'no renewal reminder once cancelled');
    await event('customer.subscription.updated', await stripe.subscriptions.update(ca.sub, { cancel_at_period_end: false }));
    ok(billing.dailyState(userBy(CA)).state === 'renewing', 'un-cancelling: renews again');

    log('5. One year later: the $9 renewal (Stripe test clock)');
    const before = userBy(CA).daily_until;
    const c = await stripe.testHelpers.testClocks.retrieve(ca.clock);
    await stripe.testHelpers.testClocks.advance(ca.clock, { frozen_time: c.frozen_time + 366 * 86400 });
    await clockReady(ca.clock);
    let renewal;
    for (let i = 0; i < 20 && !renewal; i++) {
      renewal = (await stripe.invoices.list({ subscription: ca.sub, limit: 5 })).data.find((x) => x.billing_reason === 'subscription_cycle' && x.status === 'paid');
      if (!renewal) await wait(3000);
    }
    ok(renewal && renewal.amount_paid === 900 && renewal.currency === 'cad', `Stripe charged the renewal: ${renewal ? `${renewal.amount_paid / 100} ${renewal.currency.toUpperCase()}` : 'no paid invoice'}`);
    if (!renewal) throw new Error('no renewal invoice; stopping');
    await event('invoice.paid', renewal);
    u = userBy(CA);
    const rows = db.prepare('SELECT * FROM purchases WHERE user_id = ? ORDER BY id').all(u.id);
    ok(rows.length === 2 && rows[1].kind === 'renewal' && rows[1].amount === 900 && rows[1].currency === 'cad', 'renewal recorded: $9.00 CAD, kind "renewal"');
    ok(u.daily_until - before > 360 * DAY, `Daily Mission extended another year (to ${new Date(u.daily_until).toISOString().slice(0, 10)})`);
    ok(mailed.filter((m) => m.includes(`To: ${CA}`)).length === 1, 'no second access email for a renewal');

    log('6. Refund of the renewal');
    const cookieCA = await signIn(u);
    ok(cookieCA.startsWith('ma_session='), 'member signs in');
    const ch = await refundInvoice(renewal.id);
    u = userBy(CA);
    ok(ch.refunded && ch.amount_refunded === 900, 'Stripe refunded $9.00 CAD');
    ok(db.prepare('SELECT status FROM purchases WHERE id = ?').get(rows[1].id).status === 'refunded', 'renewal marked refunded');
    ok(u.daily_until <= Date.now(), 'Daily Mission ended');
    ok(u.access === 1, 'lessons stay open (only the $9 year was refunded)');
    ok((await stripe.subscriptions.retrieve(ca.sub)).status === 'canceled' && u.sub_status === 'canceled', 'subscription cancelled at Stripe, so no charge next year');
    ok(mailTo(CA, 'Subject:') && mailed.some((m) => m.includes(`To: ${CA}`) && m.includes('$9 CAD')), 'renewal-refund email sent ($9 CAD)');

    log('7. Lapsed');
    ok(daily.status(u).lapsed, 'Daily Mission status: lapsed');
    let p = await page('/app/today', cookieCA);
    ok(p.status === 200 && p.html.includes('Your Daily Mission is resting.') && p.html.includes('name="plan" value="daily"'), 'Today shows the renewal card with a Renew button');
    p = await page('/app', cookieCA);
    ok(p.status === 200, 'the lessons still open');
    res = await dailyEmail.runMorningEmails({ now: Date.now(), send: async (m) => morning.push(m) });
    ok(!morning.slice(1).some((m) => m.to === CA), 'no morning emails while lapsed');

    log('8. A US member, refunded on day one');
    const us = await buy(US, 'Sam States', 'usd');
    await event('invoice.paid', { id: us.invoice });
    let v = userBy(US);
    ok(v && v.access === 1 && v.currency === 'usd', 'US member: lessons open, paid in USD');
    ok(db.prepare("SELECT amount, currency, kind FROM purchases WHERE user_id = ?").get(v.id)?.amount === 1900, '$19.00 USD recorded');
    const cookieUS = await signIn(v);
    p = await page('/app/today', cookieUS);
    ok(p.status === 200 && !p.html.includes('is resting'), "Today shows the member's first morning");
    await refundInvoice(us.invoice);
    v = userBy(US);
    ok(v.access === 0 && v.daily_until <= Date.now(), 'refunded: lessons and Daily Mission closed');
    ok((await stripe.subscriptions.retrieve(us.sub)).status === 'canceled', 'subscription cancelled at Stripe');
    p = await page('/app', cookieUS);
    ok(p.status === 303 && (p.location || '').startsWith('/login'), 'signed out everywhere');
    ok(mailed.some((m) => m.includes(`To: ${US}`) && m.includes('$19 USD')), 'refund email sent ($19 USD)');

    log('9. A disputed payment');
    const dp = await buy(DP, 'Dana Dispute', 'cad', 'pm_card_createDispute');
    await event('invoice.paid', { id: dp.invoice });
    ok(userBy(DP)?.access === 1, 'paid with the dispute test card: lessons open');
    const dpPi = (await billing.loadInvoice(dp.invoice)).payments.data[0].payment.payment_intent;
    let dsp;
    for (let i = 0; i < 20 && !dsp; i++) { dsp = (await stripe.disputes.list({ payment_intent: dpPi, limit: 1 })).data[0]; if (!dsp) await wait(3000); }
    ok(dsp, `the bank opened a dispute (${dsp?.reason || 'none'})`);
    if (dsp) {
      const before = mailed.length;
      await event('charge.dispute.created', dsp);
      let w = userBy(DP);
      ok(w.access === 0 && w.daily_until <= Date.now(), 'dispute: lessons and Daily Mission closed');
      ok((await stripe.subscriptions.retrieve(dp.sub)).status === 'canceled', 'subscription cancelled at Stripe');
      ok(mailed.length === before, 'no email to the disputing buyer');
      await stripe.disputes.update(dsp.id, { evidence: { uncategorized_text: 'winning_evidence' }, submit: true });
      let closed;
      for (let i = 0; i < 20 && closed?.status !== 'won'; i++) { closed = await stripe.disputes.retrieve(dsp.id); if (closed.status !== 'won') await wait(3000); }
      ok(closed?.status === 'won', 'evidence sent; Stripe marks the dispute won');
      await event('charge.dispute.closed', closed);
      w = userBy(DP);
      ok(w.access === 1 && w.daily_until <= Date.now(), 'won: the lessons come back; the Daily Mission stays ended');
    }

    log('Emails captured (nothing was really sent):');
    for (const m of mailed) log('   ·', m.split('\n').slice(0, 2).join('  ').replace('[mail disabled] ', ''));
    for (const m of morning) log('   ·', `To: ${m.to}  Subject: ${m.subject}  (morning email)`);
    for (const t of reminders) log('   ·', `Renewal reminder: renews ${t.renewalDate} for ${t.renew}`);
  } catch (err) {
    fail++;
    log('  ✗ stopped:', err.message);
  } finally {
    for (const id of clocks) { try { await stripe.testHelpers.testClocks.del(id); } catch { /* already gone */ } }
    log(`Cleaned up ${clocks.length} Stripe test clock(s) and their test customers.`);
    server.close();
    try { db.close(); fs.rmSync(tmp, { recursive: true, force: true }); } catch { /* Windows may hold the file a moment */ }
    log(`\n${pass} passed, ${fail} failed`);
    process.exit(fail ? 1 : 0);
  }
})();
