// Server-rendered pages. All copy comes from docs/course_copy.md (Parts A, B, E, F).
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const config = require('./config');
const pricing = require('./pricing');
const { course, lessons, hasAudio, hasWorksheet } = require('./content');

// Cache-busting: a short hash of each static file's contents, read once at startup.
// Changes only when the file's content changes, so Cloudflare/browser caches never
// serve a stale site.css or app.js after a deploy.
const assetVersion = (file) => {
  try {
    const buf = fs.readFileSync(path.join(__dirname, '..', 'public', file));
    return crypto.createHash('sha1').update(buf).digest('hex').slice(0, 10);
  } catch { return Date.now().toString(36); }
};
const CSS_V = assetVersion('site.css');
const JS_V = assetVersion('app.js');
const GA_V = assetVersion('ga.js');
const DAILY_CSS_V = assetVersion('daily.css');

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
// Tiny inline markdown, applied after escaping: **bold**, *italic*, and [text](/path) links to this site only.
const md = (s) => esc(s).replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>').replace(/\*(.+?)\*/g, '<em>$1</em>')
  .replace(/\[([^\]]+)\]\((\/[a-z0-9\-\/#]*)\)/g, '<a href="$2">$1</a>');
const fmt = (sec) => `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`;
const lessonMeta = (l) => l.meta.split(' · ').filter((p) => !p.startsWith('Episode')).join(' · ');

// Members with access get the Daily Mission menu; `active` marks the current page.
const MEMBER_NAV = [['/app/today', 'Today'], ['/app/sky', 'My sky'], ['/app/journal', 'Journal'], ['/app/meditations', 'Meditations'], ['/app', 'Course'], ['/app/reminders', 'Reminders'], ['/account', 'Account']];
// Our social profiles (Kennon, 2026-12-15: "even a set of simple icons", so people who find the site through search can
// follow along). Shown as quiet icons in the footer of every page and listed as sameAs in the home page schema, so
// search engines tie the profiles to the site. A profile with no URL yet is left out.
const SOCIAL = [
  ['TikTok', 'https://www.tiktok.com/@mission.abundance', '<path fill="currentColor" d="M16.6 5.8A4.3 4.3 0 0 1 15.5 3h-3.2v12.4a2.6 2.6 0 1 1-2.6-2.6c.3 0 .5 0 .8.1V9.7a5.9 5.9 0 1 0 5 5.8V9.2a7.4 7.4 0 0 0 4.3 1.4V7.4a4.3 4.3 0 0 1-3.2-1.6z"/>'],
  ['Instagram', 'https://www.instagram.com/abund4nc3/', '<rect x="3.5" y="3.5" width="17" height="17" rx="5" fill="none" stroke="currentColor" stroke-width="1.8"/><circle cx="12" cy="12" r="4" fill="none" stroke="currentColor" stroke-width="1.8"/><circle cx="17.2" cy="6.8" r="1.2" fill="currentColor"/>'],
  ['Facebook', 'https://www.facebook.com/share/1Fn2B4N9bE/', '<path fill="currentColor" d="M13.4 21v-7.6h2.6l.4-3h-3V8.5c0-.9.3-1.5 1.5-1.5h1.6V4.3c-.3 0-1.2-.1-2.3-.1-2.3 0-3.9 1.4-3.9 4v2.2H7.7v3h2.6V21z"/>'],
  ['YouTube', 'https://www.youtube.com/@MissionAbundance-ca', '<rect x="2.5" y="5.5" width="19" height="13" rx="4" fill="none" stroke="currentColor" stroke-width="1.8"/><path fill="currentColor" d="M10 9.2v5.6l4.8-2.8z"/>'],
].filter((s) => s[1]);
const socialIcons = () => `<p class="social"><span>Follow along</span>${SOCIAL.map(([name, url, svg]) =>
  `<a href="${url}" target="_blank" rel="noopener" aria-label="Mission Abundance on ${name}" title="${name}"><svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">${svg}</svg></a>`).join('')}</p>`;
// Who we are and what we sell, for search engines (JSON-LD on the home page).
const homeSchema = (desc) => {
  const org = { '@type': 'Organization', '@id': `${config.SITE_URL}/#org`, name: 'Mission Abundance', url: `${config.SITE_URL}/`, email: config.SUPPORT_EMAIL, sameAs: SOCIAL.map((s) => s[1]) };
  return { '@context': 'https://schema.org', '@graph': [org,
    { '@type': 'WebSite', '@id': `${config.SITE_URL}/#site`, name: 'Mission Abundance', url: `${config.SITE_URL}/`, publisher: { '@id': `${config.SITE_URL}/#org` }, inLanguage: 'en' },
    { '@type': 'Course', name: 'The Abundance Protocol', description: desc, provider: { '@id': `${config.SITE_URL}/#org` }, url: `${config.SITE_URL}/`, inLanguage: 'en',
      about: ['Abundance mindset', 'Gratitude', 'The Science of Getting Rich', 'Wallace D. Wattles'],
      isBasedOn: { '@type': 'Book', name: 'The Science of Getting Rich', author: { '@type': 'Person', name: 'Wallace D. Wattles' }, datePublished: '1910' } },
  ] };
};
const HOME_TITLE = 'Mission Abundance · A Daily Abundance Mindset Practice';
const signOut = `<form method="post" action="/logout" class="inline"><button class="linkish" type="submit">Sign out</button></form>`;
// SEO (2026-12-08): `path` gives a public page its canonical URL and og:url; `schema` is JSON-LD (an object or a list);
// `noindex` keeps thin utility pages (sign-in, sent, expired, unsubscribe) out of search results.
const ldJson = (x) => `<script type="application/ld+json">${JSON.stringify(x).replace(/</g, '\\u003c')}</script>`;
function layout({ title, user, body, bare = false, desc = '', og = false, daily = false, active = '', path: urlPath = '', ogTitle = '', schema = null, noindex = false, noBuy = false, navFreeLesson = false }) {
  const canonical = urlPath ? `${config.SITE_URL}${urlPath}` : '';
  // Google Analytics (via Tag Manager) only on public, indexable pages: the ones with a canonical path. That keeps it off
  // members' pages, the journal, sign-in and every emailed link that carries a token in its address.
  const analytics = Boolean(config.GTM_ID && urlPath && !noindex);
  const shareTitle = ogTitle || 'The Abundance Protocol';
  const member = Boolean(user && user.access);
  const nav = member
    ? MEMBER_NAV.map(([href, label]) => `<a href="${href}"${href === active ? ' aria-current="page"' : ''}>${label}</a>`).join('') + signOut
    : user
    ? `<a href="/account">Account</a>${signOut}`
    : noBuy
      ? '<a href="/login">Sign in</a>'
    : config.SALES_OPEN && navFreeLesson
      ? `<a href="/login">Sign in</a><a class="btn small navbuy" href="#free-lesson" data-ev="nav-free-lesson">Free lesson</a>`
    : config.SALES_OPEN
      ? `<a href="/login">Sign in</a><a class="btn small navbuy" href="/#price" data-ev="nav-begin">Begin · ${esc(pricing.labels().first)}</a>`
      : `<a href="/login">Sign in</a><a class="btn small navbuy" href="/how-it-works#preview" data-ev="nav-free-lesson">Free lesson</a>`;
  return `<!doctype html>
<html lang="en"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>${esc(title)}</title>
${desc ? `<meta name="description" content="${esc(desc)}">` : ''}
${canonical ? `<link rel="canonical" href="${esc(canonical)}">` : ''}${noindex ? '<meta name="robots" content="noindex, follow">' : ''}
${og ? `<meta property="og:type" content="website"><meta property="og:site_name" content="Mission Abundance"><meta property="og:title" content="${esc(shareTitle)}"><meta property="og:description" content="${esc(desc)}">
<meta property="og:url" content="${esc(canonical || `${config.SITE_URL}/`)}"><meta property="og:image" content="${esc(config.SITE_URL)}/og-v2.jpg"><meta property="og:image:width" content="1200"><meta property="og:image:height" content="630">
<meta name="twitter:card" content="summary_large_image"><meta name="twitter:title" content="${esc(shareTitle)}"><meta name="twitter:description" content="${esc(desc)}"><meta name="twitter:image" content="${esc(config.SITE_URL)}/og-v2.jpg">` : ''}
${schema ? ldJson(schema) : ''}
<meta name="theme-color" content="#0b1024">
<link rel="icon" href="/favicon.svg" type="image/svg+xml">
<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Spectral:ital,wght@0,400;0,600;1,400&family=Karla:wght@400;500;700&display=swap">
<link rel="stylesheet" href="/site.css?v=${CSS_V}">
${daily || member ? `<link rel="stylesheet" href="/daily.css?v=${DAILY_CSS_V}">` : ''}
<script src="/app.js?v=${JS_V}" defer></script>
${analytics ? `<script src="/ga.js?v=${GA_V}"></script><script async src="https://www.googletagmanager.com/gtm.js?id=${esc(config.GTM_ID)}"></script>` : ''}
</head><body>
${bare ? '' : `<header class="top"><div class="wrap row"><a class="brand" href="${member ? '/app/today' : '/'}"><small>MISSION</small><span>Abundance</span></a><nav${member ? ' class="member" aria-label="Member"' : ''}>${nav}</nav></div></header>`}
<main>${body}</main>
<footer class="foot"><div class="wrap">
<p class="links"><a href="/how-it-works">How it works</a><a href="/meditations">Free meditations</a><a href="/library/the-science-of-getting-rich">The Science of Getting Rich</a><a href="/abundance-frequencies">Abundance frequencies</a><a href="/library">Library</a><a href="/terms">Terms of Access</a><a href="/refund">Refund Policy</a><a href="/disclaimer">Disclaimer</a><span><!--email_off-->${esc(config.SUPPORT_EMAIL)}<!--/email_off--></span></p>
${socialIcons()}
<p class="small">The Abundance Protocol is a contemplative practice for attention and conduct. It is not financial, legal, medical or psychological advice and makes no guarantee of income or results. Inspired by <a href="/library/the-science-of-getting-rich"><em>The Science of Getting Rich</em></a> by Wallace D. Wattles (1910, public domain).</p>
<p class="small">© ${new Date().getFullYear()} Mission Abundance</p>
</div></footer>
</body></html>`;
}

// Copy: course_copy.md A2 (button + fine print). p = pricing.labels(currency).
const buyForm = (p = pricing.labels(), label = `Begin the Protocol — ${p.first}`) =>
  `<form method="post" action="/checkout" class="buy"><button class="btn" type="submit">${esc(label)}</button>
   <p class="fine">${p.subs
    ? `Lessons yours for life · First year of daily missions included, then ${esc(p.renew)}/year`
    : 'One-time payment · Lifetime access'}</p></form>`;

// ---------- Sales page (Part A) ----------
// Posters are applied with CSS classes (see site.css) so they resolve correctly under any base path.
// Poster paths are relative to the page so they resolve under any base path (the front proxy
// rewrites href/src/action but not poster). The CSS background is a second fallback.
const vid = (src, posterKey, extra = '', up = '') =>
  `<video src="${src}" poster="${up}posters/${posterKey}.jpg" class="vp p-${posterKey}${extra ? ` ${extra}` : ''}" controls playsinline preload="none"`;
const stepChip = (l) => (l.meta.split(' · ').find((p) => p.startsWith('Step')) || 'Overview');
// The free-meditation invitation under the closing buy button: a small night-sky tile (like the meditation posters)
// and a line big enough to be seen, still clearly second to the gold button above it.
const medArt = `<svg class="med-invite-art" viewBox="0 0 120 120" aria-hidden="true"><defs>
<radialGradient id="mi-sky" cx="50%" cy="38%" r="75%"><stop offset="0" stop-color="#25306a"/><stop offset="1" stop-color="#0b1024"/></radialGradient>
<radialGradient id="mi-glow" cx="50%" cy="50%" r="50%"><stop offset="0" stop-color="#f2c46d" stop-opacity=".45"/><stop offset="1" stop-color="#f2c46d" stop-opacity="0"/></radialGradient></defs>
<rect width="120" height="120" rx="16" fill="url(#mi-sky)"/>
<g fill="#c9d0ee" opacity=".7"><circle cx="18" cy="22" r="1"/><circle cx="96" cy="16" r="1.2"/><circle cx="104" cy="58" r=".9"/><circle cx="14" cy="74" r="1.1"/><circle cx="30" cy="104" r=".8"/><circle cx="84" cy="100" r="1"/><circle cx="62" cy="12" r=".7"/></g>
<circle cx="60" cy="50" r="30" fill="url(#mi-glow)"/>
<path fill="#f2c46d" d="M60 32Q62 48 78 50Q62 52 60 68Q58 52 42 50Q58 48 60 32Z"/>
<circle cx="94" cy="94" r="15" fill="#f2c46d"/><path fill="#1a1405" d="M90 86.5v15l12-7.5z"/></svg>`;
const medInvite = `<a class="med-invite" href="/meditations?via=home-card">${medArt}<span class="med-invite-text">
  <span class="med-invite-kicker">Not ready yet?</span>
  <span class="med-invite-title">Start with a free hour of guided gratitude</span>
  <span class="med-invite-sub">Three one-hour meditations: for the day, for sleep, for the morning. Press&nbsp;play, no sign-up.</span></span></a>`;
// The same invitation right under the hero's buy button (Kennon, 2026-12-08: "we're promising it... don't hide it";
// second to the purchase, but in the top half). Counted apart as via=home-hero.
const medInviteHero = medInvite.replace('class="med-invite"', 'class="med-invite in-hero"').replace('via=home-card', 'via=home-hero');

const star = '<svg class="glyph" viewBox="-12 -12 24 24" aria-hidden="true"><path d="M0-11Q1-1 11 0Q1 1 0 11Q-1 1-11 0Q-1-1 0-11Z"/></svg>';

// Questions that talk about buying, refunds or the new offer stay hidden until sales open.
const CLOSED_HIDDEN_FAQ = new Set(['What is the Daily Mission?', 'Can I try it first?', 'How do I access the course?',
  'Is it really lifetime access?', 'What happens after the first year?', 'Can I share my login?']);
// The classic page: still used while sales are closed ("Opening soon") and in the legacy one-payment mode.
function salesClassic({ user, canceled, price = pricing.labels() }) {
  const p = price;
  const owned = Boolean(user && user.access);
  // Until SALES_OPEN=1 (the launch switch): no price, no checkout, no refund wording and nothing
  // about the new offer. The trailers, free lesson, lessons and benefits stay.
  const open = config.SALES_OPEN;
  const notify = `mailto:${config.SUPPORT_EMAIL}?subject=${encodeURIComponent('Tell me when the Abundance Protocol opens')}`;
  const soonCta = `<div class="buy"><a class="btn" href="#preview">Watch a free lesson</a><p class="fine">Opening soon · <a href="${esc(notify)}">Tell me when it opens</a></p></div>`;
  const cta = (label) => (owned ? `<a class="btn" href="/app">Go to my course</a>` : open ? buyForm(p, label) : soonCta);
  const withCode = (amount) => `${amount}${p.code ? ` ${p.code}` : ''}`;
  const cards = lessons.map((l) => `<li class="lc">
      <div class="lc-img"><img src="/posters/${esc(l.poster)}" alt="" loading="lazy" width="960" height="540"><span class="chip">${esc(stepChip(l))}</span></div>
      <div class="lc-body"><span class="lc-n">Lesson ${l.n} · ${fmt(l.duration)}</span><strong>${esc(l.title)}</strong><p>${esc(l.pitch)}</p></div>
    </li>`).join('');
  const body = `
<section class="hero"><div class="wrap hero-grid">
  <div class="hero-copy">
    ${canceled ? `<p class="note">No problem. Your card was not charged. The Protocol will be here when you're ready.</p>` : ''}
    <p class="eyebrow">The Abundance Protocol · 8 lessons · 5 minutes a day</p>
    <h1>Abundance is a practice.<br><em>Here are the eight steps.</em></h1>
    <p class="lead">Calm, five-minute video lessons that quiet the constant "not enough" and train your attention toward gratitude, creating and giving.${!open ? '' : p.subs
      ? ' The lessons are yours for life, and a fresh daily mission is waiting every morning.' : ' One payment. Yours for life.'}</p>
    <div id="hero-cta">${cta(`Begin the Protocol — ${p.first}`)}</div>
    ${open ? '<p class="preview-link"><a href="#preview">Or watch a full lesson free first ↓</a></p>' : ''}
  </div>
  <figure class="hero-media">${vid('/media/teaser-a-v3.mp4', 'teaser-a')} aria-label="Trailer: You were taught to compete"></video>
    <figcaption>Watch the 45-second trailer</figcaption></figure>
</div></section>

<section class="band"><div class="wrap">
  <p class="eyebrow center">Sound familiar?</p>
  <ul class="quotes">
    <li>"There's only so much to go around."</li>
    <li>"If they rise, I fall."</li>
    <li>"I'll feel abundant when I finally have more."</li>
  </ul>
  <p class="center sub mid">That's a scarcity lens. It turns money, attention and even happiness into a contest, and because it's a lens, working harder through it only shows you more scarcity. The Protocol trains a different way of seeing, five calm minutes at a time.</p>
</div></section>

<section><div class="wrap">
  <h2 class="center">What changes</h2>
  <ul class="outcomes">
    <li>${star}<strong>Calmer mornings</strong><span>A five-minute ritual before the world asks anything of you.</span></li>
    <li>${star}<strong>Less comparison</strong><span>A three-step practice for the moment the old race starts up: notice, name, bless.</span></li>
    <li>${star}<strong>A clear picture</strong><span>Know exactly what you're building, write it down, and hold it.</span></li>
    <li>${star}<strong>Gratitude first</strong><span>Feel abundant before the facts change, by noticing what's already here.</span></li>
    <li>${star}<strong>Calm action</strong><span>One complete day at a time, one task at a time, without the rush.</span></li>
    <li>${star}<strong>Generous by default</strong><span>Five ways to give that have nothing to do with money.</span></li>
  </ul>
</div></section>

<section class="band" id="preview"><div class="wrap preview">
  <div class="preview-copy">
    <p class="eyebrow">Free lesson</p>
    <h2>Try a full lesson before you decide</h2>
    <p class="sub">Lesson 2, <em>Choosing Abundance</em>, holds the heart of the Protocol: the abundance lens, the power of focus, and gratitude as the bridge from feeling lack to feeling abundant.</p>
    <p class="fine">5 minutes · Headphones recommended</p>
  </div>
  <div class="preview-media">${vid('/media/preview-lesson-2-v2.mp4', 'choosing-abundance', 'wide')} aria-label="Free lesson: Choosing Abundance"></video></div>
</div></section>

<section id="lessons"><div class="wrap">
  <h2>Eight lessons, one for each step</h2>
  <p class="sub">The steps run Mind, then Action, then Deed. Each lesson is a calm, animated practice of about five minutes, with a one-page worksheet.</p>
  <ol class="lcards">${cards}</ol>
</div></section>

<section class="band"><div class="wrap two">
  <div>
    <h2>Everything you get</h2>
    <ul class="get">
      <li><strong>8 video lessons,</strong> one for each step, streamed in your private course area</li>
      <li><strong>8 printable worksheets:</strong> what to do, say, remember and reflect on</li>
      ${open && p.subs ? `<li><strong>The Daily Mission:</strong> a fresh page every morning, with a short quote, a reflection, one small mission and a private journal prompt. Your first year is included.</li>` : ''}
      <li><strong>A 30-day Morning Practice tracker</strong></li>
      <li><strong>Progress tracking</strong> on any device</li>
      <li><strong>An audio version (MP3)</strong> of every lesson, for walks and commutes</li>
      ${open ? `<li><strong>Lifetime access${p.subs ? ' to the lessons' : ''},</strong> including every future update to ${p.subs ? 'them' : 'these lessons'}</li>` : ''}
    </ul>
  </div>
  <div>
    <h2>How it works</h2>
    <ol class="how">
      <li><strong>Watch one lesson a day,</strong> or one a week, whichever suits your pace.</li>
      <li><strong>Print the worksheet</strong> and do the one small practice it asks for.</li>
      <li><strong>Make Lesson 8 your morning ritual:</strong> five minutes, before the world asks anything of you.</li>
    </ol>
    <p class="sub">No jargon and no hustle. Just a calm practice you can return to every day.</p>
  </div>
</div></section>

<section><div class="wrap two align-start">
  <div><h3>This is for you if</h3><ul class="check">
    <li>You feel a constant low hum of "not enough," even when things are fine.</li>
    <li>You catch yourself comparing, rushing, or bracing against scarcity.</li>
    <li>You want a simple daily practice, not another 40-hour course.</li>
    <li>You're drawn to timeless ideas, from <em>The Science of Getting Rich</em> to the Stoics, presented calmly and clearly.</li></ul></div>
  <div><h3>This is not for you if</h3><ul class="cross">
    <li>You want a get-rich-quick scheme. This is a practice for your attention and conduct, not a financial system.</li>
    <li>You're looking for investment, tax or financial advice.</li></ul>
    <figure class="side-trailer">${vid('/media/teaser-b-v3.mp4', 'teaser-b', 'vertical small')} aria-label="Trailer: Notice the rush"></video></figure></div>
</div></section>

<section class="band"><div class="wrap prose center-block">
  <h2>Where it comes from</h2>
  <p>The Abundance Protocol is inspired by <em>The Science of Getting Rich</em>, written by Wallace D. Wattles in 1910. Wattles distilled his ideas to a single purpose and refused to explain the reasoning behind them. We kept his focus and his clarity, then brought in companion wisdom on gratitude, generosity, calm action and daily practice, and shaped it into eight steps you can live.</p>
</div></section>

<section id="price"><div class="wrap">
  ${!open ? `<div class="price">
    <p class="eyebrow">The Abundance Protocol</p>
    <p class="amount soon">Opening soon</p>
    <p class="once">The eight lessons are finished. We're putting the last pieces in place.</p>
    <ul class="get small">
      <li>8 video lessons and 8 worksheets</li>
      <li>30-day Morning Practice tracker</li>
      <li>An audio version (MP3) of every lesson</li>
    </ul>
    <a class="btn" href="#preview">Watch a free lesson</a>
    <p class="fine"><a href="${esc(notify)}">Email us and we'll tell you when it opens</a></p>
  </div>` : p.subs ? `<div class="price">
    <p class="eyebrow">The Abundance Protocol</p>
    <p class="tagline">A course you finish. A practice you keep.</p>
    <p class="amount">${esc(p.first)}<small>${esc(p.code)}</small></p>
    <p class="once">today</p>
    <ul class="get small">
      <li>The 8 video lessons and 8 worksheets, yours for life</li>
      <li>The Daily Mission, a fresh page every morning, first year included</li>
      <li>30-day Morning Practice tracker</li>
      <li>An audio version (MP3) of every lesson</li>
    </ul>
    ${owned ? `<a class="btn" href="/app">Go to my course</a>` : `<form method="post" action="/checkout" class="buy"><button class="btn" type="submit">Begin the Protocol</button></form>`}
    <p class="renew">Then ${esc(withCode(p.renew))} a year to keep the Daily Mission coming. Cancel anytime. The lessons stay yours either way.</p>
    <p class="fine"><em>Founding price. It will rise as the library grows.</em></p>
  </div>` : `<div class="price">
    <p class="eyebrow">The Abundance Protocol</p>
    <p class="amount">${esc(p.first)}</p>
    <p class="once">One payment · Lifetime access</p>
    <ul class="get small">
      <li>8 video lessons and 8 worksheets</li>
      <li>30-day Morning Practice tracker</li>
      <li>An audio version (MP3) of every lesson</li>
      <li>All future updates</li>
    </ul>
    ${cta('Begin the Protocol')}
    <p class="fine"><em>Founding price. It will rise as the library grows.</em></p>
  </div>`}
  ${open ? `<div class="guarantee">${star}<div><h3>Try it before you buy</h3><p>Lesson 2, Choosing Abundance, is free to watch <a href="#preview">on this page</a>. Watch it first, then decide.</p></div></div>` : ''}
</div></section>

<section class="band"><div class="wrap faq">
  <h2>Questions</h2>
  ${[
    ['How long are the lessons?', 'About five minutes each. The Foundation is a little under eight. You can finish the whole series in under an hour, and then return to the Morning Practice every day.'],
    ...(p.subs ? [['What is the Daily Mission?', "Each morning a fresh page opens in your account: a short quote, a reflection, one small mission for the day and a private journal prompt. A short email lets you know it's ready. It never repeats, and there's no streak to keep."]] : []),
    ['Can I try it first?', 'Yes. Lesson 2, Choosing Abundance, is free to watch on this page, so you can see exactly what the lessons are like before you buy. Because everything opens the moment you pay, all sales are final.'],
    ['Are the lessons narrated?', 'Yes. Every lesson is narrated, with on-screen words, animation and ambient music, and comes with an audio version (MP3) to take on walks and commutes.'],
    ['Do I need any experience with meditation?', 'No. Every lesson is slow and simple. If you can breathe and pay attention for five minutes, you can do this.'],
    ['Is this financial advice?', 'No. The Abundance Protocol is a contemplative practice for your attention, mindset and conduct. It makes no promise of income or results. For financial decisions, talk to a qualified professional.'],
    ['How do I access the course?', 'Right after you pay, you choose a password and you’re in. Then sign in from any device, at any time.'],
    ...(p.subs ? [
      ['Is it really lifetime access?', `For the lessons, yes. You keep the eight lessons, the worksheets and every update to them, for life. The Daily Mission is included for your first year, then renews at ${p.renew} a year.`],
      ['What happens after the first year?', `Your Daily Mission renews at ${withCode(p.renew)} a year, so the morning pages and emails keep coming. We'll email you a week before each renewal, and you can cancel from your account page at any time. If you cancel, the lessons and your journal stay yours.`],
    ] : [['Is it really lifetime access?', 'Yes. You pay once and keep access to these lessons, including updates to them.']]),
    ['Can I download the videos?', 'The videos stream inside your account. The worksheets, the tracker and the audio version of every lesson are yours to download.'],
    ['Can I share my login?', "Please don't. Your access is for you. If someone you love would benefit, the price is kept low so they can join."],
  ].filter(([q]) => open || !CLOSED_HIDDEN_FAQ.has(q)).map(([q, a]) => `<details><summary>${esc(q)}</summary><p>${esc(a)}</p></details>`).join('')}
</div></section>

<section><div class="wrap close">
  <p class="closing">Before the world asks anything of you, arrive.<br>Choose abundance, five minutes at a time.</p>
  ${cta(`Begin the Protocol — ${p.first}`)}
</div></section>
${owned || !open ? '' : `<div class="stickybar" id="stickybar" hidden><span><strong>The Abundance Protocol</strong> · ${esc(withCode(p.first))} · ${p.subs ? 'lessons for life' : 'lifetime'}</span>
  <form method="post" action="/checkout"><button class="btn small" type="submit">Begin</button></form></div>`}`;
  const classicDesc = !open
      ? 'Calm, five-minute video lessons that quiet the constant "not enough" and train your attention toward gratitude, creating and giving.'
      : p.subs
      ? 'Calm, five-minute video lessons that quiet the constant "not enough" and train your attention toward gratitude, creating and giving. Yours for life, with a fresh daily mission every morning.'
      : 'Calm, five-minute video lessons that quiet the constant "not enough" and train your attention toward gratitude, creating and giving. One payment, lifetime access.';
  return layout({ title: HOME_TITLE, user, body, og: true, path: '/', ogTitle: 'The Abundance Protocol', desc: classicDesc, schema: homeSchema(classicDesc) });
}

// ---------- Sales page v2: "Abundance is a daily practice" (Dec 2026) ----------
// One practice in two parts: I. Learn it (the eight lessons, the core) and II. Live it (the Daily Mission).
// Every screen shown is the real product (production/render/capture_member_day.js, test member "Sam").
// Used when sales are open with the yearly Daily Mission; otherwise salesClassic.
const SCREEN = Object.fromEntries(['email', 'today', 'journal', 'constellation', 'sky']
  .map((k) => [k, `/screens/${k}.jpg?v=${assetVersion(`screens/${k}.jpg`)}`]));
const WEEK = [
  ['Monday', 'Vision', 'A new picture to hold.'],
  ['Tuesday', 'Gratitude', 'A gratitude practice is waiting.'],
  ['Wednesday', 'Release the contest', 'A way to step out of the race.'],
  ['Thursday', 'The daily work', 'A day of quiet, finished work.'],
  ['Friday', 'Give first', 'Something to give away.'],
  ['Saturday', 'Unhurried', 'An invitation to slow down.'],
  ['Sunday', 'Look back', 'Your week’s stars, waiting to be read.'],
];
// /how-it-works (2026-12-10): the full sales page that was the homepage until then (lessons, the day, the week, the sky,
// price, questions). The homepage itself is now the short video-first page, sales() below.
function howItWorks(args) {
  const { user, canceled, price = pricing.labels() } = args;
  const p = price;
  if (!config.SALES_OPEN || !p.subs) return salesClassic(args);
  const owned = Boolean(user && user.access);
  const withCode = (amount) => `${amount}${p.code ? ` ${p.code}` : ''}`;
  const label = `Begin the practice · ${p.first}`;
  const buy = (cls = '') => (owned
    ? `<a class="btn pill${cls}" href="/app/today">Go to today’s page</a>`
    : `<form method="post" action="/checkout" class="buy"><button class="btn pill${cls}" type="submit">${esc(label)}</button>
   <p class="fine">Lessons yours for life · First year of daily missions included, then ${esc(p.renew)}/year</p></form>`);
  const small = (s) => `<svg class="glyph sm" viewBox="-12 -12 24 24" aria-hidden="true"><path d="M0-11Q1-1 11 0Q1 1 0 11Q-1 1-11 0Q-1-1 0-11Z"/></svg>${s}`;
  const curriculum = lessons.map((l) => `<li><span class="n">0${l.n}</span><div><strong>${esc(l.title)}</strong><p>${esc(l.pitch)}</p>
      <small>${fmt(l.duration)}${l.n === 2 ? ' · <b>Free to watch</b>' : ''}</small></div></li>`).join('');
  const moments = [
    ['email', 'Morning · your time', 'One quiet email', 'At the hour you choose. It never gives the page away; it simply tells you today is ready.', 'The real morning email: Today is a vision day, with an Open today’s mission button'],
    ['today', 'One tap', 'Today’s page', 'A line worth keeping, a short reflection, and one small mission. About five minutes.', 'The real Today page: Monday, Vision, a quote from Wallace D. Wattles and a reflection'],
    ['journal', 'Any time today', 'Your journal, your star', 'A private journal only you can see. Then light today’s star.', 'The real journal, saved, with Today’s star is lit'],
    ['constellation', 'Every week', 'A constellation', 'Seven mornings make a week, and every week draws its own shape.', 'The real weekly constellation: 6 of 7 mornings lit'],
  ].map(([k, when, title, text, alt]) => `<li><div class="shot${k === 'constellation' ? ' short' : ''}"><img src="${SCREEN[k]}" alt="${esc(alt)}" loading="lazy" width="780" height="${k === 'constellation' ? 667 : 1688}"></div>
      <span class="when">${esc(when)}</span><strong>${esc(title)}</strong><p>${esc(text)}</p></li>`).join('');
  const faq = [
    ['What is the Daily Mission?', 'Each morning a fresh page opens in your account: a short quote, a reflection, one small mission for the day and a private journal prompt. A short email lets you know it’s ready. Each weekday practises one step of the Protocol.'],
    ['Do I have to show up every day?', 'No. There are no streaks. Come when you can: a morning you missed waits for you, and reading it later still lights its star, softly.'],
    ['How long does it take?', 'About five minutes a morning. The lessons are about five minutes each (The Foundation is a little under eight), so the whole series takes under an hour.'],
    ['Can I choose when the email arrives?', 'Yes. Pick the hour that suits your mornings, change it any time, or stop the emails with one click and visit when you like.'],
    ['What happens after the first year?', `Your Daily Mission renews at ${withCode(p.renew)} a year, so the morning pages and emails keep coming. We’ll email you a week before each renewal, and you can cancel from your account page at any time. If you cancel, the lessons and your journal stay yours.`],
    ['Can I try it first?', 'Yes. Lesson 2, Choosing Abundance, is free to watch on this page, so you can see exactly what the lessons are like before you buy. Because everything opens the moment you pay, all sales are final.'],
    ['Are the lessons narrated?', 'Yes. Every lesson is narrated, with on-screen words, animation and ambient music, and comes with an audio version (MP3) to take on walks and commutes.'],
    ['Do I need any experience with meditation?', 'No. Every lesson is slow and simple. If you can breathe and pay attention for five minutes, you can do this.'],
    ['How do I access it?', 'Right after you pay, you choose a password and you’re in. Then sign in from any device, at any time.'],
    ['Is this financial advice?', 'No. The Abundance Protocol is a contemplative practice for your attention, mindset and conduct. It makes no promise of income or results. For financial decisions, talk to a qualified professional.'],
    ['Can I share my login?', 'Please don’t. Your access is for you. If someone you love would benefit, the price is kept low so they can join.'],
  ].map(([q, a]) => `<details><summary>${esc(q)}</summary><p>${esc(a)}</p></details>`).join('');
  const body = `
<section class="s2-hero"><div class="wrap s2-hero-grid">
  <div class="hero-copy">
    ${canceled ? `<p class="note">No problem. Your card was not charged. The practice will be here when you’re ready.</p>` : ''}
    <p class="s2-kicker">${small('How it works')}</p>
    <h1 class="s2-h1">One practice, <em>every</em> morning.</h1>
    <p class="s2-sub">Learn it in eight calm lessons. Live it every morning after.</p>
    <p class="lead">Not a course you watch once and forget. A practice that changes what you notice first, five quiet minutes at a time.</p>
    <div id="hero-cta">${buy()}</div>
    ${owned ? '' : medInviteHero}
    <p class="preview-link"><a href="#day">See one day with it ↓</a></p>
  </div>
  <div class="phones">
    <figure class="phone back"><img src="${SCREEN.email}" alt="The real 7:00 morning email: Today is a vision day" width="780" height="1688"></figure>
    <figure class="phone front"><img src="${SCREEN.today}" alt="The real Today page: Monday, Vision, with a quote from Wallace D. Wattles and today’s mission" width="780" height="1688"></figure>
  </div>
</div></section>

<section class="mission"><div class="wrap">
  <p class="eyebrow">Our mission</p>
  <p class="statement">To help you see abundance first: in your work, your money, your people and your mornings. Not by trying harder, but by <em>practising</em> a calmer way of seeing, every day, for life.</p>
  <svg class="rule" width="120" height="14" viewBox="0 0 120 14" aria-hidden="true"><path d="M0 7H48" stroke="#3a4680"/><path d="M60 0L61.6 5.4L67 7L61.6 8.6L60 14L58.4 8.6L53 7L58.4 5.4Z" fill="#f2c46d"/><path d="M72 7H120" stroke="#3a4680"/></svg>
</div></section>

<section><div class="wrap familiar">
  <div>
    <p class="eyebrow">Sound familiar?</p>
    <ul class="quotes2">
      <li>“There's only so much to go around.”</li>
      <li>“If they rise, I fall.”</li>
      <li>“I'll feel abundant when I finally have more.”</li>
    </ul>
    <p class="lead">That's a scarcity lens. Working harder through it only shows you more scarcity, and reading about it once won't change it either. What changes a lens is practice: noticing where your attention goes, every day, until abundance is what you see first.</p>
  </div>
  <figure class="hero-media">${vid('/media/teaser-a-v3.mp4', 'teaser-a')} aria-label="Trailer: You were taught to compete"></video>
    <figcaption>Watch the 45-second trailer</figcaption></figure>
</div></section>

<section class="band"><div class="wrap">
  <h2 class="center s2-h2">What changes</h2>
  <ul class="outcomes">
    <li>${star}<strong>Calmer mornings</strong><span>A five-minute ritual before the world asks anything of you.</span></li>
    <li>${star}<strong>Less comparison</strong><span>A three-step practice for the moment the old race starts up: notice, name, bless.</span></li>
    <li>${star}<strong>A clear picture</strong><span>Know exactly what you're building, write it down, and hold it.</span></li>
    <li>${star}<strong>Gratitude first</strong><span>Feel abundant before the facts change, by noticing what's already here.</span></li>
    <li>${star}<strong>Calm action</strong><span>One complete day at a time, one task at a time, without the rush.</span></li>
    <li>${star}<strong>Generous by default</strong><span>Five ways to give that have nothing to do with money.</span></li>
  </ul>
</div></section>

<section><div class="wrap">
  <h2 class="center s2-h2">One practice, in two parts</h2>
  <p class="center sub mid">A course you finish. A practice you keep.</p>
  <div class="parts">
    <a class="part" href="#lessons"><span class="roman">I</span><span class="eyebrow">Learn it</span><strong>The Abundance Protocol</strong>
      <p>Eight calm video lessons: the heart of the program. Mind, then Action, then Deed, one step at a time. Yours for life.</p></a>
    <a class="part gold" href="#live"><span class="roman">II</span><span class="eyebrow">Live it</span><strong>The Daily Mission</strong>
      <p>Every morning, at the time you choose, one quiet page that brings a step of the Protocol into your day, and a star for showing up.</p></a>
  </div>
</div></section>

<section class="band" id="lessons"><div class="wrap">
  <p class="eyebrow">I · Learn it</p>
  <h2 class="s2-h2">Eight lessons. The whole practice.</h2>
  <p class="lead">Calm, animated lessons of about five minutes each, inspired by Wallace D. Wattles' <em>The Science of Getting Rich</em> (1910), with companion wisdom on gratitude, generosity and calm action. Take them in a week or a month. Each one returns as a day of your week.</p>
  <ol class="curriculum">${curriculum}</ol>
  <div class="freelesson" id="preview">
    <div>
      <p class="eyebrow">Free lesson</p>
      <h3 class="s2-h3">Begin with a full lesson, free</h3>
      <p class="sub">Lesson 2, <em>Choosing Abundance</em>, holds the heart of the Protocol: the abundance lens, the power of focus, and gratitude as the bridge from feeling lack to feeling abundant.</p>
      <p class="fine">5 minutes · Headphones recommended</p>
    </div>
    <div class="preview-media">${vid('/media/preview-lesson-2-v2.mp4', 'choosing-abundance', 'wide')} aria-label="Free lesson: Choosing Abundance"></video></div>
  </div>
  <p class="fine center">Also yours: 8 printable worksheets, a 30-day Morning Practice tracker, and an audio version (MP3) of every lesson, for walks and commutes.</p>
</div></section>

<section id="live"><div class="wrap" id="day">
  <div class="dayhead">
    <div>
      <p class="eyebrow">II · Live it</p>
      <h2 class="s2-h2">A day with Mission Abundance</h2>
      <p class="lead">The lessons teach the practice. The Daily Mission is where you live it. Here is an ordinary Monday, on the real screens.</p>
    </div>
    <figure class="hero-media">${vid('/media/day-in-the-life-v1.mp4', 'day-in-the-life', 'vertical')} aria-label="Video: A day with Mission Abundance"></video>
      <figcaption>Watch the day · 1:24</figcaption></figure>
  </div>
  <ol class="moments">${moments}</ol>
</div></section>

<section class="band"><div class="wrap">
  <h2 class="s2-h2">Seven mornings, seven steps</h2>
  <p class="lead">Each day of the week practises one step of the Protocol, so what you learned keeps working in you long after you've watched it.</p>
  <ol class="weekrow">${WEEK.map(([d, t, s]) => `<li><small>${d}</small><strong>${esc(t)}</strong><span>${esc(s)}</span></li>`).join('')}</ol>
</div></section>

<section class="deepband"><div class="wrap skyrow">
  <figure class="phone sky"><img src="${SCREEN.sky}" alt="The real My sky page: Your night sky, 6 mornings you showed up, and the first constellation" loading="lazy" width="780" height="1688"></figure>
  <div>
    <h2 class="s2-h2">A sky that grows with you</h2>
    <p class="lead">Every morning you show up lights a star. Each week draws its own constellation, and over the months they fill a night sky that is entirely yours.</p>
    <p class="lead">There are no streaks to protect. Miss a morning and nothing breaks: read it later and its star still lights, softly.</p>
    <div class="milestones">
      <div><strong>Week 1</strong><span>The lessons, and your first constellation</span></div>
      <div><strong>Month 1</strong><span>A rhythm that no longer needs reminding</span></div>
      <div><strong>Year 1</strong><span>A whole sky of mornings you chose</span></div>
    </div>
  </div>
</div></section>

<section><div class="wrap">
  <h2 class="center s2-h2">Made to be lived with</h2>
  <ul class="promises">
    <li>${star}<strong>Five minutes</strong><span>Every lesson and every morning page is built to fit before the world asks anything of you.</span></li>
    <li>${star}<strong>No streaks</strong><span>Nothing to lose and nothing to catch up on. A missed morning waits for you; its star still lights.</span></li>
    <li>${star}<strong>Private by design</strong><span>Your journal is yours alone. No advertising trackers, no feed, nothing to scroll.</span></li>
    <li>${star}<strong>Yours for life</strong><span>The lessons, the worksheets and every update to them are yours to keep, whatever you decide later.</span></li>
  </ul>
</div></section>

<section class="band"><div class="wrap two align-start">
  <div><h3>This is for you if</h3><ul class="check">
    <li>You feel a constant low hum of "not enough," even when things are fine.</li>
    <li>You catch yourself comparing, rushing, or bracing against scarcity.</li>
    <li>You want a simple daily practice, not another 40-hour course.</li>
    <li>You're drawn to timeless ideas, from <em>The Science of Getting Rich</em> to the Stoics, presented calmly and clearly.</li></ul></div>
  <div><h3>This is not for you if</h3><ul class="cross">
    <li>You want a get-rich-quick scheme. This is a practice for your attention and conduct, not a financial system.</li>
    <li>You're looking for investment, tax or financial advice.</li></ul>
    <figure class="side-trailer">${vid('/media/teaser-b-v3.mp4', 'teaser-b', 'vertical small')} aria-label="Trailer: Notice the rush"></video></figure></div>
</div></section>

<section id="price"><div class="wrap">
  <p class="eyebrow center">Begin your practice</p>
  <h2 class="center s2-h2">The lessons, and a year of mornings</h2>
  <div class="price v2">
    <div class="head"><p class="amount">${esc(p.first)}<small>${esc(p.code)}</small></p><p class="once">to begin</p><span class="badge">Founding price</span></div>
    <div class="tiers">
      <p><b>Learn it.</b> 8 video lessons and 8 worksheets, yours for life.</p>
      <p><b>Live it.</b> The Daily Mission: a fresh page every morning for your first year, with an email at the time you choose.</p>
      <p><b>Keep it.</b> Your private journal and your night sky.</p>
      <p><b>Plus</b> every meditation, uninterrupted, and new members-only meditations; the 30-day Morning Practice tracker; and an audio version (MP3) of every lesson.</p>
    </div>
    ${owned ? `<a class="btn pill wide" href="/app/today">Go to today’s page</a>` : `<form method="post" action="/checkout" class="buy"><button class="btn pill wide" type="submit">Begin the practice</button></form>`}
    <p class="renew">Then ${esc(withCode(p.renew))} a year to keep the Daily Mission coming: less than 3 cents a morning. Cancel anytime. The lessons and your journal stay yours either way.</p>
    <p class="fine center"><em>Founding price. It will rise as the library grows.</em></p>
  </div>
  <div class="guarantee">${star}<div><h3>Try it before you buy</h3><p>Lesson 2, Choosing Abundance, is free to watch <a href="#preview">on this page</a>. Watch it first, then decide.</p></div></div>
  ${owned ? '' : `<p class="med-offramp">Not ready yet? <a href="/meditations?via=home-price">Start with a free hour of guided gratitude.</a></p>`}
</div></section>

<section class="band"><div class="wrap faq">
  <h2>Questions</h2>
  ${faq}
</div></section>

<section class="deepband"><div class="wrap close">
  <p class="closing big">Before the world asks anything of you, <em>arrive.</em></p>
  ${buy()}
  ${owned ? '' : medInvite}
</div></section>
${owned ? '' : `<div class="stickybar" id="stickybar" hidden><span><strong>Mission Abundance</strong> · ${esc(withCode(p.first))} · lessons for life</span>
  <form method="post" action="/checkout"><button class="btn small" type="submit">Begin</button></form></div>`}`;
  const desc = 'How Mission Abundance works: eight calm five-minute lessons inspired by The Science of Getting Rich, then one quiet page every morning, a private journal and a sky of mornings.';
  return layout({ title: 'How It Works · Mission Abundance', user, body, og: true, path: '/how-it-works', ogTitle: 'How Mission Abundance works', desc });
}

// ---------- Homepage: video first (Kennon, 2026-12-10) ----------
// "The very first thing anybody should see, on mobile or desktop, is a video." Then three real screens as the path
// (learn it, live it, keep it), one line on the commitment, the free meditations with the email box built in (it posts
// to /meditations, the same consent words and list as the meditation pages; "or just press play" stays visible), and
// one closing buy button. Everything else lives on /how-it-works. The film: production/social/home-film.json
// (vertical for phones, horizontal from 700 px up; only the one on screen loads, and only on play).
// Homepage layout v2 (Kennon, 2026-12-21, brief mission-abundance-homepage-layout-v2-brief.md): text-led hero with no
// film and no checkout button; a real morning in three screenshots; the full free Lesson 2 on the page; the
// meditations; then one calm offer card. Prices come from pricing.labels(), so the currency follows the visitor.
function sales(args) {
  const { user, canceled, price = pricing.labels(), medConsent = '' } = args;
  const p = price;
  if (!config.SALES_OPEN || !p.subs) return salesClassic(args);
  const owned = Boolean(user && user.access);
  const withCode = (amount) => `${amount}${p.code ? ` ${p.code}` : ''}`;
  const buy = (fine = true) => (owned
    ? `<a class="btn pill" href="/app/today">Go to today’s page</a>`
    : `<form method="post" action="/checkout" class="buy"><button class="btn pill" type="submit">${esc(`Begin · ${p.first}`)}</button>${fine
      ? `<p class="fine">8 lessons for life + a year of mornings. Then ${esc(withCode(p.renew))} a year.</p>` : ''}</form>`);
  const steps = [
    ['email', SCREEN.email, 'The real morning email: Today is a vision day', 'One quiet email at your hour', 'A short note that today’s page is ready.'],
    ['today', SCREEN.today, 'The real Today page: a quote and one small mission', 'Five minutes, one short page', 'A short quote, one small mission and a private journal prompt.'],
    ['sky', SCREEN.constellation, 'A week of mornings, drawn as a constellation', 'Your sky grows', 'Every morning you show up lights a star. Miss a day, and no star goes out.'],
  ].map(([k, src, alt, title, text], i) => `<li class="hf-step hf-${k}"><div class="hf-shot"><img src="${src}" alt="${esc(alt)}" loading="lazy"></div>
      <p><span class="n">${i + 1}</span><span><strong>${esc(title)}</strong><span>${esc(text)}</span></span></p></li>`).join('');
  const lessonList = lessons.map((l) => `<li>${esc(l.title)}</li>`).join('');
  const medForm = owned
    ? `<p><a class="btn" href="/app/meditations">Open your meditations</a></p>`
    : `<form method="post" action="/meditations" class="hf-med-form">
        <input type="hidden" name="via" value="home-meds">
        <label for="hm-email">Where should we send them?</label>
        <div class="hf-med-row"><input id="hm-email" name="email" type="email" autocomplete="email" required maxlength="200" placeholder="you@email.com">
        <button class="btn" type="submit">Send me the meditations</button></div>
      </form>
      <p class="small med-consent">${esc(medConsent)}</p>
      <p class="hf-play"><a href="/meditations?via=home-play">or just press play →</a></p>`;
  const pv = (f) => `/posters/${f}?v=${assetVersion(`posters/${f}`)}`;
  const faq = [
    ['I’ve read mindset books before. How is this different?', 'Reading gives you the idea once. This gives you five minutes with it every morning: a short page, one small mission and a private journal, so the idea gets practised instead of shelved.'],
    ['How much time does it take?', 'About five minutes a morning. The lessons are about five minutes each (The Foundation is a little under eight), so the whole series takes under an hour.'],
    ['How does the yearly renewal work?', `Your first payment includes a year of mornings. After that it renews at ${withCode(p.renew)} a year until you cancel. We email you about 7 days before each renewal, and you can cancel any time from your account page. The lessons stay yours either way.`],
  ].map(([q, a]) => `<details><summary>${esc(q)}</summary><p>${esc(a)}</p></details>`).join('');
  const body = `
<section class="hf-hero hf-text"><div class="wrap hf-wrap">
  ${canceled ? `<p class="note">No problem. Your card was not charged. The practice will be here when you’re ready.</p>` : ''}
  <div class="hf-headrow">
    <div class="hf-headtext">
      <h1 class="hf-h1">Most mornings start the same way. Phone in hand. <em>Already behind.</em></h1>
      <p class="sub">Five minutes a morning. One quiet email at the hour you choose.</p>
    </div>
    <div id="hero-cta" class="hf-cta">${owned ? buy() : `<a class="btn pill" href="#free-lesson" data-ev="hero-free-lesson">Watch a full lesson free (5 min)</a>
      <p class="hf-more"><a href="#price" data-ev="hero-to-price">Already ready? Begin · ${esc(p.first)} →</a></p>`}</div>
  </div>
</div></section>

<section id="steps" class="hf-steps-sec"><div class="wrap hf-wrap">
  <p class="eyebrow">Abundance is a daily practice</p>
  <h2 class="hf-h2">The harder you push, the harder it gets.</h2>
  <p class="sub hf-steps-sub">Exhale. There’s nothing to prove today. Learn it once, then live it every morning.</p>
  <ol class="hf-steps">${steps}</ol>
  <details class="hf-inside"><summary data-ev="lessons-list">See what’s inside the 8 five-minute lessons</summary><ol>${lessonList}</ol></details>
  <p class="hf-commit">Willpower gets spent. Practice gets kept.</p>
  <p class="hf-more"><a href="/how-it-works" data-ev="steps-more">See how it works, step by step →</a></p>
</div></section>

<section id="free-lesson" class="hf-lesson-sec"><div class="wrap hf-wrap"><div class="freelesson hf-lesson">
  <div>
    <p class="eyebrow">Free lesson</p>
    <h2 class="hf-h2">Don’t take it on faith.</h2>
    <p class="sub">Watch Lesson 2, <em>Choosing Abundance</em>, in full. Five minutes, free.</p>
    <p class="fine">Headphones recommended</p>
  </div>
  <div class="preview-media">${vid('/media/preview-lesson-2-v2.mp4', 'choosing-abundance', 'wide')} aria-label="Free lesson: Choosing Abundance"></video>${owned ? '' : `
    <p class="hf-more hf-after-lesson"><a href="#price" data-ev="lesson-to-price">Ready to begin? ${esc(p.first)} →</a></p>`}</div>
</div></div></section>

<section id="meds" class="hf-meds-sec"><div class="wrap hf-wrap"><div class="hf-meds">
  <div class="hf-covers" aria-hidden="true"><img src="${pv('med-theta.jpg')}" alt=""><img src="${pv('med-delta.jpg')}" alt=""><img src="${pv('med-alpha.jpg')}" alt=""></div>
  <div class="hf-med-copy">
    <p class="eyebrow">Free</p>
    <h2 class="hf-h2">Three hours of calm.</h2>
    <p class="sub">Guided gratitude for when the day won’t slow down, when sleep won’t come, and for the morning. One hour each.</p>
    ${medForm}
  </div>
</div>
  <p class="hf-commit">One hour won’t change your life. A daily practice can.</p>
</div></section>

<section class="deepband" id="price"><div class="wrap close">
  <p class="closing big">Before the world asks anything of you, <em>arrive.</em></p>
  <p class="closing">Five minutes a morning. Start today.</p>
  <div class="hf-offer">
    <ul class="hf-offer-list">
      <li>All 8 five-minute video lessons, yours for life</li>
      <li>A full year of morning emails at the hour you choose</li>
      <li>Your private journal and growing night sky</li>
    </ul>
    <p class="hf-offer-price"><strong>${esc(withCode(p.first))} to begin</strong>, then ${esc(withCode(p.renew))} a year. We email you about 7 days before each renewal, and you can cancel any time from your account page.</p>
    ${buy(false)}
    <p class="hf-more"><a href="#free-lesson" data-ev="close-free-lesson">Want to see the tone first? Watch Lesson 2 free above.</a></p>
  </div>
  <p class="small hf-lineage">Inspired by Wallace D. Wattles’ 1910 classic, <em>The Science of Getting Rich</em>. An independent Canadian practice.</p>
  <div class="faq hf-faq">${faq}</div>
</div></section>
${owned ? '' : `<div class="stickybar slim" id="stickybar" data-after="free-lesson" hidden><span><strong>${esc(withCode(p.first))}</strong> · lessons for life</span>
  <form method="post" action="/checkout"><button class="btn small" type="submit">Begin</button></form></div>`}`;
  const desc = 'Build an abundance mindset as a daily practice: eight calm five-minute lessons inspired by The Science of Getting Rich, then one quiet page every morning.';
  return layout({ title: HOME_TITLE, user, body, og: true, path: '/', ogTitle: 'Mission Abundance · Abundance is a daily practice', desc, schema: homeSchema(desc), navFreeLesson: true });
}

// ---------- Auth pages (Part F) ----------
function form({ title, user, heading, sub, inner, notice, error, noBuy = false }) {
  return layout({ title, user, noindex: true, noBuy, body: `<section class="authwrap"><div class="card">
    <h1>${esc(heading)}</h1>${sub ? `<p class="sub">${sub}</p>` : ''}
    ${notice ? `<p class="note">${notice}</p>` : ''}${error ? `<p class="err" role="alert">${esc(error)}</p>` : ''}
    ${inner}</div></section>` });
}
const login = ({ error, next = '', email = '', notice }) => form({
  title: 'Sign in · Mission Abundance', heading: 'Welcome back.', sub: 'Your morning practice is waiting.', error, notice,
  inner: `<form method="post" action="/login" class="stack">
    <input type="hidden" name="next" value="${esc(next)}">
    <label for="email">Email</label><input id="email" name="email" type="email" autocomplete="email" required value="${esc(email)}">
    <label for="password">Password</label><input id="password" name="password" type="password" autocomplete="current-password" required>
    <button class="btn" type="submit">Sign in</button></form>
    <p class="alt"><a href="/forgot">Forgot your password?</a></p>`,
});
const forgot = ({ sent }) => form({
  title: 'Reset password · Mission Abundance', heading: 'Reset your password.',
  sub: sent ? '' : "Enter the email you used to buy. We'll send you a link to choose a new password.",
  notice: sent ? `If an account exists for that email, a reset link is on its way. It expires in 60 minutes. No email? Write to <strong><!--email_off-->${esc(config.SUPPORT_EMAIL)}<!--/email_off--></strong>.` : '',
  inner: sent ? `<p class="alt"><a href="/login">Back to sign in</a></p>` : `<form method="post" action="/forgot" class="stack">
    <label for="email">Email</label><input id="email" name="email" type="email" autocomplete="email" required>
    <button class="btn" type="submit">Send reset link</button></form><p class="alt"><a href="/login">Back to sign in</a></p>`,
});
const setPassword = ({ token, action, heading, sub, error, email }) => form({
  title: `${heading} · Mission Abundance`, heading, sub, error, noBuy: true,
  inner: `<form method="post" action="${action}" class="stack">
    <input type="hidden" name="token" value="${esc(token)}">
    ${email ? `<label for="login-email">Your login email</label><input id="login-email" type="email" value="${esc(email)}" readonly>` : ''}
    <label for="password">Choose a password <span class="hint">(at least 8 characters)</span></label>
    <input id="password" name="password" type="password" autocomplete="new-password" minlength="8" required>
    <label for="confirm">Confirm password</label><input id="confirm" name="confirm" type="password" autocomplete="new-password" minlength="8" required>
    <button class="btn" type="submit">Save password and begin</button></form>`,
});
const message = ({ title, heading, body, user, noBuy }) => form({ title: `${title} · Mission Abundance`, heading, user, inner: body, noBuy });

// ---------- Course area (Part B) ----------
function dashboard({ user, done }) {
  const completed = lessons.filter((l) => done.has(l.slug)).length;
  const next = lessons.find((l) => !done.has(l.slug));
  const first = (user.name || '').split(' ')[0];
  const greet = !done.size ? `Welcome${first ? `, ${esc(first)}` : ''}. Begin with <em>Start Here</em>.`
    : next ? `Good to see you${first ? `, ${esc(first)}` : ''}. Continue with <a href="/app/lesson/${next.slug}">${esc(next.title)}</a>.`
    : `Your daily five minutes: <a href="/app/lesson/the-morning-practice">The Morning Practice</a>.`;
  const pct = Math.round((completed / lessons.length) * 100);
  const cards = lessons.map((l) => `<a class="lcard${done.has(l.slug) ? ' done' : ''}" href="/app/lesson/${l.slug}">
      <img src="/posters/${esc(l.poster)}" alt="" loading="lazy" width="640" height="360">
      <span class="lnum">Lesson ${l.n}${done.has(l.slug) ? ' · Completed ✓' : ''}</span>
      <strong>${esc(l.title)}</strong><span class="lmeta">${esc(lessonMeta(l))}</span></a>`).join('');
  const body = `<section class="wrap app">
  <p class="greet">${greet}</p>
  <progress class="progress" value="${completed}" max="${lessons.length}" aria-label="Course progress">${pct}%</progress>
  <p class="plabel">${completed} of ${lessons.length} lessons</p>

  <h2>Start Here</h2>
  <div class="starthere">
    <details open><summary>Welcome</summary>
      <video src="/media/teaser-a-v3.mp4" poster="posters/teaser-a.jpg" class="vp p-teaser-a vertical small" controls playsinline preload="none"></video>
      ${course.startHere.welcome.map((p) => `<p>${md(p).replace(/\n/g, '<br>')}</p>`).join('')}</details>
    <details><summary>How to use this course</summary><ul>${course.startHere.howTo.map((x) => `<li>${md(x)}</li>`).join('')}</ul></details>
    <details><summary>Your downloads</summary>${course.startHere.downloads.map((p) => `<p>${md(p).replace(/\n/g, '<br>')}</p>`).join('')}</details>
  </div>

  <h2>The Practice</h2>
  <div class="lgrid">${cards}</div>

  <h2>Your Daily Practice</h2>
  <div class="daily">
    <a class="pin" href="/app/lesson/the-morning-practice"><span class="lnum">Pinned</span><strong>The Morning Practice</strong><span>${md(course.daily.morning)}</span></a>
    <div class="aff"><span class="lnum">The Abundance Protocol affirmation</span>${course.affirmation.map((a) => `<p>${esc(a)}</p>`).join('')}</div>
    <div class="trk"><span class="lnum">Your 30-day tracker</span><p>${md(course.daily.tracker)}</p><a class="btn ghost" href="/download/worksheet_ep6_the_morning_practice.pdf">Download tracker (PDF)</a></div>
  </div>
  ${!next ? `<div class="complete">${course.completion.map((p) => `<p>${md(p)}</p>`).join('')}</div>` : ''}
</section>`;
  return layout({ title: 'My course · The Abundance Protocol', user, body, active: '/app' });
}

function lesson({ user, l, isDone, next }) {
  const audio = hasAudio(l);
  const body = `<section class="wrap lesson">
  <p class="crumb"><a href="/app">My course</a> / Lesson ${l.n}</p>
  <h1>${esc(l.title)}</h1><p class="lmeta">${esc(lessonMeta(l))}</p>
  <div class="player"><video src="/media/lesson/${esc(l.slug)}" poster="../../posters/${esc(l.poster)}" class="vp p-${esc(l.slug)}" controls playsinline preload="metadata" controlslist="nodownload" data-protect></video></div>
  <div class="lgrid2">
    <div class="prose">
      <p class="desc">${esc(l.description)}</p>
      <h3>In this lesson</h3><ul>${l.inThisLesson.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>
      <h3>Three takeaways</h3><ol>${l.takeaways.map((x) => `<li>${esc(x)}</li>`).join('')}</ol>
      <h3>Your practice</h3><p class="practice">${esc(l.practice)}</p>
    </div>
    <aside class="side">
      <h3>Downloads</h3>
      ${hasWorksheet(l) ? `<a class="btn ghost" href="/download/${esc(l.worksheet)}">Worksheet (PDF)</a>` : ''}
      ${audio ? `<a class="btn ghost" href="/audio/${esc(l.audio)}">Audio (MP3)</a>` : `<p class="fine">Narrated and audio versions are on the way, free.</p>`}
      <form method="post" action="/app/lesson/${esc(l.slug)}/complete">
        ${isDone ? `<p class="donechip">Completed ✓</p>` : `<button class="btn" type="submit">Mark as complete</button>`}
      </form>
      ${next ? `<a class="nextl" href="/app/lesson/${next.slug}">Next lesson: ${esc(next.title)} →</a>` : `<a class="nextl" href="/app">Back to my course →</a>`}
    </aside>
  </div></section>`;
  return layout({ title: `${l.title} · The Abundance Protocol`, user, body });
}

// Copy: course_copy.md Part F (account rows).
const longDate = (ms) => new Date(ms).toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' });
function account({ user, purchase, daily = { state: 'none' }, price = pricing.labels(), canManage = false }) {
  const since = purchase ? longDate(purchase.created_at) : '';
  const dailyLine = {
    renewing: `Active · Renews ${longDate(daily.until)} for ${esc(price.renew)} ${esc(price.code)}`,
    ending: `Active until ${longDate(daily.until)} · Won't renew`,
    ended: `Ended ${longDate(daily.until)}. Your past pages and journal stay here.`,
    lifetime: 'Yours for life',
  }[daily.state];
  const restart = price.subs && config.SALES_OPEN && user.access && (daily.state === 'ended' || daily.state === 'none')
    ? `<form method="post" action="/checkout" class="buy"><input type="hidden" name="plan" value="daily"><button class="btn" type="submit">${daily.state === 'ended' ? 'Restart' : 'Add'} the Daily Mission · ${esc(price.renew)} ${esc(price.code)}/year</button></form>` : '';
  const access = price.subs
    ? `<p><strong>The lessons:</strong> Yours for life${since ? ` · Since ${since}` : ''}</p>${dailyLine ? `<p><strong>The Daily Mission:</strong> ${dailyLine}</p>` : ''}`
    : `<p><strong>Your access:</strong> Lifetime · Purchased ${since}</p>`;
  const body = `<section class="authwrap"><div class="card">
    <h1>Your account</h1>
    <p><strong>Email:</strong> ${esc(user.email)}</p>
    ${user.access ? `${access}<a class="btn" href="/app">Go to my course</a>${restart}`
    : `<p class="note">This account doesn't have course access. If you've just purchased, it can take a minute to arrive. Refresh this page, or write to <strong><!--email_off-->${esc(config.SUPPORT_EMAIL)}<!--/email_off--></strong>.</p>${buyForm(price)}`}
    ${canManage ? `<form method="post" action="/account/billing" class="billing"><button class="btn ghost" type="submit">Manage billing</button>
      <p class="fine">Update your card, cancel, or see receipts.</p></form>` : ''}
    <p class="alt"><a href="/forgot">Change password</a></p></div></section>`;
  return layout({ title: 'Account · Mission Abundance', user, body, active: '/account' });
}

// ---------- Legal (Part E templates) ----------
function legal(key) {
  const p = pricing.labels();
  const support = `<strong><!--email_off-->${esc(config.SUPPORT_EMAIL)}<!--/email_off--></strong>`;
  return {
    // No refunds (Kennon, 2026-12-08; restated 2026-12-21: "There are no refunds"). No refund is offered or promised
    // anywhere in the copy. The law-rights sentence stays: a policy can't remove those, and saying so is standard.
    refund: ['Refund Policy', `<p><strong>All sales are final. There are no refunds.</strong> The lessons${p.subs ? ', worksheets and Daily Mission open' : ' and worksheets open'} the moment you pay. Lesson 2, Choosing Abundance, is free to watch <a href="/how-it-works#preview">on the How it works page</a>, so you can see exactly what the lessons are like before you buy.</p>
      ${p.subs ? `<p><strong>Renewals:</strong> We email you about 7 days before each yearly renewal. Cancel any time before it from your account page and you won't be charged again. Renewals are final too, with no refunds.</p>` : ''}
      <p><strong>If something doesn't work:</strong> If a technical problem keeps you from your lessons or your mornings, email ${support} and we'll fix it.</p>
      <p class="small">Nothing in this policy takes away a right that the law where you live gives you.</p>`],
    terms: ['Terms of Access', `<ul>
    ${p.subs
      ? `<li><strong>Your license:</strong> Your purchase gives you a personal, non-transferable license to the Abundance Protocol lessons for your own use, for the lifetime of the course, and to the Daily Mission for as long as your membership is active.</li>
    <li><strong>The Daily Mission renews yearly:</strong> Your first payment includes 12 months of the Daily Mission. It then renews automatically at ${esc(p.renew)} a year, in the currency of your first payment, until you cancel. We email you about 7 days before each renewal. You can cancel any time from your account page; the Daily Mission continues until the end of the year you've paid for, and the lessons stay yours.</li>`
      : `<li><strong>Your license:</strong> Your purchase gives you a personal, non-transferable license to access the Abundance Protocol for your own use, for the lifetime of the course.</li>`}
    <li><strong>All sales are final:</strong> There are no refunds${p.subs ? ', for the first payment or for renewals' : ''}. See the <a href="/refund">Refund Policy</a>.</li>
    <li><strong>No sharing:</strong> Please don't share your login or redistribute the videos, audio or worksheets. You may print worksheets for your own use.</li>
    <li><strong>Lifetime access:</strong> "Lifetime" means for as long as Mission Abundance operates the course. If the course is ever retired, we'll give you at least 60 days' notice and a way to download your materials.</li>
    <li><strong>No advice:</strong> The content is a contemplative practice. It is not financial, legal, medical or psychological advice and makes no guarantee of income or results.</li>
    <li><strong>Payments:</strong> Payments are processed securely by Stripe. We never see or store your full card details.</li>
    <li><strong>Your data:</strong> ${p.subs
      ? 'We store your email, name, password (securely hashed), purchase record, lesson progress, Daily Mission check-ins and private journal entries, only to provide the course. Your journal is private: it never appears in emails, logs or analytics. We never sell your data.'
      : 'We store your email, name, password (securely hashed), purchase record and lesson progress, only to provide the course. We never sell it.'}</li>
    <li><strong>Visit counts:</strong> To learn which posts bring people here, our own server counts visits to the public pages and notes which site sent them (for example, Instagram). It doesn't keep your IP address: each visit gets an anonymous code that changes every day. One small cookie remembers that source for 30 days so a purchase can be credited to it. Each page also sends one small note that it opened in a real browser, so robots aren't counted as people; it carries nothing about you. The free meditations count plays the same way (which hour was played, and roughly how much of it), with the same anonymous daily code. Members' pages are never counted, and we never sell visit data.</li>
    <li><strong>Google Analytics:</strong> On our public pages (not members' pages, sign-in or emailed links) we also use Google Analytics, through Google Tag Manager, to see how visitors find and use the site. Google sets cookies to tell visits apart and receives standard browser information, such as your IP address, which it uses to estimate your general location. You can block it with Google's opt-out browser add-on or any content blocker.</li>
    <li><strong>Contact:</strong> <!--email_off-->${esc(config.SUPPORT_EMAIL)}<!--/email_off--></li></ul>`],
    disclaimer: ['Disclaimer', `<p>The Abundance Protocol is a contemplative practice for attention and conduct. Nothing in this course is financial, investment, legal, medical or psychological advice, and nothing in it is a promise or guarantee of income or results. Any examples are illustrative. If you are struggling with your mental health or finances, please seek support from a qualified professional.</p>`],
  }[key];
}
const legalPage = (key, user) => { const [title, html] = legal(key);
  return layout({ title: `${title} · Mission Abundance`, user, path: `/${key}`, body: `<section class="wrap prose legal"><h1>${title}</h1>${html}</section>` }); };

const welcomeDone = ({ user, email }) => message({ title: "You're in", heading: "You're in.", user, noBuy: true,
  body: `<p>Your access is confirmed for <strong>${esc(email)}</strong>. You already have a password for this account.</p><a class="btn" href="${user ? '/app' : '/login'}">${user ? 'Go to my course' : 'Sign in'}</a>` });

const notFound = (user) => message({ title: 'Not found', heading: 'This page drifted off.', user, body: `<p><a href="/">Return home</a></p>` });
const errorPage = (user) => message({ title: 'Something went wrong', heading: "Something didn't load.", user,
  body: `<p>Refresh the page, or email <strong><!--email_off-->${esc(config.SUPPORT_EMAIL)}<!--/email_off--></strong> and we'll sort it out.</p>` });

module.exports = { layout, md, esc, sales, howItWorks, login, forgot, setPassword, message, dashboard, lesson, account, legalPage, welcomeDone, notFound, errorPage, fmt };
