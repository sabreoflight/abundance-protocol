// Daily Mission screens (build brief §3.4). Server-rendered, no front-end framework.
// Behaviour and copy follow the approved mockup: docs/mockups/daily-mission-mockup.html.
const config = require('./config');
const { layout, esc } = require('./views');
const daily = require('./daily');

const WEEK = ['vision', 'gratitude', 'release', 'work', 'give', 'unhurried', 'lookback']; // Monday first
const utc = (d) => new Date(`${d}T12:00:00Z`);
const longDate = (d) => utc(d).toLocaleDateString('en-CA', { weekday: 'long', month: 'long', day: 'numeric', timeZone: 'UTC' });
const shortDate = (d) => utc(d).toLocaleDateString('en-CA', { month: 'short', day: 'numeric', timeZone: 'UTC' });
const clock = (h, m) => `${((h + 11) % 12) + 1}:${String(m).padStart(2, '0')} ${h < 12 ? 'am' : 'pm'}`;
const sendTime = (p) => clock(p.send_hour, p.send_minute);
const page = (title, user, active, body) => layout({ title: `${title} · Mission Abundance`, user, body: `<section class="wrap dm">${body}</section>`, daily: true, active });

// ---------- Stars (SVG, drawn on the server) ----------
const SHAPES = [
  [[0.12, 0.62], [0.28, 0.38], [0.44, 0.5], [0.58, 0.26], [0.72, 0.42], [0.84, 0.22], [0.9, 0.6]],
  [[0.1, 0.3], [0.24, 0.55], [0.4, 0.42], [0.5, 0.7], [0.66, 0.5], [0.78, 0.28], [0.9, 0.48]],
  [[0.12, 0.5], [0.26, 0.24], [0.42, 0.34], [0.5, 0.62], [0.64, 0.72], [0.78, 0.46], [0.9, 0.3]],
  [[0.1, 0.66], [0.22, 0.44], [0.36, 0.28], [0.52, 0.4], [0.62, 0.64], [0.78, 0.56], [0.9, 0.3]],
];
const f1 = (x) => x.toFixed(1);
const starPath = (x, y, r) => {
  const k = r / 11, p = (a, b) => `${f1(x + a * k)} ${f1(y + b * k)}`;
  return `M${p(0, -11)}Q${p(1, -1)} ${p(11, 0)}Q${p(1, 1)} ${p(0, 11)}Q${p(-1, 1)} ${p(-11, 0)}Q${p(-1, -1)} ${p(0, -11)}Z`;
};
function dust(W, H, n, seed = 7) {
  let s = seed, o = '';
  const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < n; i++) o += `<circle cx="${f1(rnd() * W)}" cy="${f1(rnd() * H)}" r="${(rnd() * 0.9 + 0.2).toFixed(2)}" fill="#c9d0ee" fill-opacity="${(rnd() * 0.35 + 0.08).toFixed(2)}"/>`;
  return o;
}
// One week of practice (days w*7+1 … w*7+7) as a constellation. Past stars link to their page.
function cluster(sk, w, x0, y0, cw, ch, r, glow, label) {
  const pts = SHAPES[w % 4].map(([a, b], i) => ({ n: w * 7 + i + 1, x: x0 + a * cw, y: y0 + ch * (0.1 + ((b - 0.2) / 0.55) * 0.62) }));
  let out = '';
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1], b = pts[i];
    if (sk.stateOf(a.n) === 'lit' && sk.stateOf(b.n) === 'lit') out += `<line x1="${f1(a.x)}" y1="${f1(a.y)}" x2="${f1(b.x)}" y2="${f1(b.y)}" stroke="#f2c46d" stroke-opacity=".45" stroke-width="1.2"/>`;
  }
  for (const p of pts) {
    const st = sk.stateOf(p.n), date = sk.dateOf(p.n), when = shortDate(date);
    if (st === 'lit') out += `<a href="/app/day/${p.n}" aria-label="Day ${p.n}, ${when}: lit"><circle cx="${f1(p.x)}" cy="${f1(p.y)}" r="${f1(r * 2.6)}" fill="url(#${glow})"/><path d="${starPath(p.x, p.y, r)}" fill="#f2c46d"/></a>`;
    else if (st === 'soft') out += `<a href="/app/day/${p.n}" aria-label="Day ${p.n}, ${when}: read later"><circle cx="${f1(p.x)}" cy="${f1(p.y)}" r="${f1(r * 1.4)}" fill="transparent"/><path d="${starPath(p.x, p.y, r * 0.72)}" fill="#c9cfee" fill-opacity=".7"/></a>`;
    else if (st === 'today') out += `<a href="/app/today" aria-label="Day ${p.n}, today: waiting"><circle cx="${f1(p.x)}" cy="${f1(p.y)}" r="${f1(r * 1.4)}" fill="transparent"/><circle class="pulse" cx="${f1(p.x)}" cy="${f1(p.y)}" r="${f1(r * 0.9)}" fill="none" stroke="#f2c46d" stroke-width="1.5" stroke-dasharray="3 3"/></a>`;
    else if (st === 'missed') out += `<a href="/app/day/${p.n}" aria-label="Day ${p.n}, ${when}: missed, open to read"><circle cx="${f1(p.x)}" cy="${f1(p.y)}" r="${f1(r * 1.4)}" fill="transparent"/><circle cx="${f1(p.x)}" cy="${f1(p.y)}" r="${f1(r * 0.35)}" fill="none" stroke="#5b6490" stroke-width="1"/></a>`;
    else out += `<g role="img" aria-label="Day ${p.n} opens ${when}"><title>Opens ${esc(longDate(date))}</title><circle cx="${f1(p.x)}" cy="${f1(p.y)}" r="${f1(Math.max(2.2, r * 0.28))}" fill="#3a4270"/></g>`;
  }
  if (label) out += `<text x="${f1(x0 + cw / 2)}" y="${f1(y0 + ch - 10)}" text-anchor="middle" fill="${w === sk.weeks - 1 ? '#f2c46d' : '#8f98bb'}" font-family="Karla, sans-serif" font-size="13">Week ${w + 1}</text>`;
  return out;
}
const glowDef = (id) => `<defs><radialGradient id="${id}"><stop offset="0" stop-color="#f2c46d" stop-opacity=".35"/><stop offset="1" stop-color="#f2c46d" stop-opacity="0"/></radialGradient></defs>`;
function miniSky(sk) {
  const W = 400, H = 230, w = sk.weeks - 1;
  return `<svg class="mini" viewBox="0 0 ${W} ${H}" role="group" aria-label="This week's stars">${glowDef('g-mini')}${dust(W, H, 40)}${cluster(sk, w, 8, 10, W - 16, H - 10, 9, 'g-mini', false)}</svg>`;
}
function bigSky(sk, cols, W, H, r, id) {
  const first = Math.max(0, sk.weeks - 8), rows = 8 / cols, cw = W / cols, ch = H / rows;
  let o = dust(W, H, Math.round((W * H) / 2600));
  for (let k = 0; k < 8; k++) o += cluster(sk, first + k, (k % cols) * cw + cw * 0.04, Math.floor(k / cols) * ch, cw * 0.92, ch, r, id, true);
  return `<svg viewBox="0 0 ${W} ${H}" role="group" aria-label="Your most recent eight weeks of stars">${glowDef(id)}${o}</svg>`;
}

// ---------- Pieces ----------
function rhythm(todayTheme) {
  const t = WEEK.indexOf(todayTheme);
  return `<div class="rhythm" aria-label="The week's rhythm">${WEEK.map((k, i) => `<div class="rh${i === t ? ' now' : ''}${i > t ? ' soon' : ''}"><b>${daily.THEMES[k].day.slice(0, 3)}</b>${esc(daily.THEMES[k].label)}</div>`).join('')}</div>`;
}
const lessonLinks = (info) => {
  const mp = daily.MORNING_PRACTICE;
  const links = info.lessons.map((l) => `<a href="/app/lesson/${l.slug}">Lesson ${l.n}, ${esc(l.title)}</a>`);
  if (!info.lessons.some((l) => l.n === mp.n)) links.push(`<a href="/app/lesson/${mp.slug}">Lesson ${mp.n}, ${esc(mp.title)}</a>`);
  return `<p class="deeper">Go deeper: ${links.join('')}</p>`;
};
function sidebar({ sk, tom, prefs, nextLesson }) {
  const w = sk.weeks - 1, first = w * 7 + 1, last = Math.min(w * 7 + 7, sk.n);
  let lit = 0; for (let n = first; n <= last; n++) if (sk.stateOf(n) === 'lit') lit++;
  return `<aside class="side">
    ${nextLesson ? `<div class="card"><div class="next"><span class="glyph" aria-hidden="true">▸</span><div>
      <h3 class="tight">Continue Lesson ${nextLesson.n}</h3>
      <p class="soft mb10">${esc(nextLesson.title)}. Five calm minutes, whenever suits you.</p>
      <a class="btn ghost" href="/app/lesson/${nextLesson.slug}">Watch Lesson ${nextLesson.n}</a></div></div></div>` : ''}
    <div class="card">
      <h3>This week's constellation</h3>
      ${miniSky(sk)}
      <p class="soft m0">Week ${w + 1} of your practice · ${lit} of ${last - first + 1} mornings lit</p>
      <p class="dim mt6">No streaks to protect. Missed a morning? <a href="/app/reminders#begin">Begin again</a> any time.</p>
    </div>
    ${tom ? `<div class="card"><div class="next"><span class="glyph" aria-hidden="true">→</span><div>
      <h3 class="tight">Tomorrow</h3>
      <p class="soft m0">${esc(tom.info.day)}: ${esc(tom.info.label)}. ${esc(tom.teaser)}</p>
      <p class="dim mt6">${prefs.email_on ? `Opens at midnight. Your morning email arrives at ${sendTime(prefs)}.` : 'Opens at midnight.'}</p>
    </div></div></div>` : ''}
  </aside>`;
}

function dayCard({ d, prefs, saved }) {
  const { n, entry, info } = d, past = d.status === 'past';
  const nav = `<div class="daynav">${n > 1 ? `<a class="navbtn" href="/app/day/${n - 1}">← Day ${n - 1}</a>` : '<span></span>'}${past
    ? `<a class="navbtn" href="${n + 1 === d.todayN ? '/app/today' : `/app/day/${n + 1}`}">${n + 1 === d.todayN ? 'Back to today →' : `Day ${n + 1} →`}</a>`
    : `<span class="locked">Day ${n + 1} opens tomorrow${prefs.email_on ? ` · email at ${sendTime(prefs)}` : ''}</span>`}</div>`;
  const banner = past ? `<p class="lookback">You're looking back at Day ${n}. ${d.lit ? 'You lit this star that morning.'
    : d.soft ? 'You came back to this morning later, and its star is softly lit.'
    : "You missed this morning, and that's fine. Reading it now softly lights its star."}</p>` : '';
  const button = !past && !d.lit ? `<button class="btn" type="submit" name="light" value="1">Light today's star</button>`
    : `${!past ? `<span class="btn done" aria-live="polite">Today's star is lit</span>` : ''}<button class="btn ghost" type="submit">Save note</button>`;
  return `<article class="card">
    ${nav}${banner}
    <div class="dayhead"><span><span class="daynum">Day ${n}</span> of your practice</span><span>${esc(longDate(d.date))}</span></div>
    <h1>${esc(info.day)}: ${esc(info.label)}</h1>
    ${entry.quote ? `<blockquote>“${esc(entry.quote)}”<cite>${esc(entry.by)}</cite></blockquote>` : ''}
    ${entry.reflection ? `<p class="soft">${esc(entry.reflection)}</p>` : ''}
    <div class="action"><h3>${past ? "That day's mission" : "Today's mission"}</h3><p>${esc(entry.mission)}</p></div>
    <form method="post" action="/app/day/${n}">
      <label for="jtext">${esc(entry.prompt || 'A few words about the day, if you like.')}</label>
      <textarea id="jtext" name="body" maxlength="10000" placeholder="A few words is plenty. Only you can see this.">${esc(d.journal)}</textarea>
      <div class="formrow"><span class="dim${saved ? ' saved' : ''}">${saved ? 'Saved.' : 'Private journal. Only you can see it.'}</span><span>${button}</span></div>
    </form>
    ${lessonLinks(info)}
  </article>`;
}

// While the zone is only our guess, app.js reports the browser's zone (once) and reloads.
const tzProbe = (prefs) => (prefs.tz_auto ? `<div hidden data-tz-auto="${esc(prefs.tz)}"></div>` : '');

// ---------- Pages ----------
function today({ user, d, sk, tom, prefs, nextLesson, saved, price }) {
  const main = d.status === 'lapsed' ? lapsedCard({ user, sk, price }) : dayCard({ d, prefs, saved });
  return page('Today', user, '/app/today', `${tzProbe(prefs)}${rhythm(sk.theme)}<div class="today">${main}${sidebar({ sk, tom: d.status === 'lapsed' ? null : tom, prefs, nextLesson })}</div>`);
}
function dayPage({ user, d, sk, prefs, nextLesson, saved }) {
  return page(`Day ${d.n}`, user, '', `${tzProbe(prefs)}<div class="today">${dayCard({ d, prefs, saved })}${sidebar({ sk, tom: null, prefs, nextLesson })}</div>`);
}
// Days ahead: never the content. Tomorrow gets its theme and teaser; later days only their date.
function notYet({ user, d, prefs }) {
  const tomorrow = d.n === d.todayN + 1;
  return page(`Day ${d.n}`, user, '', `<div class="card narrowcard">
    <p class="dim kicker">Day ${d.n} · ${esc(longDate(d.date))}</p>
    <h1>This morning hasn't arrived yet.</h1>
    ${tomorrow ? `<p class="soft">Tomorrow is ${esc(d.info.day)}: ${esc(d.info.label)}. ${esc(d.teaser)} It opens at midnight${prefs.email_on ? `, and your morning email arrives at ${sendTime(prefs)}` : ''}.</p>`
      : `<p class="soft">Day ${d.n} opens on ${esc(longDate(d.date))}.</p>`}
    <p class="soft">You can look back any time, never ahead.</p>
    <a class="btn" href="/app/today">Back to today</a></div>`);
}
function lapsedCard({ user, sk, price }) {
  const had = Boolean(user.daily_until);
  const ended = had ? longDate(daily.localDate(sk.tz, user.daily_until - 1)) : '';
  const renew = price.subs && config.SALES_OPEN
    ? `<form method="post" action="/checkout"><input type="hidden" name="plan" value="daily"><button class="btn" type="submit">${had ? 'Renew' : 'Add the Daily Mission'} · ${esc(price.renew)} ${esc(price.code)}/year</button></form>`
    : `<p class="dim">${had ? 'Renewal' : 'The Daily Mission'} opens soon.</p>`;
  return `<article class="card renew">
    <p class="dim kicker">${esc(longDate(sk.today))}</p>
    <h1>${had ? 'Your Daily Mission is resting.' : 'Add the Daily Mission.'}</h1>
    <p class="soft">${had ? `Your year of daily pages ended on ${esc(ended)}. Your lessons, your journal and your sky are all still here.`
      : 'A fresh page every morning: a short quote, a reflection, one small mission and a private journal prompt, with a calm morning email.'}</p>
    <p class="soft">${had ? `Renew for ${esc(price.renew || '$9')} a year and your morning pages pick up where you left off.` : `${esc(price.renew || '$9')} a year. Your lessons stay yours either way.`}</p>
    ${renew}
    ${had && sk.n > 1 ? `<p class="deeper"><a href="/app/day/${sk.n - 1}">Read your past pages</a><a href="/app/sky">See your sky</a><a href="/app/journal">Open your journal</a></p>` : ''}
  </article>`;
}

function sky({ user, sk }) {
  const range = sk.weeks > 8 ? `Showing weeks ${sk.weeks - 7} to ${sk.weeks}. Earlier weeks are kept in your sky.` : 'Your first eight weeks.';
  return page('My sky', user, '/app/sky', `<h1>Your night sky</h1>
    <p class="soft">Every morning you show up lights a star. Each week of your practice becomes its own constellation, for as long as you keep coming back.</p>
    <p class="dim">${range}</p>
    <div class="stats">
      <div class="stat"><b>${sk.lit}</b><span>mornings you showed up</span></div>
      <div class="stat"><b>${sk.weeks}</b><span>constellation${sk.weeks === 1 ? '' : 's'} begun</span></div>
      <div class="stat"><b>${sk.missed}</b><span>quiet mornings, no harm done</span></div>
      <div class="stat"><b>${sk.n}</b><span>day${sk.n === 1 ? '' : 's'} since you began</span></div>
    </div>
    <div class="fig"><div class="wide">${bigSky(sk, 4, 1000, 560, 9, 'g-wide')}</div><div class="narrow">${bigSky(sk, 2, 400, 1000, 7, 'g-narrow')}</div></div>
    <div class="legend"><span><i class="lg-lit"></i>Showed up</span><span><i class="lg-today"></i>Today, waiting</span><span><i class="lg-soft"></i>Read later</span><span><i class="lg-missed"></i>Missed, no harm done</span><span><i class="lg-ahead"></i>Still ahead</span></div>
    <p class="soft mt18">Tap any star to open that morning, including the ones you missed. Mornings still ahead stay closed until they arrive.</p>`);
}

function journal({ user, entries, first, q, theme, start }) {
  const link = (e) => (e.date >= start ? `/app/day/${daily.diffDays(start, e.date) + 1}` : null);
  const chip = (key, label) => {
    const qs = new URLSearchParams({ ...(q ? { q } : {}), ...(key ? { theme: key } : {}) }).toString();
    return `<a class="chip" href="/app/journal${qs ? `?${qs}` : ''}" aria-current="${key === theme}">${esc(label)}</a>`;
  };
  return page('Journal', user, '/app/journal', `<h1>Your journal</h1>
    <p class="soft">Everything you've written, newest first. Only you can see it.</p>
    ${first ? `<div class="card letter"><h3>A note from your first morning</h3><p class="dim">${esc(longDate(first.date))}</p>
      <p class="body">${first.body ? esc(first.body) : 'You began without writing anything. That counts too.'}</p></div>` : ''}
    <form class="tools" method="get" action="/app/journal" role="search">
      <input type="search" name="q" value="${esc(q)}" placeholder="Search your entries" aria-label="Search your entries">
      ${theme ? `<input type="hidden" name="theme" value="${esc(theme)}">` : ''}
      <button class="btn ghost" type="submit">Search</button>
    </form>
    <nav class="chips" aria-label="Filter by theme">${chip('', 'All')}${WEEK.map((k) => chip(k, daily.THEMES[k].label)).join('')}</nav>
    <div class="entries">${entries.length ? entries.map((e) => {
      const href = link(e);
      const when = `Day ${e.n}<small>${esc(shortDate(e.date))} · ${esc(e.info.label)}</small>`;
      return `<div class="entry">${href ? `<a class="when" href="${href}">${when}</a>` : `<span class="when">${when}</span>`}
        <div>${e.prompt ? `<p class="q">${esc(e.prompt)}</p>` : ''}<p class="body">${esc(e.body)}</p></div></div>`;
    }).join('') : `<p class="soft">${q || theme ? 'No entries match. Try another word or theme.' : "Nothing here yet. Whatever you write on a day's page lands here."}</p>`}</div>`);
}

// Time zones offered (the member's current zone is always included).
const ZONES = [
  ['America/St_Johns', 'St. John\'s (Newfoundland)'], ['America/Halifax', 'Halifax (Atlantic)'], ['America/Toronto', 'Toronto (Eastern)'],
  ['America/Winnipeg', 'Winnipeg (Central)'], ['America/Regina', 'Regina (Saskatchewan)'], ['America/Edmonton', 'Edmonton (Mountain)'],
  ['America/Vancouver', 'Vancouver (Pacific)'], ['America/New_York', 'New York (Eastern)'], ['America/Chicago', 'Chicago (Central)'],
  ['America/Denver', 'Denver (Mountain)'], ['America/Phoenix', 'Phoenix (Arizona)'], ['America/Los_Angeles', 'Los Angeles (Pacific)'],
  ['America/Anchorage', 'Anchorage (Alaska)'], ['Pacific/Honolulu', 'Honolulu (Hawaii)'], ['Europe/London', 'London'],
  ['Europe/Paris', 'Paris / Central Europe'], ['Asia/Kolkata', 'India'], ['Australia/Sydney', 'Sydney'],
];
const TIMES = []; for (let h = 5; h <= 10; h++) for (const m of [0, 30]) TIMES.push([h, m]);
function reminders({ user, prefs, saved }) {
  const zones = ZONES.some(([z]) => z === prefs.tz) ? ZONES : [[prefs.tz, prefs.tz.replace(/_/g, ' ')], ...ZONES];
  const times = TIMES.some(([h, m]) => h === prefs.send_hour && m === prefs.send_minute) ? TIMES : [[prefs.send_hour, prefs.send_minute], ...TIMES];
  return page('Reminders', user, '/app/reminders', `<h1>Morning reminders</h1>
    <p class="soft">One calm email each morning letting you know today's mission is ready. Change it any time.</p>
    ${saved ? `<p class="note">${saved === 'begin' ? 'Done. Today is Day 1 again, with a fresh sky. Your journal is all still here.' : 'Saved.'}</p>` : ''}
    <form class="card prefs" method="post" action="/app/reminders">
      <div class="pref"><div><b>Send my morning email</b><p class="dim m0">Every email also has a one-click way to stop them.</p></div>
        <label class="switch"><input type="checkbox" name="email_on" value="1"${prefs.email_on ? ' checked' : ''}> On</label></div>
      <div class="pref"><label for="send_time">Arrives at</label><select id="send_time" name="send_time">${times.map(([h, m]) => `<option value="${h}:${m}"${h === prefs.send_hour && m === prefs.send_minute ? ' selected' : ''}>${clock(h, m)}</option>`).join('')}</select></div>
      <div class="pref"><label for="tz">My time zone</label><select id="tz" name="tz">${zones.map(([z, label]) => `<option value="${esc(z)}"${z === prefs.tz ? ' selected' : ''}>${esc(label)}</option>`).join('')}</select></div>
      <div><button class="btn" type="submit">Save</button></div>
    </form>
    <div class="card prefs mt16" id="begin">
      <div class="pref"><div><b>Begin again</b><p class="dim m0">Start back at Day 1 with a fresh sky. Your journal stays.</p></div>
        <a class="btn ghost" href="/app/begin-again">Begin again</a></div>
    </div>`);
}
function beginAgain({ user, sk }) {
  return page('Begin again', user, '/app/reminders', `<div class="card narrowcard">
    <h1>Begin again at Day 1?</h1>
    <p class="soft">Today becomes Day 1 and your sky starts fresh. You're on Day ${sk.n} now.</p>
    <p class="soft">Your journal stays exactly as it is, and you'll never see the same mission twice.</p>
    <form method="post" action="/app/begin-again" class="formrow start">
      <button class="btn" type="submit">Yes, begin again</button><a class="navbtn" href="/app/reminders">Not now</a></form></div>`);
}

module.exports = { today, dayPage, notYet, sky, journal, reminders, beginAgain, longDate, sendTime, clock };
