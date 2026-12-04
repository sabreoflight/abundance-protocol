// Daily Mission emails (build brief §3.6), run every 10 minutes from server.js.
//
// Morning email: one per member per local day, after their chosen send time, while the Daily
// Mission is paid for and email is on. An invitation only: theme, teaser, button, star count.
// Never the quote, the mission or anything from the journal. Every email carries a one-click
// stop link and List-Unsubscribe headers (CASL, and good for deliverability).
//
// Renewal reminder (C8): about 7 days before each yearly charge, once per renewal, for members
// whose subscription will renew. Sent even if morning emails are off: it's about their money.
const db = require('./db');
const config = require('./config');
const mail = require('./mail');
const daily = require('./daily');
const pricing = require('./pricing');

const HOUR = 36e5, DAY = 864e5;
const url = (p) => `${config.SITE_URL}${p}`;
const longDate = (tz, at) => new Date(at).toLocaleDateString('en-CA', { timeZone: tz, weekday: 'long', month: 'long', day: 'numeric' });
let capWarnedOn = '';

// Pass `send` to override delivery (tests). By default nothing is sent while email isn't configured.
async function runMorningEmails({ now = Date.now(), send = mail.enabled() ? mail.sendMessage : null } = {}) {
  if (!send) return { sent: 0, skipped: 'email not configured' };
  const members = db.prepare('SELECT * FROM users WHERE access = 1 AND daily_until > ?').all(now);
  let already = db.prepare('SELECT COUNT(*) n FROM daily_email_log WHERE sent_at > ?').get(now - DAY).n;
  let sent = 0;
  for (const u of members) {
    const p = daily.ensurePrefs(u, { now });
    if (!p.email_on) continue;
    const s = daily.sky(u, now); // status plus the star count (status alone has no .lit: emails said "undefined stars")
    if (s.lapsed) continue;
    const sendAt = daily.zonedTime(p.tz, s.today, p.send_hour, p.send_minute);
    if (now < sendAt) continue;                    // not their send time yet
    if (now > sendAt + 12 * HOUR) continue;        // too late in the day (e.g. the server was down): skip, don't nag at night
    if (daily.startedAt(u) >= sendAt) continue;    // joined after this morning's send time: they're already on the site
    if (db.prepare('SELECT 1 FROM daily_email_log WHERE user_id = ? AND local_date = ?').get(u.id, s.today)) continue;
    if (already >= config.DAILY_EMAIL_CAP) {
      if (capWarnedOn !== s.today) { capWarnedOn = s.today; console.warn(`[daily-email] reached the cap of ${config.DAILY_EMAIL_CAP} emails in 24 hours (DAILY_EMAIL_CAP). The rest wait until tomorrow. Time for a paid email plan.`); }
      break;
    }
    // Log first, so a crash can never send twice.
    db.prepare('INSERT OR IGNORE INTO daily_email_log (user_id, local_date, sent_at) VALUES (?, ?, ?)').run(u.id, s.today, now);
    const stopUrl = url(`/daily/stop?token=${p.stop_token}`);
    const m = mail.dailyMorning(u, { info: daily.THEMES[s.theme], stars: s.lit, todayUrl: url('/app/today'), prefsUrl: url('/app/reminders'), stopUrl });
    await send({ to: u.email, subject: m.subject, text: m.text, html: m.html, headers: {
      'List-Unsubscribe': `<${stopUrl}>, <mailto:${config.SUPPORT_EMAIL}?subject=Stop%20morning%20emails>`,
      'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
    } });
    sent++; already++;
  }
  return { sent };
}

async function runRenewalReminders({ now = Date.now(), send = mail.enabled() ? (to, t) => mail.sendTemplate('C8', to, t) : null } = {}) {
  if (!send) return { sent: 0, skipped: 'email not configured' };
  const due = db.prepare(`SELECT * FROM users WHERE access = 1 AND stripe_subscription_id IS NOT NULL
    AND COALESCE(sub_status, 'active') IN ('active', 'trialing') AND sub_cancel_at IS NULL
    AND daily_until > ? AND daily_until <= ?`).all(now + DAY, now + 7 * DAY + HOUR);
  let sent = 0;
  for (const u of due) {
    const tz = daily.ensurePrefs(u, { now }).tz;
    const key = `C8:${daily.localDate(tz, u.daily_until)}`; // once per renewal date
    if (db.prepare('SELECT 1 FROM email_log WHERE user_id = ? AND email_id = ?').get(u.id, key)) continue;
    db.prepare('INSERT OR IGNORE INTO email_log (user_id, email_id, sent_at) VALUES (?, ?, ?)').run(u.id, key, now);
    const p = pricing.labels(u.currency || 'usd');
    await send(u, { renewalDate: longDate(tz, u.daily_until), renew: `${p.renew || '$9'} ${p.code}`.trim() });
    sent++;
  }
  return { sent };
}

module.exports = { runMorningEmails, runRenewalReminders };
