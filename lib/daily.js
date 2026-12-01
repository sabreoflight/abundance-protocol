// The Daily Mission: which day it is for a member, what they may see, and what they're served.
//
// Rules (build brief §3.1):
//  - Day 1 is the member's own start date, in their own time zone; a new day opens at local midnight.
//  - Look back, never ahead: days after today return no content, only (for tomorrow) the theme and a teaser.
//  - The theme comes from the real weekday; day numbers count from the start date, forever.
//  - Each morning a member gets the next entry in that weekday's pool they haven't had. Nothing repeats.
//    If a pool runs dry: a reserve light day, then a plain fallback, with a warning. Never an error.
//  - After the Daily Mission lapses (past daily_until), no new days are served; earlier days stay readable.
//  - Begin again restarts numbering at Day 1 (journal and served history are kept, so nothing repeats).
// Journal text is private: it is never logged, emailed or sent anywhere.
const crypto = require('crypto');
const db = require('./db');
const config = require('./config');
const { lessons } = require('./content');
const dailyContent = require('./dailyContent');

const lesson = (n) => ({ n, slug: lessons[n - 1].slug, title: lessons[n - 1].title });
// Copy: the approved mockup (docs/mockups/daily-mission-mockup.html) and build brief §3.2.
const THEMES = {
  vision: { day: 'Monday', label: 'Vision', step: 'Step 3 · The Clear Vision', lessons: [lesson(3)],
    teaser: 'A new picture to hold.', headline: 'Today is a vision day.' },
  gratitude: { day: 'Tuesday', label: 'Gratitude', step: 'Step 2 · Choosing Abundance', lessons: [lesson(2)],
    teaser: 'A gratitude practice is waiting for you.', headline: 'Today is a gratitude day.' },
  release: { day: 'Wednesday', label: 'Release the contest', step: 'Steps 1 and 4 · The Foundation, Release the Contest', lessons: [lesson(1), lesson(4)],
    teaser: 'A way to step out of the race.', headline: 'Today, step out of the race.' },
  work: { day: 'Thursday', label: 'The daily work', step: 'Step 5 · The Daily Work', lessons: [lesson(5)],
    teaser: 'A day of quiet, finished work.', headline: 'Today is for quiet, finished work.' },
  give: { day: 'Friday', label: 'Give first', step: 'Step 6 · Give First', lessons: [lesson(6)],
    teaser: 'Something to give away.', headline: 'Today is a giving day.' },
  unhurried: { day: 'Saturday', label: 'Unhurried', step: 'Step 7 · Unhurried', lessons: [lesson(7)],
    teaser: 'An invitation to slow down.', headline: 'Today, slow down.' },
  lookback: { day: 'Sunday', label: 'Look back', step: 'Step 8 · The Morning Practice', lessons: [lesson(8)],
    teaser: "Your week's stars are waiting to be read.", headline: 'Today, look back on your week.' },
};
const BY_WEEKDAY = ['lookback', 'vision', 'gratitude', 'release', 'work', 'give', 'unhurried']; // getUTCDay(): 0 = Sunday
const MORNING_PRACTICE = lesson(8);
const DEFAULT_TZ = 'America/Toronto';

// ---------- Content ----------
let C = dailyContent.load(config.DAILY_CONTENT_DIR);
if (C.errors.length) console.warn(`[daily] ${C.errors.length} content problem(s); run "npm run admin -- daily-check":\n  ${C.errors.join('\n  ')}`);
const reload = (dir = config.DAILY_CONTENT_DIR) => { C = dailyContent.load(dir); return C; };
const contentInfo = () => C;
const fallbackEntry = () => ({ id: 'fallback', light: true, quote: '', by: '', reflection: '', prompt: '',
  mission: `Take five quiet minutes for the Morning Practice (Lesson 8, ${MORNING_PRACTICE.title}).` });
const entryById = (id) => C.byId.get(id) || fallbackEntry();

// ---------- Dates (all YYYY-MM-DD in the member's time zone) ----------
const validTz = (tz) => { try { new Intl.DateTimeFormat('en-CA', { timeZone: tz }); return Boolean(tz); } catch { return false; } };
const localDate = (tz, at = Date.now()) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(at));
const toUTC = (d) => Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10));
const addDays = (d, n) => new Date(toUTC(d) + n * 864e5).toISOString().slice(0, 10);
const diffDays = (a, b) => Math.round((toUTC(b) - toUTC(a)) / 864e5);
const themeOf = (d) => BY_WEEKDAY[new Date(toUTC(d)).getUTCDay()];

// ---------- Member preferences ----------
const getPrefs = (userId) => db.prepare('SELECT * FROM daily_prefs WHERE user_id = ?').get(userId);

// Created on first use. Day 1 is the date the Daily Mission was bought (or gifted), in the member's zone.
function ensurePrefs(user, { tz, now = Date.now() } = {}) {
  const existing = getPrefs(user.id);
  if (existing) return existing;
  const zone = validTz(tz) ? tz : DEFAULT_TZ;
  const startedAt = db.prepare(`SELECT MIN(created_at) t FROM purchases WHERE user_id = ?
    AND kind IN ('first', 'daily-start', 'gift') AND status IN ('paid', 'gift')`).get(user.id).t || now;
  db.prepare('INSERT OR IGNORE INTO daily_prefs (user_id, tz, start_date, stop_token, created_at) VALUES (?, ?, ?, ?, ?)')
    .run(user.id, zone, localDate(zone, Math.min(startedAt, now)), crypto.randomBytes(18).toString('base64url'), now);
  return getPrefs(user.id);
}

// Email on/off, send time and time zone. A zone change never moves Day 1 into the future.
// `auto` marks a browser-detected zone, which never overrides one the member chose.
function setPrefs(user, { tz, emailOn, sendHour, sendMinute, auto = false } = {}, now = Date.now()) {
  const p = ensurePrefs(user, { now });
  if (tz !== undefined && validTz(tz) && !(auto && !p.tz_auto)) {
    const today = localDate(tz, now);
    db.prepare('UPDATE daily_prefs SET tz = ?, tz_auto = ?, start_date = MIN(start_date, ?) WHERE user_id = ?').run(tz, auto ? 1 : 0, today, user.id);
  }
  if (emailOn !== undefined) db.prepare('UPDATE daily_prefs SET email_on = ? WHERE user_id = ?').run(emailOn ? 1 : 0, user.id);
  const h = Number(sendHour), m = Number(sendMinute);
  if (sendHour !== undefined && Number.isInteger(h) && h >= 0 && h <= 23) db.prepare('UPDATE daily_prefs SET send_hour = ? WHERE user_id = ?').run(h, user.id);
  if (sendMinute !== undefined && Number.isInteger(m) && m >= 0 && m <= 59) db.prepare('UPDATE daily_prefs SET send_minute = ? WHERE user_id = ?').run(m, user.id);
  return getPrefs(user.id);
}

// When the member's Daily Mission began (first $19 purchase, Daily-only start or gift).
function startedAt(user) {
  return db.prepare(`SELECT MIN(created_at) t FROM purchases WHERE user_id = ?
    AND kind IN ('first', 'daily-start', 'gift') AND status IN ('paid', 'gift')`).get(user.id).t || getPrefs(user.id)?.created_at || Date.now();
}

// The UTC instant of a wall-clock time on a local date in a time zone (DST-safe).
function tzOffset(tz, at) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit' }).formatToParts(new Date(at)).map((x) => [x.type, x.value]));
  return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second) - Math.floor(at / 1000) * 1000;
}
function zonedTime(tz, date, hour, minute) {
  const wall = Date.UTC(+date.slice(0, 4), +date.slice(5, 7) - 1, +date.slice(8, 10), hour, minute);
  const first = wall - tzOffset(tz, wall);
  return wall - tzOffset(tz, first);
}

// ---------- Where a member is today ----------
function status(user, now = Date.now()) {
  const p = ensurePrefs(user, { now });
  const today = localDate(p.tz, now);
  const paidThrough = user.daily_until ? localDate(p.tz, user.daily_until - 1) : null; // last local date paid for
  return { prefs: p, tz: p.tz, start: p.start_date, today, n: diffDays(p.start_date, today) + 1,
    theme: themeOf(today), paidThrough, lapsed: !paidThrough || today > paidThrough };
}

const getServed = (userId, date) => db.prepare('SELECT * FROM daily_served WHERE user_id = ? AND local_date = ?').get(userId, date);

function serve(userId, date, n, theme) {
  const used = new Set(db.prepare('SELECT entry_id FROM daily_served WHERE user_id = ?').all(userId).map((r) => r.entry_id));
  let entry = C.pools[theme].find((e) => !used.has(e.id));
  if (!entry) {
    entry = C.reserve.find((e) => !used.has(e.id));
    console.warn(`[daily] the ${theme} pool ran dry for member ${userId}: ${entry ? `serving reserve ${entry.id}` : 'reserve is empty too, serving the plain fallback'}. Add entries.`);
  }
  db.prepare('INSERT OR IGNORE INTO daily_served (user_id, local_date, day_n, theme, entry_id, served_at) VALUES (?, ?, ?, ?, ?, ?)')
    .run(userId, date, n, theme, entry ? entry.id : `fallback:${date}`, Date.now());
  return entryById(getServed(userId, date).entry_id);
}

// One day of a member's practice. status: 'today' | 'past' | 'future' | 'lapsed' | 'none'.
// Content (entry) is returned only for today and earlier days, and never after the paid period.
function day(user, n, now = Date.now()) {
  const s = status(user, now);
  n = Number(n);
  if (!Number.isInteger(n) || n < 1) return { n, status: 'none', todayN: s.n };
  const date = addDays(s.start, n - 1);
  const theme = themeOf(date);
  const base = { n, date, theme, info: THEMES[theme], todayN: s.n, tz: s.tz };
  if (n > s.n) return { ...base, status: 'future', teaser: n === s.n + 1 ? THEMES[theme].teaser : null };
  const served = getServed(user.id, date);
  if (!served && s.lapsed && (!s.paidThrough || date > s.paidThrough)) return { ...base, status: 'lapsed' };
  const entry = served ? entryById(served.entry_id) : serve(user.id, date, n, theme);
  const c = db.prepare('SELECT late FROM daily_checkins WHERE user_id = ? AND local_date = ?').get(user.id, date);
  const lit = Boolean(c && !c.late), soft = Boolean(c && c.late);
  const j = db.prepare('SELECT body FROM journal WHERE user_id = ? AND local_date = ?').get(user.id, date);
  return { ...base, status: n === s.n ? 'today' : 'past', entry, lit, soft, journal: j ? j.body : '' };
}

// Tomorrow's theme and teaser only (never its content).
function tomorrow(user, now = Date.now()) {
  const s = status(user, now);
  const date = addDays(s.today, 1);
  const theme = themeOf(date);
  return { n: s.n + 1, date, theme, info: THEMES[theme], teaser: THEMES[theme].teaser };
}

// "Light today's star": today only, and only while the Daily Mission is active.
function lightToday(user, now = Date.now()) {
  const d = day(user, status(user, now).n, now);
  if (d.status !== 'today') return false;
  db.prepare('INSERT OR IGNORE INTO daily_checkins (user_id, local_date, day_n, lit_at) VALUES (?, ?, ?, ?)').run(user.id, d.date, d.n, now);
  return true;
}

// Reading a missed morning later lights its star softly (never the full gold of showing up that day).
function readLater(user, n, now = Date.now()) {
  const d = day(user, n, now);
  if (d.status !== 'past' || d.lit || d.soft) return false;
  db.prepare('INSERT OR IGNORE INTO daily_checkins (user_id, local_date, day_n, lit_at, late) VALUES (?, ?, ?, ?, 1)').run(user.id, d.date, d.n, now);
  return true;
}

// Private journal: today or any earlier day the member can read. Empty text deletes the note.
function saveJournal(user, n, body, now = Date.now()) {
  const d = day(user, n, now);
  if (d.status !== 'today' && d.status !== 'past') return false;
  const text = String(body ?? '').replace(/\r\n/g, '\n').trim().slice(0, 10000);
  if (!text) db.prepare('DELETE FROM journal WHERE user_id = ? AND local_date = ?').run(user.id, d.date);
  else db.prepare(`INSERT INTO journal (user_id, local_date, day_n, body, updated_at) VALUES (?, ?, ?, ?, ?)
    ON CONFLICT (user_id, local_date) DO UPDATE SET body = excluded.body, updated_at = excluded.updated_at`).run(user.id, d.date, d.n, text, now);
  return true;
}

// Begin again: today becomes Day 1 with a fresh sky. Journal and served history are kept.
function beginAgain(user, now = Date.now()) {
  const s = status(user, now);
  db.prepare('UPDATE daily_prefs SET start_date = ? WHERE user_id = ?').run(s.today, user.id);
  return status(user, now);
}

// ---------- Sky and journal ----------
// Star state for any day number: 'lit' (showed up), 'soft' (missed, read later), 'today' (open, not lit yet), 'missed', 'ahead'.
// Days after a lapse count as quiet (missed) mornings. Only days since the current Day 1 count.
function sky(user, now = Date.now()) {
  const s = status(user, now);
  const rows = db.prepare('SELECT local_date, late FROM daily_checkins WHERE user_id = ? AND local_date >= ? AND local_date <= ?').all(user.id, s.start, s.today);
  const litDates = new Set(rows.filter((r) => !r.late).map((r) => r.local_date));
  const softDates = new Set(rows.filter((r) => r.late).map((r) => r.local_date));
  const dateOf = (n) => addDays(s.start, n - 1);
  const stateOf = (n) => {
    if (n > s.n) return 'ahead';
    if (litDates.has(dateOf(n))) return 'lit';
    if (softDates.has(dateOf(n))) return 'soft';
    return n === s.n && !s.lapsed ? 'today' : 'missed';
  };
  let missed = 0;
  for (let n = 1; n < s.n; n++) if (!litDates.has(dateOf(n))) missed++;
  return { ...s, lit: litDates.size, soft: softDates.size, missed, weeks: Math.floor((s.n - 1) / 7) + 1, dateOf, stateOf };
}

// Every journal note, newest first, with that day's theme and prompt. Optional search text and theme.
function journalEntries(user, { q = '', theme = '' } = {}) {
  const rows = db.prepare(`SELECT j.local_date, j.day_n, j.body, j.updated_at, s.entry_id, s.theme FROM journal j
    LEFT JOIN daily_served s ON s.user_id = j.user_id AND s.local_date = j.local_date
    WHERE j.user_id = ? ORDER BY j.local_date DESC`).all(user.id);
  const needle = String(q).trim().toLowerCase();
  return rows.map((r) => {
    const t = r.theme || themeOf(r.local_date);
    const e = r.entry_id ? entryById(r.entry_id) : null;
    return { date: r.local_date, n: r.day_n, body: r.body, theme: t, info: THEMES[t], prompt: e?.prompt || '' };
  }).filter((r) => (!theme || r.theme === theme) && (!needle || r.body.toLowerCase().includes(needle)));
}

// "A note from your first morning": the journal from the very first day they were served.
function firstMorning(user) {
  const first = db.prepare('SELECT local_date FROM daily_served WHERE user_id = ? ORDER BY local_date LIMIT 1').get(user.id);
  if (!first) return null;
  const j = db.prepare('SELECT body FROM journal WHERE user_id = ? AND local_date = ?').get(user.id, first.local_date);
  return { date: first.local_date, body: j ? j.body : '' };
}

// ---------- Content runway (npm run admin -- daily-runway) ----------
// For each theme: entries in the pool, the most any one member has used, entries left for that
// member, and the date that pool would first run dry. Each pool should last more than 30 days.
function runway(now = Date.now()) {
  const today = localDate(DEFAULT_TZ, now);
  const themes = {};
  for (const t of dailyContent.THEME_FILES) {
    const pool = C.pools[t].length;
    const maxUsed = db.prepare(`SELECT COALESCE(MAX(c), 0) m FROM (SELECT COUNT(*) c FROM daily_served
      WHERE theme = ? AND entry_id NOT LIKE 'reserve-%' AND entry_id NOT LIKE 'fallback:%' GROUP BY user_id)`).get(t).m;
    const left = Math.max(0, pool - maxUsed);
    let next = today; while (themeOf(next) !== t) next = addDays(next, 1);
    const runsDryOn = addDays(next, left * 7); // the first such weekday with nothing left
    themes[t] = { day: THEMES[t].day, pool, maxUsed, left, runsDryOn, daysLeft: diffDays(today, runsDryOn) };
  }
  const first = Object.entries(themes).sort((a, b) => a[1].daysLeft - b[1].daysLeft)[0];
  return { today, themes, firstDry: { theme: first[0], on: first[1].runsDryOn, daysLeft: first[1].daysLeft },
    ok: first[1].daysLeft > 30, reserve: C.reserve.length, errors: C.errors };
}

module.exports = { THEMES, BY_WEEKDAY, MORNING_PRACTICE, DEFAULT_TZ, localDate, addDays, diffDays, themeOf, validTz,
  getPrefs, ensurePrefs, setPrefs, startedAt, zonedTime, status, day, tomorrow, sky, journalEntries, firstMorning, lightToday, readLater, saveJournal, beginAgain, runway, reload, contentInfo };
