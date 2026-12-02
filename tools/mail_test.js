#!/usr/bin/env node
// Checks the site's email sending (SMTP2GO) from this PC, with the same code the site uses.
//
//   node tools/mail_test.js --env .env.live --check
//       signs in to the mail server and sends nothing
//   node tools/mail_test.js --env .env.live --to ADDRESS [--kind morning|welcome]
//       sends ONE sample email to ADDRESS: the morning email (default; HTML, List-Unsubscribe)
//       or the welcome email (plain text). Links point at missionabundance.ca; no member data.
//
// The password is never printed. Nothing touches the member database.
const envFile = require('./env_file');

const arg = (name) => { const i = process.argv.indexOf(name); return i > -1 ? process.argv[i + 1] : null; };
const ENV_FILE = arg('--env');
if (ENV_FILE) Object.assign(process.env, envFile.read(ENV_FILE)); // before config reads .env, so these win
// Production addresses, so the sample looks exactly like the real thing (unless the env file says otherwise).
for (const [k, v] of Object.entries({ SITE_URL: 'https://missionabundance.ca', SUPPORT_EMAIL: 'info@missionabundance.ca', MAIL_FROM: 'Mission Abundance <info@missionabundance.ca>' })) {
  if (!process.env[k] || /localhost|127\.0\.0\.1|example\.com/.test(process.env[k])) process.env[k] = v;
}
const config = require('../lib/config');
const mail = require('../lib/mail');

(async () => {
  if (!mail.enabled()) { console.error(`Email isn't set up in ${ENV_FILE || '.env'}: add SMTP_HOST, SMTP_PORT, SMTP_USER and SMTP_PASS.`); process.exit(1); }
  console.log(`Mail server: ${mail.server()} · user ${config.SMTP_USER ? 'set' : 'MISSING'} · password ${config.SMTP_PASS ? 'set' : 'MISSING'}`);
  console.log(`From: ${config.MAIL_FROM}`);
  // Without a username the server only accepts the connection, which proves nothing about sending.
  if (!config.SMTP_URL && !(config.SMTP_USER && config.SMTP_PASS)) { console.error(`✗ Paste the SMTP2GO username and password into SMTP_USER and SMTP_PASS in ${ENV_FILE || '.env'}.`); process.exit(1); }
  try { await mail.verify(); console.log('✓ Signed in to the mail server.'); }
  catch (e) { console.error(`✗ Could not sign in: ${e.message}`); process.exit(1); }

  const to = arg('--to');
  if (!to) return;
  const kind = arg('--kind') || 'morning';
  const SITE = config.SITE_URL;
  const u = { name: '', email: to };
  let ok;
  if (kind === 'welcome') {
    const t = mail.templates.C1(u, { setPasswordUrl: `${SITE}/login`, renews: { renew: '$9', code: 'CAD' } });
    ok = await mail.send(to, t.subject, t.text);
  } else {
    const stopUrl = `${SITE}/daily/stop?token=sample`;
    const m = mail.dailyMorning(u, { info: { day: 'Tuesday', headline: 'Today is a gratitude day.', teaser: 'A gratitude practice is waiting for you.' },
      stars: 3, todayUrl: `${SITE}/app/today`, prefsUrl: `${SITE}/app/reminders`, stopUrl });
    ok = await mail.sendMessage({ to, subject: m.subject, text: m.text, html: m.html, headers: {
      'List-Unsubscribe': `<${stopUrl}>, <mailto:${config.SUPPORT_EMAIL}?subject=Stop%20morning%20emails>`,
      'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
    } });
  }
  console.log(ok ? `✓ Sent the ${kind} email to ${to}.` : `✗ The ${kind} email was not sent (see the error above).`);
  process.exit(ok ? 0 : 1);
})();
