#!/usr/bin/env node
// Admin commands. Run with: npm run admin -- <command> [args]
//   list                     List students and their access
//   stats                    Totals: students, active, refunded, lessons completed
//   grant <email> [name]     Give the lessons for life + a year of the Daily Mission (gifts, review copies, support)
//   revoke <email>           Remove access and sign the student out everywhere
//   reset-link <email>       Print a 60-minute password reset link (when email isn't configured)
//   set-link <email>         Print a 7-day "set your password" link for a new student
//   daily-check              Check the Daily Mission content files (content/daily) and list any problems
//   daily-runway             Entries left in each Daily Mission pool, and the date the first one runs dry
const db = require('../lib/db');
const auth = require('../lib/auth');
const config = require('../lib/config');
const { grantFromSession } = require('../lib/fulfill');

const [cmd, email, ...rest] = process.argv.slice(2);
const need = () => { if (!email) { console.error('Please give an email address.'); process.exit(1); } };
const user = () => { need(); const u = auth.findUserByEmail(email); if (!u) { console.error(`No student with email ${email}`); process.exit(1); } return u; };

switch (cmd) {
  case 'list': {
    const rows = db.prepare(`SELECT u.email, u.name, u.access, u.password_hash IS NOT NULL AS has_pw, u.purchased_at, u.daily_until, u.sub_status, u.sub_cancel_at, u.currency,
      (SELECT COUNT(*) FROM progress p WHERE p.user_id = u.id) AS done FROM users u ORDER BY u.created_at DESC`).all();
    const day = (ms) => (ms ? new Date(ms).toISOString().slice(0, 10) : '');
    console.table(rows.map((r) => ({ email: r.email, name: r.name || '', access: r.access ? 'yes' : 'no', password: r.has_pw ? 'set' : 'not yet',
      purchased: day(r.purchased_at), lessons: r.done, daily_until: day(r.daily_until),
      renews: r.daily_until ? (r.sub_cancel_at || r.sub_status === 'canceled' ? 'no' : r.sub_status ? 'yes' : '') : '', currency: (r.currency || '').toUpperCase() })));
    break;
  }
  case 'stats': {
    const q = (sql) => db.prepare(sql).get().n;
    console.log({
      students: q('SELECT COUNT(*) n FROM users'),
      active: q('SELECT COUNT(*) n FROM users WHERE access = 1'),
      paidPurchases: q("SELECT COUNT(*) n FROM purchases WHERE status = 'paid'"),
      firstPayments: q("SELECT COUNT(*) n FROM purchases WHERE status = 'paid' AND kind = 'first'"),
      renewals: q("SELECT COUNT(*) n FROM purchases WHERE status = 'paid' AND kind = 'renewal'"),
      dailyActive: db.prepare('SELECT COUNT(*) n FROM users WHERE daily_until > ?').get(Date.now()).n,
      gifts: q("SELECT COUNT(*) n FROM purchases WHERE status = 'gift'"),
      revenueUSD: (db.prepare("SELECT COALESCE(SUM(amount),0) n FROM purchases WHERE status = 'paid' AND COALESCE(currency, 'usd') = 'usd'").get().n / 100).toFixed(2),
      revenueCAD: (db.prepare("SELECT COALESCE(SUM(amount),0) n FROM purchases WHERE status = 'paid' AND currency = 'cad'").get().n / 100).toFixed(2),
      refunded: q("SELECT COUNT(*) n FROM purchases WHERE status = 'refunded'"),
      lessonsCompleted: q('SELECT COUNT(*) n FROM progress'),
    });
    break;
  }
  case 'grant': {
    need();
    const { user: u } = grantFromSession({ id: `cs_manual_${Date.now()}`, email, name: rest.join(' ') || null, payment_intent: null, amount_total: 0, currency: 'usd', status: 'gift', kind: 'gift', dailyYear: true });
    console.log(`Access granted to ${u.email}.`);
    if (!u.password_hash) console.log(`Send them this link to set a password (valid 7 days):\n${config.SITE_URL}/set-password?token=${auth.issueToken(u.id, 'set', 7 * 24 * 60)}`);
    break;
  }
  case 'revoke': {
    const u = user();
    db.prepare('UPDATE users SET access = 0 WHERE id = ?').run(u.id);
    auth.destroyAllSessions(u.id);
    console.log(`Access revoked for ${u.email}.`);
    break;
  }
  case 'reset-link': {
    const u = user();
    console.log(`${config.SITE_URL}/reset?token=${auth.issueToken(u.id, 'reset', 60)}`);
    break;
  }
  case 'set-link': {
    const u = user();
    console.log(`${config.SITE_URL}/set-password?token=${auth.issueToken(u.id, 'set', 7 * 24 * 60)}`);
    break;
  }
  case 'daily-check': {
    const daily = require('../lib/daily');
    const c = daily.contentInfo();
    for (const [t, pool] of Object.entries(c.pools)) console.log(`${daily.THEMES[t].day.padEnd(10)} ${t.padEnd(10)} ${pool.length} entr${pool.length === 1 ? 'y' : 'ies'}`);
    console.log(`Reserve    ${c.reserve.length} light day(s)`);
    console.log(`Sources    ${Object.values(c.sources).filter((x) => x.use === 'quote').length} cleared for quotes, ${Object.values(c.sources).filter((x) => x.use !== 'quote').length} ideas-only`);
    if (c.errors.length) { console.log(`\n${c.errors.length} problem(s), these entries are left out:\n  ${c.errors.join('\n  ')}`); process.exitCode = 1; }
    else console.log('\nNo problems.');
    break;
  }
  case 'daily-runway': {
    const r = require('../lib/daily').runway();
    console.table(Object.fromEntries(Object.entries(r.themes).map(([t, x]) => [t, { day: x.day, entries: x.pool, 'most used by one member': x.maxUsed, left: x.left, 'runs dry on': x.runsDryOn }])));
    console.log(`First pool to run dry: ${r.firstDry.theme} on ${r.firstDry.on} (${r.firstDry.daysLeft} days). Reserve light days: ${r.reserve}.`);
    console.log(r.ok ? 'OK: every pool lasts more than 30 days.' : 'WARNING: a pool runs dry within 30 days. Add entries (see content/daily/README.md).');
    break;
  }
  default:
    console.log('Commands: list | stats | grant <email> [name] | revoke <email> | reset-link <email> | set-link <email> | daily-check | daily-runway');
}
