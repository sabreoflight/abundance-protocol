#!/usr/bin/env node
// Creates (or finds) the Stripe products, prices and Customer Portal settings for the
// $19-then-$9/year pricing. Safe to run more than once: everything is found by lookup key
// or metadata before anything is created. Uses STRIPE_SECRET_KEY from .env.
//
//   node tools/stripe_setup.js            show what exists, create what's missing
//
// Prices: USD by default with a CAD option at the same numbers (Kennon, 2026-11-30:
// "Can for Can, US for US", same rate). The server picks the currency per visitor.
const config = require('../lib/config');
if (!config.STRIPE_SECRET_KEY) { console.error('STRIPE_SECRET_KEY is not set in .env'); process.exit(1); }
const stripe = require('stripe')(config.STRIPE_SECRET_KEY);
const live = config.STRIPE_SECRET_KEY.startsWith('sk_live_') || config.STRIPE_SECRET_KEY.startsWith('rk_live_');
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

async function findOrCreatePrice(it) {
  const found = (await stripe.prices.list({ lookup_keys: [it.lookup], active: true, expand: ['data.product', 'data.currency_options'] })).data[0];
  if (found) return { price: found, made: false };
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

(async () => {
  console.log(`Stripe ${live ? 'LIVE' : 'test'} mode\n`);
  const lines = [];
  for (const it of ITEMS) {
    const { price, made } = await findOrCreatePrice(it);
    const cad = price.currency_options?.cad?.unit_amount;
    console.log(`${made ? 'created' : 'exists '}  ${it.lookup}: ${price.id}  US$${price.unit_amount / 100}${cad != null ? ` / CA$${cad / 100}` : ''}${price.recurring ? ` per ${price.recurring.interval}` : ' one-time'}`);
    lines.push(`${it.env}=${price.id}`);
  }
  const { portal, made } = await findOrCreatePortal();
  console.log(`${made ? 'created' : 'exists '}  customer portal: ${portal.id}`);
  lines.push(`STRIPE_PORTAL_CONFIG=${portal.id}`);
  console.log(`\nPut these in .env${live ? ' and on Render' : ''}:\n${lines.join('\n')}`);
})().catch((e) => { console.error(e.message); process.exit(1); });
