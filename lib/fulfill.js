// The original one-time purchase ($9, Checkout mode 'payment') and admin gifts.
// Subscription purchases ($19, then $9/year) live in billing.js. Refunds for both are in billing.js.
// Every function here is idempotent: the webhook and the welcome page may both call it.
const db = require('./db');
const { normEmail, findUserByEmail, findUser } = require('./auth');

function grantFromSession(s) {
  const email = normEmail(s.email);
  if (!email) throw new Error('Checkout session has no email address');
  const existing = db.prepare('SELECT * FROM purchases WHERE stripe_session_id = ?').get(s.id);
  if (existing) return { user: findUser(existing.user_id), created: false };

  let user = findUserByEmail(email);
  const t = Date.now();
  if (!user) {
    db.prepare('INSERT INTO users (email, name, access, created_at, purchased_at) VALUES (?, ?, 1, ?, ?)')
      .run(email, s.name || null, t, t);
    user = findUserByEmail(email);
  } else {
    db.prepare('UPDATE users SET access = 1, purchased_at = COALESCE(purchased_at, ?), name = COALESCE(name, ?) WHERE id = ?')
      .run(t, s.name || null, user.id);
    user = findUser(user.id);
  }
  // Gifts (admin) also include a year of the Daily Mission, the same as a $19 purchase.
  if (s.dailyYear) db.prepare('UPDATE users SET daily_until = MAX(COALESCE(daily_until, 0), ?) WHERE id = ?').run(t + 365 * 864e5, user.id);
  db.prepare(`INSERT INTO purchases (user_id, stripe_session_id, payment_intent, amount, currency, status, kind, created_at)
              VALUES (?, ?, ?, ?, ?, ?, ?, ?)`)
    .run(user.id, s.id, s.payment_intent || null, s.amount_total ?? null, s.currency || null, s.status || 'paid', s.kind || 'legacy', t);
  return { user: findUser(user.id), created: true };
}

function purchaseBySession(sessionId) {
  return db.prepare('SELECT * FROM purchases WHERE stripe_session_id = ?').get(sessionId);
}

// Normalise a Stripe Checkout Session object into the fields we store.
function fromStripeSession(cs) {
  return {
    id: cs.id,
    email: cs.customer_details?.email || cs.customer_email,
    name: cs.customer_details?.name || null,
    payment_intent: typeof cs.payment_intent === 'string' ? cs.payment_intent : cs.payment_intent?.id,
    amount_total: cs.amount_total,
    currency: cs.currency,
  };
}

module.exports = { grantFromSession, purchaseBySession, fromStripeSession };
