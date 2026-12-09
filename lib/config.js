// Central configuration, read once from the environment (see .env.example).
const path = require('path');
const fs = require('fs');

// Minimal .env loader so the app runs with `npm start` and no extra packages.
const envFile = path.join(__dirname, '..', '.env');
if (fs.existsSync(envFile)) {
  for (const line of fs.readFileSync(envFile, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
  }
}

const env = process.env;
const PROD = env.NODE_ENV === 'production';
const config = {
  PROD,
  PORT: Number(env.PORT || 3000),
  SITE_URL: (env.SITE_URL || 'http://localhost:3000').replace(/\/$/, ''),
  SESSION_SECRET: env.SESSION_SECRET || '',
  STRIPE_SECRET_KEY: env.STRIPE_SECRET_KEY || '',
  STRIPE_WEBHOOK_SECRET: env.STRIPE_WEBHOOK_SECRET || '',
  STRIPE_PRICE_ID: env.STRIPE_PRICE_ID || '', // legacy: the old $9 one-time price
  // New pricing: $10 one-time (Protocol for life) + $9/year (Daily Mission) = $19 first, then $9/year.
  STRIPE_PRICE_PROTOCOL_ONCE: env.STRIPE_PRICE_PROTOCOL_ONCE || '',
  STRIPE_PRICE_DAILY_YEARLY: env.STRIPE_PRICE_DAILY_YEARLY || '',
  STRIPE_PORTAL_CONFIG: env.STRIPE_PORTAL_CONFIG || '',
  STRIPE_REQUIRE_TOS: env.STRIPE_REQUIRE_TOS === '1',
  PRICE_LABEL: env.PRICE_LABEL || '$9', // legacy one-time label
  // Display amounts for the new pricing (same numbers in CAD and USD). Must match the Stripe prices.
  PRICE_FIRST_CENTS: Number(env.PRICE_FIRST_CENTS || 1900),
  PRICE_RENEW_CENTS: Number(env.PRICE_RENEW_CENTS || 900),
  // Launch switch. Until SALES_OPEN=1, the sales page shows "Opening soon" with no price and checkout is off.
  SALES_OPEN: env.SALES_OPEN === '1',
  SUPPORT_EMAIL: env.SUPPORT_EMAIL || 'support@example.com',
  // Postal mailing address for CASL: shown in every consent request and every commercial email. Required before launch.
  // Meditation media in Cloudflare R2 via the ma-media Worker (media-worker/). Unset: served from content/meditations.
  MEDIA_URL: (env.MEDIA_URL || '').replace(/\/$/, ''),
  // The 15-second ad that plays before the free meditations (its own file, never part of a meditation).
  // Empty turns it off. PREROLL_SKIP_AFTER: seconds before a "Skip ad" button shows; 0 = no skip (the default).
  PREROLL_SRC: env.PREROLL_SRC ?? '/media/preroll-v07.mp4',
  PREROLL_SKIP_AFTER: Number(env.PREROLL_SKIP_AFTER || 0),
  // The ad's close, so the player knows what to make clickable: 'pill' (B, approved 2026-12-08: the big gold button)
  // or 'split' (A: the gold lower half, preroll-v04).
  PREROLL_CARD: env.PREROLL_CARD === 'split' ? 'split' : 'pill',
  MEDIA_SIGNING_KEY: env.MEDIA_SIGNING_KEY || '',
  // Optional: a copy of every meditation sign-up email (link + follow-ups) to this address. Off by default.
  MAIL_COPY_TO: env.MAIL_COPY_TO || '',
  // A short "New sale" email to the owner the moment someone buys (first purchase only). Empty value turns it off.
  SALE_NOTIFY_TO: env.SALE_NOTIFY_TO ?? 'humanplanet@gmail.com',
  MAIL_ADDRESS: env.MAIL_ADDRESS || 'P.O. Box 28, Mattawa, ON P0H 1V0',
  SMTP_URL: env.SMTP_URL || '',
  // Or the same as separate settings (no URL-encoding of the password needed), e.g. SMTP2GO:
  // SMTP_HOST=mail.smtp2go.com SMTP_PORT=2525 SMTP_USER=... SMTP_PASS=...
  SMTP_HOST: env.SMTP_HOST || '',
  SMTP_PORT: Number(env.SMTP_PORT || 587),
  SMTP_USER: env.SMTP_USER || '',
  SMTP_PASS: env.SMTP_PASS || '',
  MAIL_FROM: env.MAIL_FROM || 'Mission Abundance <hello@example.com>',
  DKIM_DOMAIN: env.DKIM_DOMAIN || '',
  DKIM_SELECTOR: env.DKIM_SELECTOR || 'ct',
  DKIM_PRIVATE_KEY_PATH: env.DKIM_PRIVATE_KEY_PATH || '',
  // The private traffic page (/admin/traffic) asks for this password; unset, the page doesn't exist.
  ADMIN_PASSWORD: env.ADMIN_PASSWORD || '',
  // Google Tag Manager container (runs GA4). On the live site only, so tests and local runs don't count as visits;
  // set GTM_ID to override, or GTM_ID=off to turn it off.
  GTM_ID: env.GTM_ID === 'off' ? '' : env.GTM_ID || (PROD ? 'GTM-WK6Q83GX' : ''),
  DEV_FAKE_CHECKOUT: env.DEV_FAKE_CHECKOUT === '1' && !PROD,
  DATA_DIR: env.DATA_DIR || path.join(__dirname, '..', 'data'),
  CONTENT_DIR: env.CONTENT_DIR || path.join(__dirname, '..', 'content'),
};
config.SECURE_COOKIES = config.SITE_URL.startsWith('https://');
config.MEDITATIONS_DIR = env.MEDITATIONS_DIR || path.join(config.CONTENT_DIR, 'meditations');
config.DAILY_CONTENT_DIR = env.DAILY_CONTENT_DIR || path.join(config.CONTENT_DIR, 'daily');
// Safety cap on Daily Mission emails per 24 hours. SMTP2GO's free plan allows 200 a day across ALL of
// Kennon's domains (and 1,000 a month), so this stops well short of it. Raise it on a paid plan.
config.DAILY_EMAIL_CAP = Number(env.DAILY_EMAIL_CAP || 150);
// Subscription pricing switches on only when both new prices are set; until then the site sells the old way.
config.SUBSCRIPTIONS = Boolean(config.STRIPE_PRICE_PROTOCOL_ONCE && config.STRIPE_PRICE_DAILY_YEARLY);

// Refuse to start production without the essentials, so nothing ships half-configured.
if (PROD) {
  const missing = ['SITE_URL', 'SESSION_SECRET', 'STRIPE_SECRET_KEY', 'STRIPE_WEBHOOK_SECRET', 'SUPPORT_EMAIL']
    .filter((k) => !env[k]);
  if (!config.SUBSCRIPTIONS && !config.STRIPE_PRICE_ID) missing.push('STRIPE_PRICE_ID (or STRIPE_PRICE_PROTOCOL_ONCE + STRIPE_PRICE_DAILY_YEARLY)');
  if (missing.length) {
    console.error(`Missing required settings for production: ${missing.join(', ')}. See .env.example.`);
    process.exit(1);
  }
  if (config.SESSION_SECRET.length < 32) {
    console.error('SESSION_SECRET must be at least 32 characters. Generate one with: openssl rand -hex 32');
    process.exit(1);
  }
}
module.exports = config;
