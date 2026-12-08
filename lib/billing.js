// Subscription billing: $19 first payment (Protocol for life + first Daily Mission year),
// then $9/year for the Daily Mission. Everything here is idempotent, because Stripe may send
// the same event twice and the welcome page may race the webhook.
//
// The Stripe account is shared with Human Planet Media, so every handler first checks that
// the session, invoice or charge is ours (our metadata, our prices, our purchase rows).
//
// Webhook payloads arrive in the webhook endpoint's API version, which can differ from the
// SDK's, so invoices are always re-fetched from the API instead of trusted from the event.
const db = require('./db');
const config = require('./config');
const stripe = require('./stripe');
const { normEmail, findUserByEmail, findUser } = require('./auth');
const { grantFromSession, fromStripeSession } = require('./fulfill');

const COURSE_ID = 'abundance-protocol';
const PROTOCOL_KINDS = new Set(['legacy', 'first', 'gift']); // purchases that grant the lessons for life
const YEAR_MS = 365 * 864e5;

const idOf = (x) => (typeof x === 'string' ? x : x?.id) || null;
const linePrice = (l) => idOf(l.pricing?.price_details?.price) || idOf(l.price);
const grantsProtocol = (kind) => !kind || PROTOCOL_KINDS.has(kind); // NULL = rows from before kinds existed

async function loadInvoice(id) {
  return stripe.invoices.retrieve(id, { expand: ['payments'] });
}

// Record a paid invoice: create the member if needed, grant the lessons (first payment only),
// and extend the Daily Mission to the end of the year just paid for.
// Returns null when the invoice isn't one of ours.
function applyPaidInvoice(inv, { sessionId = null } = {}) {
  if (!inv || inv.status !== 'paid') return null;
  const lines = inv.lines?.data || [];
  const protocolLine = lines.find((l) => linePrice(l) === config.STRIPE_PRICE_PROTOCOL_ONCE);
  const dailyLine = lines.find((l) => linePrice(l) === config.STRIPE_PRICE_DAILY_YEARLY);
  if (!protocolLine && !dailyLine) return null;

  const paid = (inv.payments?.data || []).find((p) => p.status === 'paid') || inv.payments?.data?.[0];
  const paymentIntent = idOf(paid?.payment?.payment_intent);
  const customer = idOf(inv.customer);
  const subscription = idOf(inv.parent?.subscription_details?.subscription);
  const kind = protocolLine ? 'first' : inv.billing_reason === 'subscription_create' ? 'daily-start' : 'renewal';
  const t = Date.now();

  // No awaits from here on: check-then-write runs as one uninterrupted block.
  const existing = db.prepare('SELECT * FROM purchases WHERE stripe_invoice_id = ?').get(inv.id);
  if (existing) {
    if (sessionId && !existing.stripe_session_id) db.prepare('UPDATE purchases SET stripe_session_id = ? WHERE id = ?').run(sessionId, existing.id);
    return { user: findUser(existing.user_id), purchase: existing, created: false, kind: existing.kind };
  }

  let user = (customer && db.prepare('SELECT * FROM users WHERE stripe_customer_id = ?').get(customer)) || findUserByEmail(inv.customer_email);
  if (!user) {
    const email = normEmail(inv.customer_email);
    if (!email) throw new Error(`Invoice ${inv.id} has no email address`);
    db.prepare('INSERT INTO users (email, name, access, created_at) VALUES (?, ?, 0, ?)').run(email, inv.customer_name || null, t);
    user = findUserByEmail(email);
  }

  const periodEnd = dailyLine?.period?.end ? dailyLine.period.end * 1000 : t + YEAR_MS;
  db.prepare(`UPDATE users SET
      stripe_customer_id = COALESCE(?, stripe_customer_id),
      stripe_subscription_id = COALESCE(?, stripe_subscription_id),
      currency = COALESCE(currency, ?),
      name = COALESCE(name, ?),
      daily_until = MAX(COALESCE(daily_until, 0), ?)
    WHERE id = ?`).run(customer, subscription, inv.currency || null, inv.customer_name || null, dailyLine ? periodEnd : 0, user.id);
  // A newly paid year means the subscription is live (this also resets a member who cancelled and came back).
  if (dailyLine && subscription) db.prepare("UPDATE users SET sub_status = 'active', sub_cancel_at = NULL WHERE id = ?").run(user.id);
  if (protocolLine) db.prepare('UPDATE users SET access = 1, purchased_at = COALESCE(purchased_at, ?) WHERE id = ?').run(t, user.id);

  db.prepare(`INSERT INTO purchases (user_id, stripe_session_id, stripe_invoice_id, payment_intent, amount, currency, status, kind, created_at)
              VALUES (?, ?, ?, ?, ?, ?, 'paid', ?, ?)`)
    .run(user.id, sessionId, inv.id, paymentIntent, inv.amount_paid ?? null, inv.currency || null, kind, t);
  const purchase = db.prepare('SELECT * FROM purchases WHERE stripe_invoice_id = ?').get(inv.id);
  return { user: findUser(user.id), purchase, created: true, kind };
}

// A completed Checkout Session, from the webhook or the welcome page.
async function applyCheckoutSession(cs) {
  if (cs.metadata?.course_id !== COURSE_ID) return null; // another app's checkout on the shared account
  if (!['paid', 'no_payment_required'].includes(cs.payment_status)) return null;
  if (cs.mode === 'subscription') {
    const invoiceId = idOf(cs.invoice);
    if (!invoiceId) return null;
    return applyPaidInvoice(await loadInvoice(invoiceId), { sessionId: cs.id });
  }
  const r = grantFromSession({ ...fromStripeSession(cs), kind: 'legacy' });
  return { ...r, kind: 'legacy', purchase: db.prepare('SELECT * FROM purchases WHERE stripe_session_id = ?').get(cs.id) };
}

// Our purchase row for a payment intent, or null when the payment isn't ours (shared account history).
async function purchaseByPaymentIntent(pi) {
  if (!pi) return null;
  let p = db.prepare('SELECT * FROM purchases WHERE payment_intent = ?').get(pi);
  if (!p && stripe) {
    // Older rows may lack the payment intent: find the invoice it paid.
    const ip = (await stripe.invoicePayments.list({ payment: { type: 'payment_intent', payment_intent: pi }, limit: 1 })).data[0];
    if (ip) p = db.prepare('SELECT * FROM purchases WHERE stripe_invoice_id = ?').get(idOf(ip.invoice));
  }
  return p || null;
}

// Take back what a purchase gave: the lessons (first payment, unless another purchase still grants them)
// and the Daily Mission (ended at once), and cancel the subscription so nothing renews.
// Used for refunds and disputes. Returns false if it was already closed.
async function closePurchase(p, status) {
  if (p.status === 'refunded' || p.status === 'disputed') return false;
  const t = Date.now();
  db.prepare('UPDATE purchases SET status = ? WHERE id = ?').run(status, p.id);
  if (grantsProtocol(p.kind)) {
    const stillOwned = db.prepare("SELECT kind FROM purchases WHERE user_id = ? AND status IN ('paid', 'gift')").all(p.user_id).some((r) => grantsProtocol(r.kind));
    if (!stillOwned) db.prepare('UPDATE users SET access = 0 WHERE id = ?').run(p.user_id);
  }
  if (p.kind && p.kind !== 'legacy' && p.kind !== 'gift') {
    // A paid day counts as the member's whole local day, so end at the start of their today:
    // the change takes effect at once, not at midnight.
    const daily = require('./daily'); // loaded here: daily.js is heavier and billing loads early
    const tz = daily.getPrefs(p.user_id)?.tz || daily.DEFAULT_TZ;
    const end = Math.min(t, daily.zonedTime(tz, daily.localDate(tz, t), 0, 0));
    db.prepare('UPDATE users SET daily_until = MIN(COALESCE(daily_until, ?), ?) WHERE id = ?').run(end, end, p.user_id);
  }
  const user = findUser(p.user_id);
  if (user.stripe_subscription_id && p.kind && p.kind !== 'legacy' && stripe) {
    try {
      await stripe.subscriptions.cancel(user.stripe_subscription_id);
      db.prepare("UPDATE users SET sub_status = 'canceled', sub_cancel_at = ? WHERE id = ?").run(t, user.id);
    } catch (err) {
      if (err.code !== 'resource_missing') console.error('[billing] could not cancel subscription:', err.message);
    }
  }
  return true;
}

// A refunded charge. First payment (or the old $9): closes the lessons and the Daily Mission.
// A renewal: ends the Daily Mission only. Either way any subscription is cancelled now,
// so nobody is charged again for something they asked to have refunded.
async function applyRefund(ch) {
  if (!ch.refunded) return null; // partial refunds change nothing
  const p = await purchaseByPaymentIntent(idOf(ch.payment_intent));
  if (!p) return null; // not ours
  if (p.status === 'refunded') return { user: findUser(p.user_id), purchase: p, changed: false };
  const changed = await closePurchase(p, 'refunded');
  if (!changed) db.prepare("UPDATE purchases SET status = 'refunded' WHERE id = ?").run(p.id); // refunded after a dispute: record it, nothing else to undo
  return { user: findUser(p.user_id), purchase: p, changed };
}

// A buyer disputed a charge with their bank. Treated like a refund (the money is held by the bank),
// but with no email: the conversation now happens through the dispute.
async function applyDispute(dispute) {
  const p = await purchaseByPaymentIntent(idOf(dispute.payment_intent));
  if (!p) return null;
  const changed = await closePurchase(p, 'disputed');
  if (changed) console.warn(`[billing] purchase ${p.id} disputed (${dispute.reason}): access closed and subscription cancelled. Respond in the Stripe Dashboard.`);
  return { user: findUser(p.user_id), purchase: p, changed };
}

// The dispute ended. Won: the money is ours again, so the lessons come back (a first payment).
// The Daily Mission stays ended, because its subscription was cancelled; the member can restart it.
function applyDisputeClosed(dispute) {
  const p = db.prepare("SELECT * FROM purchases WHERE payment_intent = ? AND status = 'disputed'").get(idOf(dispute.payment_intent));
  if (!p || dispute.status !== 'won') return null;
  db.prepare("UPDATE purchases SET status = 'paid' WHERE id = ?").run(p.id);
  if (grantsProtocol(p.kind)) db.prepare('UPDATE users SET access = 1 WHERE id = ?').run(p.user_id);
  console.warn(`[billing] dispute won for purchase ${p.id}: lessons reopened.`);
  return { user: findUser(p.user_id), purchase: p, changed: true };
}

// Stripe's early warning that a card was used without its owner's permission. Refunding now is
// cheaper than a dispute (no fee) and the refund webhook then closes access as usual.
async function applyEarlyFraudWarning(efw) {
  if (!efw.actionable || !stripe) return null;
  const p = await purchaseByPaymentIntent(idOf(efw.payment_intent));
  if (!p || p.status !== 'paid') return null;
  try {
    await stripe.refunds.create({ payment_intent: idOf(efw.payment_intent), reason: 'fraudulent', metadata: { course_id: COURSE_ID, early_fraud_warning: efw.id } });
    console.warn(`[billing] early fraud warning on purchase ${p.id}: refunded.`);
  } catch (err) {
    if (err.code !== 'charge_already_refunded') throw err;
  }
  return { purchase: p, refunded: true };
}

// Keep our copy of the subscription's state (renewing, cancelling, ended) in step with Stripe.
function applySubscription(sub) {
  const user = db.prepare('SELECT * FROM users WHERE stripe_subscription_id = ?').get(sub.id);
  if (!user) return null;
  const itemEnd = sub.items?.data?.[0]?.current_period_end;
  const cancelAt = sub.status === 'canceled' ? (sub.ended_at || sub.canceled_at)
    : sub.cancel_at || (sub.cancel_at_period_end ? itemEnd : null);
  db.prepare('UPDATE users SET sub_status = ?, sub_cancel_at = ? WHERE id = ?').run(sub.status, cancelAt ? cancelAt * 1000 : null, user.id);
  return findUser(user.id);
}

// The Daily Mission's state for the account page (and, later, the Today screen).
function dailyState(user, now = Date.now()) {
  const until = user.daily_until || 0;
  if (!until) return { state: 'none' };
  if (until <= now) return { state: 'ended', until };
  if (until - now > 50 * 365 * 864e5) return { state: 'lifetime', until }; // given for life by hand (/admin/grant)
  const renewing = user.stripe_subscription_id && user.sub_status !== 'canceled' && !user.sub_cancel_at;
  return { state: renewing ? 'renewing' : 'ending', until };
}

// Development checkout (DEV_FAKE_CHECKOUT): the same records a real $19 purchase leaves.
function grantDev({ email, name, currency }) {
  const id = `dev_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
  return applyPaidInvoice({
    id: `in_${id}`, status: 'paid', customer: null, customer_email: email, customer_name: name, currency,
    amount_paid: config.PRICE_FIRST_CENTS, billing_reason: 'subscription_create',
    parent: { subscription_details: { subscription: `sub_${id}` } },
    payments: { data: [{ status: 'paid', payment: { payment_intent: `pi_${id}` } }] },
    lines: { data: [
      { pricing: { price_details: { price: config.STRIPE_PRICE_PROTOCOL_ONCE } } },
      { pricing: { price_details: { price: config.STRIPE_PRICE_DAILY_YEARLY } }, period: { end: Math.floor((Date.now() + YEAR_MS) / 1000) } },
    ] },
  }, { sessionId: `cs_dev_${id}` });
}

module.exports = { COURSE_ID, applyPaidInvoice, applyCheckoutSession, applyRefund, applyDispute, applyDisputeClosed, applyEarlyFraudWarning, applySubscription, dailyState, grantDev, loadInvoice, grantsProtocol };
