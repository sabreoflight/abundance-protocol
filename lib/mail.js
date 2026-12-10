// Email: sends through SMTP when SMTP_URL is set; otherwise logs to the console
// so the site still works end to end (the welcome page lets buyers set a password directly).
const fs = require('fs');
const crypto = require('crypto');
const nodemailer = require('nodemailer');
const config = require('./config');

// DKIM: signed in-process, since the cPanel host does no MTA-level signing
// (same key/selector already published for humanplanetmedia.com's other apps).
const dkim = (config.DKIM_DOMAIN && config.DKIM_PRIVATE_KEY_PATH && fs.existsSync(config.DKIM_PRIVATE_KEY_PATH))
  ? { domainName: config.DKIM_DOMAIN, keySelector: config.DKIM_SELECTOR, privateKey: fs.readFileSync(config.DKIM_PRIVATE_KEY_PATH, 'utf8') }
  : undefined;

// SMTP_URL, or SMTP_HOST + SMTP_PORT + SMTP_USER + SMTP_PASS. Port 465 is TLS from the start; any
// other port must upgrade with STARTTLS (requireTLS), so the password never crosses in the clear.
const smtp = config.SMTP_URL ? { url: config.SMTP_URL }
  : config.SMTP_HOST ? { host: config.SMTP_HOST, port: config.SMTP_PORT, secure: config.SMTP_PORT === 465, requireTLS: config.SMTP_PORT !== 465,
    auth: config.SMTP_USER ? { user: config.SMTP_USER, pass: config.SMTP_PASS } : undefined }
  : null;
const transport = smtp ? nodemailer.createTransport({ ...smtp, dkim }) : null;
const enabled = () => Boolean(transport);

// Mail health, shown in red on the admin pages. Every refused email is written down (table mail_failures), because
// a refused email used to vanish without a trace: on 2026-12-08 four days of mail failed unseen (MAIL_FROM missing).
// The site never refuses to start over mail: on Render a crash at start would take the whole site down.
const db = require('./db');
db.exec('CREATE TABLE IF NOT EXISTS mail_failures (id INTEGER PRIMARY KEY, ts INTEGER NOT NULL, to_addr TEXT, subject TEXT, error TEXT)');
function noteFailure(to, subject, err) {
  console.error('[mail error]', err);
  try { db.prepare('INSERT INTO mail_failures (ts, to_addr, subject, error) VALUES (?, ?, ?, ?)').run(Date.now(), String(to || ''), String(subject || '').slice(0, 200), String(err || '').slice(0, 300)); } catch { /* never let logging break sending */ }
}
// What is wrong with the mail settings, or '' when nothing is.
function configProblem() {
  if (!transport) return 'Email is not configured on this server (no SMTP_HOST or SMTP_URL), so no email goes out.';
  if (/example\.(com|org|net)/i.test(config.MAIL_FROM)) return `MAIL_FROM is the placeholder (${config.MAIL_FROM}). The mail server refuses every email until MAIL_FROM is set to Mission Abundance <info@missionabundance.ca> on Render.`;
  return '';
}
let verifyProblem = '';
// Sign in to the mail server once at start (sends nothing), so a wrong password shows up before a buyer's email does.
const checkOnStart = () => { if (transport && !configProblem()) transport.verify().then(() => { verifyProblem = ''; }).catch((e) => { verifyProblem = `The mail server refused the sign-in when the site started: ${e.message}`; noteFailure('', '(sign-in check)', e.message); }); };
function health(days = 7) {
  const since = Date.now() - days * 864e5;
  const row = db.prepare('SELECT COUNT(*) n, MAX(ts) last FROM mail_failures WHERE ts > ?').get(since);
  const lastErr = row.n ? db.prepare('SELECT * FROM mail_failures ORDER BY ts DESC LIMIT 1').get() : null;
  return { problem: configProblem() || verifyProblem, failures: row.n, last: lastErr, days };
}
// Signs in to the mail server without sending anything (tools/mail_test.js --check).
const verify = () => (transport ? transport.verify() : Promise.reject(new Error('Email is not configured (SMTP_HOST or SMTP_URL)')));
const server = () => (config.SMTP_URL ? config.SMTP_URL.replace(/\/\/[^@]*@/, '//') : `${config.SMTP_HOST}:${config.SMTP_PORT}`);

async function send(to, subject, text) {
  if (!transport) {
    console.log(`[mail disabled] To: ${to}\nSubject: ${subject}\n${text}\n`);
    return false;
  }
  try {
    await transport.sendMail({ from: config.MAIL_FROM, to, subject, text });
    return true;
  } catch (err) {
    noteFailure(to, subject, err.message);
    return false;
  }
}

// Rich messages (the Daily Mission email): HTML plus plain text, with extra headers such as List-Unsubscribe.
async function sendMessage({ to, subject, text, html, headers = {} }) {
  if (!transport) {
    console.log(`[mail disabled] To: ${to}
Subject: ${subject}
${text}
`);
    return false;
  }
  try {
    await transport.sendMail({ from: config.MAIL_FROM, to, subject, text, html, headers });
    return true;
  } catch (err) {
    noteFailure(to, subject, err.message);
    return false;
  }
}

const first = (u) => (u.name || '').split(' ')[0] || 'there';
const url = (p) => `${config.SITE_URL}${p}`;
const sig = '\n\nMission Abundance';
// CASL: every email names the sender with a mailing address and a way to reach us (s.6(2) and the CRTC
// regulations; s.6(6) excuses transactional messages from consent only, not from this). The onboarding
// emails C2-C6 are optional, so they also carry a one-click unsubscribe (link + List-Unsubscribe-Post).
const site = () => config.SITE_URL.replace(/^https?:\/\//, '');
const ident = () => `Mission Abundance · ${config.MAIL_ADDRESS} · ${site()} · ${config.SUPPORT_EMAIL}`;
const OPTIONAL = new Set(['C2', 'C3', 'C4', 'C5', 'C6']);
// Signed per-user token for /email/stop: no table, can't be guessed or used for anyone else.
const tipsSig = (id) => crypto.createHmac('sha256', config.SESSION_SECRET || 'dev-only-secret').update(`tips:${id}`).digest('base64url').slice(0, 24);
const tipsToken = (id) => `${id}.${tipsSig(id)}`;
const tipsUser = (token) => {
  const [id, sig] = String(token || '').split('.');
  if (!Number(id) || !sig || sig.length !== 24) return 0;
  return crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(tipsSig(Number(id)))) ? Number(id) : 0;
};
const tipsStopUrl = (u) => url(`/email/stop?u=${tipsToken(u.id)}`);
const footer = (id, u) => `\n\n--\n${ident()}` + (OPTIONAL.has(id) ? `\nUnsubscribe from these emails (one click): ${tipsStopUrl(u)}` : '');

// Copy from course_copy.md, Part C.
const templates = {
  // renews: pricing labels for $19 buyers (null for the old $9 one-time purchase and gifts).
  C1: (u, { setPasswordUrl, renews, gift = false }) => ({
    subject: 'Your Abundance Protocol access is ready',
    text: `Hi ${first(u)},\n\nThank you for joining the Abundance Protocol. ` +
      (renews ? 'The lessons are yours for life, and your first year of the Daily Mission starts today.\n\n' : 'Your lifetime access is ready.\n\n') +
      (setPasswordUrl ? `Set your password and sign in:\n${setPasswordUrl}\n\n` : `Sign in:\n${url('/login')}\n\n`) +
      `Your login email: ${u.email}\n\nStart with Start Here, then Lesson 1, The Foundation. It takes under eight minutes.\n\n` +
      `One small suggestion: watch your first lesson somewhere quiet, with headphones if you can.\n\nWelcome,\nMission Abundance\n\n` +
      (gift ? 'A question or a problem? Just reply to this email.' : `Receipt: your Stripe receipt arrives separately. A question or a problem? Just reply to this email.`) +
      (renews ? `\n\nYour Daily Mission renews at ${renews.renew} ${renews.code} a year after the first. You can update your card or cancel any time from your account: ${url('/account')}` : ''),
  }),
  C2: (u) => ({
    subject: 'The first five minutes',
    text: `Hi ${first(u)},\n\nIf you haven't started yet, today is a good day. Lesson 1, The Foundation, takes less than eight minutes.\n\n` +
      `Here's the only thing to remember from it: you don't take value from others. You bring new value into existence.\n\n` +
      `Watch it, print the worksheet, and read the affirmation tomorrow morning.\n\n${url('/app')}${sig}`,
  }),
  C3: (u) => ({
    subject: "Feeling abundant doesn't wait for more",
    text: `Hi ${first(u)},\n\nLesson 2, Choosing Abundance, holds the heart of the whole Protocol: gratitude is the bridge from lack to abundance, even before the facts change.\n\n` +
      `Try this before you open anything else tomorrow: name three things you already have. Then give thanks for one more thing that's on its way.\n\n` +
      `That's it. Five seconds. It changes the whole room.\n\n${url('/app')}${sig}`,
  }),
  C4: (u) => ({
    subject: 'Notice. Name. Bless.',
    text: `Hi ${first(u)},\n\nBy now you may have reached Lesson 4, Release the Contest, or you may not have. Both are fine. There is no race here.\n\n` +
      `If comparison crept in this week, here's the three-step practice from Lesson 4: notice the comparison, name it gently, and bless that person silently and sincerely. Then watch what happens to your own light.\n\n` +
      `Keep going at your pace:\n${url('/app')}${sig}`,
  }),
  C5: (u) => ({
    subject: 'Your five minutes, every morning',
    text: `Hi ${first(u)},\n\nEverything in the Protocol comes together in Lesson 8, The Morning Practice: five minutes, seven movements, one for each step.\n\n` +
      `This is the part that changes things: not watching once, but returning every morning.\n\n` +
      `Print your 30-day tracker, put it where you'll see it, and mark each morning you show up. Missed a day? Begin again. There's no streak to protect.\n\n${url('/app')}${sig}`,
  }),
  C6: (u) => ({
    subject: 'Thirty mornings',
    text: `Hi ${first(u)},\n\nIt's been about a month since you began. We'd love to know one thing: what's different?\n\n` +
      `Just reply with a sentence. We read every one. With your permission, we may share a few words (first name only) to help others find the Protocol.\n\nChoose abundance,\nMission Abundance`,
  }),
  // C7: first payment (or the old $9 purchase) refunded. C7R: a yearly renewal refunded.
  C7: (u, { amount }) => ({
    subject: 'Your refund is on its way',
    text: `Hi ${first(u)},\n\nYour refund of ${amount} has been issued and should appear within 5–10 business days, depending on your bank. ` +
      (u.stripe_subscription_id ? 'Your access to the lessons and the Daily Mission has been closed, and nothing will renew.\n\n' : 'Your course access has been closed.\n\n') +
      `Thank you for trying the Protocol. We wish you well.${sig}`,
  }),
  C7R: (u, { amount }) => ({
    subject: 'Your refund is on its way',
    text: `Hi ${first(u)},\n\nYour refund of ${amount} has been issued and should appear within 5–10 business days, depending on your bank. Your Daily Mission has ended and won't renew.\n\n` +
      `The lessons are still yours, whenever you'd like them:\n${url('/app')}${sig}`,
  }),
  // C8: about 7 days before each yearly renewal (the sending job arrives in Phase 5).
  C8: (u, { renewalDate, renew }) => ({
    subject: `Your Daily Mission renews on ${renewalDate}`,
    text: `Hi ${first(u)},\n\nA quick note: your Daily Mission renews on ${renewalDate} for ${renew}, so your morning pages and emails keep coming for another year.\n\n` +
      `There's nothing to do if you'd like to keep going. To update your card or cancel, visit your account:\n${url('/account')}\n\n` +
      `If you cancel, the lessons and your journal stay yours.${sig}`,
  }),
  RESET: (u, { resetUrl }) => ({
    subject: 'Reset your Abundance Protocol password',
    text: `Hi ${first(u)},\n\nUse this link to choose a new password:\n${resetUrl}\n\nIt expires in 60 minutes. If you didn't ask for this, you can ignore this email.${sig}`,
  }),
};

// The Daily Mission morning email (build brief §3.6): an invitation, never the content.
// Names the day's theme, gives the teaser and a button, and the member's star count.
// Never the quote, the mission or anything from their journal.
const escHtml = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
function dailyMorning(u, { info, stars, todayUrl, prefsUrl, stopUrl }) {
  const subject = `Your ${info.day} mission is ready`;
  const starLine = stars === 0 ? "Today's star is waiting to be lit." : `Your sky has ${stars} ${stars === 1 ? 'star' : 'stars'}. Today's is waiting to be lit.`;
  const text = `Good morning, ${first(u)}.\n\n${info.headline}\n${info.teaser} It takes about five minutes.\n\nOpen today's mission:\n${todayUrl}\n\n${starLine}\n\n` +
    `--\nYou're getting this because you joined the Abundance Protocol.\nChange the time: ${prefsUrl}\nStop morning emails (one click): ${stopUrl}\n${ident()}`;
  const html = `<!doctype html><html><body style="margin:0;background:#f7f5ef;padding:24px 12px;font-family:Karla,Helvetica,Arial,sans-serif;color:#1d1d1f">
<div style="max-width:560px;margin:0 auto;background:#ffffff;border:1px solid #e2ded3;border-radius:14px;overflow:hidden">
<div style="padding:28px 32px 8px"><p style="margin:0 0 6px;color:#6b675e;font-size:15px">Good morning, ${escHtml(first(u))}.</p>
<h1 style="margin:0 0 12px;font-family:Spectral,Georgia,serif;font-weight:400;font-size:28px;line-height:1.2">${escHtml(info.headline)}</h1>
<p style="margin:0 0 22px;font-size:18px;line-height:1.5">${escHtml(info.teaser)} It takes about five minutes.</p>
<p style="margin:0 0 22px"><a href="${escHtml(todayUrl)}" style="display:inline-block;background:#0b1024;color:#f2c46d;text-decoration:none;border-radius:8px;padding:12px 20px;font-weight:700">Open today's mission</a></p>
<p style="margin:0 0 24px;color:#6b675e;font-size:15px">${escHtml(starLine)}</p></div>
<div style="padding:16px 32px;border-top:1px solid #e2ded3;font-size:13px;color:#6b675e">You're getting this because you joined the Abundance Protocol.
<a href="${escHtml(prefsUrl)}" style="color:#3d3a8f">Change the time</a> · <a href="${escHtml(stopUrl)}" style="color:#3d3a8f">Stop morning emails</a><br>${escHtml(ident())}</div>
</div></body></html>`;
  return { subject, text, html };
}

async function sendTemplate(id, user, data = {}) {
  const t = templates[id](user, data);
  const text = t.text + footer(id, user);
  if (!OPTIONAL.has(id)) return send(user.email, t.subject, text);
  const stop = tipsStopUrl(user);
  return sendMessage({ to: user.email, subject: t.subject, text,
    headers: { 'List-Unsubscribe': `<${stop}>`, 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' } });
}

module.exports = { enabled, verify, health, configProblem, checkOnStart, server, send, sendMessage, sendTemplate, templates, dailyMorning, tipsUser };
