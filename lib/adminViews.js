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

// The homepage: which videos people play, how far down they get, what they click (page_events, from 2026-12-08).
const VIDEO_NAMES = {
  'teaser-a': ['Trailer: "You were taught to compete"', 'Under "Sound familiar?", near the top'],
  'choosing-abundance': ['Free lesson 2: Choosing Abundance', 'The "Try a lesson free" box'],
  'day-in-the-life': ['A day with Mission Abundance', 'The "Live it" section'],
  'teaser-b': ['Trailer: "Notice the rush"', 'The small vertical one, lower down'],
};
const PARTS = [['trailer', '"Sound familiar?" and the first trailer'], ['lessons', 'The lessons'], ['free-lesson', 'The free lesson'], ['day', 'A day with it'],
  ['price', 'The price box'], ['faq', 'Questions'], ['end', 'The very end (closing button)']];
const CLICK_NAMES = {
  'buy-hero': 'Buy button, top of the page', 'buy-sticky': 'Buy button, the slim bar on phones', 'buy-price': 'Buy button, in the price box',
  'buy-close': 'Buy button, at the very end', 'home-hero': 'Free meditations card, under the first buy button', 'home-card': 'Free meditations card, at the very end',
  'home-price': 'Free meditations line, under the price box', 'jump-day': '"See one day with it ↓"', 'jump-lessons': '"Learn it" box (jumps to the lessons)',
  'jump-live': '"Live it" box (jumps to the daily mission)', 'jump-preview': 'Free lesson link (top menu, or "on this page" by the price)', 'jump-price': 'Price link, top menu',
  'go-meditations': 'Meditations, top menu', 'go-login': 'Sign in', 'go-home': 'The logo / home link',
};
const clickName = (k) => CLICK_NAMES[k] || (k.startsWith('faq-') ? `Opened question ${k.slice(4)}` : k.startsWith('out-') ? `Link out to ${k.slice(4)}` : k.startsWith('go-') ? `Link to /${k.slice(3).replace(/-/g, '/')}` : k);
function homepageSection(e) {
  if (!e) return '';
  const fresh = e.startedOn ? ` Counting began ${esc(e.startedOn)}; earlier days show nothing.` : ' Counting has just begun: nothing recorded yet.';
  const vids = Object.entries(VIDEO_NAMES).map(([k, [title, place]]) => { const v = e.videos[k] || { play: 0, half: 0, end: 0 };
    return `<tr><th scope="row">${esc(title)}<br><span class="muted small">${esc(place)}</span></th><td><strong>${n(v.play)}</strong>${v.play ? ` <span class="muted small">${pct(v.play, e.home)}</span>` : ''}</td><td>${n(v.half)}</td><td>${n(v.end)}</td></tr>`; }).join('');
  const parts = PARTS.map(([k, label]) => `<tr><th scope="row">${esc(label)}</th><td><strong>${n(e.seen[k] || 0)}</strong></td><td>${pct(e.seen[k] || 0, e.home)}</td></tr>`).join('');
  const clicks = e.clicks.length ? e.clicks.map((c) => `<tr><th scope="row">${esc(clickName(c.name))}<br><span class="muted small">${esc(c.name)}</span></th><td><strong>${n(c.people)}</strong></td><td>${n(c.clicks)}</td></tr>`).join('')
    : '<tr><td colspan="3" class="muted">No clicks recorded yet.</td></tr>';
  return `<section><h2>The homepage: what people do there</h2>
<p><strong>${n(e.home)}</strong> people opened the homepage${e.clamped ? ` since ${esc(shortDay(e.from))}, when this counting began` : ''}. <strong>${n(e.anyVideo)}</strong> played at least one video (${pct(e.anyVideo, e.home)}); <strong>${n(e.anyClick)}</strong> clicked something (${pct(e.anyClick, e.home)}).</p>
<h3>Videos</h3>
<div class="scroll"><table><thead><tr><th scope="col">Video</th><th scope="col">Pressed play</th><th scope="col">Watched half</th><th scope="col">Watched to the end</th></tr></thead><tbody>${vids}</tbody></table></div>
<h3>How far down they got</h3>
<div class="scroll"><table><thead><tr><th scope="col">Part of the page</th><th scope="col">People who saw it</th><th scope="col">Of homepage visitors</th></tr></thead><tbody>${parts}</tbody></table></div>
<h3>What they clicked</h3>
<div class="scroll"><table><thead><tr><th scope="col">Link or button</th><th scope="col">People</th><th scope="col">Clicks</th></tr></thead><tbody>${clicks}</tbody></table></div>
<p class="muted small">People: one per browser per day; your own visits and signed-in members are left out. "Watched half" and "to the end" count real playing time, so skipping ahead doesn't count.${fresh}</p>
</section>`;
}

// The buttons we watch, and what came after each click.
function clicksSection(c, bySource) {
  if (!c) return '';
  const adSales = bySource.find((s) => s.source === 'med-ad');
  const rows = [
    ['Homepage → free meditations', 'The card under the first buy button, top of the page', c['home-hero'], `${n(c.signups['home-hero'] || 0)} signed up for the meditations`],
    ['Homepage → free meditations', 'The card under the closing button: "Start with a free hour of guided gratitude"', c['home-card'], `${n(c.signups['home-card'] || 0)} signed up for the meditations`],
    ['Homepage → free meditations', 'The line under the price box: "Not ready yet? Start with a free hour…"', c['home-price'], `${n(c.signups['home-price'] || 0)} signed up for the meditations`],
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
  const tabs = periods.map(([d, l]) => `<a href="/admin/traffic?days=${d}"${d === r.days ? ' aria-current="page"' : ''}>${l}</a>`).join('');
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
<p class="muted">${esc(shortDay(r.since))} to ${esc(shortDay(r.today))}, Toronto time. Refresh the page for the latest numbers.</p></header>

<section class="tiles">
  <div><span class="big">${n(r.totals.visitors)}</span><span>visitors</span></div>
  <div><span class="big">${n(r.totals.views)}</span><span>page views</span></div>
  <div><span class="big">${n(r.checkoutsTotal)}</span><span>went to checkout</span></div>
  <div><span class="big">${n(totalPaid)}</span><span>paid</span></div>
</section>

${r.days > 1 ? `<section><h2>Visitors per day</h2>${chart(r.series)}</section>` : ''}

${homepageSection(r.events)}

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
<p class="muted small"><a href="/admin/traffic">Traffic</a></p>
</main></body></html>`;
}

module.exports = { trafficPage, grantPage, playsSection, chart, label };
