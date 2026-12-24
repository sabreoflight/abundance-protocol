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
// Daily Mission test content: 2 entries per theme, 1 reserve, plus two entries that must be rejected.
const dailyDir = path.join(tmp, 'daily');
fs.mkdirSync(dailyDir);
const entry = (id, extra = '') => `## ${id}\nquote: Quote ${id}.\nsource: test-src\nwhere: Chapter 1\nchecked: test\nreflection: Reflection ${id}.\nmission: Mission ${id}.\nprompt: Prompt ${id}?\n${extra}\n`;
fs.writeFileSync(path.join(dailyDir, 'sources.md'), '## test-src\nauthor: Test Author\nwork: Test Work\nyear: 1900\nuse: quote\n\n## modern\nauthor: Modern Voice\nwork: Book\nyear: 2020\nuse: ideas\n');
for (const t of ['vision', 'gratitude', 'release', 'work', 'give', 'unhurried', 'lookback']) {
  fs.writeFileSync(path.join(dailyDir, `${t}.md`), `# ${t}\n\n${entry(`${t}-001`)}${entry(`${t}-002`)}`);
}
fs.appendFileSync(path.join(dailyDir, 'vision.md'), '\n## vision-bad1\nquote: Not allowed.\nsource: modern\nchecked: x\nmission: m\n\n## vision-bad2\nquote: Unchecked.\nsource: test-src\nmission: m\n');
fs.writeFileSync(path.join(dailyDir, 'reserve.md'), '## reserve-001\nquote: Reserve quote.\nsource: test-src\nchecked: test\nmission: Reserve mission.\n');
Object.assign(process.env, {
  NODE_ENV: 'test', DATA_DIR: tmp, DAILY_CONTENT_DIR: dailyDir, PORT: '0', SITE_URL: 'http://127.0.0.1', DEV_FAKE_CHECKOUT: '1',
  STRIPE_SECRET_KEY: 'sk_test_dummy', STRIPE_WEBHOOK_SECRET: 'whsec_test_local', STRIPE_PRICE_ID: 'price_test', SALES_OPEN: '1',
  // Set explicitly (even to '') so values in a local .env can't leak into the test.
  STRIPE_PRICE_PROTOCOL_ONCE: LEGACY ? '' : ONCE, STRIPE_PRICE_DAILY_YEARLY: LEGACY ? '' : DAILY, STRIPE_PORTAL_CONFIG: '', SMTP_URL: '', SMTP_HOST: '', MAIL_COPY_TO: '', SALE_NOTIFY_TO: 'owner@example.com',
});
// Keep the "[mail disabled]" printouts out of the test output, but remember what was sent.
const sent = [];
const log = console.log;
const warned = [];
console.warn = (...a) => { const s = a.join(' '); if (s.startsWith('[daily')) warned.push(s); else log(...a); };
console.log = (...a) => { const s = a.join(' '); if (s.startsWith('[mail disabled]')) sent.push(s); else if (!s.startsWith('DEV_FAKE_CHECKOUT')) log(...a); };

const app = require('../server');
const config = require('../lib/config');
const db = require('../lib/db');
const stripeApp = require('../lib/stripe');
const stripe = require('stripe')('sk_test_dummy');

// ---- Local stand-ins for the Stripe API calls the app makes ----
const fake = { invoices: {}, created: [], canceled: [], portal: [], refunds: [] };
stripeApp.invoices.retrieve = async (id) => { if (!fake.invoices[id]) throw Object.assign(new Error('No such invoice'), { code: 'resource_missing' }); return fake.invoices[id]; };
stripeApp.invoicePayments.list = async () => ({ data: [] });
stripeApp.subscriptions.cancel = async (id) => { fake.canceled.push(id); return { id, status: 'canceled' }; };
stripeApp.checkout.sessions.create = async (params) => { fake.created.push(params); return { id: 'cs_test_fake', url: 'https://checkout.stripe.test/pay' }; };
stripeApp.refunds.create = async (params) => { fake.refunds.push(params); return { id: 're_fake', status: 'succeeded' }; };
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
  let r = await req('/'); const home = await r.text(); const hiw = await (await req('/how-it-works')).text(); ok(r.status === 200 && home.includes(LEGACY ? 'Abundance is a practice' : 'Phone in hand. <em>Already behind.</em>'), 'sales page renders');
  ok(home.includes('property="og:image"') && home.includes('twitter:card'), 'social share tags present');
  ok(!/poster="\//.test(home), 'video posters use base-path-safe relative URLs');
  if (LEGACY) {
    ok(home.includes('Begin the Protocol — $9') && home.includes('One payment · Lifetime access'), 'legacy price shown ($9, one payment)');
    ok(!home.includes('$19') && !home.includes('Daily Mission'), 'no new pricing copy in legacy mode');
  } else {
    // The homepage is video first (2026-12-10); the full page moved to /how-it-works.
    ok(home.includes('Begin · $19') && home.includes('$19 USD to begin</strong>, then $9 USD a year') && home.includes('about 7 days before each renewal'), 'homepage: one Begin · $19 button in the offer card, renewal disclosed beside it');
    ok(home.indexOf('action="/checkout"') > home.indexOf('id="price"') && home.includes('data-ev="hero-to-price"') && home.includes('data-ev="lesson-to-price"') && home.indexOf('data-ev="lesson-to-price"') > home.indexOf('preview-lesson-2-v2.mp4') && home.includes('data-ev="nav-free-lesson"') && !home.includes('data-ev="nav-begin"'), 'homepage: no checkout before the offer; the top menu offers the free lesson, not the price');
    ok(!home.includes('home-film-') && home.includes('id="free-lesson"') && home.includes('preview-lesson-2-v2.mp4') && /class="vp p-choosing-abundance/.test(home) && home.includes('data-after="free-lesson"'), 'homepage: no film; the full free Lesson 2 plays on the page, tracked; the phone bar waits for it');
    for (const f of ['/media/home-film-v-v2.mp4', '/media/home-film-h-v2.mp4']) { r = await req(f, { headers: { range: 'bytes=0-99' } }); ok(r.status === 206, `film is public: ${f}`); }
    ok(home.includes('data-ev="hero-free-lesson"') && home.includes('data-ev="close-free-lesson"') && home.includes('Willpower gets spent. Practice gets kept.') && home.includes('no star goes out') && !/begin again/i.test(home), 'homepage: free lesson offered in the hero and the close; star line never paired with begin again');
    ok(!/day refund|full refund|money.back|refund within/i.test(home), 'homepage: no refund offer');
    ok(home.includes('id="steps"') && home.includes('One quiet email at your hour') && home.includes('Five minutes, one short page') && home.includes('Your sky grows') && home.includes('href="/how-it-works"') && home.includes('data-ev="lessons-list"') && home.includes('<li>The Morning Practice</li>') && !home.includes('hf-eight'), 'homepage: three real screens, the eight titles behind a toggle, and the link to How it works');
    ok(home.includes('action="/meditations"') && home.includes('name="via" value="home-meds"') && home.includes('By sending your email, you agree that Mission Abundance may email you') && home.includes('href="/meditations?via=home-play"'), 'homepage: meditation email box with the consent words, and press play without it');
    ok(!home.includes('What happens after the first year?') && !home.includes('I · Learn it'), 'homepage stays short: the long sections are on How it works');
    ok(hiw.includes('Begin the practice · $19') && hiw.includes('<small>USD</small>') && hiw.includes('rel="canonical" href="http://127.0.0.1/how-it-works"'), 'How it works: price shows $19 USD, own canonical');
    ok(hiw.includes('I · Learn it') && hiw.includes('II · Live it') && hiw.includes('day-in-the-life-v1.mp4'), 'v2 page: learn it, live it, and the day video');
    for (const k of ['email', 'today', 'journal', 'constellation', 'sky']) { const m = hiw.match(new RegExp(`/screens/${k}\\.jpg\\?v=[0-9a-f]+`)); r = m && await req(m[0]); ok(r && r.status === 200 && r.headers.get('content-type').includes('image'), `real screen served: ${k}`); }
    r = await req('/media/day-in-the-life-v1.mp4', { headers: { range: 'bytes=0-99' } }); ok(r.status === 206, 'day video is public');
    ok(hiw.includes('Then $9 USD a year to keep the Daily Mission coming'), 'renewal is disclosed beside the price');
    ok(hiw.includes('then $9/year</p>') && !hiw.includes('7-day refund') && hiw.includes('Try it before you buy'), 'button fine print discloses the renewal; no refund offer, the free lesson instead');
    ok(hiw.includes('What happens after the first year?') && hiw.includes('What is the Daily Mission?'), 'new FAQ entries present');
    ok(!home.includes('One payment · Lifetime access') && !home.includes('One-time payment'), 'no "one payment" copy left');
    r = await req('/how-it-works', { headers: { 'cf-ipcountry': 'CA' } }); const ca = await r.text();
    ok(ca.includes('<small>CAD</small>') && ca.includes('Then $9 CAD a year'), 'visitors in Canada see CAD');
    r = await req('/', { headers: { 'cf-ipcountry': 'CA' } }); { const ca = await r.text(); ok(ca.includes('$19 CAD to begin</strong>, then $9 CAD a year') && ca.includes('renews at $9 CAD a year'), 'homepage shows CAD in Canada too, in the offer and the renewal answer'); }
    r = await req('/refund'); const pol = await r.text(); ok(pol.includes('All sales are final. There are no refunds.') && pol.includes('before each yearly renewal') && !/full refund|7-day refund|refund within/i.test(pol), 'refund policy: no refunds, renewals covered, no refund promised anywhere');
    r = await req('/terms'); const tos = await r.text(); ok(tos.includes('There are no refunds'), 'terms: all sales final, no refunds');
    r = await req('/terms'); ok((await r.text()).includes('renews automatically at $9 a year'), 'terms describe the yearly renewal');
  }
  r = await req('/media/preview-lesson-2-v2.mp4', { headers: { range: 'bytes=0-99' } }); ok(r.status === 206, 'free preview lesson is public');
  r = await req('/og.jpg'); ok(r.status === 200 && r.headers.get('content-type').includes('image'), 'share image served');
  for (const p of ['/terms', '/refund', '/disclaimer', '/login', '/forgot']) { r = await req(p); ok(r.status === 200, `${p} renders`); }
  // Search (2026-12-08/09): sitemap, robots, canonicals, the meditation pages and the library guide.
  r = await req('/sitemap.xml'); { const sm = await r.text(); ok(r.status === 200 && sm.includes('/meditations/theta</loc>') && sm.includes('/library/the-science-of-getting-rich</loc>') && !sm.includes('/app'), 'sitemap lists the public pages only'); }
  r = await req('/robots.txt'); { const rb = await r.text(); ok(rb.includes('User-agent: GPTBot') && rb.includes('Sitemap:') && r.headers.get('cache-control') === 'public, max-age=3600', 'robots.txt blocks trainers, names the sitemap, caches for an hour'); }
  ok(home.includes('rel="canonical"') && home.includes('application/ld+json'), 'home page has a canonical URL and structured data');
  r = await req('/meditations/delta'); { const md = await r.text(); ok(r.status === 200 && md.includes('2.5 Hz') && md.includes('"VideoObject"') && md.includes("we don't promise"), 'each meditation has its own page, with what is in it and no promises'); }
  r = await req('/library/the-science-of-getting-rich'); { const lg = await r.text(); ok(r.status === 200 && (lg.match(/class="lib-ch"/g) || []).length === 17 && lg.includes('"FAQPage"'), 'the Science of Getting Rich guide has all 17 chapters'); }
  r = await req('/library/the-science-of-getting-rich'); { const lg2 = await r.text(); ok((lg2.match(/class="lib-course"/g) || []).length === 8 && lg2.includes('id="living-it"') && lg2.includes('href="/how-it-works?via=lib-sogr-course#lessons"') && hiw.includes('id="lessons"'), 'the guide points to the course: 8 chapter lines, a living-it section, and the home #lessons anchor exists'); }
  r = await req('/library/the-law-of-success'); { const ls = await r.text(); ok(r.status === 200 && (ls.match(/class="lib-ch"/g) || []).length === 16 && (ls.match(/class="lib-course"/g) || []).length === 4 && ls.includes('id="the-master-mind"') && ls.includes('id="carnegie"') && ls.includes('"FAQPage"') && ls.includes('"name":"Napoleon Hill"') && ls.includes('Lesson 16'), 'the Law of Success guide: 16 lessons, Master Mind + Carnegie sections, 4 course lines, FAQ'); }
  r = await req('/library/the-secret-of-the-ages'); { const sa = await r.text(); ok(r.status === 200 && (sa.match(/class="lib-ch"/g) || []).length === 24 && (sa.match(/class="lib-quote"/g) || []).length === 21 && (sa.match(/class="lib-course"/g) || []).length === 6 && (sa.match(/<p class="note">Not medical advice/g) || []).length === 5 && sa.includes('id="the-four-steps"') && sa.includes('id="law-of-attraction"') && sa.includes('<a href="/library/the-science-of-getting-rich">in its own guide</a>') && sa.includes('"name":"Robert Collier"') && sa.includes('Chapter XXIV'), 'the Secret of the Ages guide: 24 chapters, 20 chapter quotes + 1 section quote, 5 health notes, 6 course lines, FAQ'); }
  { // Google Tag Manager: public pages only (off in tests unless GTM_ID is set, so switch it on here).
    const was = config.GTM_ID; config.GTM_ID = 'GTM-TEST';
    const has = async (p) => { const x = await req(p); return [(await x.text()).includes('gtm.js?id=GTM-TEST'), x.headers.get('content-security-policy') || '']; };
    const [onHome, csp] = await has('/'); const [onGuide] = await has('/library/the-law-of-success'); const [onLogin] = await has('/login');
    ok(onHome && onGuide && !onLogin && csp.includes('https://*.googletagmanager.com') && csp.includes('https://*.google-analytics.com'), 'Tag Manager loads on public pages, not on sign-in, and the CSP allows it');
    config.GTM_ID = was;
    const [offInTests] = await has('/'); ok(!was && !offInTests, 'Tag Manager is off in tests by default');
  }
  r = await req('/library/nothing-here'); ok(r.status === 404, 'unknown library pages are 404');
  r = await req('/library/wallace-wattles-quotes'); { const wq = await r.text(); ok(r.status === 200 && (wq.match(/class="lib-quote wq"/g) || []).length === 48 && (wq.match(/class="q-copy"/g) || []).length === 48 && (wq.match(/class="wq-check"/g) || []).length === 5 && wq.includes('"FAQPage"') && (wq.match(/<link rel="canonical" href="([^"]*)"/) || [])[1]?.endsWith('/library/wallace-wattles-quotes') && wq.includes('Chapter VII, Gratitude'), 'Wattles quotes page: 48 cited quotes with copy buttons, 5 checked lines, FAQ, canonical'); }
  r = await req('/abundance-frequencies'); { const fq = await r.text(); ok(r.status === 200 && fq.includes('132 Hz in the left ear') && fq.includes('href="/meditations/forgive"') && fq.includes('"FAQPage"') && !/will (bring|attract) (you )?money/i.test(fq), 'abundance frequencies page: catalog contents, links to every hour, no money promises'); }
  r = await req('/library'); { const li = await r.text(); ok(r.status === 200 && li.includes('href="/abundance-frequencies"') && li.includes('href="/library/the-science-of-getting-rich"') && li.includes('href="/library/wallace-wattles-quotes"') && li.includes('href="/library/the-law-of-success"') && li.includes('href="/library/the-secret-of-the-ages"'), 'library index links every guide'); }
  ok(home.includes('href="/abundance-frequencies"') && home.includes('href="/library"'), 'home page links to the library pages');
  r = await req('/sitemap.xml'); { const sm2 = await r.text(); ok(sm2.includes('/abundance-frequencies</loc>') && sm2.includes('/library</loc>') && sm2.includes('/library/wallace-wattles-quotes</loc>') && sm2.includes('/library/the-secret-of-the-ages</loc>'), 'sitemap includes the library'); }

  ok(require('./check_library_quotes').check().length === 0, 'every library quote matches the public-domain source word for word');
  r = await req('/login'); ok((await r.text()).includes('noindex'), 'sign-in page is kept out of search');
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
  ok(r.status === 303 && r.headers.get('location') === '/app/today' && cookie, 'password set and signed in (lands on Today)');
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
    await new Promise((done) => setTimeout(done, 20));
    ok(sent.filter((m) => m.includes('To: owner@example.com') && m.includes('New sale: $19.00 CAD') && m.includes('grace@example.com')).length === 1, 'owner gets one "New sale" email');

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
    ok(require('../lib/daily').status(g).lapsed, 'and at once: today is no longer paid for (not at midnight)');
    ok(fake.canceled.includes('sub_grace'), 'refund cancels the subscription so nothing renews');
    ok(sent.some((m) => m.includes('To: grace@example.com') && m.includes("Daily Mission has ended and won't renew") && m.includes('$9 CAD')), 'renewal refund email (C7R) sent');

    r = await send({ id: 'evt_6', type: 'charge.refunded', data: { object: { id: 'ch_f', object: 'charge', refunded: true, payment_intent: 'pi_first', amount_refunded: 1900, currency: 'cad' } } });
    ok(r.status === 200 && userBy('grace@example.com').access === 0, 'refunded first payment closes the lessons too');
    r = await send({ id: 'evt_6b', type: 'charge.refunded', data: { object: { id: 'ch_f', object: 'charge', refunded: true, payment_intent: 'pi_first', amount_refunded: 1900, currency: 'cad' } } });
    ok(r.status === 200 && sent.filter((m) => m.includes('To: grace@example.com') && m.includes('Your refund of $19 CAD')).length === 1, 'duplicate refund webhook is harmless');

    log('Disputes and fraud warnings');
    const buyFirst = async (who) => {
      fake.invoices[`in_${who}`] = invoice({ id: `in_${who}`, email: `${who}@example.com`, customer: `cus_${who}`, sub: `sub_${who}`, pi: `pi_${who}`, lines: [ONCE, DAILY] });
      await send({ id: `evt_buy_${who}`, type: 'invoice.paid', data: { object: { id: `in_${who}` } } });
      return userBy(`${who}@example.com`);
    };
    const dispute = (who, extra = {}) => ({ id: `dp_${who}`, object: 'dispute', charge: `ch_${who}`, payment_intent: `pi_${who}`, amount: 1900, currency: 'cad', reason: 'fraudulent', status: 'needs_response', ...extra });
    let d = await buyFirst('dora');
    ok(d.access === 1, 'Dora buys: lessons open');
    const mailsBefore = sent.length;
    r = await send({ id: 'evt_d1', type: 'charge.dispute.created', data: { object: dispute('dora') } });
    d = userBy('dora@example.com');
    ok(r.status === 200 && d.access === 0 && d.daily_until <= Date.now(), 'a dispute closes the lessons and the Daily Mission');
    ok(fake.canceled.includes('sub_dora'), 'and cancels the subscription so the bank sees no further charges');
    ok(db.prepare("SELECT status FROM purchases WHERE payment_intent = 'pi_dora'").get().status === 'disputed', 'purchase marked disputed');
    ok(sent.length === mailsBefore, 'no email to a disputing buyer');
    r = await send({ id: 'evt_d1b', type: 'charge.dispute.created', data: { object: dispute('dora') } });
    ok(r.status === 200, 'a repeated dispute event is harmless');
    r = await send({ id: 'evt_d2', type: 'charge.dispute.closed', data: { object: dispute('dora', { status: 'lost' }) } });
    ok(userBy('dora@example.com').access === 0, 'dispute lost: stays closed');
    r = await send({ id: 'evt_d3', type: 'charge.dispute.closed', data: { object: dispute('dora', { status: 'won' }) } });
    d = userBy('dora@example.com');
    ok(r.status === 200 && d.access === 1 && d.daily_until <= Date.now(), 'dispute won: the lessons come back; the Daily Mission stays ended');
    r = await send({ id: 'evt_d4', type: 'charge.dispute.created', data: { object: dispute('stranger', { payment_intent: 'pi_not_ours' }) } });
    ok(r.status === 200, "another app's dispute is ignored");

    let e = await buyFirst('eve');
    const efw = (extra = {}) => ({ id: 'issfr_eve', object: 'radar.early_fraud_warning', actionable: true, charge: 'ch_eve', payment_intent: 'pi_eve', fraud_type: 'made_with_stolen_card', ...extra });
    r = await send({ id: 'evt_f0', type: 'radar.early_fraud_warning.created', data: { object: efw({ actionable: false }) } });
    ok(r.status === 200 && fake.refunds.length === 0, 'a fraud warning Stripe marks not actionable changes nothing');
    r = await send({ id: 'evt_f1', type: 'radar.early_fraud_warning.created', data: { object: efw() } });
    ok(r.status === 200 && fake.refunds.length === 1 && fake.refunds[0].payment_intent === 'pi_eve' && fake.refunds[0].reason === 'fraudulent', 'a fraud warning refunds the payment at once (cheaper than a dispute)');
    r = await send({ id: 'evt_f2', type: 'radar.early_fraud_warning.created', data: { object: efw({ payment_intent: 'pi_not_ours' }) } });
    ok(r.status === 200 && fake.refunds.length === 1, "another app's fraud warning is ignored");
    r = await send({ id: 'evt_f3', type: 'charge.refunded', data: { object: { id: 'ch_eve', object: 'charge', refunded: true, payment_intent: 'pi_eve', amount_refunded: 1900, currency: 'cad' } } });
    e = userBy('eve@example.com');
    ok(e.access === 0 && fake.canceled.includes('sub_eve'), 'the refund that follows closes access and cancels the subscription');
    ok(fake.created.length > 0 && fake.created.every((c) => c.integration_identifier === 'mission-abundance-checkout-qmvtxkra'), 'every checkout carries the Mission Abundance label');
  }

  if (!LEGACY) {
    log('Daily Mission: days, locks, time zones, no repeats');
    const daily = require('../lib/daily');
    const dc = require('../lib/dailyContent');
    const T = (y, mo, d, h, mi = 0) => Date.UTC(y, mo - 1, d, h, mi); // UTC instants
    const real = dc.load(path.join(__dirname, '..', 'content', 'daily'));
    ok(real.errors.length === 0 && Object.values(real.pools).every((p) => p.length >= 1), `real content files load cleanly (${Object.values(real.pools).flat().length} entries)`);
    const fx = daily.contentInfo();
    ok(fx.pools.vision.length === 2 && fx.errors.some((e) => e.includes('vision-bad1') && e.includes('ideas-only')) && fx.errors.some((e) => e.includes('vision-bad2') && e.includes('not checked')),
      'quotes from ideas-only sources, and unchecked quotes, are refused');

    const mk = (email, tz) => {
      db.prepare('INSERT INTO users (email, access, created_at, purchased_at, daily_until) VALUES (?, 1, ?, ?, ?)').run(email, T(2026, 12, 1, 15), T(2026, 12, 1, 15), T(2027, 12, 1, 15));
      const u = userBy(email);
      db.prepare("INSERT INTO purchases (user_id, stripe_invoice_id, amount, currency, status, kind, created_at) VALUES (?, ?, 1900, 'cad', 'paid', 'first', ?)").run(u.id, `in_${email}`, T(2026, 12, 1, 15));
      daily.ensurePrefs(u, { tz, now: T(2026, 12, 1, 15) });
      return () => userBy(email);
    };
    const A = mk('toronto@example.com', 'America/Toronto');   // bought Tue Dec 1, 10:00 in Toronto
    const B = mk('vancouver@example.com', 'America/Vancouver'); // same moment: Tue Dec 1, 07:00 in Vancouver

    let now = T(2026, 12, 1, 15);
    let d = daily.day(A(), 1, now);
    ok(d.status === 'today' && d.date === '2026-12-01' && d.theme === 'gratitude' && d.entry.id === 'gratitude-001', 'Day 1 is the purchase date; Tuesday is a gratitude day');
    d = daily.day(A(), 2, now);
    ok(d.status === 'future' && !d.entry && d.teaser === daily.THEMES.release.teaser, 'tomorrow is locked: theme and teaser only, no content');
    d = daily.day(A(), 5, now);
    ok(d.status === 'future' && !d.entry && !d.teaser, 'later days show nothing at all');
    ok(!db.prepare("SELECT 1 FROM daily_served WHERE user_id = ? AND local_date > '2026-12-01'").get(A().id), 'nothing is served ahead of time');

    now = T(2026, 12, 9, 6, 30); // Toronto: Wed Dec 9, 01:30 · Vancouver: Tue Dec 8, 22:30
    ok(daily.status(A(), now).n === 9 && daily.status(B(), now).n === 8, 'each member counts days in their own time zone');
    d = daily.day(A(), 9, now); ok(d.status === 'today' && d.theme === 'release' && d.entry.id === 'release-001', 'a new day opens at local midnight');
    d = daily.day(A(), 1, now); ok(d.status === 'past' && d.entry.id === 'gratitude-001', 'looking back shows the same page as that morning');
    d = daily.day(A(), 8, now); ok(d.status === 'past' && d.entry.id === 'gratitude-002', 'a missed day is readable, with the next unseen entry');
    d = daily.day(A(), 10, now); ok(d.status === 'future' && !d.entry, 'still no looking ahead');
    d = daily.day(B(), 8, now); ok(d.status === 'today' && d.entry.id === 'gratitude-001', "each member has their own sequence (B's Tuesday starts at gratitude-001)");

    ok(daily.saveJournal(A(), 9, 'A private note.', now) && daily.day(A(), 9, now).journal === 'A private note.', 'journal saves for today');
    ok(daily.saveJournal(A(), 3, 'Looking back.', now) && !daily.saveJournal(A(), 10, 'ahead', now), 'journal works on past days, never future ones');
    ok(daily.lightToday(A(), now) && daily.day(A(), 9, now).lit, "lighting today's star works");

    for (const [y, m, dd, n] of [[2026, 12, 15, 15], [2026, 12, 22, 22]]) daily.day(A(), n, T(y, m, dd, 15));
    const ids = db.prepare('SELECT entry_id FROM daily_served WHERE user_id = ?').all(A().id).map((r) => r.entry_id);
    ok(ids.includes('reserve-001') && ids.includes('fallback:2026-12-22') && warned.some((w) => w.includes('gratitude pool ran dry')), 'a dry pool serves a reserve light day, then a plain fallback, with a warning');
    ok(new Set(ids).size === ids.length, `no entry is ever served twice to a member (${ids.length} days)`);
    ok(daily.runway(T(2026, 12, 22, 15)).themes.gratitude.left === 0 && !daily.runway(T(2026, 12, 22, 15)).ok, 'runway report flags the empty pool');

    db.prepare('UPDATE users SET daily_until = ? WHERE id = ?').run(T(2026, 12, 23, 5), A().id); // paid through Tue Dec 22 (Toronto)
    now = T(2026, 12, 24, 15);
    ok(daily.day(A(), 24, now).status === 'lapsed' && !daily.day(A(), 24, now).entry && !daily.lightToday(A(), now), 'after the paid year ends, new days are not served');
    ok(daily.day(A(), 23, now).status === 'lapsed' && daily.day(A(), 9, now).entry.id === 'release-001', 'earlier pages stay readable after a lapse');

    daily.saveJournal(B(), 8, 'Before beginning again.', T(2026, 12, 8, 20));
    const s = daily.beginAgain(B(), T(2026, 12, 9, 20)); // Wed Dec 9 in Vancouver
    ok(s.n === 1 && daily.day(B(), 1, T(2026, 12, 9, 20)).entry.id === 'release-001', 'Begin again restarts at Day 1');
    ok(db.prepare("SELECT body FROM journal WHERE user_id = ? AND local_date = '2026-12-08'").get(B().id)?.body === 'Before beginning again.', 'Begin again keeps the journal');
  }

  if (!LEGACY) {
    log('Daily Mission screens');
    const daily = require('../lib/daily');
    cookie = '';
    r = await req('/login', form({ email: 'ada@example.com', password: 'abundance123' }));
    ok(r.status === 303 && r.headers.get('location') === '/app/today', 'signing in lands on Today');
    const ada = () => userBy('ada@example.com');
    const DAY = 864e5;
    // Put Ada on Day 4: her Day 1 was three days ago (in her zone).
    const p0 = daily.ensurePrefs(ada());
    db.prepare('UPDATE daily_prefs SET start_date = ? WHERE user_id = ?').run(daily.localDate(p0.tz, Date.now() - 3 * DAY), ada().id);
    const tTheme = daily.status(ada()).theme;
    r = await req('/app/today'); html = await r.text();
    ok(r.status === 200 && html.includes('<span class="daynum">Day 4</span>') && html.includes(`Quote ${tTheme}-001.`) && html.includes("Light today's star"), "Today shows Day 4 with today's quote and the star button");
    ok(html.includes('class="rhythm"') && html.includes('This week\'s constellation') && html.includes('<h3 class="tight">Tomorrow</h3>'), 'rhythm strip, this week\'s constellation and the Tomorrow card');
    ok(html.includes('Continue Lesson 2'), '"Continue Lesson N" card while lessons remain');
    ok(html.includes('aria-current="page">Today</a>') && html.includes('href="/app/sky"') && html.includes('href="/app/reminders"'), 'member menu');
    const tom = daily.tomorrow(ada());
    ok(html.includes(daily.THEMES[tom.theme].teaser) && !html.includes(`Quote ${tom.theme}-001.`) || tom.theme === tTheme, "Tomorrow card shows the theme and teaser, not tomorrow's content");

    r = await req('/app/day/5'); html = await r.text();
    ok(r.status === 200 && html.includes("This morning hasn't arrived yet") && !/Quote [a-z]+-\d+\./.test(html), 'Day 5 (tomorrow): the "not yet" page, no content');
    r = await req('/app/day/9'); html = await r.text();
    ok(r.status === 200 && html.includes("This morning hasn't arrived yet") && !/Quote [a-z]+-\d+\./.test(html) && !html.includes(daily.THEMES[daily.day(ada(), 9).theme].teaser), 'Day 9: only its date, no teaser, no content');
    ok(!db.prepare('SELECT 1 FROM daily_served WHERE user_id = ? AND day_n > 4').get(ada().id), 'nothing ahead was served');
    r = await req('/app/day/4'); ok(r.status === 303 && r.headers.get('location') === '/app/today', "today's number goes to Today");
    r = await req('/app/day/0'); ok(r.status === 404, 'Day 0 does not exist');

    r = await req('/app/day/1'); html = await r.text();
    ok(r.status === 200 && html.includes("You're looking back at Day 1") && html.includes("You missed this morning, and that's fine") && /Quote [a-z]+-\d+\./.test(html), 'a missed past day opens to read, gently');
    r = await req('/app/day/1', form({ body: 'Reading this later.' })); ok(r.headers.get('location') === '/app/day/1?saved=1', 'saving a note on a past day');
    r = await req('/app/day/6', form({ body: 'From the future', light: '1' }));
    ok(r.headers.get('location') === '/app/today' && !db.prepare("SELECT 1 FROM journal WHERE user_id = ? AND body = 'From the future'").get(ada().id), 'writing to a future day is refused');
    r = await req('/app/day/4', form({ body: 'Showed up today.', light: '1' })); ok(r.headers.get('location') === '/app/today?saved=1', 'lighting today\'s star with a note');
    r = await req('/app/today?saved=1'); html = await r.text();
    ok(html.includes("Today's star is lit") && html.includes('Showed up today.') && html.includes('Saved.'), 'Today shows the lit star and the saved note');

    r = await req('/app/sky'); html = await r.text();
    ok(r.status === 200 && html.includes('Your night sky') && html.includes('<b>1</b><span>mornings you showed up</span>') && html.includes('<b>3</b><span>quiet mornings'), 'My sky: 1 lit, 3 quiet mornings');
    ok(html.includes('href="/app/day/1" aria-label="Day 1') && html.includes('aria-label="Day 5 opens'), 'past stars open their page; future stars only say when they open');
    r = await req('/app/journal'); html = await r.text();
    ok(html.includes('Showed up today.') && html.includes('Reading this later.') && html.includes('A note from your first morning'), 'Journal lists every note, newest first, with the first-morning note');
    const list = html.slice(html.indexOf('aria-label="Filter by theme"'));
    ok(list.indexOf('Showed up today.') > -1 && list.indexOf('Showed up today.') < list.indexOf('Reading this later.'), 'newest first');
    r = await req('/app/journal?q=zzz'); ok((await r.text()).includes('No entries match'), 'journal search');
    const st = daily.status(ada()), noteThemes = [st.theme, daily.themeOf(st.start)];
    r = await req(`/app/journal?theme=${st.theme}`); html = await r.text();
    ok(html.includes('<p class="body">Showed up today.'), "journal theme filter keeps that theme's notes");
    const other = Object.keys(daily.THEMES).find((t) => !noteThemes.includes(t));
    r = await req(`/app/journal?theme=${other}`); ok((await r.text()).includes('No entries match'), 'journal theme filter hides other themes');

    r = await req('/app/reminders'); ok(r.status === 200 && (await r.text()).includes('Morning reminders'), 'Reminders page');
    r = await req('/app/reminders', form({ tz: 'America/Vancouver', send_time: '6:30' }));
    let pr = daily.getPrefs(ada().id);
    ok(r.headers.get('location') === '/app/reminders?saved=1' && pr.tz === 'America/Vancouver' && pr.send_hour === 6 && pr.send_minute === 30 && pr.email_on === 0 && pr.tz_auto === 0, 'Reminders saves time, zone and email off');
    await req('/app/tz', form({ tz: 'Europe/London' }));
    ok(daily.getPrefs(ada().id).tz === 'America/Vancouver', "the browser's zone never overrides one the member chose");
    r = await req('/app/begin-again'); ok((await r.text()).includes('Begin again at Day 1?'), 'Begin again asks once to confirm');
    r = await req('/app/begin-again', form({}));
    ok(r.headers.get('location') === '/app/reminders?saved=begin' && daily.status(ada()).n === 1 && db.prepare('SELECT COUNT(*) n FROM journal WHERE user_id = ?').get(ada().id).n === 2, 'Begin again: Day 1, journal kept');

    r = await req('/dev/email/daily'); html = await r.text();
    ok(r.status === 200 && html.includes('mission is ready') && html.includes("Open today's mission") && html.includes('/daily/stop?token=') && !/Quote [a-z]+-\d+\./.test(html), 'morning email preview: an invitation, never the content');

    db.prepare('UPDATE users SET daily_until = ? WHERE id = ?').run(Date.now() - 2 * DAY, ada().id);
    r = await req('/app/today'); html = await r.text();
    ok(html.includes('Your Daily Mission is resting.') && html.includes('name="plan" value="daily"') && !html.includes("Light today's star"), 'lapsed: Today shows a calm renewal card instead of a new page');
    r = await req('/app/journal'); ok((await r.text()).includes('Showed up today.'), 'lapsed: the journal stays open');
    cookie = '';
  }

  if (!LEGACY) {
    log('Soft stars, morning emails, stop link, renewal reminders');
    const daily = require('../lib/daily');
    const dailyEmail = require('../lib/dailyEmail');
    const T = (y, mo, d, h, mi = 0) => Date.UTC(y, mo - 1, d, h, mi);
    const DAY = 864e5;
    const mkM = (email, tz, { sub = 'sub_' + email } = {}) => {
      db.prepare("INSERT INTO users (email, name, access, created_at, purchased_at, daily_until, currency, stripe_subscription_id, sub_status) VALUES (?, 'Test Member', 1, ?, ?, ?, 'cad', ?, 'active')")
        .run(email, T(2026, 12, 1, 15), T(2026, 12, 1, 15), T(2027, 12, 1, 15), sub);
      const u = userBy(email);
      db.prepare("INSERT INTO purchases (user_id, stripe_invoice_id, amount, currency, status, kind, created_at) VALUES (?, ?, 1900, 'cad', 'paid', 'first', ?)").run(u.id, `in_${email}`, T(2026, 12, 1, 15));
      daily.ensurePrefs(u, { tz, now: T(2026, 12, 1, 15) });
      return () => userBy(email);
    };
    // Soft star: a missed day read later.
    const S1 = mkM('soft@example.com', 'America/Toronto');
    let now = T(2026, 12, 4, 17);
    daily.day(S1(), 4, now); daily.lightToday(S1(), now);
    ok(daily.readLater(S1(), 2, now) && daily.sky(S1(), now).stateOf(2) === 'soft' && daily.sky(S1(), now).stateOf(3) === 'missed', 'reading a missed day later lights its star softly');
    ok(!daily.readLater(S1(), 4, now) && daily.sky(S1(), now).stateOf(4) === 'lit' && daily.sky(S1(), now).lit === 1, "a soft star never counts as showing up, and today's lit star stays lit");

    // Morning emails. Everyone bought Tue Dec 1 at 10:00 Toronto time; send time 7:00.
    const E1 = mkM('e1@example.com', 'America/Toronto');
    const E2 = mkM('e2@example.com', 'America/Vancouver');
    const E3 = mkM('e3@example.com', 'America/Toronto');
    const E4 = mkM('e4@example.com', 'America/Toronto');
    daily.setPrefs(E3(), { emailOn: false });
    db.prepare('UPDATE users SET daily_until = ? WHERE id = ?').run(T(2026, 12, 2, 5), E4().id); // E4's year ended Dec 1
    daily.saveJournal(E1(), 1, 'SECRET-JOURNAL-TEXT', T(2026, 12, 1, 16));
    for (const u of [S1, E1, E2, E3, E4]) db.prepare('UPDATE daily_prefs SET email_on = 0 WHERE user_id = ? AND ? = 1').run(u().id, u === S1 ? 1 : 0);
    // Other members from earlier tests stay quiet: turn their emails off.
    db.prepare("UPDATE daily_prefs SET email_on = 0 WHERE user_id IN (SELECT id FROM users WHERE email NOT IN ('e1@example.com','e2@example.com','e4@example.com'))").run();
    const outbox = [];
    const send = async (m) => { outbox.push(m); return true; };
    const run = (at) => dailyEmail.runMorningEmails({ now: at, send });

    await run(T(2026, 12, 1, 16));
    ok(outbox.length === 0, 'no morning email on the day they joined after send time');
    await run(T(2026, 12, 3, 11, 50)); // 06:50 Toronto
    ok(outbox.length === 0, 'nothing before the send time');
    await run(T(2026, 12, 3, 12, 5)); // 07:05 Toronto · 04:05 Vancouver
    ok(outbox.length === 1 && outbox[0].to === 'e1@example.com', 'sent at 7:00 in the member\'s own zone (Toronto yes, Vancouver not yet)');
    await run(T(2026, 12, 3, 12, 15));
    ok(outbox.length === 1, 'one email per member per local day');
    await run(T(2026, 12, 3, 15, 5)); // 07:05 Vancouver
    ok(outbox.length === 2 && outbox[1].to === 'e2@example.com', 'Vancouver gets theirs at 7:00 Pacific');
    ok(!outbox.some((m) => ['e3@example.com', 'e4@example.com'].includes(m.to)), 'nothing to members with email off, or whose year has ended');
    const m = outbox[0];
    ok(m.subject === 'Your Thursday mission is ready' && m.text.includes(daily.THEMES.work.headline) && m.html.includes("Open today's mission"), 'subject names the weekday; body names the theme');
    ok(!/Quote [a-z]+-\d+|Mission [a-z]+-\d+|Reflection|SECRET-JOURNAL-TEXT/.test(m.text + m.html), 'never the quote, the mission or the journal');
    ok(!/undefined|NaN/.test(m.text + m.html) && /star/.test(m.text), 'the star line has a real count (was "undefined stars")');
    const tok = daily.getPrefs(E1().id).stop_token;
    ok(m.headers['List-Unsubscribe'].includes(`/daily/stop?token=${tok}`) && m.headers['List-Unsubscribe-Post'] === 'List-Unsubscribe=One-Click' && m.text.includes(`/daily/stop?token=${tok}`), 'every email has a one-click stop link and List-Unsubscribe headers');
    await run(T(2026, 12, 6, 4)); // Dec 5: 23:00 Toronto, 20:00 Vancouver: both 13+ hours after send time
    ok(outbox.length === 2, "if the server missed the morning, it doesn't send late at night");
    const cap = config.DAILY_EMAIL_CAP; config.DAILY_EMAIL_CAP = 1;
    await run(T(2026, 12, 7, 12, 5)); await run(T(2026, 12, 7, 15, 5));
    ok(outbox.length === 3 && warned.some((w) => w.includes('reached the cap')), 'the daily cap stops sending and warns (counted over 24 hours)');
    config.DAILY_EMAIL_CAP = cap;

    cookie = '';
    r = await req(`/daily/stop?token=${tok}`); html = await r.text();
    ok(r.status === 200 && html.includes('Morning emails stopped.') && daily.getPrefs(E1().id).email_on === 0, 'stop link works in one click, without signing in');
    r = await req('/daily/resume', form({ token: tok })); ok(daily.getPrefs(E1().id).email_on === 1 && (await r.text()).includes('back on'), 'and can be undone');
    r = await req(`/daily/stop?token=${tok}`, { method: 'POST' }); ok(r.status === 200 && daily.getPrefs(E1().id).email_on === 0, "mail apps' one-click unsubscribe (POST) works");
    r = await req('/daily/stop?token=not-a-real-token-123'); ok(r.status === 404, 'unknown stop tokens do nothing');

    // Renewal reminders: about 7 days before the yearly charge, once.
    const R1 = mkM('r1@example.com', 'America/Toronto'), R2 = mkM('r2@example.com', 'America/Toronto');
    const reminders = [];
    const remind = (at) => dailyEmail.runRenewalReminders({ now: at, send: async (u, t) => { reminders.push({ to: u.email, ...t }); } });
    const renewAt = T(2027, 12, 1, 15);
    db.prepare("UPDATE users SET sub_cancel_at = ? WHERE id = ?").run(renewAt, R2().id); // R2 cancelled in the portal
    db.prepare("UPDATE users SET daily_until = ? WHERE email NOT IN ('r1@example.com', 'r2@example.com')").run(renewAt + 60 * DAY); // keep others out of the window
    await remind(renewAt - 10 * DAY); ok(reminders.length === 0, 'no reminder 10 days out');
    await remind(renewAt - 7 * DAY + 36e5); ok(reminders.length === 1 && reminders[0].to === 'r1@example.com' && reminders[0].renew === '$9 CAD' && /December 1/.test(reminders[0].renewalDate), 'reminder about 7 days before, with the date and $9 CAD');
    await remind(renewAt - 5 * DAY); ok(reminders.length === 1, 'once per renewal, and none for a member who cancelled');
    const c8 = require('../lib/mail').templates.C8(userBy('r1@example.com'), reminders[0]);
    ok(c8.subject.startsWith('Your Daily Mission renews on') && c8.text.includes('/account') && c8.text.includes('$9 CAD'), 'C8 says when, how much, and where to cancel');
  }

  log('Traffic and sources');
  {
    const traffic = require('../lib/traffic');
    const BROWSER = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Mobile Safari/604.1';
    // A real browser opens the page, then its script says so (POST /hi). { robot: true } is a scraper: the page only.
    const hi = (h = {}) => fetch(`${base}/hi`, { method: 'POST', headers: { 'user-agent': BROWSER, ...h } });
    const visit = async (p, h = {}, { robot = false } = {}) => {
      const x = await fetch(base + p, { redirect: 'manual', headers: { 'user-agent': BROWSER, ...h } });
      if (!robot) await hi(h);
      return x;
    };
    const settle = () => new Promise((res) => setTimeout(res, 30)); // rows are written when the response finishes
    const last = () => db.prepare('SELECT * FROM visits ORDER BY id DESC LIMIT 1').get();
    const count = () => db.prepare('SELECT COUNT(*) n FROM visits').get().n;
    r = await visit('/?src=ig'); await settle();
    ok(last().source === 'instagram' && last().path === '/' && /ma_src=instagram/.test(r.headers.get('set-cookie') || ''), 'a tagged link (?src=ig) counts as Instagram and remembers it');
    let n0 = count();
    r = await visit('/tt'); await settle();
    ok(r.status === 302 && r.headers.get('location') === '/?src=tt' && count() === n0, 'short link /tt redirects to /?src=tt (and the hop itself is not counted)');
    r = await visit('/YT/'); ok(r.headers.get('location') === '/?src=yt', 'short links ignore case and a trailing slash');
    r = await visit('/?src=tt'); await settle(); ok(last().source === 'tiktok', 'and the landing counts as TikTok');
    r = await visit('/terms', { referer: `${base}/`, cookie: 'ma_src=instagram' }); await settle();
    ok(last().source === 'instagram' && last().path === '/terms', 'clicks between our own pages keep the source that brought the visitor');
    for (const [ref, want] of [['https://m.youtube.com/watch?v=x', 'youtube'], ['https://l.facebook.com/l.php?u=x', 'facebook'], ['https://www.tiktok.com/', 'tiktok'],
      ['android-app://com.google.android.gm/', 'email'], ['https://www.google.ca/', 'search'], ['https://chatgpt.com/', 'ai']]) {
      await visit('/', { referer: ref }); await settle(); ok(last().source === want, `referrer ${ref} counts as ${want}`);
    }
    await visit('/', { referer: 'https://someblog.example/post' }); await settle();
    ok(last().source === 'other' && last().referrer === 'someblog.example', 'other sites are kept by name');
    await visit('/'); await settle(); ok(last().source === 'direct', 'no referrer and no cookie counts as direct');
    let before = count();
    await visit('/', { 'user-agent': 'facebookexternalhit/1.1' }); await visit('/nope?src=tt'); await visit('/app/today'); await visit('/healthz'); await settle();
    ok(count() === before, 'link-preview bots, missing pages and members\' pages are not counted');
    ok(!db.prepare('PRAGMA table_info(visits)').all().some((c) => /ip|agent/.test(c.name)), 'no IP address or browser string is stored');

    db.prepare("DELETE FROM checkouts WHERE session_id = 'cs_test_fake'").run(); // the stand-in reuses one id; real ids are unique
    config.DEV_FAKE_CHECKOUT = false;
    r = await fetch(`${base}/checkout`, { method: 'POST', redirect: 'manual', headers: { 'user-agent': BROWSER, cookie: 'ma_src=tiktok', 'content-type': 'application/x-www-form-urlencoded' }, body: '' });
    config.DEV_FAKE_CHECKOUT = true;
    const co = db.prepare("SELECT * FROM checkouts WHERE session_id = 'cs_test_fake'").get();
    ok(r.status === 303 && fake.created.at(-1).metadata.src === 'tiktok' && co?.source === 'tiktok', 'checkout records the source (and tags the Stripe session)');
    db.prepare("UPDATE checkouts SET session_id = 'cs_test_traffic' WHERE session_id = 'cs_test_fake'").run();
    db.prepare("INSERT INTO purchases (user_id, stripe_session_id, amount, currency, status, kind, created_at) VALUES (?, 'cs_test_traffic', 1900, 'cad', 'paid', 'first', ?)")
      .run(userBy('ada@example.com').id, Date.now());
    const rep = traffic.report(7);
    const tt = rep.bySource.find((s) => s.source === 'tiktok'), ig = rep.bySource.find((s) => s.source === 'instagram');
    ok(tt?.paid === 1 && tt.checkouts === 1 && tt.revenue.CAD === 1900 && ig?.visitors >= 1, 'the report credits the sale to TikTok');

    r = await visit('/admin/traffic'); ok(r.status === 404, 'traffic page does not exist without ADMIN_PASSWORD');
    config.ADMIN_PASSWORD = 'test-admin-pw';
    const basic = (pw) => ({ authorization: `Basic ${Buffer.from(`kennon:${pw}`).toString('base64')}` });
    r = await visit('/admin/traffic'); ok(r.status === 401 && /Basic/.test(r.headers.get('www-authenticate') || ''), 'traffic page asks for a password');
    r = await visit('/admin/traffic', basic('wrong')); ok(r.status === 401, 'wrong password refused');
    before = count();
    r = await visit('/admin/traffic?days=30', basic('test-admin-pw')); html = await r.text(); await settle();
    ok(r.status === 200 && html.includes('Where visitors came from') && html.includes('TikTok') && html.includes('$19 CAD') && r.headers.get('cache-control').includes('no-store'), 'traffic page shows sources and sales');
    ok(count() === before, 'viewing the traffic page is not counted as a visit');
    const me = (r.headers.get('set-cookie') || '').split(/,(?=\s*\w+=)/).find((c) => c.trim().startsWith('ma_me=1')) || '';
    ok(/Max-Age=31536000/i.test(me) && /HttpOnly/i.test(me), "the traffic page marks this browser as the owner's for a year");
    // The owner's phone: a visit first, then the traffic page, then more visits. An outside visitor alongside.
    const phone = { 'cf-connecting-ip': '198.51.100.9' }, owned = () => db.prepare('SELECT COUNT(*) n FROM visits WHERE owner = 1').get().n;
    const ext0 = traffic.report(1).totals.views, own0 = owned();
    await visit('/', phone); await settle();
    ok(traffic.report(1).totals.views === ext0 + 1, 'before the traffic page is opened on it, the phone looks like an outside visitor');
    await visit('/admin/traffic?days=1', { ...basic('test-admin-pw'), ...phone }); await settle();
    ok(owned() === own0 + 1 && traffic.report(1).totals.views === ext0, "opening the traffic page moves that phone's earlier visit today to the owner's line");
    await visit('/', { ...phone, cookie: 'ma_me=1' }); await visit('/', { cookie: 'ma_me=1', 'cf-connecting-ip': '192.0.2.44' }); await settle();
    ok(owned() === own0 + 3 && traffic.report(1).totals.views === ext0, "the owner's browsers are recorded as the owner's, on any network, and left out of every number");
    await visit('/', { 'cf-connecting-ip': '203.0.113.77' }); await settle();
    const rep1 = traffic.report(1);
    ok(rep1.totals.views === ext0 + 1 && rep1.own.views === own0 + 3, 'outside visitors are still counted, and the owner total is reported apart');
    html = await (await visit('/admin/traffic?days=1', basic('test-admin-pw'))).text();
    ok(html.includes('Your own visits are not in any number on this page'), 'the traffic page says your own visits are left out, and how many');

    // Robots that call themselves a browser: they load pages but never run them, so they never send /hi.
    const bot = { 'cf-connecting-ip': '203.0.113.99' };
    const t0 = traffic.report(1), humans0 = db.prepare('SELECT COUNT(*) n FROM humans').get().n;
    for (const p of ['/library', '/terms', '/terms', '/meditations?via=home-hero']) await visit(p, bot, { robot: true });
    await settle();
    const t1 = traffic.report(1);
    ok(t1.totals.views === t0.totals.views && t1.totals.visitors === t0.totals.visitors && t1.robots.views === t0.robots.views + 4 && t1.robots.visitors === t0.robots.visitors + 1,
      'a browser that never runs the page is counted as a robot, not a visitor');
    ok(t1.clicks['home-hero'].clicks === t0.clicks['home-hero'].clicks && db.prepare("SELECT COUNT(*) n FROM clicks WHERE button = 'home-hero'").get().n === 1, "a robot following the homepage's meditation link is not counted as a click");
    ok(t1.robots.pages[0]?.path === '/terms', 'the robot line names the pages robots read most');
    r = await hi({ 'user-agent': 'Googlebot/2.1' }); await hi({ ...bot, 'user-agent': 'python-requests/2.31' });
    ok(r.status === 204 && db.prepare('SELECT COUNT(*) n FROM humans').get().n === humans0, 'robots that say so cannot mark themselves as people');
    r = await hi(bot); await hi(bot);
    const t2 = traffic.report(1);
    ok(r.status === 204 && t2.totals.views === t0.totals.views + 4 && t2.totals.visitors === t0.totals.visitors + 1 && t2.robots.views === t0.robots.views,
      "once that browser runs a page, the day's visits count as a person (once)");
    ok(!db.prepare('PRAGMA table_info(humans)').all().some((c) => /ip|agent/.test(c.name)), 'the humans table keeps no IP address or browser string');
    await visit('/disclaimer', { 'cf-connecting-ip': '203.0.113.98' }, { robot: true }); await settle();
    html = await (await visit('/admin/traffic?days=1', basic('test-admin-pw'))).text();
    ok(html.includes('Robots and scrapers, left out of every number on this page: <strong>1 page view</strong> from 1 browser-day'), 'the traffic page shows robots on their own line');

    // Meditation plays: counted when the player asks from the beginning, once per person per day, owner apart.
    const plays = (where = '1=1') => db.prepare(`SELECT COUNT(*) n FROM plays WHERE ${where}`).get().n;
    const play = async (p, h = {}) => { const x = await visit(p, h); await x.body?.cancel(); return x; };
    const listened = (body, h = {}) => fetch(`${base}/meditations/listened`, { method: 'POST', headers: { 'user-agent': BROWSER, 'content-type': 'application/x-www-form-urlencoded', ...h }, body });
    const p0 = plays(), v0 = count();
    r = await play('/meditations/play/delta/free', { range: 'bytes=0-99', 'cf-connecting-ip': '203.0.113.1' });
    ok(r.status === 206 && plays() === p0 + 1 && plays("track = 'delta' AND kind = 'start' AND edition = 'free'") === 1, 'pressing play on a meditation is counted');
    await play('/meditations/play/delta/free', { range: 'bytes=500000-500099', 'cf-connecting-ip': '203.0.113.1' });
    ok(plays() === p0 + 1, 'skipping ahead (a mid-file request) is not a new play');
    await play('/meditations/play/delta/free', { range: 'bytes=0-99', 'cf-connecting-ip': '203.0.113.1' });
    await play('/meditations/play/delta/free', { range: 'bytes=0-99', 'cf-connecting-ip': '203.0.113.2' });
    await play('/meditations/play/theta/free', { range: 'bytes=0-99', 'cf-connecting-ip': '203.0.113.2' });
    await play('/meditations/play/theta/free', { range: 'bytes=0-99', 'user-agent': 'facebookexternalhit/1.1' });
    await play('/meditations/play/alpha/free', { range: 'bytes=0-99', cookie: 'ma_me=1' });
    await play('/meditations/play/alpha/free', { range: 'bytes=0-99', cookie: 'ma_me=1' });
    await settle();
    ok(count() === v0, 'media requests are not counted as page visits');
    ok(plays("track = 'theta'") === 1 && plays("owner = 1 AND track = 'alpha'") === 2, 'bots are ignored; your own plays are recorded as yours');
    r = await listened('t=delta&e=free&m=m5', { 'cf-connecting-ip': '203.0.113.1' });
    const bad = plays();
    await listened('t=delta&e=free&m=m99'); await listened('t=nope&e=free&m=m5'); await listened('t=delta&e=audio&m=end');
    ok(r.status === 204 && plays() === bad && plays("kind = 'm5'") === 1, 'the player can report "heard 5 min"; anything else is ignored');
    const pr = traffic.report(1).plays, row = (s) => pr.tracks.find((t) => t.track === s) || { start: 0 };
    ok(row('delta').start === 2 && row('delta').m5 === 1 && row('theta').start === 1 && row('alpha').start === 0 && pr.own === 2,
      'the report counts people per hour (repeat plays once), with your own plays apart');
    html = await (await visit('/admin/traffic?days=1', basic('test-admin-pw'))).text();
    ok(html.includes('Meditations: which hour gets played') && html.includes('Most played: <strong>Gratitude for Sleep</strong> (2)')
      && html.includes('Least played: <strong>A Grateful Morning</strong> and <strong>Forgive Yourself</strong> (0)') && html.includes('Your own 2 plays'), 'the traffic page names the most and least played meditation');

    // The ad before the free meditations: its own file, on the free editions only, counted apart.
    html = await (await visit('/meditations')).text();
    ok(html.includes(`data-preroll="${config.PREROLL_SRC}"`) && html.includes('data-skip="0"') && html.includes('after a short message from us') && html.includes('no reminders, no ad'),
      'the free meditations carry the ad (non-skippable) and the page says so');
    r = await play(config.PREROLL_SRC, { range: 'bytes=0-99' }); ok(r.status === 206, 'the ad file streams');
    await hi({ 'cf-connecting-ip': '203.0.113.5' }); // the player runs in the page, so its browser has run the page
    for (const m of ['shown', 'done', 'click', 'bogus']) await fetch(`${base}/meditations/ad`, { method: 'POST', headers: { 'user-agent': BROWSER, 'content-type': 'application/x-www-form-urlencoded', 'cf-connecting-ip': '203.0.113.5' }, body: `m=${m}` });
    const ad = traffic.report(1).plays;
    ok(ad.ad.shown === 1 && ad.ad.done === 1 && ad.ad.click === 1 && !ad.tracks.some((t) => t.track === 'preroll'), 'the ad is counted (shown, watched, Begin clicked) and kept out of the meditation rows');
    html = await (await visit('/admin/traffic?days=1', basic('test-admin-pw'))).text();
    ok(html.includes('<strong>1 clicked Begin</strong> (100%)'), 'the traffic page reports the ad');
    config.PREROLL_SRC = ''; html = await (await visit('/meditations')).text(); config.PREROLL_SRC = '/media/preroll-v07.mp4';
    ok(!html.includes('data-preroll') && !html.includes('no ad'), 'PREROLL_SRC empty turns the ad off');

    // Buttons: the two homepage links to the meditations, and the ad's two Begin buttons.
    const clicks = (b) => db.prepare('SELECT COUNT(*) n FROM clicks WHERE button = ? AND owner IS NULL').get(b).n;
    html = await (await visit('/how-it-works')).text();
    if (!LEGACY) ok(html.includes('href="/meditations?via=home-card"') && html.includes('href="/meditations?via=home-price"'), 'each homepage meditation link names its button'); // the old $9 page has no meditation links
    const c0 = clicks('home-card');
    await visit('/meditations?via=home-card', { 'cf-connecting-ip': '203.0.113.20' }); await visit('/meditations?via=home-card', { 'cf-connecting-ip': '203.0.113.20' });
    await visit('/meditations?via=home-price', { 'cf-connecting-ip': '203.0.113.21' }); await visit('/meditations?via=elsewhere'); await visit('/meditations?via=home-card', { cookie: 'ma_me=1' });
    ok(clicks('home-card') === c0 + 2 && clicks('home-price') === 1, 'homepage button clicks are counted; other tags and your own clicks are not');
    await fetch(`${base}/meditations/ad`, { method: 'POST', headers: { 'user-agent': BROWSER, 'content-type': 'application/x-www-form-urlencoded' }, body: 'm=click&where=card' });
    ok(clicks('ad-card') === 1 && clicks('ad-bar') === 1, "the ad's two Begin buttons are counted apart");
    const cr = traffic.report(1).clicks;
    ok(cr['home-card'].people === 1 && cr['home-card'].clicks === 2 && cr['home-price'].people === 1 && cr.own === 1, 'the report counts people and clicks per button, yours apart');
    html = await (await visit('/admin/traffic?days=1', basic('test-admin-pw'))).text();
    ok(html.includes('<h2>Buttons</h2>') && html.includes('The big gold BEGIN · $19 button at the end') && html.includes('Sales from the ad:'), 'the traffic page has the Buttons section');

    // The homepage reports what people do there: video plays, how far down they get, what they click.
    const ev = (body, h = {}) => fetch(`${base}/e`, { method: 'POST', headers: { 'user-agent': BROWSER, 'content-type': 'application/x-www-form-urlencoded', ...h }, body });
    const evs = (w = '1') => db.prepare(`SELECT COUNT(*) n FROM page_events WHERE ${w}`).get().n;
    const e0 = evs();
    r = await ev('p=/&k=play&n=teaser-a', { 'cf-connecting-ip': '203.0.113.30' }); await ev('p=/&k=play&n=teaser-a', { 'cf-connecting-ip': '203.0.113.30' });
    await ev('p=/&k=half&n=teaser-a', { 'cf-connecting-ip': '203.0.113.30' }); await ev('p=/&k=seen&n=price', { 'cf-connecting-ip': '203.0.113.31' });
    await ev('p=/&k=click&n=buy-hero', { 'cf-connecting-ip': '203.0.113.31' }); await ev('p=/&k=click&n=buy-hero', { 'cf-connecting-ip': '203.0.113.31' });
    ok(r.status === 204 && evs() === e0 + 6, 'the homepage can report plays, parts seen and clicks');
    await ev('p=/app&k=play&n=teaser-a'); await ev('p=/&k=hack&n=x'); await ev('p=/&k=click&n=<script>'); await ev('p=/&k=click&n=buy-hero', { 'user-agent': 'Googlebot' });
    await ev('p=/&k=click&n=buy-hero', { cookie: 'ma_me=1' });
    ok(evs() === e0 + 7 && evs('owner = 1') === 1, 'other pages, unknown kinds, odd names and bots are ignored; your own are kept apart');
    const er = traffic.report(1).events.home;
    ok(er.videos['teaser-a'].play === 1 && er.videos['teaser-a'].half === 1 && er.seen.price === 1 && er.clicks.find((c) => c.name === 'buy-hero').clicks === 2 && er.anyBuy === 1,
      'the report counts people per video, part and click, yours apart');
    // The new homepage and the old one are never added together; /how-it-works has its own numbers.
    db.prepare("INSERT INTO page_events (ts, day, page, kind, name, visitor) VALUES (?, ?, '/', 'click', 'buy-price', 'before-switch')").run(traffic.HOME_V2_TS - 1000, traffic.dayOf(traffic.HOME_V2_TS - 1000));
    await ev('p=/how-it-works&k=play&n=teaser-a', { 'cf-connecting-ip': '203.0.113.32' }); await ev('p=/&k=click&n=meds-email', { 'cf-connecting-ip': '203.0.113.33' });
    db.prepare("INSERT INTO page_events (ts, day, page, kind, name, visitor) VALUES (?, ?, '/', 'click', 'buy-sticky', 'v2-copy')").run(traffic.HOME_V3_TS - 1000, traffic.dayOf(traffic.HOME_V3_TS - 1000));
    const ev90 = traffic.report(90, { archive: true }).events;
    ok(!ev90.home.clicks.some((c) => c.name === 'buy-price' || c.name === 'buy-sticky') && ev90.oldHome.clicks.some((c) => c.name === 'buy-price')
      && ev90.v2Home.clicks.some((c) => c.name === 'buy-sticky') && !ev90.v2Home.clicks.some((c) => c.name === 'buy-price') && ev90.hiw.videos['teaser-a'].play === 1,
      'the current homepage copy, the first video-first copy, the old long page and How it works are counted apart');
    const oldDay = traffic.dayOf(Date.now() - 20 * 864e5);
    db.prepare("INSERT INTO visits (ts, day, path, source, visitor) VALUES (?, ?, '/', 'direct', 'old-visitor')").run(Date.now() - 20 * 864e5, oldDay);
    const e30 = traffic.report(30).events;
    const homeSince = (d) => db.prepare("SELECT COUNT(DISTINCT day || visitor) n FROM visits WHERE owner IS NULL AND path = '/' AND day >= ?").get(d).n;
    ok(e30.home.from >= '2026-12-08' && e30.home.visitors <= homeSince(e30.home.from) && e30.home.visitors < homeSince(oldDay),
      'homepage visitors are counted only from the day this tracking began');
    html = await (await visit('/admin/traffic?days=1', basic('test-admin-pw'))).text();
    ok(html.includes('The homepage: what people do there') && html.includes('Free lesson 2: Choosing Abundance, in full') && html.includes('The free lesson (Lesson 2 player)') && html.includes('The three steps') && !html.includes('Morning copy, film on top')
      && html.includes('Question: how does the yearly renewal work?') && html.includes('lesson-to-price') && !html.includes('earlier layout') && html.includes('archive=1')
      && html.includes('Sent the meditation email box') && !html.includes('This homepage against the earlier ones') && html.includes('How it works: what people do there'), 'the traffic page: current homepage only, every current button listed, How it works, and a link to the archive');
    html = await (await visit('/admin/traffic?days=90&archive=1', basic('test-admin-pw'))).text();
    ok(html.includes('Archive view') && html.includes('Morning copy, film on top') && html.includes('This homepage against the earlier ones'), 'the archive view keeps the earlier versions and the comparison');
    { const fresh = traffic.report(90); ok(fresh.since >= traffic.FRESH_DAY && fresh.series.every((d) => d.day >= traffic.FRESH_DAY) && !fresh.events.oldHome, 'the normal view never reaches back past the fresh start'); }
    await visit('/meditations?via=home-play', { 'cf-connecting-ip': '203.0.113.34' });
    ok(clicks('home-play') === 1, 'the homepage\'s "or just press play" link is counted');
    // Email health: with no mail server set (as in these tests) the admin pages say so in red; a refused email is written down.
    ok(html.includes('class="mail-bad"') && html.includes('Email is not configured'), 'the traffic page warns in red when email is not configured');
    db.prepare("INSERT INTO mail_failures (ts, to_addr, subject, error) VALUES (?, 'x@example.com', 'Your Abundance Protocol access is ready', '550 From header sender domain not verified')").run(Date.now());
    html = await (await visit('/admin/grant', basic('test-admin-pw'))).text();
    ok(html.includes('1 email was refused') && html.includes('550 From header') && !html.includes('<style>'), 'a refused email shows on the admin pages, with its reason (and no blocked inline styles)');
    db.prepare('DELETE FROM mail_failures').run();
    const C1 = require('../lib/mail').templates.C1, someone = { name: 'Ada Lovelace', email: 'ada@example.com' };
    ok(!C1(someone, { gift: true }).text.includes('Stripe receipt') && C1(someone, {}).text.includes('Stripe receipt'), 'a gift access email promises no Stripe receipt; a paid one does');

    // Give access by hand (/admin/grant): password only, the records of a purchase at $0, lifetime, the access email.
    r = await visit('/admin/grant');
    const gr = await fetch(`${base}/admin/grant`, { method: 'POST', redirect: 'manual', headers: { 'user-agent': BROWSER, 'content-type': 'application/x-www-form-urlencoded' }, body: 'email=friend%40example.com&name=A+Friend&lifetime=1&send=1' });
    ok(r.status === 401 && gr.status === 401 && !db.prepare("SELECT 1 FROM users WHERE email = 'friend@example.com'").get(), 'giving access needs the admin password');
    // A stand-in mail server (the tests run with email off): first it accepts, later it refuses.
    const mailMod = require('../lib/mail'), realEnabled = mailMod.enabled, realTemplate = mailMod.sendTemplate, took = [];
    let accept = true;
    mailMod.enabled = () => true; mailMod.sendTemplate = async (id, u) => { took.push([id, u.email]); return accept; };
    const adminPost = (p, body) => fetch(`${base}${p}`, { method: 'POST', redirect: 'manual', headers: { 'user-agent': BROWSER, 'content-type': 'application/x-www-form-urlencoded', ...basic('test-admin-pw') }, body });
    r = await adminPost('/admin/grant', 'email=Friend%40Example.com&name=A+Friend&lifetime=1&send=1');
    html = await r.text();
    ok(took.length === 1 && took[0][0] === 'C1' && html.includes('The mail server accepted the access email'), 'the page says the access email went out only when the mail server took it');
    html = await (await adminPost('/admin/grant', 'email=friend%40example.com&lifetime=1&send=1')).text();
    ok(html.includes('already had access') && html.includes('already sent') && took.length === 1
      && db.prepare("SELECT COUNT(*) n FROM purchases WHERE user_id = (SELECT id FROM users WHERE email = 'friend@example.com')").get().n === 1, 'pressing it again adds no second purchase and sends nothing new');
    accept = false;
    html = await (await adminPost('/admin/grant/resend', 'email=friend%40example.com')).text();
    const c1 = (id) => Boolean(db.prepare("SELECT 1 FROM email_log WHERE user_id = (SELECT id FROM users WHERE email = 'friend@example.com') AND email_id = 'C1'").get());
    ok(took.length === 2 && html.includes('The email did not go out') && !c1(), 'a refused email is reported, and not marked as sent, so it can be tried again');
    accept = true;
    html = await (await adminPost('/admin/grant/resend', 'email=friend%40example.com')).text();
    ok(took.length === 3 && html.includes('(sent again)') && c1(), 'the access email can be sent again');
    mailMod.enabled = realEnabled; mailMod.sendTemplate = realTemplate;
    const gu = db.prepare("SELECT * FROM users WHERE email = 'friend@example.com'").get();
    const gp = gu && db.prepare('SELECT * FROM purchases WHERE user_id = ?').get(gu.id);
    ok(r.status === 200 && html.includes('<strong>Done.</strong>') && gu.access === 1 && gu.name === 'A Friend' && gu.daily_until > Date.now() + 90 * 365 * 864e5
      && gp.status === 'paid' && gp.amount === 0 && gp.kind === 'gift', 'giving access records a $0 paid gift with the Daily Mission for life');
    ok(Boolean(db.prepare("SELECT 1 FROM email_log WHERE user_id = ? AND email_id = 'C1'").get(gu.id)) && require('../lib/billing').dailyState(gu).state === 'lifetime', 'the access email goes out, and the account shows the Daily Mission for life');

    // The members page (/admin/members): admin only; shows the gift, password not set yet, lessons done; never journal text.
    r = await visit('/admin/members');
    ok(r.status === 401, 'the members page needs the admin password');
    db.prepare('INSERT OR IGNORE INTO progress (user_id, lesson_id, completed_at) VALUES (?, ?, ?)').run(gu.id, 'lesson-x', Date.now());
    db.prepare("INSERT OR REPLACE INTO journal (user_id, local_date, day_n, body, updated_at) VALUES (?, '2026-01-01', 1, 'SECRET-JOURNAL-TEXT', ?)").run(gu.id, Date.now());
    html = await (await visit('/admin/members', basic('test-admin-pw'))).text();
    ok(html.includes('friend@example.com') && html.includes('A Friend') && html.includes('>Gift<') && html.includes('for life') && html.includes('Not yet')
      && html.includes('1 / ') && !html.includes('SECRET-JOURNAL-TEXT') && !html.includes('<style>'), 'the members page lists the gift, shows the password not set and a lesson done, and never shows journal text');
    db.prepare('DELETE FROM journal WHERE user_id = ?').run(gu.id); db.prepare("DELETE FROM progress WHERE user_id = ? AND lesson_id = 'lesson-x'").run(gu.id);

    // Members-only meditations, and the members' own page (/app/meditations). A test catalog with one members-only track.
    const medDir = path.join(tmp, 'med'), realMed = config.MEDITATIONS_DIR;
    const cat = JSON.parse(fs.readFileSync(path.join(realMed, 'catalog.json'), 'utf8'));
    cat.tracks.push({ slug: 'stillness', title: 'Members Stillness', kind: 'Test', length: '1 hour', when: 'Any time', blurb: 'Members only test.', inside: ['A tone'], members: true, clean: 'stillness-clean.mp4' });
    fs.mkdirSync(medDir); fs.writeFileSync(path.join(medDir, 'catalog.json'), JSON.stringify(cat));
    for (const t of cat.tracks) for (const f of [t.free, t.clean]) if (f) fs.writeFileSync(path.join(medDir, f), Buffer.alloc(4000));
    config.MEDITATIONS_DIR = medDir;
    html = await (await visit('/meditations')).text();
    ok(html.includes('med-locked') && html.includes('Members Stillness') && html.includes('href="/?src=med-locked#price"') && !html.includes('/meditations/play/stillness'),
      'a members-only meditation shows locked, with the offer, to everyone else');
    r = await play('/meditations/play/stillness/clean', { range: 'bytes=0-99' }); ok(r.status === 403, 'visitors cannot play a members-only meditation');
    const mid = db.prepare("INSERT INTO users (email, access, created_at, purchased_at, daily_until) VALUES ('mo@example.com', 1, ?, ?, ?)").run(Date.now(), Date.now(), Date.now() + YEAR).lastInsertRowid;
    const tok = 'member-test-token';
    db.prepare('INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)').run(require('crypto').createHash('sha256').update(tok).digest('hex'), mid, Date.now() + 864e5);
    const mem = { cookie: `ma_session=${tok}` };
    r = await visit('/meditations', mem); ok(r.status === 303 && r.headers.get('location') === '/app/meditations', 'members are sent to their own meditations page');
    html = await (await visit('/app/meditations', mem)).text();
    ok(html.includes('/meditations/play/stillness/clean') && html.includes('/meditations/play/delta/clean') && !html.includes('data-preroll') && !html.includes('med-locked')
      && html.includes('href="/app/meditations" aria-current="page">Meditations'), "the members' page has every meditation, members-only included, uninterrupted, no ad");
    r = await play('/meditations/play/stillness/clean', { range: 'bytes=0-99', ...mem }); ok(r.status === 206, 'members can play a members-only meditation');
    r = await visit('/app/meditations'); ok(r.status === 303, "the members' page needs a signed-in member");
    config.MEDITATIONS_DIR = realMed;
    config.ADMIN_PASSWORD = '';
    r = await visit('/terms'); ok((await r.text()).includes('Visit counts:'), 'terms explain the visit counts');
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
