#!/usr/bin/env node
// Checks that a Stripe key can make every call the site makes, and nothing is missing.
//   node tools/check_key.js --env .env.live [--account acct_...]
// Uses only harmless calls: lookups of ids that don't exist (Stripe checks permission before
// existence, so "No such ..." means the permission is there), plus one Checkout Session that is
// expired straight away. Nothing is charged, and the key itself is never printed.
const envFile = require('./env_file');

const arg = (name) => { const i = process.argv.indexOf(name); return i > -1 ? process.argv[i + 1] : null; };
const ENV_FILE = arg('--env') || '.env';
const env = { ...envFile.read(ENV_FILE) };
const key = env.STRIPE_SECRET_KEY || '';
if (!key) { console.error(`No STRIPE_SECRET_KEY in ${ENV_FILE}`); process.exit(1); }
const stripe = require('stripe')(key);
const kind = key.startsWith('rk_') ? 'restricted' : key.startsWith('sk_') ? 'secret (full access)' : 'unknown';
const mode = /_live_/.test(key) ? 'LIVE' : 'test';

const NOPE = { invoice: 'in_check_key_nope', sub: 'sub_check_key_nope', cus: 'cus_check_key_nope', pi: 'pi_check_key_nope' };
const permissionProblem = (e) => e?.type === 'StripePermissionError' || e?.statusCode === 403 || /permission/i.test(e?.message || '');

(async () => {
  console.log(`Key in ${ENV_FILE}: ${mode}, ${kind}`);
  let acct = null;
  try { acct = await stripe.accounts.retrieve(); } catch { /* restricted keys may not read the account */ }
  if (acct) console.log(`Account: ${acct.id} (${acct.settings?.dashboard?.display_name || acct.business_profile?.name || 'no name'})`);
  if (arg('--account') && acct && acct.id !== arg('--account')) { console.log(`✗ This key belongs to ${acct.id}, not ${arg('--account')}.`); process.exit(1); }

  const checks = [
    ['Checkout Sessions: write (the Buy button)', async () => {
      if (!env.STRIPE_PRICE_DAILY_YEARLY) return 'skip'; // needs the live price, which the setup creates
      const cs = await stripe.checkout.sessions.create({ mode: 'subscription', line_items: [{ price: env.STRIPE_PRICE_DAILY_YEARLY, quantity: 1 }],
        success_url: 'https://missionabundance.ca/welcome', cancel_url: 'https://missionabundance.ca/', metadata: { course_id: 'abundance-protocol', check_key: '1' } });
      await stripe.checkout.sessions.retrieve(cs.id);
      await stripe.checkout.sessions.expire(cs.id);
    }],
    ['Invoices: read (payments and renewals)', () => stripe.invoices.retrieve(NOPE.invoice, { expand: ['payments'] })],
    ['Invoice payments: read (matching refunds to purchases)', () => stripe.invoicePayments.list({ payment: { type: 'payment_intent', payment_intent: NOPE.pi }, limit: 1 })],
    ['Subscriptions: write (cancel after a refund or dispute)', () => stripe.subscriptions.cancel(NOPE.sub)],
    ['Customer portal: write (Manage billing)', () => stripe.billingPortal.sessions.create({ customer: NOPE.cus, return_url: 'https://missionabundance.ca/account', ...(env.STRIPE_PORTAL_CONFIG ? { configuration: env.STRIPE_PORTAL_CONFIG } : {}) })],
    ['Refunds: write (automatic refund on a fraud warning)', () => stripe.refunds.create({ payment_intent: NOPE.pi })],
  ];
  // With --setup, also check what the one-time setup needs (same harmless "No such ..." method).
  if (process.argv.includes('--setup')) checks.push(
    ['Products: write (setup)', () => stripe.products.update('prod_check_key_nope', { metadata: { check: '1' } })],
    ['Prices: write (setup)', () => stripe.prices.update('price_check_key_nope', { metadata: { check: '1' } })],
    ['Customer portal: write (setup)', () => stripe.billingPortal.configurations.update('bpc_check_key_nope', { metadata: { check: '1' } })],
    ['Webhook Endpoints: write (setup)', () => stripe.webhookEndpoints.update('we_check_key_nope', { metadata: { check: '1' } })],
  );
  let missing = 0;
  for (const [label, fn] of checks) {
    try { const r = await fn(); console.log(r === 'skip' ? `  · ${label}: checked after the setup run` : `  ✓ ${label}`); }
    catch (e) {
      if (permissionProblem(e)) { missing++; console.log(`  ✗ ${label}: permission missing`); }
      else if (e.code === 'resource_missing' || /No such/i.test(e.message)) console.log(`  ✓ ${label}`);
      else { missing++; console.log(`  ✗ ${label}: ${e.message}`); }
    }
  }
  console.log(missing ? `\n${missing} problem(s). Add the missing permissions to the key and run this again.` : '\nAll good: this key can do everything the site needs.');
  if (!missing && kind.startsWith('secret') && mode === 'LIVE') console.log('Works, but for the live site use a restricted key with just the permissions above.');
  process.exit(missing ? 1 : 0);
})();
