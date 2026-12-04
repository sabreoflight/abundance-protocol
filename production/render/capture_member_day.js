// Real product screens for the "day in the life" social video: the morning email, the Today page before and after
// the star is lit, the evening journal, and the sky. The real app runs in this process against a throwaway data folder,
// with the clock fixed on a Monday morning, for a test member six days into the practice (so Monday is Day 7 and
// serves the first Monday entry, vision-001). Nothing touches the real database or sends mail.
//   NODE_PATH=<dir with playwright-core> node production/render/capture_member_day.js <outDir> <tmpDataDir>
const path = require('path');
const fs = require('fs');
const [, , outDir, dataDir] = process.argv;
if (!outDir || !dataDir) { console.error('usage: capture_member_day.js <outDir> <tmpDataDir>'); process.exit(1); }
fs.rmSync(dataDir, { recursive: true, force: true }); fs.mkdirSync(dataDir, { recursive: true }); fs.mkdirSync(outDir, { recursive: true });

// ---- a fixed clock: Monday 2026-12-07, 7:10 am in Toronto; set() moves it later in the day ----
const RealDate = Date; let NOW = RealDate.parse('2026-12-07T12:10:00Z');
class FakeDate extends RealDate { constructor(...a) { if (a.length) super(...a); else super(NOW); } static now() { return NOW; } }
global.Date = FakeDate;
const at = (iso) => { NOW = RealDate.parse(iso); };

const PORT = 3999;
Object.assign(process.env, { DATA_DIR: dataDir, PORT: String(PORT), SITE_URL: `http://localhost:${PORT}`, NODE_ENV: 'development', SMTP_URL: '', SECURE_COOKIES: '0' });
const ROOT = path.resolve(__dirname, '..', '..');
const app = require(path.join(ROOT, 'server.js'));
const db = require(path.join(ROOT, 'lib', 'db'));
const daily = require(path.join(ROOT, 'lib', 'daily'));
const mail = require(path.join(ROOT, 'lib', 'mail'));
const { grantFromSession } = require(path.join(ROOT, 'lib', 'fulfill'));
const crypto = require('crypto');
const { chromium } = require('playwright-core');

(async () => {
  // ---- the member: joined Tuesday Dec 1, mornings 1-6 done (one read later, a soft star) ----
  at('2026-12-01T14:00:00Z');
  const { user } = grantFromSession({ id: 'cs_video_demo', email: 'sam@example.com', name: 'Sam', amount_total: 1900, currency: 'cad', status: 'paid', kind: 'first', dailyYear: true });
  daily.ensurePrefs(user, { tz: 'America/Toronto' });
  const days = ['2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04', '2026-12-05', '2026-12-06'];
  days.forEach((d, i) => db.prepare('INSERT INTO daily_checkins (user_id, local_date, day_n, lit_at, late) VALUES (?, ?, ?, ?, ?)')
    .run(user.id, d, i + 1, RealDate.parse(`${d}T12:30:00Z`), i === 3 ? 1 : 0));
  // two lessons watched in the first week, so the side card offers Lesson 3, The Clear Vision (Monday's lesson)
  ['the-foundation', 'choosing-abundance'].forEach((slug, i) => db.prepare('INSERT INTO progress (user_id, lesson_id, completed_at) VALUES (?, ?, ?)').run(user.id, slug, RealDate.parse(`2026-12-0${2 + i * 2}T23:00:00Z`)));
  at('2026-12-07T12:10:00Z');
  const token = crypto.randomBytes(32).toString('base64url');
  db.prepare('INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)').run(crypto.createHash('sha256').update(token).digest('hex'), user.id, NOW + 864e5 * 30);

  const server = app.listen(PORT);
  const b = await chromium.launch({ channel: 'chrome' });
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true });
  await ctx.addCookies([{ name: 'ma_session', value: token, domain: 'localhost', path: '/' }]);
  const p = await ctx.newPage();
  const shot = async (name, full = true) => { await p.waitForTimeout(400); await p.screenshot({ path: path.join(outDir, `${name}.png`), fullPage: full }); console.log('  ', name); };
  const boxes = {}; // where things sit on each full-page shot (CSS px), so the animation can scroll to them
  const where = async (name, sels) => { boxes[name] = await p.evaluate((sels) => Object.fromEntries(Object.entries(sels).map(([k, s]) => { const e = document.querySelector(s); if (!e) return [k, null]; const r = e.getBoundingClientRect(); return [k, { x: r.x, y: r.y + scrollY, w: r.width, h: r.height }]; })), sels); };

  // 1. the morning email, exactly as sent (theme, teaser, button, star count)
  const s = daily.sky(user, NOW);
  const m = mail.dailyMorning(user, { info: daily.THEMES[s.theme], stars: s.lit, todayUrl: '#', prefsUrl: '#', stopUrl: '#' });
  fs.writeFileSync(path.join(outDir, 'email.html'), m.html);
  await p.setContent(m.html.replace('<html>', '<html><meta name="viewport" content="width=device-width,initial-scale=1">')); await where('email', { button: 'a[href="#"]' }); await shot('01-email');
  fs.writeFileSync(path.join(outDir, 'email-subject.txt'), m.subject);

  // 2. the Today page, Day 7, before the star
  const sels = { rhythm: '.rhythm', head: '.dayhead', title: '.dm h1', quote: 'blockquote', reflect: '.dm article .soft', mission: '.action', journal: 'form label', button: 'form .btn', week: '.side .card:last-of-type' };
  await p.goto(`http://localhost:${PORT}/app/today`, { waitUntil: 'networkidle' });
  await where('today', sels); await shot('02-today');

  // 3. light today's star (the real button)
  await p.click('button[name="light"]'); await p.waitForLoadState('networkidle');
  await where('lit', sels); await shot('03-today-lit');

  // 4. midday: nothing on screen but their own sentence; evening: the journal, written and saved
  at('2026-12-08T01:40:00Z'); // 8:40 pm Monday in Toronto
  await p.goto(`http://localhost:${PORT}/app/today`, { waitUntil: 'networkidle' });
  await p.fill('#jtext', 'My own small studio, light coming in, and work I\'m proud of. It felt closer than I expected.');
  await p.click('form button.ghost'); await p.waitForLoadState('networkidle');
  await where('journal', sels); await shot('04-journal');

  // 5. the sky
  await p.goto(`http://localhost:${PORT}/app/sky`, { waitUntil: 'networkidle' });
  await where('sky', { sky: 'svg' }); await shot('05-sky');

  const served = db.prepare('SELECT entry_id FROM daily_served WHERE user_id = ? AND local_date = ?').get(user.id, '2026-12-07');
  fs.writeFileSync(path.join(outDir, 'boxes.json'), JSON.stringify({ entry: served && served.entry_id, subject: m.subject, boxes }, null, 1));
  console.log('served', served && served.entry_id, '| subject:', m.subject);
  await b.close(); server.close(); process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
