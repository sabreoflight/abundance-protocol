// Who has an account and what they've done with it, for the private /admin/members page.
// Journal text is never read here: only whether entries exist and how many.
const db = require('./db');
const { lessons } = require('./content');

function list() {
  const users = db.prepare('SELECT * FROM users ORDER BY created_at DESC').all();
  const one = (sql) => db.prepare(sql);
  const q = {
    buy: one(`SELECT kind, amount, currency, status, created_at FROM purchases WHERE user_id = ? AND status = 'paid' ORDER BY created_at ASC LIMIT 1`),
    lessons: one('SELECT COUNT(*) AS n, MAX(completed_at) AS last FROM progress WHERE user_id = ?'),
    served: one('SELECT COUNT(*) AS n, MAX(served_at) AS last FROM daily_served WHERE user_id = ?'),
    lit: one('SELECT COUNT(*) AS n, MAX(lit_at) AS last FROM daily_checkins WHERE user_id = ?'),
    journal: one('SELECT COUNT(*) AS n, MAX(updated_at) AS last FROM journal WHERE user_id = ?'),
    access: one(`SELECT sent_at FROM email_log WHERE user_id = ? AND email_id = 'C1'`),
    session: one('SELECT MAX(expires_at) AS e FROM sessions WHERE user_id = ?'),
  };
  const SESSION_MS = 60 * 864e5;
  return users.map((u) => {
    const b = q.buy.get(u.id) || null;
    const L = q.lessons.get(u.id), S = q.served.get(u.id), T = q.lit.get(u.id), J = q.journal.get(u.id);
    const sess = q.session.get(u.id).e;
    // Before last_login_at existed, an open session is the only trace of a sign-in (it was made 60 days before it expires).
    const lastLogin = u.last_login_at || (sess ? sess - SESSION_MS : null);
    const lastActive = Math.max(u.last_seen_at || 0, lastLogin || 0, L.last || 0, S.last || 0, T.last || 0, J.last || 0) || null;
    return {
      id: u.id, name: u.name || '', email: u.email, access: Boolean(u.access), joined: u.created_at,
      kind: b ? b.kind || 'first' : (u.access ? 'other' : 'none'), amount: b ? b.amount : null, currency: b ? b.currency : null,
      lifetime: Boolean(u.daily_until && u.daily_until - Date.now() > 50 * 365 * 864e5), dailyUntil: u.daily_until || null,
      passwordSet: Boolean(u.password_hash), accessEmail: (q.access.get(u.id) || {}).sent_at || null,
      lastLogin, lastActive, lessonsDone: L.n, lessonsTotal: lessons.length, missions: S.n, stars: T.n, journal: J.n,
    };
  });
}

module.exports = { list };
