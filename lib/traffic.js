// Visits, where they came from, and which source each sale came from. Kept on our own server: no
// third-party trackers, no advertising cookies.
//
// Privacy: a visitor is a hash of IP + browser with a random salt that changes every day (Toronto
// time) and is then deleted, so one person counts once per day but can't be followed across days
// or identified. The only cookie is `ma_src`, the name of the last outside source (e.g. "instagram"),
// kept 30 days so a sale can be credited to the post that brought the buyer.
// Members' pages (/app, lessons, journal) are never recorded, and signed-in members are never counted.
// The owner's own visits are kept apart: opening /admin/traffic with the password sets `ma_me` (OWNER_COOKIE)
// on that browser for a year, its visits are stored with owner = 1, and the report leaves them out of every
// number and shows them on their own line. Opening the page also marks that browser's earlier visits today.
// Meditation plays (table `plays`) use the same daily visitor code and the same owner rule:
//   start  the player asked for the video from the beginning (someone pressed play)
//   dl     a download began
//   m5, m30, end   the player's own report that this much was actually heard (5 min, 30 min, to the end)
// Robots (added 2026-12-24): some scrapers call themselves an ordinary browser, so the name check (BOT) misses them.
// Every public page's script (public/app.js) sends one small signal, POST /hi, once it runs; a real browser does that,
// a scraper that only reads the HTML doesn't. A browser-day counts as a person only if it sent that signal (or any
// page event) that day: table `humans`. The rest are shown on their own line as robots and left out of every number.
// Days before HUMAN_FROM can't be told apart (the signal didn't exist yet) and are counted as before.
const crypto = require('crypto');
const db = require('./db');
const config = require('./config');

db.exec(`
CREATE TABLE IF NOT EXISTS visits (
  id INTEGER PRIMARY KEY,
  ts INTEGER NOT NULL,
  day TEXT NOT NULL,
  path TEXT NOT NULL,
  source TEXT NOT NULL,
  referrer TEXT,
  visitor TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS visits_day ON visits(day);
CREATE TABLE IF NOT EXISTS checkouts (
  session_id TEXT PRIMARY KEY,
  ts INTEGER NOT NULL,
  day TEXT NOT NULL,
  source TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS checkouts_day ON checkouts(day);
CREATE TABLE IF NOT EXISTS traffic_salt (day TEXT PRIMARY KEY, salt TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS plays (
  id INTEGER PRIMARY KEY,
  ts INTEGER NOT NULL,
  day TEXT NOT NULL,
  track TEXT NOT NULL,
  edition TEXT NOT NULL,
  kind TEXT NOT NULL,
  visitor TEXT NOT NULL,
  owner INTEGER
);
CREATE INDEX IF NOT EXISTS plays_day ON plays(day);
CREATE TABLE IF NOT EXISTS clicks (
  id INTEGER PRIMARY KEY,
  ts INTEGER NOT NULL,
  day TEXT NOT NULL,
  button TEXT NOT NULL,
  visitor TEXT NOT NULL,
  owner INTEGER
);
CREATE INDEX IF NOT EXISTS clicks_day ON clicks(day);
CREATE TABLE IF NOT EXISTS page_events (
  id INTEGER PRIMARY KEY,
  ts INTEGER NOT NULL,
  day TEXT NOT NULL,
  page TEXT NOT NULL,
  kind TEXT NOT NULL,
  name TEXT NOT NULL,
  visitor TEXT NOT NULL,
  owner INTEGER
);
CREATE INDEX IF NOT EXISTS page_events_day ON page_events(day);
CREATE TABLE IF NOT EXISTS humans (
  day TEXT NOT NULL,
  visitor TEXT NOT NULL,
  ts INTEGER NOT NULL,
  PRIMARY KEY (day, visitor)
);
`);

const TZ = 'America/Toronto';
const dayOf = (ms = Date.now()) => new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(ms);
const COOKIE = 'ma_src';
const OWNER_COOKIE = 'ma_me';
const COOKIE_MS = 30 * 864e5;

// ?src= tags for links we post (bios, descriptions). Anything else is kept as a short safe slug.
const TAGS = { yt: 'youtube', youtube: 'youtube', ig: 'instagram', instagram: 'instagram', fb: 'facebook', facebook: 'facebook',
  tt: 'tiktok', tiktok: 'tiktok', x: 'x', twitter: 'x', li: 'linkedin', linkedin: 'linkedin', pin: 'pinterest', pinterest: 'pinterest',
  reddit: 'reddit', email: 'email', newsletter: 'email', mail: 'email' };
const slug = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9-]/g, '').slice(0, 24);
function tagSource(q) {
  const raw = slug(q.src || q.utm_source || q.ref);
  return raw ? TAGS[raw] || raw : null;
}

// Referrer hosts, in order (AI assistants before search, because gemini.google.com is a google host).
const HOSTS = [
  [/(^|\.)youtube\.com$|^youtu\.be$/, 'youtube'],
  [/(^|\.)instagram\.com$/, 'instagram'],
  [/(^|\.)facebook\.com$|(^|\.)fb\.com$|^fb\.me$|(^|\.)messenger\.com$/, 'facebook'],
  [/(^|\.)tiktok\.com$/, 'tiktok'],
  [/^t\.co$|(^|\.)x\.com$|(^|\.)twitter\.com$/, 'x'],
  [/(^|\.)linkedin\.com$|^lnkd\.in$/, 'linkedin'],
  [/(^|\.)pinterest\.[a-z.]+$|^pin\.it$/, 'pinterest'],
  [/(^|\.)reddit\.com$/, 'reddit'],
  [/(^|\.)chatgpt\.com$|(^|\.)openai\.com$|(^|\.)perplexity\.ai$|(^|\.)claude\.ai$|^gemini\.google\.com$|^copilot\.microsoft\.com$/, 'ai'],
  [/^(mail|outlook|inbox)\.|(^|\.)mail\.yahoo\.com$|(^|\.)outlook\.live\.com$/, 'email'],
  [/^(www\.)?google\.[a-z.]+$|(^|\.)bing\.com$|(^|\.)duckduckgo\.com$|(^|\.)search\.yahoo\.com$|(^|\.)ecosia\.org$|^search\.brave\.com$/, 'search'],
];
// Phone apps sometimes send android-app://<package> instead of a web address.
const APPS = [['instagram', 'instagram'], ['facebook', 'facebook'], ['youtube', 'youtube'], ['tiktok', 'tiktok'], ['zhiliaoapp', 'tiktok'],
  ['google.android.gm', 'email'], ['android.email', 'email'], ['google.android.googlequicksearchbox', 'search'], ['twitter', 'x'], ['linkedin', 'linkedin']];

const ownHosts = () => new Set([new URL(config.SITE_URL).hostname, 'missionabundance.ca', 'www.missionabundance.ca']);

// { source, referrer }: source is null for a click from our own pages.
function refSource(ref, reqHost) {
  if (!ref) return { source: 'direct', referrer: null };
  let u;
  try { u = new URL(ref); } catch { return { source: 'direct', referrer: null }; }
  if (u.protocol === 'android-app:') {
    const pkg = u.hostname.toLowerCase();
    const hit = APPS.find(([k]) => pkg.includes(k));
    return { source: hit ? hit[1] : 'other', referrer: pkg.slice(0, 80) };
  }
  const host = u.hostname.toLowerCase();
  if (host === reqHost || ownHosts().has(host)) return { source: null, referrer: null };
  const hit = HOSTS.find(([re]) => re.test(host));
  return { source: hit ? hit[1] : 'other', referrer: host.replace(/^www\./, '').slice(0, 80) };
}

const BOT = /bot|crawl|spider|slurp|preview|fetch|facebookexternalhit|meta-external|headless|lighthouse|curl|wget|python|node-fetch|axios|go-http|java\/|okhttp|monitor|uptime|pingdom|cron-job|render|scan/i;
const SKIP = /^\/(app|media|download|audio|admin|dev|healthz|stripe|daily|set-password|reset)(\/|$)/;
const SKIP_MED = /^\/(meditations\/(play|poster|unlock|unsubscribe)|email)(\/|$)/; // media streams (range requests) and sign-in links aren't visits

let saltCache = { day: '', salt: '' };
function saltFor(day) {
  if (saltCache.day === day) return saltCache.salt;
  let row = db.prepare('SELECT salt FROM traffic_salt WHERE day = ?').get(day);
  if (!row) {
    db.prepare('INSERT OR IGNORE INTO traffic_salt (day, salt) VALUES (?, ?)').run(day, crypto.randomBytes(16).toString('hex'));
    db.prepare('DELETE FROM traffic_salt WHERE day < ?').run(day); // yesterday's salt is gone: hashes can't be linked or reversed
    row = db.prepare('SELECT salt FROM traffic_salt WHERE day = ?').get(day);
  }
  saltCache = { day, salt: row.salt };
  return row.salt;
}
const clientIp = (req) => String(req.headers['cf-connecting-ip'] || req.ip || '');
const visitorOf = (req, day, ua = String(req.headers['user-agent'] || '')) =>
  crypto.createHash('sha256').update(`${saltFor(day)}|${clientIp(req)}|${ua}`).digest('hex').slice(0, 16);
if (!db.prepare('PRAGMA table_info(visits)').all().some((c) => c.name === 'owner')) db.exec('ALTER TABLE visits ADD COLUMN owner INTEGER');
// The owner just opened the traffic page: this browser's visits from earlier today are theirs too.
// (Earlier days can't be matched: each day's code is made with a salt that is then deleted.)
function markOwner(req) {
  const day = dayOf();
  const v = visitorOf(req, day);
  db.prepare('UPDATE plays SET owner = 1 WHERE day = ? AND visitor = ? AND owner IS NULL').run(day, v);
  db.prepare('UPDATE clicks SET owner = 1 WHERE day = ? AND visitor = ? AND owner IS NULL').run(day, v);
  return db.prepare('UPDATE visits SET owner = 1 WHERE day = ? AND visitor = ? AND owner IS NULL').run(day, v).changes;
}

// The first day the "I'm a real browser" signal existed. The robot found on 2026-12-24 (107 views, no script run)
// visited that morning, before the signal went live, so the day is counted from its start.
const HUMAN_FROM = '2026-12-24';
// SQL: this row's browser-day is a person (it ran the page's script), or it is from before the signal existed.
const real = (t) => `(${t}.day < '${HUMAN_FROM}' OR EXISTS (SELECT 1 FROM humans h WHERE h.day = ${t}.day AND h.visitor = ${t}.visitor))`;
function markHuman(req, ua) {
  const t = Date.now(), day = dayOf(t);
  db.prepare('INSERT OR IGNORE INTO humans (day, visitor, ts) VALUES (?, ?, ?)').run(day, visitorOf(req, day, ua), t);
}
// POST /hi from public/app.js: this browser ran the page's script.
function recordHuman(req) {
  const ua = String(req.headers['user-agent'] || '');
  if (!ua || ua === 'node' || BOT.test(ua)) return false;
  try { markHuman(req, ua); return true; } catch (err) { console.error('[humans]', err.message); return false; }
}

// One meditation event. Bots and link previews are ignored; members and listeners are counted (they're the audience).
const PLAY_KINDS = new Set(['start', 'dl', 'm5', 'm30', 'end', 'ad_shown', 'ad_done', 'ad_click', 'ad_skip']);
function recordPlay(req, track, edition, kind) {
  const ua = String(req.headers['user-agent'] || '');
  if (!ua || ua === 'node' || BOT.test(ua) || !PLAY_KINDS.has(kind)) return false;
  const t = Date.now(), day = dayOf(t);
  const owner = req.cookies?.[OWNER_COOKIE] === '1' ? 1 : null;
  try {
    db.prepare('INSERT INTO plays (ts, day, track, edition, kind, visitor, owner) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .run(t, day, slug(track), slug(edition), kind, visitorOf(req, day, ua), owner);
    return true;
  } catch (err) { console.error('[plays]', err.message); return false; }
}

// Button clicks we want to see (same visitor code and owner rule as visits):
//   home-hero   homepage, the card right under the hero's buy button (added 2026-12-08)
//   home-card   homepage, the card under the closing button ("Start with a free hour of guided gratitude")
//   home-price  homepage, the line under the price box ("Not ready yet? Start with a free hour…")
//               (since 2026-12-10 those three sit on /how-it-works; the names were kept so the history stays whole)
//   home-play   the new homepage's "or just press play →" under the meditation email box (2026-12-10)
//   ad-bar      the ad's Begin button while the ad plays
//   ad-card     the ad's big gold BEGIN · $19 button at its close
// The homepage ones are counted when /meditations opens with ?via=…; the ad ones by the player (public/app.js).
const BUTTONS = ['home-hero', 'home-card', 'home-price', 'home-play', 'ad-bar', 'ad-card'];
function recordClick(req, button) {
  const ua = String(req.headers['user-agent'] || '');
  if (!ua || ua === 'node' || BOT.test(ua) || !BUTTONS.includes(button)) return false;
  const t = Date.now(), day = dayOf(t);
  try {
    db.prepare('INSERT INTO clicks (ts, day, button, visitor, owner) VALUES (?, ?, ?, ?, ?)')
      .run(t, day, button, visitorOf(req, day, ua), req.cookies?.[OWNER_COOKIE] === '1' ? 1 : null);
    return true;
  } catch (err) { console.error('[clicks]', err.message); return false; }
}
function clicksReport(since, sinceMs) {
  const out = Object.fromEntries(BUTTONS.map((b) => [b, { people: 0, clicks: 0 }]));
  for (const r of db.prepare(`SELECT button, COUNT(DISTINCT day || visitor) AS people, COUNT(*) AS clicks FROM clicks
    WHERE owner IS NULL AND day >= ? AND ${real('clicks')} GROUP BY button`).all(since)) if (out[r.button]) Object.assign(out[r.button], { people: r.people, clicks: r.clicks });
  // what came next: meditation sign-ups that started from each homepage button
  let signups = {};
  try {
    signups = Object.fromEntries(db.prepare(`SELECT via, COUNT(*) AS n FROM listeners WHERE created_at >= ? AND via IN ('home-hero', 'home-card', 'home-price', 'home-play', 'home-meds', 'home') GROUP BY via`)
      .all(sinceMs).map((r) => [r.via, r.n]));
  } catch { /* listeners table not created yet */ }
  out.own = db.prepare('SELECT COUNT(*) AS n FROM clicks WHERE owner = 1 AND day >= ?').get(since).n;
  return { ...out, signups };
}

// What people do on the homepage (added 2026-12-08), reported by the page itself (public/app.js):
//   play / half / end   one of the page's videos: pressed play, watched half of it, watched to the end
//                       (half and end count real playing time; skipping ahead adds nothing)
//   seen                scrolled far enough to see a part of the page (new homepage: steps, meds, end;
//                       /how-it-works: trailer, lessons, free lesson, day, price, end)
//   click               a link or button, by name (buy-hero, buy-price, home-hero, jump-preview, out-…)
// Same visitor code and owner rule as visits; signed-in members are never counted (as with visits).
const EVENT_PAGES = new Set(['/', '/how-it-works']);
const EVENTS_FROM = '2026-12-08'; // the day homepage tracking went live
const EVENT_KINDS = new Set(['play', 'half', 'end', 'seen', 'click']);
function recordEvent(req, page, kind, name) {
  const ua = String(req.headers['user-agent'] || '');
  name = String(name || '').toLowerCase();
  if (req.user || !ua || ua === 'node' || BOT.test(ua) || !EVENT_PAGES.has(page) || !EVENT_KINDS.has(kind) || !/^[a-z0-9][a-z0-9.-]{0,39}$/.test(name)) return false;
  const t = Date.now(), day = dayOf(t);
  try {
    db.prepare('INSERT INTO page_events (ts, day, page, kind, name, visitor, owner) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .run(t, day, page, kind, name, visitorOf(req, day, ua), req.cookies?.[OWNER_COOKIE] === '1' ? 1 : null);
    markHuman(req, ua); // only a running page sends events
    return true;
  } catch (err) { console.error('[events]', err.message); return false; }
}
// For the period, one page: people (one per browser per day) per video stage, per part seen, per click.
// fromTs/toTs cut it to a stretch of time, so the old homepage and the new one are never added together.
function pageEvents(page, since, fromTs = 0, toTs = 9e15) {
  const W = 'owner IS NULL AND day >= ? AND page = ? AND ts >= ? AND ts < ?';
  const args = [since, page, fromTs, toTs];
  const rows = db.prepare(`SELECT kind, name, COUNT(DISTINCT day || visitor) AS people, COUNT(*) AS n FROM page_events WHERE ${W} GROUP BY kind, name`).all(...args);
  const videos = {}, seen = {}, clicks = [];
  for (const r of rows) {
    if (r.kind === 'seen') seen[r.name] = r.people;
    else if (r.kind === 'click') clicks.push({ name: r.name, people: r.people, clicks: r.n });
    else (videos[r.name] ||= { play: 0, half: 0, end: 0 })[r.kind] = r.people;
  }
  clicks.sort((a, b) => b.people - a.people || b.clicks - a.clicks);
  const people = (extra) => db.prepare(`SELECT COUNT(DISTINCT day || visitor) AS n FROM page_events WHERE ${W} AND ${extra}`).get(...args).n;
  // Visitors are counted only from when this page's tracking began, so the percentages compare like with like.
  const from = since > EVENTS_FROM ? since : EVENTS_FROM;
  const visitors = db.prepare(`SELECT COUNT(DISTINCT day || visitor) AS n FROM visits WHERE owner IS NULL AND day >= ? AND path = ? AND ts >= ? AND ts < ? AND ${real('visits')}`)
    .get(from, page, fromTs, toTs).n;
  return { visitors, from, clamped: from !== since, videos, seen, clicks,
    anyVideo: people("kind = 'play'"), anyClick: people("kind = 'click'"), anyBuy: people("kind = 'click' AND name LIKE 'buy-%'") };
}
// The homepage became the short video-first page at this moment (commit a080ef0 went live, 2026-12-10 ~13:43 Toronto).
// Before it, "/" was the long page that now lives at /how-it-works.
const HOME_V2_TS = 1796928200000;
// The homepage copy changed again at this moment (commit bd26915 went live, 2026-12-21 ~23:31 Toronto): morning-reset
// headline, free lesson beside Begin. From here on the homepage numbers are the new copy only.
const HOME_V3_TS = 1797913900000;
// Homepage layout v2 went live at this moment (2026-12-22, Toronto; moved to the push that added the link under the
// free lesson, so the test counts only the final layout): text-led hero, no film, free Lesson 2 on the page,
// offer card. From here on the homepage numbers are this layout only (set at the push, a minute before it went live).
const HOME_V4_TS = 1797915890000;
// Kennon, 2026-12-22: "we're going forward only." The traffic page counts from this day, the first full day of the
// layout-v2 homepage. Nothing older is deleted: it stays in the database and shows only in the archive view.
const FRESH_DAY = '2026-12-22';
function eventsReport(since, archive = false) {
  const home = pageEvents('/', since, HOME_V4_TS);
  const hiw = pageEvents('/how-it-works', since);
  const since0 = db.prepare('SELECT MIN(day) AS d FROM page_events').get().d;
  if (!archive) return { home, hiw, archive: false, switchedAt: HOME_V4_TS, startedOn: since0 };
  const oldHome = pageEvents('/', EVENTS_FROM, 0, HOME_V2_TS);   // the old long homepage, its whole life, to compare against
  const v2Home = pageEvents('/', EVENTS_FROM, HOME_V2_TS, HOME_V3_TS);   // the first video-first copy, its whole life
  const v3Home = pageEvents('/', EVENTS_FROM, HOME_V3_TS, HOME_V4_TS);   // the morning-reset copy on the film layout, its whole life
  return { home, hiw, oldHome, v2Home, v3Home, archive: true, switchedAt: HOME_V4_TS, v2At: HOME_V2_TS, v3At: HOME_V3_TS, startedOn: since0 };
}

// Per track, for the period: each number is people (one per browser per day), the owner left out.
function playsReport(since) {
  const rows = db.prepare(`SELECT track, kind, edition, COUNT(DISTINCT day || visitor) AS n FROM plays
    WHERE owner IS NULL AND day >= ? AND track != 'preroll' AND ${real('plays')} GROUP BY track, kind, edition`).all(since);
  const by = new Map();
  for (const r of rows) {
    if (!by.has(r.track)) by.set(r.track, { track: r.track, start: 0, free: 0, full: 0, m5: 0, m30: 0, end: 0, dl: 0 });
    const t = by.get(r.track);
    if (r.kind === 'start') { t[r.edition === 'free' ? 'free' : 'full'] += r.n; } else t[r.kind] += r.n;
  }
  // "Pressed play" counts a person once even if they played both the free and the full edition that day.
  for (const r of db.prepare(`SELECT track, COUNT(DISTINCT day || visitor) AS n FROM plays WHERE owner IS NULL AND day >= ? AND kind = 'start' AND ${real('plays')} GROUP BY track`).all(since)) {
    by.get(r.track).start = r.n;
  }
  const own = db.prepare("SELECT COUNT(*) AS n FROM plays WHERE owner = 1 AND day >= ? AND kind = 'start'").get(since).n;
  // The ad before the free editions: people (per day) it was shown to, who watched it out, who clicked Begin.
  const ad = { shown: 0, done: 0, click: 0, skip: 0 };
  for (const r of db.prepare(`SELECT kind, COUNT(DISTINCT day || visitor) AS n FROM plays WHERE owner IS NULL AND day >= ? AND track = 'preroll' AND ${real('plays')} GROUP BY kind`).all(since)) {
    ad[r.kind.replace('ad_', '')] = r.n;
  }
  return { tracks: [...by.values()], own, ad };
}

// Express middleware: place after static files and auth.loadUser.
// Short links for bios and descriptions: missionabundance.ca/ig redirects to /?src=ig, which is counted.
const SHORT = { ig: 'ig', tt: 'tt', yt: 'yt', fb: 'fb', x: 'x', li: 'li', go: 'email' };
const SHORT_PATH = new RegExp(`^/(${Object.keys(SHORT).join('|')})/?$`, 'i');
function shortLink(req, res, next) {
  const m = req.method === 'GET' && req.path.match(SHORT_PATH);
  if (!m) return next();
  res.set('Cache-Control', 'no-store').redirect(302, `/?src=${SHORT[m[1].toLowerCase()]}`);
}

function track(req, res, next) {
  if (req.method !== 'GET' || req.user || SKIP.test(req.path) || SKIP_MED.test(req.path)) return next();
  const owner = req.cookies?.[OWNER_COOKIE] === '1' ? 1 : null;
  const ua = String(req.headers['user-agent'] || '');
  if (!ua || ua === 'node' || BOT.test(ua)) return next();
  const tagged = tagSource(req.query);
  const ref = refSource(req.headers.referer || req.headers.referrer, req.hostname);
  const outside = tagged || (ref.source && ref.source !== 'direct' ? ref.source : null);
  if (outside && outside !== req.cookies[COOKIE]) {
    res.cookie(COOKIE, outside, { maxAge: COOKIE_MS, path: '/', sameSite: 'lax', httpOnly: true, secure: config.SECURE_COOKIES });
    req.cookies[COOKIE] = outside;
  }
  // A click from our own pages or a direct visit keeps the source that first brought this browser here.
  const source = outside || (ref.source === null ? slug(req.cookies[COOKIE]) || 'direct' : 'direct');
  const t = Date.now();
  res.on('finish', () => {
    if (res.statusCode >= 400) return; // scans and missing pages don't count
    try {
      const day = dayOf(t);
      db.prepare('INSERT INTO visits (ts, day, path, source, referrer, visitor, owner) VALUES (?, ?, ?, ?, ?, ?, ?)')
        .run(t, day, req.path.slice(0, 120), source, tagged ? null : ref.referrer, visitorOf(req, day, ua), owner);
    } catch (err) { console.error('[traffic]', err.message); }
  });
  next();
}

const sourceOf = (req) => slug(req.cookies?.[COOKIE]) || 'direct';
function recordCheckout(sessionId, source) {
  const t = Date.now();
  db.prepare('INSERT OR IGNORE INTO checkouts (session_id, ts, day, source) VALUES (?, ?, ?, ?)').run(sessionId, t, dayOf(t), slug(source) || 'direct');
}

// Keep about 13 months of visits.
function cleanup() {
  db.prepare('DELETE FROM visits WHERE ts < ?').run(Date.now() - 400 * 864e5);
  db.prepare('DELETE FROM plays WHERE ts < ?').run(Date.now() - 400 * 864e5);
  db.prepare('DELETE FROM clicks WHERE ts < ?').run(Date.now() - 400 * 864e5);
  db.prepare('DELETE FROM page_events WHERE ts < ?').run(Date.now() - 400 * 864e5);
  db.prepare('DELETE FROM humans WHERE ts < ?').run(Date.now() - 400 * 864e5);
}

// Everything the traffic page shows, for the last `days` days (today included).
function report(days = 7, { archive = false } = {}) {
  const today = dayOf();
  const asked = dayOf(Date.now() - (days - 1) * 864e5);
  // The normal view never reaches back past FRESH_DAY; the archive view shows the whole period, older days included.
  const since = !archive && asked < FRESH_DAY ? FRESH_DAY : asked;
  const all = (sql, ...a) => db.prepare(sql).all(...a);
  const one = (sql, ...a) => db.prepare(sql).get(...a);
  const visitors = all(`SELECT source, COUNT(DISTINCT day || visitor) AS visitors, COUNT(*) AS views
    FROM visits WHERE owner IS NULL AND day >= ? AND ${real('visits')} GROUP BY source`, since);
  const checkouts = all('SELECT source, COUNT(*) AS n FROM checkouts WHERE day >= ? GROUP BY source', since);
  const sales = all(`SELECT c.source, p.status, COUNT(*) AS n, COALESCE(SUM(p.amount), 0) AS amount, p.currency
    FROM checkouts c JOIN purchases p ON p.stripe_session_id = c.session_id
    WHERE c.day >= ? AND p.status IN ('paid', 'refunded', 'disputed') GROUP BY c.source, p.status, p.currency`, since);
  const sources = new Map();
  const row = (s) => { if (!sources.has(s)) sources.set(s, { source: s, visitors: 0, views: 0, checkouts: 0, paid: 0, refunded: 0, revenue: {} }); return sources.get(s); };
  for (const r of visitors) Object.assign(row(r.source), { visitors: r.visitors, views: r.views });
  for (const r of checkouts) row(r.source).checkouts = r.n;
  for (const r of sales) {
    const s = row(r.source);
    if (r.status === 'paid') { s.paid += r.n; const c = (r.currency || 'usd').toUpperCase(); s.revenue[c] = (s.revenue[c] || 0) + r.amount; } else s.refunded += r.n;
  }
  const bySource = [...sources.values()].sort((a, b) => b.paid - a.paid || b.visitors - a.visitors);
  // Every first purchase in the period, tracked or not (gifts excluded), so nothing hides.
  const sinceMs = new Date(`${since}T00:00:00-05:00`).getTime();
  const allSales = one(`SELECT COUNT(*) AS n FROM purchases WHERE kind IN ('first', 'legacy') AND status IN ('paid', 'refunded', 'disputed') AND created_at >= ?`, sinceMs).n;
  const daily = all(`SELECT day, COUNT(DISTINCT visitor) AS visitors, COUNT(*) AS views FROM visits WHERE owner IS NULL AND day >= ? AND ${real('visits')} GROUP BY day ORDER BY day`, since);
  const dayMap = new Map(daily.map((d) => [d.day, d]));
  const series = [];
  for (let i = days - 1; i >= 0; i--) { const d = dayOf(Date.now() - i * 864e5); if (d >= since) series.push(dayMap.get(d) || { day: d, visitors: 0, views: 0 }); }
  const pages = all(`SELECT path, COUNT(DISTINCT day || visitor) AS visitors, COUNT(*) AS views FROM visits WHERE owner IS NULL AND day >= ? AND ${real('visits')}
    GROUP BY path ORDER BY visitors DESC, views DESC LIMIT 12`, since);
  const referrers = all(`SELECT referrer, source, COUNT(DISTINCT day || visitor) AS visitors FROM visits WHERE owner IS NULL AND day >= ? AND referrer IS NOT NULL AND ${real('visits')}
    GROUP BY referrer, source ORDER BY visitors DESC LIMIT 15`, since);
  const totals = one(`SELECT COUNT(DISTINCT day || visitor) AS visitors, COUNT(*) AS views FROM visits WHERE owner IS NULL AND day >= ? AND ${real('visits')}`, since);
  // Browsers that never ran a page's script: robots calling themselves a browser. Left out of every number above.
  const robots = one(`SELECT COUNT(DISTINCT day || visitor) AS visitors, COUNT(*) AS views FROM visits WHERE owner IS NULL AND day >= ? AND NOT ${real('visits')}`, since);
  robots.pages = all(`SELECT path, COUNT(*) AS views FROM visits WHERE owner IS NULL AND day >= ? AND NOT ${real('visits')}
    GROUP BY path ORDER BY views DESC LIMIT 5`, since);
  const own = one('SELECT COUNT(DISTINCT day || visitor) AS visitors, COUNT(*) AS views FROM visits WHERE owner = 1 AND day >= ?', since);
  const plays = playsReport(since);
  const clicks = clicksReport(since, new Date(`${since}T00:00:00-05:00`).getTime());
  const events = eventsReport(since, archive);
  return { days, since, today, archive, freshFrom: FRESH_DAY, clamped: since !== asked, humanFrom: HUMAN_FROM, totals, own, robots, plays, clicks, events, bySource, allSales, series, pages, referrers, checkoutsTotal: checkouts.reduce((a, r) => a + r.n, 0) };
}

module.exports = { OWNER_COOKIE, markOwner, recordHuman, HUMAN_FROM, recordPlay, playsReport, recordClick, clicksReport, recordEvent, eventsReport, pageEvents, HOME_V2_TS, HOME_V3_TS, HOME_V4_TS, FRESH_DAY, track, shortLink, SHORT, recordCheckout, sourceOf, cleanup, report, dayOf, refSource, tagSource };
