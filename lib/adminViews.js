// The private traffic page (/admin/traffic). Plain server-rendered HTML; the CSP allows no inline
// styles or scripts, so the chart is SVG with attribute geometry and the styles live in /admin.css.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { esc } = require('./views');
const pricing = require('./pricing');
const mail = require('./mail');

// Email health at the top of every admin page: red when mail is misconfigured or anything was refused lately.
const when = (ms) => new Date(ms).toLocaleString('en-CA', { timeZone: 'America/Toronto', dateStyle: 'medium', timeStyle: 'short' });
function mailBox() {
  let h;
  try { h = mail.health(7); } catch { return ''; }
  if (!h.problem && !h.failures) return '<p class="mail-ok">Email: working. No refused emails in the last 7 days.</p>';
  return `<div class="mail-bad" role="alert"><p><strong>Email problem.</strong> ${h.problem ? esc(h.problem) : ''}</p>${h.failures ? `<p>${n(h.failures)} email${h.failures === 1 ? ' was' : 's were'} refused in the last 7 days. Latest: ${esc(when(h.last.ts))}${h.last.subject ? `, "${esc(h.last.subject)}"` : ''}${h.last.to_addr ? ` to ${esc(h.last.to_addr)}` : ''}. Reason: ${esc(h.last.error || 'unknown')}</p>` : ''}</div>`;
}

let CSS_V = 'x';
try { CSS_V = crypto.createHash('sha1').update(fs.readFileSync(path.join(__dirname, '..', 'public', 'admin.css'))).digest('hex').slice(0, 10); } catch { /* dev */ }

const LABELS = { youtube: 'YouTube', instagram: 'Instagram', facebook: 'Facebook', tiktok: 'TikTok', x: 'X / Twitter', linkedin: 'LinkedIn',
  'med-ad': 'Meditation ad', 'med-email': 'Meditation emails', 'med-locked': 'Locked members-only meditation',
  pinterest: 'Pinterest', reddit: 'Reddit', search: 'Search engines', ai: 'AI assistants', email: 'Email', direct: 'Direct / unknown', other: 'Other websites' };
const label = (s) => LABELS[s] || s;
const n = (x) => Number(x || 0).toLocaleString('en-CA');
const pct = (a, b) => (b ? `${((100 * a) / b).toFixed(a / b < 0.1 ? 1 : 0)}%` : '–');
const money = (rev) => Object.entries(rev).map(([c, cents]) => pricing.formatAmount(cents, c.toLowerCase())).join(' + ') || '–';
const shortDay = (d) => new Date(`${d}T12:00:00Z`).toLocaleDateString('en-CA', { month: 'short', day: 'numeric', timeZone: 'UTC' });

// One series (unique visitors per day): single gold hue, no legend, native SVG tooltips per bar.
function chart(series) {
  const W = 720, H = 180, padL = 34, padB = 26, padT = 10;
  const max = Math.max(4, ...series.map((d) => d.visitors));
  const step = Math.ceil(max / 4);
  const top = step * 4;
  const bw = (W - padL) / series.length;
  const y = (v) => padT + (H - padT - padB) * (1 - v / top);
  const grid = [0, 1, 2, 3, 4].map((i) => `<line class="grid" x1="${padL}" x2="${W}" y1="${y(i * step)}" y2="${y(i * step)}"/><text class="tick" x="${padL - 6}" y="${y(i * step) + 4}" text-anchor="end">${i * step}</text>`).join('');
  const every = Math.ceil(series.length / 10);
  const bars = series.map((d, i) => {
    const x = padL + i * bw + Math.max(1, bw * 0.18);
    const w = Math.max(2, bw * 0.64);
    const h = Math.max(0, y(0) - y(d.visitors));
    const r = Math.min(4, w / 2, h);
    const shape = h > 0
      ? `<path class="bar" d="M${x},${y(0)}V${y(0) - h + r}Q${x},${y(0) - h} ${x + r},${y(0) - h}H${x + w - r}Q${x + w},${y(0) - h} ${x + w},${y(0) - h + r}V${y(0)}Z"/>`
      : '';
    // Labels counted back from today, so the latest day is always labelled; it aligns right so it isn't clipped.
    const lastDay = i === series.length - 1;
    const xlab = (series.length - 1 - i) % every === 0
      ? `<text class="tick" x="${lastDay ? x + w : x + w / 2}" y="${H - 8}" text-anchor="${lastDay ? 'end' : 'middle'}">${esc(shortDay(d.day))}</text>` : '';
    return `<g><title>${esc(shortDay(d.day))}: ${n(d.visitors)} visitors, ${n(d.views)} page views</title><rect class="hit" x="${padL + i * bw}" y="${padT}" width="${bw}" height="${H - padT - padB}"/>${shape}</g>${xlab}`;
  }).join('');
  return `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Unique visitors per day">${grid}${bars}</svg>`;
}

// Which meditation gets played: one row per hour, most played first, so the top and bottom read at a glance.
function playsSection(p) {
  if (!p) return '';
  const titles = p.titles || {};
  const slugs = [...new Set([...Object.keys(titles), ...p.tracks.map((t) => t.track)])];
  const blank = { start: 0, free: 0, full: 0, m5: 0, m30: 0, end: 0, dl: 0 };
  const rows = slugs.map((s) => ({ ...blank, ...(p.tracks.find((t) => t.track === s) || {}), track: s, title: titles[s]?.title || s, kind: titles[s]?.kind || '' }))
    .sort((a, b) => b.start - a.start || b.m30 - a.m30 || b.end - a.end || a.title.localeCompare(b.title));
  const total = rows.reduce((a, t) => a + t.start, 0);
  const top = rows[0], bottom = rows[rows.length - 1];
  const ties = (v) => rows.filter((t) => t.start === v);
  let verdict;
  if (!total) verdict = 'No one has pressed play yet in this period.';
  else if (top.start === bottom.start) verdict = `All ${rows.length === 3 ? 'three' : rows.length === 4 ? 'four' : rows.length} are level: ${n(top.start)} each.`;
  else {
    const name = (list) => list.map((t) => `<strong>${esc(t.title)}</strong>`).join(' and ');
    const hi = ties(top.start), lo = ties(bottom.start);
    verdict = `Most played: ${name(hi)} (${n(top.start)}). Least played: ${name(lo)} (${n(bottom.start)}).`;
  }
  const tag = (t) => (!total || top.start === bottom.start ? '' : t.start === top.start ? ' <span class="pill top">most</span>' : t.start === bottom.start ? ' <span class="pill low">least</span>' : '');
  const body = rows.map((t) => `<tr><th scope="row">${esc(t.title)}${tag(t)}<br><span class="muted small">${esc(t.kind)}</span></th>
    <td><strong>${n(t.start)}</strong>${t.start ? ` <span class="muted small">(${n(t.free)} free · ${n(t.full)} full)</span>` : ''}</td>
    <td>${n(t.m5)}</td><td>${n(t.m30)}</td><td>${n(t.end)}</td><td>${n(t.dl)}</td></tr>`).join('');
  return `<section><h2>Meditations: which hour gets played</h2>
<p>${verdict}</p>
<div class="scroll"><table><thead><tr><th scope="col">Meditation</th><th scope="col">Pressed play</th><th scope="col">Heard 5 min</th><th scope="col">Heard 30 min</th><th scope="col">Heard to the end</th><th scope="col">Downloads</th></tr></thead>
<tbody>${body}</tbody></table></div>
${p.ad && (p.ad.shown || p.ad.click) ? `<p><strong>The ad before the free meditations:</strong> shown to ${n(p.ad.shown)}, watched to the end by ${n(p.ad.done)}${p.ad.skip ? `, skipped by ${n(p.ad.skip)}` : ''}, <strong>${n(p.ad.click)} clicked Begin</strong> (${pct(p.ad.click, p.ad.shown)}). Sales it brought show as "Meditation ad" in the sources table above.</p>` : '<p class="muted">No one has seen the ad before the free meditations in this period yet.</p>'}
<p class="muted small">Each number is people: one per browser per day, so someone who plays the same hour twice in a day counts once. "Free" is the edition with the spoken reminders; "full" is the uninterrupted one, after email. "Heard" is time actually played (skipping ahead doesn't count). Downloads are counted when they start; what happens after that can't be seen.${p.own ? ` Your own ${n(p.own)} play${p.own === 1 ? '' : 's'} in this period ${p.own === 1 ? 'is' : 'are'} left out.` : ' Your own plays are left out.'}</p>
</section>`;
}

// The homepage and /how-it-works: which videos people play, how far down they get, what they click (page_events).
// The homepage became the short video-first page on 2026-12-10; the long page it was moved to /how-it-works.
// Each page gets its own names, and the old homepage is shown only as a comparison, never added in.
const HOME = {
  videos: { 'choosing-abundance': ['Free lesson 2: Choosing Abundance, in full', 'The free-lesson section, under the three steps'] },
  parts: [['steps', 'The three steps (email, today’s page, sky)'], ['free-lesson', 'The free lesson (Lesson 2 player)'], ['meds', 'The free meditations box'],
    ['end', 'The offer card at the end'], ['faq', 'The three questions under the offer']],
  // Every link and button on the current homepage, top to bottom. The normal view lists them all, clicked or not.
  clicks: {
    'nav-free-lesson': 'Free lesson, top menu (computers and tablets)',
    'hero-free-lesson': '"Watch a full lesson free (5 min)", the main button at the top',
    'hero-to-price': '"Already ready? Begin →", top of the page (jumps to the offer)',
    'lessons-list': 'Opened "See what’s inside the 8 five-minute lessons"',
    'steps-more': '"See how it works, step by step →"',
    'lesson-to-price': '"Ready to begin? $19 →", under the free lesson (jumps to the offer)',
    'meds-email': 'Sent the meditation email box',
    'home-play': '"or just press play →" (meditations, no email)',
    'buy-close': 'Begin button, in the offer card',
    'close-free-lesson': '"Want to see the tone first? Watch Lesson 2 free above.", in the offer card',
    'faq-1': 'Question: read mindset books before, how is this different?',
    'faq-2': 'Question: how much time does it take?',
    'faq-3': 'Question: how does the yearly renewal work?',
    'buy-sticky': 'Begin button, the slim bar on phones',
  },
};
// Names from earlier homepage versions: labels for the archive view only, never listed in the normal view.
const OLD_HOME_CLICKS = { 'buy-hero': 'Buy button, under the film (earlier layout)', 'nav-begin': 'Begin button, top menu (earlier layout)', 'jump-price': 'Begin button, top menu (earlier layout)' };
const HIW = {
  videos: {
    'teaser-a': ['Trailer: "You were taught to compete"', 'Under "Sound familiar?", near the top'],
    'choosing-abundance': ['Free lesson 2: Choosing Abundance', 'The "Try a lesson free" box'],
    'day-in-the-life': ['A day with Mission Abundance', 'The "Live it" section'],
    'teaser-b': ['Trailer: "Notice the rush"', 'The small vertical one, lower down'],
  },
  parts: [['trailer', '"Sound familiar?" and the first trailer'], ['lessons', 'The lessons'], ['free-lesson', 'The free lesson'], ['day', 'A day with it'],
    ['price', 'The price box'], ['faq', 'Questions'], ['end', 'The very end (closing button)']],
  clicks: {
    'buy-hero': 'Buy button, top of the page', 'buy-sticky': 'Buy button, the slim bar on phones', 'buy-price': 'Buy button, in the price box',
    'buy-close': 'Buy button, at the very end', 'home-hero': 'Free meditations card, under the first buy button', 'home-card': 'Free meditations card, at the very end',
    'home-price': 'Free meditations line, under the price box', 'jump-day': '"See one day with it ↓"', 'jump-lessons': '"Learn it" box (jumps to the lessons)',
    'jump-live': '"Live it" box (jumps to the daily mission)', 'jump-preview': 'Free lesson link (top menu, or "on this page" by the price)',
    'nav-begin': 'Begin button, top menu', 'nav-free-lesson': 'Free lesson, top menu',
  },
};
const COMMON_CLICKS = { 'go-meditations': 'Meditations, top menu', 'go-login': 'Sign in', 'go-home': 'The logo / home link', 'go-how-it-works': 'Link to How it works' };
const clickName = (names, k) => names[k] || COMMON_CLICKS[k] || (k.startsWith('faq-') ? `Opened question ${k.slice(4)}` : k.startsWith('out-') ? `Link out to ${k.slice(4)}`
  : k.startsWith('go-') ? `Link to /${k.slice(3).replace(/-/g, '/')}` : k);
const tables = (e, cfg) => {
  const vids = Object.entries(cfg.videos).map(([k, [title, place]]) => { const v = e.videos[k] || { play: 0, half: 0, end: 0 };
    return `<tr><th scope="row">${esc(title)}<br><span class="muted small">${esc(place)}</span></th><td><strong>${n(v.play)}</strong>${v.play ? ` <span class="muted small">${pct(v.play, e.visitors)}</span>` : ''}</td><td>${n(v.half)}</td><td>${n(v.end)}</td></tr>`; }).join('');
  const parts = cfg.parts.map(([k, label]) => `<tr><th scope="row">${esc(label)}</th><td><strong>${n(e.seen[k] || 0)}</strong></td><td>${pct(e.seen[k] || 0, e.visitors)}</td></tr>`).join('');
  const labels = { ...(cfg.oldClicks || {}), ...cfg.clicks };
  const got = new Map(e.clicks.map((c) => [c.name, c]));
  const list = cfg.allClicks
    ? [...Object.keys(cfg.clicks).map((k) => got.get(k) || { name: k, people: 0, clicks: 0 }), ...e.clicks.filter((c) => !(c.name in cfg.clicks))]
    : e.clicks;
  const clicks = list.length ? list.map((c) => `<tr${c.clicks ? '' : ' class="muted"'}><th scope="row">${esc(clickName(labels, c.name))}<br><span class="muted small">${esc(c.name)}</span></th><td><strong>${n(c.people)}</strong></td><td>${n(c.clicks)}</td></tr>`).join('')
    : '<tr><td colspan="3" class="muted">No clicks recorded yet.</td></tr>';
  return `<h3>Videos</h3>
<div class="scroll"><table><thead><tr><th scope="col">Video</th><th scope="col">Pressed play</th><th scope="col">Watched half</th><th scope="col">Watched to the end</th></tr></thead><tbody>${vids}</tbody></table></div>
<h3>How far down they got</h3>
<div class="scroll"><table><thead><tr><th scope="col">Part of the page</th><th scope="col">People who saw it</th><th scope="col">Of visitors to this page</th></tr></thead><tbody>${parts}</tbody></table></div>
<h3>What they clicked</h3>
<div class="scroll"><table><thead><tr><th scope="col">Link or button</th><th scope="col">People</th><th scope="col">Clicks</th></tr></thead><tbody>${clicks}</tbody></table></div>`;
};
const FOOT = '<p class="muted small">People: one per browser per day; your own visits and signed-in members are left out. "Watched half" and "to the end" count real playing time, so skipping ahead doesn\'t count.</p>';
function homepageSection(e, c) {
  if (!e) return '';
  const empty = { visitors: 0, anyVideo: 0, anyBuy: 0, anyClick: 0, seen: {}, videos: {} };
  const h = e.home, o = e.oldHome || empty, v = e.v2Home || empty, v3 = e.v3Home || empty;
  const when = (ts) => esc(new Date(ts).toLocaleString('en-CA', { timeZone: 'America/Toronto', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }).replace(/\.$/, ''));
  const signups = (c && c.signups && c.signups['home-meds']) || 0;
  const lesson = h.videos['choosing-abundance'] || { play: 0, half: 0, end: 0 };
  const cell = (x, of, strong) => `<td>${strong ? `<strong>${n(x)}</strong>` : n(x)} <span class="muted small">${pct(x, of)}</span></td>`;
  const row = (label, get) => `<tr><th scope="row">${esc(label)}</th>${cell(get(o), o.visitors)}${cell(get(v), v.visitors)}${cell(get(v3), v3.visitors)}${cell(get(h), h.visitors, true)}</tr>`;
  const compare = `<h3>This homepage against the earlier ones</h3>
<div class="scroll"><table><thead><tr><th scope="col">People who…</th><th scope="col">Old long page<br><span class="muted small">Dec 8 to Dec 10, all of it</span></th><th scope="col">First video-first copy<br><span class="muted small">Dec 10 to Dec 21, all of it</span></th><th scope="col">Morning copy, film on top<br><span class="muted small">Dec 21 to 22, all of it</span></th><th scope="col">Current layout<br><span class="muted small">this period</span></th></tr></thead><tbody>
${row('opened the homepage', (x) => x.visitors)}
${row('played a video', (x) => x.anyVideo)}
${row('pressed a buy button', (x) => x.anyBuy)}
${row('clicked anything', (x) => x.anyClick)}
${row('reached the very end', (x) => x.seen.end || 0)}
</tbody></table></div>
<p class="muted small">Percentages are of the people who opened that version. The old page had more to scroll through and four videos, so "reached the end" and "played a video" are not quite the same test; "pressed a buy button" is. The two video-first versions share the same film and layout; only the words changed. The current layout has no film: its only video is the free Lesson 2.</p>`;
  return `<section><h2>The homepage: what people do there</h2>
<p class="muted">${e.archive
    ? `Current layout since ${when(e.switchedAt)}. The table at the bottom compares it with the earlier versions.`
    : `Counting since ${when(e.switchedAt)}, the current homepage only. Every link and button on the page is listed below, clicked or not.`}</p>
<p><strong>${n(h.visitors)}</strong> people opened the homepage. <strong>${n(lesson.play)}</strong> pressed play on the free lesson (${pct(lesson.play, h.visitors)}), <strong>${n(lesson.half)}</strong> watched at least half. <strong>${n(h.anyBuy)}</strong> pressed a buy button (${pct(h.anyBuy, h.visitors)}). <strong>${n(signups)}</strong> signed up for the meditations from the email box.</p>
${tables(h, e.archive ? { ...HOME, oldClicks: OLD_HOME_CLICKS } : { ...HOME, allClicks: true })}
${e.archive ? compare : ''}
${FOOT}
</section>
<section><h2>How it works: what people do there</h2>
<p><strong>${n(e.hiw.visitors)}</strong> people opened /how-it-works. <strong>${n(e.hiw.anyVideo)}</strong> played at least one video (${pct(e.hiw.anyVideo, e.hiw.visitors)}); <strong>${n(e.hiw.anyBuy)}</strong> pressed a buy button (${pct(e.hiw.anyBuy, e.hiw.visitors)}); <strong>${n(e.hiw.anyClick)}</strong> clicked something (${pct(e.hiw.anyClick, e.hiw.visitors)}).</p>
${tables(e.hiw, HIW)}
${FOOT}
</section>`;
}

// The buttons we watch, and what came after each click.
function clicksSection(c, bySource) {
  if (!c) return '';
  const adSales = bySource.find((s) => s.source === 'med-ad');
  const rows = [
    ['Homepage → free meditations', '"or just press play →" under the email box (no email asked)', c['home-play'], `${n(c.signups['home-play'] || 0)} signed up for the meditations`],
    ['How it works → free meditations', 'The card under the first buy button, top of the page', c['home-hero'], `${n(c.signups['home-hero'] || 0)} signed up for the meditations`],
    ['How it works → free meditations', 'The card under the closing button: "Start with a free hour of guided gratitude"', c['home-card'], `${n(c.signups['home-card'] || 0)} signed up for the meditations`],
    ['How it works → free meditations', 'The line under the price box: "Not ready yet? Start with a free hour…"', c['home-price'], `${n(c.signups['home-price'] || 0)} signed up for the meditations`],
    ['The ad → $19 offer', 'Begin button, while the ad plays', c['ad-bar'], ''],
    ['The ad → $19 offer', 'The big gold BEGIN · $19 button at the end', c['ad-card'], ''],
  ].map(([where, what, x, next]) => `<tr><th scope="row">${esc(where)}<br><span class="muted small">${esc(what)}</span></th><td><strong>${n(x.people)}</strong></td><td>${n(x.clicks)}</td><td>${next ? esc(next) : ''}</td></tr>`).join('');
  return `<section><h2>Buttons</h2>
<div class="scroll"><table><thead><tr><th scope="col">Button</th><th scope="col">People who clicked</th><th scope="col">Clicks</th><th scope="col">Then</th></tr></thead>
<tbody>${rows}</tbody></table></div>
<p>Sales from the ad: <strong>${n(adSales ? adSales.paid : 0)}</strong>${adSales && adSales.paid ? ` (${esc(money(adSales.revenue))})` : ''}, credited as "Meditation ad" in the sources table.</p>
<p class="muted small">People: one per browser per day. Clicks: every click. Your own clicks are left out${c.own ? ` (${n(c.own)} in this period)` : ''}.</p>
</section>`;
}

function trafficPage(r) {
  const periods = [[1, 'Today'], [7, '7 days'], [30, '30 days'], [90, '90 days']];
  const tabs = periods.map(([d, l]) => `<a href="/admin/traffic?days=${d}${r.archive ? '&amp;archive=1' : ''}"${d === r.days ? ' aria-current="page"' : ''}>${l}</a>`).join('');
  const totalPaid = r.bySource.reduce((a, s) => a + s.paid, 0);
  const sourceRows = r.bySource.length
    ? r.bySource.map((s) => `<tr><th scope="row">${esc(label(s.source))}</th><td>${n(s.visitors)}</td><td>${n(s.paid)}${s.refunded ? ` <span class="muted">(${n(s.refunded)} refunded)</span>` : ''}</td>
        <td>${esc(money(s.revenue))}</td><td>${n(s.checkouts)}</td><td>${pct(s.paid, s.visitors)}</td><td>${n(s.views)}</td></tr>`).join('')
    : '<tr><td colspan="7" class="muted">No visits recorded yet.</td></tr>';
  const pageRows = r.pages.map((p) => `<tr><th scope="row"><code>${esc(p.path)}</code></th><td>${n(p.visitors)}</td><td>${n(p.views)}</td></tr>`).join('') || '<tr><td colspan="3" class="muted">None yet.</td></tr>';
  const refRows = r.referrers.map((p) => `<tr><th scope="row">${esc(p.referrer)}</th><td>${esc(label(p.source))}</td><td>${n(p.visitors)}</td></tr>`).join('') || '<tr><td colspan="3" class="muted">None yet.</td></tr>';
  const untracked = Math.max(0, r.allSales - r.bySource.reduce((a, s) => a + s.paid + s.refunded, 0));
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow"><title>Traffic · Mission Abundance</title>
<link rel="icon" href="/favicon.svg" type="image/svg+xml"><link rel="stylesheet" href="/admin.css?v=${CSS_V}">
</head><body><main>
<header><p class="eyebrow">Mission Abundance · private</p><h1>Traffic</h1>
${mailBox()}
<nav class="tabs" aria-label="Period">${tabs}</nav>
<p class="muted">${esc(shortDay(r.since))} to ${esc(shortDay(r.today))}, Toronto time. Refresh the page for the latest numbers.</p>
${r.archive
  ? `<p class="note">Archive view: this includes days before ${esc(shortDay(r.freshFrom))}. <a href="/admin/traffic?days=${r.days}">Back to the current numbers</a></p>`
  : `<p class="muted small">Everything here counts from ${esc(shortDay(r.freshFrom))}, the new homepage, forward.${r.clamped ? ' Longer periods start there too until they fill up.' : ''}</p>`}</header>

<section class="tiles">
  <div><span class="big">${n(r.totals.visitors)}</span><span>visitors</span></div>
  <div><span class="big">${n(r.totals.views)}</span><span>page views</span></div>
  <div><span class="big">${n(r.checkoutsTotal)}</span><span>went to checkout</span></div>
  <div><span class="big">${n(totalPaid)}</span><span>paid</span></div>
</section>
<p class="muted small">Robots and scrapers, left out of every number on this page: ${r.robots && r.robots.views ? `<strong>${n(r.robots.views)} page view${r.robots.views === 1 ? '' : 's'}</strong> from ${n(r.robots.visitors)} browser-day${r.robots.visitors === 1 ? '' : 's'} that never ran the page (most: ${r.robots.pages.map((p) => `${esc(p.path)} ${n(p.views)}`).join(', ')})` : 'none in this period'}. A visitor counts only once their browser runs the page, which real browsers do and scrapers calling themselves a browser don't (checked from ${esc(shortDay(r.humanFrom))}; earlier days are counted as before).</p>

${r.days > 1 ? `<section><h2>Visitors per day</h2>${chart(r.series)}</section>` : ''}

${homepageSection(r.events, r.clicks)}

${playsSection(r.plays)}

${clicksSection(r.clicks, r.bySource)}

<section><h2>Where visitors came from</h2>
<div class="scroll"><table><thead><tr><th scope="col">Source</th><th scope="col">Visitors</th><th scope="col">Paid</th><th scope="col">Revenue</th><th scope="col">Went to checkout</th><th scope="col">Paid ÷ visitors</th><th scope="col">Page views</th></tr></thead>
<tbody>${sourceRows}</tbody></table></div>
${untracked ? `<p class="note">${n(untracked)} sale${untracked === 1 ? '' : 's'} in this period started before tracking began (or outside the site), so ${untracked === 1 ? "it isn't" : "they aren't"} credited to a source.</p>` : ''}
<p class="muted small">Your own visits are not in any number on this page${r.own && r.own.views ? `: ${n(r.own.views)} page view${r.own.views === 1 ? '' : 's'} from your ${n(r.own.visitors)} browser-day${r.own.visitors === 1 ? '' : 's'} in this period were left out` : ''}. A browser is known to be yours once you open this page on it (each device and browser, once a year).</p>
<p class="muted small">A visitor counts once per day. Instagram's and TikTok's in-app browsers often hide where a visitor came from, so those visits land in "Direct / unknown" unless the link carries a tag such as <code>?src=ig</code>. A sale is credited to the last outside source that brought that browser here in the 30 days before.</p>
</section>

<section class="two">
  <div><h2>Pages</h2><table><thead><tr><th scope="col">Page</th><th scope="col">Visitors</th><th scope="col">Views</th></tr></thead><tbody>${pageRows}</tbody></table></div>
  <div><h2>Referring sites</h2><table><thead><tr><th scope="col">Site</th><th scope="col">Counted as</th><th scope="col">Visitors</th></tr></thead><tbody>${refRows}</tbody></table></div>
</section>
<p class="muted small"><a href="/admin/members">Members</a> · <a href="/admin/grant">Give access</a>${r.archive ? '' : ` · <a href="/admin/traffic?days=90&amp;archive=1">Archive (numbers from before ${esc(shortDay(r.freshFrom))}, kept)</a>`}</p>
</main></body></html>`;
}

// Give someone access by hand (friends, review copies, the owner's own account). See POST /admin/grant in server.js.
function grantPage({ email = '', name = '', done = null, error = '' } = {}) {
  const result = done ? `<div class="note"><p><strong>Done.</strong> ${esc(done.email)} has the lessons for life${done.lifetime ? ' and the Daily Mission for life (no renewal)' : ' and a year of the Daily Mission'}${done.already ? '. This address already had access, so nothing new was recorded.' : ', recorded as paid at $0.'}</p>
<p>${done.sent ? `The mail server accepted the access email just now${done.resent ? ' (sent again)' : ''}, with a link to set a password. If it isn't in the inbox in a few minutes, look in Spam and Promotions. The welcome series follows on days 1, 3, 7, 14 and 30, and the morning emails start tomorrow.` : done.sentBefore ? 'The access email was already sent to this address before, so it was not sent again.' : done.error ? '' : 'No email was sent.'}</p>${done.error ? `<p><strong>The email did not go out:</strong> ${esc(done.error)}</p>` : ''}
<form method="post" action="/admin/grant/resend"><input type="hidden" name="email" value="${esc(done.email)}"><button type="submit" class="resend">Send the access email again</button></form></div>` : '';
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow"><title>Give access · Mission Abundance</title>
<link rel="icon" href="/favicon.svg" type="image/svg+xml"><link rel="stylesheet" href="/admin.css?v=${CSS_V}">
</head><body><main>
<header><p class="eyebrow">Mission Abundance · private</p><h1>Give access</h1>
${mailBox()}
<p class="muted">For friends, review copies or your own account: the same account, emails and welcome series a buyer gets. It is recorded as paid at $0, so no revenue is invented and no "New sale" email goes out.</p></header>
${error ? `<p class="note"><strong>${esc(error)}</strong></p>` : ''}${result}
<section><form class="grant" method="post" action="/admin/grant">
<label>Name <input type="text" name="name" value="${esc(name)}" autocomplete="off"></label>
<label>Email <input type="email" name="email" value="${esc(email)}" required autocomplete="off"></label>
<label class="check"><input type="checkbox" name="lifetime" value="1" checked> <span>Daily Mission for life (no renewal). Unticked: one year, like a $19 purchase.</span></label>
<label class="check"><input type="checkbox" name="send" value="1" checked> <span>Send the emails a buyer gets: the access email now (with a link to set a password), then the welcome series.</span></label>
<button type="submit">Give access</button>
</form></section>
<p class="muted small"><a href="/admin/traffic">Traffic</a> · <a href="/admin/members">Members</a></p>
</main></body></html>`;
}

// Who has an account and what they've done with it (/admin/members). Journal text is never shown.
const KIND = { first: 'Bought', legacy: 'Bought (early $9)', renewal: 'Bought', 'daily-start': 'Bought', gift: 'Gift', other: 'Access', none: 'No access' };
function ago(ms) {
  if (!ms) return '';
  const d = Math.floor((Date.now() - ms) / 864e5);
  const h = Math.floor((Date.now() - ms) / 36e5);
  return h < 1 ? 'within the hour' : h < 24 ? `${h} hour${h === 1 ? '' : 's'} ago` : d === 1 ? 'yesterday' : d < 60 ? `${d} days ago` : when(ms).split(',')[0];
}
const stamp = (ms, none = '—') => (ms ? `<span title="${esc(when(ms))}">${esc(ago(ms))}</span>` : `<span class="muted">${none}</span>`);
function membersPage(rows) {
  const week = Date.now() - 7 * 864e5;
  const tiles = [
    [rows.filter((r) => r.access).length, 'members with access'],
    [rows.filter((r) => r.access && r.passwordSet).length, 'have signed in (password set)'],
    [rows.filter((r) => r.lastActive && r.lastActive > week).length, 'active in the last 7 days'],
    [rows.filter((r) => r.lessonsDone > 0).length, 'finished at least one lesson'],
  ].map(([v, l]) => `<div><span class="big">${n(v)}</span><span>${esc(l)}</span></div>`).join('');
  const body = rows.map((r) => {
    const how = KIND[r.kind] || 'Access';
    const money = r.kind === 'gift' ? '' : r.amount ? ` · ${(r.amount / 100).toLocaleString('en-CA', { style: 'currency', currency: (r.currency || 'cad').toUpperCase() })}` : '';
    const daily = r.lifetime ? 'for life' : r.dailyUntil ? (r.dailyUntil > Date.now() ? `to ${when(r.dailyUntil).split(',').slice(0, 2).join(',')}` : 'lapsed') : '—';
    return `<tr><th scope="row"><strong>${esc(r.name || r.email.split('@')[0])}</strong><br><span class="muted small">${esc(r.email)}</span></th>
<td>${esc(how + money)}<br><span class="muted small">joined ${esc(ago(r.joined))}</span></td>
<td>${esc(daily)}</td>
<td>${r.passwordSet ? '<span class="yes">Yes</span>' : `<span class="no">Not yet</span>${r.accessEmail ? `<br><span class="muted small">email sent ${esc(ago(r.accessEmail))}</span>` : ''}`}</td>
<td>${stamp(r.lastLogin)}</td><td>${stamp(r.lastActive)}</td>
<td>${n(r.lessonsDone)} / ${n(r.lessonsTotal)}</td><td>${n(r.missions)}</td><td>${n(r.stars)}</td><td>${r.journal ? n(r.journal) : '<span class="muted">0</span>'}</td></tr>`;
  }).join('') || '<tr><td colspan="10" class="muted">No accounts yet.</td></tr>';
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow"><title>Members · Mission Abundance</title>
<link rel="icon" href="/favicon.svg" type="image/svg+xml"><link rel="stylesheet" href="/admin.css?v=${CSS_V}">
</head><body><main class="wide">
<header><p class="eyebrow">Mission Abundance · private</p><h1>Members</h1>
${mailBox()}
<p class="muted">Everyone with an account, newest first: whether they've signed in and how far they've gone. Hover a time for the exact date. What anyone writes in their journal stays private; only the number of entries shows.</p></header>
<section><div class="tiles">${tiles}</div></section>
<section><div class="scroll"><table class="members"><thead><tr><th scope="col">Member</th><th scope="col">How</th><th scope="col">Daily Mission</th><th scope="col">Signed in</th><th scope="col">Last sign-in</th><th scope="col">Last active</th><th scope="col">Lessons done</th><th scope="col">Missions opened</th><th scope="col">Stars lit</th><th scope="col">Journal entries</th></tr></thead>
<tbody>${body}</tbody></table></div>
<p class="muted small">"Signed in" means they set a password from the access email. "Last active" is the latest of a visit while signed in, a lesson finished, a mission opened, a star lit or a journal entry. Visits while signed in are recorded from Dec 15, 2026, so earlier activity shows only through lessons, missions and stars. A mission counts as opened when they open that day on the site; the morning email alone doesn't count.</p></section>
<p class="muted small"><a href="/admin/traffic">Traffic</a> · <a href="/admin/grant">Give access</a></p>
</main></body></html>`;
}

module.exports = { trafficPage, grantPage, membersPage, playsSection, chart, label };
