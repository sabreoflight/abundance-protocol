#!/usr/bin/env node
// Creates (or finds) the Stripe products, prices, Customer Portal settings and (optionally) the
// webhook endpoint for the $19-then-$9/year pricing. Safe to run more than once: everything is
// found by lookup key or metadata before anything is created.
//
//   node tools/stripe_setup.js
//       uses STRIPE_SECRET_KEY from .env (test mode) and prints the ids to put in .env
//   node tools/stripe_setup.js --env .env.live --account acct_... --webhook https://missionabundance.ca/stripe/webhook
//       uses the key in .env.live, refuses unless the key belongs to that account, creates the webhook
//       endpoint, and writes the ids and the webhook signing secret into .env.live (the secret is never printed)
//   add --look to only report what exists and what would change, without changing anything
//
// Prices: USD by default with a CAD option at the same numbers (Kennon, 2026-11-30:
// "Can for Can, US for US", same rate). The server picks the currency per visitor.
const fs = require('fs');
const envFile = require('./env_file');

const arg = (name) => { const i = process.argv.indexOf(name); return i > -1 ? process.argv[i + 1] : null; };
const ENV_FILE = arg('--env');
const DRY = process.argv.includes('--look'); // only report what exists; change nothing
if (ENV_FILE) Object.assign(process.env, envFile.read(ENV_FILE)); // before config reads .env, so these win
const config = require('../lib/config');
// STRIPE_SETUP_KEY (in .env.live) is a restricted key used only here, on this PC: Products, Prices,
// Customer portal and Webhook endpoints, all Write. The site's own key never needs those.
const KEY = process.env.STRIPE_SETUP_KEY || config.STRIPE_SECRET_KEY;
if (!KEY) { console.error(`Neither STRIPE_SETUP_KEY nor STRIPE_SECRET_KEY is set in ${ENV_FILE || '.env'}`); process.exit(1); }
const stripe = require('stripe')(KEY);
const live = /^[sr]k_live_/.test(KEY);
const SITE = config.PROD ? config.SITE_URL : 'https://missionabundance.ca';

const ITEMS = [
  {
    lookup: 'ma_protocol_once', env: 'STRIPE_PRICE_PROTOCOL_ONCE', amount: 1000,
    product: { name: 'The Abundance Protocol · lessons for life', description: 'Eight video lessons and worksheets, yours for life.', metadata: { course_id: 'abundance-protocol', grants: 'protocol' } },
  },
  {
    lookup: 'ma_daily_yearly', env: 'STRIPE_PRICE_DAILY_YEARLY', amount: 900, recurring: { interval: 'year' },
    product: { name: 'The Daily Mission', description: 'A fresh page every morning, with a short morning email. Renews yearly. Cancel anytime.', metadata: { course_id: 'abundance-protocol', grants: 'daily' } },
  },
];

// Every event the server's webhook handler acts on (server.js), and nothing else.
const EVENTS = ['checkout.session.completed', 'checkout.session.async_payment_succeeded', 'invoice.paid',
  'customer.subscription.updated', 'customer.subscription.deleted', 'charge.refunded',
  'charge.dispute.created', 'charge.dispute.closed', 'radar.early_fraud_warning.created'];

// A price copied from the sandbox with the Dashboard's "Copy to live mode" may lack our lookup key.
// Find it by product (our metadata, or the same name) and amount, so we adopt it rather than duplicate it.
async function findCopiedPrice(it) {
  const products = (await stripe.products.list({ active: true, limit: 100 })).data
    .filter((p) => p.metadata?.grants === it.product.metadata.grants || p.name === it.product.name);
  for (const product of products) {
    const prices = (await stripe.prices.list({ product: product.id, active: true, limit: 100, expand: ['data.currency_options'] })).data;
    const match = prices.find((p) => p.unit_amount === it.amount && p.currency === 'usd'
      && (it.recurring ? p.recurring?.interval === it.recurring.interval : !p.recurring));
    if (match) return { price: match, product };
  }
  return null;
}

async function findOrCreatePrice(it) {
  const found = (await stripe.prices.list({ lookup_keys: [it.lookup], active: true, expand: ['data.product', 'data.currency_options'] })).data[0];
  if (found) return { price: found, made: false };
  const copied = await findCopiedPrice(it);
  if (copied) {
    const hasCad = copied.price.currency_options?.cad?.unit_amount === it.amount;
    if (DRY) return { price: copied.price, made: false, note: `copied price found; would add lookup key${hasCad ? '' : ' and the CA$ option'}` };
    const price = await stripe.prices.update(copied.price.id, {
      lookup_key: it.lookup, metadata: it.product.metadata,
      ...(hasCad ? {} : { currency_options: { cad: { unit_amount: it.amount } } }),
      expand: ['currency_options'],
    });
    if (!copied.product.metadata?.grants) await stripe.products.update(copied.product.id, { metadata: it.product.metadata });
    return { price, made: false, note: `adopted the copied price (added lookup key${hasCad ? '' : ' and CA$ option'})` };
  }
  if (DRY) return { price: null, made: false, note: 'missing; would create' };
  const product = await stripe.products.create(it.product);
  const price = await stripe.prices.create({
    product: product.id, currency: 'usd', unit_amount: it.amount, lookup_key: it.lookup,
    currency_options: { cad: { unit_amount: it.amount } },
    ...(it.recurring ? { recurring: it.recurring } : {}),
    metadata: it.product.metadata,
    expand: ['currency_options'], // so the printout shows the CA$ amount too
  });
  return { price, made: true };
}

async function findOrCreatePortal() {
  const list = await stripe.billingPortal.configurations.list({ active: true, limit: 100 });
  const found = list.data.find((c) => c.metadata && c.metadata.app === 'mission-abundance');
  if (found) return { portal: found, made: false };
  if (DRY) return { portal: null, made: false };
  const portal = await stripe.billingPortal.configurations.create({
    name: 'Mission Abundance',
    business_profile: { headline: 'Mission Abundance: manage your Daily Mission', terms_of_service_url: `${SITE}/terms`, privacy_policy_url: `${SITE}/terms` },
    default_return_url: `${SITE}/account`,
    features: {
      payment_method_update: { enabled: true },
      invoice_history: { enabled: true },
      customer_update: { enabled: true, allowed_updates: ['email', 'name'] },
      subscription_cancel: { enabled: true, mode: 'at_period_end', cancellation_reason: { enabled: true, options: ['too_expensive', 'unused', 'other'] } },
    },
    metadata: { app: 'mission-abundance' },
  });
  return { portal, made: true };
}

async function findOrCreateWebhook(url) {
  const list = await stripe.webhookEndpoints.list({ limit: 100 });
  const found = list.data.find((w) => w.url === url && w.metadata?.app === 'mission-abundance');
  if (found) {
    const missing = EVENTS.filter((e) => !found.enabled_events.includes(e));
    if (missing.length || found.status !== 'enabled') await stripe.webhookEndpoints.update(found.id, { enabled_events: EVENTS, disabled: false });
    return { hook: found, made: false, added: missing.length };
  }
  if (DRY) return { hook: null, made: false, added: 0 };
  const hook = await stripe.webhookEndpoints.create({ url, enabled_events: EVENTS, description: 'Mission Abundance site', metadata: { app: 'mission-abundance' } });
  return { hook, made: true, added: 0 };
}

(async () => {
  const expect = arg('--account');
  if (live && !expect) { console.error('Refusing a live key without --account acct_... (so it can only run on the intended account).'); process.exit(1); }
  let acctId = null, acctName = '';
  try {
    const acct = await stripe.accounts.retrieve();
    acctId = acct.id; acctName = acct.settings?.dashboard?.display_name || acct.business_profile?.name || '';
  } catch {
    // A restricted key may not be allowed to read the account. Price ids carry the last 10 characters
    // of the account id (price_1UhzNd7PUMSX96Fa… on acct_1UhzA57PUMSX96Fa), so check an existing price.
    const price = (await stripe.prices.list({ limit: 1 })).data[0];
    if (expect && price && price.id.includes(expect.slice(-10))) acctId = expect;
    else if (expect) { console.error(`Refusing: can't confirm this key belongs to ${expect} (no account access and no matching price).`); process.exit(1); }
  }
  console.log(`Stripe ${live ? 'LIVE' : 'test'} mode · account ${acctId || 'unknown'}${acctName ? ` (${acctName})` : ''}\n`);
  if (expect && acctId !== expect) { console.error(`Refusing: this key belongs to ${acctId}, not ${expect}.`); process.exit(1); }

  if (DRY) console.log('Look only: nothing will be changed.\n');
  const out = {};
  for (const it of ITEMS) {
    const { price, made, note } = await findOrCreatePrice(it);
    if (!price) { console.log(`missing  ${it.lookup}: ${note}`); continue; }
    const cad = price.currency_options?.cad?.unit_amount;
    console.log(`${made ? 'created' : 'exists '}  ${it.lookup}: ${price.id}  US$${price.unit_amount / 100}${cad != null ? ` / CA$${cad / 100}` : ''}${price.recurring ? ` per ${price.recurring.interval}` : ' one-time'}${note ? `  (${note})` : ''}`);
    out[it.env] = price.id;
  }
  const { portal, made } = await findOrCreatePortal();
  console.log(portal ? `${made ? 'created' : 'exists '}  customer portal: ${portal.id}` : 'missing  customer portal: would create');
  if (portal) out.STRIPE_PORTAL_CONFIG = portal.id;

  const url = arg('--webhook');
  let secret = null;
  if (url) {
    const w = await findOrCreateWebhook(url);
    if (!w.hook) console.log(`missing  webhook -> ${url}: would create (${EVENTS.length} events)`);
    else console.log(`${w.made ? 'created' : 'exists '}  webhook: ${w.hook.id} -> ${url} (${EVENTS.length} events${w.added ? `, ${w.added} added` : ''})`);
    if (w.made) secret = w.hook.secret;
    else if (w.hook) console.log('         Its signing secret is only shown once, at creation. If it was lost, reveal it in the Dashboard.');
  }

  if (DRY) return;
  if (ENV_FILE) {
    envFile.upsert(ENV_FILE, { ...out, ...(secret ? { STRIPE_WEBHOOK_SECRET: secret } : {}) });
    console.log(`\nSaved to ${ENV_FILE}: ${Object.keys(out).join(', ')}${secret ? ', STRIPE_WEBHOOK_SECRET (not shown)' : ''}`);
  } else {
    console.log(`\nPut these in .env${live ? ' and on Render' : ''}:\n${Object.entries(out).map(([k, v]) => `${k}=${v}`).join('\n')}`);
  }
})().catch((e) => { console.error(e.message); process.exit(1); });
